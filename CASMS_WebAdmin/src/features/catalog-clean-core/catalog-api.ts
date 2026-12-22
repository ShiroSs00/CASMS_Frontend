/**
 * Clean Core P02-B Supplier & Commercial Catalog API adapters & snake_case decoders.
 * Verified against BE CatalogApi.java, CatalogInput.java, SupplierCatalog.java,
 * CommercialCatalog.java, SupplierContent.java @ 9d2cbd76 (V25 RBAC-R2).
 *
 * CRITICAL CONTRACT:
 * - CatalogApi returns SQL snake_case Map<String,Object> rows inside { items, total, page, size }.
 * - Money VND uses exact integer validation (no silent rounding).
 * - Contract validity requires validTo strictly after validFrom + 3 calendar months.
 * - Planning date filters (useFrom, useTo, planningEligibleOnly) are sent ONLY to contract/rate/team lists.
 */

import { cleanCoreRequest } from '@/shared/api/clean-core-client'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'

export type CatalogPage<T> = {
  items: readonly T[]
  total: number
  page: number
  size: number
}

export type SupplierKind = 'SERVICE_ACTIVITY' | 'CREW'
export type SupplierCapability =
  | 'ONBOARD_SERVICE'
  | 'ONBOARD_ACTIVITY'
  | 'SHORE_ACTIVITY'
  | 'SHIP_CREW'
  | 'HOUSEKEEPING_CREW'
export type OfferingKind = 'SERVICE' | 'ACTIVITY'
export type OfferingLocationType = 'ONBOARD' | 'ONSHORE'
export type ProductStatus = 'ACTIVE' | 'INACTIVE'
export type CrewTeamType = 'SHIP_CREW' | 'HOUSEKEEPING_CREW'

export const SUPPLIER_KIND_LABELS: Readonly<Record<SupplierKind, string>> = {
  SERVICE_ACTIVITY: 'Dịch vụ và hoạt động',
  CREW: 'Đội nhân sự thuê ngoài',
}

export const CAPABILITY_LABELS: Readonly<Record<SupplierCapability, string>> = {
  ONBOARD_SERVICE: 'Dịch vụ trên tàu',
  ONBOARD_ACTIVITY: 'Hoạt động trên tàu',
  SHORE_ACTIVITY: 'Hoạt động tại điểm dừng bờ',
  SHIP_CREW: 'Đội thuyền viên',
  HOUSEKEEPING_CREW: 'Đội buồng phòng',
}

export const CAPABILITIES_BY_KIND: Readonly<Record<SupplierKind, readonly SupplierCapability[]>> = {
  SERVICE_ACTIVITY: ['ONBOARD_SERVICE', 'ONBOARD_ACTIVITY', 'SHORE_ACTIVITY'],
  CREW: ['SHIP_CREW', 'HOUSEKEEPING_CREW'],
}

export const TEAM_TYPE_LABELS: Readonly<Record<CrewTeamType, string>> = {
  SHIP_CREW: 'Đội thuyền viên',
  HOUSEKEEPING_CREW: 'Đội buồng phòng',
}

export type SupplierProfile = {
  id: string
  code: string
  name: string
  kind: SupplierKind
  contactName: string | null
  contactEmail: string | null
  contactPhone: string | null
  status: string
  revision: number
  capabilities: readonly SupplierCapability[]
}

export type SupplierContract = {
  id: string
  supplierId: string
  code: string
  validFrom: string
  validTo: string
  signedOn: string | null
  documentRef: string | null
  terms: string | null
  status: string
  submittedAt: string | null
  approvedAt: string | null
  revision: number
  eligible: boolean | null
  planningEligible: boolean | null
  planningBlockerReason: string | null
}

export type CommercialRate = {
  id: string
  contractId: string
  offeringId: string
  priceVnd: number
  commissionRate: number
  effectiveFrom: string
  effectiveTo: string
  status: string
  revision: number
  eligible: boolean | null
  planningEligible: boolean | null
  planningBlockerReason: string | null
}

export type CatalogOffering = {
  id: string
  supplierId: string | null
  code: string
  name: string
  description: string | null
  kind: OfferingKind
  locationType: OfferingLocationType
  sourceType: string | null
  capacity: number | null
  durationMinutes: number | null
  requiresReservation: boolean
  status: string
  revision: number
}

export type CatalogProduct = {
  id: string
  supplierId: string
  code: string
  name: string
  description: string | null
  unit: string
  status: ProductStatus
  revision: number
}

export type CatalogMenuItem = {
  productId: string
  displayName: string
  portionDescription: string | null
  sortOrder: number
  enabled: boolean
}

export type CatalogMenu = {
  id: string
  supplierId: string
  offeringId: string
  name: string
  effectiveFrom: string
  effectiveTo: string
  status: string
  version: number | null
  revision: number
  items: readonly CatalogMenuItem[]
}

export type CrewTeamPackage = {
  id: string
  supplierId: string
  contractId: string
  code: string
  name: string
  teamType: CrewTeamType
  headcount: number
  contactName: string | null
  pricePerDayVnd: number | null
  version: number
  previousTeamId: string | null
  status: string
  revision: number
  eligible: boolean | null
  planningEligible: boolean | null
  planningBlockerReason: string | null
}

export type ShoreTermsUpsert = {
  durationBasis: 'TOTAL_INCLUSIVE' | 'COMPONENT_BASED'
  outboundTransferMinutes?: number | null
  activityDurationMinutes?: number | null
  returnTransferMinutes?: number | null
  tourBufferMinutes?: number | null
  totalDurationMinutes?: number | null
  availabilityWindows: readonly { start: string; end: string }[]
  tripSpecificConfirmed: boolean
  confirmedCapacity?: number | null
  effectiveFrom?: string | null
  effectiveTo?: string | null
  sourceReference?: string | null
  confirmedByExternal?: string | null
  confirmedAt?: string | null
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function malformed(code: string): never {
  throw new CleanCoreApiError({
    message: 'Dữ liệu danh mục trả về không đúng định dạng.',
    status: 502,
    kind: 'malformed',
    code,
  })
}

function str(row: Record<string, unknown>, snake: string, camel?: string): string {
  const v = row[snake] ?? (camel ? row[camel] : undefined)
  return typeof v === 'string' ? v.trim() : ''
}

function optStr(row: Record<string, unknown>, snake: string, camel?: string): string | null {
  const s = str(row, snake, camel)
  return s ? s : null
}

function num(row: Record<string, unknown>, snake: string, camel?: string): number {
  const v = row[snake] ?? (camel ? row[camel] : undefined)
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v)
  return 0
}

function optNum(row: Record<string, unknown>, snake: string, camel?: string): number | null {
  const v = row[snake] ?? (camel ? row[camel] : undefined)
  if (v === null || v === undefined || v === '') return null
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && Number.isFinite(Number(v))) return Number(v)
  return null
}

function optBool(row: Record<string, unknown>, snake: string, camel?: string): boolean | null {
  const v = row[snake] ?? (camel ? row[camel] : undefined)
  return typeof v === 'boolean' ? v : null
}

function decodeCatalogPage<T>(raw: unknown, mapRow: (r: Record<string, unknown>) => T, code: string): CatalogPage<T> {
  if (!isRecord(raw) || !Array.isArray(raw.items)) malformed(code)
  return {
    items: raw.items.filter(isRecord).map(mapRow),
    total: num(raw, 'total'),
    page: num(raw, 'page'),
    size: num(raw, 'size') || 20,
  }
}

export function decodeSupplierProfile(raw: unknown): SupplierProfile {
  if (!isRecord(raw)) malformed('INVALID_SUPPLIER')
  const capsRaw = raw.capabilities
  const capabilities: SupplierCapability[] = Array.isArray(capsRaw)
    ? capsRaw.filter((c): c is SupplierCapability => typeof c === 'string')
    : []
  return {
    id: str(raw, 'id'),
    code: str(raw, 'code'),
    name: str(raw, 'name'),
    kind: (str(raw, 'kind') === 'CREW' ? 'CREW' : 'SERVICE_ACTIVITY') as SupplierKind,
    contactName: optStr(raw, 'contact_name', 'contactName'),
    contactEmail: optStr(raw, 'contact_email', 'contactEmail'),
    contactPhone: optStr(raw, 'contact_phone', 'contactPhone'),
    status: str(raw, 'status'),
    revision: num(raw, 'revision'),
    capabilities,
  }
}

export function decodeSupplierContract(raw: unknown): SupplierContract {
  if (!isRecord(raw)) malformed('INVALID_CONTRACT')
  return {
    id: str(raw, 'id'),
    supplierId: str(raw, 'supplier_id', 'supplierId'),
    code: str(raw, 'code'),
    validFrom: str(raw, 'valid_from', 'validFrom'),
    validTo: str(raw, 'valid_to', 'validTo'),
    signedOn: optStr(raw, 'signed_on', 'signedOn'),
    documentRef: optStr(raw, 'document_ref', 'documentRef'),
    terms: optStr(raw, 'terms'),
    status: str(raw, 'status'),
    submittedAt: optStr(raw, 'submitted_at', 'submittedAt'),
    approvedAt: optStr(raw, 'approved_at', 'approvedAt'),
    revision: num(raw, 'revision'),
    eligible: optBool(raw, 'eligible'),
    planningEligible: optBool(raw, 'planning_eligible', 'planningEligible'),
    planningBlockerReason: optStr(raw, 'planning_blocker_reason', 'planningBlockerReason'),
  }
}

export function decodeCommercialRate(raw: unknown): CommercialRate {
  if (!isRecord(raw)) malformed('INVALID_RATE')
  return {
    id: str(raw, 'id'),
    contractId: str(raw, 'contract_id', 'contractId'),
    offeringId: str(raw, 'offering_id', 'offeringId'),
    priceVnd: num(raw, 'price_vnd', 'priceVnd'),
    commissionRate: num(raw, 'commission_rate', 'commissionRate'),
    effectiveFrom: str(raw, 'effective_from', 'effectiveFrom'),
    effectiveTo: str(raw, 'effective_to', 'effectiveTo'),
    status: str(raw, 'status'),
    revision: num(raw, 'revision'),
    eligible: optBool(raw, 'eligible'),
    planningEligible: optBool(raw, 'planning_eligible', 'planningEligible'),
    planningBlockerReason: optStr(raw, 'planning_blocker_reason', 'planningBlockerReason'),
  }
}

export function decodeCatalogOffering(raw: unknown): CatalogOffering {
  if (!isRecord(raw)) malformed('INVALID_OFFERING')
  return {
    id: str(raw, 'id'),
    supplierId: optStr(raw, 'supplier_id', 'supplierId'),
    code: str(raw, 'code'),
    name: str(raw, 'name'),
    description: optStr(raw, 'description'),
    kind: (str(raw, 'kind') === 'ACTIVITY' ? 'ACTIVITY' : 'SERVICE') as OfferingKind,
    locationType: (str(raw, 'location_type', 'locationType') === 'ONSHORE' ? 'ONSHORE' : 'ONBOARD') as OfferingLocationType,
    sourceType: optStr(raw, 'source_type', 'sourceType'),
    capacity: optNum(raw, 'capacity'),
    durationMinutes: optNum(raw, 'duration_minutes', 'durationMinutes'),
    requiresReservation: Boolean(raw.requires_reservation ?? raw.requiresReservation),
    status: str(raw, 'status'),
    revision: num(raw, 'revision'),
  }
}

export function decodeCatalogProduct(raw: unknown): CatalogProduct {
  if (!isRecord(raw)) malformed('INVALID_PRODUCT')
  return {
    id: str(raw, 'id'),
    supplierId: str(raw, 'supplier_id', 'supplierId'),
    code: str(raw, 'code'),
    name: str(raw, 'name'),
    description: optStr(raw, 'description'),
    unit: str(raw, 'unit'),
    status: (str(raw, 'status') === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE') as ProductStatus,
    revision: num(raw, 'revision'),
  }
}

export function decodeCatalogMenu(raw: unknown): CatalogMenu {
  if (!isRecord(raw)) malformed('INVALID_MENU')
  const itemsRaw = Array.isArray(raw.items) ? raw.items.filter(isRecord) : []
  return {
    id: str(raw, 'id'),
    supplierId: str(raw, 'supplier_id', 'supplierId'),
    offeringId: str(raw, 'offering_id', 'offeringId'),
    name: str(raw, 'name'),
    effectiveFrom: str(raw, 'effective_from', 'effectiveFrom'),
    effectiveTo: str(raw, 'effective_to', 'effectiveTo'),
    status: str(raw, 'status'),
    version: optNum(raw, 'version'),
    revision: num(raw, 'revision'),
    items: itemsRaw.map(it => ({
      productId: str(it, 'product_id', 'productId'),
      displayName: str(it, 'display_name', 'displayName'),
      portionDescription: optStr(it, 'portion_description', 'portionDescription'),
      sortOrder: num(it, 'sort_order', 'sortOrder'),
      enabled: it.enabled === undefined ? true : Boolean(it.enabled),
    })),
  }
}

export function decodeCrewTeamPackage(raw: unknown): CrewTeamPackage {
  if (!isRecord(raw)) malformed('INVALID_TEAM')
  const teamType = str(raw, 'team_type', 'teamType')
  if (teamType !== 'HOUSEKEEPING_CREW' && teamType !== 'SHIP_CREW') malformed('INVALID_TEAM_TYPE')
  const headcount = raw.headcount
  if (typeof headcount !== 'number' || !Number.isSafeInteger(headcount) || headcount < 1) malformed('INVALID_TEAM_SIZE')
  const price = raw.price_per_day_vnd ?? raw.pricePerDayVnd ?? null
  if (price !== null && (typeof price !== 'number' || !Number.isSafeInteger(price) || price < 0)) malformed('INVALID_TEAM_PRICE')
  return {
    id: str(raw, 'id'),
    supplierId: str(raw, 'supplier_id', 'supplierId'),
    contractId: str(raw, 'contract_id', 'contractId'),
    code: str(raw, 'code'),
    name: str(raw, 'name'),
    teamType,
    headcount,
    contactName: optStr(raw, 'contact_name', 'contactName'),
    pricePerDayVnd: price,
    version: num(raw, 'version') || 1,
    previousTeamId: optStr(raw, 'previous_team_id', 'previousTeamId'),
    status: str(raw, 'status'),
    revision: num(raw, 'revision'),
    eligible: optBool(raw, 'eligible'),
    planningEligible: optBool(raw, 'planning_eligible', 'planningEligible'),
    planningBlockerReason: optStr(raw, 'planning_blocker_reason', 'planningBlockerReason'),
  }
}

// --- Domain validators matching BE CatalogInput.java ---

/**
 * Exact calendar check matching BE LocalDate.plusMonths(3): validTo must be strictly > validFrom + 3 months.
 */
export function isContractDurationValid(validFrom: string, validTo: string): boolean {
  const mFrom = /^(\d{4})-(\d{2})-(\d{2})$/.exec(validFrom)
  const mTo = /^(\d{4})-(\d{2})-(\d{2})$/.exec(validTo)
  if (!mFrom || !mTo) return false
  const y = Number(mFrom[1])
  const m = Number(mFrom[2]) - 1
  const d = Number(mFrom[3])
  const targetMonth = m + 3
  const targetYear = y + Math.floor(targetMonth / 12)
  const normMonth = targetMonth % 12
  const lastDayOfTarget = new Date(Date.UTC(targetYear, normMonth + 1, 0)).getUTCDate()
  const clampedDay = Math.min(d, lastDayOfTarget)
  const plus3 = `${String(targetYear).padStart(4, '0')}-${String(normMonth + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`
  return validTo > plus3
}

export function parseExactVnd(input: string): number | null {
  const cleaned = input.replace(/[.,\s]/g, '')
  if (!/^\d+$/.test(cleaned)) return null
  const value = Number(cleaned)
  if (!Number.isSafeInteger(value) || value < 0) return null
  return value
}

export function percentToCommissionFraction(percentInput: string): number | null {
  const n = Number(percentInput)
  if (!Number.isFinite(n) || n < 0 || n > 100) return null
  return Math.round((n / 100) * 1_000_000) / 1_000_000
}

export function formatContractStatusLabel(contract: Pick<SupplierContract, 'status' | 'submittedAt'>): string {
  if (contract.status === 'DRAFT') return contract.submittedAt ? 'Đã gửi duyệt' : 'Bản nháp'
  if (contract.status === 'ACTIVE') return 'Đang hiệu lực'
  if (contract.status === 'TERMINATED') return 'Đã chấm dứt'
  if (contract.status === 'EXPIRED') return 'Hết hiệu lực'
  return contract.status
}

export function formatCatalogStatusLabel(status: string): string {
  switch (status) {
    case 'DRAFT': return 'Bản nháp'
    case 'PROPOSED': return 'Chờ duyệt'
    case 'ACTIVE': return 'Đang hoạt động'
    case 'APPROVED': return 'Đã phê duyệt'
    case 'PUBLISHED': return 'Đang áp dụng'
    case 'REJECTED': return 'Từ chối'
    case 'INACTIVE': return 'Tạm ngưng'
    case 'RETIRED': return 'Ngừng áp dụng'
    case 'TERMINATED': return 'Đã chấm dứt'
    default: return status
  }
}

// --- B1: Suppliers & Contracts ---

export function listSuppliers(params: { q?: string; page?: number; size?: number; signal?: AbortSignal; fetchImpl?: typeof fetch } = {}) {
  const query: Record<string, string | number | undefined> = { page: params.page ?? 0, size: params.size ?? 20 }
  if (params.q?.trim()) query.q = params.q.trim()
  return cleanCoreRequest({
    method: 'GET',
    path: '/suppliers',
    auth: 'required',
    query,
    signal: params.signal,
    decode: raw => decodeCatalogPage(raw, decodeSupplierProfile, 'INVALID_SUPPLIER_PAGE'),
    fetchImpl: params.fetchImpl,
  })
}

export function getSupplier(params: { supplierId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/suppliers/${params.supplierId}`,
    auth: 'required',
    signal: params.signal,
    decode: raw => decodeSupplierProfile(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function createSupplier(params: {
  code: string
  name: string
  kind: SupplierKind
  contactName?: string
  contactEmail?: string
  contactPhone?: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: '/suppliers',
    auth: 'required',
    body: {
      code: params.code.trim().toUpperCase(),
      name: params.name.trim(),
      kind: params.kind,
      ...(params.contactName?.trim() ? { contactName: params.contactName.trim() } : {}),
      ...(params.contactEmail?.trim() ? { contactEmail: params.contactEmail.trim() } : {}),
      ...(params.contactPhone?.trim() ? { contactPhone: params.contactPhone.trim() } : {}),
    },
    signal: params.signal,
    decode: raw => decodeSupplierProfile(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function editSupplier(params: {
  supplierId: string
  name: string
  kind: SupplierKind
  contactName?: string
  contactEmail?: string
  contactPhone?: string
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'PATCH',
    path: `/suppliers/${params.supplierId}`,
    auth: 'required',
    body: {
      name: params.name.trim(),
      kind: params.kind,
      contactName: params.contactName?.trim() || null,
      contactEmail: params.contactEmail?.trim() || null,
      contactPhone: params.contactPhone?.trim() || null,
      revision: params.revision,
    },
    signal: params.signal,
    decode: raw => decodeSupplierProfile(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function updateSupplierCapabilities(params: {
  supplierId: string
  capabilities: readonly SupplierCapability[]
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'PUT',
    path: `/suppliers/${params.supplierId}/capabilities`,
    auth: 'required',
    body: { capabilities: [...params.capabilities], revision: params.revision },
    signal: params.signal,
    decode: raw => decodeSupplierProfile(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function transitionSupplierStatus(params: {
  supplierId: string
  action: 'activate' | 'deactivate'
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/suppliers/${params.supplierId}/${params.action}`,
    auth: 'required',
    body: { revision: params.revision },
    signal: params.signal,
    decode: raw => decodeSupplierProfile(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function listSupplierContracts(params: {
  supplierId: string | 'me'
  q?: string
  useFrom?: string
  useTo?: string
  planningEligibleOnly?: boolean
  page?: number
  size?: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const path = params.supplierId === 'me' ? '/supplier/me/contracts' : `/suppliers/${params.supplierId}/contracts`
  const query: Record<string, string | number | boolean | undefined> = { page: params.page ?? 0, size: params.size ?? 20 }
  if (params.q?.trim()) query.q = params.q.trim()
  if (params.useFrom && params.useTo) {
    query.useFrom = params.useFrom
    query.useTo = params.useTo
    if (params.planningEligibleOnly) query.planningEligibleOnly = true
  }
  return cleanCoreRequest({
    method: 'GET',
    path,
    auth: 'required',
    query,
    signal: params.signal,
    decode: raw => decodeCatalogPage(raw, decodeSupplierContract, 'INVALID_CONTRACT_PAGE'),
    fetchImpl: params.fetchImpl,
  })
}

export function createSupplierContract(params: {
  supplierId: string
  code: string
  validFrom: string
  validTo: string
  signedOn?: string
  documentRef?: string
  terms?: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/suppliers/${params.supplierId}/contracts`,
    auth: 'required',
    body: {
      code: params.code.trim().toUpperCase(),
      validFrom: params.validFrom,
      validTo: params.validTo,
      ...(params.signedOn ? { signedOn: params.signedOn } : {}),
      ...(params.documentRef?.trim() ? { documentRef: params.documentRef.trim() } : {}),
      ...(params.terms?.trim() ? { terms: params.terms.trim() } : {}),
    },
    signal: params.signal,
    decode: raw => decodeSupplierContract(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function transitionSupplierContract(params: {
  supplierId: string
  contractId: string
  action: 'submit' | 'approve' | 'terminate'
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/suppliers/${params.supplierId}/contracts/${params.contractId}/${params.action}`,
    auth: 'required',
    body: { revision: params.revision },
    signal: params.signal,
    decode: raw => decodeSupplierContract(raw),
    fetchImpl: params.fetchImpl,
  })
}

// --- B2: Offerings, Internal Ship Activities, Products, Menus, Shore Location & Terms ---

export function listOfferings(params: {
  scope: 'me' | 'ship-included' | string
  q?: string
  page?: number
  size?: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const path =
    params.scope === 'me'
      ? '/supplier/me/offerings'
      : params.scope === 'ship-included'
        ? '/internal/ship-activities'
        : `/suppliers/${params.scope}/offerings`
  const query: Record<string, string | number | undefined> = { page: params.page ?? 0, size: params.size ?? 50 }
  if (params.q?.trim()) query.q = params.q.trim()
  return cleanCoreRequest({
    method: 'GET',
    path,
    auth: 'required',
    query,
    signal: params.signal,
    decode: raw => decodeCatalogPage(raw, decodeCatalogOffering, 'INVALID_OFFERING_PAGE'),
    fetchImpl: params.fetchImpl,
  })
}

export function createOffering(params: {
  shipIncluded?: boolean
  code: string
  name: string
  description?: string
  kind: OfferingKind
  locationType: OfferingLocationType
  capacity?: number | null
  durationMinutes?: number | null
  requiresReservation: boolean
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: params.shipIncluded ? '/internal/ship-activities' : '/supplier/me/offerings',
    auth: 'required',
    body: {
      code: params.code.trim().toUpperCase(),
      name: params.name.trim(),
      description: params.description?.trim() || null,
      kind: params.shipIncluded ? 'ACTIVITY' : params.kind,
      locationType: params.shipIncluded ? 'ONBOARD' : params.locationType,
      capacity: params.capacity ?? null,
      durationMinutes: params.durationMinutes ?? null,
      requiresReservation: params.requiresReservation,
    },
    signal: params.signal,
    decode: raw => decodeCatalogOffering(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function transitionOffering(params: {
  shipIncluded?: boolean
  offeringId: string
  action: 'activate' | 'retire'
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const base = params.shipIncluded ? '/internal/ship-activities' : '/supplier/me/offerings'
  return cleanCoreRequest({
    method: 'POST',
    path: `${base}/${params.offeringId}/${params.action}`,
    auth: 'required',
    body: { revision: params.revision },
    signal: params.signal,
    decode: raw => decodeCatalogOffering(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function listProducts(params: { scope: 'me' | string; q?: string; page?: number; size?: number; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  const path = params.scope === 'me' ? '/supplier/me/products' : `/suppliers/${params.scope}/products`
  const query: Record<string, string | number | undefined> = { page: params.page ?? 0, size: params.size ?? 50 }
  if (params.q?.trim()) query.q = params.q.trim()
  return cleanCoreRequest({
    method: 'GET',
    path,
    auth: 'required',
    query,
    signal: params.signal,
    decode: raw => decodeCatalogPage(raw, decodeCatalogProduct, 'INVALID_PRODUCT_PAGE'),
    fetchImpl: params.fetchImpl,
  })
}

export function createProduct(params: { code: string; name: string; description?: string; unit: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'POST',
    path: '/supplier/me/products',
    auth: 'required',
    body: {
      code: params.code.trim().toUpperCase(),
      name: params.name.trim(),
      description: params.description?.trim() || null,
      unit: params.unit.trim(),
    },
    signal: params.signal,
    decode: raw => decodeCatalogProduct(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function listMenus(params: { scope: 'me' | string; q?: string; page?: number; size?: number; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  const path = params.scope === 'me' ? '/supplier/me/menus' : `/suppliers/${params.scope}/menus`
  const query: Record<string, string | number | undefined> = { page: params.page ?? 0, size: params.size ?? 50 }
  if (params.q?.trim()) query.q = params.q.trim()
  return cleanCoreRequest({
    method: 'GET',
    path,
    auth: 'required',
    query,
    signal: params.signal,
    decode: raw => decodeCatalogPage(raw, decodeCatalogMenu, 'INVALID_MENU_PAGE'),
    fetchImpl: params.fetchImpl,
  })
}

export function createMenu(params: { offeringId: string; name: string; effectiveFrom: string; effectiveTo: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'POST',
    path: '/supplier/me/menus',
    auth: 'required',
    body: {
      offeringId: params.offeringId,
      name: params.name.trim(),
      effectiveFrom: params.effectiveFrom,
      effectiveTo: params.effectiveTo,
    },
    signal: params.signal,
    decode: raw => decodeCatalogMenu(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function replaceMenuItems(params: {
  menuId: string
  revision: number
  items: readonly CatalogMenuItem[]
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'PUT',
    path: `/supplier/me/menus/${params.menuId}/items`,
    auth: 'required',
    body: {
      revision: params.revision,
      items: params.items.map((it, idx) => ({
        productId: it.productId,
        displayName: it.displayName.trim(),
        portionDescription: it.portionDescription?.trim() || null,
        sortOrder: idx,
        enabled: it.enabled,
      })),
    },
    signal: params.signal,
    decode: raw => decodeCatalogMenu(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function transitionMenu(params: {
  menuId: string
  action: 'publish' | 'retire' | 'versions'
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/supplier/me/menus/${params.menuId}/${params.action}`,
    auth: 'required',
    body: { revision: params.revision },
    signal: params.signal,
    decode: raw => decodeCatalogMenu(raw),
    fetchImpl: params.fetchImpl,
  })
}

export type ShoreLocationView = {
  id: string
  offeringId: string
  portId: string | null
  destinationId: string | null
  operatingConditions: string | null
  operationallyEligible: boolean
}

export function decodeShoreLocationView(raw: unknown): ShoreLocationView {
  if (!isRecord(raw)) malformed('INVALID_SHORE_LOCATION')
  return {
    id: str(raw, 'id'),
    offeringId: str(raw, 'offering_id', 'offeringId'),
    portId: optStr(raw, 'port_id', 'portId'),
    destinationId: optStr(raw, 'destination_id', 'destinationId'),
    operatingConditions: optStr(raw, 'operating_conditions', 'operatingConditions'),
    operationallyEligible: Boolean(raw.operationally_eligible ?? raw.operationallyEligible),
  }
}

export function getOfferingShoreLocation(params: {
  offeringId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/supplier/me/offerings/${params.offeringId}/shore-location`,
    auth: 'required',
    signal: params.signal,
    decode: raw => decodeShoreLocationView(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function putOfferingShoreLocation(params: {
  offeringId: string
  portId: string
  destinationId: string
  operatingConditions?: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'PUT',
    path: `/supplier/me/offerings/${params.offeringId}/shore-location`,
    auth: 'required',
    body: {
      portId: params.portId,
      destinationId: params.destinationId,
      ...(params.operatingConditions?.trim() ? { operatingConditions: params.operatingConditions.trim() } : {}),
    },
    signal: params.signal,
    decode: raw => decodeShoreLocationView(raw),
    fetchImpl: params.fetchImpl,
  })
}

export type ShoreTermsView = {
  id: string
  offeringId: string
  durationBasis: 'TOTAL_INCLUSIVE' | 'COMPONENT_BASED'
  outboundTransferMinutes: number | null
  activityDurationMinutes: number | null
  returnTransferMinutes: number | null
  tourBufferMinutes: number
  totalDurationMinutes: number | null
  availabilityWindows: readonly { start: string; end: string }[]
  tripSpecificConfirmed: boolean
  confirmedCapacity: number | null
  effectiveFrom: string | null
  effectiveTo: string | null
  sourceReference: string | null
  confirmedByExternal: string | null
  confirmedAt: string | null
}

export function decodeShoreTermsView(raw: unknown): ShoreTermsView {
  if (!isRecord(raw)) malformed('INVALID_SHORE_TERMS')
  const windows = Array.isArray(raw.availabilityWindows)
    ? raw.availabilityWindows.filter(isRecord).map(w => ({
        start: typeof w.start === 'string' ? w.start : '',
        end: typeof w.end === 'string' ? w.end : '',
      }))
    : []
  return {
    id: str(raw, 'id'),
    offeringId: str(raw, 'offeringId', 'offering_id'),
    durationBasis: (optStr(raw, 'durationBasis', 'duration_basis') === 'COMPONENT_BASED'
      ? 'COMPONENT_BASED'
      : 'TOTAL_INCLUSIVE'),
    outboundTransferMinutes: optNum(raw, 'outboundTransferMinutes', 'outbound_transfer_minutes'),
    activityDurationMinutes: optNum(raw, 'activityDurationMinutes', 'activity_duration_minutes'),
    returnTransferMinutes: optNum(raw, 'returnTransferMinutes', 'return_transfer_minutes'),
    tourBufferMinutes: optNum(raw, 'tourBufferMinutes', 'tour_buffer_minutes') ?? 0,
    totalDurationMinutes: optNum(raw, 'totalDurationMinutes', 'total_duration_minutes'),
    availabilityWindows: windows,
    tripSpecificConfirmed: Boolean(raw.tripSpecificConfirmed ?? raw.trip_specific_confirmed),
    confirmedCapacity: optNum(raw, 'confirmedCapacity', 'confirmed_capacity'),
    effectiveFrom: optStr(raw, 'effectiveFrom', 'effective_from'),
    effectiveTo: optStr(raw, 'effectiveTo', 'effective_to'),
    sourceReference: optStr(raw, 'sourceReference', 'source_reference'),
    confirmedByExternal: optStr(raw, 'confirmedByExternal', 'confirmed_by_external'),
    confirmedAt: optStr(raw, 'confirmedAt', 'confirmed_at'),
  }
}

export function getOfferingShoreTerms(params: {
  offeringId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/offerings/${params.offeringId}/shore-terms`,
    auth: 'required',
    signal: params.signal,
    decode: raw => decodeShoreTermsView(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function buildPreservedShoreTermsUpsert(
  existing: ShoreTermsView | null,
  edits:
    | {
        durationBasis: 'TOTAL_INCLUSIVE'
        totalDurationMinutes: number
        sourceReference: string | null
      }
    | {
        durationBasis: 'COMPONENT_BASED'
        outboundTransferMinutes: number
        activityDurationMinutes: number
        returnTransferMinutes: number
        tourBufferMinutes: number
        sourceReference: string | null
      },
): ShoreTermsUpsert {
  const preserved: Pick<
    ShoreTermsUpsert,
    | 'availabilityWindows'
    | 'tripSpecificConfirmed'
    | 'confirmedCapacity'
    | 'effectiveFrom'
    | 'effectiveTo'
    | 'confirmedByExternal'
    | 'confirmedAt'
  > = {
    availabilityWindows: existing ? existing.availabilityWindows.map(w => ({ start: w.start, end: w.end })) : [],
    tripSpecificConfirmed: existing ? existing.tripSpecificConfirmed : false,
    ...(existing?.confirmedCapacity !== undefined ? { confirmedCapacity: existing.confirmedCapacity } : {}),
    ...(existing?.effectiveFrom !== undefined ? { effectiveFrom: existing.effectiveFrom } : {}),
    ...(existing?.effectiveTo !== undefined ? { effectiveTo: existing.effectiveTo } : {}),
    ...(existing?.confirmedByExternal !== undefined ? { confirmedByExternal: existing.confirmedByExternal } : {}),
    ...(existing?.confirmedAt !== undefined ? { confirmedAt: existing.confirmedAt } : {}),
  }

  if (edits.durationBasis === 'TOTAL_INCLUSIVE') {
    return {
      ...preserved,
      durationBasis: 'TOTAL_INCLUSIVE',
      totalDurationMinutes: edits.totalDurationMinutes,
      outboundTransferMinutes: null,
      activityDurationMinutes: null,
      returnTransferMinutes: null,
      tourBufferMinutes: existing?.tourBufferMinutes ?? 0,
      sourceReference: edits.sourceReference,
    }
  }

  return {
    ...preserved,
    durationBasis: 'COMPONENT_BASED',
    totalDurationMinutes: null,
    outboundTransferMinutes: edits.outboundTransferMinutes,
    activityDurationMinutes: edits.activityDurationMinutes,
    returnTransferMinutes: edits.returnTransferMinutes,
    tourBufferMinutes: edits.tourBufferMinutes,
    sourceReference: edits.sourceReference,
  }
}

export function putOfferingShoreTerms(params: {
  offeringId: string
  body: ShoreTermsUpsert
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'PUT',
    path: `/supplier/me/offerings/${params.offeringId}/shore-terms`,
    auth: 'required',
    body: params.body,
    signal: params.signal,
    decode: raw => decodeShoreTermsView(raw),
    fetchImpl: params.fetchImpl,
  })
}

// --- B3: Commercial Rates & Crew Teams ---

export function listContractRates(params: {
  supplierId: string | 'me'
  contractId: string
  useFrom?: string
  useTo?: string
  planningEligibleOnly?: boolean
  page?: number
  size?: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const path =
    params.supplierId === 'me'
      ? `/supplier/me/contracts/${params.contractId}/rates`
      : `/suppliers/${params.supplierId}/contracts/${params.contractId}/rates`
  const query: Record<string, string | number | boolean | undefined> = { page: params.page ?? 0, size: params.size ?? 50 }
  if (params.useFrom && params.useTo) {
    query.useFrom = params.useFrom
    query.useTo = params.useTo
    if (params.planningEligibleOnly) query.planningEligibleOnly = true
  }
  return cleanCoreRequest({
    method: 'GET',
    path,
    auth: 'required',
    query,
    signal: params.signal,
    decode: raw => decodeCatalogPage(raw, decodeCommercialRate, 'INVALID_RATE_PAGE'),
    fetchImpl: params.fetchImpl,
  })
}

export function proposeContractRate(params: {
  contractId: string
  offeringId: string
  priceVnd: number
  commissionRate: number
  effectiveFrom: string
  effectiveTo: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/supplier/me/contracts/${params.contractId}/rates`,
    auth: 'required',
    body: {
      offeringId: params.offeringId,
      priceVnd: params.priceVnd,
      commissionRate: params.commissionRate,
      effectiveFrom: params.effectiveFrom,
      effectiveTo: params.effectiveTo,
    },
    signal: params.signal,
    decode: raw => decodeCommercialRate(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function transitionContractRate(params: {
  supplierId: string
  contractId: string
  rateId: string
  action: 'approve' | 'reject' | 'retire'
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/suppliers/${params.supplierId}/contracts/${params.contractId}/rates/${params.rateId}/${params.action}`,
    auth: 'required',
    body: { revision: params.revision },
    signal: params.signal,
    decode: raw => decodeCommercialRate(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function listCrewTeams(params: {
  supplierId: string | 'me'
  useFrom?: string
  useTo?: string
  planningEligibleOnly?: boolean
  page?: number
  size?: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const path = params.supplierId === 'me' ? '/supplier/me/teams' : `/suppliers/${params.supplierId}/teams`
  const query: Record<string, string | number | boolean | undefined> = { page: params.page ?? 0, size: params.size ?? 50 }
  if (params.useFrom && params.useTo) {
    query.useFrom = params.useFrom
    query.useTo = params.useTo
    if (params.planningEligibleOnly) query.planningEligibleOnly = true
  }
  return cleanCoreRequest({
    method: 'GET',
    path,
    auth: 'required',
    query,
    signal: params.signal,
    decode: raw => decodeCatalogPage(raw, decodeCrewTeamPackage, 'INVALID_TEAM_PAGE'),
    fetchImpl: params.fetchImpl,
  })
}

export function proposeCrewTeam(params: {
  supplierId: string | 'me'
  contractId: string
  code: string
  name: string
  teamType: CrewTeamType
  headcount: number
  contactName?: string
  pricePerDayVnd: number
  previousTeamId?: string | null
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const path = params.supplierId === 'me' ? '/supplier/me/teams' : `/suppliers/${params.supplierId}/teams`
  return cleanCoreRequest({
    method: 'POST',
    path,
    auth: 'required',
    body: {
      contractId: params.contractId,
      code: params.code.trim().toUpperCase(),
      name: params.name.trim(),
      teamType: params.teamType,
      headcount: params.headcount,
      ...(params.contactName?.trim() ? { contactName: params.contactName.trim() } : {}),
      pricePerDayVnd: params.pricePerDayVnd,
      ...(params.previousTeamId ? { previousTeamId: params.previousTeamId } : {}),
    },
    signal: params.signal,
    decode: raw => decodeCrewTeamPackage(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function transitionCrewTeam(params: {
  supplierId: string
  teamId: string
  action: 'approve' | 'retire'
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/suppliers/${params.supplierId}/teams/${params.teamId}/${params.action}`,
    auth: 'required',
    body: { revision: params.revision },
    signal: params.signal,
    decode: raw => decodeCrewTeamPackage(raw),
    fetchImpl: params.fetchImpl,
  })
}

// --- 02B: SHIP_INCLUDED Activity Detail (GET /api/internal/ship-activities/{id}) ---

export function getShipIncludedActivityDetail(params: {
  activityId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/internal/ship-activities/${params.activityId}`,
    auth: 'required',
    signal: params.signal,
    decode: raw => decodeCatalogOffering(raw),
    fetchImpl: params.fetchImpl,
  })
}
