import { expect, test, type Page, type Route } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

const CRUISE_ID = '11111111-1111-4111-8111-111111111111'
const SHIP_ID = '22222222-2222-4222-8222-222222222222'
const SHOT_DIR = path.resolve(process.cwd(), '../reports/eco-r1-economics-supplier/screenshots')

function ensureShotDir() {
  fs.mkdirSync(SHOT_DIR, { recursive: true })
}

function jsonOk(route: Route, data: unknown, status = 200) {
  return route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify({ success: true, data }),
  })
}

function jsonError(route: Route, status: number, code: string, message: string) {
  return route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify({ success: false, code, message }),
  })
}

async function seedSession(page: Page, user: { id: string; username: string; fullName: string; roles: string[] }) {
  const now = Date.now()
  await page.addInitScript(
    ({ sessionUser, expiresAt, refreshAt }) => {
      window.sessionStorage.setItem(
        'ocevie.admin.auth.session.v1',
        JSON.stringify({
          accessToken: 'fixture-eco-r1-token',
          expiresAt,
          refreshAt,
          user: sessionUser,
        }),
      )
    },
    { sessionUser: user, expiresAt: now + 3_600_000, refreshAt: now + 3_000_000 },
  )
}

function buildCruiseDetail(expectedPassengerCount = 600, revision = 12) {
  return {
    cruiseId: CRUISE_ID,
    cruiseCode: 'CR-ECO-2026-01',
    cruiseName: 'Hành trình Vịnh Hạ Long ECO-R1',
    shipId: SHIP_ID,
    shipName: 'MV OceVie Horizon',
    cruiseType: 'MULTI_DAYS',
    plannedScope: 'DOMESTIC',
    itineraryMode: 'CUSTOM',
    departureDatetime: '2026-12-20T09:00:00+07:00',
    returnDatetime: '2026-12-22T12:00:00+07:00',
    departurePortId: 'port-1',
    returnPortId: 'port-1',
    status: 'DRAFT',
    expectedPassengerCount,
    revision,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-09T00:00:00Z',
  }
}

function buildInventorySummary() {
  return {
    cruiseId: CRUISE_ID,
    cruiseCode: 'CR-ECO-2026-01',
    shipId: SHIP_ID,
    shipName: 'MV OceVie Horizon',
    physicalCapacity: 640,
    totalCabins: 350,
    operationalCabins: 350,
    blockedCabins: 0,
    bookedPassengersCount: 0,
    heldPassengersCount: 0,
    remainingCapacity: 640,
    canSell: false,
    activePackagesCount: 1,
    policyVersion: 3,
    cabinTypeInventory: [
      {
        cabinType: 'BALCONY',
        totalCabins: 200,
        operationalCabins: 200,
        totalCapacity: 380,
        availableSingleCabins: 20,
        availableDoubleCabins: 180,
        maxForecastRooms: 200,
        maxForecastPassengers: 380,
      },
      {
        cabinType: 'OCEAN_VIEW',
        totalCabins: 150,
        operationalCabins: 150,
        totalCapacity: 260,
        availableSingleCabins: 40,
        availableDoubleCabins: 110,
        maxForecastRooms: 150,
        maxForecastPassengers: 260,
      },
    ],
  }
}

function buildForecast(overrides: Record<string, unknown> = {}) {
  return {
    status: 'COMPLETE',
    passengers: 600,
    minimumOperationalPassengers: 350,
    fixedVnd: '1800000000',
    variablePerPassengerVnd: '1000000',
    projectedCostVnd: '2400000000',
    contributionVnd: '4200000',
    breakEvenPassengers: '420',
    requiredAverageNetVnd: '4000000',
    roomRevenueVnd: '2100000000',
    packageRevenueVnd: '630000000',
    ancillaryRevenueVnd: '240000000',
    projectedMenuRevenueVnd: '150000000',
    totalRevenueVnd: '3120000000',
    projectedProfitVnd: '720000000',
    profitMarginPercent: '23.08',
    derivedAvgOccupancy: '1.71',
    plannedRoomsTotal: 350,
    plannedRoomMaxCapacity: 640,
    suggestedPackageCount: 300,
    packagePriceBasis: 'SINGLE_ACTIVE_PACKAGE',
    breakEvenNote: 'Số khách dự kiến vượt điểm hòa vốn 180 khách.',
    blockers: [],
    costGroups: [
      { group: 'SHIP_CREW', amountVnd: '900000000', items: 2, fixedVnd: '900000000', variableVnd: '0' },
      { group: 'SERVICE', amountVnd: '1500000000', items: 4, fixedVnd: '900000000', variableVnd: '600000000' },
    ],
    ...overrides,
  }
}

function buildAssumption(overrides: Record<string, unknown> = {}) {
  return {
    revision: 4,
    minimumOperationalPassengers: 350,
    forecastNetFareVnd: null,
    forecastAncillaryNetVnd: '400000',
    assumptionNote: 'Căn cứ kế hoạch thương mại Q4/2026',
    forecastRoomsByType: { BALCONY: 200, OCEAN_VIEW: 150 },
    forecastPackageCount: 300,
    forecastPackageNetVnd: null,
    forecastAvgOccupancy: null,
    derivedAvgOccupancy: '1.71',
    suggestedPackageCount: 300,
    packageOptions: [
      {
        packageId: 'pkg-1',
        packageCode: 'PKG-ALL-DINING',
        packageName: 'Gói Ẩm thực Trải nghiệm',
        netPriceVnd: '2100000',
        status: 'ACTIVE',
      },
    ],
    blockers: [],
    ...overrides,
  }
}

test('ECO-R1 Flow A–C: CRM Economics without CABIN_READ uses inventory-summary, renders overview card, saves derived assumption, and passes 5-viewport visual audit', async ({ page }) => {
  ensureShotDir()
  const requests: string[] = []
  let savedPayload: Record<string, unknown> | null = null
  let assumptionState = buildAssumption()

  await seedSession(page, {
    id: 'crm-user-1',
    username: 'crm_manager',
    fullName: 'Nguyễn Quản Lý Lịch Trình',
    roles: ['CRUISE_MANAGER'],
  })

  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const key = `${route.request().method()} ${url.pathname}`
    requests.push(key)

    // Assert NO /cabins/by-ship/ request is ever made!
    if (url.pathname.includes('/cabins/by-ship/')) {
      return jsonError(route, 403, 'CABIN_READ_FORBIDDEN', 'CRM must not call /cabins/by-ship/!')
    }

    if (url.pathname === '/api/auth/me') {
      return jsonOk(route, {
        userId: 'crm-user-1',
        username: 'crm_manager',
        fullName: 'Nguyễn Quản Lý Lịch Trình',
        roles: ['CRUISE_MANAGER'],
        effectivePermissions: [
          'CRUISE_READ',
          'CRUISE_UPDATE_DRAFT',
          'CRUISE_PREPARATION_SUBMIT',
        ],
      })
    }
    if (url.pathname === '/api/notifications/unread-count') return jsonOk(route, { count: 0 })
    if (url.pathname === '/api/notifications/stream') return route.fulfill({ status: 200, contentType: 'text/event-stream', body: '' })
    if (url.pathname === `/api/cruise/${CRUISE_ID}`) return jsonOk(route, buildCruiseDetail())
    if (url.pathname === `/api/cruise/${CRUISE_ID}/inventory-summary`) return jsonOk(route, buildInventorySummary())
    if (url.pathname === `/api/ships/${SHIP_ID}` || url.pathname === `/api/ship/${SHIP_ID}`) {
      return jsonOk(route, { shipId: SHIP_ID, shipCode: 'SHP-01', shipName: 'MV OceVie Horizon', status: 'IN_SERVICE', totalCapacity: 640, totalDecks: 6, commissionDate: null, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' })
    }
    if (url.pathname.endsWith('/operating-budget')) {
      return jsonOk(route, {
        cruiseId: CRUISE_ID,
        amountVnd: '2600000000',
        revision: 2,
        canEdit: true,
        updatedAt: '2026-12-08T00:00:00Z',
      })
    }
    if (url.pathname === `/api/cruises/${CRUISE_ID}/preparation/cost-lines`) return jsonOk(route, [])
    if (url.pathname === `/api/cruises/${CRUISE_ID}/preparation/economics-assumption`) {
      if (route.request().method() === 'PUT') {
        savedPayload = route.request().postDataJSON() as Record<string, unknown>
        assumptionState = {
          ...assumptionState,
          revision: assumptionState.revision + 1,
          forecastPackageCount: Number(savedPayload.forecastPackageCount ?? 0),
          forecastPackageNetVnd: (savedPayload.forecastPackageNetVnd as string | null) ?? null,
          assumptionNote: String(savedPayload.assumptionNote ?? ''),
        }
        return jsonOk(route, assumptionState)
      }
      return jsonOk(route, assumptionState)
    }
    if (url.pathname === `/api/cruises/${CRUISE_ID}/preparation/economics-forecast`) return jsonOk(route, buildForecast())
    if (url.pathname === `/api/cruises/${CRUISE_ID}/preparation/supply-costs`) {
      return jsonOk(route, { status: 'AVAILABLE', missingPriceCount: 0, totals: [{ currency: 'VND', component: 'ALL_IN', amount: '2400000000', assignments: 6 }], costGroups: [], totalCostVnd: '2400000000' })
    }
    if (url.pathname === `/api/cruise-plans/${CRUISE_ID}/cabin-rate-proposals`) {
      return jsonOk(route, [
        { cabinType: 'BALCONY', nights: 2, nightlyAmountVnd: '3000000', proposedRoomAmountVnd: '6000000', enteredRoomAmountVnd: '6000000', sourceNote: null, reason: null, revision: 1, adjustmentPercent: null, stale: false },
        { cabinType: 'OCEAN_VIEW', nights: 2, nightlyAmountVnd: '3000000', proposedRoomAmountVnd: '6000000', enteredRoomAmountVnd: '6000000', sourceNote: null, reason: null, revision: 1, adjustmentPercent: null, stale: false },
      ])
    }
    if (url.pathname === `/api/cruise-plans/${CRUISE_ID}`) {
      return jsonOk(route, {
        cruiseId: CRUISE_ID,
        cruiseCode: 'CR-ECO-2026-01',
        cruiseName: 'Hành trình Vịnh Hạ Long ECO-R1',
        planStatus: 'DRAFT',
        readyStatus: 'NOT_READY',
        readyNeedsRefresh: false,
        submittedAt: null,
        reviewedAt: null,
        readyAt: null,
        revision: 3,
        fingerprint: 'fp-eco-r1-001',
        submittedRevision: null,
        submittedBy: null,
        submittedSnapshot: null,
        unifiedPackageReview: false,
        cruisePackagePricing: false,
        planBlockers: ['ECONOMICS_FORECAST_INVALID'],
        readyBlockers: [],
        allowedActions: ['submit'],
        windows: {
          expectedRevision: 1,
          bookingOpensAt: null,
          bookingClosesAt: null,
          guidanceOpensAt: null,
          guidanceClosesAt: null,
        },
        staffingApproval: null,
        programIssues: [],
      })
    }
    if (url.pathname.startsWith('/api/')) {
      return jsonOk(route, [])
    }
    return route.continue()
  })

  await page.goto(`/cruise-management/cruises/${CRUISE_ID}?section=overview&focus=crm-economics`)
  await expect(page.getByText('Đủ dữ liệu dự báo')).toBeVisible()
  await expect(page.getByText('3.120.000.000 ₫')).toBeVisible()
  await expect(page.getByText('720.000.000 ₫')).toBeVisible()
  await expect(page.getByText('23,08%')).toBeVisible()
  await expect(page.getByText('1,71 khách/phòng').first()).toBeVisible()
  await expect(page.getByText('20 đơn / 180 đôi')).toBeVisible()

  // Verify GET /inventory-summary was called and NO /cabins/by-ship/ was called
  expect(requests.some(r => r === `GET /api/cruise/${CRUISE_ID}/inventory-summary`)).toBe(true)
  expect(requests.some(r => r.includes('/cabins/by-ship/'))).toBe(false)

  // Open assumption editor: verify avgOccupancy input is GONE, suggested count button exists, and single-bundle save omits manual net
  await page.getByRole('button', { name: 'Cập nhật giả định' }).click()
  await expect(page.getByText('Công suất bình quân (tự tính, chỉ đọc)')).toBeVisible()
  await expect(page.locator('input[name="avgOccupancy"]')).toHaveCount(0)
  await page.getByRole('button', { name: /Áp dụng số gói gợi ý/ }).click()
  await page.locator('textarea[name="note"]').fill('Xác nhận giả định ECO-R1')
  await page.getByRole('button', { name: 'Lưu thay đổi' }).click()
  await expect(page.getByText(/Đã xác minh độc lập giả định dự báo/)).toBeVisible()

  expect(savedPayload).not.toBeNull()
  expect(savedPayload?.forecastAvgOccupancy).toBeNull()
  expect(savedPayload?.forecastPackageCount).toBe(300)
  expect(savedPayload?.forecastPackageNetVnd).toBeNull()
  expect(Object.hasOwn(savedPayload ?? {}, 'forecastPackageId')).toBe(false)
  // HF04: Verify independent GET assumption and GET forecast ran after PUT
  const putIdx = requests.lastIndexOf(`PUT /api/cruises/${CRUISE_ID}/preparation/economics-assumption`)
  expect(putIdx).toBeGreaterThan(-1)
  expect(requests.slice(putIdx + 1)).toContain(`GET /api/cruises/${CRUISE_ID}/preparation/economics-assumption`)
  expect(requests.slice(putIdx + 1)).toContain(`GET /api/cruises/${CRUISE_ID}/preparation/economics-forecast`)

  // 5-viewport visual audit + zero horizontal overflow
  const viewports = [
    { name: '1440x900', width: 1440, height: 900 },
    { name: '1280x800', width: 1280, height: 800 },
    { name: '1024x768', width: 1024, height: 768 },
    { name: '768x1024', width: 768, height: 1024 },
    { name: '390x844', width: 390, height: 844 },
  ]
  for (const vp of viewports) {
    await page.setViewportSize({ width: vp.width, height: vp.height })
    await page.waitForTimeout(150)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow, `Zero horizontal overflow at ${vp.name}`).toBeLessThanOrEqual(1)
    await page.screenshot({ path: path.join(SHOT_DIR, `eco-r1-economics-${vp.name}.png`), fullPage: false })
  }
})

test('ECO-R1 Flow G: Supplier commercial default vs scoped internal query & identity-specific delete recovery', async ({ page }) => {
  ensureShotDir()
  const supplierRequests: string[] = []
  let deleteProbeMode: 'FOUND' | 'NOT_FOUND' = 'FOUND'

  await seedSession(page, {
    id: 'ops-user-1',
    username: 'ops_manager',
    fullName: 'Trần Quản Lý Vận Hành',
    roles: ['OPERATIONS_MANAGER'],
  })

  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (!url.pathname.startsWith('/api/')) return route.continue()

    if (url.pathname === '/api/auth/me') {
      return jsonOk(route, {
        userId: 'ops-user-1',
        username: 'ops_manager',
        fullName: 'Trần Quản Lý Vận Hành',
        roles: ['OPERATIONS_MANAGER'],
        effectivePermissions: [
          'SUPPLIER_READ',
          'SUPPLIER_UPDATE',
          'SUPPLIER_VERIFY',
          'SUPPLIER_STATUS_CHANGE',
          'SUPPLIER_DELETE',
        ],
      })
    }
    if (url.pathname === '/api/notifications/unread-count') return jsonOk(route, { count: 0 })
    if (url.pathname === '/api/notifications/stream') return route.fulfill({ status: 200, contentType: 'text/event-stream', body: '' })

    if (url.pathname === '/api/suppliers') {
      supplierRequests.push(`GET ${url.pathname}${url.search}`)
      if (url.searchParams.get('includeInternal') === 'true' && url.searchParams.get('supplierType') === 'INTERNAL_SHIP') {
        return jsonOk(route, [
          {
            supplierId: 'sup-int-01',
            supplierName: 'Mini Ship Nội Bộ 01',
            supplierType: 'INTERNAL_SHIP',
            contactName: 'Đội tàu',
            contactPhone: null,
            contactEmail: null,
            status: 'ACTIVE',
            verificationStatus: 'VERIFIED',
            verifiedAt: null,
            verifiedBy: null,
            verificationNotes: null,
            notes: null,
            createdAt: '2026-12-01T00:00:00Z',
            updatedAt: '2026-12-09T00:00:00Z',
          },
        ])
      }
      return jsonOk(route, [
        {
          supplierId: 'sup-ext-01',
          supplierName: 'Công ty Dịch vụ Biển Xanh',
          supplierType: 'SERVICE_ACTIVITY',
          contactName: 'Lê Văn B',
          contactPhone: '0901234567',
          contactEmail: 'contact@bienxanh.vn',
          status: 'INACTIVE',
          verificationStatus: 'PENDING',
          verifiedAt: null,
          verifiedBy: null,
          verificationNotes: null,
          notes: null,
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-09T00:00:00Z',
        },
      ])
    }

    if (url.pathname === '/api/suppliers/classifications') {
      supplierRequests.push(`GET ${url.pathname}${url.search}`)
      return jsonOk(route, [])
    }

    if (url.pathname === '/api/suppliers/sup-ext-01' && route.request().method() === 'DELETE') {
      supplierRequests.push('DELETE /api/suppliers/sup-ext-01')
      // Simulate unknown network/502 outcome
      return jsonError(route, 502, 'GATEWAY_ERROR', 'Bad Gateway')
    }

    if (url.pathname === '/api/suppliers/sup-ext-01' && route.request().method() === 'GET') {
      supplierRequests.push('GET /api/suppliers/sup-ext-01')
      if (deleteProbeMode === 'NOT_FOUND') {
        return jsonError(route, 404, 'SUPPLIER_NOT_FOUND', 'Not found')
      }
      return jsonOk(route, {
        supplierId: 'sup-ext-01',
        supplierName: 'Công ty Dịch vụ Biển Xanh',
        supplierType: 'SERVICE_ACTIVITY',
        contactName: 'Lê Văn B',
        contactPhone: '0901234567',
        contactEmail: 'contact@bienxanh.vn',
        status: 'INACTIVE',
        verificationStatus: 'PENDING',
        verifiedAt: null,
        verifiedBy: null,
        verificationNotes: null,
        notes: null,
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-09T00:00:00Z',
      })
    }

    return jsonOk(route, [])
  })

  await page.goto('/operations/suppliers')
  await expect(page.getByText('Công ty Dịch vụ Biển Xanh')).toBeVisible()
  expect(supplierRequests).toContain('GET /api/suppliers')

  // Switch to INTERNAL_SHIP scope: verify includeInternal=true&supplierType=INTERNAL_SHIP and NO extra /classifications call
  const clsBefore = supplierRequests.filter(r => r.includes('/classifications')).length
  await page.locator('#ops-suppliers-scope').selectOption('INTERNAL_SHIP')
  await expect(page.getByText('Mini Ship Nội Bộ 01')).toBeVisible()
  await expect(page.getByText('Đang xem phạm vi quản trị riêng')).toBeVisible()
  expect(supplierRequests.some(r => r.includes('includeInternal=true') && r.includes('supplierType=INTERNAL_SHIP'))).toBe(true)
  const clsAfter = supplierRequests.filter(r => r.includes('/classifications')).length
  expect(clsAfter).toBe(clsBefore)

  await page.screenshot({ path: path.join(SHOT_DIR, 'eco-r1-suppliers-internal-scope-1440x900.png'), fullPage: false })

  // Switch back to COMMERCIAL and test identity-specific delete reconciliation (502 -> GET 200 keeps lock -> GET 404 clears lock)
  await page.locator('#ops-suppliers-scope').selectOption('COMMERCIAL')
  await expect(page.getByText('Công ty Dịch vụ Biển Xanh')).toBeVisible()
  await page.getByRole('button', { name: 'Thao tác khác cho Công ty Dịch vụ Biển Xanh' }).click()
  await page.getByRole('menuitem', { name: 'Xóa nhà cung ứng' }).click()
  await page.getByRole('button', { name: 'Xóa nhà cung ứng' }).click()
  await expect(page.getByText('Cần đối chiếu trạng thái trước khi thao tác tiếp')).toBeVisible()

  // First probe returns 200 FOUND -> lock MUST remain
  await page.getByRole('button', { name: 'Đọc lại từ máy chủ' }).click()
  await expect(page.getByText(/vẫn tồn tại trên máy chủ/)).toBeVisible()
  await expect(page.getByText('Cần đối chiếu trạng thái trước khi thao tác tiếp')).toBeVisible()
  expect(supplierRequests).toContain('GET /api/suppliers/sup-ext-01')

  // Second probe returns 404 NOT_FOUND -> verified deleted, lock cleared
  deleteProbeMode = 'NOT_FOUND'
  await page.getByRole('button', { name: 'Đọc lại từ máy chủ' }).click()
  await expect(page.getByText(/đã được xóa \(404 theo định danh\)/)).toBeVisible()
})

test('ECO-HF01 & HF04 Flow HF-A & HF-D: Invalid room mix (350 rooms > 300 pax, minOps=0) blocks PUT; accepted PUT + forecast GET 503 preserves lock and GET-only retry clears it', async ({ page }) => {
  ensureShotDir()
  let putCount = 0
  let failForecastAfterPut = true
  let assumptionState = buildAssumption({
    revision: 4,
    forecastRoomsByType: { BALCONY: 150, OCEAN_VIEW: 100 },
    forecastPackageCount: 200,
    forecastPackageNetVnd: '2100000',
  })

  await seedSession(page, {
    id: 'crm-user-hf',
    username: 'crm_hf',
    fullName: 'Nguyễn CRM Hotfix',
    roles: ['CRUISE_MANAGER'],
  })

  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (!url.pathname.startsWith('/api/')) return route.continue()

    if (url.pathname === '/api/auth/me') {
      return jsonOk(route, {
        userId: 'crm-user-hf',
        username: 'crm_hf',
        fullName: 'Nguyễn CRM Hotfix',
        roles: ['CRUISE_MANAGER'],
        effectivePermissions: ['CRUISE_READ', 'CRUISE_UPDATE_DRAFT', 'CRUISE_PREPARATION_SUBMIT'],
      })
    }
    if (url.pathname === '/api/notifications/unread-count') return jsonOk(route, { count: 0 })
    if (url.pathname === '/api/notifications/stream') return route.fulfill({ status: 200, contentType: 'text/event-stream', body: '' })
    if (url.pathname === `/api/cruise/${CRUISE_ID}`) return jsonOk(route, buildCruiseDetail(300, 12))
    if (url.pathname === `/api/cruise/${CRUISE_ID}/inventory-summary`) return jsonOk(route, buildInventorySummary())
    if (url.pathname === `/api/ships/${SHIP_ID}` || url.pathname === `/api/ship/${SHIP_ID}`) {
      return jsonOk(route, { shipId: SHIP_ID, shipCode: 'SHP-01', shipName: 'MV OceVie Horizon', status: 'IN_SERVICE', totalCapacity: 640, totalDecks: 6, commissionDate: null, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' })
    }
    if (url.pathname.endsWith('/operating-budget')) {
      return jsonOk(route, { cruiseId: CRUISE_ID, amountVnd: '2600000000', revision: 2, canEdit: true, updatedAt: '2026-12-08T00:00:00Z' })
    }
    if (url.pathname === `/api/cruises/${CRUISE_ID}/preparation/cost-lines`) return jsonOk(route, [])
    if (url.pathname === `/api/cruises/${CRUISE_ID}/preparation/economics-assumption`) {
      if (route.request().method() === 'PUT') {
        putCount += 1
        const body = route.request().postDataJSON() as Record<string, unknown>
        assumptionState = {
          ...assumptionState,
          revision: assumptionState.revision + 1,
          forecastRoomsByType: body.forecastRoomsByType as Record<string, number>,
          minimumOperationalPassengers: (body.minimumOperationalPassengers as number | null) ?? null,
          forecastPackageCount: (body.forecastPackageCount as number | null) ?? null,
          forecastPackageNetVnd: (body.forecastPackageNetVnd as string | null) ?? null,
          assumptionNote: String(body.assumptionNote ?? ''),
        }
        return jsonOk(route, assumptionState)
      }
      return jsonOk(route, assumptionState)
    }
    if (url.pathname === `/api/cruises/${CRUISE_ID}/preparation/economics-forecast`) {
      if (putCount > 0 && failForecastAfterPut) {
        return jsonError(route, 503, 'SERVICE_UNAVAILABLE', 'Forecast service temporarily unavailable')
      }
      return jsonOk(route, buildForecast({ passengers: 300, plannedRoomsTotal: 250, packagePriceBasis: 'CRUISE_BUNDLE' }))
    }
    if (url.pathname === `/api/cruises/${CRUISE_ID}/preparation/supply-costs`) {
      return jsonOk(route, { status: 'AVAILABLE', missingPriceCount: 0, totals: [], costGroups: [], totalCostVnd: '2400000000' })
    }
    if (url.pathname === `/api/cruise-plans/${CRUISE_ID}/cabin-rate-proposals`) {
      return jsonOk(route, [
        { cabinType: 'BALCONY', nights: 2, nightlyAmountVnd: '3000000', proposedRoomAmountVnd: '6000000', enteredRoomAmountVnd: '6000000', sourceNote: null, reason: null, revision: 1, adjustmentPercent: null, stale: false },
        { cabinType: 'OCEAN_VIEW', nights: 2, nightlyAmountVnd: '3000000', proposedRoomAmountVnd: '6000000', enteredRoomAmountVnd: '6000000', sourceNote: null, reason: null, revision: 1, adjustmentPercent: null, stale: false },
      ])
    }
    if (url.pathname === `/api/cruise-plans/${CRUISE_ID}`) {
      return jsonOk(route, {
        cruiseId: CRUISE_ID,
        cruiseCode: 'CR-ECO-2026-01',
        cruiseName: 'Hành trình Vịnh Hạ Long ECO-R1',
        planStatus: 'DRAFT',
        readyStatus: 'NOT_READY',
        readyNeedsRefresh: false,
        submittedAt: null,
        reviewedAt: null,
        readyAt: null,
        revision: 3,
        fingerprint: 'fp-eco-hf-001',
        submittedRevision: null,
        submittedBy: null,
        submittedSnapshot: null,
        unifiedPackageReview: false,
        cruisePackagePricing: false,
        planBlockers: [],
        readyBlockers: [],
        allowedActions: ['submit'],
        windows: { expectedRevision: 1, bookingOpensAt: null, bookingClosesAt: null, guidanceOpensAt: null, guidanceClosesAt: null },
        staffingApproval: null,
        programIssues: [],
      })
    }
    return jsonOk(route, [])
  })

  await page.goto(`/cruise-management/cruises/${CRUISE_ID}?section=overview&focus=crm-economics`)
  await expect(page.getByRole('button', { name: 'Cập nhật giả định' })).toBeVisible()
  await page.getByRole('button', { name: 'Cập nhật giả định' }).click()

  // Flow HF-A: Enter 350 rooms for 300 pax + minimumOperationalPassengers = 0 -> blocked before PUT!
  await page.locator('input[name="room:BALCONY"]').fill('200')
  await page.locator('input[name="room:OCEAN_VIEW"]').fill('150')
  await page.locator('input[name="minimum"]').fill('0')
  await page.getByRole('button', { name: 'Lưu thay đổi' }).click()
  await expect(page.getByText(/không được lớn hơn số khách dự kiến/).first()).toBeVisible()
  await expect(page.getByText(/phải lớn hơn 0/)).toBeVisible()
  expect(putCount).toBe(0)

  // Fix inputs to valid 250 rooms (150+100), minOps=150, explicit packageCount=0 (normalizes net to 0) -> PUT accepted, forecast GET 503!
  await page.locator('input[name="room:BALCONY"]').fill('150')
  await page.locator('input[name="room:OCEAN_VIEW"]').fill('100')
  await page.locator('input[name="minimum"]').fill('150')
  await page.locator('input[name="packageCount"]').fill('0')
  await page.locator('textarea[name="note"]').fill('Kiểm thử HF-D readback 503')
  await page.getByRole('button', { name: 'Lưu thay đổi' }).click()

  // Flow HF-D: PUT succeeded (count=1), forecast GET failed 503 -> pending readback notice shown, write button hidden/locked
  await expect(page.getByText('Giả định đã tiếp nhận — chờ xác minh dữ liệu đọc lại')).toBeVisible()
  await expect(page.getByText(/Giả định đã được máy chủ tiếp nhận\. Kết quả dự báo mới chưa được xác minh/)).toBeVisible()
  expect(putCount).toBe(1)
  await expect(page.getByRole('button', { name: 'Cập nhật giả định' })).toHaveCount(0)

  // GET-only retry succeeds with ZERO additional PUTs!
  failForecastAfterPut = false
  await page.getByRole('button', { name: 'Tải lại dữ liệu xác minh' }).click()
  await expect(page.getByText(/Đã xác minh độc lập giả định dự báo/)).toBeVisible()
  expect(putCount).toBe(1)
})
