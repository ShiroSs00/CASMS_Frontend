import { useCallback, useEffect, useRef, useState } from 'react'
import { useSessionAccess } from '@/shared/auth'
import { Badge, Button, Field, Modal, Notice, Panel } from '@/shared/ui'
import {
  checkinApi,
  checkinFailureMessage,
  classifyCheckinRecovery,
  isDefinitiveCheckinRejection,
  type CheckinRecord,
  type CheckinStatus,
  type PendingCheckinMutation,
} from '../api/checkin-api'
import type { BookingDetail } from '../api/real-booking-api'
import { bookingWhen } from '../model/real-booking-view'
import styles from './LiveBooking.module.css'

const PHONE_COUNTRY_CODES = [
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

const UNKNOWN_MUTATION_MESSAGE =
  'Chưa xác minh được kết quả cập nhật thủ tục. Vui lòng kiểm tra lại trạng thái trước khi tiếp tục.'

const CABIN_NOT_ALLOCATED_MESSAGE =
  'Bạn có thể khai báo liên hệ khẩn cấp ngay. Thủ tục chỉ được hoàn tất sau khi cabin vật lý được phân bổ hợp lệ.'

const PAYMENT_INCOMPLETE_MESSAGE =
  'Bạn chưa hoàn tất khoản thanh toán cần thiết trước khởi hành. Vui lòng kiểm tra thông tin thanh toán.'

const BOARDING_READY_MESSAGE =
  'Đã hoàn tất thủ tục trực tuyến. Vui lòng làm theo hướng dẫn tại cảng để thực hiện các bước lên tàu tiếp theo.'

function buildE164Phone(countryCode: string, rawInput: string): string {
  const cleaned = rawInput.trim().replace(/[\s\-().]+/g, '')
  if (!cleaned) return ''
  if (cleaned.startsWith('+')) return cleaned
  if (cleaned.startsWith('00')) return '+' + cleaned.slice(2)
  const withoutLeadingZero = cleaned.startsWith('0') ? cleaned.slice(1) : cleaned
  return `${countryCode}${withoutLeadingZero}`
}

const CHECKIN_LABELS: Record<CheckinStatus, string> = {
  NotStarted: 'Chưa bắt đầu',
  InProgress: 'Đang thực hiện',
  NeedsReview: 'Cần đối chiếu tại quầy',
  Completed: 'Đã hoàn tất',
  BoardingReady: 'Sẵn sàng lên tàu',
}

function checkinTone(status: CheckinStatus): 'neutral' | 'warning' | 'success' | 'error' {
  if (status === 'BoardingReady' || status === 'Completed') return 'success'
  if (status === 'InProgress' || status === 'NeedsReview') return 'warning'
  return 'neutral'
}

type StatusLoadState = 'loading' | 'loaded' | 'absent' | 'forbidden' | 'error'

function PassengerOnlineCheckinRow({
  bookingId,
  passengerId,
  fullName,
  cabinId,
  cabinNumber,
  cabinSelectionMode,
  contractAccepted,
  paymentSettledKnownFalse,
  canCheckinWindow,
  departed,
  shouldAutoLoad,
  onRefreshBooking,
}: {
  bookingId: string
  passengerId: string
  fullName: string
  cabinId: string | null
  cabinNumber: string | null
  cabinSelectionMode: string | null
  contractAccepted: boolean
  paymentSettledKnownFalse: boolean
  canCheckinWindow: boolean
  departed: boolean
  shouldAutoLoad: boolean
  onRefreshBooking?: () => void
}) {
  const access = useSessionAccess()
  const scopeKey = `${access.userId ?? 'anon'}::${bookingId}::${passengerId}`
  const canRead = access.permissions.includes('CHECKIN_READ')
  const canCreate = access.permissions.includes('CHECKIN_CREATE')
  const canUpdate = access.permissions.includes('CHECKIN_UPDATE')

  const lockRef = useRef(false)
  const scopeRef = useRef(scopeKey)
  const readSeqRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)
  const unresolvedRef = useRef<PendingCheckinMutation | null>(null)

  const [loadState, setLoadState] = useState<StatusLoadState>('loading')
  const [record, setRecord] = useState<CheckinRecord | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [recoveryNotice, setRecoveryNotice] = useState<{ tone: 'info' | 'warning' | 'success'; text: string } | null>(null)
  const [unresolvedMutation, setUnresolvedMutation] = useState<PendingCheckinMutation | null>(null)
  const [modalAction, setModalAction] = useState<'start' | 'complete' | null>(null)
  const [emergencyName, setEmergencyName] = useState('')
  const [phoneCountryCode, setPhoneCountryCode] = useState('+84')
  const [emergencyPhone, setEmergencyPhone] = useState('')
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; phone?: string }>({})

  useEffect(() => {
    unresolvedRef.current = unresolvedMutation
  }, [unresolvedMutation])

  useEffect(() => {
    scopeRef.current = scopeKey
    readSeqRef.current += 1
    abortRef.current?.abort()
    abortRef.current = null
    lockRef.current = false
    return () => {
      abortRef.current?.abort()
    }
  }, [scopeKey])

  const loadStatus = useCallback(async (alsoRefreshBooking = false) => {
    if (!canRead) return
    if (alsoRefreshBooking) onRefreshBooking?.()
    const capturedScope = scopeRef.current
    const seq = ++readSeqRef.current
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    setLoadState(prev => (prev === 'loaded' ? 'loaded' : 'loading'))
    setError('')
    try {
      const result = await checkinApi.status(passengerId, controller.signal)
      if (scopeRef.current !== capturedScope || readSeqRef.current !== seq) return

      if (result.kind === 'loaded') {
        setRecord(result.record)
        setLoadState('loaded')
      } else if (result.kind === 'absent') {
        setRecord(null)
        setLoadState('absent')
      } else {
        setRecord(null)
        setLoadState('forbidden')
        setError(result.message)
      }

      const pending = unresolvedRef.current
      if (pending) {
        const resolution = classifyCheckinRecovery(pending, result)
        if (resolution.outcome !== 'mismatch' && resolution.outcome !== 'forbidden') setUnresolvedMutation(null)
        if (resolution.outcome === 'committed') {
          setEmergencyName('')
          setEmergencyPhone('')
          setFieldErrors({})
          setRecoveryNotice({ tone: 'success', text: resolution.message })
        } else if (resolution.outcome === 'mismatch') {
          setRecoveryNotice({ tone: 'warning', text: resolution.message })
        } else if (resolution.outcome === 'not_committed') {
          setRecoveryNotice({ tone: 'info', text: resolution.message })
        } else {
          setRecoveryNotice(null)
        }
      }
    } catch {
      if (controller.signal.aborted || scopeRef.current !== capturedScope || readSeqRef.current !== seq) return
      // Never fabricate NotStarted on network/server/decode error (even after departure).
      // Preserve any previously verified historical record instead of overwriting it.
      setLoadState(prev => (prev === 'loaded' ? 'loaded' : 'error'))
      setError(
        unresolvedRef.current
          ? UNKNOWN_MUTATION_MESSAGE
          : 'Chưa thể kiểm tra trạng thái check-in lúc này. Vui lòng thử lại.',
      )
    }
  }, [canRead, onRefreshBooking, passengerId])

  useEffect(() => {
    if (!shouldAutoLoad) return
    const timer = window.setTimeout(() => { void loadStatus(false) }, 0)
    return () => window.clearTimeout(timer)
  }, [loadStatus, shouldAutoLoad, scopeKey])

  async function submitAction() {
    if (!modalAction || lockRef.current || unresolvedMutation) return
    if (!access.userId) {
      setError('Phiên đăng nhập chưa sẵn sàng. Vui lòng tải lại trang.')
      return
    }
    const capturedScope = scopeRef.current
    let normalizedE164 = ''
    const trimmedName = emergencyName.trim()
    if (modalAction === 'start') {
      const nextErrors: { name?: string; phone?: string } = {}
      normalizedE164 = buildE164Phone(phoneCountryCode, emergencyPhone)
      if (!trimmedName) nextErrors.name = 'Nhập tên người liên hệ khẩn cấp.'
      if (!emergencyPhone.trim()) nextErrors.phone = 'Nhập số điện thoại liên hệ khẩn cấp.'
      else if (!/^\+[1-9]\d{6,14}$/.test(normalizedE164)) {
        nextErrors.phone = 'Số điện thoại không đúng chuẩn quốc tế E.164 (7–15 chữ số, VD: +84912345678).'
      }
      setFieldErrors(nextErrors)
      if (Object.keys(nextErrors).length > 0) return
    }

    lockRef.current = true
    setBusy(true)
    setError('')
    setRecoveryNotice(null)
    try {
      const updated = modalAction === 'start'
        ? await checkinApi.start(passengerId, trimmedName, normalizedE164)
        : await checkinApi.complete(passengerId)
      if (scopeRef.current !== capturedScope) return
      readSeqRef.current += 1
      abortRef.current?.abort()
      setRecord(updated)
      setLoadState('loaded')
      setUnresolvedMutation(null)
      setModalAction(null)
      setEmergencyName('')
      setEmergencyPhone('')
      setFieldErrors({})
      onRefreshBooking?.()
      void loadStatus(false)
    } catch (reason) {
      if (scopeRef.current !== capturedScope) return
      if (isDefinitiveCheckinRejection(reason)) {
        // Definitive Backend business/validation rejection: keep user input for corrected retry.
        setError(checkinFailureMessage(reason))
      } else {
        // Unknown outcome (network drop, timeout, 5xx, malformed or mismatched response):
        // Do NOT fabricate success and do NOT report definitive failure.
        setUnresolvedMutation(
          modalAction === 'start'
            ? { kind: 'start', expectedEmergencyName: trimmedName, expectedEmergencyPhone: normalizedE164 }
            : { kind: 'complete' },
        )
        setModalAction(null)
        setError('')
        setRecoveryNotice({ tone: 'warning', text: UNKNOWN_MUTATION_MESSAGE })
      }
    } finally {
      if (scopeRef.current === capturedScope) {
        lockRef.current = false
        setBusy(false)
      }
    }
  }

  const verifiedStatus: CheckinStatus | null =
    loadState === 'loaded' && record
      ? record.checkinStatus
      : loadState === 'absent'
        ? 'NotStarted'
        : null

  const hasPhysicalCabin = Boolean(cabinId && cabinNumber)
  const awaitingCabinAllocation = !hasPhysicalCabin && (cabinSelectionMode === 'CATEGORY_HOLD' || !cabinNumber)
  const isLoading = loadState === 'loading'
  const isForbidden = loadState === 'forbidden'
  const isError = loadState === 'error'
  const hasUnresolved = unresolvedMutation !== null

  const badgeLabel = isLoading
    ? 'Đang kiểm tra…'
    : isForbidden
      ? 'Không có quyền thao tác'
      : isError
        ? 'Chưa xác minh được trạng thái'
        : verifiedStatus
          ? CHECKIN_LABELS[verifiedStatus]
          : 'Chưa xác minh được trạng thái'

  const badgeTone: 'neutral' | 'warning' | 'success' | 'error' = isLoading
    ? 'neutral'
    : isForbidden
      ? 'neutral'
      : isError || hasUnresolved
        ? 'warning'
        : verifiedStatus
          ? checkinTone(verifiedStatus)
          : 'warning'

  return (
    <div
      data-testid={`online-checkin-row-${passengerId}`}
      style={{
        display: 'grid',
        gap: '12px',
        padding: '16px',
        border: '1px solid var(--border-default, #D5E0E4)',
        borderRadius: '12px',
        background: 'var(--surface-default, #FFFFFF)',
      }}
    >
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <strong>{fullName}</strong>
            {hasPhysicalCabin ? (
              <span style={{ color: 'var(--text-secondary, #506777)', fontSize: '13px' }}>· Cabin {cabinNumber}</span>
            ) : awaitingCabinAllocation ? (
              <Badge label="Đang chờ phân bổ cabin vật lý" tone="warning" />
            ) : null}
            <Badge label={badgeLabel} tone={badgeTone} />
          </div>

          {record?.emergencyContactName && record?.emergencyContactPhone && (
            <small style={{ color: 'var(--text-secondary, #506777)' }}>
              Đã khai báo liên hệ khẩn cấp: <strong>{record.emergencyContactName}</strong> ({record.emergencyContactPhone})
            </small>
          )}

          {verifiedStatus === 'BoardingReady' && (
            <small style={{ color: 'var(--success, #167347)', fontWeight: 500 }}>
              {BOARDING_READY_MESSAGE}
            </small>
          )}

          {!departed && verifiedStatus !== 'BoardingReady' && !isForbidden && !hasPhysicalCabin && (
            <small style={{ color: 'var(--warn, #995700)' }}>
              {CABIN_NOT_ALLOCATED_MESSAGE}
            </small>
          )}

          {!departed && verifiedStatus !== 'BoardingReady' && !isForbidden && !contractAccepted && (
            <small style={{ color: 'var(--warn, #995700)' }}>
              Hợp đồng vận chuyển chưa được chấp nhận. Vui lòng hoàn tất xác nhận hợp đồng trước khi hoàn tất check-in.
            </small>
          )}

          {!departed && verifiedStatus !== 'BoardingReady' && !isForbidden && paymentSettledKnownFalse && (
            <small style={{ color: 'var(--warn, #995700)' }}>
              {PAYMENT_INCOMPLETE_MESSAGE}
            </small>
          )}

          {record?.boardingBlockReason && (
            <small style={{ color: 'var(--warn, #995700)' }}>{record.boardingBlockReason}</small>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {!departed && !isForbidden && !hasUnresolved && verifiedStatus === 'NotStarted' && canCreate && (
            <Button
              size="compact"
              autoWidth
              disabled={isLoading || busy || !canCheckinWindow}
              onClick={() => { setError(''); setRecoveryNotice(null); setFieldErrors({}); setModalAction('start') }}
            >
              Bắt đầu Check-in online
            </Button>
          )}
          {!departed && !isForbidden && !hasUnresolved && verifiedStatus === 'InProgress' && canUpdate && (
            <Button
              size="compact"
              autoWidth
              disabled={isLoading || busy || !canCheckinWindow || !hasPhysicalCabin}
              onClick={() => { setError(''); setRecoveryNotice(null); setFieldErrors({}); setModalAction('complete') }}
            >
              Hoàn tất Check-in online
            </Button>
          )}
          {hasUnresolved ? (
            <Button
              size="compact"
              autoWidth
              disabled={isLoading || busy}
              onClick={() => void loadStatus(true)}
            >
              Kiểm tra lại trạng thái
            </Button>
          ) : (
            <Button
              tone="secondary"
              size="compact"
              autoWidth
              disabled={isLoading || busy}
              onClick={() => void loadStatus(true)}
            >
              Làm mới thông tin
            </Button>
          )}
        </div>
      </div>

      {recoveryNotice && (
        <Notice
          title={
            recoveryNotice.tone === 'success'
              ? 'Đã xác minh trạng thái thủ tục'
              : recoveryNotice.tone === 'warning'
                ? 'Cần kiểm tra lại trạng thái thủ tục'
                : 'Thông báo kiểm tra trạng thái'
          }
          tone={recoveryNotice.tone}
        >
          {recoveryNotice.text}
        </Notice>
      )}

      {error && !modalAction && (
        <Notice title="Không thể thực hiện" tone="error">
          {error}
        </Notice>
      )}

      {modalAction && (
        <Modal
          title={modalAction === 'start' ? 'Bắt đầu check-in trực tuyến' : 'Hoàn tất check-in trực tuyến'}
          description={fullName}
          busy={busy}
          onClose={() => { if (!busy) setModalAction(null) }}
          footer={
            <>
              <Button tone="secondary" autoWidth data-overlay-dismiss onClick={() => setModalAction(null)}>
                Quay lại
              </Button>
              <Button
                autoWidth
                busy={busy}
                onClick={() => void submitAction()}
              >
                {modalAction === 'start' ? 'Lưu & bắt đầu' : 'Xác nhận hoàn tất'}
              </Button>
            </>
          }
        >
          {modalAction === 'start' ? (
            <form
              className={styles.stack}
              noValidate
              onSubmit={e => { e.preventDefault(); void submitAction() }}
            >
              <p>Khai báo thông tin người liên hệ khẩn cấp để khởi tạo hồ sơ check-in lên tàu.</p>
              <Field htmlFor={`online-em-name-${passengerId}`} label="Tên người liên hệ khẩn cấp *" error={fieldErrors.name}>
                <input
                  id={`online-em-name-${passengerId}`}
                  required
                  disabled={busy}
                  aria-invalid={Boolean(fieldErrors.name)}
                  value={emergencyName}
                  onChange={e => { setEmergencyName(e.target.value); if (fieldErrors.name) setFieldErrors(prev => ({ ...prev, name: undefined })) }}
                  placeholder="Ví dụ: Lê Văn B"
                />
              </Field>
              <Field htmlFor={`online-em-cc-${passengerId}`} label="Mã quốc gia">
                <select
                  id={`online-em-cc-${passengerId}`}
                  disabled={busy}
                  value={phoneCountryCode}
                  onChange={e => { setPhoneCountryCode(e.target.value); if (fieldErrors.phone) setFieldErrors(prev => ({ ...prev, phone: undefined })) }}
                >
                  {PHONE_COUNTRY_CODES.map(([code, label]) => (
                    <option key={code} value={code}>{label}</option>
                  ))}
                </select>
              </Field>
              <Field
                htmlFor={`online-em-phone-${passengerId}`}
                label="Số điện thoại liên hệ khẩn cấp *"
                hint="Nhập số di động kèm mã quốc gia hoặc số nội địa (VD: 0912345678)."
                error={fieldErrors.phone}
              >
                <input
                  id={`online-em-phone-${passengerId}`}
                  type="tel"
                  required
                  disabled={busy}
                  aria-invalid={Boolean(fieldErrors.phone)}
                  value={emergencyPhone}
                  onChange={e => { setEmergencyPhone(e.target.value); if (fieldErrors.phone) setFieldErrors(prev => ({ ...prev, phone: undefined })) }}
                  placeholder="Ví dụ: 0912345678 hoặc +84912345678"
                />
              </Field>
            </form>
          ) : (
            <p>
              Hệ thống sẽ kiểm tra điều kiện phân bổ cabin vật lý, hợp đồng vận chuyển, khoản thanh toán trước khởi hành và liên hệ khẩn cấp trước khi chuyển sang trạng thái
              <strong> Sẵn sàng lên tàu</strong>.
            </p>
          )}
          {error && <Notice title="Chưa thực hiện được" tone="error">{error}</Notice>}
        </Modal>
      )}
    </div>
  )
}

export function OnlineCheckinPanel({
  booking,
  onRefreshBooking,
}: {
  booking: BookingDetail
  onRefreshBooking?: () => void
}) {
  const access = useSessionAccess()
  const [nowMs, setNowMs] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  if (booking.bookingStatus !== 'Confirmed' || !access.permissions.includes('CHECKIN_READ')) return null

  const activePassengers = booking.passengers.filter(p => p.participationStatus === 'Active')
  if (!activePassengers.length) return null

  const departureMs = booking.departureDatetime ? Date.parse(booking.departureDatetime) : NaN
  const scheduleValid = Number.isFinite(departureMs)
  const threeHoursMs = 3 * 60 * 60 * 1000
  const opensAtIso = scheduleValid ? new Date(departureMs - threeHoursMs).toISOString() : null
  // Approved online window: [scheduledDeparture - 3 hours, scheduledDeparture)
  const inWindow = scheduleValid && nowMs >= departureMs - threeHoursMs && nowMs < departureMs
  const departed = scheduleValid && nowMs >= departureMs

  const contractAccepted = booking.contractStatus === 'Accepted'
  const paymentSettledKnownFalse =
    booking.fullyPaid === false
    || (typeof booking.outstandingBalance === 'number' && booking.outstandingBalance > 0)

  return (
    <Panel title="Làm thủ tục Check-in trực tuyến">
      <div className={styles.stack}>
        {!scheduleValid ? (
          <Notice title="Chưa xác định được khung giờ Check-in trực tuyến" tone="warning">
            Chưa có giờ khởi hành hợp lệ từ hệ thống để xác định điều kiện làm thủ tục trực tuyến. Trạng thái hiện có của từng hành khách vẫn được hiển thị bên dưới.
          </Notice>
        ) : departed ? (
          <Notice title="Chuyến đã qua giờ khởi hành" tone="info">
            Cửa sổ check-in trực tuyến đã đóng. Bạn vẫn có thể xem lại trạng thái thủ tục đã ghi nhận bên dưới hoặc liên hệ quầy hỗ trợ tại cảng nếu cần trợ giúp.
          </Notice>
        ) : !inWindow ? (
          <Notice title="Cửa sổ Check-in trực tuyến mở trước giờ khởi hành 3 giờ" tone="info">
            Trạng thái thực tế của từng hành khách được hiển thị bên dưới.
            {opensAtIso ? <> Thời điểm mở check-in trực tuyến: <strong>{bookingWhen(opensAtIso)}</strong>.</> : null}
          </Notice>
        ) : (
          <Notice title="Đang trong khung giờ Check-in trực tuyến" tone="success">
            Chuyến khởi hành trong vòng 3 giờ tới. Người đại diện đặt chỗ có thể khai báo liên hệ khẩn cấp và hoàn tất thủ tục sẵn sàng lên tàu cho mình và khách đi cùng khi đủ điều kiện.
          </Notice>
        )}
        {activePassengers.map(person => (
          <PassengerOnlineCheckinRow
            key={`${access.userId ?? 'anon'}-${booking.bookingId}-${person.bookingPassengerId}`}
            bookingId={booking.bookingId}
            passengerId={person.bookingPassengerId}
            fullName={person.fullName}
            cabinId={person.cabinId ?? null}
            cabinNumber={person.cabinNumber ?? null}
            cabinSelectionMode={person.cabinSelectionMode ?? null}
            contractAccepted={contractAccepted}
            paymentSettledKnownFalse={paymentSettledKnownFalse}
            canCheckinWindow={inWindow}
            departed={departed}
            shouldAutoLoad={true}
            onRefreshBooking={onRefreshBooking}
          />
        ))}
      </div>
    </Panel>
  )
}
