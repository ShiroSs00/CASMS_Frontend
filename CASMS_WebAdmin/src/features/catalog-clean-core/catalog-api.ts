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
  allowedTeamTypes: readonly CrewTeamType[]
  canCreateTeam: boolean
  pendingContractCount?: number
  pendingRateCount?: number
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

export type CommercialRateActivationMode = 'DIRECT' | 'LEGACY_APPROVAL'
export type CommercialRateEditMode = 'DIRECT_CREATED' | 'IN_PLACE' | 'SUCCESSOR_CREATED'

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
  offeringCode?: string | null
  offeringName?: string | null
  activationMode?: CommercialRateActivationMode | null
  directActivatedBy?: string | null
  directActivatedAt?: string | null
  predecessorRateId?: string | null
  editMode?: CommercialRateEditMode | null
  isReferenced?: boolean | null
  canEditInPlace?: boolean | null
  canSupersede?: boolean | null
  originalEffectiveTo?: string | null
  supersededAt?: string | null
  supersededBy?: string | null
  previousEffectiveTo?: string | null
  predecessorCutoffTo?: string | null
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
  itemCount: number | null
  enabledItemCount: number | null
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
  const kind = (str(raw, 'kind') === 'CREW' ? 'CREW' : 'SERVICE_ACTIVITY') as SupplierKind
  const status = str(raw, 'status')
  const rawAllowedTeams = raw.allowed_team_types ?? raw.allowedTeamTypes
  const allowedTeamTypes: CrewTeamType[] = Array.isArray(rawAllowedTeams)
    ? rawAllowedTeams.filter((t): t is CrewTeamType => t === 'SHIP_CREW' || t === 'HOUSEKEEPING_CREW')
    : status === 'ACTIVE' && kind === 'CREW'
      ? capabilities.filter((c): c is CrewTeamType => c === 'SHIP_CREW' || c === 'HOUSEKEEPING_CREW')
      : []
  const rawCanCreate = raw.can_create_team ?? raw.canCreateTeam
  const canCreateTeam = typeof rawCanCreate === 'boolean' ? rawCanCreate : allowedTeamTypes.length > 0
  const pendingContractCount = optNum(raw, 'pending_contract_count', 'pendingContractCount')
  const pendingRateCount = optNum(raw, 'pending_rate_count', 'pendingRateCount')
  return {
    id: str(raw, 'id'),
    code: str(raw, 'code'),
    name: str(raw, 'name'),
    kind,
    contactName: optStr(raw, 'contact_name', 'contactName'),
    contactEmail: optStr(raw, 'contact_email', 'contactEmail'),
    contactPhone: optStr(raw, 'contact_phone', 'contactPhone'),
    status,
    revision: num(raw, 'revision'),
    capabilities,
    allowedTeamTypes,
    canCreateTeam,
    ...(pendingContractCount !== null && Number.isSafeInteger(pendingContractCount) && pendingContractCount >= 0
      ? { pendingContractCount }
      : {}),
    ...(pendingRateCount !== null && Number.isSafeInteger(pendingRateCount) && pendingRateCount >= 0
      ? { pendingRateCount }
      : {}),
  }
}

const ALLOWED_CONTRACT_STATUSES = new Set(['DRAFT', 'ACTIVE', 'EXPIRED', 'TERMINATED'])
const ALLOWED_RATE_STATUSES = new Set(['PROPOSED', 'APPROVED', 'REJECTED', 'RETIRED'])
const ALLOWED_TEAM_STATUSES = new Set(['PROPOSED', 'APPROVED', 'RETIRED'])

/**
 * Validates strict YYYY-MM-DD real calendar date (accepts leap year 2028-02-29, rejects 2026-02-30).
 */
export function isStrictLocalDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!m) return false
  const year = Number(m[1])
  const month = Number(m[2])
  const day = Number(m[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const probe = new Date(Date.UTC(year, month - 1, day))
  return (
    probe.getUTCFullYear() === year
    && probe.getUTCMonth() === month - 1
    && probe.getUTCDate() === day
  )
}

function reqStrictRevision(row: Record<string, unknown>, code: string): number {
  const v = row.revision
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) {
    malformed(code)
  }
  return v
}

function reqStrictMoneyVnd(row: Record<string, unknown>, snake: string, camel: string, code: string): number {
  const v = row[snake] !== undefined ? row[snake] : row[camel]
  if (typeof v === 'number') {
    if (!Number.isSafeInteger(v) || v < 0) malformed(code)
    return v
  }
  if (typeof v === 'string') {
    const trimmed = v.trim()
    if (!/^\d+(?:\.0+)?$/.test(trimmed)) malformed(code)
    const intPart = trimmed.split('.')[0] ?? ''
    const n = Number(intPart)
    if (!Number.isSafeInteger(n) || n < 0 || String(n) !== intPart.replace(/^0+(?=\d)/, '')) malformed(code)
    return n
  }
  malformed(code)
}

function countDecimalFractionDigits(n: number): number {
  const raw = String(n)
  if (!/e/i.test(raw)) {
    const frac = raw.split('.')[1] ?? ''
    return frac.replace(/0+$/, '').length
  }
  const [mantissa = '', expStr = '0'] = raw.toLowerCase().split('e')
  const exp = Number(expStr)
  if (!Number.isInteger(exp)) return Number.POSITIVE_INFINITY
  const [intPart = '', fracPart = ''] = mantissa.split('.')
  const sigDigits = `${intPart}${fracPart}`.replace(/^0+/, '').replace(/0+$/, '')
  if (!sigDigits) return 0
  return Math.max(0, fracPart.length - exp)
}

function reqStrictCommissionFraction(row: Record<string, unknown>, snake: string, camel: string, code: string): number {
  const v = row[snake] !== undefined ? row[snake] : row[camel]
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || v < 0 || v > 1) malformed(code)
    if (countDecimalFractionDigits(v) > 6) malformed(code)
    return v
  }
  if (typeof v === 'string') {
    const trimmed = v.trim()
    if (!/^\d+(?:\.\d+)?$/.test(trimmed)) malformed(code)
    const frac = (trimmed.split('.')[1] ?? '').replace(/0+$/, '')
    if (frac.length > 6) malformed(code)
    const n = Number(trimmed)
    if (!Number.isFinite(n) || n < 0 || n > 1) malformed(code)
    return n
  }
  malformed(code)
}

export function decodeSupplierContract(raw: unknown, expectedSupplierId?: string): SupplierContract {
  if (!isRecord(raw)) malformed('INVALID_CONTRACT')
  const id = str(raw, 'id')
  const supplierId = str(raw, 'supplier_id', 'supplierId')
  const code = str(raw, 'code')
  const validFrom = str(raw, 'valid_from', 'validFrom')
  const validTo = str(raw, 'valid_to', 'validTo')
  const status = str(raw, 'status')
  if (!id) malformed('INVALID_CONTRACT_ID')
  if (!supplierId) malformed('INVALID_CONTRACT_SUPPLIER_ID')
  if (expectedSupplierId && supplierId !== expectedSupplierId) malformed('CONTRACT_SUPPLIER_MISMATCH')
  if (!code) malformed('INVALID_CONTRACT_CODE')
  if (!isStrictLocalDate(validFrom) || !isStrictLocalDate(validTo) || validTo < validFrom) {
    malformed('INVALID_CONTRACT_DATES')
  }
  if (!ALLOWED_CONTRACT_STATUSES.has(status)) malformed('INVALID_CONTRACT_STATUS')
  const revision = reqStrictRevision(raw, 'INVALID_CONTRACT_REVISION')
  return {
    id,
    supplierId,
    code,
    validFrom,
    validTo,
    signedOn: optStr(raw, 'signed_on', 'signedOn'),
    documentRef: optStr(raw, 'document_ref', 'documentRef'),
    terms: optStr(raw, 'terms'),
    status,
    submittedAt: optStr(raw, 'submitted_at', 'submittedAt'),
    approvedAt: optStr(raw, 'approved_at', 'approvedAt'),
    revision,
    eligible: optBool(raw, 'eligible'),
    planningEligible: optBool(raw, 'planning_eligible', 'planningEligible'),
    planningBlockerReason: optStr(raw, 'planning_blocker_reason', 'planningBlockerReason'),
  }
}

export function decodeCommercialRate(raw: unknown, expectedContractId?: string): CommercialRate {
  if (!isRecord(raw)) malformed('INVALID_RATE')
  const id = str(raw, 'id')
  const contractId = str(raw, 'contract_id', 'contractId')
  const offeringId = str(raw, 'offering_id', 'offeringId')
  const status = str(raw, 'status')
  const effectiveFrom = str(raw, 'effective_from', 'effectiveFrom')
  const effectiveTo = str(raw, 'effective_to', 'effectiveTo')
  if (!id) malformed('INVALID_RATE_ID')
  if (!contractId) malformed('INVALID_RATE_CONTRACT_ID')
  if (expectedContractId && contractId !== expectedContractId) malformed('RATE_CONTRACT_MISMATCH')
  if (!offeringId) malformed('INVALID_RATE_OFFERING_ID')
  if (!ALLOWED_RATE_STATUSES.has(status)) malformed('INVALID_RATE_STATUS')
  if (!isStrictLocalDate(effectiveFrom) || !isStrictLocalDate(effectiveTo) || effectiveTo < effectiveFrom) {
    malformed('INVALID_RATE_DATES')
  }
  const priceVnd = reqStrictMoneyVnd(raw, 'price_vnd', 'priceVnd', 'INVALID_RATE_PRICE')
  const commissionRate = reqStrictCommissionFraction(raw, 'commission_rate', 'commissionRate', 'INVALID_RATE_COMMISSION')
  const revision = reqStrictRevision(raw, 'INVALID_RATE_REVISION')
  const rawActivationMode = optStr(raw, 'activation_mode', 'activationMode')
  const activationMode: CommercialRateActivationMode | null =
    rawActivationMode === 'DIRECT' || rawActivationMode === 'LEGACY_APPROVAL' ? rawActivationMode : null
  const rawEditMode = optStr(raw, 'edit_mode', 'editMode')
  const editMode: CommercialRateEditMode | null =
    rawEditMode === 'DIRECT_CREATED' || rawEditMode === 'IN_PLACE' || rawEditMode === 'SUCCESSOR_CREATED'
      ? rawEditMode
      : null
  return {
    id,
    contractId,
    offeringId,
    priceVnd,
    commissionRate,
    effectiveFrom,
    effectiveTo,
    status,
    revision,
    offeringCode: optStr(raw, 'offering_code', 'offeringCode'),
    offeringName: optStr(raw, 'offering_name', 'offeringName'),
    activationMode,
    directActivatedBy: optStr(raw, 'direct_activated_by', 'directActivatedBy'),
    directActivatedAt: optStr(raw, 'direct_activated_at', 'directActivatedAt'),
    predecessorRateId: optStr(raw, 'predecessor_rate_id', 'predecessorRateId'),
    editMode,
    isReferenced: optBool(raw, 'is_referenced', 'isReferenced'),
    canEditInPlace: optBool(raw, 'can_edit_in_place', 'canEditInPlace'),
    canSupersede: optBool(raw, 'can_supersede', 'canSupersede'),
    originalEffectiveTo: optStr(raw, 'original_effective_to', 'originalEffectiveTo'),
    supersededAt: optStr(raw, 'superseded_at', 'supersededAt'),
    supersededBy: optStr(raw, 'superseded_by', 'supersededBy'),
    previousEffectiveTo: optStr(raw, 'previous_effective_to', 'previousEffectiveTo'),
    predecessorCutoffTo: optStr(raw, 'predecessor_cutoff_to', 'predecessorCutoffTo'),
    eligible: optBool(raw, 'eligible'),
    planningEligible: optBool(raw, 'planning_eligible', 'planningEligible'),
    planningBlockerReason: optStr(raw, 'planning_blocker_reason', 'planningBlockerReason'),
  }
}

const PRODUCT_UNIT_LABELS_VI: Readonly<Record<string, string>> = {
  CUP: 'Ly',
  GLASS: 'Ly',
  MUG: 'Cốc',
  BOTTLE: 'Chai',
  CAN: 'Lon',
  PLATE: 'Đĩa',
  BOWL: 'Tô',
  PORTION: 'Phần',
  SERVING: 'Phần',
  SET: 'Suất',
  COMBO: 'Combo',
  BOX: 'Hộp',
  PACK: 'Gói',
  BAG: 'Túi',
  PIECE: 'Cái',
  PCS: 'Cái',
  UNIT: 'Đơn vị',
  PAX: 'Khách',
  PERSON: 'Khách',
  GUEST: 'Khách',
  HOUR: 'Giờ',
  HR: 'Giờ',
  SESSION: 'Buổi',
  TRIP: 'Chuyến',
  TICKET: 'Vé',
  KG: 'kg',
  G: 'g',
  LITER: 'Lít',
  ML: 'ml',
}

export function formatProductUnitLabelVi(raw: string | null | undefined): string {
  if (!raw) return '—'
  const trimmed = raw.trim()
  if (!trimmed) return '—'
  return PRODUCT_UNIT_LABELS_VI[trimmed.toUpperCase()] ?? trimmed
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

function decodeOptionalMenuItemCounts(raw: Record<string, unknown>): { itemCount: number | null; enabledItemCount: number | null } {
  const rawTotal = raw.item_count !== undefined ? raw.item_count : raw.itemCount
  const rawEnabled = raw.enabled_item_count !== undefined ? raw.enabled_item_count : raw.enabledItemCount

  let itemCount: number | null = null
  if (rawTotal !== undefined && rawTotal !== null) {
    if (typeof rawTotal !== 'number' || !Number.isSafeInteger(rawTotal) || rawTotal < 0) {
      malformed('INVALID_MENU_ITEM_COUNTS')
    }
    itemCount = rawTotal
  }

  let enabledItemCount: number | null = null
  if (rawEnabled !== undefined && rawEnabled !== null) {
    if (typeof rawEnabled !== 'number' || !Number.isSafeInteger(rawEnabled) || rawEnabled < 0) {
      malformed('INVALID_MENU_ITEM_COUNTS')
    }
    enabledItemCount = rawEnabled
  }

  if (enabledItemCount !== null && (itemCount === null || enabledItemCount > itemCount)) {
    malformed('INVALID_MENU_ITEM_COUNTS')
  }

  return { itemCount, enabledItemCount }
}

/**
 * Forward-compatible formatter for BE03 menu item counts.
 * Never coerces missing counts to 0 and never infers item_count as enabled count.
 */
export function formatMenuItemCountSummary(menu: Pick<CatalogMenu, 'itemCount' | 'enabledItemCount'>): string | null {
  if (menu.itemCount !== null && menu.enabledItemCount !== null) {
    return `${menu.enabledItemCount}/${menu.itemCount} món đang bật`
  }
  if (menu.itemCount !== null) {
    return `${menu.itemCount} món`
  }
  return null
}

export function decodeCatalogMenu(raw: unknown): CatalogMenu {
  if (!isRecord(raw)) malformed('INVALID_MENU')
  const { itemCount, enabledItemCount } = decodeOptionalMenuItemCounts(raw)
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
    itemCount,
    enabledItemCount,
    items: itemsRaw.map(it => ({
      productId: str(it, 'product_id', 'productId'),
      displayName: str(it, 'display_name', 'displayName'),
      portionDescription: optStr(it, 'portion_description', 'portionDescription'),
      sortOrder: num(it, 'sort_order', 'sortOrder'),
      enabled: it.enabled === undefined ? true : Boolean(it.enabled),
    })),
  }
}

/**
 * Strict decoder for canonical menu detail (GET /supplier/me/menus/{id} & PUT /items).
 * Never coerces missing/malformed items to [] or string "false" to true.
 */
export function decodeCatalogMenuDetail(raw: unknown, expectedMenuId?: string): CatalogMenu {
  if (!isRecord(raw)) malformed('INVALID_MENU_DETAIL')
  const id = str(raw, 'id')
  if (!id) malformed('INVALID_MENU_DETAIL_ID')
  if (expectedMenuId && id !== expectedMenuId) malformed('MENU_DETAIL_ID_MISMATCH')

  const rawRev = raw.revision
  if (typeof rawRev !== 'number' || !Number.isInteger(rawRev) || rawRev < 0) {
    malformed('INVALID_MENU_DETAIL_REVISION')
  }

  if (!Array.isArray(raw.items)) {
    malformed('MISSING_MENU_DETAIL_ITEMS')
  }

  const seenProducts = new Set<string>()
  const decodedItems: CatalogMenuItem[] = raw.items.map(entry => {
    if (!isRecord(entry)) malformed('INVALID_MENU_ITEM_ENTRY')
    const productId = str(entry, 'product_id', 'productId')
    if (!productId) malformed('INVALID_MENU_ITEM_PRODUCT_ID')
    if (seenProducts.has(productId)) malformed('DUPLICATE_MENU_ITEM_PRODUCT')
    seenProducts.add(productId)

    const displayName = str(entry, 'display_name', 'displayName')
    if (!displayName) malformed('INVALID_MENU_ITEM_DISPLAY_NAME')

    const rawSort = entry.sort_order ?? entry.sortOrder
    if (typeof rawSort !== 'number' || !Number.isInteger(rawSort) || rawSort < 0) {
      malformed('INVALID_MENU_ITEM_SORT_ORDER')
    }

    const rawEnabled = entry.enabled
    if (typeof rawEnabled !== 'boolean') {
      malformed('INVALID_MENU_ITEM_ENABLED')
    }

    return {
      productId,
      displayName,
      portionDescription: optStr(entry, 'portion_description', 'portionDescription'),
      sortOrder: rawSort,
      enabled: rawEnabled,
    }
  })

  const counts = decodeOptionalMenuItemCounts(raw)
  return {
    id,
    supplierId: str(raw, 'supplier_id', 'supplierId'),
    offeringId: str(raw, 'offering_id', 'offeringId'),
    name: str(raw, 'name'),
    effectiveFrom: str(raw, 'effective_from', 'effectiveFrom'),
    effectiveTo: str(raw, 'effective_to', 'effectiveTo'),
    status: str(raw, 'status'),
    version: optNum(raw, 'version'),
    revision: rawRev,
    itemCount: counts.itemCount ?? decodedItems.length,
    enabledItemCount: counts.enabledItemCount ?? decodedItems.filter(it => it.enabled).length,
    items: decodedItems,
  }
}

export function decodeCrewTeamPackage(raw: unknown): CrewTeamPackage {
  if (!isRecord(raw)) malformed('INVALID_TEAM')
  const id = str(raw, 'id')
  const supplierId = str(raw, 'supplier_id', 'supplierId')
  const contractId = str(raw, 'contract_id', 'contractId')
  const code = str(raw, 'code')
  const status = str(raw, 'status')
  if (!id || !supplierId || !contractId || !code) malformed('INVALID_TEAM_IDENTITY')
  if (!ALLOWED_TEAM_STATUSES.has(status)) malformed('INVALID_TEAM_STATUS')
  const teamType = str(raw, 'team_type', 'teamType')
  if (teamType !== 'HOUSEKEEPING_CREW' && teamType !== 'SHIP_CREW') malformed('INVALID_TEAM_TYPE')
  const headcount = raw.headcount
  if (typeof headcount !== 'number' || !Number.isSafeInteger(headcount) || headcount < 1) malformed('INVALID_TEAM_SIZE')
  const rawPrice = raw.price_per_day_vnd !== undefined ? raw.price_per_day_vnd : raw.pricePerDayVnd
  let price: number | null = null
  if (rawPrice !== undefined && rawPrice !== null) {
    price = reqStrictMoneyVnd(raw, 'price_per_day_vnd', 'pricePerDayVnd', 'INVALID_TEAM_PRICE')
  }
  const revision = reqStrictRevision(raw, 'INVALID_TEAM_REVISION')
  return {
    id,
    supplierId,
    contractId,
    code,
    name: str(raw, 'name'),
    teamType,
    headcount,
    contactName: optStr(raw, 'contact_name', 'contactName'),
    pricePerDayVnd: price,
    version: num(raw, 'version') || 1,
    previousTeamId: optStr(raw, 'previous_team_id', 'previousTeamId'),
    status,
    revision,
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
  const trimmed = input.trim()
  if (!trimmed) return null
  // Accept pure integer digits OR properly grouped 3-digit thousands separators (dot, comma, or space);
  // reject decimal fractions such as "12.5" or "100.50" instead of silently multiplying by 10/100.
  const isPureDigits = /^\d+$/.test(trimmed)
  const isGroupedDot = /^\d{1,3}(?:\.\d{3})+$/.test(trimmed)
  const isGroupedComma = /^\d{1,3}(?:,\d{3})+$/.test(trimmed)
  const isGroupedSpace = /^\d{1,3}(?:\s\d{3})+$/.test(trimmed)
  if (!isPureDigits && !isGroupedDot && !isGroupedComma && !isGroupedSpace) return null
  const cleaned = trimmed.replace(/[.,\s]/g, '')
  const value = Number(cleaned)
  if (!Number.isSafeInteger(value) || value < 0) return null
  return value
}

export type CommissionPercentParseResult =
  | { ok: true; percent: number; fraction: number }
  | { ok: false; reason: 'empty' | 'format' | 'range' | 'precision'; message: string }

/**
 * Unified commission percentage parser matching BE CatalogInput.commission(BigDecimal):
 * - Rejects empty/whitespace (NEVER coerces "" to 0)
 * - Rejects negative, > 100%, NaN, Infinity, scientific notation (e.g. 1e2)
 * - Allows explicit "0" (0%) and "100" (100%)
 * - Enforces at most 4 decimal places on percentage (<= 6 decimal places on fraction)
 */
export function parseCommissionPercentInput(percentInput: string): CommissionPercentParseResult {
  const trimmed = percentInput.trim()
  if (!trimmed) {
    return { ok: false, reason: 'empty', message: 'Vui lòng nhập tỷ lệ hoa hồng.' }
  }
  if (trimmed.startsWith('-')) {
    return { ok: false, reason: 'range', message: 'Tỷ lệ hoa hồng phải từ 0 đến 100%.' }
  }
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) {
    return { ok: false, reason: 'format', message: 'Tỷ lệ hoa hồng không đúng định dạng số thập phân.' }
  }
  const fracPart = trimmed.split('.')[1] ?? ''
  const trimmedFrac = fracPart.replace(/0+$/, '')
  if (trimmedFrac.length > 4) {
    return { ok: false, reason: 'precision', message: 'Tỷ lệ hoa hồng chỉ hỗ trợ tối đa 4 chữ số thập phân.' }
  }
  const percent = Number(trimmed)
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
    return { ok: false, reason: 'range', message: 'Tỷ lệ hoa hồng phải từ 0 đến 100%.' }
  }
  const fraction = Math.round(percent * 10_000) / 1_000_000
  return { ok: true, percent, fraction }
}

export function percentToCommissionFraction(percentInput: string): number | null {
  const parsed = parseCommissionPercentInput(percentInput)
  return parsed.ok ? parsed.fraction : null
}

export function formatContractStatusLabel(contract: Pick<SupplierContract, 'status' | 'submittedAt'>): string {
  if (contract.status === 'DRAFT') return contract.submittedAt ? 'Đã gửi duyệt' : 'Bản nháp'
  if (contract.status === 'ACTIVE') return 'Đang hiệu lực'
  if (contract.status === 'TERMINATED') return 'Đã chấm dứt'
  if (contract.status === 'EXPIRED') return 'Hết hiệu lực'
  return 'Chưa xác định'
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
    case 'EXPIRED': return 'Hết hiệu lực'
    case 'TERMINATED': return 'Đã chấm dứt'
    default: return 'Chưa xác định'
  }
}

// --- B1: Suppliers & Contracts ---

export function listSuppliers(params: {
  q?: string
  status?: 'DRAFT' | 'ACTIVE' | 'INACTIVE' | ''
  /**
   * BE-G6-01 (PR #157–158 SupplierCatalog.java:36–40): BE accepts SERVICE_ACTIVITY & CREW
   * directly as server-side query params.
   */
  kind?: SupplierKind | ''
  page?: number
  size?: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
} = {}) {
  const query: Record<string, string | number | undefined> = { page: params.page ?? 0, size: params.size ?? 20 }
  if (params.q?.trim()) query.q = params.q.trim()
  if (params.status === 'DRAFT' || params.status === 'ACTIVE' || params.status === 'INACTIVE') {
    query.status = params.status
  }
  if (params.kind === 'SERVICE_ACTIVITY' || params.kind === 'CREW') {
    query.kind = params.kind
  }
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
    decode: raw => decodeCatalogPage(raw, r => decodeSupplierContract(r, params.supplierId === 'me' ? undefined : params.supplierId), 'INVALID_CONTRACT_PAGE'),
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
    decode: raw => decodeSupplierContract(raw, params.supplierId),
    fetchImpl: params.fetchImpl,
  })
}

export function editSupplierContract(params: {
  supplierId: string
  contractId: string
  validFrom: string
  validTo: string
  signedOn?: string | null
  documentRef?: string | null
  terms?: string | null
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'PATCH',
    path: `/suppliers/${params.supplierId}/contracts/${params.contractId}`,
    auth: 'required',
    body: {
      validFrom: params.validFrom,
      validTo: params.validTo,
      signedOn: params.signedOn?.trim() || null,
      documentRef: params.documentRef?.trim() || null,
      terms: params.terms?.trim() || null,
      revision: params.revision,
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
  code?: string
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
  const normalizedCode = params.code?.trim().toUpperCase()
  return cleanCoreRequest({
    method: 'POST',
    path: params.shipIncluded ? '/internal/ship-activities' : '/supplier/me/offerings',
    auth: 'required',
    body: {
      ...(normalizedCode ? { code: normalizedCode } : {}),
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

export function editOffering(params: {
  shipIncluded?: boolean
  offeringId: string
  revision: number
  name: string
  description?: string | null
  kind: OfferingKind
  locationType: OfferingLocationType
  capacity?: number | null
  durationMinutes?: number | null
  requiresReservation: boolean
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const base = params.shipIncluded ? '/internal/ship-activities' : '/supplier/me/offerings'
  return cleanCoreRequest({
    method: 'PATCH',
    path: `${base}/${params.offeringId}`,
    auth: 'required',
    body: {
      revision: params.revision,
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

export function createProduct(params: { code?: string; name: string; description?: string; unit: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  const normalizedCode = params.code?.trim().toUpperCase()
  return cleanCoreRequest({
    method: 'POST',
    path: '/supplier/me/products',
    auth: 'required',
    body: {
      ...(normalizedCode ? { code: normalizedCode } : {}),
      name: params.name.trim(),
      description: params.description?.trim() || null,
      unit: params.unit.trim(),
    },
    signal: params.signal,
    decode: raw => decodeCatalogProduct(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function editProduct(params: {
  productId: string
  revision: number
  name: string
  description?: string | null
  unit: string
  status?: 'ACTIVE' | 'INACTIVE' | null
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'PATCH',
    path: `/supplier/me/products/${params.productId}`,
    auth: 'required',
    body: {
      revision: params.revision,
      name: params.name.trim(),
      description: params.description?.trim() || null,
      unit: params.unit.trim(),
      ...(params.status ? { status: params.status } : {}),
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

export function editMenu(params: {
  menuId: string
  revision: number
  name: string
  effectiveFrom: string
  effectiveTo: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'PATCH',
    path: `/supplier/me/menus/${params.menuId}`,
    auth: 'required',
    body: {
      revision: params.revision,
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
    decode: raw => decodeCatalogMenuDetail(raw, params.menuId),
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
    decode: raw => decodeCatalogMenuDetail(raw, params.action === 'versions' ? undefined : params.menuId),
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
  edits: (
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
      }
  ) & {
    availabilityWindows?: readonly { start: string; end: string }[]
    tripSpecificConfirmed?: boolean
    confirmedCapacity?: number | null
    effectiveFrom?: string | null
    effectiveTo?: string | null
    confirmedByExternal?: string | null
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
    availabilityWindows: edits.availabilityWindows !== undefined
      ? edits.availabilityWindows.map(w => ({ start: w.start, end: w.end }))
      : (existing ? existing.availabilityWindows.map(w => ({ start: w.start, end: w.end })) : []),
    tripSpecificConfirmed: edits.tripSpecificConfirmed !== undefined
      ? edits.tripSpecificConfirmed
      : (existing ? existing.tripSpecificConfirmed : false),
    ...(edits.confirmedCapacity !== undefined
      ? { confirmedCapacity: edits.confirmedCapacity }
      : existing?.confirmedCapacity !== undefined ? { confirmedCapacity: existing.confirmedCapacity } : {}),
    ...(edits.effectiveFrom !== undefined
      ? { effectiveFrom: edits.effectiveFrom }
      : existing?.effectiveFrom !== undefined ? { effectiveFrom: existing.effectiveFrom } : {}),
    ...(edits.effectiveTo !== undefined
      ? { effectiveTo: edits.effectiveTo }
      : existing?.effectiveTo !== undefined ? { effectiveTo: existing.effectiveTo } : {}),
    ...(edits.confirmedByExternal !== undefined
      ? { confirmedByExternal: edits.confirmedByExternal }
      : existing?.confirmedByExternal !== undefined ? { confirmedByExternal: existing.confirmedByExternal } : {}),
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

export type SupplierScopedStopView = {
  cruisePortId: string
  seq: number
  portId: string
  portCode: string
  portName: string
  arrivalAt: string
  earliestDisembarkAt: string | null
  allAboardDeadlineAt: string | null
  departureAt: string
  shoreAccessApplicable: boolean
}

export type SupplierScopedOfferingRef = {
  offeringId: string
  offeringCode: string
  offeringName: string
  placementId: string | null
  destinationId: string | null
  portId: string | null
  capacity: number | null
  durationMinutes: number | null
}

export type SupplierShoreConfirmationView = {
  id: string
  cruiseId: string
  cruisePortId: string
  offeringId: string
  supplierId: string
  confirmedStartsAt: string
  confirmedEndsAt: string
  confirmedCapacity: number
  status: string
  sourceReference: string | null
  confirmedBy: string | null
  confirmedAt: string | null
  canRevoke?: boolean
  revokeBlocker?: string | null
}

export type SupplierScopedCruiseDiscoveryItem = {
  cruiseId: string
  cruiseCode: string
  cruiseTitle: string
  cruiseStatus: string
  departureAt: string
  returnAt: string
  stops: readonly SupplierScopedStopView[]
  ownOfferings: readonly SupplierScopedOfferingRef[]
  existingConfirmations: readonly SupplierShoreConfirmationView[]
  allowedActions: readonly string[]
  actionBlockers: readonly string[]
}

function decodeSupplierShoreConfirmation(raw: unknown): SupplierShoreConfirmationView {
  if (!isRecord(raw)) malformed('INVALID_SHORE_CONFIRMATION')
  return {
    id: str(raw, 'id'),
    cruiseId: str(raw, 'cruiseId', 'cruise_id'),
    cruisePortId: str(raw, 'cruisePortId', 'cruise_port_id'),
    offeringId: str(raw, 'offeringId', 'offering_id'),
    supplierId: str(raw, 'supplierId', 'supplier_id'),
    confirmedStartsAt: str(raw, 'confirmedStartsAt', 'confirmed_starts_at'),
    confirmedEndsAt: str(raw, 'confirmedEndsAt', 'confirmed_ends_at'),
    confirmedCapacity: num(raw, 'confirmedCapacity', 'confirmed_capacity'),
    status: str(raw, 'status') || 'CONFIRMED',
    sourceReference: optStr(raw, 'sourceReference', 'source_reference'),
    confirmedBy: optStr(raw, 'confirmedBy', 'confirmed_by'),
    confirmedAt: optStr(raw, 'confirmedAt', 'confirmed_at'),
    canRevoke: typeof raw.canRevoke === 'boolean'
      ? raw.canRevoke
      : typeof raw.can_revoke === 'boolean'
        ? raw.can_revoke
        : undefined,
    revokeBlocker: optStr(raw, 'revokeBlocker', 'revoke_blocker'),
  }
}

export function listSupplierShoreConfirmationCruises(params: {
  status?: string
  q?: string
  includePortMatchedDrafts?: boolean
  page?: number
  size?: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
} = {}) {
  const query: Record<string, string | number | undefined> = { page: params.page ?? 0, size: params.size ?? 20 }
  if (params.status?.trim()) query.status = params.status.trim()
  if (params.q?.trim()) query.q = params.q.trim()
  if (params.includePortMatchedDrafts === true) query.includePortMatchedDrafts = 'true'
  return cleanCoreRequest({
    method: 'GET',
    path: '/supplier/me/shore-confirmation-cruises',
    auth: 'required',
    query,
    signal: params.signal,
    decode: raw => decodeCatalogPage<SupplierScopedCruiseDiscoveryItem>(raw, row => {
      const stops = Array.isArray(row.stops)
        ? row.stops.filter(isRecord).map(s => ({
            cruisePortId: str(s, 'cruisePortId', 'cruise_port_id'),
            seq: num(s, 'seq'),
            portId: str(s, 'portId', 'port_id'),
            portCode: str(s, 'portCode', 'port_code'),
            portName: str(s, 'portName', 'port_name'),
            arrivalAt: str(s, 'arrivalAt', 'arrival_at'),
            earliestDisembarkAt: optStr(s, 'earliestDisembarkAt', 'earliest_disembark_at'),
            allAboardDeadlineAt: optStr(s, 'allAboardDeadlineAt', 'all_aboard_deadline_at'),
            departureAt: str(s, 'departureAt', 'departure_at'),
            shoreAccessApplicable: Boolean(s.shoreAccessApplicable ?? s.shore_access_applicable),
          }))
        : []
      const ownOfferings = Array.isArray(row.ownOfferings)
        ? row.ownOfferings.filter(isRecord).map(o => ({
            offeringId: str(o, 'offeringId', 'offering_id'),
            offeringCode: str(o, 'offeringCode', 'offering_code'),
            offeringName: str(o, 'offeringName', 'offering_name'),
            placementId: optStr(o, 'placementId', 'placement_id'),
            destinationId: optStr(o, 'destinationId', 'destination_id'),
            portId: optStr(o, 'portId', 'port_id'),
            capacity: optNum(o, 'capacity'),
            durationMinutes: optNum(o, 'durationMinutes', 'duration_minutes'),
          }))
        : []
      const existingConfirmations = Array.isArray(row.existingConfirmations)
        ? row.existingConfirmations.map(decodeSupplierShoreConfirmation)
        : []
      const allowedActions = Array.isArray(row.allowedActions)
        ? row.allowedActions.filter((a): a is string => typeof a === 'string')
        : []
      const actionBlockers = Array.isArray(row.actionBlockers)
        ? row.actionBlockers.filter((b): b is string => typeof b === 'string')
        : []
      return {
        cruiseId: str(row, 'cruiseId', 'cruise_id'),
        cruiseCode: str(row, 'cruiseCode', 'cruise_code'),
        cruiseTitle: str(row, 'cruiseTitle', 'cruise_title'),
        cruiseStatus: str(row, 'cruiseStatus', 'cruise_status'),
        departureAt: str(row, 'departureAt', 'departure_at'),
        returnAt: str(row, 'returnAt', 'return_at'),
        stops,
        ownOfferings,
        existingConfirmations,
        allowedActions,
        actionBlockers,
      }
    }, 'INVALID_SUPPLIER_SHORE_CRUISES'),
    fetchImpl: params.fetchImpl,
  })
}

export function createSupplierShoreConfirmation(params: {
  cruiseId: string
  cruisePortId: string
  offeringId: string
  confirmedStartsAt: string
  confirmedEndsAt: string
  confirmedCapacity: number
  sourceReference?: string | null
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/shore-confirmations`,
    auth: 'required',
    body: {
      cruisePortId: params.cruisePortId,
      offeringId: params.offeringId,
      confirmedStartsAt: params.confirmedStartsAt,
      confirmedEndsAt: params.confirmedEndsAt,
      confirmedCapacity: params.confirmedCapacity,
      ...(params.sourceReference?.trim() ? { sourceReference: params.sourceReference.trim() } : {}),
    },
    signal: params.signal,
    decode: decodeSupplierShoreConfirmation,
    fetchImpl: params.fetchImpl,
  })
}

export function revokeSupplierShoreConfirmation(params: {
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
    decode: decodeSupplierShoreConfirmation,
    fetchImpl: params.fetchImpl,
  })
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
    decode: raw => decodeCatalogPage(raw, r => decodeCommercialRate(r, params.contractId), 'INVALID_RATE_PAGE'),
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
    decode: raw => decodeCommercialRate(raw, params.contractId),
    fetchImpl: params.fetchImpl,
  })
}

export const createContractRate = proposeContractRate

export function editContractRate(params: {
  contractId: string
  rateId: string
  priceVnd: number
  commissionRate: number
  effectiveFrom: string
  effectiveTo: string
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'PATCH',
    path: `/supplier/me/contracts/${params.contractId}/rates/${params.rateId}`,
    auth: 'required',
    body: {
      priceVnd: params.priceVnd,
      commissionRate: params.commissionRate,
      effectiveFrom: params.effectiveFrom,
      effectiveTo: params.effectiveTo,
      revision: params.revision,
    },
    signal: params.signal,
    decode: raw => decodeCommercialRate(raw, params.contractId),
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
  q?: string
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
    decode: raw => decodeCatalogPage(raw, decodeCrewTeamPackage, 'INVALID_TEAM_PAGE'),
    fetchImpl: params.fetchImpl,
  })
}

export function proposeCrewTeam(params: {
  supplierId: string | 'me'
  contractId: string
  code?: string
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
  const normalizedCode = params.code?.trim().toUpperCase()
  return cleanCoreRequest({
    method: 'POST',
    path,
    auth: 'required',
    body: {
      contractId: params.contractId,
      ...(normalizedCode ? { code: normalizedCode } : {}),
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

// --- P02-UX-01: Canonical Menu Detail, Bounded Pagination, Planning Window Validation & Menu Preservation ---

export function getMenuDetail(params: {
  scope: 'me' | string
  menuId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const path =
    params.scope === 'me'
      ? `/supplier/me/menus/${params.menuId}`
      : `/suppliers/${params.scope}/menus/${params.menuId}`
  return cleanCoreRequest({
    method: 'GET',
    path,
    auth: 'required',
    signal: params.signal,
    decode: raw => decodeCatalogMenuDetail(raw, params.menuId),
    fetchImpl: params.fetchImpl,
  })
}

export type PlanningWindowValidation =
  | { valid: true; active: false; useFrom: ''; useTo: '' }
  | { valid: true; active: true; useFrom: string; useTo: string }
  | { valid: false; field: 'from' | 'to'; error: string }

/**
 * Validates optional commercial planning date window (useFrom, useTo).
 * - Both empty -> inactive valid filter (no query params sent).
 * - Half-filled -> invalid (never sends partial date).
 * - useTo < useFrom -> invalid.
 */
export function validatePlanningWindow(useFromRaw: string, useToRaw: string): PlanningWindowValidation {
  const from = useFromRaw.trim()
  const to = useToRaw.trim()
  if (!from && !to) return { valid: true, active: false, useFrom: '', useTo: '' }
  if (from.startsWith('INCOMPLETE:') || from.startsWith('INVALID:')) {
    return { valid: false, field: 'from', error: 'Ngày bắt đầu chưa đầy đủ hoặc không tồn tại trên lịch (dd/MM/yyyy).' }
  }
  if (to.startsWith('INCOMPLETE:') || to.startsWith('INVALID:')) {
    return { valid: false, field: 'to', error: 'Ngày kết thúc chưa đầy đủ hoặc không tồn tại trên lịch (dd/MM/yyyy).' }
  }
  if (from && !to) {
    return { valid: false, field: 'to', error: 'Vui lòng chọn ngày kết thúc để kiểm tra hiệu lực.' }
  }
  if (!from && to) {
    return { valid: false, field: 'from', error: 'Vui lòng chọn ngày bắt đầu để kiểm tra hiệu lực.' }
  }
  if (!isStrictLocalDate(from)) {
    return { valid: false, field: 'from', error: 'Ngày bắt đầu không hợp lệ (định dạng dd/MM/yyyy).' }
  }
  if (!isStrictLocalDate(to)) {
    return { valid: false, field: 'to', error: 'Ngày kết thúc không hợp lệ (định dạng dd/MM/yyyy).' }
  }
  if (to < from) {
    return { valid: false, field: 'to', error: 'Ngày kết thúc không được trước ngày bắt đầu.' }
  }
  return { valid: true, active: true, useFrom: from, useTo: to }
}

/**
 * Preserves existing menu item fields (displayName, portionDescription, sortOrder, enabled)
 * even when a product is inactive or outside the first page of the active product catalog.
 * Only adds newly selected products and removes items explicitly deselected by the user.
 */
export function buildPreservedMenuItemsPayload(
  existingItems: readonly CatalogMenuItem[],
  selectedProductIds: readonly string[],
  catalogProducts: readonly CatalogProduct[],
): readonly CatalogMenuItem[] {
  const selectedSet = new Set(selectedProductIds)
  const existingByProductId = new Map(existingItems.map(it => [it.productId, it]))
  const catalogById = new Map(catalogProducts.map(p => [p.id, p]))

  // Keep existing items in their canonical sortOrder if still selected
  const keptExisting = [...existingItems]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .filter(it => selectedSet.has(it.productId))

  const keptIds = new Set(keptExisting.map(it => it.productId))
  const newlyAdded: CatalogMenuItem[] = []
  for (const productId of selectedProductIds) {
    if (keptIds.has(productId)) continue
    const existing = existingByProductId.get(productId)
    if (existing) {
      newlyAdded.push(existing)
      keptIds.add(productId)
      continue
    }
    const product = catalogById.get(productId)
    if (!product) {
      throw new CleanCoreApiError({
        message: 'Không tìm thấy thông tin đầy đủ của một số món đã chọn. Vui lòng tải lại danh mục sản phẩm trước khi lưu.',
        status: 422,
        kind: 'malformed',
        code: 'MENU_ITEM_PRODUCT_UNRESOLVED',
      })
    }
    newlyAdded.push({
      productId: product.id,
      displayName: product.name,
      portionDescription: product.unit,
      sortOrder: 0,
      enabled: true,
    })
    keptIds.add(productId)
  }

  return [...keptExisting, ...newlyAdded].map((it, idx) => ({
    productId: it.productId,
    displayName: it.displayName,
    portionDescription: it.portionDescription,
    sortOrder: idx,
    enabled: it.enabled,
  }))
}

export async function listAllCatalogPages<T extends { id: string }>(
  fetchPage: (page: number, size: number, signal?: AbortSignal) => Promise<CatalogPage<T>>,
  options: {
    pageSize?: number
    maxPages?: number
    signal?: AbortSignal
    codePrefix: string
    entityLabel: string
  },
): Promise<readonly T[]> {
  let effectiveSize = Math.min(100, Math.max(1, options.pageSize ?? 50))
  const maxPages = Math.max(1, options.maxPages ?? 20)
  const collected: T[] = []
  const seenIds = new Set<string>()
  let expectedTotal: number | null = null

  for (let page = 0; page < maxPages; page += 1) {
    if (options.signal?.aborted) {
      throw new CleanCoreApiError({
        message: `Đã hủy tải danh sách ${options.entityLabel}.`,
        status: 0,
        kind: 'abort',
        code: 'ABORTED',
      })
    }
    const res = await fetchPage(page, effectiveSize, options.signal)
    if (!Number.isInteger(res.total) || res.total < 0) {
      throw new CleanCoreApiError({
        message: `Tổng số bản ghi ${options.entityLabel} trả về không hợp lệ.`,
        status: 502,
        kind: 'malformed',
        code: `${options.codePrefix}_INVALID_TOTAL`,
      })
    }
    if (res.page !== page) {
      throw new CleanCoreApiError({
        message: `Trang dữ liệu ${options.entityLabel} không khớp yêu cầu.`,
        status: 502,
        kind: 'malformed',
        code: `${options.codePrefix}_PAGE_MISMATCH`,
      })
    }
    if (expectedTotal === null) {
      expectedTotal = res.total
      if (expectedTotal === 0) {
        if (res.items.length > 0) {
          throw new CleanCoreApiError({
            message: `Dữ liệu ${options.entityLabel} không nhất quán với tổng số bản ghi.`,
            status: 502,
            kind: 'malformed',
            code: `${options.codePrefix}_TOTAL_MISMATCH`,
          })
        }
        return []
      }
      // Respect server-enforced effective page size if server returned a smaller valid size
      if (Number.isInteger(res.size) && res.size >= 1 && res.size <= 100 && res.size !== effectiveSize) {
        effectiveSize = res.size
      }
    } else if (res.total !== expectedTotal) {
      throw new CleanCoreApiError({
        message: `Danh sách ${options.entityLabel} vừa thay đổi trong khi tải. Vui lòng thử lại.`,
        status: 502,
        kind: 'malformed',
        code: `${options.codePrefix}_TOTAL_DRIFT`,
      })
    }

    if (res.items.length === 0 && collected.length < expectedTotal) {
      throw new CleanCoreApiError({
        message: `Thiếu dữ liệu trang ${options.entityLabel} (nhận 0/${expectedTotal} bản ghi). Vui lòng thử tải lại.`,
        status: 502,
        kind: 'malformed',
        code: `${options.codePrefix}_INCOMPLETE`,
      })
    }

    let addedOnPage = 0
    for (const item of res.items) {
      if (seenIds.has(item.id)) {
        throw new CleanCoreApiError({
          message: `Phát hiện bản ghi ${options.entityLabel} trùng lặp giữa các trang.`,
          status: 502,
          kind: 'malformed',
          code: `${options.codePrefix}_DUPLICATE_ID`,
        })
      }
      seenIds.add(item.id)
      collected.push(item)
      addedOnPage += 1
    }

    if (collected.length >= expectedTotal) {
      return collected
    }

    if (addedOnPage === 0) {
      throw new CleanCoreApiError({
        message: `Không thể tiếp tục tải danh sách ${options.entityLabel}. Vui lòng thử lại.`,
        status: 502,
        kind: 'malformed',
        code: `${options.codePrefix}_NO_PROGRESS`,
      })
    }

    // If server returned fewer items than its own reported size yet total isn't reached, data is incomplete
    if (res.items.length < effectiveSize && collected.length < expectedTotal) {
      // Allow continuing only when server returned a smaller batch consistent with its own reported size
      if (Number.isInteger(res.size) && res.size >= 1 && res.items.length === res.size) {
        effectiveSize = res.size
      } else {
        throw new CleanCoreApiError({
          message: `Dữ liệu ${options.entityLabel} trả về chưa đầy đủ (${collected.length}/${expectedTotal}). Vui lòng thử tải lại.`,
          status: 502,
          kind: 'malformed',
          code: `${options.codePrefix}_INCOMPLETE`,
        })
      }
    }
  }

  if (expectedTotal !== null && collected.length < expectedTotal) {
    throw new CleanCoreApiError({
      message: `Danh sách ${options.entityLabel} có ${expectedTotal} bản ghi, vượt quá giới hạn tải tự động. Vui lòng thu hẹp bằng tìm kiếm.`,
      status: 502,
      kind: 'malformed',
      code: `${options.codePrefix}_EXCEEDS_MAX_PAGES`,
    })
  }
  return collected
}

export function listAllSuppliers(params: {
  q?: string
  status?: 'DRAFT' | 'ACTIVE' | 'INACTIVE' | ''
  kind?: 'CREW' | ''
  signal?: AbortSignal
  fetchImpl?: typeof fetch
} = {}) {
  return listAllCatalogPages(
    (page, size, signal) =>
      listSuppliers({
        q: params.q,
        status: params.status,
        kind: params.kind,
        page,
        size,
        signal,
        fetchImpl: params.fetchImpl,
      }),
    { pageSize: 50, maxPages: 20, signal: params.signal, codePrefix: 'SUPPLIER_CATALOG', entityLabel: 'đối tác' },
  )
}

export function listAllOfferings(params: { scope: 'me' | 'ship-included' | string; q?: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return listAllCatalogPages(
    (page, size, signal) => listOfferings({ scope: params.scope, q: params.q, page, size, signal, fetchImpl: params.fetchImpl }),
    { pageSize: 50, maxPages: 20, signal: params.signal, codePrefix: 'OFFERING_CATALOG', entityLabel: 'dịch vụ và hoạt động' },
  )
}

export function listAllProducts(params: { scope: 'me' | string; q?: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return listAllCatalogPages(
    (page, size, signal) => listProducts({ scope: params.scope, q: params.q, page, size, signal, fetchImpl: params.fetchImpl }),
    { pageSize: 50, maxPages: 20, signal: params.signal, codePrefix: 'PRODUCT_CATALOG', entityLabel: 'sản phẩm' },
  )
}

export function listAllSupplierContracts(params: {
  supplierId: string | 'me'
  useFrom?: string
  useTo?: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return listAllCatalogPages(
    (page, size, signal) =>
      listSupplierContracts({
        supplierId: params.supplierId,
        useFrom: params.useFrom,
        useTo: params.useTo,
        page,
        size,
        signal,
        fetchImpl: params.fetchImpl,
      }),
    { pageSize: 50, maxPages: 20, signal: params.signal, codePrefix: 'CONTRACT_CATALOG', entityLabel: 'hợp đồng' },
  )
}

export function parsePageIndexParam(raw: string | null): number {
  if (!raw || !/^\d+$/.test(raw.trim())) return 0
  const parsed = Number(raw.trim())
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed - 1 : 0
}

export function parsePageSizeParam(raw: string | null, allowed: readonly number[] = [20, 50], fallback = 20): number {
  if (!raw || !/^\d+$/.test(raw.trim())) return fallback
  const parsed = Number(raw.trim())
  return allowed.includes(parsed) ? parsed : fallback
}
