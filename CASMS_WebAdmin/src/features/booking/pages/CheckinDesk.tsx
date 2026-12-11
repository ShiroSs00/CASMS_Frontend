import { useEffect, useRef, useState, type FormEvent } from 'react'
import { apiRequest } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Button, DataTable, Empty, Field, Loading, Modal, Notice, Panel, RecordFacts } from '@/shared/ui'
import { checkinLabels } from '@/domain/cruise-manifest'
import { decodeBookingDetail, type BookingDetail } from '../api/real-booking-api'
import styles from '../components/LiveBooking.module.css'
import {
  checkinApi,
  checkinFailureMessage,
  classifyStaffCheckinRecovery,
  type CheckinRecord,
  type PendingStaffCheckinMutation,
} from '../api/checkin-api'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { bookingWhen } from '../model/real-booking-view'

const CHECKIN_COUNTRY_CODES = [
  ['+84', 'Việt Nam (+84)'],
  ['+1', 'Hoa Kỳ / Canada (+1)'],
  ['+65', 'Singapore (+65)'],
  ['+81', 'Nhật Bản (+81)'],
  ['+82', 'Hàn Quốc (+82)'],
  ['+44', 'Vương quốc Anh (+44)'],
  ['+61', 'Úc (+61)'],
  ['+33', 'Pháp (+33)'],
  ['+49', 'Đức (+49)'],
  ['+66', 'Thái Lan (+66)'],
  ['+60', 'Malaysia (+60)'],
] as const

function normalizeCheckinPhoneE164(countryCode: string, rawInput: string): string {
  const cleaned = rawInput.trim().replace(/[\s\-().]+/g, '')
  if (!cleaned) return ''
  if (cleaned.startsWith('+')) return cleaned
  if (cleaned.startsWith('00')) return '+' + cleaned.slice(2)
  return `${countryCode}${cleaned.startsWith('0') ? cleaned.slice(1) : cleaned}`
}

function cabinDisplayLabel(cabinNumber?: string | null): { label: string; knownMissing: boolean } {
  if (cabinNumber === undefined) return { label: 'Chưa rõ thông tin cabin (hệ thống kiểm tra khi hoàn tất)', knownMissing: false }
  if (!cabinNumber || cabinNumber === 'UNASSIGNED') return { label: 'Chưa phân bổ cabin vật lý', knownMissing: true }
  if (cabinNumber === 'ASSIGNED') return { label: 'Đã phân cabin · chưa có số phòng', knownMissing: false }
  return { label: `Cabin ${cabinNumber}`, knownMissing: false }
}

/** Shared by the existing lookup desk and the Departure manifest. Backend validates every transition. */
export type PassengerCheckinProps = {
  passengerId: string
  fullName: string
  bookingStatus: string
  bookingId?: string | null
  bookingReference?: string | null
  cruiseId?: string | null
  participationStatus?: string | null
  cabinId?: string | null
  cabinNumber?: string | null
  cabinSelectionMode?: string | null
  initialStatus?: string | null
  onChanged?: () => void
}

export function PassengerCheckinActions(props: PassengerCheckinProps) {
  const access = useSessionAccess()
  return <PassengerCheckinContent key={JSON.stringify([access.userId, props.bookingId, props.cruiseId, props.passengerId, access.permissions])} {...props} />
}

function PassengerCheckinContent({
  passengerId,
  fullName,
  bookingStatus,
  bookingReference,
  participationStatus,
  cabinNumber,
  initialStatus,
  onChanged,
}: PassengerCheckinProps) {
  const access = useSessionAccess()
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const lock = useRef(false)
  const latestMutationVersionRef = useRef(0)
  const readSeqRef = useRef(0)
  const pendingRef = useRef<PendingStaffCheckinMutation | null>(null)
  const canRead = access.canDo('CHECKIN_READ')
  const actorId = access.userId

  const [result, setResult] = useState<CheckinRecord | null>(null)
  const [action, setAction] = useState<'start' | 'complete' | null>(null)
  const [emergencyName, setEmergencyName] = useState('')
  const [phoneCountryCode, setPhoneCountryCode] = useState('+84')
  const [emergencyPhone, setEmergencyPhone] = useState('')
  const [phoneError, setPhoneError] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [canStart, setCanStart] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const [pendingMutation, setPendingMutation] = useState<PendingStaffCheckinMutation | null>(null)
  const [recoveryNotice, setRecoveryNotice] = useState<{ tone: 'info' | 'warning' | 'success'; text: string } | null>(null)
  const [reading, setReading] = useState(canRead)

  useEffect(() => {
    pendingRef.current = pendingMutation
  }, [pendingMutation])

  const passengerInactive = Boolean(participationStatus && participationStatus !== 'Active')
  const cabinInfo = cabinDisplayLabel(cabinNumber)
  const mutationAllowedByContext = bookingStatus === 'Confirmed' && !passengerInactive

  function openContact() {
    setEmergencyName(result?.emergencyContactName ?? emergencyName)
    setEmergencyPhone(result?.emergencyContactPhone ?? emergencyPhone)
    setPhoneError('')
    setError('')
    setRecoveryNotice(null)
    setAction('start')
  }

  async function status() {
    if (lock.current || !canRead) return
    lock.current = true
    const seq = ++readSeqRef.current
    const versionAtStart = latestMutationVersionRef.current
    setBusy(true)
    setReading(true)
    setError('')
    try {
      const row = await checkinApi.status(passengerId)
      if (readSeqRef.current !== seq || latestMutationVersionRef.current !== versionAtStart) return
      setResult(row)
      setCanStart(!row || row.checkinStatus === 'NotStarted')

      const pending = pendingRef.current
      if (pending) {
        const resolution = classifyStaffCheckinRecovery(pending, row)
        if (resolution.resolved) {
          setUncertain(false)
          setPendingMutation(null)
          if (resolution.outcome === 'committed') {
            setAction(null)
            setEmergencyName('')
            setEmergencyPhone('')
            setPhoneError('')
            setRecoveryNotice({ tone: 'success', text: resolution.message })
            onChanged?.()
          } else {
            setRecoveryNotice({ tone: 'info', text: resolution.message })
          }
        } else {
          // Evidence mismatch: keep uncertain locked and preserve entered data so staff can inspect!
          setUncertain(true)
          setRecoveryNotice({ tone: 'warning', text: resolution.message })
        }
      } else {
        setUncertain(false)
      }
    } catch (reason) {
      if (readSeqRef.current !== seq || latestMutationVersionRef.current !== versionAtStart) return
      setError(checkinFailureMessage(reason))
    } finally {
      lock.current = false
      setBusy(false)
      setReading(false)
    }
  }

  useEffect(() => {
    if (!canRead) return
    let active = true
    const controller = new AbortController()
    const seq = ++readSeqRef.current
    const versionAtStart = latestMutationVersionRef.current
    void checkinApi.status(passengerId, controller.signal)
      .then(data => {
        // Prevent older async status read from overwriting a newer verified mutation result or clearing unresolved uncertainty
        if (!active || readSeqRef.current !== seq || latestMutationVersionRef.current !== versionAtStart) return
        setResult(data)
        setCanStart(!data || data.checkinStatus === 'NotStarted')
        if (!pendingRef.current) {
          setUncertain(false)
        }
        setError('')
      })
      .catch(reason => {
        if (!active || readSeqRef.current !== seq || latestMutationVersionRef.current !== versionAtStart) return
        setResult(null)
        setCanStart(false)
        setError(checkinFailureMessage(reason))
      })
      .finally(() => { if (active) setReading(false) })
    return () => { active = false; controller.abort() }
  }, [passengerId, canRead, actorId, initialStatus])

  async function submit() {
    if (!action || lock.current || uncertain || !mutationAllowedByContext || !access.canDo(action === 'start' ? 'CHECKIN_CREATE' : 'CHECKIN_UPDATE')) return
    let normalizedPhone = ''
    const trimmedName = emergencyName.trim()
    if (action === 'start') {
      if (!trimmedName || !emergencyPhone.trim()) {
        setError('Vui lòng nhập đầy đủ tên và số điện thoại người liên hệ khẩn cấp.')
        return
      }
      normalizedPhone = normalizeCheckinPhoneE164(phoneCountryCode, emergencyPhone)
      if (!/^\+[1-9]\d{6,14}$/.test(normalizedPhone)) {
        setPhoneError('Kiểm tra mã quốc gia và số điện thoại (7–15 chữ số). Ví dụ: +84912345678.')
        return
      }
      setPhoneError('')
    }
    lock.current = true
    setBusy(true)
    setError('')
    setRecoveryNotice(null)
    try {
      const row = action === 'start'
        ? await checkinApi.start(passengerId, trimmedName, normalizedPhone)
        : await checkinApi.complete(passengerId)
      if (!mounted.current) return
      if (action === 'start' ? !['InProgress', 'BoardingReady'].includes(row.checkinStatus) : row.checkinStatus !== 'BoardingReady') {
        throw new Error('Chưa xác nhận được kết quả. Hãy đọc lại trạng thái trước khi gửi lại.')
      }
      latestMutationVersionRef.current += 1
      readSeqRef.current += 1
      setResult(row)
      setCanStart(false)
      setUncertain(false)
      setPendingMutation(null)
      setAction(null)
      setEmergencyName('')
      setEmergencyPhone('')
      setPhoneError('')
      onChanged?.()
      try {
        const persisted = await checkinApi.status(passengerId)
        if (mounted.current) {
          if (!persisted) setError('Thao tác đã được ghi nhận nhưng chưa đọc lại được hồ sơ. Hãy tải lại trạng thái; không gửi lại thao tác.')
          else setResult(persisted)
        }
      } catch {
        if (mounted.current) setError('Thao tác đã được ghi nhận nhưng chưa tải lại được hồ sơ. Hãy đọc lại trạng thái; không gửi lại thao tác.')
      }
    } catch (reason) {
      const isUnknown = mutationOutcomeUnknown(reason)
      if (isUnknown) {
        setUncertain(true)
        setPendingMutation(
          action === 'start'
            ? { kind: 'start', expectedEmergencyName: trimmedName, expectedEmergencyPhone: normalizedPhone }
            : { kind: 'complete' },
        )
      }
      setError(checkinFailureMessage(reason))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return (
    <Panel title={`Check-in · ${fullName}`}>
      {bookingStatus !== 'Confirmed' && (
        <Notice title="Đặt chỗ chưa được xác nhận" tone="warning">
          Chỉ đặt chỗ đã xác nhận mới được làm thủ tục.
        </Notice>
      )}
      {passengerInactive && (
        <Notice title="Hành khách không còn tham gia" tone="warning">
          Hành khách không còn ở trạng thái đang tham gia chuyến này; không thể thực hiện thao tác check-in mới.
        </Notice>
      )}
      {!access.canDo('CHECKIN_READ') && (
        <Notice title="Chưa có quyền đọc hồ sơ Check-in">
          Không thể xác nhận trạng thái thủ tục khi chưa có quyền đọc hồ sơ.
        </Notice>
      )}
      {cabinInfo.knownMissing && bookingStatus === 'Confirmed' && !passengerInactive && result?.checkinStatus !== 'BoardingReady' && (
        <Notice title="Chưa phân bổ cabin vật lý" tone="warning">
          Nhân viên có thể ghi nhận liên hệ khẩn cấp trước. Thủ tục chỉ được hoàn tất (Sẵn sàng lên tàu) sau khi hành khách có phân bổ cabin vật lý hợp lệ.
        </Notice>
      )}
      {access.canDo('CHECKIN_READ') && (uncertain || Boolean(error)) && (
        <div className={styles.formActions}>
          <Button tone="secondary" disabled={busy} onClick={() => void status()}>
            Đọc lại trạng thái hành khách
          </Button>
          {uncertain && recoveryNotice?.tone === 'warning' && (
            <Button
              tone="secondary"
              disabled={busy}
              onClick={() => {
                setUncertain(false)
                setPendingMutation(null)
                setRecoveryNotice(null)
                setError('')
              }}
            >
              Đã đối chiếu khác biệt — mở khóa
            </Button>
          )}
        </div>
      )}
      {reading ? (
        <Loading label="Đang đọc trạng thái thủ tục…" />
      ) : (
        <RecordFacts
          entries={[
            ...(bookingReference ? [['Mã đặt chỗ', bookingReference]] as const : []),
            ['Cabin vật lý', cabinInfo.label],
            ['Thủ tục hành khách', result ? checkinLabels[result.checkinStatus] : canStart ? 'Chưa bắt đầu' : 'Chưa xác định'],
            ...(result?.emergencyContactName ? [['Liên hệ khẩn cấp', `${result.emergencyContactName}${result.emergencyContactPhone ? ` (${result.emergencyContactPhone})` : ''}`]] as const : []),
            ...(result?.startedAt ? [['Bắt đầu lúc', bookingWhen(result.startedAt)]] as const : []),
            ...(result?.completedAt ? [['Hoàn tất thủ tục', bookingWhen(result.completedAt)]] as const : []),
            ...(result?.boardingReadyAt ? [['Đủ điều kiện lên tàu từ', bookingWhen(result.boardingReadyAt)]] as const : []),
          ]}
        />
      )}
      {result?.checkinStatus === 'BoardingReady' && (
        <p className={styles.helper}>
          Hành khách đã đủ điều kiện lên tàu theo lần kiểm tra này. Đây chưa phải xác nhận hành khách đã lên tàu hoặc đã cấp thẻ NFC.
        </p>
      )}
      {result?.boardingBlockReason && (
        <Notice title="Điều kiện còn thiếu" tone="warning">
          {result.boardingBlockReason}
        </Notice>
      )}
      {recoveryNotice && (
        <Notice
          title={
            recoveryNotice.tone === 'success'
              ? 'Đã đối chiếu hồ sơ Check-in'
              : recoveryNotice.tone === 'warning'
                ? 'Thông tin đối chiếu chưa khớp'
                : 'Kết quả kiểm tra trạng thái'
          }
          tone={recoveryNotice.tone}
        >
          {recoveryNotice.text}
        </Notice>
      )}
      {error && !action && (
        <Notice title="Chưa cập nhật hoặc đọc được hồ sơ thủ tục" tone="error">
          {error}
        </Notice>
      )}
      {uncertain && !recoveryNotice && (
        <Notice title="Cần đối chiếu hồ sơ Check-in" tone="warning">
          Đọc lại trạng thái hành khách trước khi tiếp tục; chưa gửi lại thao tác.
        </Notice>
      )}
      <div className={styles.formActions}>
        {canRead && access.canDo('CHECKIN_CREATE') && canStart && (
          <Button disabled={busy || reading || uncertain || !mutationAllowedByContext} onClick={openContact}>
            Bắt đầu làm thủ tục
          </Button>
        )}
        {canRead && access.canDo('CHECKIN_CREATE') && result?.checkinStatus === 'InProgress' && (
          <Button tone="secondary" disabled={busy || reading || uncertain || !mutationAllowedByContext} onClick={openContact}>
            {!result.emergencyContactName || !result.emergencyContactPhone ? 'Bổ sung liên hệ khẩn cấp' : 'Chỉnh sửa liên hệ khẩn cấp'}
          </Button>
        )}
        {canRead && access.canDo('CHECKIN_UPDATE') && result?.checkinStatus === 'InProgress' && (
          <Button disabled={busy || reading || uncertain || !mutationAllowedByContext} onClick={() => { setError(''); setRecoveryNotice(null); setAction('complete') }}>
            Kiểm tra điều kiện lên tàu
          </Button>
        )}
      </div>
      {action && (
        <Modal
          quiet
          title={action === 'start' ? (canStart ? 'Bắt đầu làm thủ tục' : 'Liên hệ khẩn cấp') : 'Kiểm tra điều kiện lên tàu'}
          description={fullName}
          busy={busy}
          protectChanges={action === 'start' && Boolean(emergencyName || emergencyPhone)}
          onClose={() => { if (!busy) setAction(null) }}
          footer={
            <>
              <Button tone="secondary" autoWidth disabled={busy} data-overlay-dismiss onClick={() => setAction(null)}>
                Quay lại
              </Button>
              <Button
                autoWidth
                disabled={uncertain || (action === 'start' && (!emergencyName.trim() || !emergencyPhone.trim()))}
                busy={busy}
                onClick={() => void submit()}
              >
                {action === 'start' ? (canStart ? 'Bắt đầu làm thủ tục' : 'Lưu liên hệ khẩn cấp') : 'Kiểm tra và ghi nhận'}
              </Button>
            </>
          }
        >
          <p>
            {action === 'start'
              ? 'Ghi nhận người liên hệ khẩn cấp cho hành khách này.'
              : 'Hệ thống kiểm tra phân bổ cabin vật lý hợp lệ, hợp đồng vận chuyển, khoản phải thu trước khởi hành và liên hệ khẩn cấp. Chỉ ghi nhận đủ điều kiện lên tàu khi tất cả các kiểm tra đạt.'}
          </p>
          {action === 'start' && (
            <div className={styles.stack}>
              <Field htmlFor="checkin-emergency-name" label="Tên người liên hệ khẩn cấp *">
                <input
                  id="checkin-emergency-name"
                  required
                  disabled={busy}
                  value={emergencyName}
                  onChange={e => setEmergencyName(e.target.value)}
                  placeholder="Ví dụ: Lê Văn B"
                />
              </Field>
              <Field htmlFor="checkin-emergency-cc" label="Mã quốc gia">
                <select
                  id="checkin-emergency-cc"
                  disabled={busy}
                  value={phoneCountryCode}
                  onChange={e => { setPhoneCountryCode(e.target.value); if (phoneError) setPhoneError('') }}
                >
                  {CHECKIN_COUNTRY_CODES.map(([code, label]) => (
                    <option key={code} value={code}>{label}</option>
                  ))}
                </select>
              </Field>
              <Field
                htmlFor="checkin-emergency-phone"
                label="Số điện thoại liên hệ khẩn cấp *"
                hint="Chọn mã quốc gia; có thể nhập số trong nước hoặc số bắt đầu bằng +."
                error={phoneError || undefined}
              >
                <input
                  id="checkin-emergency-phone"
                  type="tel"
                  required
                  disabled={busy}
                  aria-invalid={Boolean(phoneError)}
                  value={emergencyPhone}
                  onChange={e => { setEmergencyPhone(e.target.value); if (phoneError) setPhoneError('') }}
                  placeholder="Ví dụ: 0912345678 hoặc +84912345678"
                />
              </Field>
            </div>
          )}
          {error && (
            <Notice title={uncertain ? 'Chưa xác nhận được kết quả' : 'Chưa cập nhật được'} tone={uncertain ? 'warning' : 'error'}>
              {error}
            </Notice>
          )}
          {uncertain && (
            <Button tone="secondary" disabled={busy} onClick={() => void status()}>
              Đối chiếu trạng thái vừa gửi
            </Button>
          )}
        </Modal>
      )}
    </Panel>
  )
}

/** Retained lookup entry point; the Check-in navigation now opens a Departure manifest first. */
export function CheckinDesk() {
  const access = useSessionAccess()
  const lock = useRef(false)
  const [reference, setReference] = useState('')
  const [email, setEmail] = useState('')
  const [booking, setBooking] = useState<BookingDetail | null>(null)
  const [selected, setSelected] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function refreshBooking(refCode: string, contactEmail: string) {
    const saved = decodeBookingDetail(await apiRequest('/booking/lookup', {
      query: { reference: refCode.trim(), email: contactEmail.trim() },
    }))
    if (saved.bookingReference.toLocaleLowerCase('vi') !== refCode.trim().toLocaleLowerCase('vi')) {
      throw new Error('Kết quả tra cứu không khớp mã đặt chỗ đã nhập. Kiểm tra lại trước khi làm thủ tục.')
    }
    setBooking(saved)
  }

  async function lookup(event: FormEvent) {
    event.preventDefault()
    if (lock.current || !reference.trim() || !email.trim()) return
    lock.current = true
    setBusy(true)
    setError('')
    setBooking(null)
    setSelected('')
    try {
      await refreshBooking(reference, email)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Chưa tra cứu được đặt chỗ.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  const passenger = booking?.passengers.find(p => p.bookingPassengerId === selected)
  return (
    <div className={styles.checkinDesk}>
      <aside className={styles.checkinSearch}>
        <Panel title="Tra cứu tại quầy">
          <form onSubmit={lookup} className={styles.deskLookup}>
            <Field htmlFor="desk-reference" label="Mã đặt chỗ">
              <input id="desk-reference" required disabled={busy} value={reference} onChange={e => setReference(e.target.value)} />
            </Field>
            <Field htmlFor="desk-email" label="Email người đại diện">
              <input id="desk-email" required type="email" disabled={busy} value={email} onChange={e => setEmail(e.target.value)} />
            </Field>
            <Button type="submit" disabled={busy}>Tra cứu đặt chỗ</Button>
          </form>
        </Panel>
      </aside>
      <div className={styles.checkinRecords}>
        {error && <Notice title="Chưa tra cứu được" tone="error">{error}</Notice>}
        {booking && (
          <Panel title={booking.bookingReference}>
            <p>{booking.cruiseName}</p>
            <DataTable label="Hành khách làm thủ tục" headers={['Hành khách', 'Cabin', 'Trạng thái', 'Thao tác']}>
              {booking.passengers.map(p => (
                <tr key={p.bookingPassengerId}>
                  <td>{p.fullName}</td>
                  <td>{p.cabinNumber || 'Chưa phân Cabin'}</td>
                  <td>{p.participationStatus === 'Active' ? 'Đang tham gia' : 'Đã hủy'}</td>
                  <td>
                    {access.canDo('CHECKIN_READ') && (
                      <Button tone="secondary" disabled={busy} onClick={() => setSelected(p.bookingPassengerId)}>
                        Xem thủ tục
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </DataTable>
          </Panel>
        )}
        {passenger && booking && (
          <PassengerCheckinActions
            key={passenger.bookingPassengerId}
            passengerId={passenger.bookingPassengerId}
            fullName={passenger.fullName}
            bookingStatus={booking.bookingStatus}
            bookingId={booking.bookingId}
            bookingReference={booking.bookingReference}
            cruiseId={booking.cruiseId}
            participationStatus={passenger.participationStatus}
            cabinId={passenger.cabinId ?? null}
            cabinNumber={passenger.cabinNumber ?? null}
            cabinSelectionMode={passenger.cabinSelectionMode ?? null}
            onChanged={() => { void refreshBooking(reference, email).catch(() => {}) }}
          />
        )}
        {!booking && !busy && !error && <Empty title="Chưa chọn hành khách" />}
      </div>
    </div>
  )
}
