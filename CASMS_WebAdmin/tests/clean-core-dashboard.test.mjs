import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { validateCleanCoreRelativePath } from '../src/shared/api/clean-core-client.ts'
import {
  CLEAN_CORE_ROLE_ALLOWED_PATHS,
  CLEAN_CORE_ROLE_HOME,
  WEBADMIN_CLEAN_CORE_ROLES,
} from '../src/shared/api/clean-core-roles.ts'
import {
  buildCleanCoreBreadcrumbs,
  getCleanCoreNavGroups,
} from '../src/features/auth/clean-core/clean-core-nav.ts'
import { safeCleanCoreStaffReturnTo } from '../src/features/auth/clean-core/clean-core-iam.ts'
import { clearCleanCoreSession, setCleanCoreAccessToken } from '../src/shared/api/clean-core-session.ts'
import { CleanCoreApiError } from '../src/shared/api/clean-core-errors.ts'
import {
  aggregateAdminCatalogHealth,
  aggregateAsmSupplierSummary,
  aggregateFinanceActionSummary,
  aggregateOpsWeatherAlertsSummary,
  aggregateSupplierShoreSummary,
  collectBoundedDashboardPages,
} from '../src/features/dashboard-clean-core/dashboard-summary-logic.ts'
import {
  decodeAdminDashboard,
  decodeCruiseManagerDashboard,
  decodeFinanceDashboard,
  decodeFinanceReconciliationsPage,
  decodeOperationsDashboard,
  decodeShipManagerDashboard,
  decodeStaffManagerDashboard,
  decodeSupplierAnalyticsDashboard,
  getFinanceDashboard,
  getFinanceReconciliations,
  getOperationsDashboard,
  listCruiseOfflineReviews,
  listCruiseSummaries,
  listCruiseUsageMetrics,
} from '../src/features/dashboard-clean-core/dashboard-api.ts'
import {
  buildCruiseOccupancyMetrics,
  buildFinanceProfitSummary,
  buildFinanceWaterfallSteps,
  buildOperationsStatusBreakdown,
  buildShipFleetResourceTotals,
  buildShipScheduleLanes,
  classifyOperationsWorkItems,
  clipIntervalToWindow,
  computeShipOperatingPosStats,
  computeVnScheduleWindow,
  describeReconciliationScope,
  detectOperationsReadinessDiscrepancy,
  detectReconciliationDrift,
  extractAdminAttentionCounts,
  isScheduleWindowOverlapConfirmed,
  prioritizeCruiseManagerItems,
  prioritizeShipManagerShips,
  selectDefaultStaffCruise,
  isActiveActivityImpactWarning,
  partitionAsmCruises,
  windowCoversNext24Hours,
} from '../src/features/dashboard-clean-core/dashboard-logic.ts'
import { decodeOperationalTimeline } from '../src/features/planning-clean-core/trip-operations-api.ts'
import { formatAsOfLabel, formatFinanceDateBasisLabel, formatVnd, reportStartYmd } from '../src/features/dashboard-clean-core/dashboard-format.ts'

const CID_1 = '11111111-1111-4111-8111-111111111111'
const CID_2 = '22222222-2222-4222-8222-222222222222'
const SHIP_1 = '33333333-3333-4333-8333-333333333333'
const REC_1 = '44444444-4444-4444-8444-444444444444'
const REC_2 = '55555555-5555-4555-8555-555555555555'
const REC_3 = '66666666-6666-4666-8666-666666666666'
const EVT_1 = '77777777-7777-4777-8777-777777777777'
const SUP_1 = '88888888-8888-4888-8888-888888888888'

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

const META_OVERLAP = {
  dateBasis: 'SCHEDULE_WINDOW_OVERLAP',
  from: '2026-12-26T17:00:00Z',
  to: '2026-12-27T17:00:00Z',
  timezone: 'Asia/Ho_Chi_Minh',
  currency: 'VND',
  asOf: '2026-12-27T01:30:00Z',
  dataCompleteness: 'COMPLETE',
  metricSemantics: 'OVERLAPPING_SCHEDULE_WINDOW',
}

test('DASH-01: All 8 WebAdmin roles default to /overview, keep Tổng quan first in nav, and preserve business routes', () => {
  for (const role of WEBADMIN_CLEAN_CORE_ROLES) {
    assert.equal(CLEAN_CORE_ROLE_HOME[role], '/overview')
    assert.ok(CLEAN_CORE_ROLE_ALLOWED_PATHS[role].includes('/overview'))
    const groups = getCleanCoreNavGroups(role)
    assert.equal(groups[0].items[0].to, '/overview')
    assert.equal(groups[0].items[0].label, 'Tổng quan')

    const crumbs = buildCleanCoreBreadcrumbs({
      pathname: '/overview',
      role,
      navGroups: groups,
      isAllowed: true,
    })
    assert.deepEqual(crumbs, [{ label: 'Tổng quan' }])
  }

  // Old business destinations remain valid returnTo targets
  assert.equal(safeCleanCoreStaffReturnTo('/staff', 'STAFF_MANAGER'), '/staff')
  assert.equal(safeCleanCoreStaffReturnTo('/finance/contracts', 'FINANCE_OFFICER'), '/finance/contracts')
  assert.equal(safeCleanCoreStaffReturnTo('/cm/cruises', 'CRUISE_MANAGER'), '/cm/cruises')
  assert.equal(safeCleanCoreStaffReturnTo('/ops/cruises', 'OPERATIONS_MANAGER'), '/ops/cruises')
  assert.equal(safeCleanCoreStaffReturnTo('/supplier/offerings', 'SUPPLIER'), '/supplier/offerings')
  // Cross-role, external, sensitive params, or returnTo loops fall back safely to /overview
  assert.equal(safeCleanCoreStaffReturnTo('/finance/contracts', 'STAFF_MANAGER'), '/overview')
  assert.equal(safeCleanCoreStaffReturnTo('https://attacker.invalid/overview', 'ADMIN'), '/overview')
  assert.equal(safeCleanCoreStaffReturnTo('/overview?token=leak', 'ADMIN'), '/overview')
  assert.equal(safeCleanCoreStaffReturnTo('/overview?returnTo=/admin/users', 'ADMIN'), '/overview')
})

test('DASH-02: Allowlist admits exact new dashboard paths and rejects malformed/wildcard paths', () => {
  assert.equal(validateCleanCoreRelativePath('/cruises/summary'), '/cruises/summary')
  assert.equal(validateCleanCoreRelativePath('/internal/finance/dashboard'), '/internal/finance/dashboard')
  assert.equal(validateCleanCoreRelativePath('/internal/finance/reconciliations'), '/internal/finance/reconciliations')
  assert.equal(validateCleanCoreRelativePath(`/cruises/${CID_1}/usage-metrics`), `/cruises/${CID_1}/usage-metrics`)
  assert.equal(validateCleanCoreRelativePath(`/cruises/${CID_1}/offline-reviews`), `/cruises/${CID_1}/offline-reviews`)

  assert.throws(() => validateCleanCoreRelativePath('/cruises/not-a-uuid/usage-metrics'))
  assert.throws(() => validateCleanCoreRelativePath('/cruises/not-a-uuid/offline-reviews'))
  assert.throws(() => validateCleanCoreRelativePath('/internal/finance/dashboard?from=2026-12-01'))
  assert.throws(() => validateCleanCoreRelativePath('/api/dashboards/operations'))
})

test('DASH-03: Operations Manager Vietnam schedule window, overnight clipping, 24h guard & readiness discrepancy', async () => {
  // Dec 27, 2026 VN = [2026-12-26T17:00:00.000Z, 2026-12-27T17:00:00.000Z)
  const dayWin = computeVnScheduleWindow('2026-12-27', 1)
  assert.equal(dayWin.windowFromIso, '2026-12-26T17:00:00.000Z')
  assert.equal(dayWin.windowToExclusiveIso, '2026-12-27T17:00:00.000Z')
  assert.equal(dayWin.daysYmd.length, 1)

  // Overnight voyage Dec 26 09:00 VN -> Dec 28 11:00 VN overlaps Dec 27 window exactly once with both ends cut
  const overnightDep = '2026-12-26T02:00:00Z'
  const overnightRet = '2026-12-28T04:00:00Z'
  const clip = clipIntervalToWindow(overnightDep, overnightRet, dayWin.windowFromMs, dayWin.windowToExclusiveMs)
  assert.equal(clip.overlaps, true)
  assert.equal(clip.leftCut, true)
  assert.equal(clip.rightCut, true)
  assert.equal(clip.leftPct, 0)
  assert.equal(clip.widthPct, 100)

  // Boundary at 00:00 VN (17:00Z): voyage ending right at 17:00Z does NOT overlap Dec 27
  const endsAtMidnight = clipIntervalToWindow('2026-12-25T17:00:00Z', '2026-12-26T17:00:00Z', dayWin.windowFromMs, dayWin.windowToExclusiveMs)
  assert.equal(endsAtMidnight.overlaps, false)

  // 24h coverage check: 1-day window at 08:30 VN does NOT cover full next 24 hours; 7-day window DOES
  const now0830Vn = Date.parse('2026-12-27T01:30:00Z')
  assert.equal(windowCoversNext24Hours(dayWin.windowFromMs, dayWin.windowToExclusiveMs, now0830Vn), false)
  const weekWin = computeVnScheduleWindow('2026-12-27', 7)
  assert.equal(windowCoversNext24Hours(weekWin.windowFromMs, weekWin.windowToExclusiveMs, now0830Vn), true)

  // Mixing from/to with windowFrom/windowToExclusive rejected fail-closed
  setCleanCoreAccessToken('ops-tok')
  await assert.rejects(
    () => getOperationsDashboard({ from: '2026-12-27', windowFrom: dayWin.windowFromIso, windowToExclusive: dayWin.windowToExclusiveIso }),
    err => err instanceof CleanCoreApiError && err.code === 'OPS_MIXED_TIME_PARAMS',
  )

  const opsItem = {
    cruiseId: CID_1,
    code: 'OV-261',
    status: 'APPROVED',
    saleControl: 'OPEN',
    departureAt: overnightDep,
    returnAt: overnightRet,
    inspectionStatus: 'PENDING',
    hasAsm: true,
    hasStaffManager: true,
    openOfflineReviews: 0,
    title: 'Hạ Long – Cát Bà',
    shipId: SHIP_1,
    shipCode: 'HV-03',
    planningOwnerId: null,
    blockerCount: 1,
    blockerCategories: ['INSPECTION'],
    latestReviewDecision: 'APPROVED',
    latestReviewAt: '2026-12-25T05:00:00Z',
    shipName: 'Hải Vân',
    planningOwnerName: 'cm_leha',
    asmUserId: null,
    asmName: null,
    staffManagerUserId: null,
    staffManagerName: null,
    saleOpenAt: '2026-12-20T00:00:00Z',
    saleCloseAt: '2026-12-27T11:00:00Z',
    saleState: 'OPEN',
    sellable: true,
    transactionReady: false,
    transactionNotReadyReason: 'NO_AVAILABLE_CABIN_OR_CAPACITY',
  }

  // Deduplication keeps overnight voyage once even if passed twice
  const lanes = buildShipScheduleLanes([opsItem, opsItem], dayWin.windowFromMs, dayWin.windowToExclusiveMs)
  assert.equal(lanes.length, 1)
  assert.equal(lanes[0].cruises.length, 1)

  const work = classifyOperationsWorkItems([opsItem], now0830Vn)
  assert.equal(work.actionable.length, 1)
  assert.equal(work.actionable[0].kind, 'OPEN_SALE_NOT_READY')
  assert.equal(work.coordination.some(i => i.kind === 'INSPECTION_BLOCKER'), true)

  // Discrepancy between lightweight dashboard and authoritative detail readiness
  const diff = detectOperationsReadinessDiscrepancy(opsItem, { sellable: false, transactionReady: false, saleState: 'OPEN' })
  assert.equal(diff.hasDiscrepancy, true)
  assert.match(diff.summaryMessage ?? '', /Cần kiểm tra lại/)

  // Meta confirmation check
  assert.equal(isScheduleWindowOverlapConfirmed(META_OVERLAP), true)
  assert.equal(isScheduleWindowOverlapConfirmed({ ...META_OVERLAP, dateBasis: 'PLANNED_DEPARTURE' }), false)
  assert.equal(formatAsOfLabel(null), 'Chưa có mốc cập nhật từ hệ thống')

  // Reject missing boolean instead of coercing to false
  assert.throws(
    () => decodeOperationsDashboard({
      meta: META_OVERLAP,
      approvalQueueCount: 0,
      openSaleCount: 1,
      inProgressCount: 0,
      completedCount: 0,
      totalOpenOfflineReviews: 0,
      sellableTransactionReadyCount: 0,
      openSaleNotTransactionReadyCount: 1,
      cruises: [{ ...opsItem, transactionReady: undefined }],
    }),
    err => err instanceof CleanCoreApiError && err.code === 'INVALID_OPS_TX_READY',
  )
  clearCleanCoreSession()
})

test('DASH-04: Finance reconciliation size=1 pagination (2.5M unallocated, 500k excess, 400k underpaid), partial profit & scope', async () => {
  setCleanCoreAccessToken('fin-tok')
  try {
    const finPayload = {
      meta: { ...META_OVERLAP, dateBasis: 'PLANNED_DEPARTURE' },
      confirmedBookings: 10,
      paidPassengers: 22,
      soldCabins: 11,
      verifiedReceiptsVnd: 440_000_000,
      unmatchedReceiptsVnd: 2_000_000,
      roomRevenueVnd: 240_000_000,
      packageGrossVnd: 200_000_000,
      companyCommissionVnd: 19_000_000,
      companyRevenueVnd: 259_000_000,
      commercialSupplierPayableVnd: 181_000_000,
      crewSupplierPayableVnd: 24_000_000,
      estimatedManagementCostVnd: 20_000_000,
      estimatedOperatingCostVnd: 130_000_000,
      verifiedManagementCostVnd: null,
      verifiedOperatingCostVnd: null,
      realizedProfitVnd: null,
      revenueByCabinType: [],
      commissionBySupplier: [],
      revenueByCruise: [],
      reconciliationCounts: { UNMATCHED: 1, OVERPAID: 1, UNDERPAID: 1 },
      settlementStatusCounts: { DRAFT: 1 },
      confirmedBookingValueVnd: 440_000_000,
      matchedReceiptsVnd: 440_000_000,
      unallocatedReceiptsVnd: 2_500_000,
      underpaidAmountVnd: 400_000,
      overpaymentExcessVnd: 500_000,
      completeCruiseCount: 2,
      incompleteCruiseCount: 1,
      completedRealizedProfitSubtotalVnd: 56_000_000,
    }
    const dash = decodeFinanceDashboard(finPayload)
    assert.equal(dash.realizedProfitVnd, null)
    assert.equal(dash.unallocatedReceiptsVnd, 2_500_000)
    assert.equal(dash.overpaymentExcessVnd, 500_000)
    assert.equal(dash.underpaidAmountVnd, 400_000)
    assert.equal(formatVnd(null), 'Chưa xác định')
    assert.equal(formatVnd(0), '0\u00A0₫')

    const profitSummary = buildFinanceProfitSummary(dash)
    assert.equal(profitSummary.isComplete, false)
    assert.match(profitSummary.caption, /Lợi nhuận 2 chuyến đã đủ dữ liệu/)
    assert.match(profitSummary.caption, /1 chuyến chưa đủ dữ liệu/)

    // Reconciliation drilldown with size=1 across the 3 metrics:
    // Record 1: UNMATCHED received 2,000,000 -> contribution 2,000,000
    // Record 2: OVERPAID received 1,500,000 expected 1,000,000 -> contribution 500,000
    // Record 3: UNDERPAID received 600,000 expected 1,000,000 -> contribution 400,000
    let seenUrl = ''
    const unallocPage = await getFinanceReconciliations({
      metric: 'unallocatedReceiptsVnd',
      shipId: SHIP_1,
      status: 'COMPLETED',
      dateBasis: 'PLANNED_DEPARTURE',
      page: 0,
      size: 1,
      fetchImpl: async url => {
        seenUrl = String(url)
        return jsonResponse({
          meta: { ...META_OVERLAP, dateBasis: 'RECONCILIATION_CREATED_AT' },
          metric: 'unallocatedReceiptsVnd',
          appliedScope: 'SYSTEM_WIDE_BY_RECONCILIATION_CREATED_AT',
          appliedFilters: [],
          ignoredFilters: ['shipId', 'status', 'dateBasis'],
          totalElements: 2,
          totalContributionVnd: 2_500_000,
          page: 0,
          size: 1,
          items: [{
            reconciliationId: REC_1,
            providerEventId: EVT_1,
            providerEventExternalId: 'BANK-001',
            createdAt: '2026-12-26T04:00:00Z',
            exceptionType: 'UNMATCHED',
            status: 'OPEN',
            receivedAmountVnd: 2_000_000,
            expectedAmountVnd: null,
            contributionVnd: 2_000_000,
            refundRequired: false,
            bookingId: null,
            bookingCode: null,
            cruiseId: null,
            cruiseCode: null,
            shipId: null,
            shipName: null,
            resolutionNote: null,
            resolvedAt: null,
          }],
        })
      },
    })
    assert.match(seenUrl, /metric=unallocatedReceiptsVnd/)
    assert.match(seenUrl, /size=1/)
    assert.equal(unallocPage.totalContributionVnd, 2_500_000)
    assert.equal(unallocPage.items.length, 1)

    const scopeInfo = describeReconciliationScope(unallocPage)
    assert.match(scopeInfo.scopeLabel, /toàn hệ thống/i)
    assert.match(scopeInfo.ignoredNote ?? '', /lọc tàu/)
    assert.equal(detectReconciliationDrift(dash.unallocatedReceiptsVnd, unallocPage.totalContributionVnd), false)
    assert.equal(detectReconciliationDrift(dash.unallocatedReceiptsVnd, 2_600_000), true)

    const excessPage = decodeFinanceReconciliationsPage({
      meta: { ...META_OVERLAP, dateBasis: 'RECONCILIATION_CREATED_AT' },
      metric: 'overpaymentExcessVnd',
      appliedScope: 'SYSTEM_WIDE_BY_RECONCILIATION_CREATED_AT',
      appliedFilters: [],
      ignoredFilters: ['shipId'],
      totalElements: 1,
      totalContributionVnd: 500_000,
      page: 0,
      size: 1,
      items: [{
        reconciliationId: REC_2,
        providerEventId: EVT_1,
        providerEventExternalId: 'BANK-002',
        createdAt: '2026-12-26T05:00:00Z',
        exceptionType: 'OVERPAID',
        status: 'OPEN',
        receivedAmountVnd: 1_500_000,
        expectedAmountVnd: 1_000_000,
        contributionVnd: 500_000,
        refundRequired: true,
        bookingId: CID_1,
        bookingCode: 'BK-002',
        cruiseId: CID_2,
        cruiseCode: 'OV-241',
        shipId: SHIP_1,
        shipName: 'Hải Vân',
        resolutionNote: null,
        resolvedAt: null,
      }],
    })
    assert.equal(excessPage.totalContributionVnd, 500_000)
    assert.equal(excessPage.items[0].contributionVnd, 500_000)
    assert.equal(excessPage.items[0].receivedAmountVnd, 1_500_000)

    const underpaidPage = decodeFinanceReconciliationsPage({
      meta: { ...META_OVERLAP, dateBasis: 'RECONCILIATION_CREATED_AT' },
      metric: 'underpaidAmountVnd',
      appliedScope: 'SYSTEM_WIDE_BY_RECONCILIATION_CREATED_AT',
      appliedFilters: [],
      ignoredFilters: [],
      totalElements: 1,
      totalContributionVnd: 400_000,
      page: 0,
      size: 1,
      items: [{
        reconciliationId: REC_3,
        providerEventId: EVT_1,
        providerEventExternalId: 'BANK-003',
        createdAt: '2026-12-26T06:00:00Z',
        exceptionType: 'UNDERPAID',
        status: 'OPEN',
        receivedAmountVnd: 600_000,
        expectedAmountVnd: 1_000_000,
        contributionVnd: 400_000,
        refundRequired: false,
        bookingId: CID_1,
        bookingCode: 'BK-003',
        cruiseId: CID_2,
        cruiseCode: 'OV-241',
        shipId: SHIP_1,
        shipName: 'Hải Vân',
        resolutionNote: null,
        resolvedAt: null,
      }],
    })
    assert.equal(underpaidPage.totalContributionVnd, 400_000)

    // Default dateBasis sent to BE is PLANNED_DEPARTURE
    let finUrl = ''
    await getFinanceDashboard({
      fetchImpl: async url => {
        finUrl = String(url)
        return jsonResponse(finPayload)
      },
    })
    assert.match(finUrl, /dateBasis=PLANNED_DEPARTURE/)
  } finally {
    clearCleanCoreSession()
  }
})

test('DASH-05: Remaining 6 WebAdmin role decoders & pure rules (CM, ASM, SHIP, STAFF, SUPPLIER, ADMIN)', async () => {
  // CRUISE_MANAGER: returned drafts prioritized above incomplete drafts
  const cm = decodeCruiseManagerDashboard({
    meta: { ...META_OVERLAP, dateBasis: 'PLANNED_DEPARTURE' },
    draftCount: 2,
    pendingApprovalCount: 1,
    approvedCount: 0,
    inProgressCount: 0,
    completedCount: 0,
    returnedCount: 1,
    openSaleCount: 0,
    upcomingDepartureCount: 2,
    cruises: [
      {
        cruiseId: CID_1,
        code: 'OV-102',
        title: 'Lan Hạ',
        status: 'DRAFT',
        departureAt: '2027-01-01T02:00:00Z',
        returnAt: '2027-01-03T04:00:00Z',
        estimatedCostVnd: 50_000_000,
        confirmedRoomRevenueVnd: 0,
        confirmedCommissionVnd: 0,
        saleControl: 'NOT_OPEN',
        saleOpenAt: null,
        saleCloseAt: null,
        shipId: SHIP_1,
        shipCode: 'HV-03',
        maxPassengers: 72,
        confirmedPassengers: 0,
        missingPricing: true,
        missingTeams: true,
        missingItinerary: false,
        blockerCount: 2,
        latestReviewDecision: null,
        latestReviewReason: null,
        estimatedRoomRevenueVnd: null,
      },
      {
        cruiseId: CID_2,
        code: 'OV-312',
        title: 'Bái Tử Long',
        status: 'DRAFT',
        departureAt: '2026-12-31T02:00:00Z',
        returnAt: '2027-01-02T04:00:00Z',
        estimatedCostVnd: 52_000_000,
        confirmedRoomRevenueVnd: 0,
        confirmedCommissionVnd: 0,
        saleControl: 'NOT_OPEN',
        saleOpenAt: null,
        saleCloseAt: null,
        shipId: SHIP_1,
        shipCode: 'HV-03',
        maxPassengers: 72,
        confirmedPassengers: 0,
        missingPricing: false,
        missingTeams: false,
        missingItinerary: false,
        blockerCount: 0,
        latestReviewDecision: 'RETURNED',
        latestReviewReason: 'Giờ kết thúc tham quan trễ 20 phút',
        estimatedRoomRevenueVnd: 90_000_000,
      },
    ],
  })
  const cmBuckets = prioritizeCruiseManagerItems(cm.cruises)
  assert.equal(cmBuckets.returnedDrafts.length, 1)
  assert.equal(cmBuckets.returnedDrafts[0].code, 'OV-312')
  assert.equal(cmBuckets.incompleteDrafts.length, 1)

  // SHIP_MANAGER: retired POS excluded from operating denominator
  const sh = decodeShipManagerDashboard({
    meta: { ...META_OVERLAP, dateBasis: 'AS_OF' },
    managedShipCount: 1,
    totalActiveCabins: 32,
    totalPosDevices: 6,
    pendingInspectionsCount: 1,
    ships: [{
      shipId: SHIP_1,
      code: 'LH-01',
      name: 'Lam Hải',
      status: 'ACTIVE',
      activeCabins: 32,
      posDeviceCount: 6,
      pendingInspections: 1,
      modelVersionId: CID_1,
      operatingCapacity: 68,
      binaryAssetAvailable: true,
      inactiveCabins: 2,
      cabinCountByType: { STD: 20, DLX: 14 },
      activeAreas: 8,
      inactiveAreas: 1,
      inactivePosCount: 1,
      retiredPosCount: 3,
      upcomingCruises: 2,
      scheduledMaintenanceCount: 1,
      resourceBlockers: ['PENDING_INSPECTIONS:1'],
    }],
  })
  const posStats = computeShipOperatingPosStats(sh.ships[0])
  assert.equal(posStats.activePos, 6)
  assert.equal(posStats.operatingDenominator, 7) // 6 active + 1 inactive; 3 retired NOT added!
  assert.equal(prioritizeShipManagerShips(sh.ships)[0].code, 'LH-01')

  // STAFF_MANAGER
  const st = decodeStaffManagerDashboard({
    meta: { ...META_OVERLAP, dateBasis: 'AS_OF' },
    assignedCruiseCount: 2,
    totalConfirmedPassengers: 48,
    totalCheckedInPassengers: 48,
    totalOpenOfflineReviews: 2,
    cruises: [
      {
        cruiseId: CID_1,
        code: 'OV-292',
        title: 'Sắp đi',
        status: 'APPROVED',
        confirmedPassengers: 0,
        checkedInPassengers: 0,
        notCheckedInPassengers: 0,
        validUsageEvents: 0,
        attendanceEvents: 0,
        openOfflineReviews: 0,
      },
      {
        cruiseId: CID_2,
        code: 'OV-261',
        title: 'Đang chạy',
        status: 'IN_PROGRESS',
        confirmedPassengers: 48,
        checkedInPassengers: 48,
        notCheckedInPassengers: 0,
        validUsageEvents: 82,
        attendanceEvents: 26,
        openOfflineReviews: 2,
      },
    ],
  })
  assert.equal(selectDefaultStaffCruise(st.cruises)?.code, 'OV-261')

  // SUPPLIER
  const su = decodeSupplierAnalyticsDashboard({
    meta: { ...META_OVERLAP, dateBasis: 'PLANNED_DEPARTURE' },
    supplierId: SUP_1,
    supplierName: 'Biển Đông',
    supplierKind: 'SERVICE_ACTIVITY',
    activeOfferings: 2,
    activeMenus: 0,
    activeProducts: 0,
    activeContracts: 1,
    expiringContracts: 1,
    upcomingCruises: 1,
    inProgressCruises: 1,
    completedCruises: 1,
    distinctEligiblePassengers: 40,
    distinctServedPassengers: 12,
    utilizationPercent: 30,
    validUsageEvents: 14,
    totalProductQuantity: 14,
    avgQuantityPerServedPassenger: 1.2,
    distinctAttendedPassengers: 12,
    onboardAttendanceEvents: 0,
    onshoreAttendanceEvents: 12,
    commercialGrossVnd: 10_000_000,
    commercialCommissionVnd: 1_000_000,
    commercialPayableVnd: 9_000_000,
    crewRentalPayableVnd: 0,
    totalPayableVnd: 9_000_000,
    settledPaidVnd: 3_000_000,
    outstandingPayableVnd: 6_000_000,
    productBreakdown: [],
    cruiseBreakdown: [],
  })
  assert.equal(su.outstandingPayableVnd, 6_000_000)

  // ADMIN
  const ad = decodeAdminDashboard({
    meta: { ...META_OVERLAP, dateBasis: 'AS_OF' },
    totalAccounts: 129,
    accountsByRole: { ADMIN: 3, PASSENGER: 88 },
    accountsByStatus: { ACTIVE: 122, PENDING: 5, DISABLED: 2 },
    activeCruiseAssignments: 14,
    activeShipAssignments: 3,
    loginAuditStatus: 'AUTH_VERSION_TRACKED_NO_LOGIN_HISTORY_TABLE',
  })
  const att = extractAdminAttentionCounts(ad)
  assert.equal(att.pendingCount, 5)
  assert.equal(att.disabledCount, 2)
  assert.equal(ad.activeCruiseAssignments, 14)
  assert.equal(ad.activeShipAssignments, 3)

  // ASM & STAFF sub-endpoints query serialization
  setCleanCoreAccessToken('asm-tok')
  try {
    let summaryUrl = ''
    await listCruiseSummaries({
      q: 'Hạ Long',
      sort: 'ACTIONABLE',
      page: 1,
      size: 10,
      fetchImpl: async url => {
        summaryUrl = String(url)
        return jsonResponse({ items: [], total: 0, page: 1, size: 10 })
      },
    })
    assert.match(summaryUrl, /\/api\/cruises\/summary\?/)
    assert.match(summaryUrl, /sort=ACTIONABLE/)
    assert.match(summaryUrl, /page=1/)

    let umUrl = ''
    await listCruiseUsageMetrics({
      cruiseId: CID_1,
      fetchImpl: async url => {
        umUrl = String(url)
        return jsonResponse([])
      },
    })
    assert.equal(umUrl, `/api/cruises/${CID_1}/usage-metrics`)

    let orUrl = ''
    await listCruiseOfflineReviews({
      cruiseId: CID_1,
      status: 'NEEDS_REVIEW',
      fetchImpl: async url => {
        orUrl = String(url)
        return jsonResponse([])
      },
    })
    assert.equal(orUrl, `/api/cruises/${CID_1}/offline-reviews?status=NEEDS_REVIEW`)
  } finally {
    clearCleanCoreSession()
  }
})

test('DASH-06: Data visualization builders compute accurate status stacks, occupancy, ship totals & conditional Finance Waterfall', () => {
  // 1. Operations status stacked bar breakdown
  const statusSegs = buildOperationsStatusBreakdown([
    { status: 'IN_PROGRESS' },
    { status: 'APPROVED' },
    { status: 'APPROVED' },
    { status: 'PENDING_APPROVAL' },
  ])
  assert.deepEqual(
    statusSegs.map(s => [s.status, s.count, s.percent]),
    [
      ['IN_PROGRESS', 1, 25],
      ['APPROVED', 2, 50],
      ['PENDING_APPROVAL', 1, 25],
    ],
  )

  // 2. Cruise occupancy preserves null when maxPassengers <= 0
  const occ = buildCruiseOccupancyMetrics([
    { cruiseId: CID_1, code: 'OV-261', title: 'A', shipCode: 'HV-03', status: 'IN_PROGRESS', confirmedPassengers: 48, maxPassengers: 72 },
    { cruiseId: CID_2, code: 'OV-999', title: 'B', shipCode: 'LH-01', status: 'DRAFT', confirmedPassengers: 0, maxPassengers: 0 },
  ])
  assert.equal(occ[0].occupancyPercent, 66.7)
  assert.equal(occ[1].occupancyPercent, null)

  // 3. Ship fleet resource totals keep retired POS outside operating denominator
  const shipTotals = buildShipFleetResourceTotals([
    { activeCabins: 32, inactiveCabins: 2, activeAreas: 8, inactiveAreas: 1, posDeviceCount: 6, inactivePosCount: 1, retiredPosCount: 2 },
    { activeCabins: 28, inactiveCabins: 0, activeAreas: 7, inactiveAreas: 0, posDeviceCount: 5, inactivePosCount: 0, retiredPosCount: 1 },
  ])
  assert.equal(shipTotals.totalCabins, 62)
  assert.equal(shipTotals.activePos, 11)
  assert.equal(shipTotals.operatingPosDenominator, 12)
  assert.equal(shipTotals.retiredPos, 3)

  // 4. Finance Waterfall defers honestly on incomplete period (never coerces missing costs to 0)
  const partialFin = decodeFinanceDashboard({
    meta: { ...META_OVERLAP, dateBasis: 'PLANNED_DEPARTURE' },
    confirmedBookings: 10, paidPassengers: 22, soldCabins: 11,
    verifiedReceiptsVnd: 200_000_000, unmatchedReceiptsVnd: 0,
    roomRevenueVnd: 150_000_000, packageGrossVnd: 50_000_000, companyCommissionVnd: 10_000_000,
    companyRevenueVnd: 160_000_000, commercialSupplierPayableVnd: 40_000_000, crewSupplierPayableVnd: 10_000_000,
    estimatedManagementCostVnd: 20_000_000, estimatedOperatingCostVnd: 80_000_000,
    verifiedManagementCostVnd: null, verifiedOperatingCostVnd: null, realizedProfitVnd: null,
    revenueByCabinType: [], commissionBySupplier: [],
    revenueByCruise: [{
      cruiseId: CID_1, cruiseCode: 'OV-241', status: 'COMPLETED', confirmedBookings: 10, paidPassengers: 22,
      roomRevenueVnd: 150_000_000, packageGrossVnd: 50_000_000, companyCommissionVnd: 10_000_000,
      companyRevenueVnd: 160_000_000, estimatedCostVnd: 100_000_000, verifiedActualCostVnd: null, actualProfitVnd: null,
    }],
    reconciliationCounts: {}, settlementStatusCounts: {},
    confirmedBookingValueVnd: 200_000_000, matchedReceiptsVnd: 200_000_000,
    unallocatedReceiptsVnd: 0, underpaidAmountVnd: 0, overpaymentExcessVnd: 0,
    completeCruiseCount: 0, incompleteCruiseCount: 1, completedRealizedProfitSubtotalVnd: null,
  })
  const deferredWf = buildFinanceWaterfallSteps(partialFin)
  assert.equal(deferredWf.eligible, false)

  // 5. Finance Waterfall renders exact bridge when ALL cruises are completed & verified
  const fullFin = decodeFinanceDashboard({
    meta: { ...META_OVERLAP, dateBasis: 'PLANNED_DEPARTURE' },
    confirmedBookings: 22, paidPassengers: 58, soldCabins: 28,
    verifiedReceiptsVnd: 280_000_000, unmatchedReceiptsVnd: 0,
    roomRevenueVnd: 148_000_000, packageGrossVnd: 132_000_000, companyCommissionVnd: 11_000_000,
    companyRevenueVnd: 159_000_000, commercialSupplierPayableVnd: 121_000_000, crewSupplierPayableVnd: 14_000_000,
    estimatedManagementCostVnd: 18_000_000, estimatedOperatingCostVnd: 85_000_000,
    verifiedManagementCostVnd: 18_000_000, verifiedOperatingCostVnd: 85_000_000, realizedProfitVnd: 56_000_000,
    revenueByCabinType: [], commissionBySupplier: [],
    revenueByCruise: [{
      cruiseId: CID_2, cruiseCode: 'OV-221', status: 'COMPLETED', confirmedBookings: 22, paidPassengers: 58,
      roomRevenueVnd: 148_000_000, packageGrossVnd: 132_000_000, companyCommissionVnd: 11_000_000,
      companyRevenueVnd: 159_000_000, estimatedCostVnd: 103_000_000, verifiedActualCostVnd: 103_000_000, actualProfitVnd: 56_000_000,
    }],
    reconciliationCounts: {}, settlementStatusCounts: { FINALIZED: 2 },
    confirmedBookingValueVnd: 280_000_000, matchedReceiptsVnd: 280_000_000,
    unallocatedReceiptsVnd: 0, underpaidAmountVnd: 0, overpaymentExcessVnd: 0,
    completeCruiseCount: 1, incompleteCruiseCount: 0, completedRealizedProfitSubtotalVnd: 56_000_000,
  })
  const fullWf = buildFinanceWaterfallSteps(fullFin)
  assert.equal(fullWf.eligible, true)
  assert.equal(fullWf.steps[0].endVnd, 148_000_000)
  assert.equal(fullWf.steps[fullWf.steps.length - 1].endVnd, 56_000_000)
})

test('DASH-R1: operational layers, impact warnings and missing feed', () => {
  const planned = '2026-12-28T02:00:00Z'
  const estimate = '2026-12-28T02:05:00Z'
  const actual = '2026-12-28T02:10:00Z'
  const raw = {
    stops: [{ stopId: 's', seq: 1, portCode: 'CB', plannedArrivalAt: planned,
      currentEstimate: { estimatedArrivalAt: estimate }, actual: { actualArrivalAt: actual } }],
    activityImpactWarnings: [{ cruisePortId: 's', offeringWindowId: 'w', offeringName: 'Kayak',
      fixedActivityStartsAt: planned, fixedActivityEndsAt: actual, summary: 'Trễ', status: 'ACTIVE', severity: 'WARNING' }],
  }
  const t = decodeOperationalTimeline(raw)
  assert.deepEqual([t.stops[0].plannedArrivalAt, t.stops[0].estimatedArrivalAt, t.stops[0].actualArrivalAt], [planned, estimate, actual])
  assert.deepEqual(t.affectedActivities, [{ stopId: 's', windowId: 'w', offeringName: 'Kayak',
    plannedStartsAt: planned, plannedEndsAt: actual, impactReason: 'Trễ', status: 'ACTIVE', severity: 'WARNING' }])
  assert.throws(() => decodeOperationalTimeline({ stops: [] }), CleanCoreApiError)
  assert.throws(() => decodeOperationalTimeline({ stops: [], activityImpactWarnings: [null] }), CleanCoreApiError)
  assert.equal(decodeOperationalTimeline({ stops: [], activityImpactWarnings: [] }).affectedActivities.length, 0)
  assert.equal(decodeOperationalTimeline({ stops: [{ actualArrivalAt: actual }], affectedActivities: [] }).stops[0].actualArrivalAt, actual)
})

test('DASH-R2: only active sales interrupt approval work', () => {
  const cruise = { cruiseId: 'x', status: 'APPROVED', saleControl: 'OPEN', transactionReady: false,
    code: 'X', shipName: 'Tàu A', departureAt: '2026-12-29T01:00:00Z', inspectionStatus: 'READY' }
  for (const saleState of ['CLOSED', 'NOT_YET_OPEN', 'OPEN']) {
    const work = classifyOperationsWorkItems([{ ...cruise, saleState },
      { ...cruise, cruiseId: 'y', code: 'Y', status: 'PENDING_APPROVAL', saleControl: 'NOT_OPEN' }], Date.parse('2026-12-28T03:00:00Z'))
    assert.equal(work.leadItem.kind, saleState === 'OPEN' ? 'OPEN_SALE_NOT_READY' : 'APPROVAL_QUEUE')
  }
})

test('DASH-R2: inclusive Vietnam reporting range and mismatched profit', () => {
  for (const end of ['2026-12-28', '2027-01-02', '2028-03-01']) {
    for (const n of [7, 30, 90]) assert.equal(1 + (Date.parse(end) - Date.parse(reportStartYmd(end, n))) / 86400000, n)
  }
  const valid = { revenueByCruise: [{}], incompleteCruiseCount: 0, completeCruiseCount: 1,
    roomRevenueVnd: 90, companyCommissionVnd: 10, companyRevenueVnd: 100,
    verifiedManagementCostVnd: 10, verifiedOperatingCostVnd: 15, realizedProfitVnd: 75 }
  assert.equal(buildFinanceWaterfallSteps(valid).eligible, true)
  assert.equal(buildFinanceWaterfallSteps({ ...valid, companyRevenueVnd: 105 }).eligible, false)
  assert.equal(buildFinanceWaterfallSteps({ ...valid, realizedProfitVnd: 70 }).eligible, false)
})

test('DASH-R2: preserve both completed service cruises in order', () => {
  const items = ['one', 'two'].map(id => ({ id, status: 'COMPLETED' }))
  const groups = partitionAsmCruises(items)
  assert.deepEqual(groups.finished, items)
  assert.equal(groups.operating.length + groups.preparing.length, 0)
})

test('DASH-R4-AUDIT: filter CLEARED/RESOLVED activity impact warnings & keep PAYMENT_RECEIVED label aligned', () => {
  const timeline = decodeOperationalTimeline({
    stops: [],
    activityImpactWarnings: [
      { cruisePortId: 's1', offeringWindowId: 'w1', offeringName: 'Kayak', summary: 'Đang trễ', status: 'ACTIVE', severity: 'WARNING' },
      { cruisePortId: 's1', offeringWindowId: 'w2', offeringName: 'Buffet', summary: 'Đã hết lệch', status: 'CLEARED', severity: 'WARNING' },
      { cruisePortId: 's1', offeringWindowId: 'w3', offeringName: 'Spa', summary: 'Đã xử lý', status: 'RESOLVED', severity: 'INFO' },
      { cruisePortId: 's1', offeringWindowId: 'w4', offeringName: 'Legacy', summary: 'Không có status' },
    ],
  })
  const active = timeline.affectedActivities.filter(isActiveActivityImpactWarning)
  assert.deepEqual(active.map(w => w.offeringName), ['Kayak', 'Legacy'])
  assert.equal(formatFinanceDateBasisLabel('PAYMENT_RECEIVED'), 'Theo ngày xác minh giao dịch')
})

test('DASH-REDESIGN-20270102: All 8 WebAdmin role dashboards follow Pass 2 domain-driven OceVie architecture', () => {
  const dashDir = resolve(dirname(fileURLToPath(import.meta.url)), '../src/features/dashboard-clean-core')
  const readDash = name => readFileSync(resolve(dashDir, name), 'utf8')

  // 1. ASM: master-detail split, real status totals, partner pillar on KPI #4, phase-aware detail (hides usage table for pre-departure)
  const asmSrc = readDash('ActivityServiceOverviewView.tsx')
  assert.doesNotMatch(asmSrc, /trên trang này/)
  assert.match(asmSrc, /styles\.masterDetailGrid/)
  assert.match(asmSrc, /ViewToggle<AsmUsageViewMode>/)
  assert.match(asmSrc, /loadAsmSupplierSummary/)
  assert.match(asmSrc, /const isLiveOrDone =/)

  // 2. Operations: unified compact filter bar, view toggle (Gantt | Table), weather alerts integrated into priority strip, KPI & queue tab
  const opsSrc = readDash('OperationsOverviewView.tsx')
  assert.match(opsSrc, /styles\.compactFilterBar/)
  assert.match(opsSrc, /styles\.commandSplitGrid/)
  assert.match(opsSrc, /ViewToggle<OpsMainViewMode>/)
  assert.match(opsSrc, /PriorityAlertStrip/)
  assert.match(opsSrc, /loadOpsWeatherAlertsSummary/)
  assert.match(opsSrc, /id: 'WEATHER'/)

  // 3. Cruise Manager: single tabbed workbench, no redundant occupancy bar chart, shows estimated revenue vs cost on Drafts
  const cmSrc = readDash('CruiseManagerOverviewView.tsx')
  assert.match(cmSrc, /DashboardTabs<CmWorkTab>/)
  assert.match(cmSrc, /styles\.readinessActionChipMissing/)
  assert.doesNotMatch(cmSrc, /ReadinessStepsChart/)
  assert.doesNotMatch(cmSrc, /<HorizontalBarChart/)
  assert.match(cmSrc, /estimatedRoomRevenueVnd/)

  // 4. Finance: persistent KPI strip above tabs, Action-First 4-workstream inbox, collapsible scope helper, full-width Cruises view toggle
  const finSrc = readDash('FinanceOverviewView.tsx')
  assert.match(finSrc, /styles\.compactFilterBar/)
  assert.match(finSrc, /ViewToggle<FinanceCruiseViewMode>/)
  assert.match(finSrc, /loadFinanceActionSummary/)
  assert.match(finSrc, /Bàn việc tài chính cần xử lý/)
  assert.match(finSrc, /styles\.scopeHelpBox/)
  assert.ok(finSrc.indexOf('<KpiTileStrip') < finSrc.indexOf('<DashboardTabs<FinanceTab>'))

  // 5. Supplier: compact 3-tier ObligationTierBar, urgent priority strip (shore confirmations / overdue / expiring), hides toolbar for small lists
  const supSrc = readDash('SupplierOverviewView.tsx')
  assert.match(supSrc, /ObligationTierBar/)
  assert.doesNotMatch(supSrc, /supplierMiniStats/)
  assert.match(supSrc, /!isCrewSupplier/)
  assert.match(supSrc, /loadSupplierShoreConfirmationSummary/)
  assert.match(supSrc, /PriorityAlertStrip/)
  assert.match(supSrc, /totalListCount > 5/)

  // 6. Ship Manager: KPI embeds ratios (no DonutCharts), T-3 strip names nearest upcoming cruise, hides filter pills for single ship
  const shipSrc = readDash('ShipManagerOverviewView.tsx')
  assert.doesNotMatch(shipSrc, /<DonutChart/)
  assert.match(shipSrc, /styles\.shipCardWideGrid/)
  assert.match(shipSrc, /sortedShips\.length > 4/)
  assert.match(shipSrc, /loadShipUpcomingCruises/)
  assert.match(shipSrc, /sortedShips\.length > 1/)

  // 7. Staff Manager: visible cruise chip switcher, priority strip, phase-aware KPIs (hides 0 usage/attendance pre-departure), current/next stop highlight
  const staffSrc = readDash('StaffManagerOverviewView.tsx')
  assert.match(staffSrc, /styles\.cruiseChipStrip/)
  assert.match(staffSrc, /styles\.staffCommandGrid/)
  assert.match(staffSrc, /layout="row3"/)
  assert.match(staffSrc, /PriorityAlertStrip/)
  assert.match(staffSrc, /phaseGroup === 'PRE_DEPARTURE'/)
  assert.match(staffSrc, /styles\.timelineStopCurrent/)

  // 8. Admin: eliminates redundant status DonutChart, puts attention accounts above the fold (62/38), integrates 3D models & cabin types health
  const adminSrc = readDash('AdminOverviewView.tsx')
  assert.doesNotMatch(adminSrc, /<DonutChart/)
  assert.match(adminSrc, /styles\.adminWorkSplitGrid/)
  assert.match(adminSrc, /ViewToggle<RoleChartScope>/)
  assert.match(adminSrc, /loadAdminCatalogHealth/)
})

test('F08 WEB-CLEAN-01.2 (Weather summary): paginates >10 per status, ranks CRITICAL beyond page 1, never turns 503 status into 0, and rejects duplicate/drift/overcount/abort', async () => {
  const mkAlert = (id, priority, status) => ({
    id,
    cruiseId: `c-${id}`,
    cruiseCode: `OV-${id}`,
    cruiseTitle: `Chuyến ${id}`,
    hazardLabel: 'Gió mạnh',
    priority,
    priorityLabel: priority,
    status,
    statusLabel: status,
    reason: 'Cảnh báo',
  })

  // 1. 15 OPEN alerts where alert #14 is CRITICAL (beyond first 10!) + 12 REVIEW_REQUIRED where #11 is HIGH (server returns smaller page size=5)
  const openAll = Array.from({ length: 15 }, (_, i) => mkAlert(`o-${i + 1}`, i === 13 ? 'CRITICAL' : 'LOW', 'OPEN'))
  const revAll = Array.from({ length: 12 }, (_, i) => mkAlert(`r-${i + 1}`, i === 10 ? 'HIGH' : 'MEDIUM', 'REVIEW_REQUIRED'))
  const openRes = await collectBoundedDashboardPages({
    entityLabel: 'OPEN',
    getId: a => a.id,
    pageSize: 10,
    fetchPage: async ({ page }) => ({ items: openAll.slice(page * 5, (page + 1) * 5), total: 15 }),
  })
  const revRes = await collectBoundedDashboardPages({
    entityLabel: 'REVIEW_REQUIRED',
    getId: a => a.id,
    pageSize: 10,
    fetchPage: async ({ page }) => ({ items: revAll.slice(page * 5, (page + 1) * 5), total: 12 }),
  })
  const full = aggregateOpsWeatherAlertsSummary({
    open: { ok: true, result: openRes },
    review: { ok: true, result: revRes },
    previewLimit: 10,
  })
  assert.equal(full.isPartial, false)
  assert.equal(full.openCount, 15)
  assert.equal(full.reviewRequiredCount, 12)
  assert.equal(full.totalDistinctCount, 27)
  assert.equal(full.criticalOrHighCount, 2)
  assert.equal(full.items.length, 10)
  assert.equal(full.items[0].id, 'o-14', 'CRITICAL beyond page 1 must rank first')
  assert.equal(full.items[1].id, 'r-11', 'HIGH beyond page 1 must rank second')

  // 2. One status HTTP 503 -> MUST NOT coerce reviewRequiredCount or criticalOrHighCount to 0
  const oneFail = aggregateOpsWeatherAlertsSummary({
    open: { ok: true, result: openRes },
    review: { ok: false, error: 'HTTP 503' },
  })
  assert.equal(oneFail.isPartial, true)
  assert.equal(oneFail.openCount, 15)
  assert.equal(oneFail.reviewRequiredCount, null)
  assert.equal(oneFail.criticalOrHighCount, null)
  assert.equal(oneFail.loadedCriticalOrHighCount, 1)
  assert.match(oneFail.partialReason ?? '', /503/)

  // 3. Duplicate ID / total drift / overcount / abort guards
  const dup = await collectBoundedDashboardPages({
    entityLabel: 'alerts',
    getId: a => a.id,
    pageSize: 2,
    fetchPage: async ({ page }) => ({
      items: page === 0 ? [mkAlert('1', 'LOW', 'OPEN'), mkAlert('2', 'LOW', 'OPEN')] : [mkAlert('2', 'LOW', 'OPEN'), mkAlert('3', 'LOW', 'OPEN')],
      total: 4,
    }),
  })
  assert.equal(dup.status, 'partial')

  const drift = await collectBoundedDashboardPages({
    entityLabel: 'alerts',
    getId: a => a.id,
    pageSize: 2,
    fetchPage: async ({ page }) => ({
      items: page === 0 ? [mkAlert('1', 'LOW', 'OPEN'), mkAlert('2', 'LOW', 'OPEN')] : [mkAlert('3', 'LOW', 'OPEN'), mkAlert('4', 'LOW', 'OPEN')],
      total: page === 0 ? 4 : 6,
    }),
  })
  assert.equal(drift.status, 'partial')

  const over = await collectBoundedDashboardPages({
    entityLabel: 'alerts',
    getId: a => a.id,
    pageSize: 10,
    fetchPage: async () => ({ items: [mkAlert('1', 'LOW', 'OPEN'), mkAlert('2', 'LOW', 'OPEN')], total: 1 }),
  })
  assert.equal(over.status, 'partial')

  const ac = new AbortController()
  ac.abort()
  await assert.rejects(
    () => collectBoundedDashboardPages({
      entityLabel: 'alerts',
      getId: a => a.id,
      pageSize: 10,
      signal: ac.signal,
      fetchPage: async () => ({ items: [], total: 0 }),
    }),
    err => err instanceof DOMException && err.name === 'AbortError',
  )
})

test('F08 WEB-CLEAN-01.2 (Finance, ASM, Supplier Shore, Admin Catalog): paginates >100 suppliers / >30 cruises / >50 models and never coerces missing/failed/ACTIVE to 0 or approved', async () => {
  // 1. 105 suppliers across 2 pages -> Finance & ASM collect all 105 (including pending items on page 2)
  const sups105 = Array.from({ length: 105 }, (_, i) => ({
    id: `sup-${i + 1}`,
    name: `Đối tác ${i + 1}`,
    status: i === 104 ? 'DRAFT' : 'ACTIVE',
    pendingContractCount: i === 102 ? 2 : 0,
    pendingRateCount: i === 103 ? 3 : 0,
  }))
  const supPages = await collectBoundedDashboardPages({
    entityLabel: 'đối tác',
    getId: s => s.id,
    pageSize: 100,
    fetchPage: async ({ page, size }) => ({ items: sups105.slice(page * size, (page + 1) * size), total: 105 }),
  })
  const finOk = aggregateFinanceActionSummary({
    costs: { ok: true, count: 0 },
    payables: { ok: true, totalOverdueFinalizedVnd: 0, totalFinalizedOutstandingVnd: 5_000_000, totalPendingSettlementVnd: 0 },
    suppliers: { ok: true, result: supPages },
  })
  assert.equal(finOk.pendingCostCount, 0)
  assert.equal(finOk.pendingContractCount, 2)
  assert.equal(finOk.pendingRateCount, 3)
  assert.equal(finOk.firstPendingSupplierId, 'sup-103')
  assert.equal(finOk.suppliersStatus, 'ready')

  // Missing/null pendingContractCount on one supplier + failed payables -> MUST stay null (never 0)
  const finMissing = aggregateFinanceActionSummary({
    costs: { ok: false, error: 'HTTP 503' },
    payables: { ok: false, error: 'HTTP 503' },
    suppliers: {
      ok: true,
      result: { status: 'complete', total: 1, items: [{ id: 's1', name: 'S1', pendingContractCount: null, pendingRateCount: 1 }] },
    },
  })
  assert.equal(finMissing.pendingCostCount, null)
  assert.equal(finMissing.overdueFinalizedVnd, null)
  assert.equal(finMissing.pendingContractCount, null)
  assert.equal(finMissing.pendingRateCount, 1)
  assert.equal(finMissing.suppliersStatus, 'partial')

  const asmOk = aggregateAsmSupplierSummary(supPages)
  assert.equal(asmOk.isPartial, false)
  assert.equal(asmOk.totalSuppliers, 105)
  assert.equal(asmOk.activeSuppliers, 104)
  assert.equal(asmOk.draftSuppliers, 1)
  assert.equal(asmOk.pendingContractCount, 2)

  // 2. 35 eligible shore cruises across 2 pages -> catches pending cruise #34
  const cruises35 = Array.from({ length: 35 }, (_, i) => ({
    cruiseId: `cr-${i + 1}`,
    cruiseCode: `OV-${i + 1}`,
    cruiseTitle: `Hải trình ${i + 1}`,
    allowedActions: ['CAN_CONFIRM'],
    existingConfirmations: i === 33 ? [] : [{ status: 'CONFIRMED' }],
  }))
  const shorePages = await collectBoundedDashboardPages({
    entityLabel: 'tour bờ',
    getId: c => c.cruiseId,
    pageSize: 30,
    fetchPage: async ({ page, size }) => ({ items: cruises35.slice(page * size, (page + 1) * size), total: 35 }),
  })
  const shoreOk = aggregateSupplierShoreSummary(shorePages)
  assert.equal(shoreOk.isPartial, false)
  assert.equal(shoreOk.totalEligibleCruises, 35)
  assert.equal(shoreOk.pendingConfirmationCruiseCount, 1)
  assert.equal(shoreOk.firstPendingCruiseCode, 'OV-34')

  // 3. 55 ship models across 2 pages: ACTIVE without STANDARD_APPROVED is NOT counted approved; missing version tracked in unknownMetadataModels
  const models55 = Array.from({ length: 55 }, (_, i) => ({
    id: `m-${i + 1}`,
    status: 'ACTIVE',
    version: i === 54
      ? null
      : {
          standardEligibility: i < 10 ? 'STANDARD_APPROVED' : 'LEGACY_ALLOWED',
          binaryAssetAvailable: i !== 53,
        },
  }))
  const modelPages = await collectBoundedDashboardPages({
    entityLabel: 'mẫu tàu',
    getId: m => m.id,
    pageSize: 50,
    fetchPage: async ({ page, size }) => ({ items: models55.slice(page * size, (page + 1) * size), total: 55 }),
  })
  const adminHealth = aggregateAdminCatalogHealth({
    models: { ok: true, result: modelPages },
    cabinTypes: { ok: true, items: [{ status: 'ACTIVE' }, { status: 'INACTIVE' }] },
  })
  assert.equal(adminHealth.totalModels, 55)
  assert.equal(adminHealth.approvedModels, 10, 'Must NOT count LEGACY_ALLOWED ACTIVE models as STANDARD_APPROVED')
  assert.equal(adminHealth.missingAssetModels, 1)
  assert.equal(adminHealth.unknownMetadataModels, 1)
  assert.equal(adminHealth.modelsStatus, 'partial')
  assert.equal(adminHealth.activeCabinTypes, 1)
  assert.equal(adminHealth.totalCabinTypes, 2)
})

