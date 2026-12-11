import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SCREENSHOT_DIR = path.resolve(__dirname, '../../../reports/d05-ship-ops/screenshots')
mkdirSync(SCREENSHOT_DIR, { recursive: true })

const CRUISE_ID = '11111111-1111-4111-8111-111111111111'
const CRUISE_FIN_ID = '22222222-2222-4222-8222-222222222222'
const REQ_ID = '33333333-3333-4333-8333-333333333333'
const REQ_FIN_ID = '44444444-4444-4444-8444-444444444444'
const SHIP_ID = '55555555-5555-4555-8555-555555555555'
const AREA_OCEAN_ID = '66666666-6666-4666-8666-666666666661'
const AREA_BAR_ID = '66666666-6666-4666-8666-666666666662'
const POS_1_ID = '77777777-7777-4777-8777-777777777771'
const POS_2_ID = '77777777-7777-4777-8777-777777777772'
const SVC_1_ID = '88888888-8888-4888-8888-888888888881'
const SVC_2_ID = '88888888-8888-4888-8888-888888888882'
const SA_1_ID = '99999999-9999-4999-8999-999999999991'
const SA_2_ID = '99999999-9999-4999-8999-999999999992'
const SHIP_USER_ID = 'aaaa1111-1111-4111-8111-111111111111'
const OPS_USER_ID = 'bbbb1111-1111-4111-8111-111111111111'
const CRM_USER_ID = 'cccc1111-1111-4111-8111-111111111111'

async function seedSession(
  page: Page,
  actor: { id: string; username: string; fullName: string; roles: string[]; permissions: string[] },
) {
  const now = Date.now()
  const session = {
    accessToken: `fixture-token-${actor.id}`,
    expiresAt: now + 3600_000,
    refreshAt: now + 3000_000,
    user: {
      id: actor.id,
      username: actor.username,
      fullName: actor.fullName,
      roles: actor.roles,
    },
  }
  await page.addInitScript(
    ({ s }) => {
      sessionStorage.setItem('ocevie.admin.auth.session.v1', JSON.stringify(s))
    },
    { s: session },
  )
}

function baseStaffingRequest(overrides: Record<string, unknown> = {}) {
  return {
    id: REQ_ID,
    cruiseId: CRUISE_ID,
    cruiseCode: 'CR-2026-001',
    cruiseName: 'Hành trình Vịnh Hạ Long',
    departure: '2026-12-20T08:00:00Z',
    returning: '2026-12-22T17:00:00Z',
    workflowVersion: 'V3',
    status: 'PENDING_SHIP_REVIEW',
    revision: 10,
    scheduleRevision: 4,
    activeAreaIds: [AREA_OCEAN_ID],
    hrBeforeShip: true,
    shipPlanStale: false,
    needs: [],
    serviceNeeds: [],
    ...overrides,
  }
}

function baseReviewDetails(overrides: Record<string, unknown> = {}) {
  const { request: reqOverrides, ...rest } = overrides
  const req = baseStaffingRequest((reqOverrides as Record<string, unknown>) ?? {})
  return {
    request: req,
    ship: { shipId: SHIP_ID, name: 'OceVie Explorer', status: 'ACTIVE', modelId: 'model-1' },
    shipPlanReady: true,
    canReturnToAsm: true,
    areas: [
      {
        areaId: AREA_OCEAN_ID,
        name: 'Nhà hàng Ocean',
        terminals: [{ terminalId: POS_1_ID, name: 'POS-01', code: 'P01', enabled: true }],
        eligibleTerminals: [
          { terminalId: POS_1_ID, name: 'POS-01', code: 'P01', enabled: true },
          { terminalId: POS_2_ID, name: 'POS-02', code: 'P02', enabled: true },
        ],
      },
      {
        areaId: AREA_BAR_ID,
        name: 'Quầy giải khát',
        terminals: [],
        eligibleTerminals: [
          { terminalId: POS_1_ID, name: 'POS-01', code: 'P01', enabled: true },
          { terminalId: POS_2_ID, name: 'POS-02', code: 'P02', enabled: true },
        ],
      },
    ],
    terminalOptions: [
      {
        terminalId: POS_1_ID,
        name: 'POS-01',
        code: 'P01',
        enabled: true,
        areaId: AREA_OCEAN_ID,
        areaName: 'Nhà hàng Ocean',
        deckId: 'deck-2',
        deckName: 'Boong 2',
        placementStatus: 'ASSIGNED',
      },
      {
        terminalId: POS_2_ID,
        name: 'POS-02',
        code: 'P02',
        enabled: true,
        areaId: null,
        areaName: null,
        deckId: null,
        deckName: null,
        placementStatus: 'UNASSIGNED',
      },
    ],
    plannedServices: [
      {
        serviceId: SVC_1_ID,
        name: 'Buffet Hải Sản',
        requiresPos: true,
        canBuyOnboard: true,
        eligibleAreaIds: [AREA_OCEAN_ID, AREA_BAR_ID],
        placements: [{ areaId: AREA_OCEAN_ID, terminalId: POS_1_ID }],
        eligiblePlacements: [{ areaId: AREA_OCEAN_ID, terminalId: POS_1_ID }],
        configuredPlacements: [{ areaId: AREA_OCEAN_ID, terminalId: POS_1_ID }],
        assignmentOptions: [
          {
            deckId: 'deck-2',
            deckName: 'Boong 2',
            areaId: AREA_OCEAN_ID,
            areaName: 'Nhà hàng Ocean',
            terminalId: POS_1_ID,
            terminalName: 'POS-01',
            assignable: true,
            blockers: [],
            availableActions: ['ASSIGN_SERVICE'],
          },
        ],
        supplyAssignments: [
          {
            supplyAssignmentId: SA_1_ID,
            scheduleId: 'sched-1',
            serviceId: SVC_1_ID,
            supplierId: 'sup-1',
            supplierName: 'Đối tác Ẩm thực A',
            offeringId: 'off-1',
            fulfillmentMode: 'HYBRID',
            assignmentRevision: 2,
            status: 'CONFIRMED',
            areaId: AREA_OCEAN_ID,
            terminalId: POS_1_ID,
            inheritedStationId: null,
            inheritedAreaId: null,
            inheritedTerminalId: null,
            effectiveAreaId: AREA_OCEAN_ID,
            effectiveTerminalId: POS_1_ID,
            placementValid: true,
            blockers: [],
            eligibleOptions: [],
          },
          {
            supplyAssignmentId: SA_2_ID,
            scheduleId: 'sched-1',
            serviceId: SVC_1_ID,
            supplierId: 'sup-2',
            supplierName: 'Đối tác Đồ uống B',
            offeringId: 'off-2',
            fulfillmentMode: 'SERVICE_ONLY',
            assignmentRevision: 1,
            status: 'CONFIRMED',
            areaId: AREA_OCEAN_ID,
            terminalId: POS_1_ID,
            inheritedStationId: null,
            inheritedAreaId: null,
            inheritedTerminalId: null,
            effectiveAreaId: AREA_OCEAN_ID,
            effectiveTerminalId: POS_1_ID,
            placementValid: true,
            blockers: [],
            eligibleOptions: [],
          },
        ],
      },
      {
        serviceId: SVC_2_ID,
        name: 'Phòng trà thư giãn',
        requiresPos: false,
        canBuyOnboard: false,
        eligibleAreaIds: [AREA_OCEAN_ID],
        placements: [{ areaId: AREA_OCEAN_ID, terminalId: null }],
        eligiblePlacements: [],
        configuredPlacements: [],
        assignmentOptions: [],
        supplyAssignments: [],
      },
    ],
    activities: [{ kind: 'ONBOARD', activityId: 'act-1', name: 'Nhạc Acoustic buổi tối', staffIds: [] }],
    ...rest,
  }
}

function baseResourceHealth() {
  return {
    requestId: REQ_ID,
    cruiseId: CRUISE_ID,
    sharedPhysicalResources: [
      {
        physicalResourceId: AREA_OCEAN_ID,
        areaName: 'Nhà hàng Ocean',
        serviceIds: [SVC_1_ID, SVC_2_ID],
        terminalIds: [POS_1_ID],
        capacityPoolCount: 2,
      },
    ],
    historicalStaffConflicts: [
      {
        userId: 'dddd1111-1111-4111-8111-111111111111',
        serviceIds: [SVC_1_ID, SVC_2_ID],
      },
    ],
  }
}

test('D05-E01..E08: Ship Manager inbox keeps PENDING_FINANCE non-actionable, renders Resource Health, area removal impact, and durable recovery across reload', async ({ page }) => {
  const shipActor = {
    id: SHIP_USER_ID,
    username: 'ship_manager',
    fullName: 'Quản lý tàu',
    roles: ['SHIP_MANAGER'],
    permissions: ['CRUISE_READ', 'CRUISE_PREPARATION_READ', 'CRUISE_PREPARATION_SUBMIT', 'SHIP_READ', 'POS_READ'],
  }
  await seedSession(page, shipActor)

  let rev = 10
  let status = 'PENDING_SHIP_REVIEW'
  let failReviewAfterReload = false
  let shipCheckedCalls = 0
  const unexpectedCalls: string[] = []

  await page.route('**/api/**', async route => {
    const req = route.request()
    const url = new URL(req.url())
    const p = url.pathname
    if (!p.startsWith('/api/')) return route.continue()

    if (p === '/api/auth/refresh' && req.method() === 'POST') {
      return route.fulfill({
        json: {
          success: true,
          data: {
            accessToken: `fixture-token-${shipActor.id}`,
            tokenType: 'Bearer',
            expiresIn: 3600,
            userId: shipActor.id,
            username: shipActor.username,
            roles: shipActor.roles,
          },
        },
      })
    }
    if (p === '/api/auth/me') {
      return route.fulfill({
        json: {
          success: true,
          data: {
            userId: shipActor.id,
            username: shipActor.username,
            fullName: shipActor.fullName,
            roles: shipActor.roles,
            effectivePermissions: shipActor.permissions,
          },
        },
      })
    }
    if (p === '/api/cruise-work/inbox' || p === '/api/cruise/service-locations/inbox') {
      return route.fulfill({ json: { success: true, data: [] } })
    }
    if (p === '/api/cruises/staffing-requests/inbox') {
      return route.fulfill({
        json: {
          success: true,
          data: [
            baseStaffingRequest({ revision: rev, status }),
            baseStaffingRequest({
              id: REQ_FIN_ID,
              cruiseId: CRUISE_FIN_ID,
              cruiseCode: 'CR-2026-FIN',
              cruiseName: 'Chuyến đang chờ Tài chính',
              status: 'PENDING_FINANCE',
              revision: 4,
            }),
          ],
        },
      })
    }
    if (p === '/api/cruises/staffing-requests/pipeline') {
      return route.fulfill({
        json: {
          success: true,
          data: [baseStaffingRequest({ revision: rev, status })],
        },
      })
    }
    if (p === `/api/cruises/staffing-requests/${REQ_ID}`) {
      return route.fulfill({ json: { success: true, data: baseStaffingRequest({ revision: rev, status }) } })
    }
    if (p === `/api/cruises/staffing-requests/${REQ_ID}/review-details`) {
      if (failReviewAfterReload) {
        return route.fulfill({ status: 503, json: { success: false, message: 'Temporary outage' } })
      }
      return route.fulfill({ json: { success: true, data: baseReviewDetails({ request: { revision: rev, status } }) } })
    }
    if (p === `/api/cruises/staffing-requests/${REQ_ID}/resource-health`) {
      return route.fulfill({ json: { success: true, data: baseResourceHealth() } })
    }
    if (p === '/api/notifications/unread-count') {
      return route.fulfill({ json: { success: true, data: { count: 0 } } })
    }
    if (p === '/api/notifications/stream') {
      return route.fulfill({ status: 204, body: '' })
    }
    if (p === `/api/cruise-plans/${CRUISE_ID}/preparation` || p === `/api/cruise/${CRUISE_ID}/preparation`) {
      return route.fulfill({
        json: {
          success: true,
          data: {
            cruiseId: CRUISE_ID,
            coordinatorUserId: CRM_USER_ID,
            sections: [
              {
                sectionCode: 'TECHNICAL_NAUTICAL',
                sectionName: 'Kỹ thuật & Hàng hải',
                ownerRole: 'SHIP_MANAGER',
                status: 'CONFIRMED',
                revision: 1,
                evidence: 'Đã kiểm tra kỹ thuật',
                returnReason: null,
                allowedActions: [],
              },
            ],
          },
        },
      })
    }
    if (p === `/api/cruises/staffing-requests/${REQ_ID}/SHIP_CHECKED` && req.method() === 'POST') {
      shipCheckedCalls += 1
      rev += 1
      status = 'SHIP_REVIEWED'
      return route.fulfill({ json: { success: true, data: baseStaffingRequest({ revision: rev, status }) } })
    }

    unexpectedCalls.push(`${req.method()} ${p}`)
    return route.fulfill({ status: 404, json: { success: false, message: `Unexpected fixture route: ${p}` } })
  })

  // 1. Ship Manager Inbox
  await page.goto('/ship-management/staffing-reviews')
  await expect(page.getByRole('heading', { name: 'Phương án phục vụ chuyến' })).toBeVisible()
  await expect(page.getByText('CR-2026-001')).toBeVisible()
  // PENDING_FINANCE is NOT in default "Cần xử lý" tab
  await expect(page.getByText('CR-2026-FIN')).toHaveCount(0)

  // 2. Open Detail & verify Resource Health (non-blocking) + Area removal impact
  await page.goto(`/ship-management/staffing-reviews?cruiseId=${CRUISE_ID}&requestId=${REQ_ID}&section=staffing`)
  await expect(page.getByRole('heading', { name: 'Tình trạng tài nguyên dùng chung' })).toBeVisible()
  await expect(page.getByText(/Nhóm sức chứa vật lý: 2/)).toBeVisible()
  await expect(page.getByText(/không chứng minh trùng khung giờ vận hành đồng thời/i)).toBeVisible()

  // Deselect active area -> verify area removal impact notice
  const oceanCheckbox = page.getByLabel('Nhà hàng Ocean')
  await oceanCheckbox.uncheck()
  await expect(page.getByText('Kiểm tra ảnh hưởng khi bỏ khu vực đang mở')).toBeVisible()
  await expect(page.getByText(/POS-01 \(Nhà hàng Ocean\)/)).toBeVisible()
  await expect(page.getByText(/Dịch vụ đang bố trí tại khu vực bị bỏ chọn.*Buffet Hải Sản/)).toBeVisible()
  await page.getByRole('button', { name: 'Bỏ lựa chọn chưa lưu' }).click()

  // Capture desktop & responsive screenshots
  for (const vp of [
    { name: '1440x900', width: 1440, height: 900 },
    { name: '1280x800', width: 1280, height: 800 },
    { name: '1024x768', width: 1024, height: 768 },
    { name: '768x1024', width: 768, height: 1024 },
    { name: '390x844', width: 390, height: 844 },
  ]) {
    await page.setViewportSize({ width: vp.width, height: vp.height })
    await page.waitForTimeout(150)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow, `Horizontal overflow at ${vp.name}`).toBeLessThanOrEqual(2)
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, `ship-v3-review-${vp.name}.png`), fullPage: false })
  }
  await page.setViewportSize({ width: 1280, height: 800 })

  // 3. Durable pending recovery across reload (even if review-details fails with 503 after reload)
  await page.evaluate(
    ({ actorId, cruiseId, requestId }) => {
      const key = `casms:ship-v3-pending:${actorId}:${cruiseId}:${requestId}`
      localStorage.setItem(
        key,
        JSON.stringify({
          operationId: 'op-reload-1',
          actorId,
          cruiseId,
          requestId,
          workflowVersion: 'V3',
          expectedRevision: 9,
          beforeStatus: 'PENDING_SHIP_REVIEW',
          completedSteps: ['Đã mở Nhà hàng Ocean'],
          unresolvedLabel: 'Đã gắn POS-01',
          acknowledged: false,
          createdAt: '2026-12-09T06:00:00.000Z',
          kind: 'plan',
          target: { op: 'ASSIGN_POS', areaId: '66666666-6666-4666-8666-666666666661', terminalId: '77777777-7777-4777-8777-777777777771' },
        }),
      )
    },
    { actorId: SHIP_USER_ID, cruiseId: CRUISE_ID, requestId: REQ_ID },
  )
  failReviewAfterReload = true
  await page.reload()
  await expect(page.getByText('Chưa xác minh xong thao tác')).toBeVisible()
  await expect(page.getByText(/Đã gắn POS-01/)).toBeVisible()
  await expect(page.getByText(/Các bước trước đó đã xác nhận: Đã mở Nhà hàng Ocean/)).toBeVisible()
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'ship-v3-durable-recovery-1280x800.png') })

  // Now recover cleanly from server
  failReviewAfterReload = false
  await page.getByRole('button', { name: 'Đối chiếu với máy chủ' }).click()
  await expect(page.getByText(/Dữ liệu hiện hành đã ghi nhận kết quả: Đã gắn POS-01/)).toBeVisible()

  // 4. Execute SHIP_CHECKED handoff (even with ResourceHealth shared resources & historical conflicts present -> non-blocking!)
  await page.getByRole('button', { name: 'Xác nhận phương án tàu' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Xác nhận' }).click()
  await expect(page.getByText(/Đã xác nhận phương án tàu/)).toBeVisible()
  expect(shipCheckedCalls).toBe(1)
  expect(unexpectedCalls).toEqual([])
})

test('D05-E45..E55: OPS atomic approval persists intent before POST, blocks false confirmation when linked staffing is unverified, and reconciles cleanly without duplicate POST', async ({ page }) => {
  const opsActor = {
    id: OPS_USER_ID,
    username: 'ops_manager',
    fullName: 'Quản lý vận hành',
    roles: ['OPERATIONS_MANAGER'],
    permissions: ['CRUISE_READ', 'ITINERARY_APPROVE', 'CRUISE_VALIDATE', 'CRUISE_PREPARATION_READ', 'CRUISE_PREPARATION_CONFIRM', 'REGULATION_READ'],
  }
  await seedSession(page, opsActor)

  let approveCalls = 0
  let planRev = 5
  let planStatus = 'SUBMITTED'
  let staffingStatus = 'PLANNER_CONFIRMED'
  let staffingRev = 14
  let returnUnverifiedStaffingOnFirstReadback = true

  function currentPlanView() {
    return {
      cruiseId: CRUISE_ID,
      revision: planRev,
      submittedRevision: 5,
      cruiseCode: 'CR-2026-001',
      cruiseName: 'Hành trình Vịnh Hạ Long',
      shipId: SHIP_ID,
      shipName: 'OceVie Explorer',
      departureDatetime: '2026-12-20T08:00:00Z',
      submittedBy: CRM_USER_ID,
      submittedByName: 'cruise_manager',
      submittedAt: '2026-12-09T01:00:00Z',
      reviewedBy: planStatus === 'APPROVED' ? OPS_USER_ID : null,
      reviewedAt: planStatus === 'APPROVED' ? '2026-12-09T02:00:00Z' : null,
      reason: null,
      planStatus,
      readyStatus: 'NOT_READY',
      readyBy: null,
      readyAt: null,
      unifiedPackageReview: false,
      cruisePackagePricing: false,
      submittedSnapshot: {
        cruise: { ship_id: SHIP_ID, cruise_code: 'CR-2026-001', name: 'Hành trình Vịnh Hạ Long' },
      },
      fingerprint: 'fp-d05-ops',
      planBlockers: [],
      readyBlockers: [],
      allowedActions: planStatus === 'SUBMITTED' ? ['APPROVE', 'REQUEST_REVISION', 'REJECT'] : ['SET_READY'],
      windows: {
        expectedRevision: 1,
        bookingOpensAt: '2026-12-10T00:00:00Z',
        bookingClosesAt: '2026-12-19T00:00:00Z',
        guidanceOpensAt: '2026-12-10T00:00:00Z',
        guidanceClosesAt: '2026-12-19T00:00:00Z',
      },
      staffingApproval: {
        requestId: REQ_ID,
        status: staffingStatus,
        revision: staffingRev,
        workflowVersion: 'V3',
      },
      recentEvents:
        planStatus === 'APPROVED'
          ? [{ eventId: 'ev-6', revision: 6, action: 'APPROVE', actorId: OPS_USER_ID, reason: null, occurredAt: '2026-12-09T02:00:00Z' }]
          : [{ eventId: 'ev-5', revision: 5, action: 'SUBMIT', actorId: CRM_USER_ID, reason: null, occurredAt: '2026-12-09T01:00:00Z' }],
    }
  }

  await page.route('**/api/**', async route => {
    const req = route.request()
    const p = new URL(req.url()).pathname
    if (!p.startsWith('/api/')) return route.continue()

    if (p === '/api/auth/refresh' && req.method() === 'POST') {
      return route.fulfill({
        json: {
          success: true,
          data: {
            accessToken: `fixture-token-${opsActor.id}`,
            tokenType: 'Bearer',
            expiresIn: 3600,
            userId: opsActor.id,
            username: opsActor.username,
            roles: opsActor.roles,
          },
        },
      })
    }
    if (p === '/api/auth/me') {
      return route.fulfill({
        json: {
          success: true,
          data: {
            userId: opsActor.id,
            username: opsActor.username,
            fullName: opsActor.fullName,
            roles: opsActor.roles,
            effectivePermissions: opsActor.permissions,
          },
        },
      })
    }
    if (p === `/api/cruise-plans/${CRUISE_ID}` && req.method() === 'GET') {
      if (approveCalls > 0 && returnUnverifiedStaffingOnFirstReadback) {
        // Simulate readback where plan is APPROVED but linked staffing is still PLANNER_CONFIRMED
        return route.fulfill({
          json: {
            success: true,
            data: {
              ...currentPlanView(),
              staffingApproval: {
                requestId: REQ_ID,
                status: 'PLANNER_CONFIRMED',
                revision: 14,
                workflowVersion: 'V3',
              },
            },
          },
        })
      }
      return route.fulfill({ json: { success: true, data: currentPlanView() } })
    }
    if (p === `/api/cruise-plans/${CRUISE_ID}/approve` && req.method() === 'POST') {
      approveCalls += 1
      planRev = 6
      planStatus = 'APPROVED'
      staffingStatus = 'OPS_APPROVED'
      staffingRev = 15
      return route.fulfill({ json: { success: true, data: currentPlanView() } })
    }
    if (p === `/api/cruises/staffing-requests/${REQ_ID}/review-details`) {
      return route.fulfill({ json: { success: true, data: baseReviewDetails({ request: { status: staffingStatus, revision: staffingRev } }) } })
    }
    if (p === `/api/cruises/staffing-requests/${REQ_ID}/resource-health`) {
      return route.fulfill({ json: { success: true, data: baseResourceHealth() } })
    }
    if (p.startsWith(`/api/cruise-plans/${CRUISE_ID}/preparation`) || p.startsWith(`/api/cruise/${CRUISE_ID}/preparation`)) {
      return route.fulfill({ json: { success: true, data: { cruiseId: CRUISE_ID, coordinatorUserId: CRM_USER_ID, sections: [] } } })
    }
    if (p.startsWith(`/api/cruise-plans/${CRUISE_ID}/operating-budget`)) {
      return route.fulfill({ json: { success: true, data: [] } })
    }
    if (p.startsWith(`/api/cruise-plans/${CRUISE_ID}/insurance`)) {
      return route.fulfill({ json: { success: true, data: [] } })
    }
    if (p.startsWith(`/api/cruise-plans/${CRUISE_ID}/service-packages`)) {
      return route.fulfill({ json: { success: true, data: [] } })
    }
    if (p === `/api/cruises/${CRUISE_ID}/staffing-requests`) {
      return route.fulfill({
        json: {
          success: true,
          data: {
            scheduleRevision: 4,
            hasOperatingBudget: true,
            services: [],
            request: baseStaffingRequest({ status: staffingStatus, revision: staffingRev }),
          },
        },
      })
    }
    if (p.includes('/cruise-work') || p.includes('/work-handoff') || p.endsWith('/work')) {
      return route.fulfill({ json: { success: true, data: { tasks: [], history: [] } } })
    }
    if (p === `/api/cruise/${CRUISE_ID}`) {
      return route.fulfill({
        json: {
          success: true,
          data: {
            cruiseId: CRUISE_ID,
            cruiseCode: 'CR-2026-001',
            cruiseName: 'Hành trình Vịnh Hạ Long',
            cruiseType: 'MULTI_DAYS',
            plannedScope: 'DOMESTIC',
            itineraryMode: 'CUSTOM',
            expectedPassengerCount: 200,
            status: 'DRAFT',
            revision: 3,
            shipId: SHIP_ID,
            departurePortId: 'port-1',
            returnPortId: 'port-2',
            departureDatetime: '2026-12-20T08:00:00Z',
            returnDatetime: '2026-12-22T17:00:00Z',
            createdAt: '2026-12-01T00:00:00Z',
            updatedAt: '2026-12-09T00:00:00Z',
          },
        },
      })
    }
    return route.fulfill({ json: { success: true, data: [] } })
  })

  await page.goto(`/operations/reviews/${CRUISE_ID}`)
  await expect(page.getByText('CR-2026-001')).toBeVisible({ timeout: 15000 })
  await page.getByRole('button', { name: 'Xem hồ sơ xét duyệt' }).click()
  await expect(page.getByRole('button', { name: 'Phê duyệt kế hoạch' })).toBeVisible({ timeout: 15000 })

  // Switch to preparation tab in OpsV3ReviewSummary and verify Resource Health renders read-only
  const prepTab = page.getByRole('tab', { name: 'Kết quả chuẩn bị' })
  if (await prepTab.count()) {
    await prepTab.click()
    await expect(page.getByText('Tình trạng tài nguyên dùng chung (chỉ đọc)')).toBeVisible()
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'ops-v3-review-resource-health-1280x800.png') })
  }

  // Click Approve -> POST succeeds, first GET returns unverified staffing -> must NOT claim full confirmation!
  await page.getByRole('button', { name: 'Phê duyệt kế hoạch' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Phê duyệt kế hoạch' }).click()
  await expect(page.getByText(/chưa xác minh được trạng thái phê duyệt đồng bộ của hồ sơ nhân sự liên kết/i)).toBeVisible()
  expect(approveCalls).toBe(1)
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'ops-atomic-approval-recovery-1280x800.png') })

  // Now reconcile with server returning OPS_APPROVED -> confirms cleanly with ZERO duplicate POST
  returnUnverifiedStaffingOnFirstReadback = false
  await page.getByRole('button', { name: 'Đối chiếu lại hồ sơ' }).click()
  await expect(page.getByText('Đã xác nhận quyết định')).toBeVisible()
  expect(approveCalls).toBe(1)
})

test('PAX-E01..E21: CRM passenger scale adjustment sends exact PATCH body, renders passengerScaleImpact with selective invalidation, and reloads canonical workforce/plan', async ({ page }) => {
  const crmActor = {
    id: CRM_USER_ID,
    username: 'cruise_manager',
    fullName: 'Quản lý lịch trình',
    roles: ['CRUISE_MANAGER'],
    permissions: [
      'CRUISE_READ',
      'CRUISE_UPDATE_DRAFT',
      'CRUISE_PREPARATION_READ',
      'CRUISE_PREPARATION_SUBMIT',
      'SHIP_READ',
      'PORT_READ',
      'ITINERARY_READ',
      'CRUISE_REGULATION_READ',
    ],
  }
  await seedSession(page, crmActor)

  let paxCount = 600
  let cruiseRev = 12
  let workforceLoads = 0
  const patchPayloads: Record<string, unknown>[] = []

  await page.route('**/api/**', async route => {
    const req = route.request()
    const p = new URL(req.url()).pathname
    if (!p.startsWith('/api/')) return route.continue()

    if (p === '/api/auth/refresh' && req.method() === 'POST') {
      return route.fulfill({
        json: {
          success: true,
          data: {
            accessToken: `fixture-token-${crmActor.id}`,
            tokenType: 'Bearer',
            expiresIn: 3600,
            userId: crmActor.id,
            username: crmActor.username,
            roles: crmActor.roles,
          },
        },
      })
    }
    if (p === '/api/auth/me') {
      return route.fulfill({
        json: {
          success: true,
          data: {
            userId: crmActor.id,
            username: crmActor.username,
            fullName: crmActor.fullName,
            roles: crmActor.roles,
            effectivePermissions: crmActor.permissions,
          },
        },
      })
    }
    if (p === '/api/notifications/unread-count') {
      return route.fulfill({ json: { success: true, data: { count: 0 } } })
    }
    if (p === '/api/notifications/stream') {
      return route.fulfill({ status: 204, body: '' })
    }
    if (p === `/api/cruise/${CRUISE_ID}` && req.method() === 'GET') {
      return route.fulfill({
        json: {
          success: true,
          data: {
            cruiseId: CRUISE_ID,
            cruiseCode: 'CR-2026-001',
            cruiseName: 'Hành trình Vịnh Hạ Long',
            cruiseType: 'MULTI_DAYS',
            plannedScope: 'DOMESTIC',
            itineraryMode: 'CUSTOM',
            expectedPassengerCount: paxCount,
            status: 'DRAFT',
            revision: cruiseRev,
            shipId: SHIP_ID,
            departurePortId: 'port-1',
            returnPortId: 'port-2',
            departureDatetime: '2026-12-20T08:00:00Z',
            returnDatetime: '2026-12-22T17:00:00Z',
            createdAt: '2026-12-01T00:00:00Z',
            updatedAt: '2026-12-09T00:00:00Z',
            ship: {
              shipId: SHIP_ID,
              shipCode: 'OV-01',
              shipName: 'OceVie Explorer',
              status: 'IN_SERVICE',
              totalCapacity: 650,
              totalDecks: 5,
            },
          },
        },
      })
    }
    if (p === `/api/cruise/${CRUISE_ID}/draft` && req.method() === 'PATCH') {
      const body = req.postDataJSON() as Record<string, unknown>
      patchPayloads.push(body)
      const prev = paxCount
      paxCount = Number(body.expectedPassengerCount)
      cruiseRev += 1
      return route.fulfill({
        json: {
          success: true,
          data: {
            cruiseId: CRUISE_ID,
            cruiseCode: 'CR-2026-001',
            cruiseName: 'Hành trình Vịnh Hạ Long',
            cruiseType: 'MULTI_DAYS',
            plannedScope: 'DOMESTIC',
            itineraryMode: 'CUSTOM',
            expectedPassengerCount: paxCount,
            status: 'DRAFT',
            revision: cruiseRev,
            shipId: SHIP_ID,
            departurePortId: 'port-1',
            returnPortId: 'port-2',
            departureDatetime: '2026-12-20T08:00:00Z',
            returnDatetime: '2026-12-22T17:00:00Z',
            createdAt: '2026-12-01T00:00:00Z',
            updatedAt: '2026-12-09T00:00:00Z',
            passengerScaleImpact: {
              previousExpectedPassengerCount: prev,
              currentExpectedPassengerCount: paxCount,
              changed: prev !== paxCount,
              workforceRequirementStatus: 'MATCHED',
              workforceRequirementCode: 'WR-300',
              workforceRequirementMaxPassengers: 350,
              selectedWorkforceTeamCount: 1,
              selectedTeamsStillEligible: false,
              workforceBlockers: ['TEAM_CAPACITY_EXCEEDED'],
              invalidatedPreparationSections: ['SAFETY_CREW', 'HOTEL_CABIN'],
              reviewRequiredAreas: ['WORKFORCE_REQUIREMENTS', 'WORKFORCE_TEAMS', 'ECONOMICS_FORECAST', 'PREPARATION_SECTIONS'],
              blockers: ['TEAM_CAPACITY_EXCEEDED'],
            },
          },
        },
      })
    }
    if (p === `/api/cruise-plans/${CRUISE_ID}`) {
      return route.fulfill({
        json: {
          success: true,
          data: {
            cruiseId: CRUISE_ID,
            revision: 3,
            submittedRevision: null,
            cruiseCode: 'CR-2026-001',
            cruiseName: 'Hành trình Vịnh Hạ Long',
            shipId: SHIP_ID,
            shipName: 'OceVie Explorer',
            departureDatetime: '2026-12-20T08:00:00Z',
            submittedBy: null,
            submittedByName: null,
            submittedAt: null,
            reviewedBy: null,
            reviewedAt: null,
            reason: null,
            planStatus: 'DRAFT',
            readyStatus: 'NOT_READY',
            readyBy: null,
            readyAt: null,
            submittedSnapshot: null,
            fingerprint: 'fp-crm-pax',
            planBlockers: [],
            readyBlockers: [],
            allowedActions: ['SUBMIT'],
            windows: {
              expectedRevision: 1,
              bookingOpensAt: null,
              bookingClosesAt: null,
              guidanceOpensAt: null,
              guidanceClosesAt: null,
            },
            staffingApproval: null,
          },
        },
      })
    }
    if (p === `/api/cruise-plans/${CRUISE_ID}/supplier-workforce`) {
      workforceLoads += 1
      return route.fulfill({
        json: {
          success: true,
          data: {
            cruiseId: CRUISE_ID,
            approvedRequirement: paxCount <= 350
              ? {
                requirementId: 'wr-300',
                code: 'WR-300',
                version: 1,
                maxPassengers: 350,
                trafficScope: 'DOMESTIC',
                minimumRoleCounts: { CAPTAIN: 1, DECK_CREW: 6 },
                credentialRequirements: {},
              }
              : null,
            planningRequirement: null,
            assignments: [],
            blockers: paxCount <= 350 ? [] : ['WORKFORCE_REQUIREMENT_MISSING'],
            assignedManagers: null,
          },
        },
      })
    }
    if (p === `/api/cruise-plans/${CRUISE_ID}/supplier-workforce/teams`) {
      return route.fulfill({ json: { success: true, data: [] } })
    }
    if (p === `/api/cruises/${CRUISE_ID}/staffing-requests`) {
      return route.fulfill({
        json: {
          success: true,
          data: { scheduleRevision: 4, hasOperatingBudget: true, services: [], request: null },
        },
      })
    }
    if (p.includes('/cruise-work')) {
      return route.fulfill({ json: { success: true, data: { tasks: [], history: [] } } })
    }
    if (p.includes('/regulations/effective')) {
      return route.fulfill({ json: { success: true, data: { checkedAt: null, direct: [], inherited: [] } } })
    }
    if (p.startsWith('/api/ports/')) {
      return route.fulfill({ json: { success: true, data: { portId: 'port-1', portCode: 'HL', portName: 'Cảng Hạ Long', countryCode: 'VN', timeZoneId: 'Asia/Ho_Chi_Minh', status: 'ACTIVE' } } })
    }
    if (p.startsWith('/api/ships/')) {
      return route.fulfill({ json: { success: true, data: { shipId: SHIP_ID, shipCode: 'OV-01', shipName: 'OceVie Explorer', status: 'IN_SERVICE', totalCapacity: 650, totalDecks: 5 } } })
    }
    return route.fulfill({ json: { success: true, data: [] } })
  })

  await page.goto(`/cruise-management/cruises/${CRUISE_ID}?section=staff`)
  await expect(page.getByRole('heading', { name: 'Quy mô khách dự kiến & nhu cầu chuyến' })).toBeVisible({ timeout: 15000 })
  await expect(page.getByRole('tabpanel', { name: 'Phối hợp chuyến' }).getByText('600 khách')).toBeVisible()
  // Obsolete notice must be gone
  await expect(page.getByText(/Hiện chưa có chức năng lưu thay đổi số khách dự kiến/)).toHaveCount(0)

  // Open adjustment dialog
  await page.getByRole('button', { name: 'Điều chỉnh số khách dự kiến' }).click()
  const dialog = page.getByRole('dialog', { name: 'Điều chỉnh số khách dự kiến' })
  await expect(dialog).toBeVisible()
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'crm-pax-scale-modal-1280x800.png') })

  // PAX-E03/E04: invalid decimal & over-capacity send 0 PATCH requests
  const input = dialog.getByLabel('Số khách dự kiến mới *')
  await input.fill('300.5')
  await dialog.getByRole('button', { name: 'Xác nhận điều chỉnh' }).click()
  await expect(dialog.getByText(/không chứa dấu thập phân/i)).toBeVisible()
  expect(patchPayloads.length).toBe(0)

  await input.fill('700')
  await dialog.getByRole('button', { name: 'Xác nhận điều chỉnh' }).click()
  await expect(dialog.getByText(/vượt quá sức chứa tối đa/i)).toBeVisible()
  expect(patchPayloads.length).toBe(0)

  // PAX-E01/E02/E13/E16/E19: valid adjustment to 300
  const beforeLoads = workforceLoads
  await input.fill('300')
  await dialog.getByRole('button', { name: 'Xác nhận điều chỉnh' }).click()

  await expect(page.getByText(/Đã cập nhật quy mô khách: 600 → 300 khách/)).toBeVisible()
  await expect(page.getByText(/Định biên khớp: WR-300/)).toBeVisible()
  await expect(page.getByText(/1 đội đã chọn cần rà soát lại/)).toBeVisible()
  await expect(page.getByText(/An toàn & Thuyền viên \(SAFETY_CREW\), Buồng phòng & Lưu trú \(HOTEL_CABIN\)/)).toBeVisible()
  await expect(page.getByText(/Bảo hiểm cơ sở của Tài chính không bị tự động hủy/)).toBeVisible()
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'crm-pax-scale-impact-1280x800.png') })

  expect(patchPayloads).toEqual([{ expectedPassengerCount: 300, expectedRevision: 12 }])
  await expect.poll(() => workforceLoads).toBeGreaterThan(beforeLoads)

  // PAX-E15: Corrupt pending storage after reload blocks adjustment until canonical server reconciliation
  await page.evaluate(
    ({ userId, cruiseId }) => {
      localStorage.setItem(`casms:pax-scale-pending:${userId}:${cruiseId}`, '{corrupt-json')
    },
    { userId: CRM_USER_ID, cruiseId: CRUISE_ID },
  )
  await page.reload()
  await expect(page.getByText('Đang chờ đối chiếu cập nhật số khách dự kiến')).toBeVisible({ timeout: 15000 })
  await expect(page.getByRole('button', { name: 'Điều chỉnh số khách dự kiến' })).toBeDisabled()
  await page.getByRole('button', { name: 'Đối chiếu từ máy chủ' }).click()
  await expect(page.getByText(/Đã đối chiếu lại trạng thái hiện hành từ máy chủ: 300 khách/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Điều chỉnh số khách dự kiến' })).toBeEnabled()
  expect(patchPayloads.length).toBe(1)
})
