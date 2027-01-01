/**
 * Pure domain logic for OceVie Clean Core Role Dashboards:
 * - Vietnam calendar window [windowFrom, windowToExclusive) UTC Instant math
 * - Schedule bar clipping & overnight voyage single-row deduplication
 * - Operations priority classification & readiness discrepancy checks
 * - Finance profit completeness & reconciliation scope / drift detection
 * - Cruise Manager, ASM, Ship Manager, Staff Manager, Supplier, Admin prioritization
 *
 * Zero React/DOM imports for direct Node testability.
 */

import type {
  AdminDashboardView,
  CruiseManagerItem,
  CruiseSummaryItem,
  FinanceDashboardView,
  FinanceReconciliationsPage,
  OperationsCruiseItem,
  ReportMetadata,
  ShipManagerShipItem,
  StaffManagerCruiseItem,
  SupplierAnalyticsDashboard,
  SupplierCruiseSummary,
  SupplierObligationGrain,
} from './dashboard-api'
import {
  addDaysYmd,
  DAY_MS,
  formatVnd,
  parseInstantMs,
  VN_OFFSET_MS,
} from './dashboard-format'

// --- 1. Vietnam Schedule Window & Clipping (OPERATIONS_MANAGER) ---

export type ScheduleWindowSpec = {
  anchorYmd: string
  spanDays: 1 | 7
  windowFromIso: string
  windowToExclusiveIso: string
  windowFromMs: number
  windowToExclusiveMs: number
  daysYmd: readonly string[]
}

/**
 * Computes exact UTC [windowFrom, windowToExclusive) Instant bounds for a Vietnam calendar day/week.
 * Example: 2026-12-27 (1 day) -> [2026-12-26T17:00:00.000Z, 2026-12-27T17:00:00.000Z).
 */
export function computeVnScheduleWindow(anchorYmd: string, spanDays: 1 | 7): ScheduleWindowSpec {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(anchorYmd)
  if (!match) {
    throw new Error(`Invalid YYYY-MM-DD anchor date: ${anchorYmd}`)
  }
  const startUtcMid = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  const windowFromMs = startUtcMid - VN_OFFSET_MS
  const windowToExclusiveMs = windowFromMs + spanDays * DAY_MS
  const daysYmd: string[] = []
  for (let i = 0; i < spanDays; i += 1) {
    daysYmd.push(addDaysYmd(anchorYmd, i))
  }
  return {
    anchorYmd,
    spanDays,
    windowFromIso: new Date(windowFromMs).toISOString(),
    windowToExclusiveIso: new Date(windowToExclusiveMs).toISOString(),
    windowFromMs,
    windowToExclusiveMs,
    daysYmd,
  }
}

/**
 * Verifies BE confirmed SCHEDULE_WINDOW_OVERLAP semantics for calendar view.
 */
export function isScheduleWindowOverlapConfirmed(meta: ReportMetadata | null | undefined): boolean {
  return meta?.dateBasis === 'SCHEDULE_WINDOW_OVERLAP'
}

export type ClippedScheduleBar = {
  leftPct: number
  widthPct: number
  leftCut: boolean
  rightCut: boolean
  overlaps: boolean
}

/**
 * Clips a cruise [departureAt, returnAt) strictly to [windowFromMs, windowToExclusiveMs).
 * Preserves full original timestamps on the cruise object for detail display.
 */
export function clipIntervalToWindow(
  startIso: string,
  endIso: string,
  windowFromMs: number,
  windowToExclusiveMs: number,
): ClippedScheduleBar {
  const startMs = parseInstantMs(startIso)
  const endMs = parseInstantMs(endIso)
  const totalMs = windowToExclusiveMs - windowFromMs
  if (startMs === null || endMs === null || totalMs <= 0 || endMs <= windowFromMs || startMs >= windowToExclusiveMs) {
    return { leftPct: 0, widthPct: 0, leftCut: false, rightCut: false, overlaps: false }
  }
  const clippedStart = Math.max(startMs, windowFromMs)
  const clippedEnd = Math.min(endMs, windowToExclusiveMs)
  const leftPct = ((clippedStart - windowFromMs) / totalMs) * 100
  const widthPct = Math.max(((clippedEnd - clippedStart) / totalMs) * 100, 1.2)
  return {
    leftPct,
    widthPct: Math.min(widthPct, 100 - leftPct),
    leftCut: startMs < windowFromMs,
    rightCut: endMs > windowToExclusiveMs,
    overlaps: true,
  }
}

/**
 * Deduplicates cruises per ship row (ensuring multi-day voyages appear exactly once per window)
 * and groups into ship lanes sorted by ship name.
 */
export type ShipScheduleLane = {
  shipId: string
  shipCode: string
  shipName: string
  cruises: readonly OperationsCruiseItem[]
}

export function buildShipScheduleLanes(
  cruises: readonly OperationsCruiseItem[],
  windowFromMs: number,
  windowToExclusiveMs: number,
): readonly ShipScheduleLane[] {
  const byShip = new Map<string, { shipCode: string; shipName: string; seenIds: Set<string>; list: OperationsCruiseItem[] }>()
  for (const c of cruises) {
    const clipped = clipIntervalToWindow(c.departureAt, c.returnAt, windowFromMs, windowToExclusiveMs)
    if (!clipped.overlaps) continue
    let bucket = byShip.get(c.shipId)
    if (!bucket) {
      bucket = { shipCode: c.shipCode, shipName: c.shipName, seenIds: new Set(), list: [] }
      byShip.set(c.shipId, bucket)
    }
    if (!bucket.seenIds.has(c.cruiseId)) {
      bucket.seenIds.add(c.cruiseId)
      bucket.list.push(c)
    }
  }
  return [...byShip.entries()]
    .map(([shipId, bucket]) => ({
      shipId,
      shipCode: bucket.shipCode,
      shipName: bucket.shipName,
      cruises: bucket.list.sort((a, b) => (parseInstantMs(a.departureAt) ?? 0) - (parseInstantMs(b.departureAt) ?? 0)),
    }))
    .sort((a, b) => a.shipName.localeCompare(b.shipName, 'vi'))
}

/**
 * Checks if the active calendar window genuinely covers the full [now, now + 24h) interval.
 * Only label "Trong 24 giờ tới" when true.
 */
export function windowCoversNext24Hours(
  windowFromMs: number,
  windowToExclusiveMs: number,
  nowMs: number,
): boolean {
  return windowFromMs <= nowMs && windowToExclusiveMs >= nowMs + DAY_MS
}

export type OperationsWorkItem = {
  cruise: OperationsCruiseItem
  kind: 'APPROVAL_QUEUE' | 'OPEN_SALE_NOT_READY' | 'INSPECTION_BLOCKER' | 'IN_PROGRESS_WATCH' | 'OFFLINE_REVIEWS' | 'DRAFT_COORDINATION'
  scope: 'ACTIONABLE' | 'COORDINATION'
  priority: number
  title: string
  summary: string
  tone: 'error' | 'warning' | 'info' | 'neutral'
}

export function needsSaleReview(c: OperationsCruiseItem): boolean {
  return c.status === 'APPROVED' && c.saleControl === 'OPEN' && c.saleState === 'OPEN' && !c.transactionReady
}

/**
 * BE listActivityImpactWarningsInternal returns both ACTIVE and CLEARED rows.
 * Only ACTIVE warnings (or legacy entries without a status field) represent live conflicts.
 */
export function isActiveActivityImpactWarning(warning: { status?: string | null }): boolean {
  const st = warning.status?.trim().toUpperCase()
  return !st || st === 'ACTIVE'
}

export function classifyOperationsWorkItems(
  cruises: readonly OperationsCruiseItem[],
  nowMs: number,
): {
  actionable: readonly OperationsWorkItem[]
  coordination: readonly OperationsWorkItem[]
  leadItem: OperationsWorkItem | null
  upcomingNext24h: readonly OperationsCruiseItem[]
} {
  const actionable: OperationsWorkItem[] = []
  const coordination: OperationsWorkItem[] = []
  const upcomingNext24h: OperationsCruiseItem[] = []

  for (const c of cruises) {
    const depMs = parseInstantMs(c.departureAt) ?? Number.POSITIVE_INFINITY
    const isSoon = depMs >= nowMs && depMs < nowMs + DAY_MS
    if (isSoon && (c.status === 'APPROVED' || c.status === 'PENDING_APPROVAL')) {
      upcomingNext24h.push(c)
    }

    if (c.status === 'IN_PROGRESS') {
      coordination.push({
        cruise: c,
        kind: 'IN_PROGRESS_WATCH',
        scope: 'COORDINATION',
        priority: 10,
        title: `${c.code} · Đang vận hành trên tuyến`,
        summary: c.openOfflineReviews > 0
          ? `${c.shipName} · Có ${c.openOfflineReviews} bản ghi ngoại tuyến cần rà soát.`
          : `${c.shipName} · Theo dõi nhật trình vận hành thực tế.`,
        tone: c.openOfflineReviews > 0 ? 'warning' : 'info',
      })
    }

    if (needsSaleReview(c)) {
      actionable.push({
        cruise: c,
        kind: 'OPEN_SALE_NOT_READY',
        scope: 'ACTIONABLE',
        priority: 1,
        title: `${c.code} · Đã bật bán nhưng chưa nhận đặt chỗ`,
        summary: `${c.shipName} · Cần kiểm tra điều kiện bán và phòng trống trong hồ sơ chuyến.`,
        tone: 'error',
      })
    }

    if (c.status === 'PENDING_APPROVAL') {
      actionable.push({
        cruise: c,
        kind: 'APPROVAL_QUEUE',
        scope: 'ACTIONABLE',
        priority: 2,
        title: `Phê duyệt kế hoạch ${c.code}`,
        summary: c.planningOwnerName
          ? `${c.title} · Phụ trách kế hoạch: ${c.planningOwnerName}`
          : `${c.title} · Đang chờ quản lý vận hành xét duyệt.`,
        tone: 'warning',
      })
    }

    if (c.status === 'APPROVED' && c.inspectionStatus !== 'READY') {
      coordination.push({
        cruise: c,
        kind: 'INSPECTION_BLOCKER',
        scope: 'COORDINATION',
        priority: isSoon ? 3 : 15,
        title: `${c.code} · Chưa đạt kiểm tra tàu`,
        summary: `${c.shipName} · Phối hợp Quản lý tàu hoàn tất kiểm tra trước giờ khởi hành.`,
        tone: isSoon ? 'warning' : 'neutral',
      })
    }

    if (c.openOfflineReviews > 0 && c.status !== 'IN_PROGRESS') {
      coordination.push({
        cruise: c,
        kind: 'OFFLINE_REVIEWS',
        scope: 'COORDINATION',
        priority: 12,
        title: `${c.code} · ${c.openOfflineReviews} bản ghi ngoại tuyến cần rà soát`,
        summary: `${c.shipName} · Phối hợp Quản lý nhân sự chuyến đối chiếu trước khi chốt dữ liệu.`,
        tone: 'warning',
      })
    }

    if (c.status === 'DRAFT' && c.blockerCount > 0) {
      coordination.push({
        cruise: c,
        kind: 'DRAFT_COORDINATION',
        scope: 'COORDINATION',
        priority: 20,
        title: `${c.code} · Bản nháp còn ${c.blockerCount} hạng mục thiếu`,
        summary: c.planningOwnerName
          ? `${c.shipName} · Phụ trách kế hoạch: ${c.planningOwnerName}`
          : `${c.shipName} · Đang hoàn thiện kế hoạch.`,
        tone: 'neutral',
      })
    }
  }

  const byPriorityAndDep = (a: OperationsWorkItem, b: OperationsWorkItem) =>
    a.priority - b.priority
    || (parseInstantMs(a.cruise.departureAt) ?? 0) - (parseInstantMs(b.cruise.departureAt) ?? 0)

  actionable.sort(byPriorityAndDep)
  coordination.sort(byPriorityAndDep)
  upcomingNext24h.sort((a, b) => (parseInstantMs(a.departureAt) ?? 0) - (parseInstantMs(b.departureAt) ?? 0))

  const leadItem = actionable[0] ?? coordination[0] ?? null
  return { actionable, coordination, leadItem, upcomingNext24h }
}

export type ReadinessDiscrepancyResult = {
  hasDiscrepancy: boolean
  summaryMessage: string | null
  details: readonly string[]
}

/**
 * Compares lightweight dashboard screening fields against authoritative detail readiness.
 * Dashboard uses simplified check while CruisePlanningService.evaluateReadiness checks maintenance, itinerary, contracts.
 */
export function detectOperationsReadinessDiscrepancy(
  dashboardItem: Pick<OperationsCruiseItem, 'sellable' | 'transactionReady' | 'saleState'>,
  detailReadiness: {
    sellable?: boolean
    transactionReady?: boolean
    saleState?: string
    ready?: boolean
  } | null,
): ReadinessDiscrepancyResult {
  if (!detailReadiness) {
    return { hasDiscrepancy: false, summaryMessage: null, details: [] }
  }
  const details: string[] = []
  if (typeof detailReadiness.transactionReady === 'boolean' && detailReadiness.transactionReady !== dashboardItem.transactionReady) {
    details.push(
      `Tổng quan ghi nhận ${dashboardItem.transactionReady ? 'sẵn sàng giao dịch' : 'chưa sẵn sàng giao dịch'}, nhưng kiểm tra chi tiết hiện báo ${detailReadiness.transactionReady ? 'sẵn sàng giao dịch' : 'chưa sẵn sàng giao dịch'}.`,
    )
  }
  if (typeof detailReadiness.sellable === 'boolean' && detailReadiness.sellable !== dashboardItem.sellable) {
    details.push(
      `Tổng quan ghi nhận ${dashboardItem.sellable ? 'có thể mở bán' : 'chưa thể mở bán'}, nhưng kiểm tra chi tiết hiện báo ${detailReadiness.sellable ? 'có thể mở bán' : 'chưa thể mở bán'}.`,
    )
  }
  if (detailReadiness.saleState && detailReadiness.saleState !== dashboardItem.saleState) {
    details.push('Trạng thái khung mở bán trong chi tiết đã thay đổi so với danh sách tổng quan.')
  }
  return {
    hasDiscrepancy: details.length > 0,
    summaryMessage: details.length > 0
      ? 'Cần kiểm tra lại: dữ liệu sàng lọc ở tổng quan đang lệch so với kết quả kiểm tra chi tiết mới nhất. Luôn ưu tiên kết quả chi tiết.'
      : null,
    details,
  }
}

// --- 2. FINANCE_OFFICER ---

export type FinanceProfitSummary = {
  headlineValue: string
  caption: string
  isComplete: boolean
  caveat: string | null
}

export function buildFinanceProfitSummary(dashboard: FinanceDashboardView): FinanceProfitSummary {
  const totalCruises = dashboard.completeCruiseCount + dashboard.incompleteCruiseCount
  if (dashboard.realizedProfitVnd !== null) {
    return {
      headlineValue: formatVnd(dashboard.realizedProfitVnd),
      caption: totalCruises > 0
        ? `Đủ dữ liệu thực tế cho cả ${totalCruises} chuyến trong kỳ`
        : 'Chưa có chuyến phát sinh trong kỳ',
      isComplete: true,
      caveat: null,
    }
  }
  if (dashboard.completeCruiseCount > 0 && dashboard.completedRealizedProfitSubtotalVnd !== null) {
    return {
      headlineValue: 'Chưa xác định cả kỳ',
      caption: `Lợi nhuận ${dashboard.completeCruiseCount} chuyến đã đủ dữ liệu: ${formatVnd(dashboard.completedRealizedProfitSubtotalVnd)} · Còn ${dashboard.incompleteCruiseCount} chuyến chưa đủ dữ liệu`,
      isComplete: false,
      caveat: `Còn ${dashboard.incompleteCruiseCount}/${totalCruises} chuyến chưa hoàn thành hoặc chưa xác minh đủ chi phí thực tế. Không tự lấy chi phí dự toán để suy ra lợi nhuận cả kỳ.`,
    }
  }
  return {
    headlineValue: 'Chưa xác định',
    caption: dashboard.incompleteCruiseCount > 0
      ? `${dashboard.incompleteCruiseCount} chuyến chưa đủ chi phí đã xác minh`
      : 'Chưa có chuyến đủ dữ liệu thực tế trong kỳ',
    isComplete: false,
    caveat: dashboard.incompleteCruiseCount > 0
      ? `Cả ${dashboard.incompleteCruiseCount} chuyến trong kỳ chưa hoàn thành hoặc chưa xác minh đủ chi phí thực tế.`
      : null,
  }
}

export function describeReconciliationScope(page: FinanceReconciliationsPage): {
  scopeLabel: string
  ignoredNote: string | null
} {
  const isCruiseScoped = page.appliedScope === 'CRUISE_SCOPED_BY_RECONCILIATION_CREATED_AT'
  const scopeLabel = isCruiseScoped
    ? 'Theo ngày tạo hồ sơ đối soát · Chỉ trong chuyến đã chọn'
    : 'Theo ngày tạo hồ sơ đối soát · Phạm vi toàn hệ thống'

  const ignoredLabels = page.ignoredFilters.map(f => {
    if (f === 'shipId') return 'lọc tàu'
    if (f === 'status') return 'lọc trạng thái chuyến'
    if (f === 'dateBasis') return 'mốc ngày doanh thu'
    return f
  })
  const ignoredNote = isCruiseScoped
    ? ignoredLabels.length > 0
      ? `Đang lọc riêng các hồ sơ đối soát gắn với chuyến đã chọn theo ngày phát sinh đối soát (bộ lọc cấp tổng quan: ${ignoredLabels.join(', ')} không áp dụng lại).`
      : 'Đang lọc riêng các hồ sơ đối soát gắn với chuyến đã chọn theo ngày phát sinh đối soát.'
    : ignoredLabels.length > 0
      ? `Các bộ lọc ${ignoredLabels.join(', ')} không áp dụng cho số liệu đối soát tiền về (không gán khoản chưa xác định cho tàu đang lọc).`
      : 'Số liệu đối soát luôn tính theo ngày tạo hồ sơ đối soát, không áp dụng lọc tàu, trạng thái chuyến hay mốc ngày doanh thu.'

  return { scopeLabel, ignoredNote }
}

export function detectReconciliationDrift(
  dashboardMetricVnd: number,
  drilldownTotalContributionVnd: number,
): boolean {
  return dashboardMetricVnd !== drilldownTotalContributionVnd
}

// --- 3. CRUISE_MANAGER ---

export function prioritizeCruiseManagerItems(cruises: readonly CruiseManagerItem[]): {
  returnedDrafts: readonly CruiseManagerItem[]
  incompleteDrafts: readonly CruiseManagerItem[]
  submitted: readonly CruiseManagerItem[]
  activeAndPast: readonly CruiseManagerItem[]
} {
  const byDepAsc = (a: CruiseManagerItem, b: CruiseManagerItem) =>
    (parseInstantMs(a.departureAt) ?? 0) - (parseInstantMs(b.departureAt) ?? 0)

  const returnedDrafts: CruiseManagerItem[] = []
  const incompleteDrafts: CruiseManagerItem[] = []
  const submitted: CruiseManagerItem[] = []
  const activeAndPast: CruiseManagerItem[] = []

  for (const c of cruises) {
    if (c.status === 'DRAFT' && c.latestReviewDecision === 'RETURNED') {
      returnedDrafts.push(c)
    } else if (c.status === 'DRAFT') {
      incompleteDrafts.push(c)
    } else if (c.status === 'PENDING_APPROVAL') {
      submitted.push(c)
    } else {
      activeAndPast.push(c)
    }
  }

  returnedDrafts.sort(byDepAsc)
  incompleteDrafts.sort((a, b) => b.blockerCount - a.blockerCount || byDepAsc(a, b))
  submitted.sort(byDepAsc)
  activeAndPast.sort(byDepAsc)

  return { returnedDrafts, incompleteDrafts, submitted, activeAndPast }
}

// --- 4. ACTIVITY_SERVICE_MANAGER ---

export function partitionAsmCruises(items: readonly CruiseSummaryItem[]): {
  operating: readonly CruiseSummaryItem[]
  preparing: readonly CruiseSummaryItem[]
  finished: readonly CruiseSummaryItem[]
} {
  const operating: CruiseSummaryItem[] = []
  const preparing: CruiseSummaryItem[] = []
  const finished: CruiseSummaryItem[] = []

  for (const c of items) {
    if (c.status === 'IN_PROGRESS') operating.push(c)
    else if (c.status === 'DRAFT' || c.status === 'PENDING_APPROVAL' || c.status === 'APPROVED') preparing.push(c)
    else finished.push(c)
  }
  return { operating, preparing, finished }
}

// --- 5. SHIP_MANAGER ---

export function prioritizeShipManagerShips(ships: readonly ShipManagerShipItem[]): readonly ShipManagerShipItem[] {
  return [...ships].sort((a, b) => {
    const scoreA = a.pendingInspections * 100 + a.scheduledMaintenanceCount * 20 + a.resourceBlockers.length * 10
    const scoreB = b.pendingInspections * 100 + b.scheduledMaintenanceCount * 20 + b.resourceBlockers.length * 10
    if (scoreB !== scoreA) return scoreB - scoreA
    return a.name.localeCompare(b.name, 'vi')
  })
}

/**
 * Computes Ship Manager POS operational denominator strictly as ACTIVE + INACTIVE.
 * NEVER includes retiredPosCount in "đang khai thác" denominator.
 */
export function computeShipOperatingPosStats(ship: Pick<ShipManagerShipItem, 'posDeviceCount' | 'inactivePosCount' | 'retiredPosCount'>): {
  activePos: number
  inactivePos: number
  retiredPos: number
  operatingDenominator: number
} {
  return {
    activePos: ship.posDeviceCount,
    inactivePos: ship.inactivePosCount,
    retiredPos: ship.retiredPosCount,
    operatingDenominator: ship.posDeviceCount + ship.inactivePosCount,
  }
}

// --- 6. STAFF_MANAGER ---

export type StaffCruisePhaseGroup = 'IN_PROGRESS' | 'PRE_DEPARTURE' | 'POST_TRIP'

export function getStaffCruisePhaseGroup(status: string): StaffCruisePhaseGroup {
  if (status === 'IN_PROGRESS') return 'IN_PROGRESS'
  if (status === 'COMPLETED' || status === 'CANCELLED') return 'POST_TRIP'
  return 'PRE_DEPARTURE'
}

export function selectDefaultStaffCruise(cruises: readonly StaffManagerCruiseItem[]): StaffManagerCruiseItem | null {
  return cruises.find(c => c.status === 'IN_PROGRESS')
    ?? cruises.find(c => c.openOfflineReviews > 0)
    ?? cruises.find(c => c.status === 'APPROVED')
    ?? cruises[0]
    ?? null
}

// --- 7. SUPPLIER ---

export type DateRangePresetOption<TId extends string = string> = {
  readonly id: TId
  readonly from: string
  readonly to: string
}

/**
 * Resolves at most ONE active date preset ID even when two presets produce identical dates
 * (e.g., on day 30 of a month when "30 ngày" equals "Tháng này", or day 7 when "7 ngày" equals "Tháng này").
 */
export function resolveActiveDatePresetId<TId extends string>(
  presets: readonly DateRangePresetOption<TId>[],
  from: string,
  to: string,
  preferredId: TId | null,
): TId | null {
  const matches = presets.filter(p => p.from === from && p.to === to)
  if (matches.length === 0) return null
  if (preferredId !== null) {
    const preferred = matches.find(p => p.id === preferredId)
    if (preferred) return preferred.id
  }
  return matches[0].id
}

export function prioritizeSupplierObligations(
  grains: readonly SupplierObligationGrain[],
): readonly SupplierObligationGrain[] {
  const rank = (status: string) => {
    switch (status) {
      case 'FINALIZED_UNPAID':
        return 0
      case 'FINALIZED_PARTIALLY_PAID':
        return 1
      case 'SETTLEMENT_READY_FOR_REVIEW':
        return 2
      case 'SETTLEMENT_DRAFT':
        return 3
      case 'ELIGIBLE_UNSETTLED':
        return 4
      case 'REVIEW_BLOCKED':
        return 5
      case 'AWAITING_SYNC':
        return 6
      case 'IN_PROGRESS_COMMITMENT':
        return 7
      case 'PLANNED_COMMITMENT':
        return 8
      case 'FINALIZED_PAID':
        return 9
      case 'ZERO_OBLIGATION':
      case 'NO_OBLIGATION':
        return 10
      default:
        return 11
    }
  }
  return [...grains].sort(
    (a, b) =>
      rank(a.obligationStatus) - rank(b.obligationStatus)
      || b.outstandingFinalizedVnd - a.outstandingFinalizedVnd
      || b.totalOpenObligationVnd - a.totalOpenObligationVnd
      || a.cruiseCode.localeCompare(b.cruiseCode),
  )
}

export function prioritizeSupplierCruises(analytics: SupplierAnalyticsDashboard): {
  servingSchedule: readonly SupplierCruiseSummary[]
  settlementItems: readonly SupplierCruiseSummary[]
} {
  const rank = (status: string) => {
    if (status === 'IN_PROGRESS') return 0
    if (status === 'APPROVED') return 1
    if (status === 'PENDING_APPROVAL' || status === 'DRAFT') return 2
    if (status === 'COMPLETED') return 3
    return 4
  }
  const servingSchedule = [...analytics.cruiseBreakdown].sort((a, b) => rank(a.cruiseStatus) - rank(b.cruiseStatus))
  const settlementItems = [...analytics.cruiseBreakdown].filter(c => c.payableVnd > 0 || c.grossVnd > 0)
  return { servingSchedule, settlementItems }
}

// --- 8. ADMIN ---

export type AdminAttentionCounts = {
  activeCount: number
  pendingCount: number
  disabledCount: number
  otherStatusCount: number
}

export function extractAdminAttentionCounts(dashboard: AdminDashboardView): AdminAttentionCounts {
  const activeCount = dashboard.accountsByStatus.ACTIVE ?? 0
  const pendingCount = dashboard.accountsByStatus.PENDING ?? 0
  const disabledCount = dashboard.accountsByStatus.DISABLED ?? 0
  let otherStatusCount = 0
  for (const [k, v] of Object.entries(dashboard.accountsByStatus)) {
    if (k !== 'ACTIVE' && k !== 'PENDING' && k !== 'DISABLED') {
      otherStatusCount += v
    }
  }
  return { activeCount, pendingCount, disabledCount, otherStatusCount }
}

// --- Chart Data Builders (pure, fail-closed, never fabricate missing data) ---

export type OperationsStatusSegment = {
  status: string
  count: number
  percent: number
}

const OPS_STATUS_ORDER = ['IN_PROGRESS', 'APPROVED', 'PENDING_APPROVAL', 'DRAFT', 'COMPLETED', 'CANCELLED'] as const

export function buildOperationsStatusBreakdown(cruises: readonly OperationsCruiseItem[]): readonly OperationsStatusSegment[] {
  const total = cruises.length
  if (total === 0) return []
  const counts = new Map<string, number>()
  for (const c of cruises) {
    counts.set(c.status, (counts.get(c.status) ?? 0) + 1)
  }
  const ordered: OperationsStatusSegment[] = []
  for (const st of OPS_STATUS_ORDER) {
    const count = counts.get(st) ?? 0
    if (count > 0) {
      ordered.push({ status: st, count, percent: (count / total) * 100 })
      counts.delete(st)
    }
  }
  for (const [st, count] of counts.entries()) {
    if (count > 0) {
      ordered.push({ status: st, count, percent: (count / total) * 100 })
    }
  }
  return ordered
}

export type CruiseOccupancyDatum = {
  cruiseId: string
  code: string
  title: string
  shipCode: string
  status: string
  confirmedPassengers: number
  maxPassengers: number
  occupancyPercent: number | null
}

export function buildCruiseOccupancyMetrics(
  cruises: readonly CruiseManagerItem[],
): readonly CruiseOccupancyDatum[] {
  return cruises.map(c => ({
    cruiseId: c.cruiseId,
    code: c.code,
    title: c.title,
    shipCode: c.shipCode,
    status: c.status,
    confirmedPassengers: c.confirmedPassengers,
    maxPassengers: c.maxPassengers,
    occupancyPercent: c.maxPassengers > 0
      ? Math.round((c.confirmedPassengers / c.maxPassengers) * 1000) / 10
      : null,
  }))
}

export type ShipFleetResourceTotals = {
  activeCabins: number
  inactiveCabins: number
  totalCabins: number
  activeAreas: number
  inactiveAreas: number
  activePos: number
  inactivePos: number
  retiredPos: number
  operatingPosDenominator: number
}

export function buildShipFleetResourceTotals(ships: readonly ShipManagerShipItem[]): ShipFleetResourceTotals {
  let activeCabins = 0
  let inactiveCabins = 0
  let activeAreas = 0
  let inactiveAreas = 0
  let activePos = 0
  let inactivePos = 0
  let retiredPos = 0
  for (const s of ships) {
    activeCabins += s.activeCabins
    inactiveCabins += s.inactiveCabins
    activeAreas += s.activeAreas
    inactiveAreas += s.inactiveAreas
    activePos += s.posDeviceCount
    inactivePos += s.inactivePosCount
    retiredPos += s.retiredPosCount
  }
  return {
    activeCabins,
    inactiveCabins,
    totalCabins: activeCabins + inactiveCabins,
    activeAreas,
    inactiveAreas,
    activePos,
    inactivePos,
    retiredPos,
    operatingPosDenominator: activePos + inactivePos,
  }
}

export type FinanceWaterfallStep = {
  id: string
  label: string
  kind: 'increase' | 'decrease' | 'subtotal' | 'total'
  deltaVnd: number
  startVnd: number
  endVnd: number
}

export type FinanceWaterfallResult =
  | {
      eligible: true
      steps: readonly FinanceWaterfallStep[]
    }
  | {
      eligible: false
      reason: string
      completeCruiseCount: number
      incompleteCruiseCount: number
      completedSubtotalVnd: number | null
    }

/**
 * Builds an exact verified-data Finance Waterfall bridge ONLY when every cruise in the
 * filtered period is complete and has verified actual costs (`realizedProfitVnd !== null`
 * and `incompleteCruiseCount === 0`). NEVER coerces missing/unverified costs to 0.
 */
export function buildFinanceWaterfallSteps(data: FinanceDashboardView): FinanceWaterfallResult {
  if (data.revenueByCruise.length === 0) {
    return {
      eligible: false,
      reason: 'Chưa có chuyến phát sinh trong kỳ lọc để lập biểu đồ thác nước lợi nhuận.',
      completeCruiseCount: data.completeCruiseCount,
      incompleteCruiseCount: data.incompleteCruiseCount,
      completedSubtotalVnd: data.completedRealizedProfitSubtotalVnd,
    }
  }
  if (
    data.realizedProfitVnd === null
    || data.incompleteCruiseCount > 0
    || data.verifiedManagementCostVnd === null
    || data.verifiedOperatingCostVnd === null
  ) {
    const total = data.completeCruiseCount + data.incompleteCruiseCount
    return {
      eligible: false,
      reason: `Chưa vẽ biểu đồ thác nước lợi nhuận cả kỳ vì còn ${Math.max(data.incompleteCruiseCount, 1)}/${Math.max(total, 1)} chuyến chưa hoàn thành hoặc chưa xác minh đủ chi phí thực tế (không quy đổi chi phí thiếu về 0).`,
      completeCruiseCount: data.completeCruiseCount,
      incompleteCruiseCount: data.incompleteCruiseCount,
      completedSubtotalVnd: data.completedRealizedProfitSubtotalVnd,
    }
  }
  if (data.companyRevenueVnd !== data.roomRevenueVnd + data.companyCommissionVnd
    || data.realizedProfitVnd !== data.companyRevenueVnd - data.verifiedManagementCostVnd - data.verifiedOperatingCostVnd) {
    return {
      eligible: false,
      reason: 'Tổng doanh thu hoặc lợi nhuận chưa khớp với các khoản thành phần. Cần đối chiếu trước khi vẽ biểu đồ.',
      completeCruiseCount: data.completeCruiseCount,
      incompleteCruiseCount: data.incompleteCruiseCount,
      completedSubtotalVnd: null,
    }
  }

  const steps: FinanceWaterfallStep[] = []
  let cursor = 0

  const addPositive = (id: string, label: string, amount: number) => {
    const start = cursor
    cursor += amount
    steps.push({ id, label, kind: 'increase', deltaVnd: amount, startVnd: start, endVnd: cursor })
  }
  const addCost = (id: string, label: string, amount: number) => {
    const start = cursor
    cursor -= amount
    steps.push({ id, label, kind: 'decrease', deltaVnd: amount === 0 ? 0 : -amount, startVnd: start, endVnd: cursor })
  }

  addPositive('room', 'Doanh thu phòng', data.roomRevenueVnd)
  addPositive('commission', 'Hoa hồng gói', data.companyCommissionVnd)
  const revSubtotal = data.companyRevenueVnd
  steps.push({ id: 'company-rev', label: 'Doanh thu công ty', kind: 'subtotal', deltaVnd: revSubtotal, startVnd: 0, endVnd: revSubtotal })

  addCost('mgmt-cost', 'CP quản lý', data.verifiedManagementCostVnd)
  addCost('ops-cost', 'CP vận hành', data.verifiedOperatingCostVnd)

  steps.push({
    id: 'realized-profit',
    label: 'Lợi nhuận thực tế',
    kind: 'total',
    deltaVnd: data.realizedProfitVnd,
    startVnd: 0,
    endVnd: data.realizedProfitVnd,
  })

  return { eligible: true, steps }
}
