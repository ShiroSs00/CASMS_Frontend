import { ApiError, apiRequest, type useReadQuery } from '@/shared/api'
import { decodeCruisePackageOffer, type CruisePackageOffer, type CruisePackagePrice } from '@/domain/cruise-package'
import type { Choice } from './plan-packages'
import type { Charge, Terms } from './sale-terms'
import { decodeActivities, type ScopedActivity } from './scoped-activity'
import { decodeCommercialExcursions, type ExcursionCommercial } from './scoped-excursion'
import { decodeServiceSupply } from './asm-v3-api'
import type { ServiceSupplySelection } from '../model/service-supply'

export type CrmRead<T> = ReturnType<typeof useReadQuery<T>>

export type Decimal = string | number
export type CostInput = {
  lineKey?: string; expectedRevision: number; category: string; description: string; unit: string
  basis: 'FIXED' | 'VARIABLE'; quantity: string; unitCost: string; estimateBasis: string; changeReason?: string
}
export type CostLine = Omit<CostInput, 'lineKey' | 'expectedRevision' | 'quantity' | 'unitCost'> & {
  lineKey: string; revision: number; ownerRole: string; quantity: Decimal; unitCost: Decimal
  estimatedVnd: Decimal | null; status: string
}
export type PackagePriceOption = {
  packageId: string
  packageCode: string
  packageName: string
  netPriceVnd: Decimal | null
  status: string
}
export type ForecastMode = 'AUTO' | 'MANUAL' | 'LEGACY_UNSPECIFIED'
export type AssumptionResetGroup = 'room-mix' | 'package-forecast' | 'minimum-passengers'
export type BusinessCostCategory = {
  code: string
  labelVi: string
  amountVnd: Decimal
  fixedVnd: Decimal | null
  variableVnd: Decimal | null
  items: number
  dataStatus: 'RECORDED' | 'ZERO_RECORDED' | 'NO_COST' | 'INCOMPLETE' | string
  detailGroups: string[]
}
export type Assumption = {
  revision: number; minimumOperationalPassengers: number | null; forecastNetFareVnd: Decimal | null
  forecastAncillaryNetVnd: Decimal | null; assumptionNote: string | null
  forecastRoomsByType: Record<string, number> | null
  forecastPackageCount: number | null
  forecastPackageNetVnd: Decimal | null
  forecastAvgOccupancy: Decimal | null
  derivedAvgOccupancy: Decimal | null
  suggestedPackageCount: number | null
  packageOptions: PackagePriceOption[]
  blockers: string[]
  roomMixMode?: ForecastMode
  packageForecastMode?: ForecastMode
  minPassengersMode?: ForecastMode
  forecastPackageId?: string | null
  recommendedRoomsByType?: Record<string, number> | null
  effectiveRoomsByType?: Record<string, number> | null
  roomMixBasis?: string | null
  recommendedPackageCount?: number | null
  recommendedPackageNetVnd?: Decimal | null
  recommendedPackageId?: string | null
  effectivePackageCount?: number | null
  effectivePackageNetVnd?: Decimal | null
  packageForecastBasis?: string | null
  recommendedMinimumOperationalPassengers?: number | null
  effectiveMinimumOperationalPassengers?: number | null
  minPassengersBasis?: string | null
  canEdit?: boolean
  warnings?: string[]
}
export type AssumptionInput = {
  expectedRevision: number
  minimumOperationalPassengers: number | null
  forecastNetFareVnd: string | null
  forecastAncillaryNetVnd: string | null
  assumptionNote: string
  forecastRoomsByType: Record<string, number> | null
  forecastPackageCount: number | null
  forecastPackageNetVnd: string | null
  forecastAvgOccupancy?: string | null
  roomMixMode?: ForecastMode
  packageForecastMode?: ForecastMode
  minPassengersMode?: ForecastMode
  forecastPackageId?: string | null
}
export type Forecast = {
  status: 'COMPLETE' | 'INCOMPLETE' | 'NO_FINITE_BREAK_EVEN'
  passengers: number | null; minimumOperationalPassengers: number | null; fixedVnd: Decimal | null
  variablePerPassengerVnd: Decimal | null; projectedCostVnd: Decimal | null; contributionVnd: Decimal | null
  projectedMenuRevenueVnd?: Decimal | null
  roomRevenueVnd?: Decimal | null
  packageRevenueVnd?: Decimal | null
  ancillaryRevenueVnd?: Decimal | null
  totalRevenueVnd?: Decimal | null
  projectedProfitVnd?: Decimal | null
  profitMarginPercent?: Decimal | null
  derivedAvgOccupancy?: Decimal | null
  plannedRoomsTotal?: number | null
  plannedRoomMaxCapacity?: number | null
  suggestedPackageCount?: number | null
  packagePriceBasis?: string | null
  breakEvenNote?: string | null
  blockers?: string[]
  breakEvenPassengers: Decimal | null; requiredAverageNetVnd: Decimal | null
  costGroups?: SupplyCostGroup[]
  costCategories?: BusinessCostCategory[]
  roomMixMode?: ForecastMode
  packageForecastMode?: ForecastMode
  operatingBudgetMode?: ForecastMode
  minPassengersMode?: ForecastMode
  recommendedRoomsByType?: Record<string, number> | null
  effectiveRoomsByType?: Record<string, number> | null
  recommendedPackageCount?: number | null
  effectivePackageCount?: number | null
  packageForecastBasis?: string | null
  recommendedOperatingBudgetVnd?: Decimal | null
  effectiveOperatingBudgetVnd?: Decimal | null
  budgetBasisStatus?: string | null
  budgetContingencyPct?: Decimal | null
  recommendedMinimumOperationalPassengers?: number | null
  effectiveMinimumOperationalPassengers?: number | null
  minPassengersBasis?: string | null
  warnings?: string[]
  sourceComplete?: boolean
}
export type SupplyCostGroup = {
  group: string
  amountVnd: Decimal
  items: number
  fixedVnd: Decimal | null
  variableVnd: Decimal | null
}
export type SupplyCosts = {
  status: 'AVAILABLE' | 'INCOMPLETE' | 'NO_SELECTIONS'
  missingPriceCount: number
  totals: { currency: string; component: string; amount: Decimal; assignments: number }[]
  costGroups: SupplyCostGroup[]
  totalCostVnd: Decimal | null
  costCategories?: BusinessCostCategory[]
}
export type ShipCabinInventoryByType = {
  cabinType: string
  physicalCount: number
  sellableCount: number
  maxCapacityPerRoom: number
  totalPhysicalCapacity: number | null
  operationalSlotCapacity?: number | null
  availableSingleCabins?: number | null
  availableDoubleCabins?: number | null
  maxForecastRooms?: number | null
  maxForecastPassengers?: number | null
  hasForecastLimits?: boolean
}
export type CruiseInventorySummary = {
  cruiseId: string
  cruiseCode: string | null
  shipId: string | null
  shipName: string | null
  physicalCapacity: number
  totalCabins: number
  operationalCabins: number
  blockedCabins: number
  cabinTypeInventory: ShipCabinInventoryByType[]
  hasForecastLimits: boolean
}
export type SupplySelection = ServiceSupplySelection
export type CabinProposal = {
  cabinType: string; nights: number | null; nightlyAmountVnd: Decimal | null; proposedRoomAmountVnd: Decimal | null
  enteredRoomAmountVnd: Decimal | null; sourceNote: string | null; reason: string | null; revision: number
  adjustmentPercent: Decimal | null; stale: boolean
}
export type RegulationDocument = {
  id: string
  documentCode?: string
  titleVi: string
  titleEn?: string | null
  version: number
  revision?: number
  scope: 'ALL' | 'DOMESTIC' | 'INTERNATIONAL'
  effectiveFrom: string
  effectiveTo: string | null
  contentVi: string
}
export type RegulationDocuments = {
  privateRevision: number
  privateContent: string | null
  documents: RegulationDocument[]
  plannedScope: 'ALL' | 'DOMESTIC' | 'INTERNATIONAL' | null
  effectiveDate: string | null
  planStatus: string | null
  editable: boolean | null
  readOnlyReason: string | null
  synced: boolean | null
  blockers: string[]
}

const invalid = () => new ApiError('Phản hồi điều kiện mở bán chưa đầy đủ.', 502)

type TrafficScope = 'DOMESTIC' | 'INTERNATIONAL'
type PassengerScope = 'CRUISE_PASSENGER' | 'LOCAL_TOURIST_PASSAGE'
type ChargeEvent = 'ARRIVAL' | 'DEPARTURE'
type SourceKind = 'PUBLISHED' | 'CONTRACT' | 'INTERNAL_POLICY'
type CatalogSource = {
  nameVi: string; nameEn: string; effectiveFrom: string; effectiveTo: string | null
  active: boolean; sourceRef: string; applicabilityNote: string
}
type TaxInput = CatalogSource & { taxCode: string; countryCode: string; rate: number; sourceUrl: string }
type FeeInput = CatalogSource & {
  portId: string; feeCode: string; trafficScope: TrafficScope; passengerScope: PassengerScope
  chargeEvent: ChargeEvent; amount: number; currencyCode: 'VND' | 'USD'; vatIncluded: boolean
  sourceUrl: string | null; sourceKind: SourceKind
}
type Tax = { id: string; data: TaxInput; updatedAt: string }
type Fee = { id: string; data: FeeInput; updatedAt: string }
type FeeLine = {
  stopId: string | null; portId: string; portCode: string; portName: string; event: ChargeEvent
  effectiveOn: string; tariff: Fee; feeTaxAmount: number | null; payableAmount: number | null
}
type Blocker = {
  code: string; portId: string | null; portCode: string | null; portName: string | null
  event: ChargeEvent | null; effectiveOn: string; reason: string
}
type Resolution = {
  trafficScope: TrafficScope; passengerScope: PassengerScope; currency: string
  tax: Tax | null; internalFeeTax: Tax | null; fees: FeeLine[]
  totalFeePerPassenger: number | null; blockers: Blocker[]
}
type CurrentTerms = { tax: Charge | null; portFee: Charge | null }
type CurrentView = {
  revision: number; submittedHash: string | null; submittedBy: string | null; submittedAt: string | null
  reviewedBy: string | null; reviewedAt: string | null; planStatus: string; currency: string
  catalog: Resolution | null
}
export type CurrentSaleTerms = CurrentView & (
  { status: 'MISSING'; terms: CurrentTerms | null }
  | { status: 'READY' | 'APPROVED'; terms: Terms }
)
type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string'
const isNullableText = (value: unknown): value is string | null => value === null || isText(value)
const isAmount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0
const isNullableAmount = (value: unknown): value is number | null => value === null || isAmount(value)
const isRevision = (value: unknown): value is number => isAmount(value) && Number.isSafeInteger(value)
const isInstant = (value: unknown): value is string => isText(value) && Number.isFinite(Date.parse(value))
const isNullableInstant = (value: unknown): value is string | null => value === null || isInstant(value)
const isDate = (value: unknown): value is string => isText(value) && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && isInstant(value) && new Date(value).toISOString().slice(0, 10) === value
const isTraffic = (value: unknown): value is TrafficScope => value === 'DOMESTIC' || value === 'INTERNATIONAL'
const isPassenger = (value: unknown): value is PassengerScope => value === 'CRUISE_PASSENGER' || value === 'LOCAL_TOURIST_PASSAGE'
const isEvent = (value: unknown): value is ChargeEvent => value === 'ARRIVAL' || value === 'DEPARTURE'
const isCurrency = (value: unknown): value is 'VND' | 'USD' => value === 'VND' || value === 'USD'
function isCharge(value: unknown, tax: boolean): value is Charge {
  return isRow(value) && isNullableText(value.reason) && isNullableText(value.evidence) && (
    value.applicability === 'APPLICABLE' && isAmount(value.value) && (!tax || value.value <= 1)
    || value.applicability === 'NOT_APPLICABLE' && value.value === null && isText(value.reason) && Boolean(value.reason.trim())
  )
}
function isTerms(value: unknown): value is Terms {
  return isRow(value) && isCharge(value.tax, true) && isCharge(value.portFee, false)
}
function isPartialTerms(value: unknown): value is CurrentTerms {
  return isRow(value) && (value.tax === null || isCharge(value.tax, true))
    && (value.portFee === null || isCharge(value.portFee, false))
}
function isSource(value: unknown): value is Row & CatalogSource {
  return isRow(value) && isText(value.nameVi) && isText(value.nameEn) && isDate(value.effectiveFrom)
    && (value.effectiveTo === null || isDate(value.effectiveTo)) && typeof value.active === 'boolean'
    && isText(value.sourceRef) && isText(value.applicabilityNote)
}
function isTax(value: unknown): value is Tax {
  if (!isRow(value) || !isText(value.id) || !isInstant(value.updatedAt) || !isRow(value.data)) return false
  const data = value.data
  return isSource(data) && isText(data.taxCode) && isText(data.countryCode)
    && isAmount(data.rate) && data.rate <= 1 && isText(data.sourceUrl)
}
function isFee(value: unknown): value is Fee {
  if (!isRow(value) || !isText(value.id) || !isInstant(value.updatedAt) || !isRow(value.data)) return false
  const data = value.data
  return isSource(data) && isText(data.portId) && isText(data.feeCode) && isTraffic(data.trafficScope)
    && isPassenger(data.passengerScope) && isEvent(data.chargeEvent) && isAmount(data.amount)
    && isCurrency(data.currencyCode) && typeof data.vatIncluded === 'boolean' && isNullableText(data.sourceUrl)
    && (data.sourceKind === 'PUBLISHED' || data.sourceKind === 'CONTRACT' || data.sourceKind === 'INTERNAL_POLICY')
}
function isFeeLine(value: unknown): value is FeeLine {
  return isRow(value) && isNullableText(value.stopId) && isText(value.portId) && isText(value.portCode)
    && isText(value.portName) && isEvent(value.event) && isDate(value.effectiveOn) && isFee(value.tariff)
    && isNullableAmount(value.feeTaxAmount) && isNullableAmount(value.payableAmount)
}
function isBlocker(value: unknown): value is Blocker {
  return isRow(value) && isText(value.code) && isNullableText(value.portId) && isNullableText(value.portCode)
    && isNullableText(value.portName) && (value.event === null || isEvent(value.event))
    && isDate(value.effectiveOn) && isText(value.reason)
}
function isResolution(value: unknown): value is Resolution {
  return isRow(value) && isTraffic(value.trafficScope) && isPassenger(value.passengerScope) && isText(value.currency)
    && (value.tax === null || isTax(value.tax)) && (value.internalFeeTax === null || isTax(value.internalFeeTax))
    && Array.isArray(value.fees) && value.fees.every(isFeeLine) && isNullableAmount(value.totalFeePerPassenger)
    && Array.isArray(value.blockers) && value.blockers.every(isBlocker)
}
function isCurrentSaleTerms(value: unknown): value is CurrentSaleTerms {
  return isRow(value) && isRevision(value.revision) && isNullableText(value.submittedHash)
    && isNullableText(value.submittedBy) && isNullableInstant(value.submittedAt) && isNullableText(value.reviewedBy)
    && isNullableInstant(value.reviewedAt) && isText(value.planStatus) && isText(value.currency)
    && (value.catalog === null || isResolution(value.catalog)) && (
      value.status === 'MISSING' && (value.terms === null || isPartialTerms(value.terms))
      || (value.status === 'READY' || value.status === 'APPROVED') && isTerms(value.terms)
    )
}
/** Validate without normalizing, deriving status, or changing the signed snapshot JSON. */
function decodeCurrentSaleTerms(value: unknown): CurrentSaleTerms {
  if (!isCurrentSaleTerms(value)) throw invalid()
  return value
}

type CommercialPrice = Omit<CruisePackagePrice, 'status'> & { status: CruisePackagePrice['status'] | 'READY' }
type CommercialOffer = Omit<CruisePackageOffer, 'prices'> & { prices: CommercialPrice[] }
export type CommercialSelection = {
  cruiseId: string; selectionRevision: number; selections: Choice[]
  offers: { product: CommercialOffer; eligiblePriceRevisionId: string | null; planEligibility: CruisePackageOffer['eligibility'] }[]
}

function decodeCommercialSelection(value: CommercialSelection, id: string): CommercialSelection {
  if (!value || value.cruiseId !== id || !isRevision(value.selectionRevision)
    || !Array.isArray(value.offers) || !Array.isArray(value.selections)
    || value.selections.some(item => !item?.offerId || !item.priceRevisionId)) {
    throw new ApiError('Chưa xác minh được lựa chọn gói của chuyến.', 502)
  }
  const offers = value.offers.map(candidate => {
    const raw = candidate.product
    // Reuse the checkout's offer decoder for all shared fields, then restore the V3 wire status.
    const readyPrices = new Set(raw.prices.filter(price => price.status === 'READY').map(price => price.id))
    const decoded = decodeCruisePackageOffer({ ...raw, prices: raw.prices.map(price => price.status === 'READY' ? { ...price, status: 'DRAFT' } : price) })
    const prices = decoded.prices.map((price): CommercialPrice => readyPrices.has(price.id) ? { ...price, status: 'READY' } : price)
    if (decoded.offer.cruiseId !== id || typeof candidate.planEligibility?.eligible !== 'boolean'
      || !Array.isArray(candidate.planEligibility.blockers) || candidate.eligiblePriceRevisionId != null
      && !prices.some(price => price.id === candidate.eligiblePriceRevisionId)) {
      throw new ApiError('Gói hoặc phiên bản giá không khớp chuyến.', 502)
    }
    return { ...candidate, product: { ...decoded, prices } }
  })
  return { ...value, offers }
}

function verified<T>(value: T, valid: boolean): T {
  if (!valid) throw new ApiError('Chưa xác minh được dữ liệu chuẩn bị của chuyến.', 502)
  return value
}

const isDecimalValue = (value: unknown): value is Decimal =>
  (typeof value === 'number' && Number.isFinite(value))
  || (typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value.trim()))
const isNullableDecimal = (value: unknown): value is Decimal | null => value === null || isDecimalValue(value)
const isNullableNonNegativeInt = (value: unknown): value is number | null =>
  value === null || (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
const isNullablePositiveInt = (value: unknown): value is number | null =>
  value === null || (typeof value === 'number' && Number.isSafeInteger(value) && value > 0)
const isNullableRoomsMap = (value: unknown): value is Record<string, number> | null => {
  if (value === null || value === undefined) return true
  if (!isRow(value)) return false
  return Object.entries(value).every(([key, count]) =>
    key.trim().length > 0 && typeof count === 'number' && Number.isSafeInteger(count) && count >= 0)
}

const checkCosts = (value: CostLine[]) => verified(value, Array.isArray(value) && value.every(line => Boolean(line?.lineKey) && isRevision(line.revision)))
const isPackagePriceOption = (row: unknown): row is PackagePriceOption =>
  isRow(row)
  && isText(row.packageId) && row.packageId.trim().length > 0
  && isText(row.packageCode) && row.packageCode.trim().length > 0
  && isText(row.packageName) && row.packageName.trim().length > 0
  && (row.netPriceVnd === undefined || isNullableDecimal(row.netPriceVnd))
  && isText(row.status) && row.status.trim().length > 0

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(item => isText(item) && item.trim().length > 0)

const isForecastMode = (value: unknown): value is ForecastMode =>
  value === 'AUTO' || value === 'MANUAL' || value === 'LEGACY_UNSPECIFIED'
const isOptionalForecastMode = (value: unknown): value is ForecastMode | undefined =>
  value === undefined || value === null || isForecastMode(value)
const checkBusinessCostCategory = (row: unknown): row is BusinessCostCategory =>
  isRow(row)
  && isText(row.code) && row.code.trim().length > 0
  && isText(row.labelVi) && row.labelVi.trim().length > 0
  && isDecimalValue(row.amountVnd)
  && isRevision(row.items)
  && (row.fixedVnd === undefined || isNullableDecimal(row.fixedVnd))
  && (row.variableVnd === undefined || isNullableDecimal(row.variableVnd))
  && isText(row.dataStatus)
  && (row.detailGroups === undefined || Array.isArray(row.detailGroups))

export const checkAssumption = (value: Assumption): Assumption => {
  const rawOptions = (value as unknown as Row)?.packageOptions
  const rawBlockers = (value as unknown as Row)?.blockers
  const rawWarnings = (value as unknown as Row)?.warnings
  const valid = isRow(value)
    && isRevision(value.revision)
    && isNullablePositiveInt(value.minimumOperationalPassengers)
    && isNullableDecimal(value.forecastNetFareVnd)
    && isNullableDecimal(value.forecastAncillaryNetVnd)
    && isNullableText(value.assumptionNote)
    && isNullableRoomsMap(value.forecastRoomsByType)
    && isNullableNonNegativeInt(value.forecastPackageCount ?? null)
    && isNullableDecimal(value.forecastPackageNetVnd ?? null)
    && isNullableDecimal(value.forecastAvgOccupancy ?? null)
    && (value.derivedAvgOccupancy === undefined || isNullableDecimal(value.derivedAvgOccupancy))
    && (value.suggestedPackageCount === undefined || isNullableNonNegativeInt(value.suggestedPackageCount))
    && isOptionalForecastMode(value.roomMixMode)
    && isOptionalForecastMode(value.packageForecastMode)
    && isOptionalForecastMode(value.minPassengersMode)
    && (value.recommendedRoomsByType === undefined || isNullableRoomsMap(value.recommendedRoomsByType))
    && (value.effectiveRoomsByType === undefined || isNullableRoomsMap(value.effectiveRoomsByType))
    && (value.recommendedPackageCount === undefined || isNullableNonNegativeInt(value.recommendedPackageCount))
    && (value.effectivePackageCount === undefined || isNullableNonNegativeInt(value.effectivePackageCount))
    && (value.recommendedPackageNetVnd === undefined || isNullableDecimal(value.recommendedPackageNetVnd))
    && (value.effectivePackageNetVnd === undefined || isNullableDecimal(value.effectivePackageNetVnd))
    && (value.recommendedMinimumOperationalPassengers === undefined || isNullablePositiveInt(value.recommendedMinimumOperationalPassengers))
    && (value.effectiveMinimumOperationalPassengers === undefined || isNullablePositiveInt(value.effectiveMinimumOperationalPassengers))
    && (rawOptions === undefined || rawOptions === null || (
      Array.isArray(rawOptions)
      && rawOptions.every(isPackagePriceOption)
      && new Set(rawOptions.map(opt => opt.packageId)).size === rawOptions.length
    ))
    && (rawBlockers === undefined || rawBlockers === null || isStringArray(rawBlockers))
    && (rawWarnings === undefined || rawWarnings === null || isStringArray(rawWarnings))
  verified(value, valid)
  return {
    ...value,
    forecastRoomsByType: value.forecastRoomsByType ?? null,
    forecastPackageCount: value.forecastPackageCount ?? null,
    forecastPackageNetVnd: value.forecastPackageNetVnd ?? null,
    forecastAvgOccupancy: value.forecastAvgOccupancy ?? null,
    derivedAvgOccupancy: value.derivedAvgOccupancy ?? null,
    suggestedPackageCount: value.suggestedPackageCount ?? null,
    packageOptions: Array.isArray(rawOptions) ? rawOptions.map(opt => ({ ...opt, netPriceVnd: opt.netPriceVnd ?? null })) : [],
    blockers: Array.isArray(rawBlockers) ? rawBlockers : [],
    warnings: Array.isArray(rawWarnings) ? rawWarnings : [],
  }
}
const checkCostGroup = (row: unknown): row is SupplyCostGroup =>
  isRow(row)
  && isText(row.group)
  && row.group.trim().length > 0
  && isDecimalValue(row.amountVnd)
  && isRevision(row.items)
  && (row.fixedVnd === undefined || isNullableDecimal(row.fixedVnd))
  && (row.variableVnd === undefined || isNullableDecimal(row.variableVnd))

const normalizeCostGroup = (row: SupplyCostGroup): SupplyCostGroup => ({
  group: row.group,
  amountVnd: row.amountVnd,
  items: row.items,
  fixedVnd: row.fixedVnd ?? null,
  variableVnd: row.variableVnd ?? null,
})

export const checkForecast = (value: Forecast): Forecast => {
  const groups = value?.costGroups
  const categories = value?.costCategories
  const rawBlockers = (value as unknown as Row)?.blockers
  const rawWarnings = (value as unknown as Row)?.warnings
  const valid = isRow(value)
    && ['COMPLETE', 'INCOMPLETE', 'NO_FINITE_BREAK_EVEN'].includes(value.status)
    && isNullableNonNegativeInt(value.passengers)
    && isNullablePositiveInt(value.minimumOperationalPassengers)
    && isNullableDecimal(value.fixedVnd)
    && isNullableDecimal(value.variablePerPassengerVnd)
    && isNullableDecimal(value.projectedCostVnd)
    && (value.projectedMenuRevenueVnd === undefined || isNullableDecimal(value.projectedMenuRevenueVnd))
    && (value.roomRevenueVnd === undefined || isNullableDecimal(value.roomRevenueVnd))
    && (value.packageRevenueVnd === undefined || isNullableDecimal(value.packageRevenueVnd))
    && (value.ancillaryRevenueVnd === undefined || isNullableDecimal(value.ancillaryRevenueVnd))
    && (value.totalRevenueVnd === undefined || isNullableDecimal(value.totalRevenueVnd))
    && (value.projectedProfitVnd === undefined || isNullableDecimal(value.projectedProfitVnd))
    && (value.profitMarginPercent === undefined || isNullableDecimal(value.profitMarginPercent))
    && (value.derivedAvgOccupancy === undefined || isNullableDecimal(value.derivedAvgOccupancy))
    && (value.plannedRoomsTotal === undefined || isNullableNonNegativeInt(value.plannedRoomsTotal))
    && (value.plannedRoomMaxCapacity === undefined || isNullableNonNegativeInt(value.plannedRoomMaxCapacity))
    && (value.suggestedPackageCount === undefined || isNullableNonNegativeInt(value.suggestedPackageCount))
    && (value.packagePriceBasis === undefined || isNullableText(value.packagePriceBasis))
    && (value.breakEvenNote === undefined || isNullableText(value.breakEvenNote))
    && (rawBlockers === undefined || rawBlockers === null || isStringArray(rawBlockers))
    && (rawWarnings === undefined || rawWarnings === null || isStringArray(rawWarnings))
    && isOptionalForecastMode(value.roomMixMode)
    && isOptionalForecastMode(value.packageForecastMode)
    && isOptionalForecastMode(value.operatingBudgetMode)
    && isOptionalForecastMode(value.minPassengersMode)
    && (value.recommendedOperatingBudgetVnd === undefined || isNullableDecimal(value.recommendedOperatingBudgetVnd))
    && (value.effectiveOperatingBudgetVnd === undefined || isNullableDecimal(value.effectiveOperatingBudgetVnd))
    && (value.recommendedMinimumOperationalPassengers === undefined || isNullablePositiveInt(value.recommendedMinimumOperationalPassengers))
    && (value.effectiveMinimumOperationalPassengers === undefined || isNullablePositiveInt(value.effectiveMinimumOperationalPassengers))
    && isNullableDecimal(value.contributionVnd)
    && isNullableDecimal(value.breakEvenPassengers)
    && isNullableDecimal(value.requiredAverageNetVnd)
    && (groups === undefined || (Array.isArray(groups) && groups.every(checkCostGroup)))
    && (categories === undefined || (Array.isArray(categories) && categories.every(checkBusinessCostCategory)))
  verified(value, valid)
  return {
    ...value,
    roomRevenueVnd: value.roomRevenueVnd ?? null,
    packageRevenueVnd: value.packageRevenueVnd ?? null,
    ancillaryRevenueVnd: value.ancillaryRevenueVnd ?? null,
    totalRevenueVnd: value.totalRevenueVnd ?? null,
    projectedProfitVnd: value.projectedProfitVnd ?? null,
    profitMarginPercent: value.profitMarginPercent ?? null,
    derivedAvgOccupancy: value.derivedAvgOccupancy ?? null,
    plannedRoomsTotal: value.plannedRoomsTotal ?? null,
    plannedRoomMaxCapacity: value.plannedRoomMaxCapacity ?? null,
    suggestedPackageCount: value.suggestedPackageCount ?? null,
    packagePriceBasis: value.packagePriceBasis ?? null,
    breakEvenNote: value.breakEvenNote ?? null,
    blockers: Array.isArray(rawBlockers) ? rawBlockers : [],
    warnings: Array.isArray(rawWarnings) ? rawWarnings : [],
    costGroups: groups === undefined ? undefined : groups.map(normalizeCostGroup),
    costCategories: categories === undefined ? undefined : categories.map(cat => ({
      ...cat,
      fixedVnd: cat.fixedVnd ?? null,
      variableVnd: cat.variableVnd ?? null,
      detailGroups: Array.isArray(cat.detailGroups) ? cat.detailGroups : [],
    })),
  }
}
const checkSupply = (value: SupplyCosts): SupplyCosts => {
  const rawGroups = value?.costGroups
  const rawCategories = value?.costCategories
  const valid = isRow(value)
    && ['AVAILABLE', 'INCOMPLETE', 'NO_SELECTIONS'].includes(value.status)
    && isRevision(value.missingPriceCount)
    && Array.isArray(value.totals)
    && value.totals.every(row => Boolean(row?.currency) && Boolean(row.component) && isDecimalValue(row.amount) && isRevision(row.assignments))
    && (rawGroups === undefined || (Array.isArray(rawGroups) && rawGroups.every(checkCostGroup)))
    && (rawCategories === undefined || (Array.isArray(rawCategories) && rawCategories.every(checkBusinessCostCategory)))
    && (value.totalCostVnd === undefined || isNullableDecimal(value.totalCostVnd))
  verified(value, valid)
  return {
    ...value,
    costGroups: Array.isArray(rawGroups) ? rawGroups.map(normalizeCostGroup) : [],
    costCategories: Array.isArray(rawCategories) ? rawCategories : undefined,
    totalCostVnd: value.totalCostVnd ?? null,
  }
}
const checkCabins = (value: CabinProposal[]) => verified(value, Array.isArray(value)
  && value.every(row => Boolean(row?.cabinType) && isRevision(row.revision) && typeof row.stale === 'boolean'))
const isRegulationDoc = (row: unknown): row is RegulationDocument =>
  isRow(row)
  && isText(row.id)
  && row.id.trim().length > 0
  && typeof row.titleVi === 'string'
  && typeof row.contentVi === 'string'
  && typeof row.version === 'number'
  && Number.isSafeInteger(row.version)
  && row.version >= 1
  && ['ALL', 'DOMESTIC', 'INTERNATIONAL'].includes(String(row.scope))
  && typeof row.effectiveFrom === 'string'
  && (row.effectiveTo === null || row.effectiveTo === undefined || typeof row.effectiveTo === 'string')

const checkRegulationVersion = (value: unknown, expectedId: string): RegulationDocument => {
  verified(value, isRegulationDoc(value) && value.id === expectedId)
  const doc = value as RegulationDocument
  return { ...doc, effectiveTo: doc.effectiveTo ?? null }
}

const checkRegulations = (value: unknown): RegulationDocuments => {
  const row = isRow(value) ? value : null
  const validCore = Boolean(
    row
    && isRevision(row.privateRevision)
    && isNullableText(row.privateContent)
    && Array.isArray(row.documents)
    && row.documents.every(isRegulationDoc),
  )
  const rawScope = row?.plannedScope
  const validScope = rawScope === undefined || rawScope === null || ['ALL', 'DOMESTIC', 'INTERNATIONAL'].includes(String(rawScope))
  const validEffectiveDate = row?.effectiveDate === undefined || isNullableText(row.effectiveDate)
  const validPlanStatus = row?.planStatus === undefined || isNullableText(row.planStatus)
  const validReadOnlyReason = row?.readOnlyReason === undefined || isNullableText(row.readOnlyReason)
  const validBlockers = row?.blockers === undefined || row?.blockers === null
    || (Array.isArray(row.blockers) && row.blockers.every(item => typeof item === 'string'))
  verified(value, validCore && validScope && validEffectiveDate && validPlanStatus && validReadOnlyReason && validBlockers)
  const validRow = row!
  return {
    privateRevision: validRow.privateRevision as number,
    privateContent: validRow.privateContent as string | null,
    documents: (validRow.documents as RegulationDocument[]).map(doc => ({ ...doc, effectiveTo: doc.effectiveTo ?? null })),
    plannedScope: rawScope === 'ALL' || rawScope === 'DOMESTIC' || rawScope === 'INTERNATIONAL' ? rawScope : null,
    effectiveDate: typeof validRow.effectiveDate === 'string' && validRow.effectiveDate.trim() ? validRow.effectiveDate.trim() : null,
    planStatus: typeof validRow.planStatus === 'string' && validRow.planStatus.trim() ? validRow.planStatus.trim() : null,
    // Fail-closed: missing or malformed editable is null (unverified), never defaulted to true.
    editable: typeof validRow.editable === 'boolean' ? validRow.editable : null,
    readOnlyReason: typeof validRow.readOnlyReason === 'string' && validRow.readOnlyReason.trim() ? validRow.readOnlyReason.trim() : null,
    synced: typeof validRow.synced === 'boolean' ? validRow.synced : null,
    blockers: Array.isArray(validRow.blockers) ? (validRow.blockers as string[]) : [],
  }
}

type RawCabinSummary = { cabinType?: unknown; capacity?: unknown; status?: unknown }
type RawCabinPage = { content?: unknown; totalPages?: unknown }

const isNonNegativeInt = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

export function decodeCruiseInventorySummary(
  raw: unknown,
  expectedCruiseId: string,
  expectedShipId?: string | null,
): CruiseInventorySummary {
  function fail(message = 'Chưa xác minh được tổng hợp tồn phòng của chuyến.'): never {
    throw new ApiError(message, 502)
  }
  if (!isRow(raw)) fail()
  const row = raw as Row
  if (!isText(row.cruiseId) || row.cruiseId !== expectedCruiseId) {
    fail('Tổng hợp tồn phòng không khớp mã chuyến khởi hành.')
  }
  const shipId = row.shipId === null || row.shipId === undefined ? null : isText(row.shipId) && row.shipId.trim() ? row.shipId.trim() : null
  if (row.shipId !== null && row.shipId !== undefined && !isText(row.shipId)) fail()
  // HF05-A: When an assigned ship is expected, missing or mismatched shipId must fail closed.
  if (expectedShipId) {
    if (!shipId) {
      fail('Tổng hợp tồn phòng thiếu định danh tàu đang gán cho chuyến.')
    }
    if (shipId !== expectedShipId) {
      fail('Tổng hợp tồn phòng không khớp tàu đang gán cho chuyến.')
    }
  }
  if (
    !isNonNegativeInt(row.physicalCapacity)
    || !isNonNegativeInt(row.totalCabins)
    || !isNonNegativeInt(row.operationalCabins)
    || !isNonNegativeInt(row.blockedCabins)
  ) {
    fail()
  }
  const rawList = row.cabinTypeInventory
  if (!Array.isArray(rawList)) {
    throw new ApiError('Chưa xác minh được danh sách tồn phòng theo loại phòng.', 502)
  }
  const seen = new Set<string>()
  let allHaveForecastLimits = rawList.length > 0
  const cabinTypeInventory: ShipCabinInventoryByType[] = []
  for (const item of rawList) {
    if (!isRow(item)) fail()
    const rawType = item.cabinType
    if (!isText(rawType) || !rawType.trim()) fail()
    const cabinType = rawType.trim().toUpperCase()
    if (seen.has(cabinType)) fail('Danh sách tổng hợp tồn phòng có loại phòng bị trùng lặp.')
    seen.add(cabinType)

    if (!isNonNegativeInt(item.totalCabins)) fail()
    const total = item.totalCabins
    const operational = isNonNegativeInt(item.operationalCabins)
      ? item.operationalCabins
      : isNonNegativeInt(item.availableCabins)
        ? item.availableCabins
        : total
    // HF05-B: Decode totalSlots as operational slot capacity; never fabricate totalCabins * 2 as verified physical capacity.
    const operationalSlotCapacity = isNonNegativeInt(item.totalSlots) ? item.totalSlots : null
    const physicalCap = isNonNegativeInt(item.totalCapacity)
      ? item.totalCapacity
      : isNonNegativeInt(item.physicalCapacity)
        ? item.physicalCapacity
        : null

    const hasAnyAdditive = (
      item.availableSingleCabins !== undefined
      || item.availableDoubleCabins !== undefined
      || item.maxForecastRooms !== undefined
      || item.maxForecastPassengers !== undefined
    )
    let availableSingleCabins: number | null = null
    let availableDoubleCabins: number | null = null
    let maxForecastRooms: number | null = null
    let maxForecastPassengers: number | null = null
    let hasForecastLimits = false

    if (hasAnyAdditive) {
      const allPresent = (
        item.availableSingleCabins !== null && item.availableSingleCabins !== undefined
        && item.availableDoubleCabins !== null && item.availableDoubleCabins !== undefined
        && item.maxForecastRooms !== null && item.maxForecastRooms !== undefined
        && item.maxForecastPassengers !== null && item.maxForecastPassengers !== undefined
      )
      const allNull = (
        (item.availableSingleCabins === null || item.availableSingleCabins === undefined)
        && (item.availableDoubleCabins === null || item.availableDoubleCabins === undefined)
        && (item.maxForecastRooms === null || item.maxForecastRooms === undefined)
        && (item.maxForecastPassengers === null || item.maxForecastPassengers === undefined)
      )
      if (!allPresent && !allNull) {
        fail('Dữ liệu giới hạn phòng đơn/đôi dự báo không đầy đủ.')
      }
      if (allPresent) {
        if (
          !isNonNegativeInt(item.availableSingleCabins)
          || !isNonNegativeInt(item.availableDoubleCabins)
          || !isNonNegativeInt(item.maxForecastRooms)
          || !isNonNegativeInt(item.maxForecastPassengers)
        ) {
          fail('Giới hạn phòng đơn/đôi dự báo phải là số nguyên không âm.')
        }
        if (item.maxForecastRooms !== item.availableSingleCabins + item.availableDoubleCabins) {
          fail('Tổng số phòng dự báo tối đa không khớp tổng phòng đơn và phòng đôi.')
        }
        if (item.maxForecastPassengers !== item.availableSingleCabins + 2 * item.availableDoubleCabins) {
          fail('Sức chứa khách dự báo tối đa không khớp công thức phòng đơn + 2 × phòng đôi.')
        }
        if (item.maxForecastRooms > total) {
          fail('Số phòng dự báo tối đa vượt quá tổng số phòng của loại phòng.')
        }
        availableSingleCabins = item.availableSingleCabins
        availableDoubleCabins = item.availableDoubleCabins
        maxForecastRooms = item.maxForecastRooms
        maxForecastPassengers = item.maxForecastPassengers
        hasForecastLimits = true
      } else {
        allHaveForecastLimits = false
      }
    } else {
      allHaveForecastLimits = false
    }

    cabinTypeInventory.push({
      cabinType,
      physicalCount: total,
      sellableCount: operational,
      maxCapacityPerRoom: availableDoubleCabins != null ? (availableDoubleCabins > 0 ? 2 : 1) : 2,
      totalPhysicalCapacity: physicalCap,
      operationalSlotCapacity,
      availableSingleCabins,
      availableDoubleCabins,
      maxForecastRooms,
      maxForecastPassengers,
      hasForecastLimits,
    })
  }
  cabinTypeInventory.sort((a, b) => a.cabinType.localeCompare(b.cabinType))
  return {
    cruiseId: row.cruiseId as string,
    cruiseCode: isText(row.cruiseCode) ? row.cruiseCode : null,
    shipId,
    shipName: isText(row.shipName) ? row.shipName : null,
    physicalCapacity: row.physicalCapacity as number,
    totalCabins: row.totalCabins as number,
    operationalCabins: row.operationalCabins as number,
    blockedCabins: row.blockedCabins as number,
    cabinTypeInventory,
    hasForecastLimits: allHaveForecastLimits,
  }
}

async function fetchCruiseInventorySummary(
  cruiseId: string,
  expectedShipId?: string | null,
  signal?: AbortSignal,
): Promise<CruiseInventorySummary> {
  const res = await apiRequest<unknown>(`/cruise/${encodeURIComponent(cruiseId)}/inventory-summary`, { signal })
  return decodeCruiseInventorySummary(res, cruiseId, expectedShipId)
}

async function fetchShipCabinInventory(shipId: string, signal?: AbortSignal): Promise<ShipCabinInventoryByType[]> {
  const rows: RawCabinSummary[] = []
  let page = 0
  let totalPages = 1
  while (page < totalPages && page < 50) {
    const res = await apiRequest<RawCabinPage>(`/cabins/by-ship/${encodeURIComponent(shipId)}`, {
      query: { page, size: 100 },
      signal,
    })
    if (!res || !Array.isArray(res.content)) {
      throw new ApiError('Chưa xác minh được danh sách phòng vật lý của tàu.', 502)
    }
    rows.push(...(res.content as RawCabinSummary[]))
    totalPages = typeof res.totalPages === 'number' && Number.isSafeInteger(res.totalPages) && res.totalPages >= 0 ? res.totalPages : 1
    page += 1
  }
  const byType = new Map<string, ShipCabinInventoryByType>()
  for (const row of rows) {
    if (typeof row?.cabinType !== 'string' || !row.cabinType.trim()) continue
    const code = row.cabinType.trim().toUpperCase()
    const cap = typeof row.capacity === 'number' && Number.isSafeInteger(row.capacity) && row.capacity > 0 ? row.capacity : 2
    const sellable = row.status === 'AVAILABLE' ? 1 : 0
    const existing = byType.get(code)
    if (existing) {
      existing.physicalCount += 1
      existing.sellableCount += sellable
      existing.maxCapacityPerRoom = Math.max(existing.maxCapacityPerRoom, cap)
      existing.totalPhysicalCapacity = (existing.totalPhysicalCapacity ?? 0) + cap
    } else {
      byType.set(code, {
        cabinType: code,
        physicalCount: 1,
        sellableCount: sellable,
        maxCapacityPerRoom: cap,
        totalPhysicalCapacity: cap,
      })
    }
  }
  return Array.from(byType.values()).sort((a, b) => a.cabinType.localeCompare(b.cabinType))
}

const preparationPath = (id: string) => `/cruises/${encodeURIComponent(id)}/preparation`
const planPath = (id: string) => `/cruise-plans/${encodeURIComponent(id)}`

export const programGroups = [
  ['activities', 'Hoạt động trên tàu'],
  ['excursions', 'Tour trên bờ'],
  ['serving-windows', 'Dịch vụ'],
] as const
export type ProgramKind = typeof programGroups[number][0]
export type ProgramResult = {
  id: string; name: string; startsAt?: string; endsAt?: string; location?: string | null
  capacity?: number | null; price?: number | null; currency?: string | null
  cruiseStopId?: string | null
}
export type ProgramResults = Record<ProgramKind, { rows: ProgramResult[] | null; error: Error | null }>

async function programGroup(id: string, kind: ProgramKind, signal: AbortSignal): Promise<ProgramResult[]> {
  const rows = await apiRequest<unknown>(`${planPath(id)}/${kind}`, { signal })
  if (kind === 'activities') return decodeActivities(rows as ScopedActivity[], id)
    .map(row => ({ ...row, startsAt: row.startTime, endsAt: row.endTime, currency: row.currencyCode }))
  if (kind === 'excursions') return decodeCommercialExcursions(rows as ExcursionCommercial[])
  const list = rows as ProgramResult[]
  return verified(list, Array.isArray(list) && list.every(row => typeof row?.id === 'string' && typeof row.name === 'string'))
}

export const crmV3Api = {
  async programResults(id: string, signal: AbortSignal): Promise<ProgramResults> {
    const results = await Promise.allSettled(programGroups.map(([kind]) => programGroup(id, kind, signal)))
    const asGroup = (result: PromiseSettledResult<ProgramResult[]>) => result.status === 'fulfilled'
      ? { rows: result.value, error: null }
      : { rows: null, error: result.reason instanceof Error ? result.reason : new Error('Chưa tải được kết quả chương trình.') }
    return { activities: asGroup(results[0]), excursions: asGroup(results[1]), 'serving-windows': asGroup(results[2]) }
  },
  async supplierNames(signal: AbortSignal) {
    const values = await apiRequest<{ supplierId: string; supplierName: string }[]>('/suppliers', { signal })
    return verified(values, Array.isArray(values)
      && values.every(row => typeof row?.supplierId === 'string' && typeof row.supplierName === 'string'))
  },
  costLines: (id: string, signal: AbortSignal) => apiRequest<CostLine[]>(`${preparationPath(id)}/cost-lines`, { signal }).then(checkCosts),
  saveCost: (id: string, body: CostInput) => apiRequest<CostLine>(`${preparationPath(id)}/cost-lines`, { method: 'PUT', body })
    .then(value => verified(value, Boolean(value?.lineKey) && (!body.lineKey || value.lineKey === body.lineKey) && isRevision(value.revision))),
  assumption: (id: string, signal: AbortSignal) => apiRequest<Assumption>(`${preparationPath(id)}/economics-assumption`, { signal }).then(checkAssumption),
  saveAssumption: (id: string, body: AssumptionInput) => apiRequest<Assumption>(`${preparationPath(id)}/economics-assumption`, { method: 'PUT', body })
    .then(checkAssumption)
    .then(value => verified(value, value.revision === body.expectedRevision + 1)),
  resetAssumptionGroup: (id: string, group: AssumptionResetGroup, expectedRevision: number) =>
    apiRequest<Assumption>(`${preparationPath(id)}/economics-assumption/${encodeURIComponent(group)}/reset`, {
      method: 'POST',
      body: { expectedRevision },
    })
      .then(checkAssumption)
      .then(value => verified(value, value.revision === expectedRevision + 1)),
  cruiseInventorySummary: fetchCruiseInventorySummary,
  shipCabinInventory: fetchShipCabinInventory,
  forecast: (id: string, signal: AbortSignal) => apiRequest<Forecast>(`${preparationPath(id)}/economics-forecast`, { signal }).then(checkForecast),
  supplyCosts: (id: string, signal: AbortSignal) => apiRequest<SupplyCosts>(`${preparationPath(id)}/supply-costs`, { signal }).then(checkSupply),
  serviceSupply: (id: string, signal: AbortSignal): Promise<SupplySelection[]> =>
    apiRequest<unknown>(`${planPath(id)}/service-supply`, { signal }).then(decodeServiceSupply),
  cabinProposals: (id: string, signal: AbortSignal) => apiRequest<CabinProposal[]>(`${planPath(id)}/cabin-rate-proposals`, { signal }).then(checkCabins),
  saveCabinProposal: (id: string, cabinType: string, body: { expectedRevision: number; enteredRoomAmountVnd: string; reason: string }) =>
    apiRequest<CabinProposal[]>(`${planPath(id)}/cabin-rate-proposals/${encodeURIComponent(cabinType)}`, { method: 'PUT', body })
      .then(checkCabins).then(value => verified(value, value.some(row => row.cabinType === cabinType && row.enteredRoomAmountVnd != null && !row.stale))),
  regulations: (id: string, signal: AbortSignal) => apiRequest<unknown>(`${planPath(id)}/regulation-documents`, { signal }).then(checkRegulations),
  regulationVersion: (id: string, documentVersionId: string, signal?: AbortSignal) =>
    apiRequest<unknown>(`${planPath(id)}/regulation-documents/versions/${encodeURIComponent(documentVersionId)}`, { signal })
      .then(value => checkRegulationVersion(value, documentVersionId)),
  saveRegulations: (id: string, revision: number, content: string) => {
    // BE RegulationDocumentService.saveCruiseDocuments normalizes null/blank content to null.
    const expectedContent = content.trim().length === 0 ? null : content
    return apiRequest<unknown>(`${planPath(id)}/regulation-documents`, { method: 'PUT', ifMatch: revision, body: { content } })
      .then(checkRegulations)
      .then(value => verified(value, value.privateRevision === revision + 1 && value.privateContent === expectedContent))
  },
  async packages(id: string, signal?: AbortSignal, write?: { expectedSelectionRevision: number; selections: Choice[] }) {
    const value = decodeCommercialSelection(await apiRequest<CommercialSelection>(`${planPath(id)}/cruise-packages`,
      write ? { method: 'PUT', body: write } : { signal }), id)
    if (write && (value.selectionRevision !== write.expectedSelectionRevision + 1 || value.selections.length !== write.selections.length
      || write.selections.some(choice => !value.selections.some(row => row.offerId === choice.offerId && row.priceRevisionId === choice.priceRevisionId)))) {
      throw new ApiError('Chưa đối chiếu được lựa chọn gói đã lưu.', 502)
    }
    return value
  },
  saleTerms: (id: string, signal: AbortSignal) =>
    apiRequest<unknown>(`${planPath(id)}/commercial-terms/sale`, { signal }).then(decodeCurrentSaleTerms),
}
