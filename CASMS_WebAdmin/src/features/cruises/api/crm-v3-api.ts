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
  revision: number
  minimumOperationalPassengers: number | null
  forecastNetFareVnd: Decimal | null
  forecastAncillaryNetVnd: Decimal | null
  assumptionNote: string | null
  forecastRoomsByType: Record<string, number> | null
  forecastPackageCount: number | null
  forecastPackageNetVnd: Decimal | null
  forecastAvgOccupancy: Decimal | null
}
export type SaveEconomicsAssumption = {
  expectedRevision: number
  minimumOperationalPassengers: number | null
  forecastNetFareVnd: string | null
  forecastAncillaryNetVnd: string | null
  assumptionNote: string
  forecastRoomsByType: Record<string, number> | null
  forecastPackageCount: number | null
  forecastPackageNetVnd: string | null
  forecastAvgOccupancy: string | null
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
export type ShipCabin = {
  id: string
  shipId: string
  type: string
  capacity: number
  status: string
}
type ShipCabinDto = {
  cabinId: string
  shipId: string
  cabinType: string
  capacity: number
  status: string
}
type PageDto<T> = {
  content: T[]
  number: number
  totalPages: number
  totalElements: number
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

const CANONICAL_ASSUMPTION_FIELDS = [
  'revision',
  'minimumOperationalPassengers',
  'forecastNetFareVnd',
  'forecastAncillaryNetVnd',
  'assumptionNote',
  'forecastRoomsByType',
  'forecastPackageCount',
  'forecastPackageNetVnd',
  'forecastAvgOccupancy',
] as const

const isNullableNonNegativeDecimal = (value: unknown): value is Decimal | null => {
  if (value === null) return true
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0
  if (typeof value === 'string') return /^\d+(?:\.\d+)?$/.test(value.trim())
  return false
}

function decodeRoomsMap(value: unknown): Record<string, number> | null {
  if (value === null) return null
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ApiError('Dữ liệu cơ cấu phòng từ máy chủ không đúng định dạng.', 502)
  }
  const normalized: Record<string, number> = {}
  for (const [rawKey, count] of Object.entries(value as Record<string, unknown>)) {
    const key = rawKey.trim().toUpperCase()
    if (!key || typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) {
      throw new ApiError('Dữ liệu cơ cấu phòng từ máy chủ không đúng định dạng.', 502)
    }
    if (Object.prototype.hasOwnProperty.call(normalized, key)) {
      throw new ApiError(`Dữ liệu cơ cấu phòng bị trùng khóa hạng phòng (${key}).`, 502)
    }
    normalized[key] = count
  }
  return normalized
}

export function decodeEconomicsAssumption(value: unknown): Assumption {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ApiError('Chưa xác minh được dữ liệu giả định kinh tế của chuyến.', 502)
  }
  const row = value as Record<string, unknown>
  for (const field of CANONICAL_ASSUMPTION_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(row, field) || row[field] === undefined) {
      throw new ApiError(`Dữ liệu giả định kinh tế từ máy chủ bị thiếu trường ${field}.`, 502)
    }
  }
  if (
    typeof row.revision !== 'number' || !isRevision(row.revision)
    || (row.minimumOperationalPassengers !== null && (typeof row.minimumOperationalPassengers !== 'number' || !Number.isSafeInteger(row.minimumOperationalPassengers) || row.minimumOperationalPassengers <= 0))
    || !isNullableNonNegativeDecimal(row.forecastNetFareVnd)
    || !isNullableNonNegativeDecimal(row.forecastAncillaryNetVnd)
    || (row.assumptionNote !== null && typeof row.assumptionNote !== 'string')
    || (row.forecastPackageCount !== null && (typeof row.forecastPackageCount !== 'number' || !Number.isSafeInteger(row.forecastPackageCount) || row.forecastPackageCount < 0))
    || !isNullableNonNegativeDecimal(row.forecastPackageNetVnd)
    || !isNullableNonNegativeDecimal(row.forecastAvgOccupancy)
  ) {
    throw new ApiError('Dữ liệu giả định kinh tế từ máy chủ không đúng định dạng.', 502)
  }
  const rooms = decodeRoomsMap(row.forecastRoomsByType)
  return {
    revision: row.revision,
    minimumOperationalPassengers: row.minimumOperationalPassengers as number | null,
    forecastNetFareVnd: row.forecastNetFareVnd as Decimal | null,
    forecastAncillaryNetVnd: row.forecastAncillaryNetVnd as Decimal | null,
    assumptionNote: row.assumptionNote as string | null,
    forecastRoomsByType: rooms,
    forecastPackageCount: row.forecastPackageCount as number | null,
    forecastPackageNetVnd: row.forecastPackageNetVnd as Decimal | null,
    forecastAvgOccupancy: row.forecastAvgOccupancy as Decimal | null,
  }
}

const checkCosts = (value: CostLine[]) => verified(value, Array.isArray(value) && value.every(line => Boolean(line?.lineKey) && isRevision(line.revision)))
const checkAssumption = (value: unknown) => decodeEconomicsAssumption(value)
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
  assumption: (id: string, signal: AbortSignal) => apiRequest<unknown>(`${preparationPath(id)}/economics-assumption`, { signal }).then(checkAssumption),
  saveAssumption: (id: string, body: SaveEconomicsAssumption) =>
    apiRequest<unknown>(`${preparationPath(id)}/economics-assumption`, { method: 'PUT', body })
      .then(checkAssumption)
      .then(value => verified(value, value.revision === body.expectedRevision + 1)),
  forecast: (id: string, signal: AbortSignal) => apiRequest<Forecast>(`${preparationPath(id)}/economics-forecast`, { signal }).then(checkForecast),
  supplyCosts: (id: string, signal: AbortSignal) => apiRequest<SupplyCosts>(`${preparationPath(id)}/supply-costs`, { signal }).then(checkSupply),
  serviceSupply: (id: string, signal: AbortSignal): Promise<SupplySelection[]> => apiRequest<unknown>(`${planPath(id)}/service-supply`, { signal }).then(decodeServiceSupply),
  cabinProposals: (id: string, signal: AbortSignal) => apiRequest<CabinProposal[]>(`${planPath(id)}/cabin-rate-proposals`, { signal }).then(checkCabins),
  async listShipCabins(shipId: string, signal: AbortSignal): Promise<ShipCabin[]> {
    const path = `/cabins/by-ship/${encodeURIComponent(shipId)}`
    const first = await apiRequest<PageDto<ShipCabinDto>>(path, { query: { page: 0, size: 100 }, signal })
    if (!first || !Array.isArray(first.content) || !Number.isInteger(first.totalPages) || first.totalPages < 0) {
      throw new ApiError('Backend trả danh sách phòng phân trang không hợp lệ.', 502)
    }
    const rows = [...first.content]
    for (let page = 1; page < first.totalPages; page += 1) {
      const next = await apiRequest<PageDto<ShipCabinDto>>(path, { query: { page, size: 100 }, signal })
      if (!next || !Array.isArray(next.content) || next.number !== page) {
        throw new ApiError('Không tải đủ các trang dữ liệu phòng của tàu. Hãy thử lại.', 502)
      }
      rows.push(...next.content)
    }
    if (rows.length !== first.totalElements) {
      throw new ApiError('Danh sách phòng của tàu đã thay đổi trong lúc tải. Hãy thử lại.', 502)
    }
    if (rows.some(row => !row || row.shipId !== shipId || typeof row.cabinId !== 'string' || typeof row.cabinType !== 'string' || !Number.isSafeInteger(row.capacity) || row.capacity <= 0)) {
      throw new ApiError('Danh sách phòng không khớp với tàu đang xem.', 502)
    }
    return rows.map(row => ({
      id: row.cabinId,
      shipId: row.shipId,
      type: row.cabinType,
      capacity: row.capacity,
      status: row.status,
    }))
  },
  saveCabinProposal: (id: string, cabinType: string, body: { expectedRevision: number; enteredRoomAmountVnd: string; reason: string }) =>
    apiRequest<CabinProposal[]>(`${planPath(id)}/cabin-rate-proposals/${encodeURIComponent(cabinType)}`, { method: 'PUT', body })
      .then(checkCabins).then(value => verified(value, value.some(row => row.cabinType === cabinType && row.enteredRoomAmountVnd != null && !row.stale))),
  regulations: (id: string, signal: AbortSignal) => apiRequest<RegulationDocuments>(`${planPath(id)}/regulation-documents`, { signal }).then(checkRegulations),
  saveRegulations: (id: string, revision: number, content: string) =>
    apiRequest<RegulationDocuments>(`${planPath(id)}/regulation-documents`, { method: 'PUT', ifMatch: revision, body: { content } })
      .then(checkRegulations)
      .then(value => verified(value, value.privateRevision === revision + 1 && value.privateContent === content)),
}
