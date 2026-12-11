import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const screenshotDir = path.resolve(__dirname, '../../../reports/d06-booking-payment/screenshots/webadmin')
fs.mkdirSync(screenshotDir, { recursive: true })

const CRUISE_ID = '11111111-1111-4111-8111-111111111111'
const SHIP_ID = '11111111-1111-4111-8111-222222222222'
const CABIN_ID = '22222222-2222-4222-8222-222222222222'
const BUNDLE_ID = '33333333-3333-4333-8333-333333333333'
const INS_ID = '44444444-4444-4444-8444-444444444444'
const QUOTE_ID = '55555555-5555-4555-8555-555555555555'
const BOOKING_ID = '66666666-6666-4666-8666-666666666666'

const FUTURE_DEP = new Date(Date.now() + 30 * 86_400_000).toISOString()
const FUTURE_RET = new Date(Date.now() + 34 * 86_400_000).toISOString()
const QUOTE_EXP = new Date(Date.now() + 30 * 60_000).toISOString()

function fakeJwt(role = 'BOOKING_AGENT') {
  const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')
  const p = Buffer.from(JSON.stringify({
    sub: 'agent-d06-001',
    userId: 'agent-d06-001',
    email: 'agent@ocevie.vn',
    role,
    roles: [role],
    permissions: ['BOOKING_CREATE', 'BOOKING_READ', 'BOOKING_UPDATE', 'CRUISE_READ', 'PAYMENT_READ', 'PAYMENT_PROCESS'],
    exp: Math.floor(Date.now() / 1000) + 3600,
  })).toString('base64url')
  return `${h}.${p}.sig`
}

async function setupAgentMocks(page: Page) {
  const captured: { quotePost?: Record<string, unknown>; bookingPost?: Record<string, unknown>; idempotencyKey?: string } = {}
  const unexpectedRequests: string[] = []

  const now = Date.now()
  const session = {
    accessToken: 'fixture-token-agent-d06-001',
    expiresAt: now + 3600_000,
    refreshAt: now + 3000_000,
    user: {
      id: 'agent-d06-001',
      username: 'agent.d06',
      fullName: 'Nhân viên Đặt chỗ D06',
      roles: ['BOOKING_AGENT'],
    },
  }
  await page.addInitScript(
    ({ s }) => {
      sessionStorage.setItem('ocevie.admin.auth.session.v1', JSON.stringify(s))
    },
    { s: session },
  )

  const quoteLines = [
    {
      cabinId: CABIN_ID,
      cabinNumber: 'B-302',
      cabinType: 'BALCONY',
      deckNumber: 3,
      cabinSelectionMode: 'PHYSICAL_CABIN',
      cabinGroupKey: `CABIN:${CABIN_ID}`,
      roomRateApprovalRevision: 2,
      cabinPrice: 6000000,
      servicePackageId: BUNDLE_ID,
      servicePackageRevision: 3,
      packageName: 'Ẩm thực trải nghiệm',
      servicePackageGrossPrice: 1000000,
      servicePackageDiscountAmount: 100000,
      servicePackageVoucherCode: 'VIP2026',
      packagePrice: 900000,
      optionalInsuranceSelectionId: null,
      optionalInsuranceAmount: null,
      itemTotal: 6900000,
    },
    {
      cabinId: CABIN_ID,
      cabinNumber: 'B-302',
      cabinType: 'BALCONY',
      deckNumber: 3,
      cabinSelectionMode: 'PHYSICAL_CABIN',
      cabinGroupKey: `CABIN:${CABIN_ID}`,
      roomRateApprovalRevision: 2,
      cabinPrice: 0,
      servicePackageId: null,
      servicePackageRevision: null,
      packagePrice: null,
      optionalInsuranceSelectionId: INS_ID,
      optionalInsuranceAmount: 300000,
      itemTotal: 0,
    },
  ]

  const postQuoteResp = {
    quoteId: QUOTE_ID,
    cruiseId: CRUISE_ID,
    quoteCode: 'QT-D06-01',
    cruiseCode: 'CR-D06-V3',
    departureDatetime: FUTURE_DEP,
    policyVersion: 'v3-2026',
    currency: 'VND',
    status: 'ACTIVE',
    fingerprint: 'fp-d06-agent-01',
    issuedAt: new Date().toISOString(),
    expiresAt: QUOTE_EXP,
    paymentPlan: 'FULL',
    subtotalCabinAmount: 6000000,
    subtotalPackageGrossAmount: 1000000,
    packageDiscountAmount: 100000,
    subtotalPackageAmount: 900000,
    subtotalInsuranceAmount: 300000,
    subtotalAmount: 6900000,
    taxesAmount: 500000,
    portFeesAmount: 300000,
    taxesAndFeesAmount: 800000,
    totalAmount: 8000000,
    depositAmount: 8000000,
    remainingAmount: 0,
    lineItems: quoteLines,
  }

  // D06-BE-01 simulation: GET omits additive aggregate breakdown fields
  const getQuoteResp = {
    ...postQuoteResp,
    subtotalCabinAmount: null,
    subtotalPackageGrossAmount: null,
    packageDiscountAmount: null,
    subtotalPackageAmount: null,
    subtotalInsuranceAmount: null,
    taxesAmount: null,
    portFeesAmount: null,
  }

  const bookingResp = {
    bookingId: BOOKING_ID,
    bookingReference: 'BK-D06-001',
    bookingStatus: 'Draft',
    cruiseId: CRUISE_ID,
    cruiseCode: 'CR-D06-V3',
    cruiseName: 'Hải trình Vịnh Hạ Long V3',
    shipName: 'OceVie Horizon',
    departureDatetime: FUTURE_DEP,
    returnDatetime: FUTURE_RET,
    holdExpiresAt: QUOTE_EXP,
    agreedFareAmount: 8000000,
    requiredDepositAmount: 8000000,
    currency: 'VND',
    paymentPlan: 'FULL',
    contractStatus: 'Draft',
    contractReference: 'HD-D06-001',
    installments: [
      { sequenceNo: 1, requiredAmount: 8000000, currency: 'VND', dueAt: QUOTE_EXP, status: 'Scheduled', installmentType: 'Deposit', description: 'Thanh toán toàn bộ' },
    ],
    passengers: [
      {
        bookingPassengerId: 'bp-1',
        passengerId: 'p-1',
        fullName: 'Nguyễn Văn A',
        participationStatus: 'Active',
        cabinId: CABIN_ID,
        cabinNumber: 'B-302',
        cabinType: 'BALCONY',
        requestedCabinCategory: 'BALCONY',
        cabinSelectionMode: 'PHYSICAL_CABIN',
        cabinGroupKey: `CABIN:${CABIN_ID}`,
        email: 'a@example.com',
        phoneNumber: '0901234567',
        tourPackageId: BUNDLE_ID,
        tourPackageName: 'Ẩm thực trải nghiệm',
        tourPackageType: 'SERVICE_BUNDLE',
        agreedPackagePrice: 900000,
      },
      {
        bookingPassengerId: 'bp-2',
        passengerId: 'p-2',
        fullName: 'Trần Thị B',
        participationStatus: 'Active',
        cabinId: CABIN_ID,
        cabinNumber: 'B-302',
        cabinType: 'BALCONY',
        requestedCabinCategory: 'BALCONY',
        cabinSelectionMode: 'PHYSICAL_CABIN',
        cabinGroupKey: `CABIN:${CABIN_ID}`,
        email: 'b@example.com',
        phoneNumber: '0907654321',
      },
    ],
  }

  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const method = route.request().method()
    const p = url.pathname
    const ok = (data: unknown, status = 200) => route.fulfill({ status, json: { success: true, data } })

    if (p === '/api/auth/me') {
      return ok({
        userId: 'agent-d06-001',
        username: 'agent.d06',
        email: 'agent@ocevie.vn',
        fullName: 'Nhân viên Đặt chỗ D06',
        roles: ['BOOKING_AGENT'],
        effectivePermissions: ['BOOKING_CREATE', 'BOOKING_READ', 'BOOKING_UPDATE', 'CRUISE_READ', 'PAYMENT_READ', 'PAYMENT_PROCESS'],
      })
    }
    if (p === '/api/cruise' && method === 'GET') {
      return ok({
        content: [{ cruiseId: CRUISE_ID, cruiseCode: 'CR-D06-V3', cruiseName: 'Hải trình Vịnh Hạ Long V3', status: 'PUBLISHED', shipId: SHIP_ID, shipName: 'OceVie Horizon', departureDatetime: FUTURE_DEP, returnDatetime: FUTURE_RET }],
        totalPages: 1,
        totalElements: 1,
      })
    }
    if (p === `/api/cruise/${CRUISE_ID}/sellability` && method === 'GET') {
      return ok({
        cruiseId: CRUISE_ID,
        sellable: true,
        saleState: 'OPEN_FOR_SALE',
        saleScope: 'CABIN_ONLY',
        currency: 'VND',
        remainingCapacity: 20,
        cabinTypes: [{ cabinType: 'BALCONY', approvedRoomPriceVnd: 6000000, baseFare: null, sellable: true }],
      })
    }
    if (p === '/api/booking/available-cabins' && method === 'GET') {
      return ok([
        { cabinId: CABIN_ID, cabinNumber: 'B-302', deckId: 'deck-3', deckNumber: 3, deckName: 'Boong 3', cabinType: 'BALCONY', capacity: 2, remainingCapacity: 2, isAccessible: false, approvedRoomPriceVnd: 6000000 },
      ])
    }
    if (p === `/api/cruise/${CRUISE_ID}/service-packages/available` && method === 'GET') {
      return ok([
        {
          packageId: BUNDLE_ID,
          cruiseId: CRUISE_ID,
          packageCode: 'DINING-V3',
          packageName: 'Ẩm thực trải nghiệm',
          description: 'Buffet và quyền lợi đồ uống',
          status: 'ACTIVE',
          commercialRevision: 3,
          currency: 'VND',
          grossPrice: 1000000,
          voucherType: 'FIXED',
          voucherValue: 100000,
          requiresVoucherCode: true,
          discountAmount: 0,
          netPrice: 1000000,
          quotaRemaining: 8,
          components: [{ componentId: 'c1', resourceName: 'Buffet tối trên tàu', quantityLimit: 2 }],
        },
      ])
    }
    if (p === `/api/cruise/${CRUISE_ID}/insurance/optional-addons` && method === 'GET') {
      // Canonical Backend OptionalAddonView DTO (NO fabricated policyName/premiumAmount/currency)
      return ok([
        {
          selectionId: INS_ID,
          cruiseId: CRUISE_ID,
          supplierId: '77777777-7777-4777-8777-777777777777',
          planCode: 'BV-OPT-01',
          premiumPerPersonDayVnd: 75000,
          sumInsuredVnd: 500000000,
          validFrom: FUTURE_DEP,
          validTo: FUTURE_RET,
          policyReference: 'POL-2027-01',
          coverageTerms: 'Chi trả chi phí y tế khẩn cấp và hủy chuyến do thời tiết',
          exclusions: 'Không áp dụng cho bệnh lý có sẵn trước chuyến đi',
          status: 'CONFIRMED',
          revision: 1,
          canUpdate: false,
          canRetire: false,
          blockers: [],
        },
      ])
    }
    if (p === '/api/booking/quotes' && method === 'POST') {
      captured.quotePost = route.request().postDataJSON()
      return ok(postQuoteResp)
    }
    if (p === `/api/booking/quotes/${QUOTE_ID}` && method === 'GET') {
      return ok(getQuoteResp)
    }
    if (p === '/api/booking' && method === 'POST') {
      captured.bookingPost = route.request().postDataJSON()
      captured.idempotencyKey = route.request().headers()['idempotency-key']
      return ok(bookingResp, 201)
    }
    if (p === `/api/booking/${BOOKING_ID}` && method === 'GET') {
      return ok(bookingResp)
    }
    if (p === '/api/notifications/unread-count' && method === 'GET') {
      return ok({ unreadCount: 0 })
    }
    if (p === '/api/notifications/stream' && method === 'GET') {
      return route.fulfill({ status: 204, body: '' })
    }
    if (p.startsWith('/api/payment') || p.startsWith('/api/invoice') || p.startsWith('/api/booking/') || p.startsWith('/api/servicepackage/')) {
      return ok([])
    }

    unexpectedRequests.push(`${method} ${p}`)
    return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'UNEXPECTED_FIXTURE_REQUEST', path: p }) })
  })

  return { captured, unexpectedRequests }
}

test('D06 WebAdmin: V3 optional add-ons, canonical quote (D06-BE-01) and responsive visuals', async ({ page }) => {
  const { captured, unexpectedRequests } = await setupAgentMocks(page)

  await page.goto(`/booking-agent/bookings/new?cruiseId=${CRUISE_ID}&step=1`)
  await expect(page.locator('#real-booking-cruise')).toHaveValue(CRUISE_ID)

  // Select room B-302 and set 2 passengers in same room
  const roomSelect = page.locator('select').filter({ hasText: 'B-302' }).first()
  await roomSelect.selectOption(CABIN_ID)
  const guestCountSelect = page.locator('select').filter({ hasText: '2 khách' }).first()
  if (await guestCountSelect.count()) {
    await guestCountSelect.selectOption('2')
  }

  // Verify AgentV3OptionalAddonsSection renders room-grouped card
  await expect(page.getByText('Dịch vụ & bảo hiểm bổ sung theo từng hành khách (tùy chọn)')).toBeVisible()
  await expect(page.getByText(/Giá của cả phòng, không phải giá mỗi hành khách/)).toBeVisible()

  // Select bundle + voucher for passenger 1
  const pax1Bundle = page.locator('input[name="agent-v3-bundle-0"]').nth(1)
  await pax1Bundle.check()
  await page.locator('#person-0-packageVoucherCode').fill('vip2026')

  // Select optional insurance for passenger 2 (if 2 passengers present)
  const insCheckboxes = page.locator('input[type="checkbox"]')
  if (await insCheckboxes.count() >= 2) {
    await insCheckboxes.nth(1).check()
  } else {
    await insCheckboxes.first().check()
  }

  // Responsive viewport checks on Step 1 with V3 add-ons
  const viewports = [
    { name: '1440x900', width: 1440, height: 900 },
    { name: '1280x800', width: 1280, height: 800 },
    { name: '1024x768', width: 1024, height: 768 },
    { name: '768x1024', width: 768, height: 1024 },
    { name: '390x844', width: 390, height: 844 },
  ]
  for (const vp of viewports) {
    await page.setViewportSize({ width: vp.width, height: vp.height })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow, `WebAdmin horizontal overflow at ${vp.name}`).toBeLessThanOrEqual(1)
    if (vp.name === '1440x900' || vp.name === '390x844') {
      await page.screenshot({ path: path.join(screenshotDir, `webadmin-v3-addons-${vp.name}.png`), fullPage: true })
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 })

  // Step 2: passenger details
  await page.getByRole('button', { name: 'Tiếp tục nhập hành khách' }).click()
  const nameInputs = page.locator('input[id$="-fullName"]')
  await nameInputs.nth(0).fill('Nguyễn Văn A')
  await page.locator('input[id$="-email"]').nth(0).fill('a@example.com')
  if (await nameInputs.count() >= 2) {
    await nameInputs.nth(1).fill('Trần Thị B')
  }
  await page.locator('#real-booking-plan').selectOption('FULL')

  // Step 3: review & canonical quote
  await page.getByRole('button', { name: 'Kiểm tra đặt chỗ' }).click()
  await page.getByRole('button', { name: 'Tính báo giá và xem tổng tiền' }).click()

  // Verify 8-line canonical breakdown rendered even though GET omitted aggregate subtotals (D06-BE-01)
  await expect(page.getByText('Báo giá thanh toán chính thức')).toBeVisible()
  await expect(page.getByText('Giá gói dịch vụ trước ưu đãi')).toBeVisible()
  await expect(page.getByText('Ưu đãi gói dịch vụ')).toBeVisible()
  await expect(page.getByText('Bảo hiểm bổ sung')).toBeVisible()
  await expect(page.getByText('Tổng tiền thanh toán')).toBeVisible()
  await page.screenshot({ path: path.join(screenshotDir, 'webadmin-quote-breakdown-1440x900.png'), fullPage: true })

  // Verify POST /api/booking/quotes carried V3 add-ons with normalized uppercase voucher
  expect(captured.quotePost).toBeTruthy()
  const postedPax = (captured.quotePost as { passengers: Record<string, unknown>[] }).passengers
  expect(postedPax[0].servicePackageId).toBe(BUNDLE_ID)
  expect(postedPax[0].servicePackageRevision).toBe(3)
  expect(postedPax[0].packageVoucherCode).toBe('VIP2026')

  // R1-E19..E24: Actually execute POST /api/booking with persisted SERVICE_BUNDLE and verify redirect to detail
  await page.getByRole('button', { name: 'Xác nhận tạo đặt chỗ' }).click()
  await page.getByRole('button', { name: 'Gửi đặt chỗ' }).click()
  await expect(page).toHaveURL(new RegExp(`/booking-agent/bookings/${BOOKING_ID}`))
  await expect(page.getByText('BK-D06-001').first()).toBeVisible()
  expect(captured.bookingPost).toBeTruthy()
  expect(captured.idempotencyKey).toBeTruthy()
  expect((captured.bookingPost as { quoteId?: string }).quoteId).toBe(QUOTE_ID)
  await page.screenshot({ path: path.join(screenshotDir, 'webadmin-booking-created-1440x900.png'), fullPage: true })
  expect(unexpectedRequests).toEqual([])
})
