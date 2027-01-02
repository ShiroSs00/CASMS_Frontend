/**
 * Pure Vietnamese formatting helpers for Clean Core WebBooking.
 * - Uses Asia/Ho_Chi_Minh 24-hour clock without double-offsetting UTC+7.
 * - Never coerces null/missing monetary values to 0.
 */

export const ICT_TIMEZONE = 'Asia/Ho_Chi_Minh'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(value: string | null | undefined): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim())
}

export function formatSaleOpenScheduleLabel(saleOpenAt: string | null | undefined, nowMs: number = Date.now()): { isPast: boolean; text: string } {
  if (!saleOpenAt) return { isPast: false, text: 'Sắp mở bán' }
  const parsed = Date.parse(saleOpenAt)
  if (!Number.isNaN(parsed) && parsed <= nowMs) {
    return { isPast: true, text: 'Đang chờ kích hoạt mở bán' }
  }
  return { isPast: false, text: formatDateTimeIct(saleOpenAt) }
}

const LOCATION_CONTEXT_LABELS: Readonly<Record<string, string>> = {
  ONBOARD: 'Trên tàu',
  ONSHORE: 'Trên bờ',
  SHORE: 'Trên bờ',
  PORT: 'Tại cảng',
  TERMINAL: 'Tại bến cảng',
}

export function formatLocationContextLabel(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  const upper = trimmed.toUpperCase()
  if (LOCATION_CONTEXT_LABELS[upper]) return LOCATION_CONTEXT_LABELS[upper]
  if (/^[A-Z0-9_]+$/.test(trimmed)) return null
  return trimmed
}

const RESTRICTED_SHIP_AREA_TYPES = new Set(['TECH', 'TECHNICAL', 'CREW', 'CREW_ONLY', 'STAFF_ONLY', 'RESTRICTED', 'SERVICE_BACK'])

export function isPassengerVisibleShipArea(area: {
  areaType?: string | null
  areaCode?: string | null
  displayName?: string | null
}): boolean {
  const type = (area.areaType ?? '').trim().toUpperCase()
  if (RESTRICTED_SHIP_AREA_TYPES.has(type)) return false
  const code = (area.areaCode ?? '').trim().toUpperCase()
  if (
    code === 'TECH'
    || code.startsWith('TECH-')
    || code.endsWith('-TECH')
    || code.includes('CREW_ONLY')
    || code.includes('BRIDGE_EXT')
    || code.includes('WHEELHOUSE')
  ) {
    return false
  }
  const name = (area.displayName ?? '').toLocaleLowerCase('vi-VN')
  if (
    name.includes('không cho khách')
    || name.includes('khu kỹ thuật')
    || name.includes('nội bộ thủy thủ')
    || name.includes('wheelhouse')
    || name.includes('bridge envelope')
  ) {
    return false
  }
  return true
}

const INTERNAL_SEED_COPY_PATTERN =
  /gói mô phỏng nghiệp vụ|giá ước tính,\s*không phải báo giá|payable\s*ncc|không có payable|f1\s*demo|do not use to dispatch|synthetic\s+simulation|giả định phòng lab|phân công mô phỏng/i

const INTERNAL_TEMPLATE_BRAND_CLAUSE_PATTERN =
  /\s*của\s+mẫu\s+(?:bhaya\s+soul|capella(?:\s+cruise)?|[A-Za-z0-9._-]{2,}(?:\s+[A-Za-z0-9._-]{2,})?)/gi

const VENUE_EN_TO_VI: readonly [RegExp, string][] = [
  [/\bObservation\s+Deck\b/gi, 'Boong quan sát'],
  [/\bTerrace\s+Restaurant\b/gi, 'Nhà hàng sân hiên'],
  [/\bTerrace\s+Deck\b/gi, 'Boong sân hiên'],
  [/\bPool\s+Deck\b/gi, 'Boong hồ bơi'],
  [/\bWellness\s+Spa\b/gi, 'Khu Spa chăm sóc sức khỏe'],
  [/\bSpa\s*&\s*Wellness\b/gi, 'Khu Spa & Thư giãn'],
  [/\bIndoor\s+Lounge\s+Bar\b/gi, 'Quầy bar phòng chờ'],
  [/\bOutdoor\s+Bar\b/gi, 'Quầy bar ngoài trời'],
  [/\bLounge\s+Bar\b/gi, 'Quầy bar phòng chờ'],
  [/\bSun\s+Lounge\b/gi, 'Khu thư giãn boong tắm nắng'],
  [/\bSundeck\s+Lounge\b/gi, 'Khu thư giãn boong tắm nắng'],
  [/\bMain\s+Dining\s+Room\b/gi, 'Phòng ăn chính'],
  [/\bDining\s+Room\b/gi, 'Phòng ăn'],
  [/\bMain\s+Reception\b/gi, 'Quầy lễ tân chính'],
  [/\bReception\s+Lobby\b/gi, 'Sảnh lễ tân'],
  [/\bReception\b/gi, 'Quầy lễ tân'],
  [/\bFitness\s+Center\b/gi, 'Phòng tập thể hình'],
  [/\bSwimming\s+Pool\b/gi, 'Hồ bơi'],
  [/\bSun\s*Deck\b/gi, 'Boong tắm nắng'],
  [/\bSky\s+Deck\b/gi, 'Boong thượng'],
  [/\bUpper\s+Deck\b/gi, 'Boong trên'],
  [/\bMain\s+Deck\b/gi, 'Boong chính'],
  [/\bLower\s+Deck\b/gi, 'Boong dưới'],
  [/\bMezzanine\s+Deck\b/gi, 'Boong lửng'],
  [/\bLobby\b/gi, 'Sảnh đón khách'],
]

const DECK_TOKEN_VI: Readonly<Record<string, string>> = {
  MAIN: 'Boong chính',
  UPPER: 'Boong trên',
  TERRACE: 'Boong sân hiên',
  SUN: 'Boong tắm nắng',
  SUNDECK: 'Boong tắm nắng',
  SKY: 'Boong thượng',
  LOWER: 'Boong dưới',
  POOL: 'Boong hồ bơi',
  OBSERVATION: 'Boong quan sát',
  MEZZANINE: 'Boong lửng',
}

/**
 * Localizes leaked English onboard venue/deck labels inside customer-facing summaries.
 */
export function localizeVenueSummary(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  let result = trimmed
  for (const [pattern, replacement] of VENUE_EN_TO_VI) {
    result = result.replace(pattern, replacement)
  }
  // Also replace any embedded technical deck codes like D01_MAIN, BHAYA_SOUL_DECK_01_MAIN, D04_SUN
  result = result.replace(/\b(?:[A-Z0-9]+_)?(?:D|DECK_?)0*(\d+)_([A-Z]+)\b/g, (_match, num: string, suffix: string) => {
    return DECK_TOKEN_VI[suffix] ?? `Boong ${num}`
  })
  return result
}

/**
 * Formats a deck display name or raw technical deck code (e.g. D02_UPPER, BHAYA_SOUL_DECK_01_MAIN, Main Deck)
 * into clean Vietnamese without exposing internal enum tokens or repeating "Boong".
 */
export function formatDeckLabelVi(deckName?: string | null, deckCode?: string | null): string | null {
  const candidates = [deckName, deckCode]
  for (const raw of candidates) {
    if (!raw) continue
    const trimmed = raw.trim()
    if (!trimmed) continue

    const upper = trimmed.toUpperCase()
    const directSuffix = DECK_TOKEN_VI[upper.replace(/_DECK$/, '')]
    if (directSuffix) return directSuffix

    const codeMatch = /(?:^|[_-])(?:D|DECK_?)0*(\d+)(?:[_-]([A-Z]+))?$/.exec(upper)
    if (codeMatch) {
      const deckNum = codeMatch[1]
      const suffix = codeMatch[2]
      if (suffix && DECK_TOKEN_VI[suffix]) return DECK_TOKEN_VI[suffix]
      return `Boong ${deckNum}`
    }

    const localized = localizeVenueSummary(trimmed)
    if (localized) return localized
  }
  return null
}

/**
 * Suppresses internal seed/QA annotations frozen in historical DB records so customers never see internal notes.
 */
export function sanitizeCustomerFacingCopy(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (INTERNAL_SEED_COPY_PATTERN.test(trimmed)) return null
  const cleaned = trimmed
    .replace(INTERNAL_TEMPLATE_BRAND_CLAUSE_PATTERN, ' trên tàu')
    .replace(/\s+trên tàu\s+trên tàu/gi, ' trên tàu')
    .replace(/\s+([.,;:])/g, '$1')
    .trim()
  return localizeVenueSummary(cleaned)
}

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
  NOT_STARTED: 'Chưa khởi tạo (chờ thanh toán)',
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

const DELAYED_OR_DISRUPTED_TIMING_STATUSES = new Set([
  'DELAYED_ESTIMATE',
  'ACTUAL_DELAYED',
  'DELAYED',
  'CANCELLED',
])

const RECORDED_ON_TIME_TIMING_STATUSES = new Set([
  'ACTUAL_RECORDED',
  'ARRIVED',
  'DEPARTED',
])

export function evaluateTripStopTiming(stop: {
  timingStatus?: string | null
  delayMinutes?: number | null
  plannedArrivalAt?: string | null
  effectiveArrivalAt?: string | null
  plannedDepartureAt?: string | null
  effectiveDepartureAt?: string | null
  publicSafeMessage?: string | null
}): {
  arrChanged: boolean
  depChanged: boolean
  isDelayedOrDisrupted: boolean
  hasScheduleUpdate: boolean
  badgeTone: CustomerBadgeTone
  safeMessage: string | null
} {
  const status = (stop.timingStatus ?? '').trim().toUpperCase()
  const arrChanged = Boolean(stop.effectiveArrivalAt && stop.plannedArrivalAt && stop.effectiveArrivalAt !== stop.plannedArrivalAt)
  const depChanged = Boolean(stop.effectiveDepartureAt && stop.plannedDepartureAt && stop.effectiveDepartureAt !== stop.plannedDepartureAt)
  const safeMessage = sanitizeCustomerFacingCopy(stop.publicSafeMessage)
  const isDelayedOrDisrupted =
    DELAYED_OR_DISRUPTED_TIMING_STATUSES.has(status)
    || (typeof stop.delayMinutes === 'number' && Number.isFinite(stop.delayMinutes) && stop.delayMinutes > 0)
  const hasScheduleUpdate = Boolean(isDelayedOrDisrupted || arrChanged || depChanged || safeMessage)

  let badgeTone: CustomerBadgeTone = 'neutral'
  if (status === 'CANCELLED') {
    badgeTone = 'error'
  } else if (isDelayedOrDisrupted || arrChanged || depChanged) {
    badgeTone = 'warning'
  } else if (RECORDED_ON_TIME_TIMING_STATUSES.has(status)) {
    badgeTone = 'success'
  }

  return {
    arrChanged,
    depChanged,
    isDelayedOrDisrupted,
    hasScheduleUpdate,
    badgeTone,
    safeMessage,
  }
}

export function formatOperationalStatusLabel(raw: string | null | undefined): string {
  if (!raw) return 'Đang cập nhật'
  return PROVISIONING_LABELS[raw.toUpperCase()] ?? 'Đang cập nhật'
}

export type CustomerBadgeTone = 'success' | 'warning' | 'error' | 'info' | 'neutral'

export function formatCruiseStatusCustomerBadge(
  cruiseStatus: string | null | undefined,
): { label: string; tone: CustomerBadgeTone } | null {
  if (!cruiseStatus) return null
  switch (cruiseStatus.trim().toUpperCase()) {
    case 'APPROVED':
      return { label: 'Sắp khởi hành', tone: 'info' }
    case 'IN_PROGRESS':
      return { label: 'Đang diễn ra', tone: 'success' }
    case 'COMPLETED':
      return { label: 'Đã hoàn thành', tone: 'neutral' }
    case 'CANCELLED':
      return { label: 'Chuyến đã hủy', tone: 'error' }
    default:
      return null
  }
}

const ENTITLEMENT_SOURCE_LABELS: Readonly<Record<string, string>> = {
  PACKAGE: 'Thuộc gói dịch vụ',
  SERVICE_PACKAGE: 'Thuộc gói dịch vụ',
  PACKAGE_INCLUDED: 'Thuộc gói dịch vụ',
  SHIP_BASE: 'Quyền lợi chung của tàu',
  SHIP_INCLUDED: 'Quyền lợi chung của tàu',
  BASE: 'Quyền lợi chung của tàu',
  SHIP: 'Quyền lợi chung của tàu',
  INCLUDED: 'Quyền lợi chung của tàu',
  ADDON: 'Dịch vụ bổ sung',
  ADD_ON: 'Dịch vụ bổ sung',
  EXTRA: 'Dịch vụ bổ sung',
}

export function formatEntitlementSourceLabel(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  const mapped = ENTITLEMENT_SOURCE_LABELS[trimmed.toUpperCase()]
  if (mapped) return mapped
  if (/^[A-Z0-9_]+$/.test(trimmed)) return null
  return trimmed
}

export type UsageSyncDisplayState = {
  showPanel: boolean
  notice: { tone: 'info' | 'warning'; title: string; body: string } | null
}

/**
 * Classifies all 9 BE PassengerWorkspaceService usageHistory.syncCompleteness codes cleanly.
 */
export function classifyUsageSyncCompleteness(
  raw: string | null | undefined,
  hasRecordedEvents: boolean,
): UsageSyncDisplayState {
  const code = (raw ?? '').trim().toUpperCase()
  switch (code) {
    case 'NOT_STARTED':
    case 'SYNCHRONIZED_AND_CLOSED':
    case 'COMPLETED_VOYAGE':
    case 'COMPLETED_NO_RECORDED_EVENTS':
      return { showPanel: hasRecordedEvents, notice: null }
    case 'UNDER_RECONCILIATION':
      return {
        showPanel: true,
        notice: {
          tone: 'warning',
          title: 'Dữ liệu trên tàu đang được rà soát đối chiếu',
          body: 'Một số lượt ghi nhận đang được rà soát đối chiếu và sẽ cập nhật sau khi hoàn tất.',
        },
      }
    case 'IN_PROGRESS_SYNC_INCOMPLETE':
      return {
        showPanel: true,
        notice: {
          tone: 'info',
          title: 'Dữ liệu trên tàu đang được đồng bộ',
          body: 'Chuyến du thuyền đang diễn ra — một số lượt sử dụng trên tàu có thể chưa đồng bộ hết về hệ thống trực tuyến.',
        },
      }
    case 'COMPLETED_AWAITING_POS_SYNC':
      return {
        showPanel: true,
        notice: {
          tone: 'info',
          title: 'Đang chờ đồng bộ dữ liệu sau chuyến',
          body: 'Chuyến đã kết thúc nhưng một số lượt sử dụng ghi nhận trên tàu vẫn đang chờ đồng bộ về hệ thống trực tuyến.',
        },
      }
    case 'COMPLETED_SYNC_STATUS_UNKNOWN':
    case 'NO_RECORDED_EVENTS_SYNC_UNKNOWN':
      return {
        showPanel: true,
        notice: {
          tone: 'info',
          title: 'Chưa xác nhận đầy đủ trạng thái đồng bộ',
          body: 'Hệ thống hiện chưa xác định được toàn bộ dữ liệu sử dụng trên tàu đã đồng bộ xong hay chưa.',
        },
      }
    default:
      return { showPanel: hasRecordedEvents, notice: null }
  }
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
