import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, apiRequest } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Badge, Button, Field, Modal, Notice, Panel } from '@/shared/ui'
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

function buildE164Phone(countryCode: string, rawInput: string): string {
  const cleaned = rawInput.trim().replace(/[\s\-().]+/g, '')
  if (!cleaned) return ''
  if (cleaned.startsWith('+')) return cleaned
  if (cleaned.startsWith('00')) return '+' + cleaned.slice(2)
  const withoutLeadingZero = cleaned.startsWith('0') ? cleaned.slice(1) : cleaned
  return `${countryCode}${withoutLeadingZero}`
}

type CheckinRecord = {
  checkinStatus: string
  boardingBlockReason?: string | null
}

const CHECKIN_LABELS: Record<string, string> = {
  NotStarted: 'Chưa bắt đầu',
  InProgress: 'Đang thực hiện',
  NeedsReview: 'Cần đối chiếu tại quầy',
  Completed: 'Đã hoàn tất',
  BoardingReady: 'Sẵn sàng lên tàu',
}

function checkinTone(status: string): 'neutral' | 'warning' | 'success' | 'error' {
  if (status === 'BoardingReady' || status === 'Completed') return 'success'
  if (status === 'InProgress' || status === 'NeedsReview') return 'warning'
  return 'neutral'
}

function PassengerOnlineCheckinRow({
  passengerId,
  fullName,
  cabinNumber,
  cabinSelectionMode,
  canCheckinWindow,
  departed,
  shouldAutoLoad,
}: {
  passengerId: string
  fullName: string
  cabinNumber: string | null
  cabinSelectionMode: string | null
  canCheckinWindow: boolean
  departed: boolean
  shouldAutoLoad: boolean
}) {
  const access = useSessionAccess()
  const canRead = access.permissions.includes('CHECKIN_READ')
  const canCreate = access.permissions.includes('CHECKIN_CREATE')
  const canUpdate = access.permissions.includes('CHECKIN_UPDATE')
  const lockRef = useRef(false)
  const [record, setRecord] = useState<CheckinRecord | null>(null)
  const [forbiddenSelfOnly, setForbiddenSelfOnly] = useState(false)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [modalAction, setModalAction] = useState<'start' | 'complete' | null>(null)
  const [emergencyName, setEmergencyName] = useState('')
  const [phoneCountryCode, setPhoneCountryCode] = useState('+84')
  const [emergencyPhone, setEmergencyPhone] = useState('')
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; phone?: string }>({})

  const loadStatus = useCallback(async () => {
    if (!canRead) return
    setLoading(true)
    setError('')
    setForbiddenSelfOnly(false)
    try {
      const data = await apiRequest<CheckinRecord>(`/checkin/passenger/${encodeURIComponent(passengerId)}/status`)
      setRecord({
        checkinStatus: data?.checkinStatus ?? 'NotStarted',
        boardingBlockReason: data?.boardingBlockReason ?? null,
      })
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 404) {
        setRecord({ checkinStatus: 'NotStarted', boardingBlockReason: null })
      } else if (reason instanceof ApiError && reason.status === 403) {
        setForbiddenSelfOnly(true)
        setRecord(null)
      } else if (departed) {
        setRecord({ checkinStatus: 'NotStarted', boardingBlockReason: null })
      } else {
        setError('Chưa thể kiểm tra trạng thái check-in lúc này. Vui lòng thử lại.')
      }
    } finally {
      setLoading(false)
    }
  }, [canRead, departed, passengerId])

  useEffect(() => {
    if (!shouldAutoLoad) return
    const timer = window.setTimeout(() => { void loadStatus() }, 0)
    return () => window.clearTimeout(timer)
  }, [loadStatus, shouldAutoLoad])

  async function submitAction() {
    if (!modalAction || lockRef.current) return
    let normalizedE164 = ''
    if (modalAction === 'start') {
      const nextErrors: { name?: string; phone?: string } = {}
      const trimmedName = emergencyName.trim()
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
    try {
      const query = modalAction === 'start'
        ? { emergencyContactName: emergencyName.trim(), emergencyContactPhone: normalizedE164 }
        : undefined
      const data = await apiRequest<CheckinRecord>(
        `/checkin/passenger/${encodeURIComponent(passengerId)}/${modalAction}`,
        { method: 'POST', query },
      )
      setRecord({
        checkinStatus: data?.checkinStatus ?? (modalAction === 'start' ? 'InProgress' : 'BoardingReady'),
        boardingBlockReason: data?.boardingBlockReason ?? null,
      })
      setModalAction(null)
      setEmergencyName('')
      setEmergencyPhone('')
      setFieldErrors({})
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Chưa cập nhật được thủ tục check-in.')
    } finally {
      lockRef.current = false
      setBusy(false)
    }
  }

  const status = record?.checkinStatus ?? 'NotStarted'
  const awaitingCabinAllocation = !cabinNumber && cabinSelectionMode === 'CATEGORY_HOLD'

  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '12px',
        padding: '14px 16px',
        border: '1px solid var(--border-soft, #D5E0E4)',
        borderRadius: '10px',
        background: 'var(--surface, #FFFFFF)',
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <strong>{fullName}</strong>
          {cabinNumber ? (
            <span style={{ color: 'var(--muted, #506777)', fontSize: '13px' }}>· Cabin {cabinNumber}</span>
          ) : awaitingCabinAllocation ? (
            <Badge label="Đang chờ phân bổ cabin vật lý" tone="warning" />
          ) : null}
          <Badge
            label={
              loading
                ? 'Đang kiểm tra…'
                : forbiddenSelfOnly
                  ? 'Không có quyền thao tác'
                  : (CHECKIN_LABELS[status] ?? status)
            }
            tone={forbiddenSelfOnly ? 'neutral' : checkinTone(status)}
          />
        </div>
        {awaitingCabinAllocation && status !== 'BoardingReady' && (
          <small style={{ color: 'var(--warn, #995700)' }}>
            Bạn có thể khai báo liên hệ khẩn cấp trước. Hệ thống yêu cầu phân bổ cabin vật lý trước khi hoàn tất check-in (Sẵn sàng lên tàu).
          </small>
        )}
        {record?.boardingBlockReason && (
          <small style={{ color: 'var(--warn, #995700)' }}>{record.boardingBlockReason}</small>
        )}
        {error && <small role="alert" style={{ color: 'var(--danger, #B42318)' }}>{error}</small>}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        {!departed && !forbiddenSelfOnly && status === 'NotStarted' && canCreate && (
          <Button
            size="compact"
            autoWidth
            disabled={loading || busy || !canCheckinWindow}
            onClick={() => { setError(''); setFieldErrors({}); setModalAction('start') }}
          >
            Bắt đầu Check-in online
          </Button>
        )}
        {!departed && !forbiddenSelfOnly && status === 'InProgress' && canUpdate && (
          <Button
            size="compact"
            autoWidth
            disabled={loading || busy || !canCheckinWindow || !cabinNumber}
            onClick={() => { setError(''); setFieldErrors({}); setModalAction('complete') }}
          >
            Hoàn tất Check-in online
          </Button>
        )}
        {!departed && (
          <Button tone="secondary" size="compact" autoWidth disabled={loading || busy} onClick={() => void loadStatus()}>
            Làm mới
          </Button>
        )}
      </div>

      {modalAction && (
        <Modal
          title={modalAction === 'start' ? 'Bắt đầu check-in trực tuyến' : 'Hoàn tất check-in trực tuyến'}
          description={fullName}
          busy={busy}
          onClose={() => setModalAction(null)}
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
              Xác nhận thông tin hành khách, hợp đồng vận chuyển và liên hệ khẩn cấp đã đầy đủ để chuyển sang trạng thái
              <strong> Sẵn sàng lên tàu</strong>.
            </p>
          )}
          {error && <Notice title="Chưa thực hiện được" tone="error">{error}</Notice>}
        </Modal>
      )}
    </div>
  )
}

export function OnlineCheckinPanel({ booking }: { booking: BookingDetail }) {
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
  const threeHoursMs = 3 * 60 * 60 * 1000
  const opensAtIso = Number.isFinite(departureMs) ? new Date(departureMs - threeHoursMs).toISOString() : null
  const inWindow = Number.isFinite(departureMs) && departureMs > nowMs && departureMs - nowMs <= threeHoursMs
  const departed = Number.isFinite(departureMs) && departureMs <= nowMs

  return (
    <Panel title="Làm thủ tục Check-in trực tuyến">
      <div className={styles.stack}>
        {departed ? (
          <Notice title="Chuyến đã qua giờ khởi hành" tone="info">
            Cửa sổ check-in trực tuyến đã đóng. Vui lòng liên hệ quầy hỗ trợ tại cảng nếu cần trợ giúp.
          </Notice>
        ) : !inWindow ? (
          <Notice title="Cửa sổ Check-in trực tuyến mở trước giờ khởi hành 3 giờ" tone="info">
            Trạng thái thực tế của từng hành khách được hiển thị bên dưới.
            {opensAtIso ? <> Thời điểm mở check-in trực tuyến: <strong>{bookingWhen(opensAtIso)}</strong>.</> : null}
          </Notice>
        ) : (
          <Notice title="Đang trong khung giờ Check-in trực tuyến" tone="success">
            Chuyến khởi hành trong vòng 3 giờ tới. Người đại diện đặt chỗ có thể hoàn tất khai báo liên hệ khẩn cấp và xác nhận sẵn sàng lên tàu cho mình và khách đi cùng ngay tại đây.
          </Notice>
        )}
        {activePassengers.map(person => (
          <PassengerOnlineCheckinRow
            key={person.bookingPassengerId}
            passengerId={person.bookingPassengerId}
            fullName={person.fullName}
            cabinNumber={person.cabinNumber ?? null}
            cabinSelectionMode={person.cabinSelectionMode ?? null}
            canCheckinWindow={inWindow}
            departed={departed}
            shouldAutoLoad={true}
          />
        ))}
      </div>
    </Panel>
  )
}
