/**
 * Pure Dashboard Cross-Module Summary Aggregation & Bounded Pagination Helpers (F08 / WEB-CLEAN-01.2).
 * Zero React/DOM imports for direct Node behavior testing.
 */

import type {
  DashboardAdminCatalogHealthPort,
  DashboardAsmSupplierSummaryPort,
  DashboardFinanceActionSummaryPort,
  DashboardSupplierShoreSummaryPort,
  DashboardWeatherAlertPort,
  DashboardWeatherAlertsSummaryPort,
} from './dashboard-ports'

export type BoundedPageResult<T> =
  | {
      readonly status: 'complete'
      readonly items: readonly T[]
      readonly total: number
    }
  | {
      readonly status: 'partial'
      readonly items: readonly T[]
      readonly total: number | null
      readonly reason: string
    }

function isAbortError(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true
  if (err instanceof DOMException && err.name === 'AbortError') return true
  if (typeof err === 'object' && err !== null && 'kind' in err && (err as { kind?: unknown }).kind === 'abort') return true
  return false
}

/**
 * Bounded canonical paginator for dashboard summary loaders.
 * - Handles server-enforced smaller page sizes.
 * - Fails closed as `partial` on duplicate IDs, total drift between pages,
 *   overcount (received items > reported total), empty premature page, page error, or maxPages cap.
 * - Rethrows AbortError cleanly so actor/route switches never leak stale data.
 */
export async function collectBoundedDashboardPages<T>(params: {
  readonly entityLabel: string
  readonly getId: (item: NoInfer<T>) => string
  readonly pageSize: number
  readonly maxPages?: number
  readonly signal?: AbortSignal
  readonly fetchPage: (args: {
    page: number
    size: number
    signal?: AbortSignal
  }) => Promise<{ readonly items: readonly T[]; readonly total: number }>
}): Promise<BoundedPageResult<T>> {
  const pageSize = Math.max(1, params.pageSize)
  const maxPages = Math.max(1, params.maxPages ?? 20)

  const checkAborted = () => {
    if (params.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  }

  checkAborted()
  let first: { readonly items: readonly T[]; readonly total: number }
  try {
    first = await params.fetchPage({ page: 0, size: pageSize, signal: params.signal })
  } catch (err) {
    if (isAbortError(err, params.signal)) throw err
    throw err
  }
  checkAborted()

  const expectedTotal = first.total
  if (!Number.isSafeInteger(expectedTotal) || expectedTotal < 0) {
    return {
      status: 'partial',
      items: [],
      total: null,
      reason: `Tổng số ${params.entityLabel} không hợp lệ từ máy chủ.`,
    }
  }

  const merged: T[] = []
  const seenIds = new Set<string>()
  for (const item of first.items) {
    const id = params.getId(item)
    if (seenIds.has(id)) {
      return {
        status: 'partial',
        items: merged,
        total: expectedTotal,
        reason: `Phát hiện bản ghi trùng mã (${id}) ở trang 1 danh sách ${params.entityLabel}.`,
      }
    }
    seenIds.add(id)
    merged.push(item)
  }

  if (merged.length > expectedTotal) {
    return {
      status: 'partial',
      items: merged,
      total: expectedTotal,
      reason: `Số bản ghi ${params.entityLabel} trang 1 (${merged.length}) vượt tổng số báo cáo (${expectedTotal}).`,
    }
  }

  if (expectedTotal > 0 && first.items.length === 0) {
    return {
      status: 'partial',
      items: merged,
      total: expectedTotal,
      reason: `Trang 1 danh sách ${params.entityLabel} rỗng dù tổng số là ${expectedTotal}.`,
    }
  }

  if (merged.length === expectedTotal) {
    return { status: 'complete', items: merged, total: expectedTotal }
  }

  let page = 1
  while (merged.length < expectedTotal) {
    checkAborted()
    if (page >= maxPages) {
      return {
        status: 'partial',
        items: merged,
        total: expectedTotal,
        reason: `Danh sách ${params.entityLabel} vượt giới hạn đọc nhanh ${maxPages} trang (${merged.length}/${expectedTotal}).`,
      }
    }
    let nextRes: { readonly items: readonly T[]; readonly total: number }
    try {
      nextRes = await params.fetchPage({ page, size: pageSize, signal: params.signal })
    } catch (err) {
      if (isAbortError(err, params.signal)) throw err
      const msg = err instanceof Error && err.message ? err.message : `Lỗi tải trang ${page + 1}`
      return {
        status: 'partial',
        items: merged,
        total: expectedTotal,
        reason: `Gián đoạn khi tải ${params.entityLabel} ở trang ${page + 1} (${merged.length}/${expectedTotal}): ${msg}`,
      }
    }
    checkAborted()
    if (nextRes.total !== expectedTotal) {
      return {
        status: 'partial',
        items: merged,
        total: expectedTotal,
        reason: `Tổng số ${params.entityLabel} thay đổi giữa trang 1 (${expectedTotal}) và trang ${page + 1} (${nextRes.total}).`,
      }
    }
    if (nextRes.items.length === 0) {
      return {
        status: 'partial',
        items: merged,
        total: expectedTotal,
        reason: `Trang ${page + 1} danh sách ${params.entityLabel} trả về rỗng (${merged.length}/${expectedTotal}).`,
      }
    }
    for (const item of nextRes.items) {
      const id = params.getId(item)
      if (seenIds.has(id)) {
        return {
          status: 'partial',
          items: merged,
          total: expectedTotal,
          reason: `Phát hiện bản ghi trùng mã (${id}) tại trang ${page + 1} danh sách ${params.entityLabel}.`,
        }
      }
      seenIds.add(id)
      merged.push(item)
    }
    if (merged.length > expectedTotal) {
      return {
        status: 'partial',
        items: merged,
        total: expectedTotal,
        reason: `Số bản ghi ${params.entityLabel} tích lũy (${merged.length}) vượt tổng số báo cáo (${expectedTotal}).`,
      }
    }
    page += 1
  }

  return { status: 'complete', items: merged, total: expectedTotal }
}

const WEATHER_PRIORITY_RANK: Readonly<Record<string, number>> = {
  CRITICAL: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
  INFO: 4,
}

export type SettledSummaryInput<T> =
  | { readonly ok: true; readonly result: BoundedPageResult<T> }
  | { readonly ok: false; readonly error: string }

export function aggregateOpsWeatherAlertsSummary(params: {
  readonly open: SettledSummaryInput<DashboardWeatherAlertPort>
  readonly review: SettledSummaryInput<DashboardWeatherAlertPort>
  readonly previewLimit?: number
}): DashboardWeatherAlertsSummaryPort {
  const previewLimit = params.previewLimit ?? 10
  const reasons: string[] = []

  const openComplete = params.open.ok && params.open.result.status === 'complete'
  const reviewComplete = params.review.ok && params.review.result.status === 'complete'

  if (!params.open.ok) reasons.push(`Cảnh báo mở (OPEN): ${params.open.error}`)
  else if (params.open.result.status === 'partial') reasons.push(params.open.result.reason)

  if (!params.review.ok) reasons.push(`Cảnh báo cần rà soát (REVIEW_REQUIRED): ${params.review.error}`)
  else if (params.review.result.status === 'partial') reasons.push(params.review.result.reason)

  const openItems = params.open.ok ? params.open.result.items : []
  const reviewItems = params.review.ok ? params.review.result.items : []

  const mergedMap = new Map<string, DashboardWeatherAlertPort>()
  for (const item of [...openItems, ...reviewItems]) {
    if (!mergedMap.has(item.id)) mergedMap.set(item.id, item)
  }

  const sortedAll = [...mergedMap.values()].sort(
    (a, b) =>
      (WEATHER_PRIORITY_RANK[a.priority.toUpperCase()] ?? 9)
      - (WEATHER_PRIORITY_RANK[b.priority.toUpperCase()] ?? 9),
  )

  const loadedCriticalOrHighCount = sortedAll.filter(
    a => a.priority.toUpperCase() === 'CRITICAL' || a.priority.toUpperCase() === 'HIGH',
  ).length

  const isComplete = openComplete && reviewComplete
  const openCount = params.open.ok ? params.open.result.total : null
  const reviewRequiredCount = params.review.ok ? params.review.result.total : null

  return {
    openCount,
    reviewRequiredCount,
    totalDistinctCount: isComplete ? sortedAll.length : null,
    criticalOrHighCount: isComplete ? loadedCriticalOrHighCount : null,
    loadedCriticalOrHighCount,
    loadedDistinctCount: sortedAll.length,
    isPartial: !isComplete,
    partialReason: reasons.length > 0 ? reasons.join(' · ') : null,
    items: sortedAll.slice(0, previewLimit),
  }
}

export type FinanceSupplierCountInput = {
  readonly id: string
  readonly name: string
  readonly status?: string | null
  readonly pendingContractCount?: number | null
  readonly pendingRateCount?: number | null
}

export function aggregateFinanceActionSummary(params: {
  readonly costs: { readonly ok: true; readonly count: number } | { readonly ok: false; readonly error: string }
  readonly payables:
    | {
        readonly ok: true
        readonly totalOverdueFinalizedVnd: number
        readonly totalFinalizedOutstandingVnd: number
        readonly totalPendingSettlementVnd: number
      }
    | { readonly ok: false; readonly error: string }
  readonly suppliers: SettledSummaryInput<FinanceSupplierCountInput>
}): DashboardFinanceActionSummaryPort {
  const reasons: string[] = []

  const pendingCostCount = params.costs.ok ? params.costs.count : null
  if (!params.costs.ok) reasons.push(`Chi phí chờ xác minh: ${params.costs.error}`)

  const overdueFinalizedVnd = params.payables.ok ? params.payables.totalOverdueFinalizedVnd : null
  const finalizedOutstandingVnd = params.payables.ok ? params.payables.totalFinalizedOutstandingVnd : null
  const pendingSettlementVnd = params.payables.ok ? params.payables.totalPendingSettlementVnd : null
  if (!params.payables.ok) reasons.push(`Công nợ đối tác: ${params.payables.error}`)

  let pendingContractCount: number | null = null
  let pendingRateCount: number | null = null
  let firstPendingSupplierId: string | null = null
  let firstPendingSupplierName: string | null = null
  let suppliersStatus: 'ready' | 'partial' | 'error' = 'error'

  if (!params.suppliers.ok) {
    reasons.push(`Đối tác / hợp đồng chờ duyệt: ${params.suppliers.error}`)
  } else {
    const res = params.suppliers.result
    let contractSum = 0
    let rateSum = 0
    let contractUnknown = false
    let rateUnknown = false
    for (const s of res.items) {
      if (typeof s.pendingContractCount === 'number' && Number.isSafeInteger(s.pendingContractCount) && s.pendingContractCount >= 0) {
        contractSum += s.pendingContractCount
      } else {
        contractUnknown = true
      }
      if (typeof s.pendingRateCount === 'number' && Number.isSafeInteger(s.pendingRateCount) && s.pendingRateCount >= 0) {
        rateSum += s.pendingRateCount
      } else {
        rateUnknown = true
      }
      const hasPending = (s.pendingContractCount ?? 0) > 0 || (s.pendingRateCount ?? 0) > 0
      if (!firstPendingSupplierId && hasPending) {
        firstPendingSupplierId = s.id
        firstPendingSupplierName = s.name
      }
    }
    if (res.status === 'complete' && !contractUnknown && !rateUnknown) {
      suppliersStatus = 'ready'
      pendingContractCount = contractSum
      pendingRateCount = rateSum
    } else {
      suppliersStatus = 'partial'
      if (res.status === 'partial') reasons.push(res.reason)
      if (contractUnknown) reasons.push('Một số đối tác thiếu trường số hợp đồng chờ duyệt (không tự quy về 0).')
      if (rateUnknown) reasons.push('Một số đối tác thiếu trường số đơn giá chờ duyệt (không tự quy về 0).')
      // Only expose totals when complete and every row provided an explicit integer
      pendingContractCount = res.status === 'complete' && !contractUnknown ? contractSum : null
      pendingRateCount = res.status === 'complete' && !rateUnknown ? rateSum : null
    }
  }

  return {
    pendingCostCount,
    pendingContractCount,
    pendingRateCount,
    firstPendingSupplierId,
    firstPendingSupplierName,
    overdueFinalizedVnd,
    finalizedOutstandingVnd,
    pendingSettlementVnd,
    costsStatus: params.costs.ok ? 'ready' : 'error',
    payablesStatus: params.payables.ok ? 'ready' : 'error',
    suppliersStatus,
    partialReason: reasons.length > 0 ? reasons.join(' · ') : null,
  }
}

export function aggregateAsmSupplierSummary(
  suppliersResult: BoundedPageResult<FinanceSupplierCountInput>,
): DashboardAsmSupplierSummaryPort {
  let active = 0
  let draft = 0
  let pendingSum = 0
  let pendingUnknown = false
  let firstAttentionSupplierId: string | null = null
  let firstAttentionSupplierName: string | null = null

  for (const s of suppliersResult.items) {
    if (s.status === 'ACTIVE') active += 1
    if (s.status === 'DRAFT') {
      draft += 1
      if (!firstAttentionSupplierId) {
        firstAttentionSupplierId = s.id
        firstAttentionSupplierName = s.name
      }
    }
    if (typeof s.pendingContractCount === 'number' && Number.isSafeInteger(s.pendingContractCount) && s.pendingContractCount >= 0) {
      pendingSum += s.pendingContractCount
      if (!firstAttentionSupplierId && s.pendingContractCount > 0) {
        firstAttentionSupplierId = s.id
        firstAttentionSupplierName = s.name
      }
    } else {
      pendingUnknown = true
    }
  }

  const isComplete = suppliersResult.status === 'complete'
  const reasons: string[] = []
  if (suppliersResult.status === 'partial') reasons.push(suppliersResult.reason)
  if (pendingUnknown) reasons.push('Thiếu dữ liệu số hợp đồng chờ duyệt ở một số đối tác (không tự quy về 0).')

  return {
    totalSuppliers: suppliersResult.total,
    activeSuppliers: isComplete ? active : null,
    draftSuppliers: isComplete ? draft : null,
    pendingContractCount: isComplete && !pendingUnknown ? pendingSum : null,
    loadedSuppliersCount: suppliersResult.items.length,
    isPartial: !isComplete || pendingUnknown,
    partialReason: reasons.length > 0 ? reasons.join(' · ') : null,
    firstAttentionSupplierId,
    firstAttentionSupplierName,
  }
}

export type SupplierShoreCruiseInput = {
  readonly cruiseId: string
  readonly cruiseCode: string
  readonly cruiseTitle: string
  readonly allowedActions: readonly string[]
  readonly existingConfirmations: ReadonlyArray<{ readonly status: string }>
}

export function aggregateSupplierShoreSummary(
  cruisesResult: BoundedPageResult<SupplierShoreCruiseInput>,
): DashboardSupplierShoreSummaryPort {
  let pending = 0
  let firstPendingCruiseCode: string | null = null
  let firstPendingCruiseTitle: string | null = null

  for (const item of cruisesResult.items) {
    const canConfirm = item.allowedActions.includes('CAN_CONFIRM')
    const hasActiveConfirmation = item.existingConfirmations.some(x => x.status === 'CONFIRMED')
    if (canConfirm && !hasActiveConfirmation) {
      pending += 1
      if (!firstPendingCruiseCode) {
        firstPendingCruiseCode = item.cruiseCode
        firstPendingCruiseTitle = item.cruiseTitle
      }
    }
  }

  const isComplete = cruisesResult.status === 'complete'
  return {
    pendingConfirmationCruiseCount: isComplete ? pending : null,
    loadedPendingCount: pending,
    totalEligibleCruises: cruisesResult.total,
    isPartial: !isComplete,
    partialReason: cruisesResult.status === 'partial' ? cruisesResult.reason : null,
    firstPendingCruiseCode,
    firstPendingCruiseTitle,
  }
}

export type AdminModelHealthInput = {
  readonly id: string
  readonly status: string
  readonly version?: {
    readonly standardEligibility?: string | null
    readonly binaryAssetAvailable?: boolean | null
  } | null
}

export function aggregateAdminCatalogHealth(params: {
  readonly models: SettledSummaryInput<AdminModelHealthInput>
  readonly cabinTypes:
    | { readonly ok: true; readonly items: ReadonlyArray<{ readonly status: string }> }
    | { readonly ok: false; readonly error: string }
}): DashboardAdminCatalogHealthPort {
  const reasons: string[] = []
  let totalModels: number | null = null
  let approvedModels: number | null = null
  let missingAssetModels: number | null = null
  let unknownMetadataModels: number | null = null
  let modelsStatus: 'ready' | 'partial' | 'error' = 'error'

  if (!params.models.ok) {
    reasons.push(`Thư viện mô hình tàu: ${params.models.error}`)
  } else {
    const res = params.models.result
    totalModels = res.total
    let approved = 0
    let missingAsset = 0
    let unknownMeta = 0
    for (const m of res.items) {
      const ver = m.version
      if (!ver) {
        unknownMeta += 1
        continue
      }
      // Strictly count STANDARD_APPROVED per contract (never coerce status === 'ACTIVE' to approved)
      if (ver.standardEligibility === 'STANDARD_APPROVED') {
        approved += 1
      }
      if (ver.binaryAssetAvailable === false) {
        missingAsset += 1
      } else if (ver.binaryAssetAvailable !== true) {
        unknownMeta += 1
      }
    }
    if (res.status === 'complete') {
      modelsStatus = unknownMeta > 0 ? 'partial' : 'ready'
      approvedModels = approved
      missingAssetModels = missingAsset
      unknownMetadataModels = unknownMeta
      if (unknownMeta > 0) {
        reasons.push(`${unknownMeta} mẫu tàu chưa có metadata phiên bản/tệp 3D xác thực (không quy về 0 thiếu tệp).`)
      }
    } else {
      modelsStatus = 'partial'
      reasons.push(res.reason)
      // Do not present partial page counts as fleet-wide complete totals
      approvedModels = null
      missingAssetModels = null
      unknownMetadataModels = unknownMeta
    }
  }

  let activeCabinTypes: number | null = null
  let totalCabinTypes: number | null = null
  let cabinTypesStatus: 'ready' | 'error' = 'error'
  if (params.cabinTypes.ok) {
    cabinTypesStatus = 'ready'
    totalCabinTypes = params.cabinTypes.items.length
    activeCabinTypes = params.cabinTypes.items.filter(c => c.status === 'ACTIVE').length
  } else {
    reasons.push(`Hạng phòng: ${params.cabinTypes.error}`)
  }

  return {
    totalModels,
    approvedModels,
    missingAssetModels,
    unknownMetadataModels,
    activeCabinTypes,
    totalCabinTypes,
    modelsStatus,
    cabinTypesStatus,
    isPartial: modelsStatus !== 'ready' || cabinTypesStatus !== 'ready',
    partialReason: reasons.length > 0 ? reasons.join(' · ') : null,
  }
}
