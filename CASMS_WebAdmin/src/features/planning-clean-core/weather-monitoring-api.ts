/**
 * Clean Core OPS Weather Monitoring, Official Bulletins & Reschedule Preview API adapters.
 * Verified against BE WeatherMonitoringApi.java & WeatherMonitoringService.java (PR #150).
 */

import { cleanCoreRequest } from '@/shared/api/clean-core-client'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function str(o: Record<string, unknown>, key: string, fallback = ''): string {
  const v = o[key]
  return typeof v === 'string' ? v : fallback
}

function optStr(o: Record<string, unknown>, key: string): string | null {
  const v = o[key]
  return typeof v === 'string' && v.trim() ? v.trim() : null
}

function num(o: Record<string, unknown>, key: string, fallback = 0): number {
  const v = o[key]
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v)
  return fallback
}

function malformed(code: string, message: string): never {
  throw new CleanCoreApiError({ message, status: 502, kind: 'malformed', code })
}

export type WeatherMonitoringRunResult = {
  executedAt: string
  sourceOrigin: string
  cruisesEvaluated: number
  referencesRecorded: number
  alertsCreated: number
  alertsUpdatedOrReopened: number
  alertsResolved: number
  alertsDeduplicatedNoop: number
  coverageNote: string | null
}

export type WeatherBulletinView = {
  id: string
  externalEventId: string | null
  bulletinVersion: number
  issuer: string
  sourceUrl: string | null
  sourceReference: string | null
  hazardType: string
  officialSeverity: string
  regionCode: string | null
  affectedPortIds: readonly string[]
  title: string
  summary: string
  issuedAt: string | null
  effectiveFrom: string
  expiresAt: string
  status: string
  retractedAt: string | null
  retractionReason: string | null
  impactedCruiseAlertCount: number
}

export type WeatherAlertView = {
  id: string
  cruiseId: string
  cruiseCode: string
  cruiseTitle: string
  cruiseStatus: string
  alertRevision: number
  sourceClassification: string
  providerSource: string | null
  hazardType: string
  reviewPriority: string
  officialSeverity: string | null
  coverageScope: string | null
  availabilityStatus: string | null
  affectedStartsAt: string | null
  affectedEndsAt: string | null
  reason: string
  alertStatus: string
  materialUpdateCount: number
  acknowledgedAt: string | null
  acknowledgementNote: string | null
  reviewDecision: string | null
  reviewRationale: string | null
  reviewedAt: string | null
}

export type WeatherAlertPage = {
  items: readonly WeatherAlertView[]
  total: number
  page: number
  size: number
}

export type WeatherAlertHistoryItem = {
  id: string
  alertRevision: number
  eventType: string
  alertStatus: string
  reviewPriority: string
  note: string | null
  recordedAt: string
}

export type WeatherReschedulePreviewResponse = {
  cruiseId: string
  cruiseCode: string
  cruiseStatus: string
  openForSale: boolean
  currentRevision: number
  currentDepartureAt: string
  currentReturnAt: string
  proposedDepartureAt: string
  proposedReturnAt: string
  actionStatus: string
  decisionCode: string
  mutationAllowed: boolean
  activeBookingCount: number
  paidBookingCount: number
  affectedPassengerCount: number
  activeEntitlementCount: number
  staleWeatherReviewCount: number
  proposedDateForecastCoverage: string | null
  conflicts: readonly string[]
  advisories: readonly string[]
}

function decodeBulletin(raw: unknown): WeatherBulletinView {
  if (!isRecord(raw)) malformed('INVALID_WEATHER_BULLETIN', 'Dữ liệu bản tin thời tiết không hợp lệ.')
  return {
    id: str(raw, 'id'),
    externalEventId: optStr(raw, 'externalEventId'),
    bulletinVersion: num(raw, 'bulletinVersion', 1),
    issuer: str(raw, 'issuer'),
    sourceUrl: optStr(raw, 'sourceUrl'),
    sourceReference: optStr(raw, 'sourceReference'),
    hazardType: str(raw, 'hazardType'),
    officialSeverity: str(raw, 'officialSeverity'),
    regionCode: optStr(raw, 'regionCode'),
    affectedPortIds: Array.isArray(raw.affectedPortIds) ? raw.affectedPortIds.filter((x): x is string => typeof x === 'string') : [],
    title: str(raw, 'title'),
    summary: str(raw, 'summary'),
    issuedAt: optStr(raw, 'issuedAt'),
    effectiveFrom: str(raw, 'effectiveFrom'),
    expiresAt: str(raw, 'expiresAt'),
    status: str(raw, 'status', 'ACTIVE'),
    retractedAt: optStr(raw, 'retractedAt'),
    retractionReason: optStr(raw, 'retractionReason'),
    impactedCruiseAlertCount: num(raw, 'impactedCruiseAlertCount', 0),
  }
}

function decodeAlert(raw: unknown): WeatherAlertView {
  if (!isRecord(raw)) malformed('INVALID_WEATHER_ALERT', 'Dữ liệu cảnh báo thời tiết không hợp lệ.')
  return {
    id: str(raw, 'id'),
    cruiseId: str(raw, 'cruiseId'),
    cruiseCode: str(raw, 'cruiseCode'),
    cruiseTitle: str(raw, 'cruiseTitle'),
    cruiseStatus: str(raw, 'cruiseStatus'),
    alertRevision: num(raw, 'alertRevision', 1),
    sourceClassification: str(raw, 'sourceClassification'),
    providerSource: optStr(raw, 'providerSource'),
    hazardType: str(raw, 'hazardType'),
    reviewPriority: str(raw, 'reviewPriority'),
    officialSeverity: optStr(raw, 'officialSeverity'),
    coverageScope: optStr(raw, 'coverageScope'),
    availabilityStatus: optStr(raw, 'availabilityStatus'),
    affectedStartsAt: optStr(raw, 'affectedStartsAt'),
    affectedEndsAt: optStr(raw, 'affectedEndsAt'),
    reason: str(raw, 'reason'),
    alertStatus: str(raw, 'alertStatus'),
    materialUpdateCount: num(raw, 'materialUpdateCount', 0),
    acknowledgedAt: optStr(raw, 'acknowledgedAt'),
    acknowledgementNote: optStr(raw, 'acknowledgementNote'),
    reviewDecision: optStr(raw, 'reviewDecision'),
    reviewRationale: optStr(raw, 'reviewRationale'),
    reviewedAt: optStr(raw, 'reviewedAt'),
  }
}

export function runWeatherMonitoring(params: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {}) {
  return cleanCoreRequest({
    method: 'POST',
    path: '/ops/weather-monitoring/run',
    auth: 'required',
    signal: params.signal,
    decode: (raw): WeatherMonitoringRunResult => {
      if (!isRecord(raw)) malformed('INVALID_WEATHER_RUN', 'Kết quả quét thời tiết không hợp lệ.')
      return {
        executedAt: str(raw, 'executedAt'),
        sourceOrigin: str(raw, 'sourceOrigin'),
        cruisesEvaluated: num(raw, 'cruisesEvaluated', 0),
        referencesRecorded: num(raw, 'referencesRecorded', 0),
        alertsCreated: num(raw, 'alertsCreated', 0),
        alertsUpdatedOrReopened: num(raw, 'alertsUpdatedOrReopened', 0),
        alertsResolved: num(raw, 'alertsResolved', 0),
        alertsDeduplicatedNoop: num(raw, 'alertsDeduplicatedNoop', 0),
        coverageNote: optStr(raw, 'coverageNote'),
      }
    },
    fetchImpl: params.fetchImpl,
  })
}

export function listWeatherAlerts(params: {
  status?: string
  priority?: string
  page?: number
  size?: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
} = {}) {
  const query: Record<string, string | number | undefined> = { page: params.page ?? 0, size: params.size ?? 20 }
  if (params.status) query.status = params.status
  if (params.priority) query.priority = params.priority
  return cleanCoreRequest({
    method: 'GET',
    path: '/ops/weather-alerts',
    auth: 'required',
    query,
    signal: params.signal,
    decode: (raw): WeatherAlertPage => {
      if (!isRecord(raw) || !Array.isArray(raw.items)) malformed('INVALID_WEATHER_ALERT_PAGE', 'Danh sách cảnh báo thời tiết không hợp lệ.')
      return {
        items: raw.items.map(decodeAlert),
        total: num(raw, 'total', 0),
        page: num(raw, 'page', 0),
        size: num(raw, 'size', 20),
      }
    },
    fetchImpl: params.fetchImpl,
  })
}

export function listWeatherAlertHistory(params: { alertId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/ops/weather-alerts/${params.alertId}/history`,
    auth: 'required',
    signal: params.signal,
    decode: (raw): readonly WeatherAlertHistoryItem[] =>
      Array.isArray(raw)
        ? raw.filter(isRecord).map(r => ({
            id: str(r, 'id'),
            alertRevision: num(r, 'alertRevision', 1),
            eventType: str(r, 'eventType'),
            alertStatus: str(r, 'alertStatus'),
            reviewPriority: str(r, 'reviewPriority'),
            note: optStr(r, 'note'),
            recordedAt: str(r, 'recordedAt'),
          }))
        : [],
    fetchImpl: params.fetchImpl,
  })
}

export function acknowledgeWeatherAlert(params: {
  alertId: string
  expectedAlertRevision: number
  note?: string | null
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/ops/weather-alerts/${params.alertId}/acknowledge`,
    auth: 'required',
    body: {
      expectedAlertRevision: params.expectedAlertRevision,
      ...(params.note?.trim() ? { note: params.note.trim() } : {}),
    },
    signal: params.signal,
    decode: decodeAlert,
    fetchImpl: params.fetchImpl,
  })
}

export function reviewWeatherAlert(params: {
  alertId: string
  expectedAlertRevision: number
  decision: string
  rationale: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/ops/weather-alerts/${params.alertId}/review`,
    auth: 'required',
    body: {
      expectedAlertRevision: params.expectedAlertRevision,
      decision: params.decision,
      rationale: params.rationale.trim(),
    },
    signal: params.signal,
    decode: decodeAlert,
    fetchImpl: params.fetchImpl,
  })
}

export function listWeatherBulletins(params: { status?: string; signal?: AbortSignal; fetchImpl?: typeof fetch } = {}) {
  const query: Record<string, string | undefined> = {}
  if (params.status) query.status = params.status
  return cleanCoreRequest({
    method: 'GET',
    path: '/ops/weather-bulletins',
    auth: 'required',
    query,
    signal: params.signal,
    decode: raw => (Array.isArray(raw) ? raw.map(decodeBulletin) : []),
    fetchImpl: params.fetchImpl,
  })
}

export function createWeatherBulletin(params: {
  externalEventId: string
  issuer: string
  sourceUrl?: string | null
  sourceReference?: string | null
  hazardType: string
  officialSeverity: string
  regionCode?: string | null
  affectedPortIds: readonly string[]
  title: string
  summary?: string | null
  issuedAt: string
  effectiveFrom: string
  expiresAt: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: '/ops/weather-bulletins',
    auth: 'required',
    body: {
      externalEventId: params.externalEventId.trim(),
      issuer: params.issuer.trim(),
      sourceUrl: params.sourceUrl?.trim() || null,
      sourceReference: params.sourceReference?.trim() || null,
      hazardType: params.hazardType,
      officialSeverity: params.officialSeverity,
      regionCode: params.regionCode?.trim() || null,
      affectedPortIds: params.affectedPortIds,
      title: params.title.trim(),
      summary: params.summary?.trim() || null,
      issuedAt: params.issuedAt,
      effectiveFrom: params.effectiveFrom,
      expiresAt: params.expiresAt,
    },
    signal: params.signal,
    decode: decodeBulletin,
    fetchImpl: params.fetchImpl,
  })
}

export function retractWeatherBulletin(params: {
  bulletinId: string
  reason: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/ops/weather-bulletins/${params.bulletinId}/retract`,
    auth: 'required',
    body: { reason: params.reason.trim() },
    signal: params.signal,
    decode: decodeBulletin,
    fetchImpl: params.fetchImpl,
  })
}

export function previewWeatherReschedule(params: {
  cruiseId: string
  proposedDepartureAt: string
  reason?: string | null
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/weather-reschedule-preview`,
    auth: 'required',
    body: {
      proposedDepartureAt: params.proposedDepartureAt,
      ...(params.reason?.trim() ? { reason: params.reason.trim() } : {}),
    },
    signal: params.signal,
    decode: (raw): WeatherReschedulePreviewResponse => {
      if (!isRecord(raw)) malformed('INVALID_WEATHER_RESCHEDULE', 'Kết quả mô phỏng dời lịch thời tiết không hợp lệ.')
      const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
      return {
        cruiseId: str(raw, 'cruiseId', params.cruiseId),
        cruiseCode: str(raw, 'cruiseCode'),
        cruiseStatus: str(raw, 'cruiseStatus'),
        openForSale: raw.openForSale === true,
        currentRevision: num(raw, 'currentRevision', 0),
        currentDepartureAt: str(raw, 'currentDepartureAt'),
        currentReturnAt: str(raw, 'currentReturnAt'),
        proposedDepartureAt: str(raw, 'proposedDepartureAt'),
        proposedReturnAt: str(raw, 'proposedReturnAt'),
        actionStatus: str(raw, 'actionStatus'),
        decisionCode: str(raw, 'decisionCode'),
        mutationAllowed: raw.mutationAllowed === true,
        activeBookingCount: num(raw, 'activeBookingCount', 0),
        paidBookingCount: num(raw, 'paidBookingCount', 0),
        affectedPassengerCount: num(raw, 'affectedPassengerCount', 0),
        activeEntitlementCount: num(raw, 'activeEntitlementCount', 0),
        staleWeatherReviewCount: num(raw, 'staleWeatherReviewCount', 0),
        proposedDateForecastCoverage: optStr(raw, 'proposedDateForecastCoverage'),
        conflicts: list(raw.conflicts),
        advisories: list(raw.advisories),
      }
    },
    fetchImpl: params.fetchImpl,
  })
}

const WEATHER_TEXT_PREFIX_LABELS_VI: Readonly<Record<string, string>> = {
  SHIP_MAINTENANCE_CONFLICT: 'Trùng lịch bảo trì tàu',
  SHIP_SCHEDULE_COLLISION: 'Trùng lịch chạy tàu',
  TEAM_CONTRACT_EXPIRED: 'Hết hiệu lực đội thuê ngoài',
  COMMERCIAL_RATE_OUT_OF_RANGE: 'Hết hiệu lực biểu giá dịch vụ',
  KEEP_SCHEDULE: 'Giữ nguyên lịch trình',
  MONITOR_CLOSELY: 'Theo dõi sát diễn biến',
  RESCHEDULE_CONSIDERED: 'Cân nhắc dời lịch khởi hành',
  CANCEL_CONSIDERED: 'Cân nhắc hủy chuyến',
}

export const TERMINAL_WEATHER_ALERT_STATUSES: ReadonlySet<string> = new Set([
  'RESOLVED',
  'RETRACTED',
  'SUPERSEDED',
  'EXPIRED',
])

export function isWeatherAlertActionable(status: string): boolean {
  return !TERMINAL_WEATHER_ALERT_STATUSES.has(status.trim().toUpperCase())
}

export function formatWeatherAlertStatusVi(status: string): string {
  switch (status.trim().toUpperCase()) {
    case 'OPEN': return 'Chưa xử lý'
    case 'REVIEW_REQUIRED': return 'Cần rà soát lại'
    case 'ACKNOWLEDGED': return 'Đã xác nhận / rà soát'
    case 'RESOLVED': return 'Đã đóng'
    case 'RETRACTED': return 'Đã thu hồi'
    case 'SUPERSEDED': return 'Đã thay thế'
    case 'EXPIRED': return 'Đã hết hiệu lực'
    default: return 'Đang theo dõi'
  }
}

export function formatWeatherPriorityVi(priority: string): string {
  switch (priority.trim().toUpperCase()) {
    case 'CRITICAL': return 'Khẩn cấp'
    case 'HIGH': return 'Cao'
    case 'MEDIUM': return 'Trung bình'
    case 'LOW': return 'Thấp'
    case 'INFO': return 'Thông tin dữ liệu'
    default: return 'Đang đánh giá'
  }
}

export function formatWeatherHazardTypeVi(hazard: string): string {
  switch (hazard.trim().toUpperCase()) {
    case 'STORM': return 'Bão / Áp thấp nhiệt đới'
    case 'STRONG_WIND':
    case 'HIGH_WIND':
    case 'GALE_WIND': return 'Gió giật mạnh'
    case 'HIGH_WAVE': return 'Sóng lớn / Biển động'
    case 'THUNDERSTORM': return 'Dông lốc'
    case 'FOG':
    case 'LOW_VISIBILITY': return 'Sương mù / Tầm nhìn hạn chế'
    case 'HEAVY_RAIN': return 'Mưa lớn'
    case 'PORT_CLOSURE': return 'Lệnh cấm biển / Đóng cảng'
    case 'MODEL_THUNDERSTORM_INDICATED': return 'Dông sét (mô hình dự báo)'
    case 'MODEL_HIGH_WAVE_INDICATED': return 'Sóng lớn (mô hình dự báo)'
    case 'MODEL_STRONG_WIND_INDICATED': return 'Gió giật mạnh (mô hình dự báo)'
    case 'MODEL_HEAVY_PRECIPITATION_INDICATED': return 'Mưa lớn (mô hình dự báo)'
    case 'FORECAST_DATA_GAP': return 'Thiếu hoặc cũ dữ liệu dự báo'
    default: return 'Cảnh báo thời tiết'
  }
}

/**
 * Sanitizes weather narrative/conflict/history/advisory strings returned by BE so raw enum codes,
 * API routes, HTTP headers, or internal tags never leak directly into standard UI copy (P01–P07).
 */
export function sanitizeWeatherTextVi(raw: string | null | undefined): string {
  if (!raw) return ''
  let text = raw.trim()
  if (!text) return ''

  text = text.replace(/;\s*ghi nhận thủ công\s+MANUAL_INGESTION/gi, '; ghi nhận nhập thủ công')
  text = text.replace(/^MANUAL_INGESTION:\s*/i, 'Nhập thủ công — ')
  text = text.replace(/\bMANUAL_INGESTION\b/g, 'nhập thủ công')
  text = text.replace(/\[RETRACTED:\s*([^\]]+)\]/gi, '(Đã thu hồi: $1)')
  text = text.replace(/\[RETRACTED\]/gi, '(Đã thu hồi)')
  text = text.replace(/\(PUT\s+\/api\/cruises\/\{id\}\/itinerary\)/gi, '(cập nhật lịch trình trong không gian chuyến)')
  text = text.replace(/PUT\s+\/api\/cruises\/\{id\}\/itinerary/gi, 'cập nhật lịch trình trong không gian chuyến')
  text = text.replace(/với\s+If-Match\/revision/gi, 'có kiểm soát phiên bản')
  text = text.replace(/If-Match\/revision/gi, 'kiểm soát phiên bản')
  text = text.replace(/\(POST_APPROVAL_RESCHEDULE_DECISION_REQUIRED\)/gi, '(yêu cầu quyết định điều chỉnh sau phê duyệt)')
  text = text.replace(/\bPOST_APPROVAL_RESCHEDULE_DECISION_REQUIRED\b/g, 'yêu cầu quyết định điều chỉnh sau phê duyệt')
  text = text.replace(/\(NEEDS_RE_REVIEW\)/gi, '(cần rà soát lại)')
  text = text.replace(/\bNEEDS_RE_REVIEW\b/g, 'cần rà soát lại')
  text = text.replace(/không tự kết luận\s+SAFE\/UNSAFE/gi, 'không tự kết luận an toàn hay không an toàn')
  text = text.replace(/\bSAFE\/UNSAFE\b/g, 'an toàn hay không an toàn')
  text = text.replace(/\(UNAVAILABLE\)/g, '(chưa sẵn sàng)')
  text = text.replace(/\(STALE\)/g, '(dữ liệu cũ)')
  text = text.replace(/trạng thái\s+DRAFT\b/g, 'trạng thái Bản nháp')
  text = text.replace(/ép về\s+DRAFT\b/g, 'chuyển về Bản nháp')
  text = text.replace(/từ\s+Product Owner/gi, 'từ cấp phê duyệt sản phẩm')

  const prefixMatch = /^([A-Z][A-Z0-9_]{2,}):\s*(.*)$/s.exec(text)
  if (prefixMatch) {
    const code = prefixMatch[1]
    const rest = prefixMatch[2].trim()
    const mapped = WEATHER_TEXT_PREFIX_LABELS_VI[code]
    if (mapped) {
      text = rest ? `${mapped}: ${rest}` : mapped
    } else if (rest) {
      text = rest
    }
  }

  text = text.replace(/\bOPS\b/g, 'Quản lý vận hành')
  return text.trim()
}
