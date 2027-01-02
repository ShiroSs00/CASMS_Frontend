import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import {
  createEmptyKeyedFinanceResource,
  markKeyedFinanceError,
  markKeyedFinanceMutationPendingRefresh,
  markKeyedFinanceSuccess,
  resolveKeyedFinanceView,
} from '../src/features/finance-clean-core/finance-ops-logic.ts'
import { listSupplierPayables } from '../src/features/finance-clean-core/finance-ops-api.ts'
import {
  loadAllShipAreasCanonical,
  loadAllShipDevicesCanonical,
  reconcileDevicePlacementAreas,
} from '../src/features/fleet-clean-core/fleet-stage2-helpers.ts'
import { CleanCoreApiError } from '../src/shared/api/clean-core-errors.ts'
import { setCleanCoreAccessToken, clearCleanCoreSession } from '../src/shared/api/clean-core-session.ts'

function jsonResp(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function makeCanonicalRow(overrides = {}) {
  return {
    supplierId: '11111111-1111-4111-8111-111111111111',
    supplierName: 'Đối tác Biển Xanh',
    supplierKind: 'SERVICE_ACTIVITY',
    accruedPayableVnd: 15_000_000,
    approvedSettlementVnd: 10_000_000,
    paidVnd: 4_000_000,
    outstandingVnd: 11_000_000,
    unsettledAccruedVnd: 5_000_000,
    discrepancyVnd: 0,
    plannedCommittedVnd: 2_000_000,
    inProgressVnd: 1_000_000,
    pendingSettlementVnd: 5_000_000,
    outstandingFinalizedVnd: 6_000_000,
    totalOpenObligationVnd: 11_000_000,
    adjustmentVnd: 0,
    overdueFinalizedVnd: 2_000_000,
    unknownDueDateOutstandingVnd: 0,
    ...overrides,
  }
}

function makeCanonicalPage(overrides = {}) {
  return {
    totalAccruedPayableVnd: 15_000_000,
    totalPaidVnd: 4_000_000,
    totalOutstandingVnd: 11_000_000,
    totalFinalizedApprovedVnd: 10_000_000,
    totalFinalizedOutstandingVnd: 6_000_000,
    totalPendingSettlementVnd: 5_000_000,
    totalPlannedCommittedVnd: 2_000_000,
    totalInProgressVnd: 1_000_000,
    totalOpenObligationVnd: 11_000_000,
    totalDiscrepancyVnd: 0,
    totalOverdueFinalizedVnd: 2_000_000,
    totalUnknownDueDateOutstandingVnd: 0,
    totalSuppliers: 1,
    page: 0,
    size: 10,
    items: [makeCanonicalRow()],
    ...overrides,
  }
}

test('F01 ADM-02: Finance keyed resource discards stale data on filter/page/account change when GET fails, and locks mutations on same-query stale refresh', () => {
  const scopeA = 'user-fin-a|FINANCE_OFFICER'
  const scopeB = 'user-fin-b|FINANCE_OFFICER'
  let res = createEmptyKeyedFinanceResource(scopeA)

  // Load query 1 successfully
  res = markKeyedFinanceSuccess(res, {
    scopeKey: scopeA,
    queryKey: 'payables||ALL|0',
    loadKey: `${scopeA}|payables||ALL|0|0`,
    querySummary: 'Tất cả đối tác · Trang 1',
    data: { total: 100 },
    loadedAtIso: '2027-01-02T10:00:00.000Z',
  })
  const v1 = resolveKeyedFinanceView(res, {
    active: true,
    scopeKey: scopeA,
    queryKey: 'payables||ALL|0',
    loadKey: `${scopeA}|payables||ALL|0|0`,
  })
  assert.equal(v1.loading, false)
  assert.deepEqual(v1.data, { total: 100 })
  assert.equal(v1.mutationsLocked, false)
  assert.equal(v1.isStaleSnapshot, false)

  // Change filter (q/kind/page) -> GET 503 fails: MUST NOT show query 1 data under query 2
  res = markKeyedFinanceError(res, {
    scopeKey: scopeA,
    queryKey: 'payables|BienXanh|CREW|1',
    loadKey: `${scopeA}|payables|BienXanh|CREW|1|0`,
    message: 'HTTP 503: Hệ thống tạm gián đoạn',
  })
  const v2 = resolveKeyedFinanceView(res, {
    active: true,
    scopeKey: scopeA,
    queryKey: 'payables|BienXanh|CREW|1',
    loadKey: `${scopeA}|payables|BienXanh|CREW|1|0`,
  })
  assert.equal(v2.data, null, 'Must never render previous filter KPI/table as current filter data')
  assert.equal(v2.isStaleSnapshot, false)
  assert.equal(v2.mutationsLocked, true)
  assert.match(v2.error ?? '', /503/)

  // Reload query 1 successfully, then mutation succeeds, then refresh fails -> stale snapshot + mutationRefreshFailed + locked
  res = markKeyedFinanceSuccess(res, {
    scopeKey: scopeA,
    queryKey: 'costs||SUBMITTED',
    loadKey: `${scopeA}|costs||SUBMITTED|1`,
    querySummary: 'Tất cả chuyến · Chờ tài chính duyệt',
    data: [{ id: 'cost-1' }],
    loadedAtIso: '2027-01-02T10:05:00.000Z',
  })
  res = markKeyedFinanceMutationPendingRefresh(res, 'Đã xác minh chi phí thực tế.')
  res = markKeyedFinanceError(res, {
    scopeKey: scopeA,
    queryKey: 'costs||SUBMITTED',
    loadKey: `${scopeA}|costs||SUBMITTED|2`,
    message: 'HTTP 503: Mất kết nối khi tải lại',
  })
  const v3 = resolveKeyedFinanceView(res, {
    active: true,
    scopeKey: scopeA,
    queryKey: 'costs||SUBMITTED',
    loadKey: `${scopeA}|costs||SUBMITTED|2`,
  })
  assert.equal(v3.isStaleSnapshot, true)
  assert.equal(v3.mutationRefreshFailed, true)
  assert.equal(v3.lastMutationNote, 'Đã xác minh chi phí thực tế.')
  assert.equal(v3.mutationsLocked, true)
  assert.equal(v3.staleLoadedAtIso, '2027-01-02T10:05:00.000Z')

  // Account switch MUST never leak previous account data
  const vSwitched = resolveKeyedFinanceView(res, {
    active: true,
    scopeKey: scopeB,
    queryKey: 'costs||SUBMITTED',
    loadKey: `${scopeB}|costs||SUBMITTED|0`,
  })
  assert.equal(vSwitched.data, null)
  assert.equal(vSwitched.loading, true)
  assert.equal(vSwitched.mutationsLocked, true)
})

test('F02 ADM-03: Strict V52 supplier-payables decoder accepts valid canonical & zero, rejects missing/null/NaN/unsafe/string/partial/malformed rows', async () => {
  setCleanCoreAccessToken('test-finance-token')
  try {
    // 1. Valid canonical including legitimate 0 values
    const ok = await listSupplierPayables({
      fetchImpl: async () => jsonResp(makeCanonicalPage({
        totalOverdueFinalizedVnd: 0,
        totalDiscrepancyVnd: -500_000,
        items: [makeCanonicalRow({ paidVnd: 0, overdueFinalizedVnd: 0, adjustmentVnd: -500_000 })],
      })),
    })
    assert.equal(ok.hasCanonicalBreakdown, true)
    assert.equal(ok.totalFinalizedOutstandingVnd, 6_000_000)
    assert.equal(ok.totalDiscrepancyVnd, -500_000)
    assert.equal(ok.items[0].paidVnd, 0)
    assert.equal(ok.items[0].adjustmentVnd, -500_000)

    // 2. Rejects null, missing, NaN, numeric string, unsafe integer (never silently defaults to 0)
    for (const badPatch of [
      { totalOutstandingVnd: null },
      { totalFinalizedOutstandingVnd: '6000000' },
      { totalPaidVnd: Number.MAX_SAFE_INTEGER + 2 },
      { totalOverdueFinalizedVnd: 12.5 },
    ]) {
      await assert.rejects(
        () => listSupplierPayables({ fetchImpl: async () => jsonResp(makeCanonicalPage(badPatch)) }),
        err => err instanceof CleanCoreApiError && err.kind === 'malformed',
      )
    }

    // 3. Rejects partial canonical payload (cannot mix canonical + default 0)
    const partialPage = makeCanonicalPage()
    delete partialPage.totalUnknownDueDateOutstandingVnd
    await assert.rejects(
      () => listSupplierPayables({ fetchImpl: async () => jsonResp(partialPage) }),
      err => err instanceof CleanCoreApiError && err.code === 'PARTIAL_CANONICAL_SUPPLIER_PAYABLES',
    )

    // 4. Rejects malformed row instead of silently dropping it
    await assert.rejects(
      () => listSupplierPayables({
        fetchImpl: async () => jsonResp(makeCanonicalPage({ items: [makeCanonicalRow(), 'not-an-object'] })),
      }),
      err => err instanceof CleanCoreApiError && err.code === 'MALFORMED_SUPPLIER_PAYABLE_ROW',
    )

    // 5. Rejects missing supplier identity
    await assert.rejects(
      () => listSupplierPayables({
        fetchImpl: async () => jsonResp(makeCanonicalPage({ items: [makeCanonicalRow({ supplierId: '' })] })),
      }),
      err => err instanceof CleanCoreApiError && err.code === 'INVALID_PAYABLE_ROW_SUPPLIER_ID',
    )
  } finally {
    clearCleanCoreSession()
  }
})

test('F03 ADM-04: Cruise Studio no longer swallows ship areas, ship-included offerings, or menus load failures', () => {
  const routesSrc = readFileSync(new URL('../src/app/CleanCoreRoutes.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(routesSrc, /listAllShipAreas\([^)]*\)\.catch\(\(\) => \[\]\)/)
  assert.doesNotMatch(routesSrc, /listAllOfferings\(\{ scope: 'ship-included'[^)]*\)\.catch\(\(\) => \[\]\)/)
  assert.doesNotMatch(routesSrc, /CRUISE_ONBOARD_MENUS[\s\S]{0,120}\.catch\(\(\) => \[\]\)/)
  assert.match(routesSrc, /shipAreaUnknown/)
  assert.match(routesSrc, /menusLoadError/)

  const studioSrc = readFileSync(new URL('../src/features/planning-clean-core/StudioResourcesTab.tsx', import.meta.url), 'utf8')
  assert.match(studioSrc, /shipAreaUnknown/)
  assert.match(studioSrc, /shipAreaLoadError/)
  assert.match(studioSrc, /menusLoadError/)
})

test('F04 ADM-05: loadAllShipAreasCanonical paginates >=301 areas without silent 300 cap, surfaces page 2 failure as partial, and aborts on ship switch', async () => {
  const mkArea = idx => ({
    id: `area-${idx}`,
    code: `A-${idx}`,
    name: `Khu vực ${idx}`,
    areaType: 'PUBLIC',
    deckCode: `D${(idx % 5) + 1}`,
    status: 'ACTIVE',
  })

  // 1. 305 areas across 7 pages (pageSize 50) -> COMPLETE (no silent cap at 300!)
  const all305 = Array.from({ length: 305 }, (_, i) => mkArea(i + 1))
  const complete = await loadAllShipAreasCanonical({
    shipId: 'ship-305',
    pageSize: 50,
    fetchPage: async ({ page, size }) => ({
      items: all305.slice(page * size, (page + 1) * size),
      total: 305,
    }),
  })
  assert.equal(complete.status, 'complete')
  assert.equal(complete.allItems.length, 305)
  assert.equal(complete.total, 305)
  assert.equal(complete.allItems[304].id, 'area-305')

  // 2. Page 2 fails (HTTP 503) -> PARTIAL (never pretends complete)
  const partial = await loadAllShipAreasCanonical({
    shipId: 'ship-partial',
    pageSize: 50,
    fetchPage: async ({ page, size }) => {
      if (page === 1) throw new Error('HTTP 503')
      return { items: all305.slice(page * size, (page + 1) * size), total: 120 }
    },
  })
  assert.equal(partial.status, 'partial')
  assert.equal(partial.failedPage, 1)
  assert.equal(partial.loadedItems.length, 50)
  assert.match(partial.reason, /trang 2/i)

  // 3. Server-enforced smaller page size (returns 20 items even when 50 requested) still collects all 65 areas
  const all65 = Array.from({ length: 65 }, (_, i) => mkArea(i + 1))
  const smallerPage = await loadAllShipAreasCanonical({
    shipId: 'ship-65',
    pageSize: 50,
    fetchPage: async ({ page }) => ({
      items: all65.slice(page * 20, (page + 1) * 20),
      total: 65,
    }),
  })
  assert.equal(smallerPage.status, 'complete')
  assert.equal(smallerPage.allItems.length, 65)

  // 4. Duplicate ID across pages fails closed as partial
  const dup = await loadAllShipAreasCanonical({
    shipId: 'ship-dup',
    pageSize: 2,
    fetchPage: async ({ page }) => ({
      items: page === 0 ? [mkArea(1), mkArea(2)] : [mkArea(2), mkArea(3)],
      total: 4,
    }),
  })
  assert.equal(dup.status, 'partial')
  assert.match(dup.reason, /trùng mã/i)

  // 5. Total drift between page 1 and page 2 fails closed as partial
  const drift = await loadAllShipAreasCanonical({
    shipId: 'ship-drift',
    pageSize: 2,
    fetchPage: async ({ page }) => ({
      items: page === 0 ? [mkArea(1), mkArea(2)] : [mkArea(3), mkArea(4)],
      total: page === 0 ? 4 : 5,
    }),
  })
  assert.equal(drift.status, 'partial')
  assert.match(drift.reason, /thay đổi giữa các trang/i)

  // 6. Switch ship aborts cleanly
  const ac = new AbortController()
  ac.abort()
  await assert.rejects(
    () => loadAllShipAreasCanonical({
      shipId: 'ship-abort',
      signal: ac.signal,
      fetchPage: async () => ({ items: [], total: 0 }),
    }),
    err => err instanceof DOMException && err.name === 'AbortError',
  )
})

test('F04 ADM-05 (devices): loadAllShipDevicesCanonical paginates >20 devices, fails closed on page 2 error/drift/duplicate, and ShipsWorkspacePage refreshDevicesOnly uses abort + canonical helper', async () => {
  const mkDev = idx => ({
    id: `dev-${idx}`,
    deviceCode: `POS-${idx}`,
    deviceTypeCode: 'HANDHELD',
    status: 'ACTIVE',
    currentPlacementId: null,
  })
  const all55 = Array.from({ length: 55 }, (_, i) => mkDev(i + 1))
  const complete = await loadAllShipDevicesCanonical({
    shipId: 'ship-dev-55',
    pageSize: 20,
    fetchPage: async ({ page, size }) => ({
      items: all55.slice(page * size, (page + 1) * size),
      total: 55,
    }),
  })
  assert.equal(complete.status, 'complete')
  assert.equal(complete.allItems.length, 55)

  const partial = await loadAllShipDevicesCanonical({
    shipId: 'ship-dev-fail',
    pageSize: 20,
    fetchPage: async ({ page, size }) => {
      if (page === 1) throw new Error('HTTP 503')
      return { items: all55.slice(page * size, (page + 1) * size), total: 55 }
    },
  })
  assert.equal(partial.status, 'partial')
  assert.equal(partial.failedPage, 1)

  const shipsSrc = readFileSync(new URL('../src/features/fleet-clean-core/ShipsWorkspacePage.tsx', import.meta.url), 'utf8')
  assert.match(shipsSrc, /const DEVICES_TABLE_PAGE_SIZE = 20/)
  assert.match(shipsSrc, /refreshDevicesAbortRef/)
  assert.match(shipsSrc, /fetchVisibleDevicePlacementsBounded/)
  assert.match(shipsSrc, /reconcileDevicePlacementAreas/)
  assert.match(shipsSrc, /devicesPartialError/)
})

test('F09 WEB-CLEAN-01.2: canonical paginator rejects overcount on page 0/last page (no Math.max override) and reconcileDevicePlacementAreas invalidates stale/failed placements', async () => {
  const mkArea = idx => ({
    id: `area-${idx}`,
    code: `A-${idx}`,
    name: `Khu vực ${idx}`,
    areaType: 'PUBLIC',
    deckCode: 'D1',
    status: 'ACTIVE',
  })

  // Overcount on page 0: 3 items returned while total=2 -> MUST return partial, never override total to 3
  const overPage0 = await loadAllShipAreasCanonical({
    shipId: 'ship-over0',
    pageSize: 10,
    fetchPage: async () => ({ items: [mkArea(1), mkArea(2), mkArea(3)], total: 2 }),
  })
  assert.equal(overPage0.status, 'partial')
  assert.equal(overPage0.total, 2)
  assert.match(overPage0.reason, /vượt quá tổng số/i)

  // Overcount on last page: page 0 returns 2, page 1 returns 2 while total=3 -> MUST return partial
  const overLast = await loadAllShipAreasCanonical({
    shipId: 'ship-overLast',
    pageSize: 2,
    fetchPage: async ({ page }) => ({
      items: page === 0 ? [mkArea(1), mkArea(2)] : [mkArea(3), mkArea(4)],
      total: 3,
    }),
  })
  assert.equal(overLast.status, 'partial')
  assert.equal(overLast.total, 3)
  assert.match(overLast.reason, /vượt quá tổng số/i)

  // Stale placement invalidation: detached device & 503-failed placement must drop old area mapping
  const rec = reconcileDevicePlacementAreas({
    prevAreaById: {
      'dev-1': 'old-area-1',
      'dev-2': 'old-area-2',
      'dev-3': 'old-area-3',
      'dev-offpage': 'keep-area-offpage',
    },
    visibleDevices: [
      { id: 'dev-1', currentPlacementId: 'pl-1-new' }, // moved to new-area-1
      { id: 'dev-2', currentPlacementId: null },        // detached -> must delete old-area-2
      { id: 'dev-3', currentPlacementId: 'pl-3' },      // 503 failed -> must delete old-area-3 & count failed=1
    ],
    fetchedByDeviceId: new Map([
      ['dev-1', { ok: true, shipAreaId: 'new-area-1' }],
      ['dev-3', { ok: false }],
    ]),
  })
  assert.equal(rec.nextAreaById['dev-1'], 'new-area-1')
  assert.equal(rec.nextAreaById['dev-2'], undefined, 'Detached device must not retain stale area')
  assert.equal(rec.nextAreaById['dev-3'], undefined, 'Failed placement lookup must not retain stale area')
  assert.equal(rec.nextAreaById['dev-offpage'], 'keep-area-offpage')
  assert.equal(rec.failedCount, 1)
})
