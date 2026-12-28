/**
 * Pure formatting, Vietnam timezone (Asia/Ho_Chi_Minh), and safe Vietnamese presentation labels
 * for the OceVie Clean Core Role Dashboards.
 * Zero React/DOM imports for direct Node testability.
 */

export const VN_TIME_ZONE = 'Asia/Ho_Chi_Minh'
export const VN_OFFSET_MS = 7 * 60 * 60 * 1000
export const DAY_MS = 24 * 60 * 60 * 1000

const vndFormatter = new Intl.NumberFormat('vi-VN')
const decimalFormatter = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 })

const vnTimeFormatter = new Intl.DateTimeFormat('vi-VN', {
  timeZone: VN_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

const vnDateFormatter = new Intl.DateTimeFormat('vi-VN', {
  timeZone: VN_TIME_ZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})

const vnShortDateFormatter = new Intl.DateTimeFormat('vi-VN', {
  timeZone: VN_TIME_ZONE,
  day: '2-digit',
  month: '2-digit',
})

const vnWeekdayShortFormatter = new Intl.DateTimeFormat('vi-VN', {
  timeZone: VN_TIME_ZONE,
  weekday: 'short',
})

const vnDateTimeFormatter = new Intl.DateTimeFormat('vi-VN', {
  timeZone: VN_TIME_ZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

const vnShortDateTimeFormatter = new Intl.DateTimeFormat('vi-VN', {
  timeZone: VN_TIME_ZONE,
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

export function parseInstantMs(iso: string | null | undefined): number | null {
  if (!iso || typeof iso !== 'string') return null
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : null
}

/**
 * Formats an exact integer VND value.
 * Preserves 0 as "0 ₫" and distinguishes null/undefined as "Chưa xác định".
 */
export function formatVnd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isSafeInteger(value)) {
    return 'Chưa xác định'
  }
  const normalized = Object.is(value, -0) ? 0 : value
  return `${vndFormatter.format(normalized)}\u00A0₫`
}

/**
 * Formats VND compactly for dense KPI tiles while preserving exact 0 and null distinction.
 */
export function formatCompactVnd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isSafeInteger(value)) {
    return 'Chưa xác định'
  }
  const normalized = Object.is(value, -0) ? 0 : value
  const abs = Math.abs(normalized)
  if (abs >= 1_000_000_000) {
    return `${decimalFormatter.format(normalized / 1_000_000_000)} tỷ\u00A0₫`
  }
  if (abs >= 1_000_000) {
    return `${decimalFormatter.format(normalized / 1_000_000)} tr\u00A0₫`
  }
  return `${vndFormatter.format(normalized)}\u00A0₫`
}

export function formatCount(value: number | null | undefined, suffix = ''): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return 'Chưa xác định'
  }
  const normalized = Object.is(value, -0) ? 0 : value
  const formatted = vndFormatter.format(normalized)
  return suffix ? `${formatted} ${suffix}` : formatted
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return 'Chưa xác định'
  }
  const normalized = Object.is(value, -0) ? 0 : value
  return `${decimalFormatter.format(normalized)}%`
}

export function formatVnTime(iso: string | null | undefined): string {
  const ms = parseInstantMs(iso)
  if (ms === null) return 'Chưa có giờ'
  return vnTimeFormatter.format(new Date(ms))
}

export function formatVnDate(iso: string | null | undefined): string {
  const ms = parseInstantMs(iso)
  if (ms === null) return 'Chưa có ngày'
  return vnDateFormatter.format(new Date(ms))
}

export function formatVnShortDate(iso: string | null | undefined): string {
  const ms = parseInstantMs(iso)
  if (ms === null) return '—'
  return vnShortDateFormatter.format(new Date(ms))
}

export function formatVnDateTime(iso: string | null | undefined): string {
  const ms = parseInstantMs(iso)
  if (ms === null) return 'Chưa xác định'
  return vnDateTimeFormatter.format(new Date(ms))
}

export function formatVnShortDateTime(iso: string | null | undefined): string {
  const ms = parseInstantMs(iso)
  if (ms === null) return 'Chưa xác định'
  return vnShortDateTimeFormatter.format(new Date(ms))
}

/**
 * Converts a UTC ms timestamp to Vietnam calendar date string YYYY-MM-DD.
 */
export function toVnYmd(ms: number): string {
  const shifted = new Date(ms + VN_OFFSET_MS)
  const y = shifted.getUTCFullYear()
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0')
  const d = String(shifted.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function todayVnYmd(nowMs: number = Date.now()): string {
  return toVnYmd(nowMs)
}

export function addDaysYmd(ymd: string, deltaDays: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd)
  if (!match) return todayVnYmd()
  const utcMid = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  const next = new Date(utcMid + deltaDays * DAY_MS)
  const y = next.getUTCFullYear()
  const m = String(next.getUTCMonth() + 1).padStart(2, '0')
  const d = String(next.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function formatYmdDisplay(ymd: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd)
  if (!match) return ymd
  return `${match[3]}/${match[2]}/${match[1]}`
}

export function formatYmdShort(ymd: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd)
  if (!match) return ymd
  return `${match[3]}/${match[2]}`
}

export function formatYmdWeekdayShort(ymd: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd)
  if (!match) return ''
  const noonVnUtc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 5, 0, 0)
  return vnWeekdayShortFormatter.format(new Date(noonVnUtc))
}

/**
 * Formats ReportMetadata.asOf safely.
 * Never prints "Vừa cập nhật" when source timestamp is missing.
 */
export function formatAsOfLabel(asOf: string | null | undefined): string {
  const ms = parseInstantMs(asOf)
  if (ms === null) return 'Chưa có mốc cập nhật từ hệ thống'
  return `Số liệu lúc ${vnDateTimeFormatter.format(new Date(ms))} (giờ Việt Nam)`
}

export function formatDataCompleteness(completeness: string | null | undefined): {
  label: string
  isPartial: boolean
} {
  if (!completeness) {
    return { label: 'Chưa rõ mức độ đầy đủ dữ liệu', isPartial: true }
  }
  switch (completeness.toUpperCase()) {
    case 'COMPLETE':
      return { label: 'Dữ liệu đầy đủ', isPartial: false }
    case 'PARTIAL':
    case 'INCOMPLETE':
      return { label: 'Dữ liệu chưa đầy đủ', isPartial: true }
    default:
      return { label: 'Cần đối chiếu thêm dữ liệu', isPartial: true }
  }
}

export function formatCruiseStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case 'DRAFT':
      return 'Bản nháp'
    case 'PENDING_APPROVAL':
      return 'Chờ phê duyệt'
    case 'APPROVED':
      return 'Đã phê duyệt'
    case 'IN_PROGRESS':
      return 'Đang vận hành'
    case 'COMPLETED':
      return 'Đã hoàn thành'
    case 'CANCELLED':
      return 'Đã hủy'
    default:
      return 'Chưa xác định'
  }
}

export function cruiseStatusTone(
  status: string | null | undefined,
): 'neutral' | 'success' | 'warning' | 'info' | 'error' {
  switch (status) {
    case 'IN_PROGRESS':
      return 'info'
    case 'APPROVED':
    case 'COMPLETED':
      return 'success'
    case 'PENDING_APPROVAL':
      return 'warning'
    case 'CANCELLED':
      return 'error'
    default:
      return 'neutral'
  }
}

export function formatSaleControlLabel(saleControl: string | null | undefined): string {
  switch (saleControl) {
    case 'NOT_OPEN':
      return 'Chưa bật bán'
    case 'OPEN':
      return 'Đã bật bán'
    case 'SUSPENDED':
      return 'Tạm dừng bán'
    case 'CLOSED':
      return 'Đã đóng bán'
    default:
      return 'Chưa xác định'
  }
}

export function formatSaleStateLabel(saleState: string | null | undefined): string {
  switch (saleState) {
    case 'NOT_YET_OPEN':
      return 'Chưa đến thời điểm mở bán'
    case 'OPEN':
      return 'Đang trong khung mở bán'
    case 'SUSPENDED':
      return 'Tạm dừng mở bán'
    case 'CLOSED':
      return 'Đã kết thúc mở bán'
    case 'SOLD_OUT':
      return 'Hết chỗ'
    default:
      return 'Chưa xác định'
  }
}

export function formatTransactionNotReadyReason(reason: string | null | undefined): string {
  if (!reason) return 'Chưa rõ nguyên nhân cụ thể; cần kiểm tra chi tiết hồ sơ chuyến.'
  switch (reason) {
    case 'CRUISE_NOT_APPROVED':
      return 'Chuyến chưa được phê duyệt kế hoạch.'
    case 'SALE_NOT_YET_OPEN':
      return 'Chưa đến thời điểm mở bán hoặc chưa bật mở bán.'
    case 'SALE_SUSPENDED':
      return 'Hoạt động mở bán đang tạm dừng.'
    case 'SALE_CLOSED':
      return 'Đã đóng bán hoặc qua hạn đóng bán.'
    case 'APPROVAL_BLOCKERS_PRESENT':
      return 'Còn hạng mục kế hoạch chưa hoàn tất (phân công, giá phòng, đội hoặc hải trình).'
    case 'PAYMENT_INFRASTRUCTURE_UNAVAILABLE':
      return 'Hạ tầng thanh toán hiện chưa sẵn sàng.'
    case 'NO_AVAILABLE_CABIN_OR_CAPACITY':
      return 'Không còn phòng trống phù hợp với sức chứa hành khách còn lại (cần kiểm tra từng hạng phòng, không suy từ giới hạn tổng).'
    case 'NO_FEASIBLE_SERVICE_PACKAGE':
      return 'Chưa có gói dịch vụ hoạt động đủ sức chứa cho số khách tối thiểu của phòng trống.'
    default:
      return 'Chuyến chưa đủ điều kiện nhận giao dịch đặt chỗ; mở chi tiết chuyến để rà soát.'
  }
}

export function formatInspectionStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case 'READY':
      return 'Đã đạt kiểm tra tàu'
    case 'IN_PROGRESS':
      return 'Đang kiểm tra tàu'
    case 'PENDING':
      return 'Chờ kiểm tra tàu'
    case 'FAILED':
      return 'Kiểm tra chưa đạt'
    case 'NONE':
      return 'Chưa tạo phiếu kiểm tra'
    default:
      return 'Chưa xác định'
  }
}

export function formatBlockerCategoryLabel(category: string): string {
  switch (category) {
    case 'ASSIGNMENT':
      return 'Thiếu phân công điều phối'
    case 'PRICING':
      return 'Thiếu giá hạng phòng'
    case 'TEAMS':
      return 'Thiếu đội nhân sự'
    case 'ITINERARY':
      return 'Thiếu hải trình'
    case 'INSPECTION':
      return 'Chưa đạt kiểm tra tàu'
    default:
      return 'Hạng mục cần rà soát'
  }
}

export function formatShipStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case 'ACTIVE':
      return 'Đang hoạt động'
    case 'INACTIVE':
      return 'Tạm ngừng'
    case 'MAINTENANCE':
      return 'Đang bảo trì'
    case 'DECOMMISSIONED':
      return 'Ngừng khai thác'
    default:
      return 'Chưa xác định'
  }
}

export function formatShipResourceBlocker(raw: string): string {
  if (raw === 'BINARY_3D_ASSET_MISSING') return 'Chưa có tệp mô hình tàu 3D'
  if (raw === 'NO_ACTIVE_CABINS') return 'Chưa có phòng hoạt động'
  if (raw.startsWith('PENDING_INSPECTIONS:')) {
    const n = raw.split(':')[1]
    return `Còn ${n} phiếu kiểm tra tàu chưa hoàn tất`
  }
  if (raw.startsWith('SCHEDULED_MAINTENANCE:')) {
    const n = raw.split(':')[1]
    return `Có ${n} lịch bảo trì đang lên lịch`
  }
  if (raw.startsWith('SHIP_NOT_ACTIVE:')) {
    const st = raw.split(':')[1]
    return `Tình trạng tàu hiện tại: ${formatShipStatusLabel(st)}`
  }
  return 'Cần kiểm tra điều kiện sẵn sàng của tàu'
}

export function formatMaintenanceScopeLabel(scope: string): string {
  switch (scope) {
    case 'SHIP':
      return 'Toàn tàu'
    case 'AREA':
      return 'Khu vực trên tàu'
    case 'CABIN':
      return 'Phòng nghỉ'
    default:
      return 'Phạm vi khác'
  }
}

export function formatMaintenanceStatusLabel(status: string): string {
  switch (status) {
    case 'SCHEDULED':
      return 'Đang lên lịch'
    case 'CANCELLED':
      return 'Đã hủy lịch'
    default:
      return 'Chưa xác định'
  }
}

export function formatFinanceDateBasisLabel(basis: string): string {
  switch (basis) {
    case 'PLANNED_DEPARTURE':
      return 'Theo ngày khởi hành dự kiến'
    case 'ACTUAL_COMPLETION':
      return 'Theo ngày kết thúc thực tế của chuyến'
    case 'BOOKING_CREATED':
      return 'Theo ngày tạo đơn đặt chỗ'
    case 'PAYMENT_RECEIVED':
      return 'Theo ngày xác minh giao dịch'
    case 'RECONCILIATION_CREATED_AT':
      return 'Theo ngày tạo hồ sơ đối soát'
    case 'ALL_TIME':
      return 'Toàn thời gian'
    default:
      return 'Theo kỳ truy vấn'
  }
}

export function formatSupplierDateBasisLabel(basis: string | null | undefined): string {
  switch (basis) {
    case 'USAGE_OCCURRED':
      return 'Theo ngày phát sinh sử dụng dịch vụ'
    case 'PLANNED_DEPARTURE':
      return 'Theo ngày khởi hành dự kiến của chuyến'
    default:
      return 'Theo ngày khởi hành dự kiến của chuyến'
  }
}

export function formatReconciliationExceptionLabel(exceptionType: string): string {
  switch (exceptionType) {
    case 'UNMATCHED':
      return 'Chưa khớp đơn đặt chỗ'
    case 'OVERPAID':
      return 'Chuyển thừa so với đơn'
    case 'UNDERPAID':
      return 'Chuyển thiếu so với đơn'
    case 'LATE_AFTER_EXPIRY':
      return 'Chuyển sau khi hết hạn giữ chỗ'
    case 'BOOKING_CANCELLED':
      return 'Đơn đặt chỗ đã hủy'
    case 'DUPLICATE_PAYMENT':
      return 'Giao dịch chuyển trùng'
    case 'CRUISE_CANCELLED_PAID':
      return 'Chuyến đi đã hủy sau thanh toán'
    default:
      return 'Ngoại lệ đối soát'
  }
}

export function formatReconciliationStatusLabel(status: string): string {
  switch (status) {
    case 'OPEN':
      return 'Chờ xử lý'
    case 'IN_REVIEW':
      return 'Đang xem xét'
    case 'REFUND_PENDING':
      return 'Chờ xử lý hoàn tiền'
    case 'RESOLVED':
      return 'Đã xử lý'
    case 'REFUNDED':
      return 'Đã hoàn tiền'
    default:
      return 'Chưa xác định'
  }
}

export function formatOfflineEventTypeLabel(eventType: string): string {
  switch (eventType) {
    case 'SERVICE_USAGE':
      return 'Lượt dùng dịch vụ'
    case 'ACTIVITY_ATTENDANCE':
      return 'Điểm danh hoạt động'
    case 'CHECK_IN':
    case 'PASSENGER_CHECK_IN':
      return 'Thủ tục lên tàu'
    case 'BOARDING':
      return 'Lên tàu'
    case 'DISEMBARK':
      return 'Xuống bờ'
    default:
      return 'Bản ghi ngoại tuyến'
  }
}

export function formatOfflineReviewReasonLabel(reasonCode: string | null): string {
  if (!reasonCode) return 'Cần đối chiếu thủ công'
  switch (reasonCode) {
    case 'UPLOAD_OUTSIDE_GRACE_PERIOD':
      return 'Đồng bộ quá thời hạn cho phép sau chuyến'
    case 'FUTURE_OCCURRENCE_TIMESTAMP':
      return 'Thời điểm ghi nhận vượt quá giờ hiện tại của máy chủ'
    case 'OCCURRENCE_BEFORE_CAPTURE_AUTHORIZATION':
      return 'Thời điểm ghi nhận trước mốc mở phiên thiết bị'
    case 'OCCURRENCE_OUTSIDE_VOYAGE_WINDOW':
      return 'Thời điểm ghi nhận nằm ngoài khung vận hành chuyến'
    case 'OCCURRENCE_BEFORE_VOYAGE_START':
      return 'Thời điểm ghi nhận trước khi chuyến khởi hành'
    case 'OCCURRENCE_BEFORE_CHECKIN_WINDOW':
      return 'Thời điểm ghi nhận trước khung giờ làm thủ tục'
    case 'INVALID_PAYLOAD':
      return 'Dữ liệu bản ghi ngoại tuyến không hợp lệ'
    case 'INVALID_CREDENTIAL_OR_QR':
      return 'Mã hành khách hoặc khóa thiết bị không hợp lệ'
    case 'NOT_ENTITLED_OR_FORBIDDEN':
      return 'Hành khách không có quyền lợi hoặc vượt phạm vi thiết bị'
    case 'RESOURCE_NOT_FOUND':
      return 'Không tìm thấy hành khách, dịch vụ hoặc khung giờ tương ứng'
    case 'STATE_CONFLICT':
      return 'Xung đột trạng thái khi đồng bộ (trùng hoặc đã hủy)'
    case 'BUSINESS_RULE_VIOLATION':
      return 'Chưa đáp ứng quy tắc nghiệp vụ của chuyến đi'
    case 'DATA_INTEGRITY_CONFLICT':
      return 'Xung đột toàn vẹn dữ liệu khi đồng bộ'
    case 'VALIDATION_FAILED':
      return 'Dữ liệu không vượt qua kiểm tra hợp lệ'
    case 'STALE_SNAPSHOT':
      return 'Dữ liệu đồng bộ từ bản chụp cũ'
    case 'DUPLICATE_CONFLICT':
      return 'Trùng sự kiện cần xác minh'
    case 'ENTITLEMENT_MISMATCH':
      return 'Quyền lợi không khớp tại thời điểm đồng bộ'
    case 'WINDOW_OUT_OF_RANGE':
      return 'Thời điểm ghi nhận lệch khung giờ hoạt động'
    case 'INVALID_CREDENTIAL':
      return 'Mã hành khách hoặc phiên thiết bị cần xác minh'
    default:
      return 'Cần nhân sự phụ trách đối chiếu'
  }
}

export function formatAccountStatusLabel(status: string): string {
  switch (status) {
    case 'ACTIVE':
      return 'Đang hoạt động'
    case 'PENDING':
      return 'Chờ kích hoạt'
    case 'DISABLED':
      return 'Đã vô hiệu hóa'
    default:
      return 'Trạng thái khác'
  }
}

export function formatSupplierKindLabel(kind: string | null | undefined): string {
  switch (kind) {
    case 'SERVICE_ACTIVITY':
      return 'Dịch vụ và hoạt động'
    case 'CREW':
      return 'Đội nhân sự vận hành'
    case 'BOTH':
      return 'Dịch vụ và đội nhân sự'
    default:
      return 'Đối tác cung ứng'
  }
}

export function formatSettlementStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case 'DRAFT':
      return 'Bản nháp'
    case 'READY_FOR_REVIEW':
      return 'Chờ rà soát quyết toán'
    case 'FINALIZED':
      return 'Đã chốt quyết toán'
    case 'APPROVED':
      return 'Đã phê duyệt'
    case 'PARTIALLY_PAID':
      return 'Đã thanh toán một phần'
    case 'PAID':
      return 'Đã thanh toán đủ'
    case 'CANCELLED':
    case 'VOIDED':
      return 'Đã hủy'
    default:
      return 'Trạng thái khác'
  }
}

/** Calendar reports include both from and to in Vietnam time. */
export function reportStartYmd(to: string, days: 7 | 30 | 90): string {
  return addDaysYmd(to, 1 - days)
}

/**
 * Computes a clean human-friendly ceiling for chart axis ticks (e.g. 84M -> 100M, 48 -> 50,
 * 1.15 -> 1.2, 0.3 -> 0.3) without rounding down below rawMax or collapsing fractional values to 0.
 */
export function computeNiceCeiling(rawMax: number): number {
  if (!Number.isFinite(rawMax) || rawMax <= 0) return 1
  const exp = Math.floor(Math.log10(rawMax))
  const base = Math.pow(10, exp)
  const norm = rawMax / base
  let niceNorm = 10
  if (norm <= 1) niceNorm = 1
  else if (norm <= 1.2) niceNorm = 1.2
  else if (norm <= 1.6) niceNorm = 1.6
  else if (norm <= 2) niceNorm = 2
  else if (norm <= 2.5) niceNorm = 2.5
  else if (norm <= 3) niceNorm = 3
  else if (norm <= 4) niceNorm = 4
  else if (norm <= 5) niceNorm = 5
  else if (norm <= 6) niceNorm = 6
  else if (norm <= 8) niceNorm = 8
  const scaled = niceNorm * base
  if (exp >= 1) return Math.round(scaled)
  const precision = Math.pow(10, Math.max(0, 1 - exp))
  return Math.round(scaled * precision) / precision
}
