import { ApiError, apiRequest } from '@/shared/api'

export type Applicability = 'APPLICABLE' | 'NOT_APPLICABLE'
export type Charge = { applicability: Applicability; value: number | null; reason: string | null; evidence: string | null }
export type Terms = { tax: Charge; portFee: Charge }
const states = ['MISSING', 'DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'RETURNED'] as const
export type SaleTerms = { currency?: 'VND' | 'USD'; planStatus?: string; revision: number; status: typeof states[number]; terms: Terms | null; submittedBy: string | null; submittedAt: string | null; reviewedAt: string | null }
export type TrafficScope = 'DOMESTIC' | 'INTERNATIONAL'
export type PassengerScope = 'CRUISE_PASSENGER' | 'LOCAL_TOURIST_PASSAGE'
export type ChargeEvent = 'ARRIVAL' | 'DEPARTURE'
export type SourceKind = 'PUBLISHED' | 'CONTRACT' | 'INTERNAL_POLICY'
type CatalogSource = {
  nameVi: string; nameEn: string; effectiveFrom: string; effectiveTo: string | null
  active: boolean; sourceRef: string; applicabilityNote: string
}
export type TaxInput = CatalogSource & { taxCode: string; countryCode: string; rate: number; sourceUrl: string }
export type FeeInput = CatalogSource & {
  portId: string; feeCode: string; trafficScope: TrafficScope; passengerScope: PassengerScope
  chargeEvent: ChargeEvent; amount: number; currencyCode: 'VND' | 'USD'; vatIncluded: boolean
  sourceUrl: string | null; sourceKind: SourceKind
}
export type Tax = { id: string; data: TaxInput; updatedAt: string }
export type Fee = { id: string; data: FeeInput; updatedAt: string }
export type FeeLine = {
  stopId: string | null; portId: string; portCode: string; portName: string; event: ChargeEvent
  effectiveOn: string; tariff: Fee; feeTaxAmount: number | null; payableAmount: number | null
}
export type Blocker = {
  code: string; portId: string | null; portCode: string | null; portName: string | null
  event: ChargeEvent | null; effectiveOn: string; reason: string
}
export type Resolution = {
  trafficScope: TrafficScope; passengerScope: PassengerScope; currency: string
  tax: Tax | null; internalFeeTax: Tax | null; fees: FeeLine[]
  totalFeePerPassenger: number | null; blockers: Blocker[]
}
export type CurrentTerms = { tax: Charge | null; portFee: Charge | null }
type CurrentView = {
  revision: number; submittedHash: string | null; submittedBy: string | null; submittedAt: string | null
  reviewedBy: string | null; reviewedAt: string | null; planStatus: string; currency: string
  catalog: Resolution | null
}
export type CurrentSaleTerms = CurrentView & (
  { status: 'MISSING'; terms: CurrentTerms | null }
  | { status: 'READY' | 'APPROVED'; terms: Terms }
)
// Old audit snapshots predate catalog and some View metadata. Keep their own currency, if present.
export type HistoricalSaleTerms = SaleTerms & {
  catalog?: Resolution | null; submittedHash?: string | null; reviewedBy?: string | null
}
export type History = { actorId: string; action: string; recordedAt: string; evidence: { snapshot: HistoricalSaleTerms; reason: string } }

const invalid = () => new ApiError('Phản hồi điều kiện mở bán chưa đầy đủ.', 502)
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
export function decodeSaleTermsResolution(value: unknown): Resolution {
  if (!isResolution(value)) throw invalid()
  return value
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
export function decodeCurrentSaleTerms(value: unknown): CurrentSaleTerms {
  if (!isCurrentSaleTerms(value)) throw invalid()
  return value
}
function isHistoricalSaleTerms(value: unknown): value is HistoricalSaleTerms {
  return isRow(value) && isRevision(value.revision)
    && states.some(state => state === value.status) && (value.terms === null || isTerms(value.terms))
    && isNullableText(value.submittedBy) && isNullableInstant(value.submittedAt) && isNullableInstant(value.reviewedAt)
    && (value.currency === undefined || isCurrency(value.currency))
    && (value.planStatus === undefined || isText(value.planStatus))
    && (value.submittedHash === undefined || isNullableText(value.submittedHash))
    && (value.reviewedBy === undefined || isNullableText(value.reviewedBy))
    && (value.catalog === undefined || value.catalog === null || isResolution(value.catalog))
}
export function decodeHistoricalSaleTerms(value: unknown): HistoricalSaleTerms {
  if (!isHistoricalSaleTerms(value)) throw invalid()
  return value
}
function isHistory(value: unknown): value is History {
  return isRow(value) && isText(value.actorId) && isText(value.action) && isInstant(value.recordedAt)
    && isRow(value.evidence) && isHistoricalSaleTerms(value.evidence.snapshot) && isText(value.evidence.reason)
}
export function decodeSaleTermsHistory(value: unknown): History[] {
  if (!Array.isArray(value) || !value.every(isHistory)) throw invalid()
  return value
}

const path = (id: string) => `/cruise-plans/${encodeURIComponent(id)}/commercial-terms/sale`
export const saleTermsApi = {
  readCurrent: (id: string, signal?: AbortSignal): Promise<CurrentSaleTerms> =>
    apiRequest<unknown>(path(id), { signal }).then(decodeCurrentSaleTerms),
  history: async (id: string, signal?: AbortSignal) => {
    return decodeSaleTermsHistory(await apiRequest<unknown>(path(id) + '/history', { signal }))
  },
}
