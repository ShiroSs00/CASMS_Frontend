import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const screenshotDir = path.resolve(__dirname, '../../../reports/d06-booking-payment/screenshots/webbooking')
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

async function setupCustomerMocks(page: Page, options?: { failBookingPostOnce?: boolean; ambiguousConflict409?: boolean }) {
  const captured: { quotePost?: Record<string, unknown>; bookingPosts: number; idempotencyKey?: string; recoveryKey?: string } = { bookingPosts: 0 }
  const unexpectedRequests: string[] = []
  const bookingResp = {
    bookingId: BOOKING_ID,
    bookingReference: 'BK-WB-D06',
    bookingStatus: 'Draft',
    cruiseId: CRUISE_ID,
    cruiseCode: 'CR-D06-V3',
    cruiseName: 'Hải trình Vịnh Hạ Long V3',
    departureDatetime: FUTURE_DEP,
    returnDatetime: FUTURE_RET,
    holdExpiresAt: QUOTE_EXP,
    agreedFareAmount: 8000000,
    requiredDepositAmount: 8000000,
    currency: 'VND',
    paymentPlan: 'FULL',
    contractStatus: 'Draft',
    contractReference: 'HD-WB-01',
    installments: [{ sequenceNo: 1, requiredAmount: 8000000, currency: 'VND', dueAt: QUOTE_EXP, status: 'Scheduled', installmentType: 'Deposit', description: 'Thanh toán toàn bộ' }],
    passengers: [
      {
        bookingPassengerId: 'bp-wb-1',
        passengerId: 'p-wb-1',
        fullName: 'Nguyễn Văn A',
        participationStatus: 'Active',
        cabinId: CABIN_ID,
        cabinNumber: 'B-302',
        cabinType: 'Balcony',
        requestedCabinCategory: 'Balcony',
        email: 'a@example.com',
        tourPackageId: BUNDLE_ID,
        tourPackageName: 'Ẩm thực trải nghiệm',
        tourPackageType: 'SERVICE_BUNDLE',
        agreedPackagePrice: 900000,
      },
    ],
  }

  const quoteLines = [
    {
      cabinId: CABIN_ID,
      cabinNumber: 'B-302',
      cabinType: 'Balcony',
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
      optionalInsuranceSelectionId: INS_ID,
      optionalInsuranceAmount: 300000,
      itemTotal: 6900000,
    },
  ]

  const postQuoteResp = {
    quoteId: QUOTE_ID,
    cruiseId: CRUISE_ID,
    quoteCode: 'QT-WB-D06',
    cruiseCode: 'CR-D06-V3',
    departureDatetime: FUTURE_DEP,
    policyVersion: 'v3-2026',
    currency: 'VND',
    status: 'ACTIVE',
    fingerprint: 'fp-d06-wb-01',
    issuedAt: new Date().toISOString(),
    expiresAt: QUOTE_EXP,
    paymentPlan: 'FULL',
    guestToken: 'guest-tok-d06',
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
    installments: [{ sequenceNo: 1, installmentType: 'Deposit', label: 'Thanh toán toàn bộ', percentage: 100, amount: 8000000, dueAt: QUOTE_EXP }],
    eligiblePaymentPlans: ['FULL'],
    lineItems: quoteLines,
  }

  // D06-BE-01: GET omits aggregate subtotals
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

  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const method = route.request().method()
    const p = url.pathname
    const ok = (data: unknown, status = 200) => route.fulfill({ status, json: { success: true, data } })

    if (p === '/api/auth/me') {
      return route.fulfill({ status: 401, json: { success: false, code: 'UNAUTHORIZED' } })
    }
    if (p === '/api/cruise' && method === 'GET') {
      return ok({
        content: [{ cruiseId: CRUISE_ID, cruiseCode: 'CR-D06-V3', cruiseName: 'Hải trình Vịnh Hạ Long V3', status: 'PUBLISHED', shipId: SHIP_ID, shipName: 'OceVie Horizon', departurePortName: 'Hạ Long', returnPortName: 'Hạ Long', departureDatetime: FUTURE_DEP, returnDatetime: FUTURE_RET }],
        totalPages: 1,
        totalElements: 1,
      })
    }
    if (p === `/api/cruise/${CRUISE_ID}/sellability` && method === 'GET') {
      return ok({
        cruiseId: CRUISE_ID,
        sellable: true,
        transactionReady: true,
        saleScope: 'CABIN_ONLY',
        currency: 'VND',
        cabinTypes: [{ cabinType: 'Balcony', approvedRoomPriceVnd: 6000000, baseFare: null, sellable: true }],
      })
    }
    if (p === '/api/booking/available-cabins' && method === 'GET') {
      return ok([
        { cabinId: CABIN_ID, cabinNumber: 'B-302', deckId: 'deck-3', deckNumber: 3, deckName: 'Boong 3', cabinType: 'Balcony', capacity: 2, remainingCapacity: 2, isAccessible: false, approvedRoomPriceVnd: 6000000 },
      ])
    }
    if (p === `/api/cruise/${CRUISE_ID}/packages` && method === 'GET') {
      return ok([])
    }
    if (p === `/api/cruise/${CRUISE_ID}/cruise-package-offers/available` && method === 'GET') {
      return ok({ cruiseId: CRUISE_ID, fareManaged: false, offers: [] })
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
    if (p === '/api/booking/cabin-price-preview' && method === 'POST') {
      return ok({
        cruiseId: CRUISE_ID,
        currency: 'VND',
        approvedRevision: 2,
        roomSubtotalVnd: 6000000,
        rooms: [{ cabinId: CABIN_ID, cabinType: 'Balcony', passengerCount: 1, roomAmountVnd: 6000000 }],
      })
    }
    if (p === '/api/booking/quotes' && method === 'POST') {
      captured.quotePost = route.request().postDataJSON()
      return ok(postQuoteResp)
    }
    if (p === `/api/booking/quotes/${QUOTE_ID}` && method === 'GET') {
      return ok(getQuoteResp)
    }
    if (p === '/api/booking' && method === 'POST') {
      captured.bookingPosts += 1
      captured.idempotencyKey = route.request().headers()['idempotency-key']
      if (options?.ambiguousConflict409) {
        return route.fulfill({ status: 409, json: { success: false, code: 'RECOVERY_IN_PROGRESS' } })
      }
      if (options?.failBookingPostOnce) {
        return route.fulfill({ status: 503, json: { success: false, code: 'SERVICE_UNAVAILABLE' } })
      }
      return ok(bookingResp, 201)
    }
    if (p === '/api/booking/recovery' && method === 'GET') {
      captured.recoveryKey = url.searchParams.get('idempotencyKey') ?? undefined
      return ok(bookingResp)
    }
    if (p === '/api/servicepackage/packages' && method === 'GET') {
      return ok([])
    }
    if (p === '/api/usd-display-rate' || p === '/api/fx/display-rate' || p.startsWith('/api/public/') || p.startsWith('/api/notifications/')) {
      return ok({})
    }

    unexpectedRequests.push(`${method} ${p}`)
    return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'UNEXPECTED_FIXTURE_REQUEST', path: p }) })
  })

  return { captured, unexpectedRequests }
}

test('D06 WebBooking: customer V3 optional add-ons, canonical quote (D06-BE-01) and responsive visuals', async ({ page }) => {
  const { captured, unexpectedRequests } = await setupCustomerMocks(page)

  // Start at Step 1 -> proceed to Step 2
  await page.goto(`/booking/party?cruiseId=${CRUISE_ID}`)
  await expect(page.getByText('Hải trình Vịnh Hạ Long V3').first()).toBeVisible()
  await page.getByRole('button', { name: /Tiếp tục/i }).click()

  // Step 2: select cabin B-302
  await expect(page.getByText(/B-302/).first()).toBeVisible()
  await page.getByRole('radio', { name: /Cabin B-302/i }).check()

  // Verify V3OptionalAddonsSection appears
  await expect(page.getByText('Gói dịch vụ & bảo hiểm bổ sung cho từng hành khách (tùy chọn)')).toBeVisible()
  const bundleRadio = page.locator('input[name="wb-v3-bundle-0"]').nth(1)
  await bundleRadio.check()
  await page.locator('#person-0-packageVoucherCode').fill('vip2026')
  await page.locator('input[type="checkbox"]').first().check()

  // Responsive viewport checks on Step 2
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
    expect(overflow, `WebBooking horizontal overflow at ${vp.name}`).toBeLessThanOrEqual(1)
    if (vp.name === '1440x900' || vp.name === '390x844') {
      await page.screenshot({ path: path.join(screenshotDir, `webbooking-v3-addons-${vp.name}.png`), fullPage: true })
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 })

  // Step 3: passenger details
  await page.getByRole('button', { name: /Tiếp tục/i }).click()
  await page.locator('input[id$="-fullName"]').first().fill('Nguyễn Văn A')
  await page.locator('input[id$="-email"]').first().fill('a@example.com')
  await page.getByRole('button', { name: /Thanh toán toàn bộ/i }).click()

  // Step 4: review & auto-quote
  await page.locator('button[type="submit"]').click()
  await expect(page.getByText('Giá gói dịch vụ trước ưu đãi')).toBeVisible()
  await expect(page.getByText('Ưu đãi gói dịch vụ')).toBeVisible()
  await expect(page.getByText('Bảo hiểm bổ sung').first()).toBeVisible()
  await expect(page.getByText('Tổng tiền thanh toán')).toBeVisible()
  await expect(page.getByText('Giá phòng đã được cập nhật')).toHaveCount(0)
  await page.screenshot({ path: path.join(screenshotDir, 'webbooking-quote-breakdown-1440x900.png'), fullPage: true })

  expect(captured.quotePost).toBeTruthy()
  const postedPax = (captured.quotePost as { passengers: Record<string, unknown>[] }).passengers
  expect(postedPax[0].servicePackageId).toBe(BUNDLE_ID)
  expect(postedPax[0].servicePackageRevision).toBe(3)
  expect(postedPax[0].packageVoucherCode).toBe('VIP2026')
  expect(postedPax[0].optionalInsuranceSelectionId).toBe(INS_ID)

  // R1-E19..E24: Actually submit POST /api/booking with persisted SERVICE_BUNDLE and verify receipt
  await page.locator('input[type="checkbox"]').last().check()
  await page.getByRole('button', { name: 'Tạo đặt chỗ' }).click()
  await expect(page.getByText('BK-WB-D06').first()).toBeVisible()
  expect(captured.bookingPosts).toBe(1)
  expect(captured.idempotencyKey).toBeTruthy()
  await page.screenshot({ path: path.join(screenshotDir, 'webbooking-booking-created-1440x900.png'), fullPage: true })
  expect(unexpectedRequests).toEqual([])
})

test('R1-E28..E33 WebBooking: durable pending survives reload during uncertain POST and recovers without duplicate POST', async ({ page }) => {
  const { captured, unexpectedRequests } = await setupCustomerMocks(page, { failBookingPostOnce: true })

  await page.goto(`/booking/party?cruiseId=${CRUISE_ID}`)
  await expect(page.getByText('Hải trình Vịnh Hạ Long V3').first()).toBeVisible()
  await page.getByRole('button', { name: /Tiếp tục/i }).click()
  await page.getByRole('radio', { name: /Cabin B-302/i }).check()
  await page.locator('input[name="wb-v3-bundle-0"]').nth(1).check()
  await page.locator('#person-0-packageVoucherCode').fill('vip2026')
  await page.locator('input[type="checkbox"]').first().check()
  await page.getByRole('button', { name: /Tiếp tục/i }).click()
  await page.locator('input[id$="-fullName"]').first().fill('Nguyễn Văn A')
  await page.locator('input[id$="-email"]').first().fill('a@example.com')
  await page.getByRole('button', { name: /Thanh toán toàn bộ/i }).click()
  await page.locator('button[type="submit"]').click()
  await expect(page.getByText('Tổng tiền thanh toán')).toBeVisible()

  await page.locator('input[type="checkbox"]').last().check()
  await page.getByRole('button', { name: 'Tạo đặt chỗ' }).click()
  await expect(page.getByText('Cần kiểm tra kết quả trước khi đặt lại')).toBeVisible()
  expect(captured.bookingPosts).toBe(1)

  // Reload browser and confirm durable pending restores recovery banner and prevents duplicate POST
  await page.reload()
  await expect(page.getByText('Cần kiểm tra kết quả trước khi đặt lại')).toBeVisible()
  await page.screenshot({ path: path.join(screenshotDir, 'webbooking-reload-recovery-1440x900.png'), fullPage: true })
  await page.getByRole('button', { name: 'Đối chiếu kết quả đặt chỗ' }).click()
  await expect(page.getByText('BK-WB-D06').first()).toBeVisible()
  expect(captured.recoveryKey).toBe(captured.idempotencyKey)
  expect(captured.bookingPosts).toBe(1)
  expect(unexpectedRequests).toEqual([])
})

test('HF-E22 + HF-E28 WebBooking: ambiguous 409 RECOVERY_IN_PROGRESS preserves pending across reload and displays partial insurance attribution', async ({ page }) => {
  const { captured, unexpectedRequests } = await setupCustomerMocks(page, { ambiguousConflict409: true })

  await page.goto(`/booking/party?cruiseId=${CRUISE_ID}`)
  await expect(page.getByText('Hải trình Vịnh Hạ Long V3').first()).toBeVisible()
  await page.getByRole('button', { name: /Tiếp tục/i }).click()
  await page.getByRole('radio', { name: /Cabin B-302/i }).check()
  await page.locator('input[name="wb-v3-bundle-0"]').nth(1).check()
  await page.locator('#person-0-packageVoucherCode').fill('vip2026')
  await page.locator('input[type="checkbox"]').first().check()
  await page.getByRole('button', { name: /Tiếp tục/i }).click()
  await page.locator('input[id$="-fullName"]').first().fill('Nguyễn Văn A')
  await page.locator('input[id$="-email"]').first().fill('a@example.com')
  await page.getByRole('button', { name: /Thanh toán toàn bộ/i }).click()
  await page.locator('button[type="submit"]').click()
  await expect(page.getByText('Tổng tiền thanh toán')).toBeVisible()

  await page.locator('input[type="checkbox"]').last().check()
  await page.getByRole('button', { name: 'Tạo đặt chỗ' }).click()
  // Ambiguous 409 RECOVERY_IN_PROGRESS must preserve pending recovery (not clear!)
  await expect(page.getByText('Cần kiểm tra kết quả trước khi đặt lại')).toBeVisible()
  expect(captured.bookingPosts).toBe(1)

  await page.reload()
  await expect(page.getByText('Cần kiểm tra kết quả trước khi đặt lại')).toBeVisible()
  await page.getByRole('button', { name: 'Đối chiếu kết quả đặt chỗ' }).click()
  await expect(page.getByText('BK-WB-D06').first()).toBeVisible()
  await expect(page.getByText(/xác minh một phần/i)).toBeVisible()
  expect(captured.recoveryKey).toBe(captured.idempotencyKey)
  expect(captured.bookingPosts).toBe(1)
  expect(unexpectedRequests).toEqual([])
})
