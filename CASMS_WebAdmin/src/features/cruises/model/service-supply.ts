import type { Decimal } from '../api/crm-v3-api'
import { formatMoney, multiplyDecimals } from './crm-v3-economics'

export type ServiceSupplySelection = {
  assignmentId: string; serviceScheduleId: string | null; supplierId: string | null; offeringId: string | null
  stationId: string | null; quantity: Decimal; unitCost: Decimal | null; currency: string | null
  unit: string | null; costComponent: string | null; engagementType: string | null
  status: string; activityId: string | null; excursionId: string | null
}
export type ServiceSupplyOption = {
  offeringId: string; code: string; supplierId: string; supplierName: string; stationId: string | null
  unitCost: Decimal; currency: string; unit: string; costComponent: string; engagementType: string | null
  maxQuantity: number | null; selectable: boolean
}
// These are the fields actually exposed by GET serving-windows. It does not expose status or operational_window_id.
export type SupplySchedule = {
  id: string; serviceId?: string; name: string; cruiseStopId?: string | null; supplierId?: string | null
  startsAt?: string; endsAt?: string
  timeZoneId?: string | null; location?: string | null
}
export type SupplyKind = 'SERVICE' | 'ACTIVITY' | 'SHORE'
export type ProgramSupplyKind = Exclude<SupplyKind, 'SERVICE'>
export type SupplyOccurrence = SupplySchedule & { kind: SupplyKind; capacity?: number | null; supplierName?: string | null }
export const supplyKindLabels: Record<SupplyKind, string> = { SERVICE: 'Dịch vụ', ACTIVITY: 'Hoạt động trên tàu', SHORE: 'Tour trên bờ' }
export function selectionKind(item: ServiceSupplySelection): SupplyKind | null {
  const identities = [item.serviceScheduleId, item.activityId, item.excursionId].filter(Boolean)
  return identities.length !== 1 ? null : item.serviceScheduleId ? 'SERVICE' : item.activityId ? 'ACTIVITY' : 'SHORE'
}
export function selectionOccurrenceId(item: ServiceSupplySelection): string | null {
  return selectionKind(item) === 'SERVICE' ? item.serviceScheduleId : selectionKind(item) === 'ACTIVITY' ? item.activityId
    : selectionKind(item) === 'SHORE' ? item.excursionId : null
}
export const currentSupplySelections = (rows: readonly ServiceSupplySelection[], kind: SupplyKind, id: string) =>
  rows.filter(item => selectionKind(item) === kind && selectionOccurrenceId(item) === id && item.status !== 'CANCELLED')
export const supplyStatusLabels: Readonly<Record<string, string>> = {
  DRAFT: 'Nguồn cung dự kiến', CONFIRMED: 'Đã xác nhận', CANCELLED: 'Đã hủy',
}
export const engagementLabel = (value: string | null) => value === 'LONG_TERM' ? 'Dài hạn'
  : value === 'SHORT_TERM' ? 'Ngắn hạn' : 'Chưa có dữ liệu'
export const componentLabel = (value: string | null) => value === 'ALL_IN' ? 'Trọn gói, đã gồm nhân công'
  : value === 'DIRECT_NON_LABOR' ? 'Chi phí trực tiếp, không gồm nhân công' : 'Chưa có dữ liệu'
export const isServiceSelection = (row: ServiceSupplySelection) => row.activityId === null && row.excursionId === null
export const currentServiceSelections = (rows: readonly ServiceSupplySelection[], scheduleId: string) =>
  rows.filter(row => isServiceSelection(row) && row.serviceScheduleId === scheduleId && row.status !== 'CANCELLED')

export function quantityError(value: string): string | null {
  const input = value.trim()
  if (!/^\d+(?:\.\d{1,2})?$/.test(input) || !Number.isFinite(Number(input)) || Number(input) <= 0
    || input.split('.')[0].replace(/^0+/, '').length > 10) {
    return 'Nhập số lượng lớn hơn 0, tối đa 10 chữ số phần nguyên và 2 chữ số thập phân.'
  }
  return null
}
export function optionSelectable(option: ServiceSupplyOption, kind: SupplyKind = 'SERVICE'): boolean {
  return option.selectable && (kind !== 'SERVICE' || option.engagementType === 'SHORT_TERM'
    || option.engagementType === 'LONG_TERM' && option.stationId !== null)
}
/** Only reject known ineligible rows here. A row passing this check still needs positive BE options evidence. */
export function scheduleSupplyBlocker(schedule: SupplySchedule, departure: string, arrival: string): string | null {
  if (schedule.cruiseStopId) return 'Lịch dịch vụ tại điểm dừng không thuộc phạm vi chọn nguồn cung trên tàu.'
  const start = Date.parse(schedule.startsAt ?? ''), end = Date.parse(schedule.endsAt ?? '')
  const from = Date.parse(departure), to = Date.parse(arrival)
  if (![start, end, from, to].every(Number.isFinite)) return 'Chưa đủ thông tin thời gian để đối chiếu lịch dịch vụ.'
  if (end <= start || start < from || end > to) return 'Lịch dịch vụ không nằm trọn trong thời gian chuyến.'
  return null
}
export function formatSupplyAmount(value: Decimal | null, currency: string | null): string {
  if (value === null || !currency) return 'Chưa có dữ liệu'
  return formatMoney(value, currency)
}
export function estimatedSupplyAmount(quantity: Decimal, unitCost: Decimal | null, currency: string | null): string {
  if (unitCost === null || quantityError(String(quantity))) return 'Chưa có dữ liệu'
  // Presentation estimate only; never written into the economics forecast or an assignment payload.
  return formatSupplyAmount(multiplyDecimals(quantity, unitCost), currency)
}
export const supplyErrorMessages: Readonly<Record<string, string>> = {
  CRUISE_SUPPLY_SCOPE_FORBIDDEN: 'Bạn không còn quyền xử lý nguồn cung của chuyến này. Đối chiếu lại phân công và trạng thái bàn giao.',
  CRUISE_SUPPLY_ALREADY_SELECTED: 'Chương trình đã có nguồn cung hiện hành. Tải lại lựa chọn trước khi thao tác tiếp.',
  CRUISE_SUPPLY_OFFERING_INVALID: 'Nguồn cung không còn đủ điều kiện cho lịch này. Giữ số lượng và tải lại danh sách nguồn cung.',
  CRUISE_SUPPLY_STATION_REQUIRED: 'Nguồn cung dài hạn chưa có station khả dụng trên tàu. Liên hệ Vận hành để bổ sung.',
  CRUISE_SUPPLY_QUANTITY_EXCEEDED: 'Số lượng vượt định mức của offering trên toàn chuyến. Đối chiếu các lựa chọn đang dùng cùng nguồn cung.',
  V3_INTERNAL_GUIDANCE_NOT_ALLOWED: 'Hoạt động danh mục chưa được bật cho phép hướng dẫn nội bộ (internal_guidance_allowed).',
  V3_INTERNAL_GUIDANCE_STAFF_REQUIRED: 'Nhân viên hướng dẫn nội bộ phải là nhân viên công ty đang hoạt động đã được CRM phân công vào chuyến.',
  V3_INTERNAL_GUIDANCE_INVALID: 'Cấu hình hướng dẫn nội bộ chưa hợp lệ (kiểm tra danh mục, giá 0 VND và nhân viên công ty phụ trách).',
}

export type ActivitySupplySourceStatus =
  | 'EXTERNAL'
  | 'INTERNAL_CONFIRMED'
  | 'INTERNAL_UNVERIFIED_READBACK'
  | 'CONFLICTING_EVIDENCE'
  | 'UNCONFIGURED'

export type ActivitySourceClassification = {
  status: ActivitySupplySourceStatus
  contradictsCachedPut: boolean
  blocksExternalSelection: boolean
  externalBlockReason: string | null
}

export function classifyActivitySupplySource(params: {
  hasActiveExternalSupply: boolean
  internalGuidanceSource?: boolean | null
  confirmedInternalGuidance?: { responsibleUserId: string; price: number | string; currencyCode: string } | null
  hasInternalGuidanceIssue?: boolean
  responsibleUserId?: string | null
  price?: number | null
  currencyCode?: string | null
}): ActivitySourceClassification {
  const {
    hasActiveExternalSupply,
    internalGuidanceSource,
    confirmedInternalGuidance,
    hasInternalGuidanceIssue = false,
    responsibleUserId,
    price,
    currencyCode,
  } = params

  // 1. Canonical GET explicitly declares internalGuidanceSource === false -> overrides stale local PUT cache.
  if (internalGuidanceSource === false) {
    return {
      status: hasActiveExternalSupply ? 'EXTERNAL' : 'UNCONFIGURED',
      contradictsCachedPut: Boolean(confirmedInternalGuidance),
      blocksExternalSelection: false,
      externalBlockReason: null,
    }
  }

  // 2. Canonical GET or server completion issue explicitly proves internal_guidance_source === true.
  if (internalGuidanceSource === true || hasInternalGuidanceIssue) {
    if (hasActiveExternalSupply) {
      return {
        status: 'CONFLICTING_EVIDENCE',
        contradictsCachedPut: false,
        blocksExternalSelection: true,
        externalBlockReason: 'Hoạt động đang đồng thời có nguồn cung ngoài và hướng dẫn nội bộ trên máy chủ. Không thể tạo thêm nguồn cung ngoài.',
      }
    }
    return {
      status: 'INTERNAL_CONFIRMED',
      contradictsCachedPut: false,
      blocksExternalSelection: true,
      externalBlockReason: 'Máy chủ chưa hỗ trợ chuyển ngược từ hướng dẫn nội bộ sang nguồn cung ngoài (BE_CONTRACT_GAP).',
    }
  }

  // 3. Canonical GET omits internalGuidanceSource (BE_CONTRACT_GAP).
  if (confirmedInternalGuidance) {
    const getContradictsPut = hasActiveExternalSupply
      || (responsibleUserId !== undefined && responsibleUserId !== confirmedInternalGuidance.responsibleUserId)
      || (price !== undefined && price !== 0)
      || (currencyCode !== undefined && currencyCode?.trim().toUpperCase() !== 'VND')
    if (getContradictsPut) {
      return {
        status: hasActiveExternalSupply ? 'EXTERNAL' : 'CONFLICTING_EVIDENCE',
        contradictsCachedPut: true,
        blocksExternalSelection: !hasActiveExternalSupply,
        externalBlockReason: hasActiveExternalSupply
          ? null
          : 'Dữ liệu GET hiện hành không khớp kết quả lưu hướng dẫn nội bộ trước đó. Tải lại và đối chiếu trước khi chọn nguồn cung ngoài.',
      }
    }
    return {
      status: 'INTERNAL_CONFIRMED',
      contradictsCachedPut: false,
      blocksExternalSelection: true,
      externalBlockReason: 'Máy chủ chưa hỗ trợ chuyển ngược từ hướng dẫn nội bộ sang nguồn cung ngoài (BE_CONTRACT_GAP).',
    }
  }

  if (hasActiveExternalSupply) {
    return {
      status: 'EXTERNAL',
      contradictsCachedPut: false,
      blocksExternalSelection: false,
      externalBlockReason: null,
    }
  }

  // Conservative guard: never infer internal guidance solely from price === 0.
  // Only when an explicit responsibleUserId is present without external supply do we treat readback as unverified internal.
  if (responsibleUserId) {
    return {
      status: 'INTERNAL_UNVERIFIED_READBACK',
      contradictsCachedPut: false,
      blocksExternalSelection: true,
      externalBlockReason: 'Hoạt động đã có nhân sự phụ trách nhưng GET /activities không trả cờ internalGuidanceSource (BE_CONTRACT_GAP). Tạm khóa chọn nguồn cung ngoài để tránh xung đột nguồn.',
    }
  }

  return {
    status: 'UNCONFIGURED',
    contradictsCachedPut: false,
    blocksExternalSelection: false,
    externalBlockReason: null,
  }
}

export function formatOfficialSalePrice(price: number | null | undefined, currency: string | null | undefined): string {
  const code = currency?.trim().toUpperCase()
  if (price == null || !Number.isFinite(price) || price < 0 || !code) {
    return 'Chưa có giá bán hợp lệ'
  }
  if (price === 0) return `0 ${code} (Miễn phí)`
  return `${new Intl.NumberFormat('vi-VN').format(price)} ${code}`
}

export function longTermStationSummary(engagementType: string | null, stationId: string | null): string | null {
  if (engagementType === 'LONG_TERM') {
    return stationId
      ? 'Dài hạn · Đã gắn điểm phục vụ (tự động kế thừa khu vực & POS khi chuyển Duyệt tàu)'
      : 'Dài hạn · Thiếu điểm phục vụ khả dụng trên tàu (không thể chọn)'
  }
  if (engagementType === 'SHORT_TERM') return 'Ngắn hạn'
  return stationId ? 'Đã gắn điểm phục vụ' : null
}
