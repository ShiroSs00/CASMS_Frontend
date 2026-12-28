/**
 * Pure Vietnamese formatting helpers for Clean Core WebBooking.
 * - Uses Asia/Ho_Chi_Minh 24-hour clock without double-offsetting UTC+7.
 * - Never coerces null/missing monetary values to 0.
 */

export const ICT_TIMEZONE = 'Asia/Ho_Chi_Minh'

export function formatVnd(amount: number | null | undefined, fallback = 'Chưa công bố'): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return fallback
  return `${Math.round(amount).toLocaleString('vi-VN')} ₫`
}

export function formatDateTimeIct(iso: string | null | undefined, fallback = 'Chưa có lịch'): string {
  if (!iso) return fallback
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return fallback
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: ICT_TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(d)
}

export function formatDateIct(iso: string | null | undefined, fallback = 'Chưa có ngày'): string {
  if (!iso) return fallback
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return fallback
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: ICT_TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d)
}

export function formatTimeIct(iso: string | null | undefined, fallback = '—'): string {
  if (!iso) return fallback
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return fallback
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: ICT_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(d)
}

/**
 * Formats a YYYY-MM-DD local date without timezone shift.
 */
export function formatLocalDateVn(localDate: string | null | undefined, fallback = '—'): string {
  if (!localDate) return fallback
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate.trim())
  if (!match) return localDate
  return `${match[3]}/${match[2]}/${match[1]}`
}

function getIctCalendarDaySerial(iso: string): number | null {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: ICT_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d)
  const y = Number(parts.find(p => p.type === 'year')?.value)
  const m = Number(parts.find(p => p.type === 'month')?.value)
  const day = Number(parts.find(p => p.type === 'day')?.value)
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(day)) return null
  return Math.floor(Date.UTC(y, m - 1, day) / 86_400_000)
}

/**
 * Determines calendar nights in Asia/Ho_Chi_Minh only when both timestamps are valid
 * and return calendar day is strictly after departure calendar day. Never defaults to 0 nights.
 */
export function computeDurationNightsIct(departureAt: string | null | undefined, returnAt: string | null | undefined): number | null {
  if (!departureAt || !returnAt) return null
  const startDay = getIctCalendarDaySerial(departureAt)
  const endDay = getIctCalendarDaySerial(returnAt)
  if (startDay === null || endDay === null || endDay <= startDay) return null
  return endDay - startDay
}

export function formatDurationLabel(durationDays: number, departureAt?: string | null, returnAt?: string | null): string {
  const nights = computeDurationNightsIct(departureAt, returnAt)
  if (nights !== null && nights > 0) {
    return `${durationDays} ngày ${nights} đêm`
  }
  return `${durationDays} ngày`
}

export function formatCountdownMs(remainingMs: number): string {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return '00:00'
  const totalSec = Math.ceil(remainingMs / 1000)
  const hours = Math.floor(totalSec / 3600)
  const minutes = Math.floor((totalSec % 3600) / 60)
  const seconds = totalSec % 60
  const mm = String(minutes).padStart(2, '0')
  const ss = String(seconds).padStart(2, '0')
  if (hours > 0) return `${String(hours).padStart(2, '0')}:${mm}:${ss}`
  return `${mm}:${ss}`
}

export function maskEmail(email: string | null | undefined): string {
  if (!email) return ''
  const trimmed = email.trim()
  const atIdx = trimmed.indexOf('@')
  if (atIdx <= 1) return trimmed
  const local = trimmed.slice(0, atIdx)
  const domain = trimmed.slice(atIdx)
  const visible = local.slice(0, Math.min(2, local.length))
  return `${visible}***${domain}`
}

export function maskPhone(phone: string | null | undefined): string {
  if (!phone) return ''
  const digits = phone.replace(/\s+/g, '')
  if (digits.length <= 4) return '****'
  return `${digits.slice(0, 3)}****${digits.slice(-3)}`
}

const CHECKIN_STATUS_LABELS: Readonly<Record<string, string>> = {
  NOT_CHECKED_IN: 'Chưa làm thủ tục',
  CHECKED_IN: 'Đã làm thủ tục',
  BOARDED: 'Đã lên tàu',
  NO_SHOW: 'Vắng mặt',
}

const TIMING_STATUS_LABELS: Readonly<Record<string, string>> = {
  ON_SCHEDULE: 'Đúng lịch trình',
  DELAYED_ESTIMATE: 'Dự kiến điều chỉnh giờ',
  ACTUAL_RECORDED: 'Đã ghi nhận thực tế',
  ACTUAL_DELAYED: 'Đã cập nhật giờ thực tế',
  ON_TIME: 'Đúng giờ',
  DELAYED: 'Trễ dự kiến',
  EARLY: 'Sớm dự kiến',
  ARRIVED: 'Đã cập cảng',
  DEPARTED: 'Đã rời cảng',
  CANCELLED: 'Đã hủy điểm dừng',
}

const PROVISIONING_LABELS: Readonly<Record<string, string>> = {
  COMPLETED: 'Hoàn tất',
  PENDING: 'Đang xử lý',
  IN_PROGRESS: 'Đang xử lý',
  FAILED: 'Cần hỗ trợ',
  FAILED_RETRYABLE: 'Đang chờ thử lại',
  FAILED_PERMANENT: 'Cần hỗ trợ',
  PENDING_VERIFICATION: 'Chờ xác minh',
  IDENTITY_CONFLICT: 'Xung đột thông tin — cần hỗ trợ',
  PROVISIONED: 'Đã tạo tài khoản chờ kích hoạt',
  ALREADY_EXISTS: 'Đã có tài khoản',
  VERIFICATION_REQUIRED: 'Cần xác minh liên kết',
  MANAGED_COMPANION: 'Đi cùng do người đặt quản lý',
  VERIFIED: 'Đã xác minh',
  UNVERIFIED: 'Chờ xác minh',
  LINKED: 'Đã liên kết',
  SENT: 'Đã gửi',
  QUEUED: 'Đang chờ gửi',
  ACTIVE: 'Đang hiệu lực',
  READY: 'Sẵn sàng sử dụng',
  USED: 'Đã sử dụng',
  EXPIRED: 'Đã hết hạn',
  REVOKED: 'Đã thu hồi',
}

export function formatCheckinStatusLabel(raw: string | null | undefined): string {
  if (!raw) return 'Chưa có thông tin'
  return CHECKIN_STATUS_LABELS[raw.toUpperCase()] ?? 'Đang cập nhật'
}

export function formatTimingStatusLabel(raw: string | null | undefined): string {
  if (!raw) return ''
  return TIMING_STATUS_LABELS[raw.toUpperCase()] ?? 'Theo lịch công bố'
}

export function formatOperationalStatusLabel(raw: string | null | undefined): string {
  if (!raw) return 'Đang cập nhật'
  return PROVISIONING_LABELS[raw.toUpperCase()] ?? 'Đang cập nhật'
}

export const COMMON_COUNTRIES: readonly { code: string; name: string }[] = [
  { code: 'VN', name: 'Việt Nam (VN)' },
  { code: 'US', name: 'Hoa Kỳ (US)' },
  { code: 'JP', name: 'Nhật Bản (JP)' },
  { code: 'KR', name: 'Hàn Quốc (KR)' },
  { code: 'SG', name: 'Singapore (SG)' },
  { code: 'TH', name: 'Thái Lan (TH)' },
  { code: 'AU', name: 'Úc (AU)' },
  { code: 'GB', name: 'Vương quốc Anh (GB)' },
  { code: 'FR', name: 'Pháp (FR)' },
  { code: 'DE', name: 'Đức (DE)' },
  { code: 'CA', name: 'Canada (CA)' },
]
