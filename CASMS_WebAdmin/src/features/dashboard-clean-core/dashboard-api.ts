/**
 * Strict Clean Core Dashboard API clients and runtime decoders for all 8 WebAdmin roles.
 * Verified against BE ReportingSettlementApi/Dtos/Service, CruiseApi/Dtos, TripOperationsApi/Dtos,
 * and OfflineSyncApi/Dtos @ 631698a54005cac4725039f15108e9882ffe668e.
 * Pure module (zero React/DOM imports) for direct Node testability.
 */

import { cleanCoreRequest } from '@/shared/api/clean-core-client'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'

const STRICT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const STRICT_ISO_TZ = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/
const STRICT_YMD = /^\d{4}-\d{2}-\d{2}$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function malformed(code: string, message: string): never {
  throw new CleanCoreApiError({
    message,
    status: 502,
    kind: 'malformed',
    code,
  })
}

function invalidConfig(code: string, message: string): never {
  throw new CleanCoreApiError({
    message,
    status: 400,
    kind: 'config',
    code,
  })
}

function reqUuid(obj: Record<string, unknown>, key: string, code: string): string {
  const v = obj[key]
  if (typeof v !== 'string' || !STRICT_UUID.test(v)) {
    malformed(code, 'Dữ liệu định danh phản hồi không hợp lệ.')
  }
  return v
}

function optUuid(obj: Record<string, unknown>, key: string, code: string): string | null {
  const v = obj[key]
  if (v === null || v === undefined) return null
  if (typeof v !== 'string' || !STRICT_UUID.test(v)) {
    malformed(code, 'Dữ liệu định danh tùy chọn không hợp lệ.')
  }
  return v
}

function reqStr(obj: Record<string, unknown>, key: string, code: string): string {
  const v = obj[key]
  if (typeof v !== 'string' || !v.trim()) {
    malformed(code, 'Dữ liệu văn bản phản hồi không đầy đủ.')
  }
  return v.trim()
}

function optStr(obj: Record<string, unknown>, key: string, code: string): string | null {
  const v = obj[key]
  if (v === null || v === undefined) return null
  if (typeof v !== 'string') {
    malformed(code, 'Dữ liệu văn bản tùy chọn không đúng kiểu.')
  }
  const trimmed = v.trim()
  return trimmed.length > 0 ? trimmed : null
}

function reqBool(obj: Record<string, unknown>, key: string, code: string): boolean {
  const v = obj[key]
  if (typeof v !== 'boolean') {
    malformed(code, 'Dữ liệu trạng thái logic phản hồi không hợp lệ.')
  }
  return v
}

function reqSafeInt(obj: Record<string, unknown>, key: string, code: string): number {
  const v = obj[key]
  if (typeof v !== 'number' || !Number.isSafeInteger(v)) {
    malformed(code, 'Dữ liệu số nguyên phản hồi không hợp lệ.')
  }
  return v
}

function optSafeInt(obj: Record<string, unknown>, key: string, code: string): number | null {
  const v = obj[key]
  if (v === null || v === undefined) return null
  if (typeof v !== 'number' || !Number.isSafeInteger(v)) {
    malformed(code, 'Dữ liệu số nguyên tùy chọn không hợp lệ.')
  }
  return v
}

function optFiniteNum(obj: Record<string, unknown>, key: string, code: string): number | null {
  const v = obj[key]
  if (v === null || v === undefined) return null
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    malformed(code, 'Dữ liệu số thực phản hồi không hợp lệ.')
  }
  return v
}

function reqIsoInstant(obj: Record<string, unknown>, key: string, code: string): string {
  const v = obj[key]
  if (typeof v !== 'string' || !STRICT_ISO_TZ.test(v) || Number.isNaN(Date.parse(v))) {
    malformed(code, 'Mốc thời gian phản hồi không có múi giờ hợp lệ.')
  }
  return v
}

function optIsoInstant(obj: Record<string, unknown>, key: string, code: string): string | null {
  const v = obj[key]
  if (v === null || v === undefined) return null
  if (typeof v !== 'string' || !STRICT_ISO_TZ.test(v) || Number.isNaN(Date.parse(v))) {
    malformed(code, 'Mốc thời gian tùy chọn không có múi giờ hợp lệ.')
  }
  return v
}

function reqStrList(obj: Record<string, unknown>, key: string, code: string): readonly string[] {
  const v = obj[key]
  if (!Array.isArray(v)) {
    malformed(code, 'Danh sách phản hồi không đúng định dạng.')
  }
  const out: string[] = []
  for (const item of v) {
    if (typeof item !== 'string') malformed(code, 'Phần tử trong danh sách không đúng kiểu.')
    out.push(item)
  }
  return out
}

function reqIntMap(obj: Record<string, unknown>, key: string, code: string): Readonly<Record<string, number>> {
  const v = obj[key]
  if (!isRecord(v)) malformed(code, 'Bảng đếm phản hồi không đúng định dạng.')
  const out: Record<string, number> = {}
  for (const [k, rawVal] of Object.entries(v)) {
    if (typeof rawVal !== 'number' || !Number.isSafeInteger(rawVal)) {
      malformed(code, 'Giá trị trong bảng đếm không phải số nguyên an toàn.')
    }
    out[k] = rawVal
  }
  return out
}

function assertUuidArg(id: string, code: string): string {
  if (!STRICT_UUID.test(id)) invalidConfig(code, 'Mã định danh yêu cầu không hợp lệ.')
  return id
}

function assertOptYmd(ymd: string | undefined, code: string): string | undefined {
  if (!ymd) return undefined
  if (!STRICT_YMD.test(ymd)) invalidConfig(code, 'Định dạng ngày lọc không hợp lệ.')
  return ymd
}

function assertOptInstant(iso: string | undefined, code: string): string | undefined {
  if (!iso) return undefined
  if (!STRICT_ISO_TZ.test(iso) || Number.isNaN(Date.parse(iso))) {
    invalidConfig(code, 'Mốc thời gian truy vấn lịch không hợp lệ.')
  }
  return iso
}

// --- Shared Metadata ---

export type ReportMetadata = {
  dateBasis: string | null
  from: string | null
  to: string | null
  timezone: string | null
  currency: string | null
  asOf: string | null
  dataCompleteness: string | null
  metricSemantics: string | null
}

export function decodeReportMetadata(raw: unknown): ReportMetadata {
  if (!isRecord(raw)) {
    malformed('INVALID_REPORT_META', 'Thiếu thông tin phạm vi và thời điểm dữ liệu.')
  }
  return {
    dateBasis: optStr(raw, 'dateBasis', 'INVALID_META_DATE_BASIS'),
    from: optStr(raw, 'from', 'INVALID_META_FROM'),
    to: optStr(raw, 'to', 'INVALID_META_TO'),
    timezone: optStr(raw, 'timezone', 'INVALID_META_TZ'),
    currency: optStr(raw, 'currency', 'INVALID_META_CURRENCY'),
    asOf: optIsoInstant(raw, 'asOf', 'INVALID_META_AS_OF'),
    dataCompleteness: optStr(raw, 'dataCompleteness', 'INVALID_META_COMPLETENESS'),
    metricSemantics: optStr(raw, 'metricSemantics', 'INVALID_META_SEMANTICS'),
  }
}

// --- 1. OPERATIONS_MANAGER ---

export type OperationsCruiseItem = {
  cruiseId: string
  code: string
  status: string
  saleControl: string
  departureAt: string
  inspectionStatus: string
  hasAsm: boolean
  hasStaffManager: boolean
  openOfflineReviews: number
  title: string
  shipId: string
  shipCode: string
  planningOwnerId: string | null
  returnAt: string
  blockerCount: number
  blockerCategories: readonly string[]
  latestReviewDecision: string | null
  latestReviewAt: string | null
  shipName: string
  planningOwnerName: string | null
  asmUserId: string | null
  asmName: string | null
  staffManagerUserId: string | null
  staffManagerName: string | null
  saleOpenAt: string | null
  saleCloseAt: string | null
  saleState: string
  sellable: boolean
  transactionReady: boolean
  transactionNotReadyReason: string | null
}

export type OperationsDashboardView = {
  meta: ReportMetadata
  approvalQueueCount: number
  openSaleCount: number
  inProgressCount: number
  completedCount: number
  totalOpenOfflineReviews: number
  cruises: readonly OperationsCruiseItem[]
  sellableTransactionReadyCount: number
  openSaleNotTransactionReadyCount: number
}

export function decodeOperationsDashboard(raw: unknown): OperationsDashboardView {
  if (!isRecord(raw) || !Array.isArray(raw.cruises)) {
    malformed('INVALID_OPS_DASHBOARD', 'Dữ liệu tổng quan vận hành không đúng định dạng.')
  }
  return {
    meta: decodeReportMetadata(raw.meta),
    approvalQueueCount: reqSafeInt(raw, 'approvalQueueCount', 'INVALID_OPS_APPROVAL_COUNT'),
    openSaleCount: reqSafeInt(raw, 'openSaleCount', 'INVALID_OPS_OPEN_SALE_COUNT'),
    inProgressCount: reqSafeInt(raw, 'inProgressCount', 'INVALID_OPS_IN_PROGRESS_COUNT'),
    completedCount: reqSafeInt(raw, 'completedCount', 'INVALID_OPS_COMPLETED_COUNT'),
    totalOpenOfflineReviews: reqSafeInt(raw, 'totalOpenOfflineReviews', 'INVALID_OPS_REVIEWS_COUNT'),
    sellableTransactionReadyCount: reqSafeInt(raw, 'sellableTransactionReadyCount', 'INVALID_OPS_TX_READY_COUNT'),
    openSaleNotTransactionReadyCount: reqSafeInt(raw, 'openSaleNotTransactionReadyCount', 'INVALID_OPS_NOT_TX_READY_COUNT'),
    cruises: raw.cruises.map(item => {
      if (!isRecord(item)) malformed('INVALID_OPS_CRUISE_ITEM', 'Bản ghi chuyến vận hành không hợp lệ.')
      return {
        cruiseId: reqUuid(item, 'cruiseId', 'INVALID_OPS_CRUISE_ID'),
        code: reqStr(item, 'code', 'INVALID_OPS_CRUISE_CODE'),
        status: reqStr(item, 'status', 'INVALID_OPS_CRUISE_STATUS'),
        saleControl: reqStr(item, 'saleControl', 'INVALID_OPS_SALE_CONTROL'),
        departureAt: reqIsoInstant(item, 'departureAt', 'INVALID_OPS_DEPARTURE_AT'),
        inspectionStatus: reqStr(item, 'inspectionStatus', 'INVALID_OPS_INSPECTION_STATUS'),
        hasAsm: reqBool(item, 'hasAsm', 'INVALID_OPS_HAS_ASM'),
        hasStaffManager: reqBool(item, 'hasStaffManager', 'INVALID_OPS_HAS_STAFF'),
        openOfflineReviews: reqSafeInt(item, 'openOfflineReviews', 'INVALID_OPS_OFFLINE_REVIEWS'),
        title: reqStr(item, 'title', 'INVALID_OPS_CRUISE_TITLE'),
        shipId: reqUuid(item, 'shipId', 'INVALID_OPS_SHIP_ID'),
        shipCode: reqStr(item, 'shipCode', 'INVALID_OPS_SHIP_CODE'),
        planningOwnerId: optUuid(item, 'planningOwnerId', 'INVALID_OPS_OWNER_ID'),
        returnAt: reqIsoInstant(item, 'returnAt', 'INVALID_OPS_RETURN_AT'),
        blockerCount: reqSafeInt(item, 'blockerCount', 'INVALID_OPS_BLOCKER_COUNT'),
        blockerCategories: reqStrList(item, 'blockerCategories', 'INVALID_OPS_BLOCKER_CATS'),
        latestReviewDecision: optStr(item, 'latestReviewDecision', 'INVALID_OPS_REVIEW_DECISION'),
        latestReviewAt: optIsoInstant(item, 'latestReviewAt', 'INVALID_OPS_REVIEW_AT'),
        shipName: reqStr(item, 'shipName', 'INVALID_OPS_SHIP_NAME'),
        planningOwnerName: optStr(item, 'planningOwnerName', 'INVALID_OPS_OWNER_NAME'),
        asmUserId: optUuid(item, 'asmUserId', 'INVALID_OPS_ASM_ID'),
        asmName: optStr(item, 'asmName', 'INVALID_OPS_ASM_NAME'),
        staffManagerUserId: optUuid(item, 'staffManagerUserId', 'INVALID_OPS_STAFF_ID'),
        staffManagerName: optStr(item, 'staffManagerName', 'INVALID_OPS_STAFF_NAME'),
        saleOpenAt: optIsoInstant(item, 'saleOpenAt', 'INVALID_OPS_SALE_OPEN'),
        saleCloseAt: optIsoInstant(item, 'saleCloseAt', 'INVALID_OPS_SALE_CLOSE'),
        saleState: reqStr(item, 'saleState', 'INVALID_OPS_SALE_STATE'),
        sellable: reqBool(item, 'sellable', 'INVALID_OPS_SELLABLE'),
        transactionReady: reqBool(item, 'transactionReady', 'INVALID_OPS_TX_READY'),
        transactionNotReadyReason: optStr(item, 'transactionNotReadyReason', 'INVALID_OPS_TX_REASON'),
      }
    }),
  }
}

export async function getOperationsDashboard(params: {
  from?: string
  to?: string
  windowFrom?: string
  windowToExclusive?: string
  status?: string
  saleControl?: string
  planningOwnerId?: string
  shipId?: string
  blockerCategory?: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
} = {}) {
  const hasLegacy = Boolean(params.from || params.to)
  const hasWindow = Boolean(params.windowFrom || params.windowToExclusive)
  if (hasLegacy && hasWindow) {
    invalidConfig('OPS_MIXED_TIME_PARAMS', 'Không thể kết hợp bộ lọc ngày khởi hành với cửa sổ lịch giao ngày.')
  }
  if (Boolean(params.windowFrom) !== Boolean(params.windowToExclusive)) {
    invalidConfig('OPS_INCOMPLETE_WINDOW', 'Cần cung cấp đầy đủ thời điểm bắt đầu và kết thúc cửa sổ lịch.')
  }
  const windowFrom = assertOptInstant(params.windowFrom, 'INVALID_OPS_WINDOW_FROM')
  const windowToExclusive = assertOptInstant(params.windowToExclusive, 'INVALID_OPS_WINDOW_TO')
  if (windowFrom && windowToExclusive && Date.parse(windowFrom) >= Date.parse(windowToExclusive)) {
    invalidConfig('OPS_REVERSED_WINDOW', 'Thời điểm bắt đầu lịch phải nhỏ hơn thời điểm kết thúc.')
  }

  const query: Record<string, string | undefined> = {}
  if (params.from) query.from = assertOptYmd(params.from, 'INVALID_OPS_FROM')
  if (params.to) query.to = assertOptYmd(params.to, 'INVALID_OPS_TO')
  if (windowFrom) query.windowFrom = windowFrom
  if (windowToExclusive) query.windowToExclusive = windowToExclusive
  if (params.status) query.status = params.status
  if (params.saleControl) query.saleControl = params.saleControl
  if (params.planningOwnerId) query.planningOwnerId = assertUuidArg(params.planningOwnerId, 'INVALID_OPS_PLANNER_FILTER')
  if (params.shipId) query.shipId = assertUuidArg(params.shipId, 'INVALID_OPS_SHIP_FILTER')
  if (params.blockerCategory) query.blockerCategory = params.blockerCategory

  return cleanCoreRequest({
    method: 'GET',
    path: '/dashboards/operations',
    auth: 'required',
    query,
    signal: params.signal,
    decode: decodeOperationsDashboard,
    fetchImpl: params.fetchImpl,
  })
}

// --- 2. FINANCE_OFFICER ---

export type FinanceDateBasis =
  | 'PLANNED_DEPARTURE'
  | 'ACTUAL_COMPLETION'
  | 'BOOKING_CREATED'
  | 'PAYMENT_RECEIVED'

export type FinanceReconciliationMetric =
  | 'unallocatedReceiptsVnd'
  | 'overpaymentExcessVnd'
  | 'underpaidAmountVnd'

export type CabinTypeRevenueRow = {
  cabinTypeId: string
  cabinTypeCode: string
  soldCabins: number
  passengers: number
  roomRevenueVnd: number
}

export type SupplierCommissionRow = {
  supplierId: string
  supplierName: string
  grossVnd: number
  commissionVnd: number
  payableVnd: number
}

export type CruiseFinanceRow = {
  cruiseId: string
  cruiseCode: string
  status: string
  confirmedBookings: number
  paidPassengers: number
  roomRevenueVnd: number
  packageGrossVnd: number
  companyCommissionVnd: number
  companyRevenueVnd: number
  estimatedCostVnd: number
  verifiedActualCostVnd: number | null
  actualProfitVnd: number | null
}

// Optional per-metric hints. Older servers omit scopes. Do not infer missing filters.
export type FinanceScope = {
  effectiveDateBasis: string
  appliedFilters: string[]
  ignoredFilters: string[]
  scope: string
  note?: string | null
}
const KNOWN_FINANCE_SCOPE_KEYS = [
  // Canonical BE PR #147 (BE-15) keys
  'revenueAndCruises',
  'cabinAndCommission',
  'matchedReceipts',
  'reconciliations',
  'statusCounters',
  // Backward-compatible alias keys
  'matchedReceiptsVnd',
  'commissionBySupplier',
  'settlementStatusCounts',
  'unallocatedReceiptsVnd',
] as const

export function decodeFinanceScopes(raw: unknown): Record<string, FinanceScope> {
  const scopes: Record<string, FinanceScope> = {}
  if (!isRecord(raw)) return scopes
  for (const key of KNOWN_FINANCE_SCOPE_KEYS) {
    const item = raw[key]
    if (!isRecord(item) || typeof item.effectiveDateBasis !== 'string' || typeof item.scope !== 'string'
      || !Array.isArray(item.appliedFilters) || !Array.isArray(item.ignoredFilters)
      || !item.appliedFilters.every(v => typeof v === 'string')
      || !item.ignoredFilters.every(v => typeof v === 'string')
      || item.appliedFilters.some(v => Array.isArray(item.ignoredFilters) && item.ignoredFilters.includes(v))) continue
    scopes[key] = {
      effectiveDateBasis: item.effectiveDateBasis,
      scope: item.scope,
      appliedFilters: item.appliedFilters,
      ignoredFilters: item.ignoredFilters,
      ...(typeof item.note === 'string' && item.note.trim() ? { note: item.note.trim() } : {}),
    }
  }
  return scopes
}

export type FinanceDashboardView = {
  scopes?: Record<string, FinanceScope>
  meta: ReportMetadata
  confirmedBookings: number
  paidPassengers: number
  soldCabins: number
  verifiedReceiptsVnd: number
  unmatchedReceiptsVnd: number
  roomRevenueVnd: number
  packageGrossVnd: number
  companyCommissionVnd: number
  companyRevenueVnd: number
  commercialSupplierPayableVnd: number
  crewSupplierPayableVnd: number
  estimatedManagementCostVnd: number
  estimatedOperatingCostVnd: number
  verifiedManagementCostVnd: number | null
  verifiedOperatingCostVnd: number | null
  verifiedManagementCostSubtotalVnd?: number | null
  verifiedOperatingCostSubtotalVnd?: number | null
  realizedProfitVnd: number | null
  revenueByCabinType: readonly CabinTypeRevenueRow[]
  commissionBySupplier: readonly SupplierCommissionRow[]
  revenueByCruise: readonly CruiseFinanceRow[]
  reconciliationCounts: Readonly<Record<string, number>>
  settlementStatusCounts: Readonly<Record<string, number>>
  confirmedBookingValueVnd: number
  matchedReceiptsVnd: number
  unallocatedReceiptsVnd: number
  underpaidAmountVnd: number
  overpaymentExcessVnd: number
  completeCruiseCount: number
  incompleteCruiseCount: number
  completedRealizedProfitSubtotalVnd: number | null
}

export function decodeFinanceDashboard(raw: unknown): FinanceDashboardView {
  if (
    !isRecord(raw)
    || !Array.isArray(raw.revenueByCabinType)
    || !Array.isArray(raw.commissionBySupplier)
    || !Array.isArray(raw.revenueByCruise)
  ) {
    malformed('INVALID_FINANCE_DASHBOARD', 'Dữ liệu tổng quan tài chính không đúng định dạng.')
  }
  return {
    meta: decodeReportMetadata(raw.meta),
    scopes: decodeFinanceScopes(raw.scopes),
    confirmedBookings: reqSafeInt(raw, 'confirmedBookings', 'INVALID_FIN_BOOKINGS'),
    paidPassengers: reqSafeInt(raw, 'paidPassengers', 'INVALID_FIN_PAX'),
    soldCabins: reqSafeInt(raw, 'soldCabins', 'INVALID_FIN_CABINS'),
    verifiedReceiptsVnd: reqSafeInt(raw, 'verifiedReceiptsVnd', 'INVALID_FIN_VERIFIED_RECEIPTS'),
    unmatchedReceiptsVnd: reqSafeInt(raw, 'unmatchedReceiptsVnd', 'INVALID_FIN_UNMATCHED_RECEIPTS'),
    roomRevenueVnd: reqSafeInt(raw, 'roomRevenueVnd', 'INVALID_FIN_ROOM_REV'),
    packageGrossVnd: reqSafeInt(raw, 'packageGrossVnd', 'INVALID_FIN_PKG_GROSS'),
    companyCommissionVnd: reqSafeInt(raw, 'companyCommissionVnd', 'INVALID_FIN_COMM'),
    companyRevenueVnd: reqSafeInt(raw, 'companyRevenueVnd', 'INVALID_FIN_COMP_REV'),
    commercialSupplierPayableVnd: reqSafeInt(raw, 'commercialSupplierPayableVnd', 'INVALID_FIN_COMM_PAYABLE'),
    crewSupplierPayableVnd: reqSafeInt(raw, 'crewSupplierPayableVnd', 'INVALID_FIN_CREW_PAYABLE'),
    estimatedManagementCostVnd: reqSafeInt(raw, 'estimatedManagementCostVnd', 'INVALID_FIN_EST_MGMT'),
    estimatedOperatingCostVnd: reqSafeInt(raw, 'estimatedOperatingCostVnd', 'INVALID_FIN_EST_OPS'),
    verifiedManagementCostVnd: optSafeInt(raw, 'verifiedManagementCostVnd', 'INVALID_FIN_VER_MGMT'),
    verifiedOperatingCostVnd: optSafeInt(raw, 'verifiedOperatingCostVnd', 'INVALID_FIN_VER_OPS'),
    verifiedManagementCostSubtotalVnd: optSafeInt(raw, 'verifiedManagementCostSubtotalVnd', 'INVALID_FIN_VER_MGMT_SUBTOTAL'),
    verifiedOperatingCostSubtotalVnd: optSafeInt(raw, 'verifiedOperatingCostSubtotalVnd', 'INVALID_FIN_VER_OPS_SUBTOTAL'),
    realizedProfitVnd: optSafeInt(raw, 'realizedProfitVnd', 'INVALID_FIN_PROFIT'),
    revenueByCabinType: raw.revenueByCabinType.map(r => {
      if (!isRecord(r)) malformed('INVALID_FIN_CABIN_ROW', 'Dòng doanh thu theo hạng phòng không hợp lệ.')
      return {
        cabinTypeId: reqUuid(r, 'cabinTypeId', 'INVALID_FIN_CABIN_ID'),
        cabinTypeCode: reqStr(r, 'cabinTypeCode', 'INVALID_FIN_CABIN_CODE'),
        soldCabins: reqSafeInt(r, 'soldCabins', 'INVALID_FIN_CABIN_SOLD'),
        passengers: reqSafeInt(r, 'passengers', 'INVALID_FIN_CABIN_PAX'),
        roomRevenueVnd: reqSafeInt(r, 'roomRevenueVnd', 'INVALID_FIN_CABIN_REV'),
      }
    }),
    commissionBySupplier: raw.commissionBySupplier.map(r => {
      if (!isRecord(r)) malformed('INVALID_FIN_SUP_ROW', 'Dòng hoa hồng theo đối tác không hợp lệ.')
      return {
        supplierId: reqUuid(r, 'supplierId', 'INVALID_FIN_SUP_ID'),
        supplierName: reqStr(r, 'supplierName', 'INVALID_FIN_SUP_NAME'),
        grossVnd: reqSafeInt(r, 'grossVnd', 'INVALID_FIN_SUP_GROSS'),
        commissionVnd: reqSafeInt(r, 'commissionVnd', 'INVALID_FIN_SUP_COMM'),
        payableVnd: reqSafeInt(r, 'payableVnd', 'INVALID_FIN_SUP_PAYABLE'),
      }
    }),
    revenueByCruise: raw.revenueByCruise.map(r => {
      if (!isRecord(r)) malformed('INVALID_FIN_CRUISE_ROW', 'Dòng kết quả tài chính theo chuyến không hợp lệ.')
      return {
        cruiseId: reqUuid(r, 'cruiseId', 'INVALID_FIN_CRUISE_ID'),
        cruiseCode: reqStr(r, 'cruiseCode', 'INVALID_FIN_CRUISE_CODE'),
        status: reqStr(r, 'status', 'INVALID_FIN_CRUISE_STATUS'),
        confirmedBookings: reqSafeInt(r, 'confirmedBookings', 'INVALID_FIN_CRUISE_BOOKINGS'),
        paidPassengers: reqSafeInt(r, 'paidPassengers', 'INVALID_FIN_CRUISE_PAX'),
        roomRevenueVnd: reqSafeInt(r, 'roomRevenueVnd', 'INVALID_FIN_CRUISE_ROOM'),
        packageGrossVnd: reqSafeInt(r, 'packageGrossVnd', 'INVALID_FIN_CRUISE_PKG'),
        companyCommissionVnd: reqSafeInt(r, 'companyCommissionVnd', 'INVALID_FIN_CRUISE_COMM'),
        companyRevenueVnd: reqSafeInt(r, 'companyRevenueVnd', 'INVALID_FIN_CRUISE_COMP_REV'),
        estimatedCostVnd: reqSafeInt(r, 'estimatedCostVnd', 'INVALID_FIN_CRUISE_EST'),
        verifiedActualCostVnd: optSafeInt(r, 'verifiedActualCostVnd', 'INVALID_FIN_CRUISE_VER_COST'),
        actualProfitVnd: optSafeInt(r, 'actualProfitVnd', 'INVALID_FIN_CRUISE_PROFIT'),
      }
    }),
    reconciliationCounts: reqIntMap(raw, 'reconciliationCounts', 'INVALID_FIN_RECON_COUNTS'),
    settlementStatusCounts: reqIntMap(raw, 'settlementStatusCounts', 'INVALID_FIN_SETTLEMENT_COUNTS'),
    confirmedBookingValueVnd: reqSafeInt(raw, 'confirmedBookingValueVnd', 'INVALID_FIN_BOOKING_VAL'),
    matchedReceiptsVnd: reqSafeInt(raw, 'matchedReceiptsVnd', 'INVALID_FIN_MATCHED'),
    unallocatedReceiptsVnd: reqSafeInt(raw, 'unallocatedReceiptsVnd', 'INVALID_FIN_UNALLOCATED'),
    underpaidAmountVnd: reqSafeInt(raw, 'underpaidAmountVnd', 'INVALID_FIN_UNDERPAID'),
    overpaymentExcessVnd: reqSafeInt(raw, 'overpaymentExcessVnd', 'INVALID_FIN_OVERPAID'),
    completeCruiseCount: reqSafeInt(raw, 'completeCruiseCount', 'INVALID_FIN_COMPLETE_CNT'),
    incompleteCruiseCount: reqSafeInt(raw, 'incompleteCruiseCount', 'INVALID_FIN_INCOMPLETE_CNT'),
    completedRealizedProfitSubtotalVnd: optSafeInt(raw, 'completedRealizedProfitSubtotalVnd', 'INVALID_FIN_PROFIT_SUBTOTAL'),
  }
}

export async function getFinanceDashboard(params: {
  from?: string
  to?: string
  dateBasis?: FinanceDateBasis
  cruiseId?: string
  shipId?: string
  status?: 'APPROVED' | 'IN_PROGRESS' | 'COMPLETED'
  signal?: AbortSignal
  fetchImpl?: typeof fetch
} = {}) {
  const query: Record<string, string | undefined> = {}
  if (params.from) query.from = assertOptYmd(params.from, 'INVALID_FIN_FROM')
  if (params.to) query.to = assertOptYmd(params.to, 'INVALID_FIN_TO')
  query.dateBasis = params.dateBasis ?? 'PLANNED_DEPARTURE'
  if (params.cruiseId) query.cruiseId = assertUuidArg(params.cruiseId, 'INVALID_FIN_CRUISE_FILTER')
  if (params.shipId) query.shipId = assertUuidArg(params.shipId, 'INVALID_FIN_SHIP_FILTER')
  if (params.status) query.status = params.status

  return cleanCoreRequest({
    method: 'GET',
    path: '/internal/finance/dashboard',
    auth: 'required',
    query,
    signal: params.signal,
    decode: decodeFinanceDashboard,
    fetchImpl: params.fetchImpl,
  })
}

export type FinanceReconciliationItem = {
  reconciliationId: string
  providerEventId: string
  providerEventExternalId: string | null
  createdAt: string
  exceptionType: string
  status: string
  receivedAmountVnd: number
  expectedAmountVnd: number | null
  contributionVnd: number
  refundRequired: boolean
  bookingId: string | null
  bookingCode: string | null
  cruiseId: string | null
  cruiseCode: string | null
  shipId: string | null
  shipName: string | null
  resolutionNote: string | null
  resolvedAt: string | null
}

export type FinanceReconciliationsPage = {
  meta: ReportMetadata
  metric: FinanceReconciliationMetric
  appliedScope: string
  appliedFilters: readonly string[]
  ignoredFilters: readonly string[]
  totalElements: number
  totalContributionVnd: number
  page: number
  size: number
  items: readonly FinanceReconciliationItem[]
}

const VALID_RECON_METRICS = new Set<string>([
  'unallocatedReceiptsVnd',
  'overpaymentExcessVnd',
  'underpaidAmountVnd',
])

export function decodeFinanceReconciliationsPage(raw: unknown): FinanceReconciliationsPage {
  if (!isRecord(raw) || !Array.isArray(raw.items)) {
    malformed('INVALID_FIN_RECON_PAGE', 'Danh sách đối soát không đúng định dạng.')
  }
  const metric = reqStr(raw, 'metric', 'INVALID_FIN_RECON_METRIC')
  if (!VALID_RECON_METRICS.has(metric)) {
    malformed('UNKNOWN_FIN_RECON_METRIC', 'Chỉ số đối soát phản hồi không hợp lệ.')
  }
  return {
    meta: decodeReportMetadata(raw.meta),
    metric: metric as FinanceReconciliationMetric,
    appliedScope: reqStr(raw, 'appliedScope', 'INVALID_FIN_RECON_SCOPE'),
    appliedFilters: reqStrList(raw, 'appliedFilters', 'INVALID_FIN_RECON_APPLIED'),
    ignoredFilters: reqStrList(raw, 'ignoredFilters', 'INVALID_FIN_RECON_IGNORED'),
    totalElements: reqSafeInt(raw, 'totalElements', 'INVALID_FIN_RECON_TOTAL'),
    totalContributionVnd: reqSafeInt(raw, 'totalContributionVnd', 'INVALID_FIN_RECON_CONTRIB'),
    page: reqSafeInt(raw, 'page', 'INVALID_FIN_RECON_PAGE_NUM'),
    size: reqSafeInt(raw, 'size', 'INVALID_FIN_RECON_SIZE'),
    items: raw.items.map(r => {
      if (!isRecord(r)) malformed('INVALID_FIN_RECON_ITEM', 'Hồ sơ đối soát không hợp lệ.')
      return {
        reconciliationId: reqUuid(r, 'reconciliationId', 'INVALID_RECON_ID'),
        providerEventId: reqUuid(r, 'providerEventId', 'INVALID_RECON_EVENT_ID'),
        providerEventExternalId: optStr(r, 'providerEventExternalId', 'INVALID_RECON_EXT_ID'),
        createdAt: reqIsoInstant(r, 'createdAt', 'INVALID_RECON_CREATED_AT'),
        exceptionType: reqStr(r, 'exceptionType', 'INVALID_RECON_EX_TYPE'),
        status: reqStr(r, 'status', 'INVALID_RECON_STATUS'),
        receivedAmountVnd: reqSafeInt(r, 'receivedAmountVnd', 'INVALID_RECON_RECEIVED'),
        expectedAmountVnd: optSafeInt(r, 'expectedAmountVnd', 'INVALID_RECON_EXPECTED'),
        contributionVnd: reqSafeInt(r, 'contributionVnd', 'INVALID_RECON_CONTRIBUTION'),
        refundRequired: reqBool(r, 'refundRequired', 'INVALID_RECON_REFUND_REQ'),
        bookingId: optUuid(r, 'bookingId', 'INVALID_RECON_BOOKING_ID'),
        bookingCode: optStr(r, 'bookingCode', 'INVALID_RECON_BOOKING_CODE'),
        cruiseId: optUuid(r, 'cruiseId', 'INVALID_RECON_CRUISE_ID'),
        cruiseCode: optStr(r, 'cruiseCode', 'INVALID_RECON_CRUISE_CODE'),
        shipId: optUuid(r, 'shipId', 'INVALID_RECON_SHIP_ID'),
        shipName: optStr(r, 'shipName', 'INVALID_RECON_SHIP_NAME'),
        resolutionNote: optStr(r, 'resolutionNote', 'INVALID_RECON_NOTE'),
        resolvedAt: optIsoInstant(r, 'resolvedAt', 'INVALID_RECON_RESOLVED_AT'),
      }
    }),
  }
}

export async function getFinanceReconciliations(params: {
  metric: FinanceReconciliationMetric
  from?: string
  to?: string
  dateBasis?: FinanceDateBasis
  cruiseId?: string
  shipId?: string
  status?: 'APPROVED' | 'IN_PROGRESS' | 'COMPLETED'
  page?: number
  size?: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const page = params.page ?? 0
  const size = params.size ?? 20
  if (!Number.isInteger(page) || page < 0) {
    invalidConfig('INVALID_RECON_PAGE_ARG', 'Số trang đối soát phải lớn hơn hoặc bằng 0.')
  }
  if (!Number.isInteger(size) || size < 1 || size > 100) {
    invalidConfig('INVALID_RECON_SIZE_ARG', 'Kích thước trang đối soát phải từ 1 đến 100.')
  }
  const query: Record<string, string | number | undefined> = {
    metric: params.metric,
    page,
    size,
  }
  if (params.from) query.from = assertOptYmd(params.from, 'INVALID_RECON_FROM')
  if (params.to) query.to = assertOptYmd(params.to, 'INVALID_RECON_TO')
  if (params.dateBasis) query.dateBasis = params.dateBasis
  if (params.cruiseId) query.cruiseId = assertUuidArg(params.cruiseId, 'INVALID_RECON_CRUISE_ARG')
  if (params.shipId) query.shipId = assertUuidArg(params.shipId, 'INVALID_RECON_SHIP_ARG')
  if (params.status) query.status = params.status

  return cleanCoreRequest({
    method: 'GET',
    path: '/internal/finance/reconciliations',
    auth: 'required',
    query,
    signal: params.signal,
    decode: decodeFinanceReconciliationsPage,
    fetchImpl: params.fetchImpl,
  })
}

export async function resolveFinanceReconciliation(params: {
  reconciliationId: string
  resolutionNote: string
  refundExecuted?: boolean
  refundReference?: string | null
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const id = assertUuidArg(params.reconciliationId, 'INVALID_RECON_ID_ARG')
  const trimmedNote = params.resolutionNote.trim()
  if (!trimmedNote) {
    invalidConfig('RESOLUTION_NOTE_REQUIRED', 'Vui lòng nhập ghi chú phương án xử lý đối soát.')
  }
  if (trimmedNote.length > 1000) {
    invalidConfig('RESOLUTION_NOTE_TOO_LONG', 'Ghi chú xử lý đối soát không được vượt quá 1.000 ký tự.')
  }
  return cleanCoreRequest({
    method: 'POST',
    path: `/internal/finance/reconciliations/${id}/resolve`,
    auth: 'required',
    body: {
      resolutionNote: trimmedNote,
      ...(params.refundExecuted !== undefined ? { refundExecuted: params.refundExecuted } : {}),
      ...(params.refundReference?.trim() ? { refundReference: params.refundReference.trim() } : {}),
    },
    signal: params.signal,
    decode: raw => (isRecord(raw) ? raw : {}),
    fetchImpl: params.fetchImpl,
  })
}

// --- 3. CRUISE_MANAGER ---

export type CruiseManagerItem = {
  cruiseId: string
  code: string
  title: string
  status: string
  departureAt: string
  estimatedCostVnd: number
  confirmedRoomRevenueVnd: number
  confirmedCommissionVnd: number
  saleControl: string
  returnAt: string
  saleOpenAt: string | null
  saleCloseAt: string | null
  shipId: string
  shipCode: string
  maxPassengers: number
  confirmedPassengers: number
  missingPricing: boolean
  missingTeams: boolean
  missingItinerary: boolean
  blockerCount: number
  latestReviewDecision: string | null
  latestReviewReason: string | null
  estimatedRoomRevenueVnd: number | null
}

export type CruiseManagerDashboardView = {
  meta: ReportMetadata
  draftCount: number
  pendingApprovalCount: number
  approvedCount: number
  inProgressCount: number
  completedCount: number
  returnedCount: number
  openSaleCount: number
  upcomingDepartureCount: number
  cruises: readonly CruiseManagerItem[]
}

export function decodeCruiseManagerDashboard(raw: unknown): CruiseManagerDashboardView {
  if (!isRecord(raw) || !Array.isArray(raw.cruises)) {
    malformed('INVALID_CM_DASHBOARD', 'Dữ liệu tổng quan kế hoạch chuyến không đúng định dạng.')
  }
  return {
    meta: decodeReportMetadata(raw.meta),
    draftCount: reqSafeInt(raw, 'draftCount', 'INVALID_CM_DRAFT'),
    pendingApprovalCount: reqSafeInt(raw, 'pendingApprovalCount', 'INVALID_CM_PENDING'),
    approvedCount: reqSafeInt(raw, 'approvedCount', 'INVALID_CM_APPROVED'),
    inProgressCount: reqSafeInt(raw, 'inProgressCount', 'INVALID_CM_IN_PROGRESS'),
    completedCount: reqSafeInt(raw, 'completedCount', 'INVALID_CM_COMPLETED'),
    returnedCount: reqSafeInt(raw, 'returnedCount', 'INVALID_CM_RETURNED'),
    openSaleCount: reqSafeInt(raw, 'openSaleCount', 'INVALID_CM_OPEN_SALE'),
    upcomingDepartureCount: reqSafeInt(raw, 'upcomingDepartureCount', 'INVALID_CM_UPCOMING'),
    cruises: raw.cruises.map(item => {
      if (!isRecord(item)) malformed('INVALID_CM_CRUISE', 'Bản ghi kế hoạch chuyến không hợp lệ.')
      return {
        cruiseId: reqUuid(item, 'cruiseId', 'INVALID_CM_CRUISE_ID'),
        code: reqStr(item, 'code', 'INVALID_CM_CRUISE_CODE'),
        title: reqStr(item, 'title', 'INVALID_CM_CRUISE_TITLE'),
        status: reqStr(item, 'status', 'INVALID_CM_CRUISE_STATUS'),
        departureAt: reqIsoInstant(item, 'departureAt', 'INVALID_CM_DEPARTURE'),
        estimatedCostVnd: reqSafeInt(item, 'estimatedCostVnd', 'INVALID_CM_EST_COST'),
        confirmedRoomRevenueVnd: reqSafeInt(item, 'confirmedRoomRevenueVnd', 'INVALID_CM_CONF_ROOM'),
        confirmedCommissionVnd: reqSafeInt(item, 'confirmedCommissionVnd', 'INVALID_CM_CONF_COMM'),
        saleControl: reqStr(item, 'saleControl', 'INVALID_CM_SALE_CTRL'),
        returnAt: reqIsoInstant(item, 'returnAt', 'INVALID_CM_RETURN'),
        saleOpenAt: optIsoInstant(item, 'saleOpenAt', 'INVALID_CM_SALE_OPEN'),
        saleCloseAt: optIsoInstant(item, 'saleCloseAt', 'INVALID_CM_SALE_CLOSE'),
        shipId: reqUuid(item, 'shipId', 'INVALID_CM_SHIP_ID'),
        shipCode: reqStr(item, 'shipCode', 'INVALID_CM_SHIP_CODE'),
        maxPassengers: reqSafeInt(item, 'maxPassengers', 'INVALID_CM_MAX_PAX'),
        confirmedPassengers: reqSafeInt(item, 'confirmedPassengers', 'INVALID_CM_CONF_PAX'),
        missingPricing: reqBool(item, 'missingPricing', 'INVALID_CM_MISSING_PRICING'),
        missingTeams: reqBool(item, 'missingTeams', 'INVALID_CM_MISSING_TEAMS'),
        missingItinerary: reqBool(item, 'missingItinerary', 'INVALID_CM_MISSING_ITIN'),
        blockerCount: reqSafeInt(item, 'blockerCount', 'INVALID_CM_BLOCKER_CNT'),
        latestReviewDecision: optStr(item, 'latestReviewDecision', 'INVALID_CM_REVIEW_DEC'),
        latestReviewReason: optStr(item, 'latestReviewReason', 'INVALID_CM_REVIEW_REASON'),
        estimatedRoomRevenueVnd: optSafeInt(item, 'estimatedRoomRevenueVnd', 'INVALID_CM_EST_ROOM_REV'),
      }
    }),
  }
}

export function getCruiseManagerDashboard(params: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {}) {
  return cleanCoreRequest({
    method: 'GET',
    path: '/dashboards/cruise-manager',
    auth: 'required',
    signal: params.signal,
    decode: decodeCruiseManagerDashboard,
    fetchImpl: params.fetchImpl,
  })
}

// --- 4. ACTIVITY_SERVICE_MANAGER (/cruises/summary & /cruises/{id}/usage-metrics) ---

export type CruiseSummaryItem = {
  id: string
  code: string
  title: string
  shipId: string
  shipName: string
  departureAt: string
  returnAt: string
  status: string
  saleState: string
  saleOpenAt: string | null
  saleCloseAt: string | null
  maxPassengers: number
  revision: number
  updatedAt: string | null
}

export type CruiseSummaryPage = {
  items: readonly CruiseSummaryItem[]
  total: number
  page: number
  size: number
}

export function decodeCruiseSummaryPage(raw: unknown): CruiseSummaryPage {
  if (!isRecord(raw) || !Array.isArray(raw.items)) {
    malformed('INVALID_CRUISE_SUMMARY_PAGE', 'Danh sách chuyến phụ trách không đúng định dạng.')
  }
  return {
    total: reqSafeInt(raw, 'total', 'INVALID_SUMMARY_TOTAL'),
    page: reqSafeInt(raw, 'page', 'INVALID_SUMMARY_PAGE'),
    size: reqSafeInt(raw, 'size', 'INVALID_SUMMARY_SIZE'),
    items: raw.items.map(item => {
      if (!isRecord(item)) malformed('INVALID_SUMMARY_ITEM', 'Bản ghi chuyến phụ trách không hợp lệ.')
      return {
        id: reqUuid(item, 'id', 'INVALID_SUMMARY_ID'),
        code: reqStr(item, 'code', 'INVALID_SUMMARY_CODE'),
        title: reqStr(item, 'title', 'INVALID_SUMMARY_TITLE'),
        shipId: reqUuid(item, 'shipId', 'INVALID_SUMMARY_SHIP_ID'),
        shipName: reqStr(item, 'shipName', 'INVALID_SUMMARY_SHIP_NAME'),
        departureAt: reqIsoInstant(item, 'departureAt', 'INVALID_SUMMARY_DEP'),
        returnAt: reqIsoInstant(item, 'returnAt', 'INVALID_SUMMARY_RET'),
        status: reqStr(item, 'status', 'INVALID_SUMMARY_STATUS'),
        saleState: reqStr(item, 'saleState', 'INVALID_SUMMARY_SALE_STATE'),
        saleOpenAt: optIsoInstant(item, 'saleOpenAt', 'INVALID_SUMMARY_SALE_OPEN'),
        saleCloseAt: optIsoInstant(item, 'saleCloseAt', 'INVALID_SUMMARY_SALE_CLOSE'),
        maxPassengers: reqSafeInt(item, 'maxPassengers', 'INVALID_SUMMARY_MAX_PAX'),
        revision: reqSafeInt(item, 'revision', 'INVALID_SUMMARY_REV'),
        updatedAt: optIsoInstant(item, 'updatedAt', 'INVALID_SUMMARY_UPDATED'),
      }
    }),
  }
}

export async function listCruiseSummaries(params: {
  q?: string
  status?: string
  saleState?: string
  shipId?: string
  departureFrom?: string
  departureTo?: string
  page?: number
  size?: number
  sort?: 'ACTIONABLE' | 'DEPARTURE_DESC' | 'DEPARTURE_ASC'
  signal?: AbortSignal
  fetchImpl?: typeof fetch
} = {}) {
  const page = params.page ?? 0
  const size = params.size ?? 12
  const query: Record<string, string | number | undefined> = {
    page,
    size,
    sort: params.sort ?? 'ACTIONABLE',
  }
  if (params.q?.trim()) query.q = params.q.trim()
  if (params.status) query.status = params.status
  if (params.saleState) query.saleState = params.saleState
  if (params.shipId) query.shipId = assertUuidArg(params.shipId, 'INVALID_SUMMARY_SHIP_FILTER')
  if (params.departureFrom) query.departureFrom = assertOptYmd(params.departureFrom, 'INVALID_SUMMARY_FROM')
  if (params.departureTo) query.departureTo = assertOptYmd(params.departureTo, 'INVALID_SUMMARY_TO')

  return cleanCoreRequest({
    method: 'GET',
    path: '/cruises/summary',
    auth: 'required',
    query,
    signal: params.signal,
    decode: decodeCruiseSummaryPage,
    fetchImpl: params.fetchImpl,
  })
}

export type OfferingUsageMetric = {
  cruiseOfferingId: string
  offeringName: string
  supplierId: string | null
  eligiblePassengers: number
  distinctServedPassengers: number
  utilizationPercent: number | null
  usageEventCount: number
  totalProductQuantity: number
  avgQuantityPerServedPassenger: number | null
  contractGrossVnd: number
  companyCommissionVnd: number
  supplierPayableVnd: number
}

export function decodeUsageMetricsList(raw: unknown): readonly OfferingUsageMetric[] {
  if (!Array.isArray(raw)) {
    malformed('INVALID_USAGE_METRICS', 'Dữ liệu mức độ sử dụng dịch vụ không đúng định dạng.')
  }
  return raw.map(item => {
    if (!isRecord(item)) malformed('INVALID_USAGE_METRIC_ROW', 'Dòng số liệu sử dụng dịch vụ không hợp lệ.')
    return {
      cruiseOfferingId: reqUuid(item, 'cruiseOfferingId', 'INVALID_UM_OFFERING_ID'),
      offeringName: reqStr(item, 'offeringName', 'INVALID_UM_NAME'),
      supplierId: optUuid(item, 'supplierId', 'INVALID_UM_SUPPLIER_ID'),
      eligiblePassengers: reqSafeInt(item, 'eligiblePassengers', 'INVALID_UM_ELIGIBLE'),
      distinctServedPassengers: reqSafeInt(item, 'distinctServedPassengers', 'INVALID_UM_SERVED'),
      utilizationPercent: optFiniteNum(item, 'utilizationPercent', 'INVALID_UM_UTIL'),
      usageEventCount: reqSafeInt(item, 'usageEventCount', 'INVALID_UM_EVENTS'),
      totalProductQuantity: reqSafeInt(item, 'totalProductQuantity', 'INVALID_UM_QTY'),
      avgQuantityPerServedPassenger: optFiniteNum(item, 'avgQuantityPerServedPassenger', 'INVALID_UM_AVG'),
      contractGrossVnd: reqSafeInt(item, 'contractGrossVnd', 'INVALID_UM_GROSS'),
      companyCommissionVnd: reqSafeInt(item, 'companyCommissionVnd', 'INVALID_UM_COMM'),
      supplierPayableVnd: reqSafeInt(item, 'supplierPayableVnd', 'INVALID_UM_PAYABLE'),
    }
  })
}

export async function listCruiseUsageMetrics(params: {
  cruiseId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const cruiseId = assertUuidArg(params.cruiseId, 'INVALID_USAGE_METRICS_CRUISE_ID')
  return cleanCoreRequest({
    method: 'GET',
    path: `/cruises/${cruiseId}/usage-metrics`,
    auth: 'required',
    signal: params.signal,
    decode: decodeUsageMetricsList,
    fetchImpl: params.fetchImpl,
  })
}

// --- 5. SHIP_MANAGER ---

export type ShipManagerShipItem = {
  shipId: string
  code: string
  name: string
  status: string
  activeCabins: number
  posDeviceCount: number
  pendingInspections: number
  modelVersionId: string | null
  operatingCapacity: number
  binaryAssetAvailable: boolean
  inactiveCabins: number
  cabinCountByType: Readonly<Record<string, number>>
  activeAreas: number
  inactiveAreas: number
  inactivePosCount: number
  retiredPosCount: number
  upcomingCruises: number
  scheduledMaintenanceCount: number
  resourceBlockers: readonly string[]
}

export type ShipManagerDashboardView = {
  meta: ReportMetadata
  managedShipCount: number
  totalActiveCabins: number
  totalPosDevices: number
  pendingInspectionsCount: number
  ships: readonly ShipManagerShipItem[]
}

export function decodeShipManagerDashboard(raw: unknown): ShipManagerDashboardView {
  if (!isRecord(raw) || !Array.isArray(raw.ships)) {
    malformed('INVALID_SHIP_DASHBOARD', 'Dữ liệu tổng quan quản lý tàu không đúng định dạng.')
  }
  return {
    meta: decodeReportMetadata(raw.meta),
    managedShipCount: reqSafeInt(raw, 'managedShipCount', 'INVALID_SH_COUNT'),
    totalActiveCabins: reqSafeInt(raw, 'totalActiveCabins', 'INVALID_SH_CABINS'),
    totalPosDevices: reqSafeInt(raw, 'totalPosDevices', 'INVALID_SH_POS'),
    pendingInspectionsCount: reqSafeInt(raw, 'pendingInspectionsCount', 'INVALID_SH_PENDING'),
    ships: raw.ships.map(s => {
      if (!isRecord(s)) malformed('INVALID_SH_SHIP_ITEM', 'Thông tin tàu quản lý không hợp lệ.')
      return {
        shipId: reqUuid(s, 'shipId', 'INVALID_SH_ID'),
        code: reqStr(s, 'code', 'INVALID_SH_CODE'),
        name: reqStr(s, 'name', 'INVALID_SH_NAME'),
        status: reqStr(s, 'status', 'INVALID_SH_STATUS'),
        activeCabins: reqSafeInt(s, 'activeCabins', 'INVALID_SH_ACT_CABINS'),
        posDeviceCount: reqSafeInt(s, 'posDeviceCount', 'INVALID_SH_ACT_POS'),
        pendingInspections: reqSafeInt(s, 'pendingInspections', 'INVALID_SH_INSP'),
        modelVersionId: optUuid(s, 'modelVersionId', 'INVALID_SH_MODEL_VER'),
        operatingCapacity: reqSafeInt(s, 'operatingCapacity', 'INVALID_SH_CAPACITY'),
        binaryAssetAvailable: reqBool(s, 'binaryAssetAvailable', 'INVALID_SH_BINARY'),
        inactiveCabins: reqSafeInt(s, 'inactiveCabins', 'INVALID_SH_INACT_CABINS'),
        cabinCountByType: reqIntMap(s, 'cabinCountByType', 'INVALID_SH_CABIN_TYPES'),
        activeAreas: reqSafeInt(s, 'activeAreas', 'INVALID_SH_ACT_AREAS'),
        inactiveAreas: reqSafeInt(s, 'inactiveAreas', 'INVALID_SH_INACT_AREAS'),
        inactivePosCount: reqSafeInt(s, 'inactivePosCount', 'INVALID_SH_INACT_POS'),
        retiredPosCount: reqSafeInt(s, 'retiredPosCount', 'INVALID_SH_RET_POS'),
        upcomingCruises: reqSafeInt(s, 'upcomingCruises', 'INVALID_SH_UPCOMING'),
        scheduledMaintenanceCount: reqSafeInt(s, 'scheduledMaintenanceCount', 'INVALID_SH_MAINT'),
        resourceBlockers: reqStrList(s, 'resourceBlockers', 'INVALID_SH_BLOCKERS'),
      }
    }),
  }
}

export function getShipManagerDashboard(params: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {}) {
  return cleanCoreRequest({
    method: 'GET',
    path: '/dashboards/ship-manager',
    auth: 'required',
    signal: params.signal,
    decode: decodeShipManagerDashboard,
    fetchImpl: params.fetchImpl,
  })
}

// --- 6. STAFF_MANAGER & Offline Reviews ---

export type StaffManagerCruiseItem = {
  cruiseId: string
  code: string
  title: string
  status: string
  confirmedPassengers: number
  checkedInPassengers: number
  notCheckedInPassengers: number
  validUsageEvents: number
  attendanceEvents: number
  openOfflineReviews: number
}

export type StaffManagerDashboardView = {
  meta: ReportMetadata
  assignedCruiseCount: number
  totalConfirmedPassengers: number
  totalCheckedInPassengers: number
  totalOpenOfflineReviews: number
  cruises: readonly StaffManagerCruiseItem[]
}

export function decodeStaffManagerDashboard(raw: unknown): StaffManagerDashboardView {
  if (!isRecord(raw) || !Array.isArray(raw.cruises)) {
    malformed('INVALID_STAFF_DASHBOARD', 'Dữ liệu tổng quan nhân sự chuyến không đúng định dạng.')
  }
  return {
    meta: decodeReportMetadata(raw.meta),
    assignedCruiseCount: reqSafeInt(raw, 'assignedCruiseCount', 'INVALID_ST_COUNT'),
    totalConfirmedPassengers: reqSafeInt(raw, 'totalConfirmedPassengers', 'INVALID_ST_CONF'),
    totalCheckedInPassengers: reqSafeInt(raw, 'totalCheckedInPassengers', 'INVALID_ST_CHECKIN'),
    totalOpenOfflineReviews: reqSafeInt(raw, 'totalOpenOfflineReviews', 'INVALID_ST_REVIEWS'),
    cruises: raw.cruises.map(c => {
      if (!isRecord(c)) malformed('INVALID_ST_CRUISE', 'Bản ghi chuyến phân công không hợp lệ.')
      return {
        cruiseId: reqUuid(c, 'cruiseId', 'INVALID_ST_CRUISE_ID'),
        code: reqStr(c, 'code', 'INVALID_ST_CODE'),
        title: reqStr(c, 'title', 'INVALID_ST_TITLE'),
        status: reqStr(c, 'status', 'INVALID_ST_STATUS'),
        confirmedPassengers: reqSafeInt(c, 'confirmedPassengers', 'INVALID_ST_CONF_PAX'),
        checkedInPassengers: reqSafeInt(c, 'checkedInPassengers', 'INVALID_ST_CHECKIN_PAX'),
        notCheckedInPassengers: reqSafeInt(c, 'notCheckedInPassengers', 'INVALID_ST_NOT_CHECKIN'),
        validUsageEvents: reqSafeInt(c, 'validUsageEvents', 'INVALID_ST_USAGE'),
        attendanceEvents: reqSafeInt(c, 'attendanceEvents', 'INVALID_ST_ATT'),
        openOfflineReviews: reqSafeInt(c, 'openOfflineReviews', 'INVALID_ST_OPEN_REV'),
      }
    }),
  }
}

export function getStaffManagerDashboard(params: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {}) {
  return cleanCoreRequest({
    method: 'GET',
    path: '/dashboards/staff-manager',
    auth: 'required',
    signal: params.signal,
    decode: decodeStaffManagerDashboard,
    fetchImpl: params.fetchImpl,
  })
}

export type OfflineReviewItemView = {
  reviewId: string
  clientEventId: string
  sessionId: string | null
  snapshotId: string | null
  cruiseId: string
  eventType: string
  actorType: string | null
  deviceId: string | null
  actorUserId: string | null
  occurredAt: string
  receivedAt: string | null
  status: string
  reasonCode: string | null
  note: string | null
  domainEntityId: string | null
  legacyV34: boolean
  resolutionStatus: string | null
  resolvedBy: string | null
  resolvedAt: string | null
  resolutionNote: string | null
}

export function decodeOfflineReviewsList(raw: unknown): readonly OfflineReviewItemView[] {
  if (!Array.isArray(raw)) {
    malformed('INVALID_OFFLINE_REVIEWS', 'Danh sách bản ghi ngoại tuyến cần rà soát không đúng định dạng.')
  }
  return raw.map(item => {
    if (!isRecord(item)) malformed('INVALID_OFFLINE_REVIEW_ITEM', 'Bản ghi ngoại tuyến không hợp lệ.')
    return {
      reviewId: reqUuid(item, 'reviewId', 'INVALID_OR_ID'),
      clientEventId: reqUuid(item, 'clientEventId', 'INVALID_OR_CLIENT_ID'),
      sessionId: optUuid(item, 'sessionId', 'INVALID_OR_SESSION_ID'),
      snapshotId: optUuid(item, 'snapshotId', 'INVALID_OR_SNAPSHOT_ID'),
      cruiseId: reqUuid(item, 'cruiseId', 'INVALID_OR_CRUISE_ID'),
      eventType: reqStr(item, 'eventType', 'INVALID_OR_EVENT_TYPE'),
      actorType: optStr(item, 'actorType', 'INVALID_OR_ACTOR_TYPE'),
      deviceId: optUuid(item, 'deviceId', 'INVALID_OR_DEVICE_ID'),
      actorUserId: optUuid(item, 'actorUserId', 'INVALID_OR_ACTOR_USER_ID'),
      occurredAt: reqIsoInstant(item, 'occurredAt', 'INVALID_OR_OCCURRED'),
      receivedAt: optIsoInstant(item, 'receivedAt', 'INVALID_OR_RECEIVED'),
      status: reqStr(item, 'status', 'INVALID_OR_STATUS'),
      reasonCode: optStr(item, 'reasonCode', 'INVALID_OR_REASON'),
      note: optStr(item, 'note', 'INVALID_OR_NOTE'),
      domainEntityId: optUuid(item, 'domainEntityId', 'INVALID_OR_DOMAIN_ID'),
      legacyV34: reqBool(item, 'legacyV34', 'INVALID_OR_LEGACY'),
      resolutionStatus: optStr(item, 'resolutionStatus', 'INVALID_OR_RES_STATUS'),
      resolvedBy: optUuid(item, 'resolvedBy', 'INVALID_OR_RESOLVED_BY'),
      resolvedAt: optIsoInstant(item, 'resolvedAt', 'INVALID_OR_RESOLVED_AT'),
      resolutionNote: optStr(item, 'resolutionNote', 'INVALID_OR_RES_NOTE'),
    }
  })
}

export async function listCruiseOfflineReviews(params: {
  cruiseId: string
  status?: 'NEEDS_REVIEW' | 'ACCEPTED' | 'REJECTED' | 'ALL' | 'RESOLVED'
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const cruiseId = assertUuidArg(params.cruiseId, 'INVALID_OFFLINE_REVIEWS_CRUISE_ID')
  const query: Record<string, string | undefined> = {}
  if (params.status) {
    query.status = params.status === 'RESOLVED' ? 'ALL' : params.status
  }
  return cleanCoreRequest({
    method: 'GET',
    path: `/cruises/${cruiseId}/offline-reviews`,
    auth: 'required',
    query,
    signal: params.signal,
    decode: decodeOfflineReviewsList,
    fetchImpl: params.fetchImpl,
  })
}

export async function resolveDashboardOfflineReview(params: {
  cruiseId: string
  reviewId: string
  action: 'APPROVE_REPROCESS' | 'REJECT_CLOSE'
  note: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const cruiseId = assertUuidArg(params.cruiseId, 'INVALID_OFFLINE_REVIEWS_CRUISE_ID')
  const reviewId = assertUuidArg(params.reviewId, 'INVALID_OFFLINE_REVIEW_ID')
  const trimmed = params.note.trim()
  if (!trimmed) {
    throw new CleanCoreApiError({
      message: 'Vui lòng nhập ghi chú lý do xử lý bản ghi ngoại tuyến.',
      status: 400,
      kind: 'config',
      code: 'OFFLINE_REVIEW_NOTE_REQUIRED',
    })
  }
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${cruiseId}/offline-reviews/${reviewId}/resolve`,
    auth: 'required',
    body: {
      action: params.action,
      note: trimmed,
    },
    signal: params.signal,
    decode: raw => (isRecord(raw) ? raw : {}),
    fetchImpl: params.fetchImpl,
  })
}

// --- 7. SUPPLIER (/supplier/me/analytics) ---

export type ProductUsageSummary = {
  productId: string
  productCode: string
  productName: string
  unit: string | null
  totalQuantity: number
}

export type SupplierCruiseSummary = {
  cruiseId: string
  cruiseCode: string
  cruiseStatus: string
  eligiblePassengers: number
  servedPassengers: number
  utilizationPercent: number | null
  attendedPassengers: number
  productQuantity: number
  grossVnd: number
  commissionVnd: number
  payableVnd: number
}

export type SupplierObligationGrain = {
  supplierId: string
  cruiseId: string
  cruiseCode: string
  cruiseStatus: string
  settlementType: string
  settlementId: string | null
  settlementCode: string | null
  settlementStatus: string | null
  obligationStatus: string
  paymentProgressStatus: string
  canRecordPayment: boolean
  readinessBlocker: string | null
  baseAmountVnd: number
  adjustmentVnd: number
  finalizedApprovedVnd: number
  plannedCommittedVnd: number
  inProgressVnd: number
  pendingSettlementVnd: number
  paidVnd: number
  outstandingFinalizedVnd: number
  totalOpenObligationVnd: number
  discrepancyVnd: number
  dueDate: string | null
  dueDateStatus: string | null
  isOverdue: boolean | null
  overdueDays: number | null
  overdueFinalizedVnd: number
  unknownDueDateOutstandingVnd: number
}

export type SupplierAnalyticsDashboard = {
  meta: ReportMetadata
  supplierId: string
  supplierName: string
  supplierKind: string
  activeOfferings: number
  activeMenus: number
  activeProducts: number
  activeContracts: number
  expiringContracts: number
  upcomingCruises: number
  inProgressCruises: number
  completedCruises: number
  distinctEligiblePassengers: number
  distinctServedPassengers: number
  utilizationPercent: number | null
  validUsageEvents: number
  totalProductQuantity: number
  avgQuantityPerServedPassenger: number | null
  distinctAttendedPassengers: number
  onboardAttendanceEvents: number
  onshoreAttendanceEvents: number
  commercialGrossVnd: number
  commercialCommissionVnd: number
  commercialPayableVnd: number
  crewRentalPayableVnd: number
  totalPayableVnd: number
  settledPaidVnd: number
  outstandingPayableVnd: number
  plannedCommittedVnd: number
  inProgressVnd: number
  pendingSettlementVnd: number
  finalizedApprovedVnd: number
  outstandingFinalizedVnd: number
  totalOpenObligationVnd: number
  adjustmentVnd: number
  discrepancyVnd: number
  overdueFinalizedVnd: number
  unknownDueDateOutstandingVnd: number
  hasCanonicalObligations: boolean
  obligationBreakdown: readonly SupplierObligationGrain[]
  productBreakdown: readonly ProductUsageSummary[]
  cruiseBreakdown: readonly SupplierCruiseSummary[]
}

export function decodeSupplierObligationGrain(raw: unknown): SupplierObligationGrain {
  if (!isRecord(raw)) malformed('INVALID_SU_OBLIGATION_GRAIN', 'Dòng chi tiết công nợ đối tác không hợp lệ.')
  return {
    supplierId: reqUuid(raw, 'supplierId', 'INVALID_SU_OG_SUP_ID'),
    cruiseId: reqUuid(raw, 'cruiseId', 'INVALID_SU_OG_CRUISE_ID'),
    cruiseCode: reqStr(raw, 'cruiseCode', 'INVALID_SU_OG_CRUISE_CODE'),
    cruiseStatus: reqStr(raw, 'cruiseStatus', 'INVALID_SU_OG_CRUISE_STATUS'),
    settlementType: reqStr(raw, 'settlementType', 'INVALID_SU_OG_TYPE'),
    settlementId: optUuid(raw, 'settlementId', 'INVALID_SU_OG_STL_ID'),
    settlementCode: optStr(raw, 'settlementCode', 'INVALID_SU_OG_STL_CODE'),
    settlementStatus: optStr(raw, 'settlementStatus', 'INVALID_SU_OG_STL_STATUS'),
    obligationStatus: reqStr(raw, 'obligationStatus', 'INVALID_SU_OG_OBL_STATUS'),
    paymentProgressStatus: optStr(raw, 'paymentProgressStatus', 'INVALID_SU_OG_PROGRESS') ?? 'NOT_PAYABLE',
    canRecordPayment: typeof raw.canRecordPayment === 'boolean' ? raw.canRecordPayment : false,
    readinessBlocker: optStr(raw, 'readinessBlocker', 'INVALID_SU_OG_BLOCKER'),
    baseAmountVnd: reqSafeInt(raw, 'baseAmountVnd', 'INVALID_SU_OG_BASE'),
    adjustmentVnd: reqSafeInt(raw, 'adjustmentVnd', 'INVALID_SU_OG_ADJ'),
    finalizedApprovedVnd: reqSafeInt(raw, 'finalizedApprovedVnd', 'INVALID_SU_OG_FIN_APP'),
    plannedCommittedVnd: reqSafeInt(raw, 'plannedCommittedVnd', 'INVALID_SU_OG_PLANNED'),
    inProgressVnd: reqSafeInt(raw, 'inProgressVnd', 'INVALID_SU_OG_IN_PROG'),
    pendingSettlementVnd: reqSafeInt(raw, 'pendingSettlementVnd', 'INVALID_SU_OG_PENDING'),
    paidVnd: reqSafeInt(raw, 'paidVnd', 'INVALID_SU_OG_PAID'),
    outstandingFinalizedVnd: reqSafeInt(raw, 'outstandingFinalizedVnd', 'INVALID_SU_OG_FIN_OUT'),
    totalOpenObligationVnd: reqSafeInt(raw, 'totalOpenObligationVnd', 'INVALID_SU_OG_OPEN'),
    discrepancyVnd: reqSafeInt(raw, 'discrepancyVnd', 'INVALID_SU_OG_DISC'),
    dueDate: optStr(raw, 'dueDate', 'INVALID_SU_OG_DUE_DATE'),
    dueDateStatus: optStr(raw, 'dueDateStatus', 'INVALID_SU_OG_DUE_STATUS'),
    isOverdue: typeof raw.isOverdue === 'boolean' ? raw.isOverdue : null,
    overdueDays: optSafeInt(raw, 'overdueDays', 'INVALID_SU_OG_OVERDUE_DAYS'),
    overdueFinalizedVnd: optSafeInt(raw, 'overdueFinalizedVnd', 'INVALID_SU_OG_OVERDUE_VND') ?? 0,
    unknownDueDateOutstandingVnd: optSafeInt(raw, 'unknownDueDateOutstandingVnd', 'INVALID_SU_OG_UNKNOWN_DUE_VND') ?? 0,
  }
}

export function decodeSupplierAnalyticsDashboard(raw: unknown): SupplierAnalyticsDashboard {
  if (!isRecord(raw) || !Array.isArray(raw.productBreakdown) || !Array.isArray(raw.cruiseBreakdown)) {
    malformed('INVALID_SUPPLIER_ANALYTICS', 'Dữ liệu tổng quan đối tác cung ứng không đúng định dạng.')
  }
  const totalPayableVnd = reqSafeInt(raw, 'totalPayableVnd', 'INVALID_SU_TOTAL_PAYABLE')
  const settledPaidVnd = reqSafeInt(raw, 'settledPaidVnd', 'INVALID_SU_SETTLED_PAID')
  const outstandingPayableVnd = reqSafeInt(raw, 'outstandingPayableVnd', 'INVALID_SU_OUTSTANDING')
  const hasCanonicalObligations =
    Array.isArray(raw.obligationBreakdown)
    || typeof raw.outstandingFinalizedVnd === 'number'
    || typeof raw.finalizedApprovedVnd === 'number'
  const plannedCommittedVnd = optSafeInt(raw, 'plannedCommittedVnd', 'INVALID_SU_PLANNED') ?? 0
  const inProgressVnd = optSafeInt(raw, 'inProgressVnd', 'INVALID_SU_IN_PROG_VND') ?? 0
  const pendingSettlementVnd = optSafeInt(raw, 'pendingSettlementVnd', 'INVALID_SU_PENDING_VND') ?? 0
  const finalizedApprovedVnd = optSafeInt(raw, 'finalizedApprovedVnd', 'INVALID_SU_FIN_APPROVED') ?? (hasCanonicalObligations ? 0 : totalPayableVnd)
  const outstandingFinalizedVnd = optSafeInt(raw, 'outstandingFinalizedVnd', 'INVALID_SU_FIN_OUTSTANDING') ?? (hasCanonicalObligations ? 0 : outstandingPayableVnd)
  const totalOpenObligationVnd = optSafeInt(raw, 'totalOpenObligationVnd', 'INVALID_SU_TOTAL_OPEN') ?? outstandingPayableVnd
  const adjustmentVnd = optSafeInt(raw, 'adjustmentVnd', 'INVALID_SU_ADJUSTMENT') ?? 0
  const discrepancyVnd = optSafeInt(raw, 'discrepancyVnd', 'INVALID_SU_DISCREPANCY') ?? 0
  const overdueFinalizedVnd = optSafeInt(raw, 'overdueFinalizedVnd', 'INVALID_SU_OVERDUE_VND') ?? 0
  const unknownDueDateOutstandingVnd = optSafeInt(raw, 'unknownDueDateOutstandingVnd', 'INVALID_SU_UNKNOWN_DUE_VND') ?? 0
  const obligationBreakdown = Array.isArray(raw.obligationBreakdown)
    ? raw.obligationBreakdown.map(decodeSupplierObligationGrain)
    : []

  return {
    meta: decodeReportMetadata(raw.meta),
    supplierId: reqUuid(raw, 'supplierId', 'INVALID_SU_ID'),
    supplierName: reqStr(raw, 'supplierName', 'INVALID_SU_NAME'),
    supplierKind: reqStr(raw, 'supplierKind', 'INVALID_SU_KIND'),
    activeOfferings: reqSafeInt(raw, 'activeOfferings', 'INVALID_SU_OFFERINGS'),
    activeMenus: reqSafeInt(raw, 'activeMenus', 'INVALID_SU_MENUS'),
    activeProducts: reqSafeInt(raw, 'activeProducts', 'INVALID_SU_PRODUCTS'),
    activeContracts: reqSafeInt(raw, 'activeContracts', 'INVALID_SU_CONTRACTS'),
    expiringContracts: reqSafeInt(raw, 'expiringContracts', 'INVALID_SU_EXPIRING'),
    upcomingCruises: reqSafeInt(raw, 'upcomingCruises', 'INVALID_SU_UPCOMING'),
    inProgressCruises: reqSafeInt(raw, 'inProgressCruises', 'INVALID_SU_IN_PROG'),
    completedCruises: reqSafeInt(raw, 'completedCruises', 'INVALID_SU_COMPLETED'),
    distinctEligiblePassengers: reqSafeInt(raw, 'distinctEligiblePassengers', 'INVALID_SU_ELIGIBLE'),
    distinctServedPassengers: reqSafeInt(raw, 'distinctServedPassengers', 'INVALID_SU_SERVED'),
    utilizationPercent: optFiniteNum(raw, 'utilizationPercent', 'INVALID_SU_UTIL'),
    validUsageEvents: reqSafeInt(raw, 'validUsageEvents', 'INVALID_SU_USAGE_EVENTS'),
    totalProductQuantity: reqSafeInt(raw, 'totalProductQuantity', 'INVALID_SU_PROD_QTY'),
    avgQuantityPerServedPassenger: optFiniteNum(raw, 'avgQuantityPerServedPassenger', 'INVALID_SU_AVG_QTY'),
    distinctAttendedPassengers: reqSafeInt(raw, 'distinctAttendedPassengers', 'INVALID_SU_ATTENDED'),
    onboardAttendanceEvents: reqSafeInt(raw, 'onboardAttendanceEvents', 'INVALID_SU_ONBOARD_ATT'),
    onshoreAttendanceEvents: reqSafeInt(raw, 'onshoreAttendanceEvents', 'INVALID_SU_ONSHORE_ATT'),
    commercialGrossVnd: reqSafeInt(raw, 'commercialGrossVnd', 'INVALID_SU_COMM_GROSS'),
    commercialCommissionVnd: reqSafeInt(raw, 'commercialCommissionVnd', 'INVALID_SU_COMM_COMM'),
    commercialPayableVnd: reqSafeInt(raw, 'commercialPayableVnd', 'INVALID_SU_COMM_PAYABLE'),
    crewRentalPayableVnd: reqSafeInt(raw, 'crewRentalPayableVnd', 'INVALID_SU_CREW_PAYABLE'),
    totalPayableVnd,
    settledPaidVnd,
    outstandingPayableVnd,
    plannedCommittedVnd,
    inProgressVnd,
    pendingSettlementVnd,
    finalizedApprovedVnd,
    outstandingFinalizedVnd,
    totalOpenObligationVnd,
    adjustmentVnd,
    discrepancyVnd,
    overdueFinalizedVnd,
    unknownDueDateOutstandingVnd,
    hasCanonicalObligations,
    obligationBreakdown,
    productBreakdown: raw.productBreakdown.map(p => {
      if (!isRecord(p)) malformed('INVALID_SU_PRODUCT', 'Dòng sản phẩm sử dụng không hợp lệ.')
      return {
        productId: reqUuid(p, 'productId', 'INVALID_SU_PROD_ID'),
        productCode: reqStr(p, 'productCode', 'INVALID_SU_PROD_CODE'),
        productName: reqStr(p, 'productName', 'INVALID_SU_PROD_NAME'),
        unit: optStr(p, 'unit', 'INVALID_SU_PROD_UNIT'),
        totalQuantity: reqSafeInt(p, 'totalQuantity', 'INVALID_SU_PROD_TOTAL'),
      }
    }),
    cruiseBreakdown: raw.cruiseBreakdown.map(c => {
      if (!isRecord(c)) malformed('INVALID_SU_CRUISE', 'Dòng phân bổ theo chuyến không hợp lệ.')
      return {
        cruiseId: reqUuid(c, 'cruiseId', 'INVALID_SU_CR_ID'),
        cruiseCode: reqStr(c, 'cruiseCode', 'INVALID_SU_CR_CODE'),
        cruiseStatus: reqStr(c, 'cruiseStatus', 'INVALID_SU_CR_STATUS'),
        eligiblePassengers: reqSafeInt(c, 'eligiblePassengers', 'INVALID_SU_CR_ELIG'),
        servedPassengers: reqSafeInt(c, 'servedPassengers', 'INVALID_SU_CR_SERVED'),
        utilizationPercent: optFiniteNum(c, 'utilizationPercent', 'INVALID_SU_CR_UTIL'),
        attendedPassengers: reqSafeInt(c, 'attendedPassengers', 'INVALID_SU_CR_ATT'),
        productQuantity: reqSafeInt(c, 'productQuantity', 'INVALID_SU_CR_QTY'),
        grossVnd: reqSafeInt(c, 'grossVnd', 'INVALID_SU_CR_GROSS'),
        commissionVnd: reqSafeInt(c, 'commissionVnd', 'INVALID_SU_CR_COMM'),
        payableVnd: reqSafeInt(c, 'payableVnd', 'INVALID_SU_CR_PAYABLE'),
      }
    }),
  }
}

export function getSupplierOwnAnalytics(params: {
  from?: string
  to?: string
  dateBasis?: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
} = {}) {
  const query: Record<string, string | undefined> = {}
  if (params.from) query.from = assertOptYmd(params.from, 'INVALID_SU_FROM')
  if (params.to) query.to = assertOptYmd(params.to, 'INVALID_SU_TO')
  if (params.dateBasis) query.dateBasis = params.dateBasis

  return cleanCoreRequest({
    method: 'GET',
    path: '/supplier/me/analytics',
    auth: 'required',
    query,
    signal: params.signal,
    decode: decodeSupplierAnalyticsDashboard,
    fetchImpl: params.fetchImpl,
  })
}

// --- 8. ADMIN (/dashboards/admin) ---

export type AdminDashboardView = {
  meta: ReportMetadata
  totalAccounts: number
  accountsByRole: Readonly<Record<string, number>>
  accountsByStatus: Readonly<Record<string, number>>
  activeCruiseAssignments: number
  activeShipAssignments: number
  loginAuditStatus: string | null
}

export function decodeAdminDashboard(raw: unknown): AdminDashboardView {
  if (!isRecord(raw)) {
    malformed('INVALID_ADMIN_DASHBOARD', 'Dữ liệu tổng quan quản trị không đúng định dạng.')
  }
  return {
    meta: decodeReportMetadata(raw.meta),
    totalAccounts: reqSafeInt(raw, 'totalAccounts', 'INVALID_AD_TOTAL'),
    accountsByRole: reqIntMap(raw, 'accountsByRole', 'INVALID_AD_BY_ROLE'),
    accountsByStatus: reqIntMap(raw, 'accountsByStatus', 'INVALID_AD_BY_STATUS'),
    activeCruiseAssignments: reqSafeInt(raw, 'activeCruiseAssignments', 'INVALID_AD_CRUISE_ASSIGN'),
    activeShipAssignments: reqSafeInt(raw, 'activeShipAssignments', 'INVALID_AD_SHIP_ASSIGN'),
    loginAuditStatus: optStr(raw, 'loginAuditStatus', 'INVALID_AD_AUDIT_STATUS'),
  }
}

export function getAdminDashboard(params: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {}) {
  return cleanCoreRequest({
    method: 'GET',
    path: '/dashboards/admin',
    auth: 'required',
    signal: params.signal,
    decode: decodeAdminDashboard,
    fetchImpl: params.fetchImpl,
  })
}
