import { ApiError, apiRequest, type useReadQuery } from '@/shared/api'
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
export type Assumption = {
  revision: number; minimumOperationalPassengers: number | null; forecastNetFareVnd: Decimal | null
  forecastAncillaryNetVnd: Decimal | null; assumptionNote: string | null
}
export type Forecast = {
  status: 'COMPLETE' | 'INCOMPLETE' | 'NO_FINITE_BREAK_EVEN'
  passengers: number | null; minimumOperationalPassengers: number | null; fixedVnd: Decimal | null
  variablePerPassengerVnd: Decimal | null; projectedCostVnd: Decimal | null; contributionVnd: Decimal | null
  breakEvenPassengers: Decimal | null; requiredAverageNetVnd: Decimal | null
}
export type SupplyCosts = {
  status: 'AVAILABLE' | 'INCOMPLETE' | 'NO_SELECTIONS'; missingPriceCount: number
  totals: { currency: string; component: string; amount: Decimal; assignments: number }[]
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
  contentEn?: string | null
  contentFormat?: string
  status?: 'DRAFT' | 'PUBLISHED' | 'RETIRED'
  publishedAt?: string | null
}
export type RegulationDocuments = {
  privateRevision: number; privateContent: string | null; documents: RegulationDocument[]
}

const isRevision = (value: number) => Number.isSafeInteger(value) && value >= 0

function verified<T>(value: T, valid: boolean): T {
  if (!valid) throw new ApiError('Chưa xác minh được dữ liệu chuẩn bị của chuyến.', 502)
  return value
}

const checkCosts = (value: CostLine[]) => verified(value, Array.isArray(value) && value.every(line => Boolean(line?.lineKey) && isRevision(line.revision)))
const checkAssumption = (value: Assumption) => verified(value, Boolean(value) && isRevision(value.revision))
const checkForecast = (value: Forecast) => verified(value, Boolean(value) && ['COMPLETE', 'INCOMPLETE', 'NO_FINITE_BREAK_EVEN'].includes(value.status))
const checkSupply = (value: SupplyCosts) => verified(value, Boolean(value) && ['AVAILABLE', 'INCOMPLETE', 'NO_SELECTIONS'].includes(value.status)
  && isRevision(value.missingPriceCount) && Array.isArray(value.totals) && value.totals.every(row => Boolean(row?.currency) && Boolean(row.component) && isRevision(row.assignments)
    && (typeof row.amount === 'number' && Number.isFinite(row.amount) || typeof row.amount === 'string' && /^-?\d+(?:\.\d+)?$/.test(row.amount))))
const checkCabins = (value: CabinProposal[]) => verified(value, Array.isArray(value)
  && value.every(row => Boolean(row?.cabinType) && isRevision(row.revision) && typeof row.stale === 'boolean'))
const isScope = (value: unknown): value is RegulationDocument['scope'] =>
  value === 'ALL' || value === 'DOMESTIC' || value === 'INTERNATIONAL'
const checkRegulations = (value: RegulationDocuments) => verified(value, Boolean(value) && isRevision(value.privateRevision)
  && (value.privateContent === null || typeof value.privateContent === 'string') && Array.isArray(value.documents)
  && value.documents.every(row => Boolean(row?.id) && typeof row.id === 'string'
    && typeof row.titleVi === 'string' && typeof row.contentVi === 'string'
    && Number.isSafeInteger(row.version) && row.version >= 1
    && isScope(row.scope) && typeof row.effectiveFrom === 'string'
    && (row.effectiveTo === null || typeof row.effectiveTo === 'string')
    && (row.documentCode === undefined || typeof row.documentCode === 'string')))

const preparationPath = (id: string) => `/cruises/${encodeURIComponent(id)}/preparation`
const planPath = (id: string) => `/cruise-plans/${encodeURIComponent(id)}`

export const programGroups = [
  ['activities', 'Hoạt động trên tàu'], ['excursions', 'Tour trên bờ'], ['serving-windows', 'Dịch vụ'],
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
  saveAssumption: (id: string, body: {
    expectedRevision: number; minimumOperationalPassengers: number | null
    forecastNetFareVnd: string | null; forecastAncillaryNetVnd: string | null; assumptionNote: string
  }) => apiRequest<Assumption>(`${preparationPath(id)}/economics-assumption`, { method: 'PUT', body })
    .then(value => verified(value, Boolean(value) && value.revision === body.expectedRevision + 1)),
  forecast: (id: string, signal: AbortSignal) => apiRequest<Forecast>(`${preparationPath(id)}/economics-forecast`, { signal }).then(checkForecast),
  supplyCosts: (id: string, signal: AbortSignal) => apiRequest<SupplyCosts>(`${preparationPath(id)}/supply-costs`, { signal }).then(checkSupply),
  serviceSupply: (id: string, signal: AbortSignal): Promise<SupplySelection[]> => apiRequest<unknown>(`${planPath(id)}/service-supply`, { signal }).then(decodeServiceSupply),
  cabinProposals: (id: string, signal: AbortSignal) => apiRequest<CabinProposal[]>(`${planPath(id)}/cabin-rate-proposals`, { signal }).then(checkCabins),
  saveCabinProposal: (id: string, cabinType: string, body: { expectedRevision: number; enteredRoomAmountVnd: string; reason: string }) =>
    apiRequest<CabinProposal[]>(`${planPath(id)}/cabin-rate-proposals/${encodeURIComponent(cabinType)}`, { method: 'PUT', body })
      .then(checkCabins).then(value => verified(value, value.some(row => row.cabinType === cabinType && row.enteredRoomAmountVnd != null && !row.stale))),
  regulations: (id: string, signal: AbortSignal) => apiRequest<RegulationDocuments>(`${planPath(id)}/regulation-documents`, { signal }).then(checkRegulations),
  saveRegulations: (id: string, revision: number, content: string) =>
    apiRequest<RegulationDocuments>(`${planPath(id)}/regulation-documents`, { method: 'PUT', ifMatch: revision, body: { content } })
      .then(checkRegulations)
      .then(value => verified(value, value.privateRevision === revision + 1 && value.privateContent === content)),
}
