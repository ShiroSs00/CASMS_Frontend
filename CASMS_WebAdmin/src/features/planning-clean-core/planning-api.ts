/**
 * Clean Core P03 Cruise Planning Studio API adapters & strict decoders.
 * Verified against BE V28 (256a230a): CruiseApi.java, CruiseDtos.java,
 * ItineraryApi.java, ItineraryDtos.java, P03_1_REVISION_CONTRACT.md, P03_1_CF09_CONTRACT.md.
 *
 * Pure module (zero React/DOM imports) for direct Node testability.
 */

import { cleanCoreRequest, cleanCoreRequestWithMeta } from '@/shared/api/clean-core-client'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'

export type FeasibilityStatus = 'FEASIBLE' | 'WARNING' | 'BLOCKED' | 'UNKNOWN'
export type CruiseStatus = 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'
export type SaleControl = 'NOT_OPEN' | 'OPEN' | 'SUSPENDED' | 'CLOSED'
export type SaleState = 'NOT_YET_OPEN' | 'OPEN' | 'CLOSED' | 'SUSPENDED' | 'SOLD_OUT'
export type TeamRole = 'SHIP_CREW' | 'HOUSEKEEPING_CREW'
export type CostGroup = 'MANAGEMENT' | 'OPERATION'
export type CostType = 'SHIP_CREW_RENTAL' | 'HOUSEKEEPING_RENTAL' | 'FUEL' | 'SHIP_PORT_FEE' | 'OTHER'
export type CoverageMode = 'FULL_VOYAGE' | 'SCHEDULED_WINDOWS'

export type FeasibilityIssue = {
  code: string
  severity: string
  message: string
  entityId: string | null
  field?: string | null
  suggestion?: string | null
  stopSeq?: number | null
  fromStopSeq?: number | null
  toStopSeq?: number | null
  legSeq?: number | null
}

export type RouteLegStatus = 'DRAFT' | 'CONFIRMED' | 'RETIRED'
export type RouteLegBufferClassification = 'MANDATORY' | 'OPTIONAL'

export type RouteLegView = {
  id: string
  originPortId: string
  originPortCode: string
  destinationPortId: string
  destinationPortCode: string
  direction: string | null
  shipModelVersionId: string | null
  shipId: string | null
  version: number
  confirmedTravelMinutes: number
  planningBufferMinutes: number
  bufferClassification: RouteLegBufferClassification
  optionalReserveMinutes: number | null
  requiredSailingMinutes: number
  distanceNauticalMiles: number | null
  effectiveFrom: string | null
  effectiveTo: string | null
  status: string
  sourceReference: string | null
  confirmedByExternal: string | null
  confirmedAt: string | null
  revision: number
}

export type PortDetailView = {
  id: string
  code: string
  name: string
  countryCode: string
  pointKind: string
  shoreAccessConfirmed: boolean
  latitude: number | null
  longitude: number | null
  status: string
  sourceReference: string | null
  confirmedByExternal: string | null
  confirmedAt: string | null
  revision: number
}

export type CruiseTemplateSummary = {
  id: string
  code: string
  name: string
  durationDays: number
  standardRegulationIds: readonly string[]
  status: string
  revision: number
}

export type TemplateStopSpec = {
  seq: number
  portId: string
  arrivalOffsetMinutes: number
  departureOffsetMinutes: number
  disembarkPrepMinutes: number | null
  allAboardBufferMinutes: number | null
  shipPortFeeVnd: number | null
}

export type TemplateLegSpec = {
  seq: number
  fromStopSeq: number
  toStopSeq: number
  routeLegVersionId: string | null
}

export type TemplateVersionView = {
  id: string
  templateId: string
  version: number
  durationDays: number
  durationNights: number
  stops: readonly TemplateStopSpec[]
  legs: readonly TemplateLegSpec[]
  standardRegulationIds: readonly string[]
  status: string
  sourceReference: string | null
  createdAt: string | null
}

export type MaterializedStopPreview = {
  seq: number
  portId: string
  portCode: string
  countryCode: string
  plannedArrivalAt: string
  earliestDisembarkAt: string | null
  allAboardDeadlineAt: string | null
  plannedDepartureAt: string
  portStayMinutes: number
  shoreAvailableMinutes: number | null
  shipPortFeeVnd: number
}

export type MaterializedLegPreview = {
  seq: number
  fromStopSeq: number
  toStopSeq: number
  fromPortId: string
  toPortId: string
  routeLegVersionId: string | null
  plannedDepartureAt: string
  plannedArrivalAt: string | null
  confirmedTravelMinutes: number | null
  planningBufferMinutes: number | null
  requiredSailingMinutes: number | null
  minimumTravelMinutes: number | null
  recommendedTravelMinutes: number | null
  mandatoryBufferMinutes: number | null
  optionalReserveMinutes: number | null
  planningEarliestArrivalAt: string | null
  earliestArrivalAt: string | null
  recommendedArrivalAt: string | null
  confirmedDistanceNauticalMiles: number | null
  vesselMaxSpeedKnots: number | null
  vesselCruisingSpeedKnots: number | null
  cruisingSpeedSource: string | null
  requiredAverageSpeedKnots: number | null
  allocatedSailingMinutes: number | null
  slackMinutes: number | null
  status: FeasibilityStatus
  issues: readonly FeasibilityIssue[]
}

export type DraftLegPreviewStopInput = {
  seq: number
  portId: string
  arrivalAt: string | null
  departureAt: string | null
}

export type DraftLegPreviewPinInput = {
  seq: number
  fromStopSeq: number
  toStopSeq: number
  routeLegVersionId: string
}

export type DraftLegsPreviewRequest = {
  shipId: string
  cruiseId?: string | null
  stops: readonly DraftLegPreviewStopInput[]
  legs?: readonly DraftLegPreviewPinInput[]
}

export type DraftLegPreviewView = {
  seq: number
  fromStopSeq: number
  toStopSeq: number
  fromPortId: string
  fromPortCode: string | null
  toPortId: string
  toPortCode: string | null
  routeLegVersionId: string | null
  plannedDepartureAt: string | null
  plannedArrivalAt: string | null
  confirmedTravelMinutes: number | null
  planningBufferMinutes: number | null
  requiredSailingMinutes: number | null
  minimumTravelMinutes: number | null
  recommendedTravelMinutes: number | null
  mandatoryBufferMinutes: number | null
  optionalReserveMinutes: number | null
  planningEarliestArrivalAt: string | null
  earliestArrivalAt: string | null
  recommendedArrivalAt: string | null
  confirmedDistanceNauticalMiles: number | null
  vesselMaxSpeedKnots: number | null
  vesselCruisingSpeedKnots: number | null
  cruisingSpeedSource: string | null
  requiredAverageSpeedKnots: number | null
  allocatedSailingMinutes: number | null
  slackMinutes: number | null
  status: FeasibilityStatus
  issues: readonly FeasibilityIssue[]
}

export type DraftLegsPreviewResponse = {
  shipId: string
  cruiseId: string | null
  overallStatus: FeasibilityStatus
  legs: readonly DraftLegPreviewView[]
  issues: readonly FeasibilityIssue[]
}

export type TemplateMaterializePreview = {
  templateId: string
  templateVersionId: string
  shipId: string
  departureAt: string
  computedReturnAt: string
  durationDays: number
  durationNights: number
  overallStatus: FeasibilityStatus
  stops: readonly MaterializedStopPreview[]
  legs: readonly MaterializedLegPreview[]
  issues: readonly FeasibilityIssue[]
}

export type CruiseReviewEventView = {
  id: string
  cruiseId: string
  decision: string
  actorUserId: string
  reviewedRevision: number
  reason: string | null
  createdAt: string
}

export type CruiseCabinTypeSummary = {
  cabinTypeId: string
  cabinTypeCode: string
  cabinTypeName: string
  minOccupancy: number
  maxOccupancy: number
  totalInventory: number
  roomPriceVnd: number | null
  priceConfigured: boolean
  frozen: boolean
}

export type CruisePortView = {
  id: string
  seq: number
  portId: string
  portCode: string
  countryCode: string
  arrivalAt: string
  departureAt: string
  shipPortFeeVnd: number
}

export type CruiseTeamView = {
  id: string
  teamRole: TeamRole
  supplierId: string
  supplierTeamId: string
  contractId: string
  headcountInfo: number
  billableDays: number
  dayRateVnd: number
  totalCostVnd: number
  validFrom: string | null
  validTo: string | null
  frozen: boolean
}

export type ServicePackageView = {
  id: string
  code: string
  name: string
  unitPriceVnd: number
  commissionUnitVnd: number
  supplierPayableUnitVnd: number
  status: string
  frozen: boolean
  revision: number
  cruiseOfferingIds: readonly string[]
}

export type ReadinessBlocker = {
  entityId: string | null
  code: string
  message: string
}

export type ReadinessGroupCheck = {
  group: string
  status: string
  blockerCount: number
  warningCount: number
  unknownCount: number
}

export type CruiseDetail = {
  id: string
  code: string
  title: string
  shipId: string
  modelVersionId: string | null
  templateId: string | null
  templateVersionId: string | null
  departureAt: string
  returnAt: string
  saleOpenAt: string
  saleCloseAt: string
  scopeCountry: string
  maxPassengers: number
  effectiveMaxPassengers: number
  maxPassengersRaw?: number | null
  effectiveMaxPassengersRaw?: number | null
  status: CruiseStatus
  saleControl: SaleControl
  saleState: SaleState
  publicDisplayEligible: boolean
  sellable: boolean
  transactionReady: boolean
  departureReady: boolean
  revision: number
  createdBy: string | null
  submittedBy: string | null
  approvedBy: string | null
  approvedAt: string | null
  latestReviewEvent: CruiseReviewEventView | null
  cabinTypes: readonly CruiseCabinTypeSummary[]
  ports: readonly CruisePortView[]
  teams: readonly CruiseTeamView[]
  packages: readonly ServicePackageView[]
  blockers: readonly ReadinessBlocker[]
}

export type CruiseStopDetail = {
  id: string
  seq: number
  portId: string
  portCode: string
  countryCode: string
  arrivalAt: string
  earliestDisembarkAt: string | null
  allAboardDeadlineAt: string | null
  departureAt: string
  shoreAccessApplicable: boolean
  portStayMinutes: number
  shoreAvailableMinutes: number | null
  shipPortFeeVnd: number
}

export type CruiseLegView = {
  id: string
  seq: number
  fromStopId: string
  toStopId: string
  fromPortId: string
  fromPortCode: string
  toPortId: string
  toPortCode: string
  routeLegVersionId: string | null
  confirmedDurationMinutesSnapshot: number | null
  bufferMinutesSnapshot: number | null
  requiredSailingMinutes: number | null
  minimumTravelMinutes: number | null
  recommendedTravelMinutes: number | null
  mandatoryBufferMinutes: number | null
  optionalReserveMinutes: number | null
  plannedDepartureAt: string
  plannedArrivalAt: string | null
  planningEarliestArrivalAt: string | null
  earliestArrivalAt: string | null
  recommendedArrivalAt: string | null
  confirmedDistanceNauticalMiles: number | null
  vesselMaxSpeedKnots: number | null
  vesselCruisingSpeedKnots: number | null
  cruisingSpeedSource: string | null
  requiredAverageSpeedKnots: number | null
  allocatedSailingMinutes: number | null
  slackMinutes: number | null
  provenanceSnapshot: string | null
  status: FeasibilityStatus
  issues: readonly FeasibilityIssue[]
}

export type CruiseItineraryView = {
  cruiseId: string
  revision: number
  overallStatus: FeasibilityStatus
  stops: readonly CruiseStopDetail[]
  legs: readonly CruiseLegView[]
  issues: readonly FeasibilityIssue[]
}

export type InsertStopOptionView = {
  mode: string
  status?: FeasibilityStatus
  feasible: boolean
  candidateEarliestArrivalAt: string | null
  candidateLatestDepartureAt: string | null
  maxStayMinutes: number | null
  requestedStayMinutes: number
  remainingSlackMinutes: number | null
  downstreamShiftMinutes: number | null
  shiftedCruiseReturnAt: string | null
  issues: readonly FeasibilityIssue[]
}

export type InsertStopPreviewResponse = {
  cruiseId: string
  revision: number
  afterStopId: string
  beforeStopId: string
  candidatePortId: string
  options: readonly InsertStopOptionView[]
}

export type ItineraryStopMutation = {
  stopId: string | null
  seq: number
  portId: string
  arrivalAt: string
  earliestDisembarkAt?: string | null
  allAboardDeadlineAt?: string | null
  departureAt: string
  shipPortFeeVnd?: number | null
  timingSourceRef?: string | null
}

export type ItineraryLegMutation = {
  seq: number
  fromStopSeq: number
  toStopSeq: number
  routeLegVersionId: string | null
}

export type ItineraryMutationRequest = {
  revision: number
  newDepartureAt: string
  newReturnAt: string
  stops: readonly ItineraryStopMutation[]
  legs: readonly ItineraryLegMutation[]
  remapOfferingWindowToStopId?: Record<string, string>
  removeOfferingWindowIds?: readonly string[]
  reason?: string
}

export type AffectedEntitySummary = {
  entityType: string
  entityId: string | null
  impactKind: string
  detail: string
}

export type ItineraryPreviewResponse = {
  cruiseId: string
  currentRevision: number
  candidateFingerprint: string
  overallStatus: FeasibilityStatus
  beforePortFeeVnd: number
  afterPortFeeVnd: number
  beforeBillableDays: number
  afterBillableDays: number
  teamCostDeltaVnd: number
  weatherReviewsInvalidated: number
  candidateStops: readonly CruiseStopDetail[]
  candidateLegs: readonly MaterializedLegPreview[]
  affectedEntities: readonly AffectedEntitySummary[]
  issues: readonly FeasibilityIssue[]
}

export type CruiseManagerView = {
  id: string
  cruiseId: string
  managerUserId: string
  managerUsername: string | null
  assignmentType: string
  assignedBy: string | null
  assignedAt: string
  active: boolean
}

export type CruiseOfferingView = {
  id: string
  offeringId: string
  placementId: string | null
  sourceKind: string
  supplierId: string | null
  contractId: string | null
  rateId: string | null
  menuId: string | null
  offeringName: string
  pricePerPassengerVnd: number
  commissionRate: number
  coverageMode: CoverageMode
  frozen: boolean
}

export type OfferingWindowView = {
  id: string
  cruiseOfferingId: string
  cruisePortId: string | null
  seq: number
  startsAt: string
  endsAt: string
  capacity: number
}

export type EligibleActivityItem = {
  offeringId: string
  offeringCode: string
  offeringName: string
  supplierId: string
  placementId: string | null
  destinationId: string | null
  destinationPortId: string | null
  candidateRateId: string | null
  status: FeasibilityStatus
  requiredTourMinutes: number | null
  earliestStartAt: string | null
  latestStartAt: string | null
  feasibleIntervalStart: string | null
  feasibleIntervalEnd: string | null
  slackMinutes: number | null
  confirmedCapacity: number | null
  issues: readonly FeasibilityIssue[]
}

export type EligibleActivitiesResponse = {
  cruiseId: string
  stopId: string
  portId: string
  portStayMinutes: number
  shoreAvailableMinutes: number | null
  earliestDisembarkAt: string | null
  allAboardDeadlineAt: string | null
  activities: readonly EligibleActivityItem[]
}

export type OfferingWindowPreviewResponse = {
  cruiseId: string
  cruiseOfferingId: string
  status: FeasibilityStatus
  issues: readonly FeasibilityIssue[]
}

export type WeatherReferenceView = {
  id: string
  cruiseId: string
  cruisePortId: string | null
  cruiseLegId: string | null
  providerSource: string
  locationLabel: string
  latitude: number | null
  longitude: number | null
  forecastValidAt: string | null
  forecastIssuedAt: string | null
  fetchedAt: string | null
  values: Record<string, unknown>
  units: Record<string, string>
  availabilityStatus: string
  sourceWarning: string | null
}

export type WeatherReviewView = {
  id: string
  cruiseId: string
  cruisePortId: string | null
  cruiseLegId: string | null
  offeringWindowId: string | null
  weatherReferenceId: string | null
  observedImpact: string
  reviewStatus: string
  decision: string
  reason: string
  actorId: string
  actorRole: string
  reviewedAt: string
}

export type CruiseCabinView = {
  id: string
  shipCabinId: string
  cabinTypeId: string
  cabinTypeCode: string
  cabinCode: string
  minOccupancy: number
  maxOccupancy: number
  roomPriceVnd: number | null
  status: string
}

export type CruiseCostVerificationStatus = 'MISSING' | 'UNVERIFIED' | 'SUBMITTED' | 'VERIFIED' | 'RETURNED'

export type CruiseCostView = {
  id: string
  costGroup: CostGroup
  costType: CostType
  description: string
  estimatedVnd: number
  actualVnd: number | null
  derivedSource: string
  verificationStatus?: CruiseCostVerificationStatus | null
  revision?: number | null
  returnReason?: string | null
  returnedAt?: string | null
  evidenceRef?: string | null
  verifiedAt?: string | null
}

export type OccupancyScenario = {
  label: string
  occupancyPercent: number
  passengers: number
  feasible: boolean
  roomAllocationByType: Record<string, number>
  packageAllocation: Record<string, number>
  projectedRoomRevenueVnd: number | null
  projectedGrossPackageVnd: number | null
  projectedCommissionVnd: number | null
  projectedSupplierPayableVnd: number | null
  projectedCompanyRevenueVnd: number | null
  totalCostVnd: number | null
  projectedProfitVnd: number | null
  infeasibilityReason: string | null
}

export type BreakEvenResult = {
  basis: string
  targetProfitVnd: number
  feasibilityStatus: string
  minimumPassengers: number | null
  roomAllocationByType: Record<string, number>
  packageAllocation: Record<string, number>
  projectedRoomRevenueVnd: number | null
  projectedCommissionVnd: number | null
  totalCostVnd: number | null
  projectedProfitVnd: number | null
  reason: string | null
}

export type CruiseEconomicsReport = {
  cruiseId: string
  effectiveMaxPassengers: number
  managementCostVnd: number | null
  operationCostVnd: number | null
  totalCostVnd: number | null
  actualRevenueVnd: number | null
  actualCostVnd: number | null
  actualProfitVnd: number | null
  statedScenario: OccupancyScenario | null
  occupancyScenarios: readonly OccupancyScenario[]
  statedMixBreakEven: BreakEvenResult | null
  optimisticBreakEven: BreakEvenResult | null
  blockers: readonly string[]
}

export type CruiseReadiness = {
  planningReady: boolean
  approvalReady: boolean
  sellable: boolean
  publicDisplayEligible: boolean
  transactionReady: boolean
  departureReady: boolean
  saleState: SaleState
  blockers: readonly ReadinessBlocker[]
  checks: readonly ReadinessGroupCheck[]
  issues: readonly FeasibilityIssue[]
}

// --- Vietnamese Display Labels (Zero Raw Enums in UI) ---

export const CRUISE_STATUS_LABELS: Readonly<Record<CruiseStatus, string>> = {
  DRAFT: 'Bản nháp',
  PENDING_APPROVAL: 'Chờ phê duyệt',
  APPROVED: 'Đã phê duyệt',
  IN_PROGRESS: 'Đang vận hành',
  COMPLETED: 'Đã hoàn thành',
  CANCELLED: 'Đã hủy',
}

export const SALE_STATE_LABELS: Readonly<Record<SaleState, string>> = {
  NOT_YET_OPEN: 'Chưa mở bán',
  OPEN: 'Đang mở bán',
  SUSPENDED: 'Tạm dừng bán',
  CLOSED: 'Đã đóng bán',
  SOLD_OUT: 'Hết phòng',
}

export const SALE_CONTROL_LABELS: Readonly<Record<SaleControl, string>> = {
  NOT_OPEN: 'Chưa mở bán',
  OPEN: 'Đang mở bán',
  SUSPENDED: 'Tạm dừng bán',
  CLOSED: 'Đã đóng bán',
}

export const COVERAGE_MODE_LABELS: Readonly<Record<CoverageMode, string>> = {
  FULL_VOYAGE: 'Suốt chuyến',
  SCHEDULED_WINDOWS: 'Theo khung phục vụ',
}

export const TEAM_ROLE_LABELS: Readonly<Record<TeamRole, string>> = {
  SHIP_CREW: 'Đội thuyền viên vận hành',
  HOUSEKEEPING_CREW: 'Đội buồng phòng & phục vụ',
}

export const COST_GROUP_LABELS: Readonly<Record<CostGroup, string>> = {
  MANAGEMENT: 'Chi phí quản lý & đội ngũ',
  OPERATION: 'Chi phí vận hành chuyến',
}

export const COST_TYPE_LABELS: Readonly<Record<CostType, string>> = {
  SHIP_CREW_RENTAL: 'Thuê đội thuyền viên',
  HOUSEKEEPING_RENTAL: 'Thuê đội buồng phòng',
  FUEL: 'Nhiên liệu vận hành',
  SHIP_PORT_FEE: 'Phí cảng & neo đậu',
  OTHER: 'Chi phí vận hành khác',
}

export const COST_VERIFICATION_STATUS_LABELS: Readonly<Record<CruiseCostVerificationStatus, string>> = {
  MISSING: 'Chưa nộp duyệt',
  UNVERIFIED: 'Chưa nộp xác minh',
  SUBMITTED: 'Đã nộp chờ duyệt',
  VERIFIED: 'Đã xác minh',
  RETURNED: 'Trả lại chỉnh sửa',
}

export const READINESS_GROUP_LABELS: Readonly<Record<string, string>> = {
  SHIP_AND_ASSIGNMENT: 'Tàu & phân công phụ trách',
  CABIN_AND_PRICING: 'Phòng bán & giá phòng',
  ROUTE_AND_ITINERARY: 'Tuyến di chuyển & hải trình',
  PORT_AND_SHORE_WINDOW: 'Cảng dừng & khung lên bờ',
  ACTIVITY_AND_SERVICE: 'Chương trình dịch vụ & hoạt động',
  SUPPLIER_CONTRACT_AND_RATE: 'Hợp đồng & đơn giá đối tác',
  RENTAL_TEAMS: 'Đội ngũ thuê ngoài',
  PACKAGE_CAPACITY: 'Gói dịch vụ & sức chứa',
  COST_COMPLETENESS: 'Dự toán chi phí',
  REGULATIONS: 'Quy định chuyến du thuyền',
  WEATHER_REFERENCE: 'Tham chiếu thời tiết',
  DEPARTURE_INSPECTION: 'Kiểm tra trước khởi hành',
  PAYMENT_READINESS: 'Sẵn sàng thanh toán',
}

export const REVIEW_DECISION_LABELS: Readonly<Record<string, string>> = {
  SUBMITTED: 'Đã gửi phê duyệt',
  APPROVED: 'Đã phê duyệt kế hoạch',
  RETURNED: 'Trả về chỉnh sửa',
  REJECTED: 'Trả lại bản nháp để chỉnh sửa',
  CANCELLED: 'Đã hủy kế hoạch',
}

export function formatIfMatchRevision(revision: number): Record<string, string> {
  return { 'If-Match': `"${revision}"` }
}

export function formatVnDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d)
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? ''
  const rawHour = get('hour')
  const safeHour = rawHour === '24' ? '00' : rawHour
  return `${get('day')}/${get('month')}/${get('year')} ${safeHour}:${get('minute')}`
}

export function formatDurationVi(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return 'Chưa xác nhận'
  const abs = Math.round(Math.abs(minutes))
  const h = Math.floor(abs / 60)
  const m = abs % 60
  if (h === 0) return `${m} phút`
  if (m === 0) return `${h} giờ`
  return `${h} giờ ${m} phút`
}

export function formatSlackVi(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return 'Chưa xác nhận'
  const rounded = Math.round(minutes)
  if (rounded === 0) return 'Vừa đủ (0 phút)'
  if (rounded < 0) return `Thiếu ${formatDurationVi(Math.abs(rounded))}`
  return `Dư ${formatDurationVi(rounded)}`
}

export function formatRelativeOffsetVi(offsetMinutes: number): string {
  const safe = Math.max(0, Math.round(offsetMinutes))
  const day = Math.floor(safe / 1440) + 1
  const rem = safe % 1440
  const hh = String(Math.floor(rem / 60)).padStart(2, '0')
  const mm = String(rem % 60).padStart(2, '0')
  return `Ngày ${day} · +${hh}:${mm} (${safe.toLocaleString('vi-VN')} phút)`
}

export function formatCountryLabel(code: string | null | undefined): string {
  if (!code) return '—'
  const upper = code.trim().toUpperCase()
  if (upper === 'VN') return 'Việt Nam'
  return upper
}

export function formatBreakEvenStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case 'FEASIBLE':
    case 'ACHIEVABLE':
    case 'REACHABLE':
      return 'Khả thi đạt mục tiêu'
    case 'INFEASIBLE':
    case 'UNREACHABLE':
      return 'Không khả thi với cấu hình hiện tại'
    case 'INCOMPLETE':
    case 'INSUFFICIENT_DATA':
      return 'Chưa đủ dữ liệu giá hoặc chi phí'
    default:
      return 'Chưa xác định'
  }
}

export function formatUnavailabilityReason(reason: string): string {
  const trimmed = reason.trim()
  if (trimmed.startsWith('SHIP_NOT_ACTIVE:')) {
    const status = trimmed.slice('SHIP_NOT_ACTIVE:'.length).trim().toUpperCase()
    switch (status) {
      case 'MAINTENANCE':
        return 'Tàu đang ở trạng thái bảo trì'
      case 'INACTIVE':
        return 'Tàu đang tạm ngưng khai thác'
      case 'DECOMMISSIONED':
        return 'Tàu đã ngừng hoạt động vĩnh viễn'
      case 'DRAFT':
        return 'Hồ sơ tàu đang ở bản nháp, chưa sẵn sàng khai thác'
      default:
        return 'Tàu hiện không ở trạng thái đang khai thác'
    }
  }
  switch (trimmed) {
    case 'SHIP_MAINTENANCE_OVERLAP':
      return 'Tàu có lịch bảo trì trùng khung ngày khởi hành'
    case 'COMMITTED_CRUISE_OVERLAP':
      return 'Tàu đã được phân bổ cho chuyến khác đã phê duyệt'
    case 'NO_AVAILABLE_CABINS':
      return 'Không còn phòng khả dụng trong khoảng thời gian này'
    case 'SHIP_NOT_ACTIVE':
      return 'Tàu hiện không ở trạng thái đang khai thác'
    default:
      return /^[A-Z0-9_]+(?::[A-Z0-9_-]+)?$/.test(trimmed)
        ? 'Tàu tạm thời chưa đủ điều kiện khai thác trong khung thời gian này'
        : trimmed
  }
}

export function formatVndAmount(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return 'Chưa có dữ liệu'
  return `${Math.round(amount).toLocaleString('vi-VN')} ₫`
}

// --- Safe Decoders ---

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function malformed(code: string): never {
  throw new CleanCoreApiError({
    message: 'Dữ liệu kế hoạch chuyến du thuyền trả về không đúng định dạng.',
    status: 502,
    kind: 'malformed',
    code,
  })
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

function optNum(o: Record<string, unknown>, key: string): number | null {
  const v = o[key]
  if (v === null || v === undefined) return null
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v)
  return null
}

const FEASIBILITY_STATUS_SET: ReadonlySet<FeasibilityStatus> = new Set([
  'FEASIBLE',
  'WARNING',
  'BLOCKED',
  'UNKNOWN',
])

export function normalizeFeasibilityStatus(raw: unknown): FeasibilityStatus {
  if (typeof raw === 'string' && FEASIBILITY_STATUS_SET.has(raw as FeasibilityStatus)) {
    return raw as FeasibilityStatus
  }
  return 'UNKNOWN'
}

/** UNKNOWN is never treated as success/feasible. */
export function isFeasibilitySuccessStatus(status: FeasibilityStatus | string | null | undefined): boolean {
  return status === 'FEASIBLE' || status === 'WARNING'
}

function sanitizeIssueText(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  // Reject stack traces, raw JSON blobs, or SQL/HTML noise
  if (
    trimmed.startsWith('{')
    || trimmed.startsWith('[')
    || trimmed.startsWith('<')
    || /\n\s*at\s+[A-Za-z0-9_$.]+\(/.test(trimmed)
    || /\b(NullPointerException|IllegalArgumentException|RuntimeException|SQLException)\b/.test(trimmed)
  ) {
    return null
  }
  return trimmed
}

export const FEASIBILITY_ISSUE_COPY_VI: Readonly<Record<string, string>> = {
  ARRIVAL_TIME_NOT_SELECTED: 'Chọn giờ đến để hệ thống kiểm tra tính khả thi của chặng.',
  ROUTE_NOT_CONFIRMED: 'Chưa có tuyến có hướng đã xác nhận phù hợp cho cặp cảng này.',
  ROUTE_NOT_APPLICABLE: 'Tuyến không áp dụng cho tàu, chiều di chuyển hoặc ngày khởi hành đã chọn.',
  ROUTE_EXPIRED_AFTER_SHIFT: 'Tuyến bị hết hiệu lực khi dời lịch sang ngày mới.',
  ROUTE_DISTANCE_UNVERIFIED: 'Tuyến chưa có khoảng cách hải trình (NM) được xác minh. Chưa thể tính mốc đến.',
  SHIP_MAX_SPEED_UNVERIFIED: 'Tàu chưa có tốc độ tối đa (kn) được xác minh. Chưa thể tính mốc đến.',
  SHIP_CRUISING_SPEED_UNCONFIGURED: 'Tàu chưa cấu hình tốc độ hành trình (kn); chỉ có mốc đến sớm nhất để tham khảo.',
  LEG_TIME_INSUFFICIENT: 'Thời gian di chuyển phân bổ chưa đủ so với thời lượng tối thiểu của chặng.',
  LEG_MAX_SPEED_EXCEEDED: 'Thời gian di chuyển yêu cầu tốc độ vượt quá tốc độ tối đa của tàu.',
  ARRIVAL_EARLIER_THAN_RECOMMENDED: 'Giờ đã chọn hợp lệ nhưng sớm hơn đề xuất.',
  STOP_NOT_ELIGIBLE: 'Cảng dừng chưa đủ điều kiện áp dụng cho lịch trình này.',
  STOP_TIME_INVALID: 'Mốc thời gian tại điểm dừng không hợp lệ. Vui lòng kiểm tra lại giờ đến và giờ rời.',
  SHIP_INSPECTION_MISSING: 'Chưa có hồ sơ kiểm tra tàu trước khởi hành.',
  T3_INSPECTION_NOT_READY: 'Hồ sơ kiểm tra tàu trước khởi hành chưa đạt trạng thái Đã sẵn sàng.',
  CRUISE_NOT_APPROVED: 'Chuyến du thuyền chưa ở trạng thái Đã phê duyệt.',
  SHIP_NOT_ACTIVE: 'Tàu được phân công hiện không ở trạng thái đang khai thác.',
  SHIP_MANAGER_REQUIRED: 'Chưa phân công Quản lý tàu đang hoạt động cho tàu này.',
  CRUISE_ASM_REQUIRED: 'Cần phân công đúng 1 Quản lý hoạt động & dịch vụ đang hoạt động.',
  CRUISE_ASM_MISSING: 'Chưa phân công Quản lý hoạt động & dịch vụ cho chuyến.',
  CRUISE_STAFF_MANAGER_MISSING: 'Chưa phân công Quản lý nhân sự chuyến trước khởi hành.',
  RENTAL_TEAMS_INCOMPLETE: 'Chưa hoàn thiện đủ đội thuyền viên và đội buồng phòng cho chuyến.',
  SHIP_CREW_TEAM_REQUIRED: 'Chưa gắn gói đội thuyền viên đã phê duyệt.',
  HOUSEKEEPING_TEAM_REQUIRED: 'Chưa gắn gói đội buồng phòng đã phê duyệt.',
  ACTIVE_PENDING_BOOKING_HOLDS: 'Còn giữ chỗ đặt phòng đang chờ thanh toán chưa kết thúc.',
  ONBOARD_PLACEMENT_INVALID: 'Vị trí bố trí dịch vụ trên tàu không còn hợp lệ hoặc không thuộc tàu này.',
  ONBOARD_PLACEMENT_REQUIRED: 'Dịch vụ trên tàu cần gắn vị trí khu vực bố trí hợp lệ.',
  PACKAGE_CAPACITY_INSUFFICIENT: 'Sức chứa dịch vụ trong gói không đáp ứng số khách của chuyến.',
  TOUR_LOCATION_MISMATCH: 'Địa điểm hoạt động trên bờ không khớp với cảng dừng tương ứng.',
  RESOURCE_TIME_CONFLICT: 'Lịch tàu bị trùng thời gian với một chuyến du thuyền đã cam kết khác.',
  SHIP_MAINTENANCE_CONFLICT: 'Tàu có lịch bảo trì trùng khung thời gian của chuyến.',
  CABIN_TYPE_PRICE_MISSING: 'Còn hạng phòng chưa thiết lập đơn giá mở bán.',
  CABIN_UNAVAILABLE_OR_MAINTENANCE: 'Có phòng thuộc chuyến đang ngừng hoạt động hoặc trùng lịch bảo trì.',
  CRUISE_CABINS_MISSING: 'Chưa cấu hình danh sách phòng hoạt động cho chuyến.',
  MAX_PASSENGERS_EXCEEDS_SHIP_CAPACITY: 'Số khách tối đa của chuyến vượt quá sức chứa khai thác của tàu.',
  MAX_PASSENGERS_EXCEEDS_CABIN_CAPACITY: 'Số khách tối đa vượt quá tổng sức chứa phòng khả dụng.',
  SHORE_WINDOW_UNKNOWN: 'Hoạt động trên bờ chưa có đầy đủ khung giờ xuống bờ và hạn lên tàu lại.',
  SUPPLIER_INACTIVE: 'Đối tác cung ứng của một dịch vụ thương mại hiện không hoạt động.',
  CONTRACT_NOT_ACTIVE: 'Hợp đồng của một dịch vụ thương mại chưa ở trạng thái đang hiệu lực.',
  OFFERING_RETIRED: 'Một dịch vụ hoặc hoạt động trong chương trình đã ngừng áp dụng.',
  RATE_NOT_APPROVED: 'Đơn giá thương mại của dịch vụ chưa được phê duyệt.',
  CONTRACT_DATE_OUT_OF_RANGE: 'Thời hạn hợp đồng không bao phủ toàn bộ lịch trình chuyến.',
  RATE_DATE_OUT_OF_RANGE: 'Thời hạn đơn giá thương mại không bao phủ lịch trình chuyến.',
  OFFERING_WINDOWS_REQUIRED: 'Dịch vụ theo khung giờ cần thiết lập tối thiểu 1 khung giờ phục vụ.',
  TEAM_SUPPLIER_INACTIVE: 'Đối tác cung ứng đội nhân sự thuê ngoài hiện không hoạt động.',
  TEAM_CONTRACT_NOT_ACTIVE: 'Hợp đồng đội nhân sự thuê ngoài chưa ở trạng thái đang hiệu lực.',
  TEAM_NOT_APPROVED: 'Gói đội nhân sự thuê ngoài chưa được phê duyệt.',
  TEAM_CONTRACT_EXPIRED: 'Hợp đồng đội nhân sự không bao phủ thời gian chuyến.',
  SERVICE_PACKAGE_REQUIRED: 'Cần cấu hình tối thiểu 1 gói nghỉ dưỡng đang hoạt động.',
  SHORE_WINDOW_INCOMPLETE: 'Điểm dừng chưa có đủ mốc giờ xuống bờ và hạn trở lại tàu bắt buộc.',
  SHORE_TERMS_MISSING: 'Hoạt động trên bờ chưa được đối tác khai báo điều kiện tổ chức bắt buộc.',
  SHORE_TERMS_EXPIRED: 'Điều kiện tổ chức hoạt động trên bờ đã hết hiệu lực vào ngày dự kiến.',
  SUPPLIER_AVAILABILITY_UNCONFIRMED: 'Đối tác chưa có khung giờ khả dụng hoặc xác nhận theo chuyến bao phủ khung giờ và sức chứa này.',
  AREA_NOT_ACTIVE: 'Khu vực bố trí trên tàu hiện không ở trạng thái đang hoạt động.',
  AREA_MAINTENANCE_CONFLICT: 'Khu vực trên tàu có lịch bảo trì trùng khung giờ hoạt động.',
  WEATHER_ALERTS_UNREVIEWED: 'Có cảnh báo thời tiết tham chiếu chưa được Quản lý vận hành rà soát (thông tin khuyến nghị, không tự động chặn kế hoạch).',
  SHORE_WINDOW_INVALID: 'Mốc xuống bờ sớm nhất và hạn trở lại tàu phải nằm trong khoảng giờ đến và giờ rời cảng.',
  ORPHANED_OFFERING_WINDOW: 'Còn khung giờ phục vụ gắn với điểm dừng đã gỡ hoặc thay đổi cần được gán lại điểm dừng hoặc gỡ bỏ.',
  TEAM_CONTRACT_EXPIRED_AFTER_SHIFT: 'Hợp đồng của đội nhân sự thuê ngoài không còn bao phủ lịch trình mới sau khi điều chỉnh.',
  SALE_CLOSE_AFTER_DEPARTURE: 'Thời điểm đóng bán hiện nằm sau giờ khởi hành mới. Cần điều chỉnh thời điểm đóng bán hoặc giờ khởi hành.',
  ITINERARY_LEG_MISSING: 'Thiếu thông tin chặng di chuyển nối giữa hai điểm dừng liên tiếp trên hải trình.',
  ITINERARY_LEG_DUPLICATE: 'Phát hiện chặng di chuyển bị trùng lặp thứ tự trên hải trình.',
  ITINERARY_LEG_TIME_MISMATCH: 'Thời gian chặng di chuyển không khớp với mốc rời cảng và đến cảng của hai điểm dừng liên tiếp.',
  ITINERARY_LEG_DISCONNECTED: 'Chặng di chuyển không nối liền đúng thứ tự điểm dừng trên hải trình.',
  CONTRACT_OUT_OF_RANGE: 'Thời hạn hợp đồng dịch vụ thương mại không bao phủ toàn bộ lịch trình chuyến.',
  RATE_OUT_OF_RANGE: 'Thời hạn hiệu lực biểu giá thương mại không bao phủ lịch trình chuyến.',
}

export function formatFeasibilityIssueVi(issue: FeasibilityIssue): string {
  const mapped = issue.code ? FEASIBILITY_ISSUE_COPY_VI[issue.code] : undefined
  if (mapped) return mapped
  const safeSuggestion = sanitizeIssueText(issue.suggestion)
  if (safeSuggestion && !/^[A-Z0-9_]+$/.test(safeSuggestion)) return safeSuggestion
  const safeMessage = sanitizeIssueText(issue.message)
  if (safeMessage && !/^[A-Z0-9_]+$/.test(safeMessage)) return safeMessage
  return 'Cần kiểm tra lại thông số lịch trình và điều kiện áp dụng.'
}

function decodeIssues(raw: unknown): readonly FeasibilityIssue[] {
  if (!Array.isArray(raw)) return []
  return raw.filter(isRecord).map(x => {
    const code = str(x, 'code')
    const rawMsg = sanitizeIssueText(optStr(x, 'message'))
    const rawSuggestion = sanitizeIssueText(optStr(x, 'suggestion'))
    const message = rawMsg ?? rawSuggestion ?? (code && FEASIBILITY_ISSUE_COPY_VI[code] ? FEASIBILITY_ISSUE_COPY_VI[code] : 'Cần kiểm tra lại điều kiện lịch trình.')
    return {
      code,
      severity: str(x, 'severity', 'INFO'),
      message,
      entityId: optStr(x, 'entityId'),
      field: optStr(x, 'field'),
      suggestion: rawSuggestion,
      stopSeq: optNum(x, 'stopSeq'),
      fromStopSeq: optNum(x, 'fromStopSeq'),
      toStopSeq: optNum(x, 'toStopSeq'),
      legSeq: optNum(x, 'legSeq'),
    }
  })
}

function decodeReviewEvent(raw: unknown): CruiseReviewEventView | null {
  if (!isRecord(raw)) return null
  return {
    id: str(raw, 'id'),
    cruiseId: str(raw, 'cruiseId'),
    decision: str(raw, 'decision'),
    actorUserId: str(raw, 'actorUserId'),
    reviewedRevision: num(raw, 'reviewedRevision'),
    reason: optStr(raw, 'reason'),
    createdAt: str(raw, 'createdAt'),
  }
}

const LOCAL_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const VALID_ROUTE_LEG_STATUSES = new Set(['DRAFT', 'CONFIRMED', 'RETIRED'])

export function parseStrictLocalDate(
  value: string | null | undefined,
): { year: number; month: number; day: number; ymd: string } | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  const m = LOCAL_DATE_RE.exec(trimmed)
  if (!m) return null
  const year = Number(m[1])
  const month = Number(m[2])
  const day = Number(m[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const dt = new Date(Date.UTC(year, month - 1, day))
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) {
    return null
  }
  return { year, month, day, ymd: trimmed }
}

export function formatLocalDateVi(value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—'
  const parsed = parseStrictLocalDate(value)
  if (!parsed) return 'Chưa xác minh'
  return `${String(parsed.day).padStart(2, '0')}/${String(parsed.month).padStart(2, '0')}/${parsed.year}`
}

export function formatInstantVi24h(iso: string | null | undefined): string {
  if (!iso || typeof iso !== 'string') return '—'
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return 'Chưa xác minh'
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(ms))
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? ''
  const rawHour = get('hour')
  const safeHour = rawHour === '24' ? '00' : rawHour
  return `${safeHour}:${get('minute')} ${get('day')}/${get('month')}/${get('year')}`
}

export function formatPlanningSourceVi(raw: string | null | undefined): { label: string; isSimulated: boolean } {
  const trimmed = raw?.trim() ?? ''
  if (!trimmed) return { label: 'Chưa ghi nhận nguồn', isSimulated: false }
  const upper = trimmed.toUpperCase()
  if (
    upper.includes('REFERENCE ITINERARY') ||
    upper.includes('NOT APPROVED NAVIGATION CHART')
  ) {
    return {
      label: 'Lịch trình tham chiếu (chưa phải hải đồ phê duyệt)',
      isSimulated: false,
    }
  }
  if (
    upper.includes('DEMO_ESTIMATE') ||
    upper.includes('SYNTHETIC') ||
    upper.includes('SIMULATED_DEFAULT') ||
    upper === 'SIMULATED'
  ) {
    return {
      label: 'Dữ liệu mô phỏng để lập kế hoạch, chưa được xác nhận cho mục đích hàng hải.',
      isSimulated: true,
    }
  }
  switch (upper) {
    case 'CONFIRMED_ROUTE':
    case 'CONFIRMED_ROUTE_LEG':
      return { label: 'Tuyến hàng hải đã xác nhận', isSimulated: false }
    case 'SHIP_CRUISING_SPEED':
    case 'SHIP_PLANNING_SPEED':
      return { label: 'Tốc độ hành trình khai báo của tàu', isSimulated: false }
    case 'SHIP_MAX_SPEED':
      return { label: 'Tốc độ tối đa theo hồ sơ đăng kiểm', isSimulated: false }
    case 'MODEL_DEFAULT':
      return { label: 'Thông số chuẩn theo mẫu tàu', isSimulated: false }
    case 'MANUAL_OVERRIDE':
      return { label: 'Điều chỉnh thủ công trong kế hoạch', isSimulated: false }
    default:
      if (/^[A-Z0-9_]+$/.test(trimmed)) {
        return { label: 'Nguồn dữ liệu vận hành đã ghi nhận', isSimulated: false }
      }
      return { label: trimmed, isSimulated: false }
  }
}

export const WEATHER_DECISION_LABELS: Readonly<Record<string, string>> = {
  MONITOR: 'Theo dõi thêm',
  PROCEED: 'Giữ nguyên kế hoạch',
  ADJUST_SCHEDULE: 'Cần điều chỉnh lịch trình',
}

export function formatWeatherDecisionVi(decision: string | null | undefined): string {
  const key = (decision ?? '').trim().toUpperCase()
  if (!key) return 'Chưa xác định'
  return WEATHER_DECISION_LABELS[key] ?? (/^[A-Z0-9_]+$/.test(key) ? 'Đang theo dõi' : decision!.trim())
}

function reqRouteStr(raw: Record<string, unknown>, key: string, code: string): string {
  const v = raw[key]
  if (typeof v !== 'string' || !v.trim()) malformed(code)
  return v.trim()
}

function reqRouteInt(raw: Record<string, unknown>, key: string, min: number, code: string): number {
  const v = raw[key]
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min) malformed(code)
  return v
}

export function decodeRouteLeg(raw: unknown): RouteLegView {
  if (!isRecord(raw)) malformed('INVALID_ROUTE_LEG')
  const rawClass = optStr(raw, 'bufferClassification')
  if (rawClass !== 'MANDATORY' && rawClass !== 'OPTIONAL') {
    malformed('INVALID_ROUTE_LEG_BUFFER_CLASSIFICATION')
  }
  const rawStatus = optStr(raw, 'status')
  if (!rawStatus || !VALID_ROUTE_LEG_STATUSES.has(rawStatus)) {
    malformed('INVALID_ROUTE_LEG_STATUS')
  }
  const effectiveFrom = optStr(raw, 'effectiveFrom')
  const effectiveTo = optStr(raw, 'effectiveTo')
  if (effectiveFrom !== null && !parseStrictLocalDate(effectiveFrom)) {
    malformed('INVALID_ROUTE_LEG_EFFECTIVE_FROM')
  }
  if (effectiveTo !== null && !parseStrictLocalDate(effectiveTo)) {
    malformed('INVALID_ROUTE_LEG_EFFECTIVE_TO')
  }
  const rawDist = raw.distanceNauticalMiles
  let distanceNauticalMiles: number | null = null
  if (rawDist !== null && rawDist !== undefined) {
    if (typeof rawDist !== 'number' || !Number.isFinite(rawDist) || rawDist < 0) {
      malformed('INVALID_ROUTE_LEG_DISTANCE')
    }
    distanceNauticalMiles = rawDist
  }
  const rawOptReserve = raw.optionalReserveMinutes
  let optionalReserveMinutes: number | null = null
  if (rawOptReserve !== null && rawOptReserve !== undefined) {
    if (typeof rawOptReserve !== 'number' || !Number.isSafeInteger(rawOptReserve) || rawOptReserve < 0) {
      malformed('INVALID_ROUTE_LEG_OPTIONAL_RESERVE')
    }
    optionalReserveMinutes = rawOptReserve
  }
  return {
    id: reqRouteStr(raw, 'id', 'INVALID_ROUTE_LEG_ID'),
    originPortId: reqRouteStr(raw, 'originPortId', 'INVALID_ROUTE_LEG_ORIGIN_ID'),
    originPortCode: reqRouteStr(raw, 'originPortCode', 'INVALID_ROUTE_LEG_ORIGIN_CODE'),
    destinationPortId: reqRouteStr(raw, 'destinationPortId', 'INVALID_ROUTE_LEG_DEST_ID'),
    destinationPortCode: reqRouteStr(raw, 'destinationPortCode', 'INVALID_ROUTE_LEG_DEST_CODE'),
    direction: optStr(raw, 'direction'),
    shipModelVersionId: optStr(raw, 'shipModelVersionId'),
    shipId: optStr(raw, 'shipId'),
    version: reqRouteInt(raw, 'version', 1, 'INVALID_ROUTE_LEG_VERSION'),
    confirmedTravelMinutes: reqRouteInt(raw, 'confirmedTravelMinutes', 1, 'INVALID_ROUTE_LEG_TRAVEL_MINUTES'),
    planningBufferMinutes: reqRouteInt(raw, 'planningBufferMinutes', 0, 'INVALID_ROUTE_LEG_PLANNING_BUFFER'),
    bufferClassification: rawClass,
    optionalReserveMinutes,
    requiredSailingMinutes: reqRouteInt(raw, 'requiredSailingMinutes', 0, 'INVALID_ROUTE_LEG_REQUIRED_MINUTES'),
    distanceNauticalMiles,
    effectiveFrom,
    effectiveTo,
    status: rawStatus,
    sourceReference: optStr(raw, 'sourceReference'),
    confirmedByExternal: optStr(raw, 'confirmedByExternal'),
    confirmedAt: optStr(raw, 'confirmedAt'),
    revision: reqRouteInt(raw, 'revision', 1, 'INVALID_ROUTE_LEG_REVISION'),
  }
}

export const ROUTE_LEG_STATUS_LABELS: Readonly<Record<string, string>> = {
  CONFIRMED: 'Đã xác nhận',
  DRAFT: 'Bản nháp',
  RETIRED: 'Đã ngừng sử dụng',
}

export function isRouteLegEffectiveOnDate(
  leg: Pick<RouteLegView, 'effectiveFrom' | 'effectiveTo'>,
  dateYmd: string,
): boolean {
  if (!dateYmd) return true
  const target = parseStrictLocalDate(dateYmd)
  if (!target) return false
  if (leg.effectiveFrom) {
    const from = parseStrictLocalDate(leg.effectiveFrom)
    if (!from || target.ymd < from.ymd) return false
  }
  if (leg.effectiveTo) {
    const to = parseStrictLocalDate(leg.effectiveTo)
    if (!to || target.ymd > to.ymd) return false
  }
  return true
}

export function decodePortDetail(raw: unknown): PortDetailView {
  if (!isRecord(raw)) malformed('INVALID_PORT_DETAIL')
  return {
    id: str(raw, 'id'),
    code: str(raw, 'code'),
    name: str(raw, 'name'),
    countryCode: str(raw, 'countryCode'),
    pointKind: str(raw, 'pointKind', 'PORT'),
    shoreAccessConfirmed: Boolean(raw.shoreAccessConfirmed),
    latitude: optNum(raw, 'latitude'),
    longitude: optNum(raw, 'longitude'),
    status: str(raw, 'status', 'ACTIVE'),
    sourceReference: optStr(raw, 'sourceReference'),
    confirmedByExternal: optStr(raw, 'confirmedByExternal'),
    confirmedAt: optStr(raw, 'confirmedAt'),
    revision: num(raw, 'revision', 1),
  }
}

export function decodeTemplateSummary(raw: unknown): CruiseTemplateSummary {
  if (!isRecord(raw)) malformed('INVALID_TEMPLATE')
  return {
    id: str(raw, 'id'),
    code: str(raw, 'code'),
    name: str(raw, 'name'),
    durationDays: num(raw, 'durationDays', 1),
    standardRegulationIds: Array.isArray(raw.standardRegulationIds)
      ? raw.standardRegulationIds.filter((x): x is string => typeof x === 'string')
      : [],
    status: str(raw, 'status', 'ACTIVE'),
    revision: num(raw, 'revision', 1),
  }
}

export function decodeTemplateVersion(raw: unknown): TemplateVersionView {
  if (!isRecord(raw)) malformed('INVALID_TEMPLATE_VERSION')
  return {
    id: str(raw, 'id'),
    templateId: str(raw, 'templateId'),
    version: num(raw, 'version', 1),
    durationDays: num(raw, 'durationDays', 1),
    durationNights: num(raw, 'durationNights', 0),
    stops: Array.isArray(raw.stops)
      ? raw.stops.filter(isRecord).map(s => ({
          seq: num(s, 'seq'),
          portId: str(s, 'portId'),
          arrivalOffsetMinutes: num(s, 'arrivalOffsetMinutes'),
          departureOffsetMinutes: num(s, 'departureOffsetMinutes'),
          disembarkPrepMinutes: optNum(s, 'disembarkPrepMinutes'),
          allAboardBufferMinutes: optNum(s, 'allAboardBufferMinutes'),
          shipPortFeeVnd: optNum(s, 'shipPortFeeVnd'),
        }))
      : [],
    legs: Array.isArray(raw.legs)
      ? raw.legs.filter(isRecord).map(l => ({
          seq: num(l, 'seq'),
          fromStopSeq: num(l, 'fromStopSeq'),
          toStopSeq: num(l, 'toStopSeq'),
          routeLegVersionId: optStr(l, 'routeLegVersionId'),
        }))
      : [],
    standardRegulationIds: Array.isArray(raw.standardRegulationIds)
      ? raw.standardRegulationIds.filter((x): x is string => typeof x === 'string')
      : [],
    status: str(raw, 'status', 'ACTIVE'),
    sourceReference: optStr(raw, 'sourceReference'),
    createdAt: optStr(raw, 'createdAt'),
  }
}

function decodeMaterializedLeg(raw: unknown): MaterializedLegPreview {
  if (!isRecord(raw)) malformed('INVALID_MAT_LEG')
  return {
    seq: num(raw, 'seq'),
    fromStopSeq: num(raw, 'fromStopSeq'),
    toStopSeq: num(raw, 'toStopSeq'),
    fromPortId: str(raw, 'fromPortId'),
    toPortId: str(raw, 'toPortId'),
    routeLegVersionId: optStr(raw, 'routeLegVersionId'),
    plannedDepartureAt: str(raw, 'plannedDepartureAt'),
    plannedArrivalAt: optStr(raw, 'plannedArrivalAt'),
    confirmedTravelMinutes: optNum(raw, 'confirmedTravelMinutes'),
    planningBufferMinutes: optNum(raw, 'planningBufferMinutes'),
    requiredSailingMinutes: optNum(raw, 'requiredSailingMinutes'),
    minimumTravelMinutes: optNum(raw, 'minimumTravelMinutes'),
    recommendedTravelMinutes: optNum(raw, 'recommendedTravelMinutes'),
    mandatoryBufferMinutes: optNum(raw, 'mandatoryBufferMinutes'),
    optionalReserveMinutes: optNum(raw, 'optionalReserveMinutes'),
    planningEarliestArrivalAt: optStr(raw, 'planningEarliestArrivalAt'),
    earliestArrivalAt: optStr(raw, 'earliestArrivalAt'),
    recommendedArrivalAt: optStr(raw, 'recommendedArrivalAt'),
    confirmedDistanceNauticalMiles: optNum(raw, 'confirmedDistanceNauticalMiles'),
    vesselMaxSpeedKnots: optNum(raw, 'vesselMaxSpeedKnots'),
    vesselCruisingSpeedKnots: optNum(raw, 'vesselCruisingSpeedKnots'),
    cruisingSpeedSource: optStr(raw, 'cruisingSpeedSource'),
    requiredAverageSpeedKnots: optNum(raw, 'requiredAverageSpeedKnots'),
    allocatedSailingMinutes: optNum(raw, 'allocatedSailingMinutes'),
    slackMinutes: optNum(raw, 'slackMinutes'),
    status: normalizeFeasibilityStatus(raw.status),
    issues: decodeIssues(raw.issues),
  }
}

export function decodeDraftLegPreview(raw: unknown): DraftLegPreviewView {
  if (!isRecord(raw)) malformed('INVALID_DRAFT_LEG_PREVIEW')
  return {
    seq: num(raw, 'seq'),
    fromStopSeq: num(raw, 'fromStopSeq'),
    toStopSeq: num(raw, 'toStopSeq'),
    fromPortId: str(raw, 'fromPortId'),
    fromPortCode: optStr(raw, 'fromPortCode'),
    toPortId: str(raw, 'toPortId'),
    toPortCode: optStr(raw, 'toPortCode'),
    routeLegVersionId: optStr(raw, 'routeLegVersionId'),
    plannedDepartureAt: optStr(raw, 'plannedDepartureAt'),
    plannedArrivalAt: optStr(raw, 'plannedArrivalAt'),
    confirmedTravelMinutes: optNum(raw, 'confirmedTravelMinutes'),
    planningBufferMinutes: optNum(raw, 'planningBufferMinutes'),
    requiredSailingMinutes: optNum(raw, 'requiredSailingMinutes'),
    minimumTravelMinutes: optNum(raw, 'minimumTravelMinutes'),
    recommendedTravelMinutes: optNum(raw, 'recommendedTravelMinutes'),
    mandatoryBufferMinutes: optNum(raw, 'mandatoryBufferMinutes'),
    optionalReserveMinutes: optNum(raw, 'optionalReserveMinutes'),
    planningEarliestArrivalAt: optStr(raw, 'planningEarliestArrivalAt'),
    earliestArrivalAt: optStr(raw, 'earliestArrivalAt'),
    recommendedArrivalAt: optStr(raw, 'recommendedArrivalAt'),
    confirmedDistanceNauticalMiles: optNum(raw, 'confirmedDistanceNauticalMiles'),
    vesselMaxSpeedKnots: optNum(raw, 'vesselMaxSpeedKnots'),
    vesselCruisingSpeedKnots: optNum(raw, 'vesselCruisingSpeedKnots'),
    cruisingSpeedSource: optStr(raw, 'cruisingSpeedSource'),
    requiredAverageSpeedKnots: optNum(raw, 'requiredAverageSpeedKnots'),
    allocatedSailingMinutes: optNum(raw, 'allocatedSailingMinutes'),
    slackMinutes: optNum(raw, 'slackMinutes'),
    status: normalizeFeasibilityStatus(raw.status),
    issues: decodeIssues(raw.issues),
  }
}

export function decodeDraftLegsPreview(raw: unknown): DraftLegsPreviewResponse {
  if (!isRecord(raw)) malformed('INVALID_DRAFT_LEGS_PREVIEW')
  return {
    shipId: str(raw, 'shipId'),
    cruiseId: optStr(raw, 'cruiseId'),
    overallStatus: normalizeFeasibilityStatus(raw.overallStatus),
    legs: Array.isArray(raw.legs) ? raw.legs.map(decodeDraftLegPreview) : [],
    issues: decodeIssues(raw.issues),
  }
}

export function decodeMaterializePreview(raw: unknown): TemplateMaterializePreview {
  if (!isRecord(raw)) malformed('INVALID_MATERIALIZE_PREVIEW')
  return {
    templateId: str(raw, 'templateId'),
    templateVersionId: str(raw, 'templateVersionId'),
    shipId: str(raw, 'shipId'),
    departureAt: str(raw, 'departureAt'),
    computedReturnAt: str(raw, 'computedReturnAt'),
    durationDays: num(raw, 'durationDays', 1),
    durationNights: num(raw, 'durationNights', 0),
    overallStatus: str(raw, 'overallStatus', 'UNKNOWN') as FeasibilityStatus,
    stops: Array.isArray(raw.stops)
      ? raw.stops.filter(isRecord).map(s => ({
          seq: num(s, 'seq'),
          portId: str(s, 'portId'),
          portCode: str(s, 'portCode'),
          countryCode: str(s, 'countryCode'),
          plannedArrivalAt: str(s, 'plannedArrivalAt'),
          earliestDisembarkAt: optStr(s, 'earliestDisembarkAt'),
          allAboardDeadlineAt: optStr(s, 'allAboardDeadlineAt'),
          plannedDepartureAt: str(s, 'plannedDepartureAt'),
          portStayMinutes: num(s, 'portStayMinutes'),
          shoreAvailableMinutes: optNum(s, 'shoreAvailableMinutes'),
          shipPortFeeVnd: num(s, 'shipPortFeeVnd'),
        }))
      : [],
    legs: Array.isArray(raw.legs) ? raw.legs.map(decodeMaterializedLeg) : [],
    issues: decodeIssues(raw.issues),
  }
}

export function decodeServicePackage(raw: unknown): ServicePackageView {
  if (!isRecord(raw)) malformed('INVALID_PACKAGE')
  return {
    id: str(raw, 'id'),
    code: str(raw, 'code'),
    name: str(raw, 'name'),
    unitPriceVnd: num(raw, 'unitPriceVnd'),
    commissionUnitVnd: num(raw, 'commissionUnitVnd'),
    supplierPayableUnitVnd: num(raw, 'supplierPayableUnitVnd'),
    status: str(raw, 'status', 'ACTIVE'),
    frozen: Boolean(raw.frozen),
    revision: num(raw, 'revision', 1),
    cruiseOfferingIds: Array.isArray(raw.cruiseOfferingIds)
      ? raw.cruiseOfferingIds.filter((x): x is string => typeof x === 'string')
      : [],
  }
}

const VALID_CRUISE_STATUSES = new Set<string>(['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'])
const VALID_SALE_CONTROLS = new Set<string>(['NOT_OPEN', 'OPEN', 'SUSPENDED', 'CLOSED'])
const VALID_SALE_STATES = new Set<string>(['NOT_YET_OPEN', 'OPEN', 'CLOSED', 'SUSPENDED', 'SOLD_OUT'])

function strictBoolField(obj: Record<string, unknown>, key: string, defaultValue = false): boolean {
  const v = obj[key]
  if (v === undefined || v === null) return defaultValue
  if (typeof v === 'boolean') return v
  malformed('INVALID_BOOLEAN_FIELD')
}

function strictOptNonNegInt(obj: Record<string, unknown>, key: string): number | null {
  const v = obj[key]
  if (v === undefined || v === null) return null
  if (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0) return v
  malformed('INVALID_INTEGER_FIELD')
}

export function decodeCruiseDetail(raw: unknown): CruiseDetail {
  if (!isRecord(raw)) malformed('INVALID_CRUISE_DETAIL')
  const rawStatus = typeof raw.status === 'string' ? raw.status.trim() : ''
  if (!VALID_CRUISE_STATUSES.has(rawStatus)) malformed('INVALID_CRUISE_STATUS')
  const rawSaleControl = raw.saleControl === undefined || raw.saleControl === null
    ? 'NOT_OPEN'
    : typeof raw.saleControl === 'string' ? raw.saleControl.trim() : ''
  if (!VALID_SALE_CONTROLS.has(rawSaleControl)) malformed('INVALID_SALE_CONTROL')
  const rawSaleState = raw.saleState === undefined || raw.saleState === null
    ? 'NOT_YET_OPEN'
    : typeof raw.saleState === 'string' ? raw.saleState.trim() : ''
  if (!VALID_SALE_STATES.has(rawSaleState)) malformed('INVALID_SALE_STATE')
  const rawRev = raw.revision
  if (typeof rawRev !== 'number' || !Number.isSafeInteger(rawRev) || rawRev < 0) {
    malformed('INVALID_CRUISE_REVISION')
  }
  const maxPaxRaw = strictOptNonNegInt(raw, 'maxPassengers')
  const effMaxPaxRaw = strictOptNonNegInt(raw, 'effectiveMaxPassengers')
  return {
    id: str(raw, 'id'),
    code: str(raw, 'code'),
    title: str(raw, 'title'),
    shipId: str(raw, 'shipId'),
    modelVersionId: optStr(raw, 'modelVersionId'),
    templateId: optStr(raw, 'templateId'),
    templateVersionId: optStr(raw, 'templateVersionId'),
    departureAt: str(raw, 'departureAt'),
    returnAt: str(raw, 'returnAt'),
    saleOpenAt: str(raw, 'saleOpenAt'),
    saleCloseAt: str(raw, 'saleCloseAt'),
    scopeCountry: str(raw, 'scopeCountry', 'VN'),
    maxPassengers: maxPaxRaw ?? 0,
    effectiveMaxPassengers: effMaxPaxRaw ?? 0,
    maxPassengersRaw: maxPaxRaw,
    effectiveMaxPassengersRaw: effMaxPaxRaw,
    status: rawStatus as CruiseStatus,
    saleControl: rawSaleControl as SaleControl,
    saleState: rawSaleState as SaleState,
    publicDisplayEligible: strictBoolField(raw, 'publicDisplayEligible'),
    sellable: strictBoolField(raw, 'sellable'),
    transactionReady: strictBoolField(raw, 'transactionReady'),
    departureReady: strictBoolField(raw, 'departureReady'),
    revision: rawRev,
    createdBy: optStr(raw, 'createdBy'),
    submittedBy: optStr(raw, 'submittedBy'),
    approvedBy: optStr(raw, 'approvedBy'),
    approvedAt: optStr(raw, 'approvedAt'),
    latestReviewEvent: decodeReviewEvent(raw.latestReviewEvent),
    cabinTypes: Array.isArray(raw.cabinTypes)
      ? raw.cabinTypes.filter(isRecord).map(c => ({
          cabinTypeId: str(c, 'cabinTypeId'),
          cabinTypeCode: str(c, 'cabinTypeCode'),
          cabinTypeName: str(c, 'cabinTypeName'),
          minOccupancy: num(c, 'minOccupancy', 1),
          maxOccupancy: num(c, 'maxOccupancy', 2),
          totalInventory: num(c, 'totalInventory'),
          roomPriceVnd: optNum(c, 'roomPriceVnd'),
          priceConfigured: Boolean(c.priceConfigured),
          frozen: Boolean(c.frozen),
        }))
      : [],
    ports: Array.isArray(raw.ports)
      ? raw.ports.filter(isRecord).map(p => ({
          id: str(p, 'id'),
          seq: num(p, 'seq'),
          portId: str(p, 'portId'),
          portCode: str(p, 'portCode'),
          countryCode: str(p, 'countryCode'),
          arrivalAt: str(p, 'arrivalAt'),
          departureAt: str(p, 'departureAt'),
          shipPortFeeVnd: num(p, 'shipPortFeeVnd'),
        }))
      : [],
    teams: Array.isArray(raw.teams)
      ? raw.teams.filter(isRecord).map(t => ({
          id: str(t, 'id'),
          teamRole: str(t, 'teamRole', 'SHIP_CREW') as TeamRole,
          supplierId: str(t, 'supplierId'),
          supplierTeamId: str(t, 'supplierTeamId'),
          contractId: str(t, 'contractId'),
          headcountInfo: num(t, 'headcountInfo'),
          billableDays: num(t, 'billableDays'),
          dayRateVnd: num(t, 'dayRateVnd'),
          totalCostVnd: num(t, 'totalCostVnd'),
          validFrom: optStr(t, 'validFrom'),
          validTo: optStr(t, 'validTo'),
          frozen: Boolean(t.frozen),
        }))
      : [],
    packages: Array.isArray(raw.packages) ? raw.packages.map(decodeServicePackage) : [],
    blockers: Array.isArray(raw.blockers)
      ? raw.blockers.filter(isRecord).map(b => ({
          entityId: optStr(b, 'entityId'),
          code: str(b, 'code'),
          message: str(b, 'message'),
        }))
      : [],
  }
}

function decodeStopDetail(raw: unknown): CruiseStopDetail {
  if (!isRecord(raw)) malformed('INVALID_STOP_DETAIL')
  return {
    id: str(raw, 'id'),
    seq: num(raw, 'seq'),
    portId: str(raw, 'portId'),
    portCode: str(raw, 'portCode'),
    countryCode: str(raw, 'countryCode'),
    arrivalAt: str(raw, 'arrivalAt'),
    earliestDisembarkAt: optStr(raw, 'earliestDisembarkAt'),
    allAboardDeadlineAt: optStr(raw, 'allAboardDeadlineAt'),
    departureAt: str(raw, 'departureAt'),
    shoreAccessApplicable: Boolean(raw.shoreAccessApplicable),
    portStayMinutes: num(raw, 'portStayMinutes'),
    shoreAvailableMinutes: optNum(raw, 'shoreAvailableMinutes'),
    shipPortFeeVnd: num(raw, 'shipPortFeeVnd'),
  }
}

export function decodeCruiseItinerary(raw: unknown): CruiseItineraryView {
  if (!isRecord(raw)) malformed('INVALID_ITINERARY')
  return {
    cruiseId: str(raw, 'cruiseId'),
    revision: num(raw, 'revision', 1),
    overallStatus: str(raw, 'overallStatus', 'UNKNOWN') as FeasibilityStatus,
    stops: Array.isArray(raw.stops) ? raw.stops.map(decodeStopDetail) : [],
    legs: Array.isArray(raw.legs)
      ? raw.legs.filter(isRecord).map(l => ({
          id: str(l, 'id'),
          seq: num(l, 'seq'),
          fromStopId: str(l, 'fromStopId'),
          toStopId: str(l, 'toStopId'),
          fromPortId: str(l, 'fromPortId'),
          fromPortCode: str(l, 'fromPortCode'),
          toPortId: str(l, 'toPortId'),
          toPortCode: str(l, 'toPortCode'),
          routeLegVersionId: optStr(l, 'routeLegVersionId'),
          confirmedDurationMinutesSnapshot: optNum(l, 'confirmedDurationMinutesSnapshot'),
          bufferMinutesSnapshot: optNum(l, 'bufferMinutesSnapshot'),
          requiredSailingMinutes: optNum(l, 'requiredSailingMinutes'),
          minimumTravelMinutes: optNum(l, 'minimumTravelMinutes'),
          recommendedTravelMinutes: optNum(l, 'recommendedTravelMinutes'),
          mandatoryBufferMinutes: optNum(l, 'mandatoryBufferMinutes'),
          optionalReserveMinutes: optNum(l, 'optionalReserveMinutes'),
          plannedDepartureAt: str(l, 'plannedDepartureAt'),
          plannedArrivalAt: optStr(l, 'plannedArrivalAt'),
          planningEarliestArrivalAt: optStr(l, 'planningEarliestArrivalAt'),
          earliestArrivalAt: optStr(l, 'earliestArrivalAt'),
          recommendedArrivalAt: optStr(l, 'recommendedArrivalAt'),
          confirmedDistanceNauticalMiles: optNum(l, 'confirmedDistanceNauticalMiles'),
          vesselMaxSpeedKnots: optNum(l, 'vesselMaxSpeedKnots'),
          vesselCruisingSpeedKnots: optNum(l, 'vesselCruisingSpeedKnots'),
          cruisingSpeedSource: optStr(l, 'cruisingSpeedSource'),
          requiredAverageSpeedKnots: optNum(l, 'requiredAverageSpeedKnots'),
          allocatedSailingMinutes: optNum(l, 'allocatedSailingMinutes'),
          slackMinutes: optNum(l, 'slackMinutes'),
          provenanceSnapshot: optStr(l, 'provenanceSnapshot'),
          status: normalizeFeasibilityStatus(l.status),
          issues: decodeIssues(l.issues),
        }))
      : [],
    issues: decodeIssues(raw.issues),
  }
}

export function decodeCruiseOffering(raw: unknown): CruiseOfferingView {
  if (!isRecord(raw)) malformed('INVALID_CRUISE_OFFERING')
  return {
    id: str(raw, 'id'),
    offeringId: str(raw, 'offeringId'),
    placementId: optStr(raw, 'placementId'),
    sourceKind: str(raw, 'sourceKind', 'COMMERCIAL'),
    supplierId: optStr(raw, 'supplierId'),
    contractId: optStr(raw, 'contractId'),
    rateId: optStr(raw, 'rateId'),
    menuId: optStr(raw, 'menuId'),
    offeringName: str(raw, 'offeringName'),
    pricePerPassengerVnd: num(raw, 'pricePerPassengerVnd'),
    commissionRate: num(raw, 'commissionRate'),
    coverageMode: (str(raw, 'coverageMode', 'FULL_VOYAGE') === 'SCHEDULED_WINDOWS'
      ? 'SCHEDULED_WINDOWS'
      : 'FULL_VOYAGE'),
    frozen: Boolean(raw.frozen),
  }
}

export function decodeOfferingWindow(raw: unknown): OfferingWindowView {
  if (!isRecord(raw)) malformed('INVALID_OFFERING_WINDOW')
  return {
    id: str(raw, 'id'),
    cruiseOfferingId: str(raw, 'cruiseOfferingId'),
    cruisePortId: optStr(raw, 'cruisePortId'),
    seq: num(raw, 'seq', 1),
    startsAt: str(raw, 'startsAt'),
    endsAt: str(raw, 'endsAt'),
    capacity: num(raw, 'capacity'),
  }
}

const VALID_COST_VERIFICATION_STATUSES = new Set<string>(['MISSING', 'UNVERIFIED', 'SUBMITTED', 'VERIFIED', 'RETURNED'])

export function decodeCruiseCost(raw: unknown): CruiseCostView {
  if (!isRecord(raw)) malformed('INVALID_CRUISE_COST')
  const rawVerStatus = optStr(raw, 'verificationStatus')
  const verificationStatus = rawVerStatus && VALID_COST_VERIFICATION_STATUSES.has(rawVerStatus)
    ? (rawVerStatus as CruiseCostVerificationStatus)
    : null
  const rawRev = optNum(raw, 'revision')
  const revision = rawRev !== null && Number.isSafeInteger(rawRev) && rawRev >= 0 ? rawRev : null
  return {
    id: str(raw, 'id'),
    costGroup: str(raw, 'costGroup', 'OPERATION') as CostGroup,
    costType: str(raw, 'costType', 'OTHER') as CostType,
    description: str(raw, 'description'),
    estimatedVnd: num(raw, 'estimatedVnd'),
    actualVnd: optNum(raw, 'actualVnd'),
    derivedSource: str(raw, 'derivedSource', 'MANUAL'),
    verificationStatus,
    revision,
    returnReason: optStr(raw, 'returnReason'),
    returnedAt: optStr(raw, 'returnedAt'),
    evidenceRef: optStr(raw, 'evidenceRef') ?? optStr(raw, 'submissionEvidenceRef'),
    verifiedAt: optStr(raw, 'verifiedAt'),
  }
}

function reqEconInt(
  obj: Record<string, unknown>,
  key: string,
  code: string,
  allowNegative = false,
): number {
  const v = obj[key]
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || (!allowNegative && v < 0)) {
    malformed(code)
  }
  return v
}

function optEconInt(
  obj: Record<string, unknown>,
  key: string,
  code: string,
  allowNegative = false,
): number | null {
  const v = obj[key]
  if (v === undefined || v === null) return null
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || (!allowNegative && v < 0)) {
    malformed(code)
  }
  return v
}

function reqEconMap(v: unknown, code: string): Record<string, number> {
  if (v === undefined || v === null) return {}
  if (!isRecord(v)) malformed(code)
  const out: Record<string, number> = {}
  for (const [k, val] of Object.entries(v)) {
    if (typeof val !== 'number' || !Number.isSafeInteger(val) || val < 0) {
      malformed(code)
    }
    out[k] = val
  }
  return out
}

function decodeScenario(raw: unknown): OccupancyScenario | null {
  if (raw === null || raw === undefined) return null
  if (!isRecord(raw)) malformed('INVALID_ECONOMICS_SCENARIO')
  const occ = raw.occupancyPercent
  if (typeof occ !== 'number' || !Number.isFinite(occ) || occ < 0 || occ > 100) {
    malformed('INVALID_ECONOMICS_OCCUPANCY')
  }
  const feasible = strictBoolField(raw, 'feasible')
  // BE CruiseEconomicsEngine intentionally returns null monetary fields on infeasible scenarios
  // (e.g. PASSENGERS_BELOW_MIN_OCCUPANCY, COST_INCOMPLETE); feasible scenarios remain strictly fail-closed.
  const moneyField = (field: string, code: string, allowNegative = false) =>
    feasible
      ? reqEconInt(raw, field, code, allowNegative)
      : optEconInt(raw, field, code, allowNegative)
  return {
    label: str(raw, 'label'),
    occupancyPercent: occ,
    passengers: reqEconInt(raw, 'passengers', 'INVALID_ECONOMICS_PASSENGERS'),
    feasible,
    roomAllocationByType: reqEconMap(raw.roomAllocationByType, 'INVALID_ECONOMICS_ROOM_ALLOC'),
    packageAllocation: reqEconMap(raw.packageAllocation, 'INVALID_ECONOMICS_PKG_ALLOC'),
    projectedRoomRevenueVnd: moneyField('projectedRoomRevenueVnd', 'INVALID_ECONOMICS_ROOM_REV'),
    projectedGrossPackageVnd: moneyField('projectedGrossPackageVnd', 'INVALID_ECONOMICS_PKG_REV'),
    projectedCommissionVnd: moneyField('projectedCommissionVnd', 'INVALID_ECONOMICS_COMMISSION'),
    projectedSupplierPayableVnd: moneyField('projectedSupplierPayableVnd', 'INVALID_ECONOMICS_SUPPLIER_PAYABLE'),
    projectedCompanyRevenueVnd: moneyField('projectedCompanyRevenueVnd', 'INVALID_ECONOMICS_COMPANY_REV'),
    totalCostVnd: moneyField('totalCostVnd', 'INVALID_ECONOMICS_TOTAL_COST'),
    projectedProfitVnd: moneyField('projectedProfitVnd', 'INVALID_ECONOMICS_PROFIT', true),
    infeasibilityReason: optStr(raw, 'infeasibilityReason'),
  }
}

function decodeBreakEven(raw: unknown): BreakEvenResult | null {
  if (raw === null || raw === undefined) return null
  if (!isRecord(raw)) malformed('INVALID_ECONOMICS_BREAKEVEN')
  return {
    basis: str(raw, 'basis'),
    targetProfitVnd: reqEconInt(raw, 'targetProfitVnd', 'INVALID_BREAKEVEN_TARGET_PROFIT', true),
    feasibilityStatus: str(raw, 'feasibilityStatus'),
    minimumPassengers: optEconInt(raw, 'minimumPassengers', 'INVALID_BREAKEVEN_MIN_PAX'),
    roomAllocationByType: reqEconMap(raw.roomAllocationByType, 'INVALID_BREAKEVEN_ROOM_ALLOC'),
    packageAllocation: reqEconMap(raw.packageAllocation, 'INVALID_BREAKEVEN_PKG_ALLOC'),
    projectedRoomRevenueVnd: optEconInt(raw, 'projectedRoomRevenueVnd', 'INVALID_BREAKEVEN_ROOM_REV'),
    projectedCommissionVnd: optEconInt(raw, 'projectedCommissionVnd', 'INVALID_BREAKEVEN_COMMISSION'),
    totalCostVnd: optEconInt(raw, 'totalCostVnd', 'INVALID_BREAKEVEN_TOTAL_COST'),
    projectedProfitVnd: optEconInt(raw, 'projectedProfitVnd', 'INVALID_BREAKEVEN_PROFIT', true),
    reason: optStr(raw, 'reason'),
  }
}

export function decodeEconomicsReport(raw: unknown): CruiseEconomicsReport {
  if (!isRecord(raw)) malformed('INVALID_ECONOMICS')
  const cruiseId = typeof raw.cruiseId === 'string' && raw.cruiseId.trim() ? raw.cruiseId.trim() : ''
  if (!cruiseId) malformed('INVALID_ECONOMICS_CRUISE_ID')
  if (raw.occupancyScenarios !== undefined && raw.occupancyScenarios !== null && !Array.isArray(raw.occupancyScenarios)) {
    malformed('INVALID_ECONOMICS_SCENARIOS')
  }
  const blockers = Array.isArray(raw.blockers) ? raw.blockers.filter((x): x is string => typeof x === 'string') : []
  const mgmtMissing = blockers.includes('MANAGEMENT_COST_MISSING')
  const opsMissing = blockers.includes('OPERATION_COST_MISSING')
  const managementCostVnd = mgmtMissing
    ? optEconInt(raw, 'managementCostVnd', 'INVALID_ECONOMICS_MGMT_COST')
    : reqEconInt(raw, 'managementCostVnd', 'INVALID_ECONOMICS_MGMT_COST')
  const operationCostVnd = opsMissing
    ? optEconInt(raw, 'operationCostVnd', 'INVALID_ECONOMICS_OPS_COST')
    : reqEconInt(raw, 'operationCostVnd', 'INVALID_ECONOMICS_OPS_COST')
  const totalCostVnd = managementCostVnd === null || operationCostVnd === null
    ? optEconInt(raw, 'totalCostVnd', 'INVALID_ECONOMICS_TOTAL_COST')
    : reqEconInt(raw, 'totalCostVnd', 'INVALID_ECONOMICS_TOTAL_COST')
  return {
    cruiseId,
    effectiveMaxPassengers: reqEconInt(raw, 'effectiveMaxPassengers', 'INVALID_ECONOMICS_MAX_PAX'),
    managementCostVnd,
    operationCostVnd,
    totalCostVnd,
    actualRevenueVnd: optEconInt(raw, 'actualRevenueVnd', 'INVALID_ECONOMICS_ACTUAL_REV'),
    actualCostVnd: optEconInt(raw, 'actualCostVnd', 'INVALID_ECONOMICS_ACTUAL_COST'),
    actualProfitVnd: optEconInt(raw, 'actualProfitVnd', 'INVALID_ECONOMICS_ACTUAL_PROFIT', true),
    statedScenario: decodeScenario(raw.statedScenario),
    occupancyScenarios: Array.isArray(raw.occupancyScenarios)
      ? raw.occupancyScenarios.map(decodeScenario).filter((x): x is OccupancyScenario => x !== null)
      : [],
    statedMixBreakEven: decodeBreakEven(raw.statedMixBreakEven),
    optimisticBreakEven: decodeBreakEven(raw.optimisticBreakEven),
    blockers,
  }
}

export function decodeReadiness(raw: unknown): CruiseReadiness {
  if (!isRecord(raw)) malformed('INVALID_READINESS')
  const rawSaleState = raw.saleState === undefined || raw.saleState === null
    ? 'NOT_YET_OPEN'
    : typeof raw.saleState === 'string' ? raw.saleState.trim() : ''
  if (!VALID_SALE_STATES.has(rawSaleState)) malformed('INVALID_READINESS_SALE_STATE')
  return {
    planningReady: strictBoolField(raw, 'planningReady'),
    approvalReady: strictBoolField(raw, 'approvalReady'),
    sellable: strictBoolField(raw, 'sellable'),
    publicDisplayEligible: strictBoolField(raw, 'publicDisplayEligible'),
    transactionReady: strictBoolField(raw, 'transactionReady'),
    departureReady: strictBoolField(raw, 'departureReady'),
    saleState: rawSaleState as SaleState,
    blockers: Array.isArray(raw.blockers)
      ? raw.blockers.filter(isRecord).map(b => ({
          entityId: optStr(b, 'entityId'),
          code: str(b, 'code'),
          message: str(b, 'message'),
        }))
      : [],
    checks: Array.isArray(raw.checks)
      ? raw.checks.filter(isRecord).map(c => ({
          group: str(c, 'group'),
          status: str(c, 'status'),
          blockerCount: num(c, 'blockerCount'),
          warningCount: num(c, 'warningCount'),
          unknownCount: num(c, 'unknownCount'),
        }))
      : [],
    issues: decodeIssues(raw.issues),
  }
}

// --- API Functions ---

export function listRouteLegs(params: {
  originPortId?: string
  destinationPortId?: string
  shipId?: string
  modelVersionId?: string
  onDate?: string
  status?: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
} = {}) {
  const query: Record<string, string | undefined> = {}
  if (params.originPortId) query.originPortId = params.originPortId
  if (params.destinationPortId) query.destinationPortId = params.destinationPortId
  if (params.shipId) query.shipId = params.shipId
  if (params.modelVersionId) query.modelVersionId = params.modelVersionId
  if (params.onDate) query.onDate = params.onDate
  if (params.status) query.status = params.status
  return cleanCoreRequest({
    method: 'GET',
    path: '/route-legs',
    auth: 'required',
    query,
    signal: params.signal,
    decode: raw => {
      if (!Array.isArray(raw)) malformed('INVALID_ROUTE_LEG_LIST')
      return raw.map(decodeRouteLeg)
    },
    fetchImpl: params.fetchImpl,
  })
}

export function createRouteLeg(params: {
  originPortId: string
  destinationPortId: string
  shipModelVersionId?: string | null
  shipId?: string | null
  confirmedTravelMinutes: number
  planningBufferMinutes: number
  bufferClassification?: RouteLegBufferClassification
  optionalReserveMinutes?: number | null
  distanceNauticalMiles?: number | null
  effectiveFrom: string
  effectiveTo: string
  status?: 'DRAFT' | 'CONFIRMED'
  sourceReference: string
  confirmedByExternal: string
  confirmedAt: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const effectiveFrom = params.effectiveFrom?.trim() ?? ''
  const effectiveTo = params.effectiveTo?.trim() ?? ''
  const sourceReference = params.sourceReference?.trim() ?? ''
  const confirmedByExternal = params.confirmedByExternal?.trim() ?? ''
  const confirmedAt = params.confirmedAt?.trim() ?? ''

  if (!effectiveFrom || !effectiveTo) {
    throw new CleanCoreApiError({
      message: 'Vui lòng nhập đầy đủ ngày bắt đầu và ngày kết thúc hiệu lực của chặng.',
      status: 400,
      kind: 'config',
      code: 'ROUTE_LEG_EFFECTIVE_DATES_REQUIRED',
    })
  }
  if (effectiveTo < effectiveFrom) {
    throw new CleanCoreApiError({
      message: 'Ngày kết thúc hiệu lực không được trước ngày bắt đầu hiệu lực.',
      status: 400,
      kind: 'config',
      code: 'ROUTE_LEG_EFFECTIVE_DATES_INVALID',
    })
  }
  if (!confirmedAt || Number.isNaN(Date.parse(confirmedAt))) {
    throw new CleanCoreApiError({
      message: 'Vui lòng nhập thời điểm xác nhận thực tế hợp lệ (không được để trống).',
      status: 400,
      kind: 'config',
      code: 'ROUTE_LEG_CONFIRMED_AT_REQUIRED',
    })
  }
  if (!sourceReference) {
    throw new CleanCoreApiError({
      message: 'Vui lòng nhập tài liệu hoặc nguồn xác nhận của chặng.',
      status: 400,
      kind: 'config',
      code: 'ROUTE_LEG_SOURCE_REFERENCE_REQUIRED',
    })
  }
  if (!confirmedByExternal) {
    throw new CleanCoreApiError({
      message: 'Vui lòng nhập đơn vị xác nhận bên ngoài của chặng.',
      status: 400,
      kind: 'config',
      code: 'ROUTE_LEG_CONFIRMED_BY_REQUIRED',
    })
  }

  const targetStatus: 'DRAFT' | 'CONFIRMED' = params.status === 'DRAFT' ? 'DRAFT' : 'CONFIRMED'
  const bufferClassification: RouteLegBufferClassification =
    params.bufferClassification === 'MANDATORY' ? 'MANDATORY' : 'OPTIONAL'
  return cleanCoreRequest({
    method: 'POST',
    path: '/route-legs',
    auth: 'required',
    body: {
      originPortId: params.originPortId,
      destinationPortId: params.destinationPortId,
      shipModelVersionId: params.shipModelVersionId || null,
      shipId: params.shipId || null,
      confirmedTravelMinutes: params.confirmedTravelMinutes,
      planningBufferMinutes: params.planningBufferMinutes,
      bufferClassification,
      optionalReserveMinutes:
        params.optionalReserveMinutes !== undefined && params.optionalReserveMinutes !== null
          ? params.optionalReserveMinutes
          : null,
      distanceNauticalMiles: params.distanceNauticalMiles ?? null,
      effectiveFrom,
      effectiveTo,
      status: targetStatus,
      sourceReference,
      confirmedByExternal,
      confirmedAt,
    },
    signal: params.signal,
    decode: decodeRouteLeg,
    fetchImpl: params.fetchImpl,
  })
}

export function retireRouteLeg(params: { id: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/route-legs/${params.id}/retire`,
    auth: 'required',
    signal: params.signal,
    decode: decodeRouteLeg,
    fetchImpl: params.fetchImpl,
  })
}

export function getPortDetail(params: { portId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/ports/${params.portId}`,
    auth: 'required',
    signal: params.signal,
    decode: decodePortDetail,
    fetchImpl: params.fetchImpl,
  })
}

export function listCruiseTemplates(
  params: { status?: string; q?: string; signal?: AbortSignal; fetchImpl?: typeof fetch } = {},
) {
  const query: Record<string, string | undefined> = {}
  if (params.status && params.status !== 'ALL') query.status = params.status
  if (params.q && params.q.trim()) query.q = params.q.trim()
  return cleanCoreRequest({
    method: 'GET',
    path: '/cruise-templates',
    auth: 'required',
    query,
    signal: params.signal,
    decode: raw => (Array.isArray(raw) ? raw.map(decodeTemplateSummary) : []),
    fetchImpl: params.fetchImpl,
  })
}

export function createCruiseTemplate(params: {
  code: string
  name: string
  durationDays: number
  standardRegulationIds?: readonly string[]
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: '/cruise-templates',
    auth: 'required',
    body: {
      code: params.code.trim().toUpperCase(),
      name: params.name.trim(),
      durationDays: params.durationDays,
      itinerarySnapshot: [],
      standardRegulationIds: params.standardRegulationIds ?? [],
    },
    signal: params.signal,
    decode: decodeTemplateSummary,
    fetchImpl: params.fetchImpl,
  })
}

export function listTemplateVersions(params: { templateId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/cruise-templates/${params.templateId}/versions`,
    auth: 'required',
    signal: params.signal,
    decode: raw => (Array.isArray(raw) ? raw.map(decodeTemplateVersion) : []),
    fetchImpl: params.fetchImpl,
  })
}

export function createTemplateVersion(params: {
  templateId: string
  durationDays: number
  durationNights: number
  stops: readonly TemplateStopSpec[]
  legs: readonly TemplateLegSpec[]
  standardRegulationIds?: readonly string[]
  sourceReference?: string | null
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruise-templates/${params.templateId}/versions`,
    auth: 'required',
    body: {
      durationDays: params.durationDays,
      durationNights: params.durationNights,
      stops: params.stops,
      legs: params.legs,
      standardRegulationIds: params.standardRegulationIds ?? [],
      sourceReference: params.sourceReference?.trim() || null,
    },
    signal: params.signal,
    decode: decodeTemplateVersion,
    fetchImpl: params.fetchImpl,
  })
}

export function previewTemplateMaterialize(params: {
  templateId: string
  templateVersionId: string
  shipId: string
  departureAt: string
  scopeCountry: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruise-templates/${params.templateId}/materialize-preview`,
    auth: 'required',
    body: {
      templateVersionId: params.templateVersionId,
      shipId: params.shipId,
      departureAt: params.departureAt,
      scopeCountry: params.scopeCountry.trim().toUpperCase(),
    },
    signal: params.signal,
    decode: decodeMaterializePreview,
    fetchImpl: params.fetchImpl,
  })
}

export function listCruises(params: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {}) {
  return cleanCoreRequest({
    method: 'GET',
    path: '/cruises',
    auth: 'required',
    signal: params.signal,
    decode: raw => {
      if (!Array.isArray(raw)) malformed('INVALID_CRUISE_LIST')
      return raw.map(decodeCruiseDetail)
    },
    fetchImpl: params.fetchImpl,
  })
}

export function getCruiseDetail(params: { cruiseId: string; verifyTeams?: boolean; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/cruises/${params.cruiseId}`,
    auth: 'required',
    signal: params.signal,
    decode: raw => {
      if (params.verifyTeams && (!isRecord(raw) || raw.id !== params.cruiseId
        || !Array.isArray(raw.teams) || !raw.teams.every(t => isRecord(t)
          && (t.teamRole === 'SHIP_CREW' || t.teamRole === 'HOUSEKEEPING_CREW')
          && optStr(t, 'supplierTeamId') && optStr(t, 'contractId'))
        || new Set(raw.teams.map(t => t.teamRole)).size !== raw.teams.length)) malformed('INVALID_TEAM_READBACK')
      return decodeCruiseDetail(raw)
    },
    fetchImpl: params.fetchImpl,
  })
}

export function createCruise(params: {
  code: string
  title: string
  shipId: string
  templateId: string
  templateVersionId: string
  departureAt: string
  returnAt: string
  saleOpenAt: string
  saleCloseAt: string
  scopeCountry: string
  maxPassengers: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: '/cruises',
    auth: 'required',
    body: {
      code: params.code.trim().toUpperCase(),
      title: params.title.trim(),
      shipId: params.shipId,
      templateId: params.templateId,
      templateVersionId: params.templateVersionId,
      departureAt: params.departureAt,
      returnAt: params.returnAt,
      saleOpenAt: params.saleOpenAt,
      saleCloseAt: params.saleCloseAt,
      scopeCountry: params.scopeCountry.trim().toUpperCase(),
      maxPassengers: params.maxPassengers,
    },
    signal: params.signal,
    decode: decodeCruiseDetail,
    fetchImpl: params.fetchImpl,
  })
}

// --- Itinerary (PL-06 / PL-07) ---

export function getCruiseItinerary(params: { cruiseId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/cruises/${params.cruiseId}/itinerary`,
    auth: 'required',
    signal: params.signal,
    decode: decodeCruiseItinerary,
    fetchImpl: params.fetchImpl,
  })
}

export function previewInsertStop(params: {
  cruiseId: string
  revision: number
  afterStopId: string
  beforeStopId: string
  candidatePortId: string
  requestedStayMinutes: number
  routeABId?: string | null
  routeBCId?: string | null
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/itinerary/insert-stop-preview`,
    auth: 'required',
    body: {
      revision: params.revision,
      afterStopId: params.afterStopId,
      beforeStopId: params.beforeStopId,
      candidatePortId: params.candidatePortId,
      requestedStayMinutes: params.requestedStayMinutes,
      routeABId: params.routeABId || null,
      routeBCId: params.routeBCId || null,
    },
    signal: params.signal,
    decode: (raw): InsertStopPreviewResponse => {
      if (!isRecord(raw)) malformed('INVALID_INSERT_STOP_PREVIEW')
      return {
        cruiseId: str(raw, 'cruiseId'),
        revision: num(raw, 'revision'),
        afterStopId: str(raw, 'afterStopId'),
        beforeStopId: str(raw, 'beforeStopId'),
        candidatePortId: str(raw, 'candidatePortId'),
        options: Array.isArray(raw.options)
          ? raw.options.filter(isRecord).map(o => {
              const status = typeof o.status === 'string'
                ? normalizeFeasibilityStatus(o.status)
                : (o.feasible === true ? 'FEASIBLE' : 'BLOCKED')
              return {
                mode: str(o, 'mode'),
                status,
                feasible: status === 'FEASIBLE' || o.feasible === true,
                candidateEarliestArrivalAt: optStr(o, 'candidateEarliestArrivalAt'),
                candidateLatestDepartureAt: optStr(o, 'candidateLatestDepartureAt'),
                maxStayMinutes: optNum(o, 'maxStayMinutes'),
                requestedStayMinutes: num(o, 'requestedStayMinutes'),
                remainingSlackMinutes: optNum(o, 'remainingSlackMinutes'),
                downstreamShiftMinutes: optNum(o, 'downstreamShiftMinutes'),
                shiftedCruiseReturnAt: optStr(o, 'shiftedCruiseReturnAt'),
                issues: decodeIssues(o.issues),
              }
            })
          : [],
      }
    },
    fetchImpl: params.fetchImpl,
  })
}

export function buildDraftLegsPreviewPayload(input: DraftLegsPreviewRequest): {
  shipId: string
  cruiseId?: string
  stops: readonly DraftLegPreviewStopInput[]
  legs?: readonly DraftLegPreviewPinInput[]
} {
  const shipId = input.shipId.trim()
  if (!shipId) {
    throw new CleanCoreApiError({
      message: 'Cần chọn tàu trước khi xem trước thời gian di chuyển.',
      status: 400,
      kind: 'config',
      code: 'PREVIEW_SHIP_REQUIRED',
    })
  }
  const orderedStops = [...input.stops]
    .sort((a, b) => a.seq - b.seq)
    .map(stop => ({
      seq: stop.seq,
      portId: stop.portId.trim(),
      arrivalAt: stop.arrivalAt && stop.arrivalAt.trim() ? stop.arrivalAt.trim() : null,
      departureAt: stop.departureAt && stop.departureAt.trim() ? stop.departureAt.trim() : null,
    }))

  if (orderedStops.length < 2) {
    throw new CleanCoreApiError({
      message: 'Cần ít nhất hai cảng dừng để xem trước thời gian chặng.',
      status: 400,
      kind: 'config',
      code: 'PREVIEW_MIN_STOPS_REQUIRED',
    })
  }

  for (let i = 0; i < orderedStops.length; i += 1) {
    if (!orderedStops[i].portId) {
      throw new CleanCoreApiError({
        message: 'Mọi điểm dừng trong chuỗi xem trước phải chọn cảng hợp lệ.',
        status: 400,
        kind: 'config',
        code: 'PREVIEW_STOP_PORT_REQUIRED',
      })
    }
    if (i < orderedStops.length - 1 && !orderedStops[i].departureAt) {
      throw new CleanCoreApiError({
        message: 'Mọi điểm dừng trừ điểm cuối phải có giờ rời cảng trước khi xem trước.',
        status: 400,
        kind: 'config',
        code: 'PREVIEW_DEPARTURE_REQUIRED',
      })
    }
  }

  const validPairs = new Set<string>()
  for (let i = 0; i < orderedStops.length - 1; i += 1) {
    validPairs.add(`${orderedStops[i].seq}->${orderedStops[i + 1].seq}`)
  }

  const pinnedLegs: DraftLegPreviewPinInput[] = []
  if (input.legs && input.legs.length > 0) {
    const seenPairs = new Set<string>()
    const seenSeqs = new Set<number>()
    for (const leg of input.legs) {
      const routeLegVersionId = leg.routeLegVersionId?.trim() ?? ''
      if (!routeLegVersionId) continue
      const pairKey = `${leg.fromStopSeq}->${leg.toStopSeq}`
      if (!validPairs.has(pairKey) || seenPairs.has(pairKey) || seenSeqs.has(leg.seq)) {
        continue
      }
      seenPairs.add(pairKey)
      seenSeqs.add(leg.seq)
      pinnedLegs.push({
        seq: leg.seq,
        fromStopSeq: leg.fromStopSeq,
        toStopSeq: leg.toStopSeq,
        routeLegVersionId,
      })
    }
  }

  const cruiseId = input.cruiseId?.trim()
  return {
    shipId,
    ...(cruiseId ? { cruiseId } : {}),
    stops: orderedStops,
    ...(pinnedLegs.length > 0 ? { legs: pinnedLegs } : {}),
  }
}

/**
 * SC-FE-R1 Draft itinerary leg preview (POST /api/itinerary/legs/preview).
 * Works with or without cruiseId; never calls /api/route-legs/estimate.
 */
export async function previewDraftLegs(params: {
  request: DraftLegsPreviewRequest
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const payload = buildDraftLegsPreviewPayload(params.request)
  return cleanCoreRequest({
    method: 'POST',
    path: '/itinerary/legs/preview',
    auth: 'required',
    body: payload,
    signal: params.signal,
    decode: decodeDraftLegsPreview,
    fetchImpl: params.fetchImpl,
  })
}

export function previewItineraryMutation(params: {
  cruiseId: string
  body: ItineraryMutationRequest
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/itinerary/preview`,
    auth: 'required',
    body: params.body,
    signal: params.signal,
    decode: (raw): ItineraryPreviewResponse => {
      if (!isRecord(raw)) malformed('INVALID_ITINERARY_PREVIEW')
      return {
        cruiseId: str(raw, 'cruiseId'),
        currentRevision: num(raw, 'currentRevision'),
        candidateFingerprint: str(raw, 'candidateFingerprint'),
        overallStatus: str(raw, 'overallStatus', 'UNKNOWN') as FeasibilityStatus,
        beforePortFeeVnd: num(raw, 'beforePortFeeVnd'),
        afterPortFeeVnd: num(raw, 'afterPortFeeVnd'),
        beforeBillableDays: num(raw, 'beforeBillableDays'),
        afterBillableDays: num(raw, 'afterBillableDays'),
        teamCostDeltaVnd: num(raw, 'teamCostDeltaVnd'),
        weatherReviewsInvalidated: num(raw, 'weatherReviewsInvalidated'),
        candidateStops: Array.isArray(raw.candidateStops) ? raw.candidateStops.map(decodeStopDetail) : [],
        candidateLegs: Array.isArray(raw.candidateLegs) ? raw.candidateLegs.map(decodeMaterializedLeg) : [],
        affectedEntities: Array.isArray(raw.affectedEntities)
          ? raw.affectedEntities.filter(isRecord).map(e => ({
              entityType: str(e, 'entityType'),
              entityId: optStr(e, 'entityId'),
              impactKind: str(e, 'impactKind'),
              detail: str(e, 'detail'),
            }))
          : [],
        issues: decodeIssues(raw.issues),
      }
    },
    fetchImpl: params.fetchImpl,
  })
}

/**
 * Canonical V28 itinerary commit uses PUT /api/cruises/{id}/itinerary (NOT /commit).
 */
export function commitItineraryMutation(params: {
  cruiseId: string
  body: ItineraryMutationRequest
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'PUT',
    path: `/cruises/${params.cruiseId}/itinerary`,
    auth: 'required',
    body: params.body,
    signal: params.signal,
    decode: decodeCruiseItinerary,
    fetchImpl: params.fetchImpl,
  })
}

// --- Assignments & Teams (PL-08) ---

export function listCruiseAssignments(params: { cruiseId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/cruises/${params.cruiseId}/assignments`,
    auth: 'required',
    signal: params.signal,
    decode: raw =>
      Array.isArray(raw)
        ? raw.filter(isRecord).map(a => ({
            id: str(a, 'id'),
            cruiseId: str(a, 'cruiseId'),
            managerUserId: str(a, 'managerUserId'),
            managerUsername: optStr(a, 'managerUsername'),
            assignmentType: str(a, 'assignmentType'),
            assignedBy: optStr(a, 'assignedBy'),
            assignedAt: str(a, 'assignedAt'),
            active: Boolean(a.active),
          }))
        : ([] as readonly CruiseManagerView[]),
    fetchImpl: params.fetchImpl,
  })
}

export function assignCruiseManager(params: {
  cruiseId: string
  managerUserId: string
  assignmentType: string
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'PUT',
    path: `/cruises/${params.cruiseId}/manager`,
    auth: 'required',
    headers: formatIfMatchRevision(params.revision),
    body: { managerUserId: params.managerUserId, assignmentType: params.assignmentType },
    signal: params.signal,
    decode: raw => {
      if (!isRecord(raw)) malformed('INVALID_ASSIGNMENT_RESPONSE')
      const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : ''
      const managerUserId = typeof raw.managerUserId === 'string' && raw.managerUserId.trim() ? raw.managerUserId.trim() : ''
      const assignmentType = typeof raw.assignmentType === 'string' && raw.assignmentType.trim() ? raw.assignmentType.trim() : ''
      if (!id || !managerUserId || !assignmentType || typeof raw.active !== 'boolean') {
        malformed('INVALID_ASSIGNMENT_RESPONSE')
      }
      return {
        id,
        cruiseId: str(raw, 'cruiseId', params.cruiseId),
        managerUserId,
        managerUsername: optStr(raw, 'managerUsername'),
        assignmentType,
        active: raw.active,
        assignedBy: optStr(raw, 'assignedBy'),
        assignedAt: optStr(raw, 'assignedAt'),
        revokedAt: optStr(raw, 'revokedAt'),
      } as CruiseManagerView
    },
    fetchImpl: params.fetchImpl,
  })
}

export async function assignCruiseTeam(params: {
  cruiseId: string
  team: { teamRole: TeamRole; supplierTeamId: string; contractId: string }
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<{ team: CruiseTeamView; cruiseRevision: number | null }> {
  const { data, meta } = await cleanCoreRequestWithMeta({
    method: 'PUT',
    path: `/cruises/${params.cruiseId}/teams`,
    auth: 'required',
    headers: formatIfMatchRevision(params.revision),
    body: params.team,
    signal: params.signal,
    decode: (raw): CruiseTeamView => {
      if (!isRecord(raw) || raw.teamRole !== params.team.teamRole || raw.supplierTeamId !== params.team.supplierTeamId
        || raw.contractId !== params.team.contractId) malformed('INVALID_CRUISE_TEAM')
      return {
        id: str(raw, 'id'),
        teamRole: str(raw, 'teamRole') as TeamRole,
        supplierId: str(raw, 'supplierId'),
        supplierTeamId: str(raw, 'supplierTeamId'),
        contractId: str(raw, 'contractId'),
        headcountInfo: num(raw, 'headcountInfo'),
        billableDays: num(raw, 'billableDays'),
        dayRateVnd: num(raw, 'dayRateVnd'),
        totalCostVnd: num(raw, 'totalCostVnd'),
        validFrom: str(raw, 'validFrom'),
        validTo: str(raw, 'validTo'),
        frozen: raw.frozen === true,
      }
    },
    fetchImpl: params.fetchImpl,
  })
  return { team: data, cruiseRevision: meta.cruiseRevision }
}

/**
 * BE-G4-13 (PR #157–158): Atomic batch crew team assignment (1–2 distinct roles in one transaction).
 * PUT /api/cruises/{id}/teams/batch accepts CruiseTeamInput[] and returns CruiseTeamView[].
 */
export async function assignCruiseTeamsBatch(params: {
  cruiseId: string
  teams: readonly TeamSelection[]
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<{ teams: CruiseTeamView[]; cruiseRevision: number | null }> {
  const { data, meta } = await cleanCoreRequestWithMeta({
    method: 'PUT',
    path: `/cruises/${params.cruiseId}/teams/batch`,
    auth: 'required',
    headers: formatIfMatchRevision(params.revision),
    body: params.teams,
    signal: params.signal,
    decode: (raw): CruiseTeamView[] => {
      if (!Array.isArray(raw)) malformed('INVALID_CRUISE_TEAMS_BATCH')
      return raw.map(item => {
        if (!isRecord(item)) malformed('INVALID_CRUISE_TEAM')
        return {
          id: str(item, 'id'),
          teamRole: str(item, 'teamRole') as TeamRole,
          supplierId: str(item, 'supplierId'),
          supplierTeamId: str(item, 'supplierTeamId'),
          contractId: str(item, 'contractId'),
          headcountInfo: num(item, 'headcountInfo'),
          billableDays: num(item, 'billableDays'),
          dayRateVnd: num(item, 'dayRateVnd'),
          totalCostVnd: num(item, 'totalCostVnd'),
          validFrom: str(item, 'validFrom'),
          validTo: str(item, 'validTo'),
          frozen: item.frozen === true,
        }
      })
    },
    fetchImpl: params.fetchImpl,
  })
  return { teams: data, cruiseRevision: meta.cruiseRevision }
}

/**
 * BE PUT /api/cruises/{id}/teams accepts a single CruiseTeamInput per request and returns CruiseTeamView
 * alongside X-Cruise-Revision. Assigns each selected team sequentially, threading the updated revision.
 */
export type TeamSelection = Pick<CruiseTeamView, 'teamRole' | 'supplierTeamId' | 'contractId'>

export function pendingCruiseTeams(requested: readonly TeamSelection[], saved: readonly TeamSelection[]) {
  return requested.filter(t => !saved.some(s => s.teamRole === t.teamRole
    && s.supplierTeamId === t.supplierTeamId && s.contractId === t.contractId))
}

export function teamCostsMatch(teams: readonly CruiseTeamView[], costs: readonly CruiseCostView[]) {
  const derived = costs.filter(c => c.derivedSource.startsWith('TEAM:'))
  return derived.length === teams.length && teams.every(t => {
    const rows = derived.filter(c => c.derivedSource === 'TEAM:' + t.teamRole)
    return rows.length === 1 && rows[0].costGroup === 'MANAGEMENT'
      && t.totalCostVnd > 0 && rows[0].estimatedVnd === t.totalCostVnd
  })
}

export async function replaceCruiseTeams(params: {
  cruiseId: string
  teams: readonly TeamSelection[]
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<{ teams: CruiseTeamView[]; cruiseRevision: number }> {
  let currentRev = params.revision
  const saved: CruiseTeamView[] = []
  for (let i = 0; i < params.teams.length; i += 1) {
    const { team, cruiseRevision } = await assignCruiseTeam({
      cruiseId: params.cruiseId,
      team: params.teams[i],
      revision: currentRev,
      signal: params.signal,
      fetchImpl: params.fetchImpl,
    })
    saved.push(team)
    if (cruiseRevision !== null && cruiseRevision > currentRev) {
      currentRev = cruiseRevision
    } else {
      const refreshed = await getCruiseDetail({
        verifyTeams: true,
        cruiseId: params.cruiseId,
        signal: params.signal,
        fetchImpl: params.fetchImpl,
      })
      if (refreshed.id !== params.cruiseId || refreshed.revision <= currentRev
        || pendingCruiseTeams(params.teams.slice(0, i + 1), refreshed.teams).length) {
        malformed('TEAM_READBACK_MISMATCH')
      }
      currentRev = refreshed.revision
    }
  }
  return { teams: saved, cruiseRevision: currentRev }
}

// --- Program Offerings, Windows & Discovery (PL-09) ---

export function listCruiseOfferings(params: { cruiseId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/cruises/${params.cruiseId}/offerings`,
    auth: 'required',
    signal: params.signal,
    decode: raw => (Array.isArray(raw) ? raw.map(decodeCruiseOffering) : []),
    fetchImpl: params.fetchImpl,
  })
}

export function addCruiseOffering(params: {
  cruiseId: string
  offeringId: string
  placementId?: string | null
  rateId?: string | null
  menuId?: string | null
  coverageMode: CoverageMode
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/offerings`,
    auth: 'required',
    headers: formatIfMatchRevision(params.revision),
    body: {
      offeringId: params.offeringId,
      placementId: params.placementId || null,
      rateId: params.rateId || null,
      menuId: params.menuId || null,
      coverageMode: params.coverageMode,
    },
    signal: params.signal,
    decode: decodeCruiseOffering,
    fetchImpl: params.fetchImpl,
  })
}

export function patchCruiseOffering(params: {
  cruiseId: string
  cruiseOfferingId: string
  placementId?: string | null
  rateId?: string | null
  menuId?: string | null
  clearMenu?: boolean
  coverageMode?: CoverageMode
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'PATCH',
    path: `/cruises/${params.cruiseId}/offerings/${params.cruiseOfferingId}`,
    auth: 'required',
    headers: formatIfMatchRevision(params.revision),
    body: {
      ...(params.placementId !== undefined ? { placementId: params.placementId } : {}),
      ...(params.rateId !== undefined ? { rateId: params.rateId } : {}),
      ...(params.menuId !== undefined ? { menuId: params.menuId } : {}),
      ...(params.clearMenu ? { clearMenu: true } : {}),
      ...(params.coverageMode ? { coverageMode: params.coverageMode } : {}),
    },
    signal: params.signal,
    decode: decodeCruiseOffering,
    fetchImpl: params.fetchImpl,
  })
}

export function deleteCruiseOffering(params: {
  cruiseId: string
  cruiseOfferingId: string
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'DELETE',
    path: `/cruises/${params.cruiseId}/offerings/${params.cruiseOfferingId}`,
    auth: 'required',
    headers: formatIfMatchRevision(params.revision),
    signal: params.signal,
    decode: () => undefined,
    fetchImpl: params.fetchImpl,
  })
}

export function listCruiseWindows(params: { cruiseId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/cruises/${params.cruiseId}/windows`,
    auth: 'required',
    signal: params.signal,
    decode: raw => (Array.isArray(raw) ? raw.map(decodeOfferingWindow) : []),
    fetchImpl: params.fetchImpl,
  })
}

export function listStopEligibleActivities(params: {
  cruiseId: string
  stopId: string
  proposedStartAt?: string
  requestedHeadcount?: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const query: Record<string, string | number | undefined> = {}
  if (params.proposedStartAt) query.proposedStartAt = params.proposedStartAt
  if (params.requestedHeadcount !== undefined) query.requestedHeadcount = params.requestedHeadcount
  return cleanCoreRequest({
    method: 'GET',
    path: `/cruises/${params.cruiseId}/stops/${params.stopId}/eligible-activities`,
    auth: 'required',
    query,
    signal: params.signal,
    decode: (raw): EligibleActivitiesResponse => {
      if (!isRecord(raw)) malformed('INVALID_ELIGIBLE_ACTIVITIES')
      return {
        cruiseId: str(raw, 'cruiseId'),
        stopId: str(raw, 'stopId'),
        portId: str(raw, 'portId'),
        portStayMinutes: num(raw, 'portStayMinutes'),
        shoreAvailableMinutes: optNum(raw, 'shoreAvailableMinutes'),
        earliestDisembarkAt: optStr(raw, 'earliestDisembarkAt'),
        allAboardDeadlineAt: optStr(raw, 'allAboardDeadlineAt'),
        activities: Array.isArray(raw.activities)
          ? raw.activities.filter(isRecord).map(a => ({
              offeringId: str(a, 'offeringId'),
              offeringCode: str(a, 'offeringCode'),
              offeringName: str(a, 'offeringName'),
              supplierId: str(a, 'supplierId'),
              placementId: optStr(a, 'placementId'),
              destinationId: optStr(a, 'destinationId'),
              destinationPortId: optStr(a, 'destinationPortId'),
              candidateRateId: optStr(a, 'candidateRateId'),
              status: str(a, 'status', 'UNKNOWN') as FeasibilityStatus,
              requiredTourMinutes: optNum(a, 'requiredTourMinutes'),
              earliestStartAt: optStr(a, 'earliestStartAt'),
              latestStartAt: optStr(a, 'latestStartAt'),
              feasibleIntervalStart: optStr(a, 'feasibleIntervalStart'),
              feasibleIntervalEnd: optStr(a, 'feasibleIntervalEnd'),
              slackMinutes: optNum(a, 'slackMinutes'),
              confirmedCapacity: optNum(a, 'confirmedCapacity'),
              issues: decodeIssues(a.issues),
            }))
          : [],
      }
    },
    fetchImpl: params.fetchImpl,
  })
}

export function previewOfferingWindow(params: {
  cruiseId: string
  cruiseOfferingId: string
  cruisePortId?: string | null
  startsAt: string
  endsAt: string
  capacity: number
  excludeWindowId?: string | null
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/offering-window-preview`,
    auth: 'required',
    body: {
      cruiseOfferingId: params.cruiseOfferingId,
      cruisePortId: params.cruisePortId || null,
      startsAt: params.startsAt,
      endsAt: params.endsAt,
      capacity: params.capacity,
      ...(params.excludeWindowId ? { excludeWindowId: params.excludeWindowId } : {}),
    },
    signal: params.signal,
    decode: (raw): OfferingWindowPreviewResponse => {
      if (!isRecord(raw)) malformed('INVALID_WINDOW_PREVIEW')
      return {
        cruiseId: str(raw, 'cruiseId'),
        cruiseOfferingId: str(raw, 'cruiseOfferingId'),
        status: str(raw, 'status', 'UNKNOWN') as FeasibilityStatus,
        issues: decodeIssues(raw.issues),
      }
    },
    fetchImpl: params.fetchImpl,
  })
}

export function createOfferingWindow(params: {
  cruiseId: string
  cruiseOfferingId: string
  cruisePortId?: string | null
  seq: number
  startsAt: string
  endsAt: string
  capacity: number
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/offerings/${params.cruiseOfferingId}/windows`,
    auth: 'required',
    headers: formatIfMatchRevision(params.revision),
    body: {
      cruisePortId: params.cruisePortId || null,
      seq: params.seq,
      startsAt: params.startsAt,
      endsAt: params.endsAt,
      capacity: params.capacity,
    },
    signal: params.signal,
    decode: decodeOfferingWindow,
    fetchImpl: params.fetchImpl,
  })
}

export function patchOfferingWindow(params: {
  cruiseId: string
  windowId: string
  cruisePortId?: string | null
  clearCruisePort?: boolean
  seq?: number
  startsAt?: string
  endsAt?: string
  capacity?: number
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'PATCH',
    path: `/cruises/${params.cruiseId}/windows/${params.windowId}`,
    auth: 'required',
    headers: formatIfMatchRevision(params.revision),
    body: {
      ...(params.cruisePortId !== undefined ? { cruisePortId: params.cruisePortId } : {}),
      ...(params.clearCruisePort ? { clearCruisePort: true } : {}),
      ...(params.seq !== undefined ? { seq: params.seq } : {}),
      ...(params.startsAt ? { startsAt: params.startsAt } : {}),
      ...(params.endsAt ? { endsAt: params.endsAt } : {}),
      ...(params.capacity !== undefined ? { capacity: params.capacity } : {}),
    },
    signal: params.signal,
    decode: decodeOfferingWindow,
    fetchImpl: params.fetchImpl,
  })
}

export function deleteOfferingWindow(params: {
  cruiseId: string
  windowId: string
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'DELETE',
    path: `/cruises/${params.cruiseId}/windows/${params.windowId}`,
    auth: 'required',
    headers: formatIfMatchRevision(params.revision),
    signal: params.signal,
    decode: () => undefined,
    fetchImpl: params.fetchImpl,
  })
}

// --- Weather (PL-10) ---

export function listWeatherReferences(params: { cruiseId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/cruises/${params.cruiseId}/weather-references`,
    auth: 'required',
    signal: params.signal,
    decode: raw =>
      Array.isArray(raw)
        ? raw.filter(isRecord).map(w => ({
            id: str(w, 'id'),
            cruiseId: str(w, 'cruiseId'),
            cruisePortId: optStr(w, 'cruisePortId'),
            cruiseLegId: optStr(w, 'cruiseLegId'),
            providerSource: str(w, 'providerSource'),
            locationLabel: str(w, 'locationLabel'),
            latitude: optNum(w, 'latitude'),
            longitude: optNum(w, 'longitude'),
            forecastValidAt: optStr(w, 'forecastValidAt'),
            forecastIssuedAt: optStr(w, 'forecastIssuedAt'),
            fetchedAt: optStr(w, 'fetchedAt'),
            values: isRecord(w.values) ? w.values : {},
            units: isRecord(w.units) ? (w.units as Record<string, string>) : {},
            availabilityStatus: str(w, 'availabilityStatus', 'UNAVAILABLE'),
            sourceWarning: optStr(w, 'sourceWarning'),
          }))
        : ([] as readonly WeatherReferenceView[]),
    fetchImpl: params.fetchImpl,
  })
}

export function refreshWeatherReferences(params: { cruiseId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/weather-references/refresh`,
    auth: 'required',
    signal: params.signal,
    decode: raw => (Array.isArray(raw) ? raw.length : 0),
    fetchImpl: params.fetchImpl,
  })
}

export function listWeatherReviews(params: { cruiseId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/cruises/${params.cruiseId}/weather-reviews`,
    auth: 'required',
    signal: params.signal,
    decode: raw =>
      Array.isArray(raw)
        ? raw.filter(isRecord).map(r => ({
            id: str(r, 'id'),
            cruiseId: str(r, 'cruiseId'),
            cruisePortId: optStr(r, 'cruisePortId'),
            cruiseLegId: optStr(r, 'cruiseLegId'),
            offeringWindowId: optStr(r, 'offeringWindowId'),
            weatherReferenceId: optStr(r, 'weatherReferenceId'),
            observedImpact: str(r, 'observedImpact'),
            reviewStatus: str(r, 'reviewStatus'),
            decision: str(r, 'decision'),
            reason: str(r, 'reason'),
            actorId: str(r, 'actorId'),
            actorRole: str(r, 'actorRole'),
            reviewedAt: str(r, 'reviewedAt'),
          }))
        : ([] as readonly WeatherReviewView[]),
    fetchImpl: params.fetchImpl,
  })
}

export type DepartureWeatherAdvisoryView = {
  coverageScope: string | null
  lastFetchedAt: string | null
  activeAlertCount: number
  unreviewedAlertCount: number
  staleOrMissingData: boolean
  currentItineraryReviewed: boolean
  policyNote: string | null
}

export type DepartureReadinessView = {
  cruiseId: string
  departureReady: boolean
  inspectionReady: boolean | null
  inspectionStatus: string | null
  confirmedPassengers: number | null
  checkedInPassengers: number | null
  pendingHoldsCount: number | null
  weatherAdvisory: DepartureWeatherAdvisoryView | null
  blockers: readonly ReadinessBlocker[]
  issues: readonly FeasibilityIssue[]
}

export function getCruiseDepartureReadiness(params: { cruiseId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/cruises/${params.cruiseId}/departure-readiness`,
    auth: 'required',
    signal: params.signal,
    decode: (raw): DepartureReadinessView => {
      if (!isRecord(raw)) malformed('INVALID_DEPARTURE_READINESS')
      // BE TripOpsDtos.DepartureReadiness returns { ready, inspectionReady, confirmedPassengers, checkedInPassengers, pendingHoldsCount, blockers, weatherAdvisory }.
      const ready =
        typeof raw.ready === 'boolean'
          ? raw.ready
          : typeof raw.departureReady === 'boolean'
            ? raw.departureReady
            : false
      const inspectionReady = typeof raw.inspectionReady === 'boolean' ? raw.inspectionReady : null
      const inspectionStatus =
        optStr(raw, 'inspectionStatus')
        ?? (inspectionReady !== null ? (inspectionReady ? 'READY' : 'PENDING') : null)
      const wa = isRecord(raw.weatherAdvisory) ? raw.weatherAdvisory : null
      const weatherAdvisory: DepartureWeatherAdvisoryView | null = wa
        ? {
            coverageScope: optStr(wa, 'coverageScope'),
            lastFetchedAt: optStr(wa, 'lastFetchedAt'),
            activeAlertCount: num(wa, 'activeAlertCount', 0),
            unreviewedAlertCount: num(wa, 'unreviewedAlertCount', 0),
            staleOrMissingData: wa.staleOrMissingData === true,
            currentItineraryReviewed: wa.currentItineraryReviewed === true,
            policyNote: optStr(wa, 'policyNote'),
          }
        : null
      const blockers: ReadinessBlocker[] = []
      if (Array.isArray(raw.blockers)) {
        for (const b of raw.blockers) {
          if (typeof b === 'string' && b.trim()) {
            const code = b.trim()
            blockers.push({
              entityId: null,
              code,
              message: formatFeasibilityIssueVi({ code, severity: 'BLOCKER', message: code, entityId: null }),
            })
          } else if (isRecord(b)) {
            const code = str(b, 'code')
            const rawMsg = str(b, 'message')
            blockers.push({
              entityId: optStr(b, 'entityId'),
              code,
              message: rawMsg || formatFeasibilityIssueVi({ code, severity: 'BLOCKER', message: code, entityId: optStr(b, 'entityId') }),
            })
          }
        }
      }
      return {
        cruiseId: str(raw, 'cruiseId', params.cruiseId),
        departureReady: ready,
        inspectionReady,
        inspectionStatus,
        confirmedPassengers: optNum(raw, 'confirmedPassengers'),
        checkedInPassengers: optNum(raw, 'checkedInPassengers'),
        pendingHoldsCount: optNum(raw, 'pendingHoldsCount'),
        weatherAdvisory,
        blockers,
        issues: decodeIssues(raw.issues),
      }
    },
    fetchImpl: params.fetchImpl,
  })
}

export function formatWeatherAvailabilityLabel(status: string | null | undefined): {
  label: string
  tone: 'success' | 'warning' | 'neutral'
} {
  switch (status) {
    case 'AVAILABLE':
      return { label: 'Có dữ liệu tham chiếu', tone: 'success' }
    case 'STALE':
      return { label: 'Dữ liệu cũ — cần làm mới', tone: 'warning' }
    case 'UNRESOLVED_LOCATION':
    case 'UNKNOWN_AREA':
    case 'UNRESOLVED_AREA':
      return { label: 'Chưa xác định khu vực', tone: 'warning' }
    default:
      return { label: 'Chưa có dữ liệu thời tiết', tone: 'neutral' }
  }
}

export function formatWeatherProviderSourceVi(source: string | null | undefined): string {
  const raw = (source ?? '').trim()
  if (!raw) return '—'
  switch (raw.toUpperCase()) {
    case 'OPEN_METEO_MARINE_FORECAST':
      return 'Dự báo hàng hải Open-Meteo'
    case 'OPEN_METEO_WEATHER_FORECAST':
    case 'OPEN_METEO_FORECAST':
      return 'Dự báo khí tượng Open-Meteo'
    case 'OFFICIAL_BULLETIN':
    case 'NCHMF_OFFICIAL_BULLETIN':
      return 'Bản tin khí tượng chính thức'
    case 'MANUAL_INGESTION':
      return 'Bản tin nhập thủ công'
    default:
      return /^[A-Z0-9_]+$/.test(raw) ? 'Nguồn dự báo thời tiết' : raw
  }
}

export function createWeatherReview(params: {
  cruiseId: string
  cruisePortId?: string | null
  cruiseLegId?: string | null
  offeringWindowId?: string | null
  weatherReferenceId?: string | null
  observedImpact: string
  decision: string
  reason: string
  revision?: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/weather-reviews`,
    auth: 'required',
    headers: params.revision !== undefined ? formatIfMatchRevision(params.revision) : undefined,
    body: {
      cruisePortId: params.cruisePortId || null,
      cruiseLegId: params.cruiseLegId || null,
      offeringWindowId: params.offeringWindowId || null,
      weatherReferenceId: params.weatherReferenceId || null,
      observedImpact: params.observedImpact.trim(),
      decision: params.decision,
      reason: params.reason.trim(),
    },
    signal: params.signal,
    decode: raw => (isRecord(raw) ? raw : {}),
    fetchImpl: params.fetchImpl,
  })
}

// --- Packages, Cabins, Costs & Economics (PL-11 / PL-12) ---

export function listCruisePackages(params: { cruiseId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/cruises/${params.cruiseId}/packages`,
    auth: 'required',
    signal: params.signal,
    decode: raw => (Array.isArray(raw) ? raw.map(decodeServicePackage) : []),
    fetchImpl: params.fetchImpl,
  })
}

export function createCruisePackage(params: {
  cruiseId: string
  code: string
  name: string
  cruiseOfferingIds: readonly string[]
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/packages`,
    auth: 'required',
    headers: formatIfMatchRevision(params.revision),
    body: {
      code: params.code.trim().toUpperCase(),
      name: params.name.trim(),
      cruiseOfferingIds: params.cruiseOfferingIds,
    },
    signal: params.signal,
    decode: decodeServicePackage,
    fetchImpl: params.fetchImpl,
  })
}

export function patchCruisePackage(params: {
  cruiseId: string
  packageId: string
  name: string
  status?: string
  cruiseOfferingIds: readonly string[]
  packageRevision: number
  cruiseRevision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'PATCH',
    path: `/cruises/${params.cruiseId}/packages/${params.packageId}`,
    auth: 'required',
    headers: formatIfMatchRevision(params.cruiseRevision),
    body: {
      name: params.name.trim(),
      ...(params.status ? { status: params.status } : {}),
      cruiseOfferingIds: params.cruiseOfferingIds,
      revision: params.packageRevision,
    },
    signal: params.signal,
    decode: decodeServicePackage,
    fetchImpl: params.fetchImpl,
  })
}

export function deleteCruisePackage(params: {
  cruiseId: string
  packageId: string
  cruiseRevision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'DELETE',
    path: `/cruises/${params.cruiseId}/packages/${params.packageId}`,
    auth: 'required',
    headers: formatIfMatchRevision(params.cruiseRevision),
    signal: params.signal,
    decode: () => undefined,
    fetchImpl: params.fetchImpl,
  })
}

export function listCruiseCabins(params: { cruiseId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/cruises/${params.cruiseId}/cabins`,
    auth: 'required',
    signal: params.signal,
    decode: raw =>
      Array.isArray(raw)
        ? raw.filter(isRecord).map(c => ({
            id: str(c, 'id'),
            shipCabinId: str(c, 'shipCabinId'),
            cabinTypeId: str(c, 'cabinTypeId'),
            cabinTypeCode: str(c, 'cabinTypeCode'),
            cabinCode: str(c, 'cabinCode'),
            minOccupancy: num(c, 'minOccupancy', 1),
            maxOccupancy: num(c, 'maxOccupancy', 2),
            roomPriceVnd: optNum(c, 'roomPriceVnd'),
            status: str(c, 'status', 'AVAILABLE'),
          }))
        : ([] as readonly CruiseCabinView[]),
    fetchImpl: params.fetchImpl,
  })
}

export class CabinPriceBatchError extends Error {
  readonly verifiedIds: readonly string[]
  readonly failedCabinTypeId: string
  readonly failedPhase: 'put' | 'readback'
  readonly status: number | null
  readonly kind: string
  readonly causeError: unknown

  constructor(params: {
    message: string
    verifiedIds: readonly string[]
    failedCabinTypeId: string
    failedPhase: 'put' | 'readback'
    status: number | null
    kind: string
    causeError: unknown
  }) {
    super(params.message)
    this.name = 'CabinPriceBatchError'
    this.verifiedIds = params.verifiedIds
    this.failedCabinTypeId = params.failedCabinTypeId
    this.failedPhase = params.failedPhase
    this.status = params.status
    this.kind = params.kind
    this.causeError = params.causeError
  }
}

export async function putCruiseCabinPrices(params: {
  cruiseId: string
  prices: readonly { cabinTypeId: string; roomPriceVnd: number; previousPriceVnd: number | null }[]
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const rows = params.prices.map(row => ({ ...row }))
  let revision = params.revision
  if (!params.cruiseId || !Number.isSafeInteger(revision) || revision < 0 || !rows.length ||
      new Set(rows.map(r => r.cabinTypeId)).size !== rows.length ||
      rows.some(r => !r.cabinTypeId.trim() || !Number.isSafeInteger(r.roomPriceVnd) || r.roomPriceVnd <= 0)) {
    malformed('INVALID_CABIN_PRICE_BATCH')
  }
  const path = `/cruises/${params.cruiseId}`
  const shared = { auth: 'required' as const, signal: params.signal, fetchImpl: params.fetchImpl }
  const verifiedIds: string[] = []
  for (const [index, { cabinTypeId, roomPriceVnd }] of rows.entries()) {
    params.signal?.throwIfAborted()
    try {
      await cleanCoreRequest({
        ...shared, method: 'PUT', path: path + '/cabin-prices',
        headers: formatIfMatchRevision(revision),
        body: { cabinTypeId, roomPriceVnd },
        decode(raw: unknown) {
          if (!isRecord(raw) || raw.cabinTypeId !== cabinTypeId ||
              raw.roomPriceVnd !== roomPriceVnd || raw.priceConfigured !== true) {
            malformed('INVALID_PRICE_RECEIPT')
          }
          return raw
        },
      })
    } catch (err) {
      throw new CabinPriceBatchError({
        message: err instanceof CleanCoreApiError ? err.message : 'Không thể lưu giá phòng.',
        verifiedIds: [...verifiedIds],
        failedCabinTypeId: cabinTypeId,
        failedPhase: 'put',
        status: err instanceof CleanCoreApiError ? err.status : null,
        kind: err instanceof CleanCoreApiError ? err.kind : 'unknown',
        causeError: err,
      })
    }
    const previousRevision = revision
    try {
      revision = await cleanCoreRequest({
        ...shared, method: 'GET', path,
        decode(raw: unknown) {
          if (!isRecord(raw) || raw.id !== params.cruiseId || raw.status !== 'DRAFT' ||
              typeof raw.revision !== 'number' || !Number.isSafeInteger(raw.revision) ||
              raw.revision <= previousRevision || !Array.isArray(raw.cabinTypes)) {
            malformed('INVALID_PRICE_READBACK')
          }
          const types = raw.cabinTypes.filter(isRecord)
          for (const [i, row] of rows.entries()) {
            const matches = types.filter(t => t.cabinTypeId === row.cabinTypeId)
            const expected = i <= index ? row.roomPriceVnd : row.previousPriceVnd
            if (matches.length !== 1 || matches[0].roomPriceVnd !== expected ||
                matches[0].priceConfigured !== (expected !== null) || matches[0].frozen === true) {
              malformed('CABIN_PRICE_CHANGED')
            }
          }
          return raw.revision
        },
      })
    } catch (err) {
      throw new CabinPriceBatchError({
        message: err instanceof CleanCoreApiError ? err.message : 'Đã gửi lệnh lưu giá nhưng chưa đọc lại được dữ liệu xác minh.',
        verifiedIds: [...verifiedIds],
        failedCabinTypeId: cabinTypeId,
        failedPhase: 'readback',
        status: err instanceof CleanCoreApiError ? err.status : null,
        kind: err instanceof CleanCoreApiError ? err.kind : 'unknown',
        causeError: err,
      })
    }
    verifiedIds.push(cabinTypeId)
  }
  return revision
}

export function listCruiseCosts(params: { cruiseId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/cruises/${params.cruiseId}/costs`,
    auth: 'required',
    signal: params.signal,
    decode: raw => {
      if (!Array.isArray(raw)) malformed('INVALID_COST_LIST')
      return raw.map(decodeCruiseCost)
    },
    fetchImpl: params.fetchImpl,
  })
}

/**
 * GĐ4-R2-P0-01: Fetch cost verification metadata (verificationStatus, revision, evidenceRef, returnReason)
 * from GET /api/internal/finance/costs?cruiseId=... (authorized for OPERATIONS_MANAGER & FINANCE_OFFICER).
 */
export function listCruiseFinanceCostsForStudio(params: {
  cruiseId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/internal/finance/costs?cruiseId=${encodeURIComponent(params.cruiseId)}`,
    auth: 'required',
    signal: params.signal,
    decode: raw => {
      if (!Array.isArray(raw)) malformed('INVALID_FINANCE_COST_LIST')
      return raw.map(decodeCruiseCost)
    },
    fetchImpl: params.fetchImpl,
  })
}

/**
 * GĐ4-R2-P0-01: Merge verification metadata from /internal/finance/costs onto /cruises/{id}/costs
 * while preserving derivedSource from the planning endpoint.
 */
export function mergeCruiseCostsWithVerification(
  planningCosts: readonly CruiseCostView[],
  verificationCosts: readonly CruiseCostView[],
): readonly CruiseCostView[] {
  if (verificationCosts.length === 0) return planningCosts
  const byId = new Map(verificationCosts.map(v => [v.id, v]))
  return planningCosts.map(base => {
    const ver = byId.get(base.id)
    if (!ver) return base
    return {
      ...base,
      actualVnd: ver.actualVnd ?? base.actualVnd,
      verificationStatus: ver.verificationStatus ?? base.verificationStatus,
      revision: ver.revision ?? base.revision,
      returnReason: ver.returnReason ?? base.returnReason,
      returnedAt: ver.returnedAt ?? base.returnedAt,
      evidenceRef: ver.evidenceRef ?? base.evidenceRef,
      verifiedAt: ver.verifiedAt ?? base.verifiedAt,
    }
  })
}

export function createCruiseCost(params: {
  cruiseId: string
  costGroup: CostGroup
  costType: CostType
  description: string
  estimatedVnd: number
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/costs`,
    auth: 'required',
    headers: formatIfMatchRevision(params.revision),
    body: {
      costGroup: params.costGroup,
      costType: params.costType,
      description: params.description.trim(),
      estimatedVnd: params.estimatedVnd,
    },
    signal: params.signal,
    decode: decodeCruiseCost,
    fetchImpl: params.fetchImpl,
  })
}

export function patchCruiseCost(params: {
  cruiseId: string
  costId: string
  description: string
  estimatedVnd: number
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'PATCH',
    path: `/cruises/${params.cruiseId}/costs/${params.costId}`,
    auth: 'required',
    headers: formatIfMatchRevision(params.revision),
    body: { description: params.description.trim(), estimatedVnd: params.estimatedVnd },
    signal: params.signal,
    decode: decodeCruiseCost,
    fetchImpl: params.fetchImpl,
  })
}

export function deleteCruiseCost(params: {
  cruiseId: string
  costId: string
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'DELETE',
    path: `/cruises/${params.cruiseId}/costs/${params.costId}`,
    auth: 'required',
    headers: formatIfMatchRevision(params.revision),
    signal: params.signal,
    decode: () => undefined,
    fetchImpl: params.fetchImpl,
  })
}

export function evaluateCruiseEconomics(params: {
  cruiseId: string
  targetProfitVnd: number
  scenarioRoomsByCabinType?: Record<string, number>
  scenarioPassengersByPackage?: Record<string, number>
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/economics`,
    auth: 'required',
    body: {
      targetProfitVnd: params.targetProfitVnd,
      scenarioRoomsByCabinType: params.scenarioRoomsByCabinType ?? {},
      scenarioPassengersByPackage: params.scenarioPassengersByPackage ?? {},
    },
    signal: params.signal,
    decode: decodeEconomicsReport,
    fetchImpl: params.fetchImpl,
  })
}

// --- Readiness, Review History, Lifecycle & Sale (PL-13 / PL-14 / PL-15) ---

export function getCruiseReadiness(params: { cruiseId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/cruises/${params.cruiseId}/readiness`,
    auth: 'required',
    signal: params.signal,
    decode: decodeReadiness,
    fetchImpl: params.fetchImpl,
  })
}

export function listCruiseReviewHistory(params: { cruiseId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/cruises/${params.cruiseId}/review-history`,
    auth: 'required',
    signal: params.signal,
    decode: raw =>
      Array.isArray(raw)
        ? raw.map(decodeReviewEvent).filter((x): x is CruiseReviewEventView => x !== null)
        : [],
    fetchImpl: params.fetchImpl,
  })
}

export function transitionCruiseLifecycle(params: {
  cruiseId: string
  action: 'submit' | 'approve' | 'reject' | 'cancel' | 'sale/open' | 'sale/suspend' | 'sale/close'
  revision: number
  reason?: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/${params.action}`,
    auth: 'required',
    body: {
      revision: params.revision,
      ...(params.reason?.trim() ? { reason: params.reason.trim() } : {}),
    },
    signal: params.signal,
    decode: decodeCruiseDetail,
    fetchImpl: params.fetchImpl,
  })
}

// =============================================================================
// V37 Consolidated Delta — Canonical Revision & Lifecycle Adapters (Batch 01–02)
// =============================================================================

/**
 * Resolves authoritative cruise revision after a mutation:
 * prefers server-emitted X-Cruise-Revision / ETag header; falls back to canonical GET /cruises/{id}.
 * Never performs client-side revision arithmetic (+1).
 */
export async function resolveAuthoritativeCruiseRevision(params: {
  cruiseId: string
  headerRevision: number | null
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<number> {
  if (params.headerRevision !== null && Number.isInteger(params.headerRevision) && params.headerRevision >= 0) {
    return params.headerRevision
  }
  const latest = await getCruiseDetail({
    cruiseId: params.cruiseId,
    signal: params.signal,
    fetchImpl: params.fetchImpl,
  })
  return latest.revision
}

export async function addCruiseOfferingWithRevision(params: {
  cruiseId: string
  offeringId: string
  placementId?: string | null
  rateId?: string | null
  menuId?: string | null
  coverageMode: CoverageMode
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<{ offering: CruiseOfferingView; cruiseRevision: number | null }> {
  const { data, meta } = await cleanCoreRequestWithMeta({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/offerings`,
    auth: 'required',
    headers: formatIfMatchRevision(params.revision),
    body: {
      offeringId: params.offeringId,
      placementId: params.placementId || null,
      rateId: params.rateId || null,
      menuId: params.menuId || null,
      coverageMode: params.coverageMode,
    },
    signal: params.signal,
    decode: decodeCruiseOffering,
    fetchImpl: params.fetchImpl,
  })
  return { offering: data, cruiseRevision: meta.cruiseRevision }
}

// --- 02C: Trip-specific Shore Confirmation ---

export type ShoreTripConfirmationView = {
  id: string
  cruiseId: string
  cruisePortId: string
  offeringId: string
  supplierId: string | null
  confirmedStartsAt: string
  confirmedEndsAt: string
  confirmedCapacity: number
  status: string
  sourceReference: string | null
  confirmedByUserId: string | null
  createdAt: string | null
  revokedAt: string | null
  canRevoke?: boolean
  revokeBlocker?: string | null
}

export type ShoreTripConfirmationCreate = {
  cruisePortId: string
  offeringId: string
  confirmedStartsAt: string
  confirmedEndsAt: string
  confirmedCapacity: number
  sourceReference?: string
}

function decodeShoreConfirmation(raw: unknown): ShoreTripConfirmationView {
  if (!isRecord(raw)) malformed('INVALID_SHORE_CONFIRMATION')
  return {
    id: str(raw, 'id'),
    cruiseId: str(raw, 'cruiseId'),
    cruisePortId: str(raw, 'cruisePortId'),
    offeringId: str(raw, 'offeringId'),
    supplierId: optStr(raw, 'supplierId'),
    confirmedStartsAt: str(raw, 'confirmedStartsAt'),
    confirmedEndsAt: str(raw, 'confirmedEndsAt'),
    confirmedCapacity: num(raw, 'confirmedCapacity'),
    status: str(raw, 'status', 'ACTIVE'),
    sourceReference: optStr(raw, 'sourceReference'),
    confirmedByUserId: optStr(raw, 'confirmedBy') ?? optStr(raw, 'confirmedByUserId') ?? optStr(raw, 'createdBy'),
    createdAt: optStr(raw, 'confirmedAt') ?? optStr(raw, 'createdAt'),
    revokedAt: optStr(raw, 'revokedAt'),
    canRevoke: typeof raw.canRevoke === 'boolean' ? raw.canRevoke : undefined,
    revokeBlocker: optStr(raw, 'revokeBlocker'),
  }
}

export type ShoreConfirmationCandidateView = {
  offeringId: string
  offeringCode: string
  offeringName: string
  supplierId: string
  supplierName: string
  placementId: string | null
  destinationId: string | null
  portId: string | null
  capacity: number | null
  durationMinutes: number | null
  hasGeneralAvailabilityForStop: boolean
  confirmationRequired: boolean
  existingConfirmations: readonly ShoreTripConfirmationView[]
}

export function listShoreConfirmationCandidates(params: {
  cruiseId: string
  stopId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/cruises/${params.cruiseId}/stops/${params.stopId}/shore-confirmation-candidates`,
    auth: 'required',
    signal: params.signal,
    decode: (raw): readonly ShoreConfirmationCandidateView[] => {
      if (!Array.isArray(raw)) return []
      return raw.filter(isRecord).map(r => ({
        offeringId: str(r, 'offeringId'),
        offeringCode: str(r, 'offeringCode'),
        offeringName: str(r, 'offeringName'),
        supplierId: str(r, 'supplierId'),
        supplierName: str(r, 'supplierName'),
        placementId: optStr(r, 'placementId'),
        destinationId: optStr(r, 'destinationId'),
        portId: optStr(r, 'portId'),
        capacity: optNum(r, 'capacity'),
        durationMinutes: optNum(r, 'durationMinutes'),
        hasGeneralAvailabilityForStop: r.hasGeneralAvailabilityForStop === true,
        confirmationRequired: r.confirmationRequired === true,
        existingConfirmations: Array.isArray(r.existingConfirmations)
          ? r.existingConfirmations.map(decodeShoreConfirmation)
          : [],
      }))
    },
    fetchImpl: params.fetchImpl,
  })
}

export function listShoreConfirmations(params: { cruiseId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/cruises/${params.cruiseId}/shore-confirmations`,
    auth: 'required',
    signal: params.signal,
    decode: raw => (Array.isArray(raw) ? raw.map(decodeShoreConfirmation) : []),
    fetchImpl: params.fetchImpl,
  })
}

export function createShoreConfirmation(params: {
  cruiseId: string
  body: ShoreTripConfirmationCreate
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/shore-confirmations`,
    auth: 'required',
    body: {
      cruisePortId: params.body.cruisePortId,
      offeringId: params.body.offeringId,
      confirmedStartsAt: params.body.confirmedStartsAt,
      confirmedEndsAt: params.body.confirmedEndsAt,
      confirmedCapacity: params.body.confirmedCapacity,
      ...(params.body.sourceReference?.trim() ? { sourceReference: params.body.sourceReference.trim() } : {}),
    },
    signal: params.signal,
    decode: decodeShoreConfirmation,
    fetchImpl: params.fetchImpl,
  })
}

export function revokeShoreConfirmation(params: {
  cruiseId: string
  confirmationId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/shore-confirmations/${params.confirmationId}/revoke`,
    auth: 'required',
    signal: params.signal,
    decode: decodeShoreConfirmation,
    fetchImpl: params.fetchImpl,
  })
}

// --- 02D: Cruise Template Lifecycle ---

export function patchCruiseTemplate(params: {
  templateId: string
  name?: string
  durationDays?: number
  standardRegulationIds?: readonly string[]
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'PATCH',
    path: `/cruise-templates/${params.templateId}`,
    auth: 'required',
    body: {
      ...(params.name !== undefined ? { name: params.name.trim() } : {}),
      ...(params.durationDays !== undefined ? { durationDays: params.durationDays } : {}),
      ...(params.standardRegulationIds !== undefined ? { standardRegulationIds: params.standardRegulationIds } : {}),
      revision: params.revision,
    },
    signal: params.signal,
    decode: decodeTemplateSummary,
    fetchImpl: params.fetchImpl,
  })
}

export function retireCruiseTemplate(params: { templateId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruise-templates/${params.templateId}/retire`,
    auth: 'required',
    signal: params.signal,
    decode: decodeTemplateSummary,
    fetchImpl: params.fetchImpl,
  })
}

export function retireCruiseTemplateVersion(params: {
  templateId: string
  versionId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruise-templates/${params.templateId}/versions/${params.versionId}/retire`,
    auth: 'required',
    signal: params.signal,
    decode: decodeTemplateVersion,
    fetchImpl: params.fetchImpl,
  })
}

// --- 02E: Draft Cruise Editing ---

export type CruiseDraftPatch = {
  title?: string
  scopeCountry?: string
  maxPassengers?: number
  saleOpenAt?: string
  saleCloseAt?: string
}

export function patchCruiseDraft(params: {
  cruiseId: string
  body: CruiseDraftPatch
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'PATCH',
    path: `/cruises/${params.cruiseId}`,
    auth: 'required',
    headers: formatIfMatchRevision(params.revision),
    body: params.body,
    signal: params.signal,
    decode: decodeCruiseDetail,
    fetchImpl: params.fetchImpl,
  })
}

// --- 02F: Ship Replacement & Cabin Reconciliation ---

export type ShipReplacementPreview = {
  previousShipId: string
  previousShipCode: string
  candidateShipId: string
  candidateShipCode: string
  candidateModelVersionId: string | null
  shipAvailable: boolean
  availableCabinCount: number
  usableCabinCapacity: number
  capacityUpperBound: number
  invalidatedOfferingIds: readonly string[]
  invalidatedWindowIds: readonly string[]
  affectedCabinTypeIds: readonly string[]
  incompatibleLegIds: readonly string[]
  blockers: readonly string[]
  requiredActions: readonly string[]
}

export type CabinReconcileResult = {
  beforeCabinCount: number
  afterCabinCount: number
  addedCount: number
  removedCount: number
  usableCabinCapacity: number
  effectiveMaxPassengers: number
}

function decodeStringList(raw: unknown): readonly string[] {
  return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string') : []
}

export function previewShipReplacement(params: {
  cruiseId: string
  candidateShipId: string
  confirmInvalidateResources?: boolean
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/ship-replacement/preview`,
    auth: 'required',
    body: {
      candidateShipId: params.candidateShipId,
      ...(params.confirmInvalidateResources !== undefined
        ? { confirmInvalidateResources: params.confirmInvalidateResources }
        : {}),
    },
    signal: params.signal,
    decode: (raw): ShipReplacementPreview => {
      if (!isRecord(raw)) malformed('INVALID_SHIP_REPLACEMENT_PREVIEW')
      return {
        previousShipId: str(raw, 'previousShipId'),
        previousShipCode: str(raw, 'previousShipCode'),
        candidateShipId: str(raw, 'candidateShipId'),
        candidateShipCode: str(raw, 'candidateShipCode'),
        candidateModelVersionId: optStr(raw, 'candidateModelVersionId'),
        shipAvailable: Boolean(raw.shipAvailable),
        availableCabinCount: num(raw, 'availableCabinCount'),
        usableCabinCapacity: num(raw, 'usableCabinCapacity'),
        capacityUpperBound: num(raw, 'capacityUpperBound'),
        invalidatedOfferingIds: decodeStringList(raw.invalidatedOfferingIds),
        invalidatedWindowIds: decodeStringList(raw.invalidatedWindowIds),
        affectedCabinTypeIds: decodeStringList(raw.affectedCabinTypeIds),
        incompatibleLegIds: decodeStringList(raw.incompatibleLegIds),
        blockers: decodeStringList(raw.blockers),
        requiredActions: decodeStringList(raw.requiredActions),
      }
    },
    fetchImpl: params.fetchImpl,
  })
}

export function replaceCruiseShip(params: {
  cruiseId: string
  candidateShipId: string
  confirmInvalidateResources?: boolean
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/ship-replacement`,
    auth: 'required',
    headers: formatIfMatchRevision(params.revision),
    body: {
      candidateShipId: params.candidateShipId,
      ...(params.confirmInvalidateResources !== undefined
        ? { confirmInvalidateResources: params.confirmInvalidateResources }
        : {}),
    },
    signal: params.signal,
    decode: decodeCruiseDetail,
    fetchImpl: params.fetchImpl,
  })
}

export async function reconcileCruiseCabins(params: {
  cruiseId: string
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<{ result: CabinReconcileResult; cruiseRevision: number | null }> {
  const { data, meta } = await cleanCoreRequestWithMeta({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/cabins/reconcile`,
    auth: 'required',
    headers: formatIfMatchRevision(params.revision),
    signal: params.signal,
    decode: (raw): CabinReconcileResult => {
      if (!isRecord(raw)) malformed('INVALID_CABIN_RECONCILE')
      return {
        beforeCabinCount: num(raw, 'beforeCabinCount'),
        afterCabinCount: num(raw, 'afterCabinCount'),
        addedCount: num(raw, 'addedCount'),
        removedCount: num(raw, 'removedCount'),
        usableCabinCapacity: num(raw, 'usableCabinCapacity'),
        effectiveMaxPassengers: num(raw, 'effectiveMaxPassengers'),
      }
    },
    fetchImpl: params.fetchImpl,
  })
  return { result: data, cruiseRevision: meta.cruiseRevision }
}

// --- 02G: Cabin Price & Rental Team Removal (204 + revision headers) ---

export async function deleteCruiseCabinPrice(params: {
  cruiseId: string
  cabinTypeId: string
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<{ cruiseRevision: number | null }> {
  const { meta } = await cleanCoreRequestWithMeta({
    method: 'DELETE',
    path: `/cruises/${params.cruiseId}/cabin-prices/${params.cabinTypeId}`,
    auth: 'required',
    headers: formatIfMatchRevision(params.revision),
    signal: params.signal,
    decode: () => undefined,
    fetchImpl: params.fetchImpl,
  })
  return { cruiseRevision: meta.cruiseRevision }
}

export async function deleteCruiseTeam(params: {
  cruiseId: string
  teamRole: TeamRole
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<{ cruiseRevision: number | null }> {
  const { meta } = await cleanCoreRequestWithMeta({
    method: 'DELETE',
    path: `/cruises/${params.cruiseId}/teams/${params.teamRole}`,
    auth: 'required',
    headers: formatIfMatchRevision(params.revision),
    signal: params.signal,
    decode: () => undefined,
    fetchImpl: params.fetchImpl,
  })
  return { cruiseRevision: meta.cruiseRevision }
}

// --- 02H: Cruise Regulations ---

export type CruiseRegulationView = {
  regulationId: string
  code: string
  version: number
  scopeKind: string
  title: string
  body: string
}

export function listRegulations(params: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {}) {
  return cleanCoreRequest({
    method: 'GET',
    path: '/regulations',
    auth: 'required',
    signal: params.signal,
    decode: raw =>
      Array.isArray(raw)
        ? raw.filter(isRecord).map((r): CruiseRegulationView => ({
            regulationId: str(r, 'regulationId') || str(r, 'id'),
            code: str(r, 'code'),
            version: num(r, 'version', 1),
            scopeKind: str(r, 'scopeKind'),
            title: str(r, 'title'),
            body: str(r, 'body'),
          }))
        : [],
    fetchImpl: params.fetchImpl,
  })
}

export function listCruiseRegulations(params: { cruiseId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/cruises/${params.cruiseId}/regulations`,
    auth: 'required',
    signal: params.signal,
    decode: raw =>
      Array.isArray(raw)
        ? raw.filter(isRecord).map((r): CruiseRegulationView => ({
            regulationId: str(r, 'regulationId') || str(r, 'id'),
            code: str(r, 'code'),
            version: num(r, 'version', 1),
            scopeKind: str(r, 'scopeKind'),
            title: str(r, 'title'),
            body: str(r, 'body'),
          }))
        : [],
    fetchImpl: params.fetchImpl,
  })
}

export function createRegulation(params: {
  code: string
  scopeKind: 'COMMON' | 'SPECIFIC'
  title: string
  body: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: '/regulations',
    auth: 'required',
    body: {
      code: params.code.trim().toUpperCase(),
      scopeKind: params.scopeKind,
      title: params.title.trim(),
      body: params.body.trim(),
    },
    signal: params.signal,
    decode: (raw): CruiseRegulationView => {
      if (!isRecord(raw)) malformed('INVALID_REGULATION')
      return {
        regulationId: str(raw, 'regulationId') || str(raw, 'id'),
        code: str(raw, 'code'),
        version: num(raw, 'version', 1),
        scopeKind: str(raw, 'scopeKind'),
        title: str(raw, 'title'),
        body: str(raw, 'body'),
      }
    },
    fetchImpl: params.fetchImpl,
  })
}

export type InspectionChecklistTemplateItem = {
  itemCode: string
  label: string
  mandatory: boolean
  seq: number
}

export type InspectionChecklistTemplateView = {
  id: string
  code: string
  version: number
  name: string
  t3Policy: string
  t3PolicyConfirmed: boolean
  status: string
  sourceReference: string | null
  items: readonly InspectionChecklistTemplateItem[]
}

function decodeInspectionChecklistTemplate(raw: unknown): InspectionChecklistTemplateView {
  if (!isRecord(raw)) malformed('INVALID_INSPECTION_TEMPLATE')
  return {
    id: str(raw, 'id'),
    code: str(raw, 'code'),
    version: num(raw, 'version', 1),
    name: str(raw, 'name'),
    t3Policy: str(raw, 't3Policy', 'CALENDAR_DAYS_3_VN'),
    t3PolicyConfirmed: raw.t3PolicyConfirmed === true,
    status: str(raw, 'status', 'ACTIVE'),
    sourceReference: optStr(raw, 'sourceReference'),
    items: Array.isArray(raw.items)
      ? raw.items.filter(isRecord).map((it, idx) => ({
          itemCode: str(it, 'itemCode'),
          label: str(it, 'label'),
          mandatory: it.mandatory !== false,
          seq: num(it, 'seq', idx + 1),
        }))
      : [],
  }
}

export function listInspectionChecklistTemplates(params: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {}) {
  return cleanCoreRequest({
    method: 'GET',
    path: '/inspection-checklist-templates',
    auth: 'required',
    signal: params.signal,
    decode: raw => (Array.isArray(raw) ? raw.map(decodeInspectionChecklistTemplate) : []),
    fetchImpl: params.fetchImpl,
  })
}

export function createInspectionChecklistTemplate(params: {
  code: string
  name: string
  t3Policy: 'CALENDAR_DAYS_3_VN' | 'HOURS_72'
  t3PolicyConfirmed: boolean
  sourceReference?: string | null
  items: readonly InspectionChecklistTemplateItem[]
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: '/inspection-checklist-templates',
    auth: 'required',
    body: {
      code: params.code.trim().toUpperCase(),
      name: params.name.trim(),
      t3Policy: params.t3Policy,
      t3PolicyConfirmed: params.t3PolicyConfirmed,
      sourceReference: params.sourceReference?.trim() || null,
      items: params.items.map((it, idx) => ({
        itemCode: it.itemCode.trim().toUpperCase(),
        label: it.label.trim(),
        mandatory: it.mandatory,
        seq: it.seq || idx + 1,
      })),
    },
    signal: params.signal,
    decode: decodeInspectionChecklistTemplate,
    fetchImpl: params.fetchImpl,
  })
}

export function submitCruiseActualCost(params: {
  cruiseId: string
  costId: string
  actualVnd: number
  evidenceRef?: string | null
  note?: string | null
  revision?: number | null
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/costs/${params.costId}/submit-actual`,
    auth: 'required',
    body: {
      actualVnd: params.actualVnd,
      ...(params.evidenceRef?.trim() ? { evidenceRef: params.evidenceRef.trim() } : {}),
      ...(params.note?.trim() ? { note: params.note.trim() } : {}),
      ...(params.revision !== undefined && params.revision !== null ? { revision: params.revision } : {}),
    },
    signal: params.signal,
    decode: raw => (isRecord(raw) ? raw : {}),
    fetchImpl: params.fetchImpl,
  })
}
