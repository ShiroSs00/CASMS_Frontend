import type { SupplierStatus, SupplierVerification } from '../../model/supplier-list'

export type SupplierEngagement = 'LONG_TERM' | 'SHORT_TERM'

export type SupplierCapability =
  | 'SHORE_TOUR'
  | 'ONBOARD_SERVICE'
  | 'ONBOARD_ACTIVITY'
  | 'CREW_SUPPLY'
  | 'HOUSEKEEPING_CREW'
  | 'INSURANCE'
  | 'INTERNAL_SHIP'
  | 'UNCLASSIFIED'

/** External capabilities that OPS is permitted to assign via PUT /suppliers/{id}/classification. */
export const ASSIGNABLE_EXTERNAL_CAPABILITIES = [
  'ONBOARD_SERVICE',
  'ONBOARD_ACTIVITY',
  'SHORE_TOUR',
  'CREW_SUPPLY',
  'HOUSEKEEPING_CREW',
  'INSURANCE',
] as const satisfies readonly SupplierCapability[]

export type AssignableExternalCapability = (typeof ASSIGNABLE_EXTERNAL_CAPABILITIES)[number]

export type SupplierCostComponent = 'ALL_IN' | 'DIRECT_NON_LABOR'
export type FulfillmentMode = 'SERVICE_ONLY' | 'MENU_ONLY' | 'HYBRID'
export type SupplierCurrency = 'VND' | 'USD'
export type SupplierContractStatus = 'DRAFT' | 'ACTIVE' | 'EXPIRED' | string
export type SupplierMemberStatus = 'PENDING' | 'ACTIVE' | 'INACTIVE'
export type OfferingSourceKind = 'SERVICE' | 'ACTIVITY' | 'EXCURSION' | 'WORKFORCE'

export type SupplierClassificationDto = {
  supplierId: string
  supplierName: string
  status: SupplierStatus | string
  verificationStatus: SupplierVerification | string
  engagementType: SupplierEngagement | null
  capabilities: SupplierCapability[]
}

export type SupplierClassificationRequest = {
  engagementType: SupplierEngagement
  capabilities: AssignableExternalCapability[]
}

export type SupplierContractDto = {
  contractId: string
  code: string
  version: number
  status: SupplierContractStatus
  engagementType: SupplierEngagement | null
  validFrom: string
  validTo: string
  terms: string
  previousContractId: string | null
  signedOn: string | null
  documentRef: string | null
}

export type SupplierContractCreateRequest = {
  code: string
  engagementType: SupplierEngagement
  validFrom: string
  validTo: string
  terms: string
}

export type SupplierContractActivateRequest = {
  signedOn: string
  documentRef: string
}

export type SupplierContractRenewRequest = {
  engagementType: SupplierEngagement
  validFrom: string
  validTo: string
  terms: string
}

export type SupplierOfferingDto = {
  offeringId: string
  code: string
  serviceId: string | null
  activityId: string | null
  excursionId: string | null
  workforcePosition: string | null
  shipId: string | null
  areaId: string | null
  unit: string
  unitCost: number | string
  currency: SupplierCurrency | string
  maxQuantity: number | null
  terms: string | null
  costComponent: SupplierCostComponent | null
  fulfillmentMode?: FulfillmentMode | null
  menuGoodsIncludedInContract?: boolean | null
}

export type SupplierOfferingCreateRequest = {
  code: string
  serviceId?: string | null
  activityId?: string | null
  excursionId?: string | null
  workforcePosition?: string | null
  shipId?: string | null
  areaId?: string | null
  unit: string
  unitCost: number
  currency: SupplierCurrency
  maxQuantity?: number | null
  terms?: string | null
  costComponent: SupplierCostComponent
  fulfillmentMode?: FulfillmentMode | null
  menuGoodsIncludedInContract?: boolean | null
}

export type SupplierStationDto = {
  stationId: string
  shipId: string
  areaId: string
  terminalId: string
  revision: number
  placementReady: boolean
}

export type SupplierStationSaveRequest = {
  areaId: string
  terminalId: string
  expectedRevision: number
}

export type SupplierWorkforceMemberDto = {
  memberId: string
  memberCode: string
  fullName: string
  positionCode: string
  credentialType?: string | null
  credentialReference: string | null
  credentialValidUntil: string | null
  status: SupplierMemberStatus
  revision: number
}

export type SupplierWorkforceRequest = {
  memberCode: string
  fullName: string
  positionCode: string
  credentialType?: string | null
  credentialReference: string | null
  credentialValidUntil: string | null
  status: SupplierMemberStatus
  expectedRevision: number
}

export type SupplierOpsTab =
  | 'overview'
  | 'classification'
  | 'contracts'
  | 'offerings'
  | 'stations'
  | 'workforce'
  | 'workforce-teams'
  | 'menus'

export const SUPPLIER_OPS_TABS: ReadonlyArray<{ id: SupplierOpsTab; label: string }> = [
  { id: 'overview', label: 'Tổng quan' },
  { id: 'classification', label: 'Phân loại năng lực' },
  { id: 'contracts', label: 'Hợp đồng' },
  { id: 'offerings', label: 'Phạm vi cung ứng' },
  { id: 'stations', label: 'Station dịch vụ' },
  { id: 'workforce', label: 'Nhân sự cá nhân' },
  { id: 'workforce-teams', label: 'Đội nhân lực' },
  { id: 'menus', label: 'Thực đơn' },
]

export const FULFILLMENT_MODE_LABELS: Readonly<Record<FulfillmentMode, string>> = {
  SERVICE_ONLY: 'Chỉ cung ứng dịch vụ',
  MENU_ONLY: 'Chỉ cung ứng thực đơn',
  HYBRID: 'Kết hợp dịch vụ và thực đơn',
}

export const ENGAGEMENT_LABELS: Readonly<Record<SupplierEngagement, string>> = {
  LONG_TERM: 'Hợp tác dài hạn',
  SHORT_TERM: 'Hợp tác ngắn hạn',
}

export const CAPABILITY_LABELS: Readonly<Record<SupplierCapability, string>> = {
  ONBOARD_SERVICE: 'Dịch vụ trên tàu',
  ONBOARD_ACTIVITY: 'Hoạt động trên tàu',
  SHORE_TOUR: 'Tour trên bờ',
  CREW_SUPPLY: 'Cung ứng thuyền viên',
  HOUSEKEEPING_CREW: 'Cung ứng nhân sự buồng phòng',
  INSURANCE: 'Bảo hiểm du lịch',
  INTERNAL_SHIP: 'Nguồn nội bộ tàu',
  UNCLASSIFIED: 'Chưa phân loại',
}

export const COST_COMPONENT_LABELS: Readonly<Record<SupplierCostComponent, string>> = {
  ALL_IN: 'Trọn gói (đã gồm nhân công)',
  DIRECT_NON_LABOR: 'Chi phí trực tiếp (không gồm nhân công)',
}

export const CONTRACT_STATUS_LABELS: Readonly<Record<string, string>> = {
  DRAFT: 'Bản nháp',
  ACTIVE: 'Đang hiệu lực',
  EXPIRED: 'Hết hiệu lực',
}

export const MEMBER_STATUS_LABELS: Readonly<Record<SupplierMemberStatus, string>> = {
  PENDING: 'Chờ kích hoạt',
  ACTIVE: 'Đang sử dụng',
  INACTIVE: 'Ngừng sử dụng',
}

export const SUPPLIER_STATUS_LABELS: Readonly<Record<string, string>> = {
  ACTIVE: 'Đang hoạt động',
  INACTIVE: 'Tạm ngưng',
}

export const SUPPLIER_VERIFICATION_LABELS: Readonly<Record<string, string>> = {
  VERIFIED: 'Đã xác minh',
  PENDING: 'Chờ xác minh',
  REJECTED: 'Từ chối xác minh',
}

export const OFFERING_SOURCE_LABELS: Readonly<Record<OfferingSourceKind, string>> = {
  SERVICE: 'Dịch vụ trên tàu',
  ACTIVITY: 'Hoạt động trên tàu',
  EXCURSION: 'Tour trên bờ',
  WORKFORCE: 'Chức danh nhân sự',
}

export const WORKFORCE_POSITION_SUGGESTIONS: ReadonlyArray<{ code: string; label: string }> = [
  { code: 'CAPTAIN', label: 'Thuyền trưởng (CAPTAIN)' },
  { code: 'HOUSEKEEPER', label: 'Nhân sự buồng phòng (HOUSEKEEPER)' },
  { code: 'SHIP_CREW', label: 'Thuyền viên vận hành (SHIP_CREW)' },
  { code: 'DECK_CREW', label: 'Thủy thủ boong (DECK_CREW)' },
  { code: 'ENGINE_CREW', label: 'Kỹ thuật máy tàu (ENGINE_CREW)' },
]

export const SUPPLIER_V3_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  SUPPLIER_CONTRACT_INVALID: 'Kiểm tra mã, thời hạn và điều khoản của hợp đồng nháp.',
  SUPPLIER_OFFERING_UNIT_INVALID: 'Chọn đơn vị tính được máy chủ hỗ trợ.',
  SUPPLIER_STATION_IN_USE: 'Station đang được phân công cho chuyến chưa hủy. Kiểm tra phân công trước khi gỡ.',
  SUPPLIER_OFFERING_AREA_INVALID: 'Khu vực phải thuộc tàu đã chọn và phù hợp với loại cung ứng.',
  SUPPLIER_OFFERING_WORKFORCE_POSITION_INVALID: 'Chọn chức danh phù hợp với năng lực nhân sự từ danh sách máy chủ.',
  SUPPLIER_OFFERING_RETIRED: 'Mục cung ứng đã ngừng áp dụng. Tải lại danh mục trước khi chọn.',
  SUPPLIER_OFFERING_IN_USE: 'Mục cung ứng đang được sử dụng. Có thể ngừng cung ứng để giữ lịch sử.',
  SUPPLIER_OFFERING_MODE_CONFLICT_WITH_PROGRAM_MENU: 'Hình thức mới không tương thích với chương trình trong thực đơn.',
  SUPPLIER_OFFERING_MODE_CONFLICT_WITH_ASSIGNMENTS: 'Hình thức mới không tương thích với phân công chuyến.',
  SUPPLIER_OFFERING_MODE_CONFLICT_WITH_MENU_ITEMS: 'Hình thức mới không tương thích với sản phẩm trong thực đơn.',
  SUPPLIER_OFFERING_REFERENCED_BY_ASSIGNMENTS: 'Mục cung ứng đang có phân công chuyến liên kết.',
  SUPPLIER_OFFERING_REFERENCED_BY_STATIONS: 'Mục cung ứng đang có station liên kết.',
  SUPPLIER_OFFERING_REFERENCED_BY_WORKFORCE: 'Mục cung ứng đang được dùng trong phân công nhân sự.',
  SUPPLIER_OFFERING_TARGET_IMMUTABLE_WHEN_REFERENCED: 'Mục cung ứng đã được tham chiếu. Không thể đổi dịch vụ, hoạt động, tour hoặc chức danh.',
  SUPPLIER_CONTRACT_DATES_CONFLICT_WITH_ASSIGNMENTS: 'Thời hạn mới không bao phủ phân công chuyến đã liên kết.',
  SUPPLIER_CONTRACT_DATES_CONFLICT_WITH_MENUS: 'Thời hạn mới không bao phủ thực đơn đã liên kết. Kiểm tra thời hạn thực đơn.',
  SUPPLIER_CONTRACT_STATIONS_CONFLICT: 'Hợp đồng có station dài hạn. Không thể chuyển sang hợp tác ngắn hạn.',
  SUPPLIER_CONTRACT_IN_USE: 'Hợp đồng đang có thực đơn, station hoặc phân công liên kết nên chưa thể xóa.',
  SUPPLIER_IN_USE: 'Nhà cung ứng đang có dữ liệu liên kết. Kiểm tra hợp đồng, nhân sự, thực đơn, bảo hiểm và phân công trước khi xóa.',
  SUPPLIER_CAPABILITY_INVALID:
    'Năng lực phân loại không hợp lệ. Chỉ chọn các năng lực cung ứng bên ngoài đã xác định.',
  SUPPLIER_CONTRACT_PERIOD_OVERLAP:
    'Khoảng thời gian hiệu lực bị trùng với phiên bản hợp đồng đang có hiệu lực cùng mã.',
  SUPPLIER_CONTRACT_RENEWAL_INVALID:
    'Chỉ có thể gia hạn từ phiên bản mới nhất đã kích hoạt hoặc đã hết hiệu lực.',
  SUPPLIER_CONTRACT_NOT_READY:
    'Chưa đủ điều kiện nghiệp vụ: nhà cung cấp cần đang hoạt động, đã xác minh và có phạm vi cung ứng phù hợp.',
  SUPPLIER_CONTRACT_DATES_INVALID:
    'Khoảng ngày hiệu lực hoặc ngày ký hợp đồng không hợp lệ. Kiểm tra lại ngày bắt đầu, ngày kết thúc và ngày ký.',
  STALE_REVISION:
    'Dữ liệu đã được cập nhật bởi thao tác khác. Hệ thống đang tải lại phiên bản mới nhất để bạn đối chiếu trước khi lưu tiếp.',
  SUPPLIER_STATION_OFFERING_INVALID:
    'Station dịch vụ chỉ áp dụng cho phạm vi cung ứng dịch vụ trên tàu thuộc hợp đồng dài hạn và khớp tàu/khu vực.',
  SUPPLIER_STATION_PLACEMENT_INVALID:
    'Khu vực hoặc máy POS không hợp lệ. Chọn khu vực dịch vụ thuộc mô hình tàu đã sẵn sàng và máy POS đang bật có quyền đọc dịch vụ tại đúng khu vực.',
  SUPPLIER_MEMBER_CODE_EXISTS:
    'Mã nhân sự này đã tồn tại trong danh sách của nhà cung cấp. Vui lòng dùng mã khác.',
  SUPPLIER_MEMBER_CREDENTIAL_INVALID:
    'Thông tin chứng từ năng lực chưa hợp lệ. Nếu nhập mã tham chiếu cần kèm ngày hết hạn; chức danh Thuyền trưởng bắt buộc có chứng từ còn hạn khi kích hoạt.',
  SUPPLIER_WORKFORCE_CAPABILITY_REQUIRED:
    'Nhà cung cấp chưa có năng lực cung ứng thuyền viên hoặc nhân sự buồng phòng. Hãy cập nhật phân loại năng lực trước.',
  SUPPLIER_CONTRACT_CODE_EXISTS: 'Mã hợp đồng đã tồn tại cho nhà cung cấp này.',
  SUPPLIER_CONTRACT_IMMUTABLE: 'Hợp đồng không còn ở trạng thái bản nháp nên không thể bổ sung hoặc kích hoạt lại.',
  SUPPLIER_OFFERING_SCOPE_INVALID:
    'Phạm vi cung ứng không khớp năng lực của nhà cung cấp, danh mục nguồn hoặc khu vực thuộc tàu đã chọn.',
  SUPPLIER_OFFERING_CODE_EXISTS: 'Mã offering đã tồn tại trong hợp đồng này.',
  SUPPLIER_MEMBER_CREATE_INVALID: 'Nhân sự mới phải được tạo ở trạng thái Chờ kích hoạt với phiên bản 0.',
  SUPPLIER_MEMBER_CODE_IMMUTABLE: 'Mã nhân sự không thể thay đổi sau khi đã tạo.',
}

export const CUSTOM_OFFERING_UNIT_SENTINEL = '__CUSTOM__'

/** Derive strictly eligible offering source kinds from verified supplier capabilities. */
export function eligibleOfferingKinds(capabilities: readonly string[] | null | undefined): OfferingSourceKind[] {
  if (!Array.isArray(capabilities) || capabilities.length === 0) return []
  const result: OfferingSourceKind[] = []
  if (capabilities.includes('ONBOARD_SERVICE')) result.push('SERVICE')
  if (capabilities.includes('ONBOARD_ACTIVITY')) result.push('ACTIVITY')
  if (capabilities.includes('SHORE_TOUR')) result.push('EXCURSION')
  if (hasWorkforceCapability(capabilities as SupplierCapability[])) result.push('WORKFORCE')
  return result
}

export function supportsOnboardAreaRestriction(kind: OfferingSourceKind): boolean {
  return kind === 'SERVICE' || kind === 'ACTIVITY'
}

export type OfferingDraftState = {
  code: string
  serviceId: string
  activityId: string
  excursionId: string
  workforcePosition: string
  unit: string
  customUnit: string
  unitCost: string
  currency: SupplierCurrency
  costComponent: SupplierCostComponent
  maxQuantity: string
  shipId: string
  areaId: string
  terms: string
  fulfillmentMode: FulfillmentMode
  menuGoodsIncludedInContract: boolean
}

/** Clear incompatible target/dependent fields when switching offering type while preserving common draft fields. */
export function transitionOfferingDraftKind(
  draft: OfferingDraftState,
  nextKind: OfferingSourceKind,
): OfferingDraftState {
  const nextUnits = OFFERING_UNIT_OPTIONS_BY_KIND[nextKind]
  const keepUnit = draft.unit === CUSTOM_OFFERING_UNIT_SENTINEL || nextUnits.some(opt => opt.code === draft.unit)
  return {
    ...draft,
    serviceId: nextKind === 'SERVICE' ? draft.serviceId : '',
    activityId: nextKind === 'ACTIVITY' ? draft.activityId : '',
    excursionId: nextKind === 'EXCURSION' ? draft.excursionId : '',
    workforcePosition: nextKind === 'WORKFORCE' ? draft.workforcePosition : '',
    unit: keepUnit ? draft.unit : '',
    customUnit: keepUnit ? draft.customUnit : '',
    fulfillmentMode: (nextKind === 'SERVICE' || nextKind === 'ACTIVITY') ? draft.fulfillmentMode : 'SERVICE_ONLY',
    menuGoodsIncludedInContract: (nextKind === 'SERVICE' || nextKind === 'ACTIVITY') ? draft.menuGoodsIncludedInContract : false,
    areaId: supportsOnboardAreaRestriction(nextKind) ? draft.areaId : '',
  }
}

export type OfferingUnitOption = {
  code: string
  label: string
  hint?: string
}

export const OFFERING_UNIT_LABELS: Readonly<Record<string, string>> = {
  HOUR: 'Giờ', GUEST: 'Khách', PORTION: 'Phần', PACKAGE: 'Gói', CABIN_NIGHT: 'Cabin / đêm', TOUR: 'Tour', MEAL: 'Bữa ăn',
  SESSION: 'Buổi / phiên',
  USE: 'Lượt sử dụng',
  ITEM: 'Sản phẩm',
  DAY: 'Ngày',
  TRIP: 'Chuyến',
  PERSON: 'Người',
  PERSON_DAY: 'Người / ngày',
  PERSON_TRIP: 'Người / chuyến',
  TEAM_DAY: 'Đội / ngày',
  TEAM_TRIP: 'Đội / chuyến',
}

export const OFFERING_UNIT_OPTIONS_BY_KIND: Readonly<Record<OfferingSourceKind, readonly OfferingUnitOption[]>> = {
  SERVICE: [
    { code: 'USE', label: 'Lượt sử dụng (USE)' },
    { code: 'SESSION', label: 'Buổi / phiên (SESSION)' },
    { code: 'ITEM', label: 'Sản phẩm (ITEM)' },
    { code: 'DAY', label: 'Ngày (DAY)' },
    { code: 'TRIP', label: 'Chuyến (TRIP)' },
    { code: 'PERSON_DAY', label: 'Người / ngày (PERSON_DAY)' },
    { code: 'PERSON_TRIP', label: 'Người / chuyến (PERSON_TRIP)' },
  ],
  ACTIVITY: [
    { code: 'SESSION', label: 'Buổi / phiên (SESSION)' },
    { code: 'DAY', label: 'Ngày (DAY)' },
    { code: 'TRIP', label: 'Chuyến (TRIP)' },
    { code: 'PERSON_TRIP', label: 'Người / chuyến (PERSON_TRIP)' },
    { code: 'PERSON_DAY', label: 'Người / ngày (PERSON_DAY)' },
  ],
  EXCURSION: [
    { code: 'TRIP', label: 'Chuyến (TRIP)' },
    { code: 'PERSON_TRIP', label: 'Người / chuyến (PERSON_TRIP)' },
    { code: 'SESSION', label: 'Buổi / phiên (SESSION)' },
    { code: 'DAY', label: 'Ngày (DAY)' },
  ],
  WORKFORCE: [
    { code: 'TEAM_TRIP', label: 'Đội / chuyến (TEAM_TRIP)', hint: 'Tính 1 đơn vị cho mỗi chuyến.' },
    { code: 'TEAM_DAY', label: 'Đội / ngày (TEAM_DAY)', hint: 'Tính theo số ngày hiệu lực của chuyến.' },
    { code: 'PERSON_TRIP', label: 'Người / chuyến (PERSON_TRIP)', hint: 'Tính theo quân số mỗi chuyến.' },
    { code: 'PERSON_DAY', label: 'Người / ngày (PERSON_DAY)', hint: 'Tính theo quân số × số ngày.' },
    { code: 'TRIP', label: 'Chuyến (TRIP)', hint: 'Tính 1 đơn vị cho mỗi chuyến.' },
    { code: 'DAY', label: 'Ngày (DAY)', hint: 'Tính theo số ngày hiệu lực.' },
    { code: 'PERSON', label: 'Người (PERSON)', hint: 'Tính theo quân số.' },
  ],
}

/** Display Vietnamese label for canonical unit codes while preserving unknown/historical custom values honestly. */
export function formatOfferingUnit(unit: string | null | undefined): string {
  const trimmed = unit?.trim()
  if (!trimmed) return '—'
  const canonical = trimmed.toUpperCase()
  const known = OFFERING_UNIT_LABELS[canonical]
  return known ? `${known} (${canonical})` : trimmed
}

/** Short Vietnamese unit suffix for unitCost / maxQuantity labels. */
export function shortOfferingUnitLabel(unit: string | null | undefined): string | null {
  const trimmed = unit?.trim()
  if (!trimmed) return null
  return OFFERING_UNIT_LABELS[trimmed.toUpperCase()] ?? trimmed
}

/** Suggest a compatible offering unit from a service catalog unitCode without assuming retail == contract unit. */
export function suggestCompatibleOfferingUnit(
  sourceKind: OfferingSourceKind,
  catalogUnitCode: string | null | undefined,
): string | null {
  const normalized = catalogUnitCode?.trim().toUpperCase()
  if (!normalized) return null
  const allowed = OFFERING_UNIT_OPTIONS_BY_KIND[sourceKind]
  return allowed.some(opt => opt.code === normalized) ? normalized : null
}

/** Validate an explicit custom unit (advanced opt-in). Returns Vietnamese error or null when valid. */
export function validateCustomOfferingUnit(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return 'Nhập mã đơn vị tính tùy chỉnh.'
  if (trimmed.length > 30) return 'Mã đơn vị tính tối đa 30 ký tự.'
  if (!/^[A-Za-z0-9_/-]{1,30}$/.test(trimmed)) {
    return 'Mã đơn vị tùy chỉnh chỉ gồm chữ không dấu, số và ký tự _ / - (không chứa khoảng trắng).'
  }
  return null
}

export function formatEngagement(value: SupplierEngagement | null | undefined): string {
  return value ? ENGAGEMENT_LABELS[value] : 'Chưa phân loại'
}

export function formatCapability(value: SupplierCapability | string): string {
  return CAPABILITY_LABELS[value as SupplierCapability] ?? value
}

export function formatCostComponent(value: SupplierCostComponent | null | undefined): string {
  return value ? COST_COMPONENT_LABELS[value] : 'Chưa xác định'
}

export function formatContractStatus(status: string): string {
  return CONTRACT_STATUS_LABELS[status] ?? status
}

export function contractStatusTone(status: string): 'neutral' | 'success' | 'warning' | 'info' | 'error' {
  if (status === 'ACTIVE') return 'success'
  if (status === 'DRAFT') return 'info'
  if (status === 'EXPIRED') return 'warning'
  return 'neutral'
}

export function memberStatusTone(status: SupplierMemberStatus): 'neutral' | 'success' | 'warning' | 'info' | 'error' {
  if (status === 'ACTIVE') return 'success'
  if (status === 'PENDING') return 'warning'
  return 'neutral'
}

export function supplierStatusTone(status: string): 'neutral' | 'success' | 'warning' | 'info' | 'error' {
  return status === 'ACTIVE' ? 'success' : 'neutral'
}

export function verificationStatusTone(status: string): 'neutral' | 'success' | 'warning' | 'info' | 'error' {
  if (status === 'VERIFIED') return 'success'
  if (status === 'REJECTED') return 'error'
  return 'warning'
}

export function formatMoney(amount: number | string, currency: string): string {
  const num = typeof amount === 'number' ? amount : Number(amount)
  if (!Number.isFinite(num)) return `${amount} ${currency}`
  const formatted = new Intl.NumberFormat('vi-VN', {
    maximumFractionDigits: currency === 'VND' ? 0 : 2,
  }).format(num)
  return `${formatted} ${currency}`
}

export function formatIsoDate(value: string | null | undefined): string {
  if (!value) return '—'
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  if (!match) return value
  return `${match[3]}/${match[2]}/${match[1]}`
}

export function isAssignableExternalCapability(value: string): value is AssignableExternalCapability {
  return (ASSIGNABLE_EXTERNAL_CAPABILITIES as readonly string[]).includes(value)
}

export function hasWorkforceCapability(capabilities: readonly SupplierCapability[]): boolean {
  return capabilities.includes('CREW_SUPPLY') || capabilities.includes('HOUSEKEEPING_CREW')
}

export function offeringSourceKind(offering: SupplierOfferingDto): OfferingSourceKind {
  if (offering.serviceId) return 'SERVICE'
  if (offering.activityId) return 'ACTIVITY'
  if (offering.excursionId) return 'EXCURSION'
  return 'WORKFORCE'
}

export function isStationEligibleOffering(
  contract: SupplierContractDto | null | undefined,
  offering: SupplierOfferingDto | null | undefined,
): boolean {
  return Boolean(contract && offering && contract.engagementType === 'LONG_TERM' && offering.serviceId)
}

export type SupplierReadinessSummary = {
  classified: boolean
  verified: boolean
  active: boolean
  readyForSupplySelection: boolean
  blockers: string[]
  nextStep: string
}

export function evaluateSupplierReadiness(
  classification: Pick<SupplierClassificationDto, 'status' | 'verificationStatus' | 'engagementType' | 'capabilities'>,
  contracts?: readonly SupplierContractDto[],
): SupplierReadinessSummary {
  const validCapabilities = classification.capabilities.filter(isAssignableExternalCapability)
  const classified = Boolean(classification.engagementType && validCapabilities.length > 0)
  const verified = classification.verificationStatus === 'VERIFIED'
  const active = classification.status === 'ACTIVE'
  const blockers: string[] = []

  if (!classified) {
    blockers.push('Chưa phân loại hình thức hợp tác hoặc chưa gắn năng lực cung ứng bên ngoài.')
  }
  if (!verified) {
    blockers.push(
      classification.verificationStatus === 'REJECTED'
        ? 'Hồ sơ nhà cung cấp đã bị từ chối xác minh.'
        : 'Hồ sơ nhà cung cấp chưa được xác minh.',
    )
  }
  if (!active) {
    blockers.push('Nhà cung cấp đang tạm ngưng hoạt động.')
  }

  const hasActiveContract = Boolean(contracts?.some((c) => c.status === 'ACTIVE'))
  if (contracts && !hasActiveContract) {
    blockers.push('Chưa có hợp đồng cung ứng ở trạng thái Đang hiệu lực.')
  }

  let nextStep = 'Đối tác đã sẵn sàng cho vận hành hợp đồng, station và danh mục nhân sự.'
  if (!classified) {
    nextStep = 'Thực hiện phân loại hình thức hợp tác và năng lực cung ứng ở tab Phân loại năng lực.'
  } else if (!verified || !active) {
    nextStep = 'Hoàn tất xác minh và kích hoạt hồ sơ nhà cung cấp trước khi kích hoạt hợp đồng hoặc nhân sự.'
  } else if (contracts && contracts.length === 0) {
    nextStep = 'Tạo hợp đồng bản nháp đầu tiên và bổ sung phạm vi cung ứng (offering).'
  } else if (contracts && !hasActiveContract) {
    nextStep = 'Bổ sung đầy đủ offering cho hợp đồng nháp và kích hoạt bằng chứng từ đã ký.'
  }

  return {
    classified,
    verified,
    active,
    readyForSupplySelection: classified && verified && active && (contracts ? hasActiveContract : true),
    blockers,
    nextStep,
  }
}

/** Group contracts by code, sorted by version descending within each group. */
export function groupContractsByCode(
  contracts: readonly SupplierContractDto[],
): Array<{ code: string; versions: SupplierContractDto[]; latestVersion: number }> {
  const map = new Map<string, SupplierContractDto[]>()
  for (const contract of contracts) {
    const list = map.get(contract.code) ?? []
    list.push(contract)
    map.set(contract.code, list)
  }
  return [...map.entries()]
    .map(([code, versions]) => {
      const sorted = [...versions].sort((a, b) => b.version - a.version)
      return {
        code,
        versions: sorted,
        latestVersion: sorted[0]?.version ?? 0,
      }
    })
    .sort((a, b) => a.code.localeCompare(b.code, 'vi'))
}

export function canRenewContract(
  contract: SupplierContractDto,
  allContracts: readonly SupplierContractDto[],
): boolean {
  if (contract.status !== 'ACTIVE' && contract.status !== 'EXPIRED') return false
  const latest = allContracts
    .filter((item) => item.code === contract.code)
    .reduce((max, item) => Math.max(max, item.version), 0)
  return contract.version === latest
}

export function nextDayIso(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate)
  if (!match) return ''
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + 1))
  return date.toISOString().slice(0, 10)
}

export function todayVietnamIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

export function memberCredentialWarning(member: SupplierWorkforceMemberDto): string | null {
  const today = todayVietnamIso()
  const isCaptain = member.positionCode.trim().toUpperCase() === 'CAPTAIN'
  const hasRef = Boolean(member.credentialReference?.trim())
  const hasDate = Boolean(member.credentialValidUntil)

  if (isCaptain && !hasRef) {
    return 'Thuyền trưởng cần bổ sung chứng từ năng lực còn hiệu lực trước khi kích hoạt.'
  }
  if (hasRef && !hasDate) {
    return 'Thiếu ngày hết hạn cho chứng từ năng lực.'
  }
  if (member.credentialValidUntil && member.credentialValidUntil < today) {
    return `Chứng từ đã hết hạn từ ${formatIsoDate(member.credentialValidUntil)}.`
  }
  return null
}

export function formatSupplierV3Error(error: unknown, fallback: string): string {
  if (error && typeof error === 'object') {
    const code = 'code' in error && typeof error.code === 'string' ? error.code : undefined
    if (code && SUPPLIER_V3_ERROR_MESSAGES[code]) {
      return SUPPLIER_V3_ERROR_MESSAGES[code]
    }
    const status = 'status' in error && typeof error.status === 'number' ? error.status : undefined
    if (status === 401) return 'Phiên đăng nhập không còn hợp lệ. Vui lòng đăng nhập lại.'
    if (status === 403) return 'Bạn không có quyền thực hiện thao tác này trong không gian Quản lý vận hành.'
    if (status === 404) return 'Đối tượng không còn tồn tại hoặc không thuộc danh mục nhà cung cấp bên ngoài.'
    if ('message' in error && typeof error.message === 'string' && error.message.trim()) {
      return error.message
    }
  }
  return fallback
}

// Canonical GET /suppliers/{id}/readiness; counts are never inferred from partial reads.
export type SupplierReadinessDto = {
  supplierId: string; supplierName: string; supplierType: string
  classified: boolean; active: boolean; verified: boolean
  engagementType: SupplierEngagement | null; capabilities: SupplierCapability[]
  applicableActions: string[]; planningReady: boolean; operationalReady: boolean; blockers: string[]
  activeContractCount: number; activeOfferingCount: number; activeMenuCount: number
  activeTeamCount: number; activeRosterCount: number; insurancePlanCount: number
  usableOfferingCount: number; missingMenuOfferingCount: number
}
export type SupplierReferenceOptions = { units: string[]; crewPositions: string[]; housekeepingPositions: string[] }
export function supplierPositionOptions(options: SupplierReferenceOptions | null, capabilities: readonly SupplierCapability[]): string[] {
  return [...new Set([
    ...(capabilities.includes('CREW_SUPPLY') ? options?.crewPositions ?? [] : []),
    ...(capabilities.includes('HOUSEKEEPING_CREW') ? options?.housekeepingPositions ?? [] : []),
  ])]
}
export const WORKFORCE_POSITION_LABELS: Readonly<Record<string, string>> = {
  CAPTAIN: 'Thuyền trưởng', CHIEF_OFFICER: 'Đại phó', CHIEF_ENGINEER: 'Máy trưởng',
  SECOND_OFFICER: 'Phó hai', ENGINEER: 'Kỹ sư máy', DECK_OFFICER: 'Sĩ quan boong',
  DECK_CREW: 'Thủy thủ boong', BOSUN: 'Thủy thủ trưởng', SAFETY_OFFICER: 'Sĩ quan an toàn',
  NAVIGATION_OFFICER: 'Sĩ quan hàng hải', CREW: 'Thuyền viên', HOUSEKEEPING: 'Nhân sự buồng phòng',
  HOUSEKEEPING_SUPERVISOR: 'Giám sát buồng phòng', LAUNDRY: 'Nhân sự giặt là',
}

export const SUPPLIER_BLOCKER_LABELS: Readonly<Record<string, string>> = {
  SUPPLIER_INACTIVE: 'Nhà cung ứng đang tạm ngưng.', SUPPLIER_NOT_VERIFIED: 'Hồ sơ nhà cung ứng chưa được xác minh.',
  SUPPLIER_UNCLASSIFIED: 'Chưa phân loại năng lực nhà cung ứng.', ACTIVE_CONTRACT_REQUIRED: 'Chưa có hợp đồng hiệu lực.',
  ACTIVE_OFFERING_REQUIRED: 'Chưa có mục cung ứng hiệu lực.', ACTIVE_WORKFORCE_TEAM_REQUIRED: 'Chưa có đội nhân lực đang sử dụng.',
  ACTIVE_WORKFORCE_ROSTER_REQUIRED: 'Chưa có nhân sự đang sử dụng.', INSURANCE_REFERENCE_PLAN_REQUIRED: 'Chưa có gói bảo hiểm tham chiếu.',
  ACTIVE_MENU_REQUIRED: 'Cần thực đơn hiệu lực có sản phẩm hợp lệ.', OFFERING_MISSING_ACTIVE_MENU: 'Có mục cung ứng thiếu thực đơn hiệu lực có sản phẩm hợp lệ.',
  CONTRACT_NOT_ACTIVE: 'Hợp đồng chưa hiệu lực.', CONTRACT_OUT_OF_WINDOW: 'Ngoài thời hạn hợp đồng.',
  MENU_REQUIRED_FOR_FULFILLMENT_MODE: 'Hình thức cung ứng cần thực đơn hợp lệ.', MENU_NOT_ACTIVE: 'Thực đơn chưa hiệu lực.',
  MENU_OUT_OF_WINDOW: 'Ngoài thời hạn thực đơn.', PRODUCT_NOT_ACTIVE: 'Sản phẩm chưa được áp dụng.', MENU_ITEM_DISABLED: 'Sản phẩm đã tắt trong thực đơn.',
}
export const supplierBlockerLabel = (code: string) => SUPPLIER_BLOCKER_LABELS[code] ?? 'Cần rà soát điều kiện cung ứng với bộ phận vận hành.'
