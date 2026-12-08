import type { Decimal } from '../api/crm-v3-api'
import { formatMoney, multiplyDecimals } from './crm-v3-economics'

export type ServiceSupplySelection = {
  assignmentId: string; serviceScheduleId: string | null; supplierId: string | null; offeringId: string | null
  stationId: string | null; quantity: Decimal; unitCost: Decimal | null; currency: string | null
  unit: string | null; costComponent: string | null; engagementType: string | null
  status: string; activityId: string | null; excursionId: string | null
  fulfillmentMode?: string | null
}
export type SupplyDataOrigin = 'OPERATIONAL' | 'ESTIMATE'

export type ServiceSupplyOption = {
  offeringId: string; code: string; supplierId: string; supplierName: string; stationId: string | null
  unitCost: Decimal; currency: string; unit: string; costComponent: string; engagementType: string | null
  maxQuantity: number | null; selectable: boolean
  planningReady: boolean; operationalReady: boolean; dataOrigin: SupplyDataOrigin; operationalBlockers: string[]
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
export type SupplyOptionCategory = 'PLANNING' | 'OPERATIONAL' | 'INELIGIBLE'

export const operationalBlockerLabels: Readonly<Record<string, string>> = {
  SUPPLIER_NOT_VERIFIED: 'Nhà cung cấp chưa được xác minh.',
  SUPPLIER_CONTRACT_NOT_SIGNED: 'Hợp đồng chưa hoàn tất ký kết.',
}

export function formatOperationalBlocker(code: string): string {
  return operationalBlockerLabels[code] ?? 'Cần hoàn thiện điều kiện vận hành trước bước xác nhận.'
}

export function isOperationalOptionSelectable(option: ServiceSupplyOption, kind: SupplyKind = 'SERVICE'): boolean {
  if (!option.selectable || !option.operationalReady || option.dataOrigin !== 'OPERATIONAL') return false
  return kind !== 'SERVICE'
    || option.engagementType === 'SHORT_TERM'
    || (option.engagementType === 'LONG_TERM' && option.stationId !== null)
}

export function isPlanningOptionSelectable(option: ServiceSupplyOption, includePlanning: boolean): boolean {
  return includePlanning
    && option.selectable
    && option.planningReady
    && !option.operationalReady
    && option.dataOrigin === 'ESTIMATE'
}

export function optionSelectable(
  option: ServiceSupplyOption,
  kind: SupplyKind = 'SERVICE',
  includePlanning = false,
): boolean {
  return isOperationalOptionSelectable(option, kind) || isPlanningOptionSelectable(option, includePlanning)
}

export function needsPlanningEstimateFlag(option: ServiceSupplyOption, includePlanning: boolean): boolean {
  return isPlanningOptionSelectable(option, includePlanning)
}

export function classifySupplyOption(
  option: ServiceSupplyOption,
  kind: SupplyKind = 'SERVICE',
  includePlanning = false,
): SupplyOptionCategory {
  if (isOperationalOptionSelectable(option, kind)) return 'OPERATIONAL'
  if (isPlanningOptionSelectable(option, includePlanning)) return 'PLANNING'
  return 'INELIGIBLE'
}

export function optionMissingConditions(
  option: ServiceSupplyOption,
  kind: SupplyKind = 'SERVICE',
): string[] {
  const reasons: string[] = []
  for (const code of option.operationalBlockers) {
    const label = formatOperationalBlocker(code)
    if (!reasons.includes(label)) reasons.push(label)
  }
  if (kind === 'SERVICE' && option.engagementType === 'LONG_TERM' && option.stationId === null) {
    reasons.push('Chưa bố trí điểm phục vụ trên tàu.')
  }
  return reasons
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
}
