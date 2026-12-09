import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
// Reuse the host's installed Playwright; no dependency installation is required.
const { chromium } = await import(process.env.CASMS_PLAYWRIGHT_MODULE || 'playwright')
const root = fileURLToPath(new URL('../../../', import.meta.url))
const shots = path.join(root, 'reports/d07/screenshots')
let browser, admin, booking
before(async () => {
  fs.mkdirSync(shots, { recursive: true })
  admin = await createServer({ root: path.join(root, 'CASMS_WebAdmin'), configFile: path.join(root, 'CASMS_WebAdmin/vite.config.ts'), server: { port: 5197, strictPort: true } }); await admin.listen()
  booking = await createServer({ root: path.join(root, 'CASMS_WebBooking'), configFile: path.join(root, 'CASMS_WebBooking/vite.config.ts'), server: { port: 5198, strictPort: true } }); await booking.listen()
  browser = await chromium.launch({ headless: true })
})
after(async () => { await browser?.close(); await admin?.close(); await booking?.close() })
const ok = (route, data) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data }) })
const fail = (route, status, code, message) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ success: false, code, message }) })
const account = (id = 'a') => ({ onboardAccountId: 'account-' + id, bookingId: 'booking-' + id, cruiseId: 'cruise-a', accountStatus: 'ACTIVE', currency: 'VND', settlementStatus: null })
const statement = { settlementId: 'settlement-a', accountId: 'account-a', baseCurrency: 'VND', totalCharges: '1234.5600', totalRefunds: '34.5600', totalPayments: '0', outstandingBalance: '1200.0000', refundDue: '0', settlementStatus: 'Pending', accountStatus: 'ACTIVE', startedAt: '2026-12-09T00:00:00Z', completedAt: null, items: [{ settlementItemId: 'item-a', amount: '34.5600', currency: 'VND', description: 'Hoàn tác đồ uống', occurredAt: '2026-12-09T00:00:00Z', itemType: 'REVERSAL', sourceTransactionId: 'transaction-reversal-a', sourcePaymentId: null }] }
async function pageFor(kind = 'admin', query = '') {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.on('pageerror', error => { page.errors.push(error.message) }); page.errors = []
  page.open = () => page.goto(`http://127.0.0.1:${kind === 'admin' ? 5197 : 5198}/tests/helpers/d07-harness.html${query}`)
  return page
}
async function financeRoutes(page, handler) {
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/payment/guest/folio/account') return ok(route, account(url.searchParams.get('bookingId')?.endsWith('b') ? 'b' : 'a'))
    const id = url.pathname.includes('account-b') ? 'b' : 'a'
    if (url.pathname.endsWith('/balance')) return ok(route, { accountId: 'account-' + id, cruiseId: 'cruise-a', baseCurrency: 'VND', accountStatus: 'ACTIVE', totalCharges: '1234.5600', totalRefunds: '34.5600', totalPayments: '0', outstandingBalance: '1200.0000' })
    if (url.pathname.endsWith('/transactions')) return ok(route, [{ transactionId: 'transaction-a', accountId: 'account-' + id, amount: '34.5600', currency: 'VND', transactionType: 'REVERSAL', status: 'POSTED', description: 'Hoàn tác đồ uống', transactionTimestamp: '2026-12-09T00:00:00Z', originalTransactionId: 'original-transaction-a' }])
    return handler(route, url)
  })
}
async function absent(route) { return fail(route, 404, 'RESOURCE_NOT_FOUND', `FinalSettlement for account not found with id: ${new URL(route.request().url()).pathname.match(/onboard-accounts\/([^/]+)/)?.[1] || 'account-a'}`) }
async function openSettlement(page) {
  await page.getByRole('button', { name: 'Lập quyết toán chi tiêu trên tàu', exact: true }).click()
  return page.getByRole('button', { name: 'Lập bảng quyết toán', exact: true })
}
test('D07 T14: missing account differs from empty statement and arbitrary 404', async () => {
  const page = await pageFor()
  let mode = 'missing'
  await page.route(url => url.pathname.startsWith('/api/'), route => mode === 'missing' ? fail(route, 404, 'RESOURCE_NOT_FOUND', 'Onboard account not available') : fail(route, 404, 'RESOURCE_NOT_FOUND', 'Booking not found with id: booking-a'))
  await page.open(); await page.getByText('Đặt chỗ chưa có tài khoản chi tiêu trên tàu để quyết toán.').waitFor()
  mode = 'invalid'; await page.reload(); await page.getByRole('button', { name: 'Tải lại tài khoản chi tiêu' }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Lập quyết toán chi tiêu trên tàu', exact: true }).count(), 0)
  assert.deepEqual(page.errors, []); await page.close()
})
test('D07 T15/T16/T17/T19: canonical readback, double click, reversal history, desktop/mobile', async () => {
  const page = await pageFor(); let posts = 0, created = false
  await financeRoutes(page, async route => {
    if (route.request().method() === 'POST') { posts++; assert.deepEqual(route.request().postDataJSON(), { accountId: 'account-a' }); created = true; return ok(route, statement) }
    return created ? ok(route, statement) : absent(route)
  })
  await page.open(); await page.getByText('Tham chiếu original-transaction-a', { exact: false }).waitFor()
  await page.screenshot({ path: path.join(shots, 'D07-06-onboard-folio-FIXTURE.png'), fullPage: true })
  const button = await openSettlement(page)
  await page.screenshot({ path: path.join(shots, 'D07-07-settlement-preview-FIXTURE.png'), fullPage: true })
  await button.evaluate(el => { el.click(); el.click() })
  await page.getByRole('dialog').waitFor({ state: 'hidden' }); await page.getByText(/Lập lúc/).waitFor(); await page.getByText('1.200,0000 VND', { exact: true }).waitFor()
  await page.getByText(/Khoản hoàn tác/).waitFor(); assert.equal(posts, 1)
  await page.screenshot({ path: path.join(shots, 'D07-08-settlement-result-FIXTURE.png'), fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 }); await page.screenshot({ path: path.join(shots, 'D07-09-reversal-history-narrow-FIXTURE.png'), fullPage: true })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); assert.deepEqual(page.errors, []); await page.close()
})
test('D07 T22: successful creation plus failed readback stays committed and locked after reload', async () => {
  const page = await pageFor(); let created = false, posts = 0
  await financeRoutes(page, route => {
    if (route.request().method() === 'POST') { posts++; created = true; return ok(route, statement) }
    return created ? fail(route, 503, 'UNAVAILABLE', 'Unavailable') : absent(route)
  })
  await page.open(); await (await openSettlement(page)).click()
  await page.getByText('Yêu cầu đã được ghi nhận', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Tải lại tài khoản chi tiêu' }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Lập quyết toán chi tiêu trên tàu', exact: true }).count(), 0)
  await page.screenshot({ path: path.join(shots, 'D07-10-error-recovery-FIXTURE.png'), fullPage: true })
  await page.reload(); await page.getByRole('button', { name: 'Tải lại tài khoản chi tiêu' }).waitFor(); assert.equal(posts, 1)
  assert.deepEqual(await page.evaluate(() => JSON.parse(sessionStorage.getItem('settlement-pending:fixture-finance:booking-a'))), { accountId: 'account-a', settlementId: 'settlement-a' })
  await page.close()
})
test('D07 T21: interrupted mutation requires readback and never automatically retries', async () => {
  const page = await pageFor(); let posts = 0
  await financeRoutes(page, route => { if (route.request().method() === 'POST') { posts++; return route.abort('failed') }; return absent(route) })
  await page.open(); await (await openSettlement(page)).click()
  await page.getByText(/Kết quả lập quyết toán chưa xác định/).waitFor()
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click()
  await page.getByRole('button', { name: 'Kiểm tra lại quyết toán' }).click()
  assert.equal(posts, 1); assert.equal(await page.getByRole('button', { name: 'Lập quyết toán chi tiêu trên tàu', exact: true }).count(), 0)
  await page.close()
})
test('D07 T20/T23: context switch discards dialog and permission revocation hides finance', async () => {
  const page = await pageFor(); await financeRoutes(page, route => absent(route))
  await page.open(); await openSettlement(page)
  await page.evaluate(() => window.d07.select('booking-b'))
  await page.getByRole('heading', { name: /booking-b/ }).waitFor()
  assert.equal(await page.getByRole('dialog').count(), 0)
  await page.evaluate(() => window.d07.deny())
  assert.equal(await page.getByRole('button', { name: 'Lập quyết toán chi tiêu trên tàu', exact: true }).count(), 0)
  await page.close()
})
const checkin = (passenger, status = 'InProgress') => ({ bookingPassengerId: passenger, checkinStatus: status, emergencyContactName: 'Người liên hệ', emergencyContactPhone: '+84912345678', startedAt: '2026-12-09T00:00:00Z', completedAt: status === 'BoardingReady' ? '2026-12-09T01:00:00Z' : null, boardingReadyAt: status === 'BoardingReady' ? '2026-12-09T01:00:00Z' : null, boardingBlockReason: null })
test('D07 T01/T03/T05: independent passenger check-in and CATEGORY_HOLD start', async () => {
  const page = await pageFor('booking'); const rows = new Map(); let posts = 0
  await page.route(url => url.pathname.startsWith('/api/'), route => {
    const url = new URL(route.request().url()), passenger = url.pathname.split('/')[4]
    if (url.pathname.endsWith('/start')) { posts++; assert.equal(passenger, 'passenger-a'); assert.equal(url.searchParams.get('emergencyContactPhone'), '+84912345678'); rows.set(passenger, checkin(passenger)); return ok(route, rows.get(passenger)) }
    return rows.has(passenger) ? ok(route, rows.get(passenger)) : fail(route, 404, 'CHECKIN_RECORD_NOT_FOUND', 'Not started')
  })
  await page.open(); const row = page.getByTestId('online-checkin-row-passenger-a')
  await row.getByRole('button', { name: /Khai báo|Bắt đầu/ }).click()
  const dialog = page.getByRole('dialog'); await dialog.getByLabel(/Tên người liên hệ/).fill('Người liên hệ')
  await dialog.getByLabel(/Số điện thoại/).fill('0912345678')
  const submit = dialog.getByRole('button', { name: /Lưu|Ghi nhận|Xác nhận khai báo/ })
  await submit.evaluate(el => { el.click(); el.click() })
  await row.getByText('Đang thực hiện', { exact: true }).waitFor(); assert.equal(posts, 1)
  await page.getByTestId('online-checkin-row-passenger-b').getByText('Chưa bắt đầu', { exact: true }).waitFor()
  await page.screenshot({ path: path.join(shots, 'D07-03-online-checkin-passenger-scope-FIXTURE.png'), fullPage: true })
  assert.deepEqual(page.errors, []); await page.close()
})
test('D07 T02/T04: desk shows missing physical cabin without treating it as a start prohibition', async () => {
  const page = await pageFor('admin', '?checkin')
  await page.route(url => url.pathname.startsWith('/api/'), route => route.request().method() === 'POST' ? fail(route, 409, 'CHECKIN_CABIN_ALLOCATION_REQUIRED', 'Cabin required') : ok(route, checkin('passenger-a')))
  await page.open(); await page.getByText('Chưa phân bổ cabin vật lý', { exact: true }).first().waitFor()
  await page.screenshot({ path: path.join(shots, 'D07-02-checkin-desk-eligibility-FIXTURE.png'), fullPage: true })
  assert.deepEqual(page.errors, []); await page.close()
})
const catalogue = { cruiseId: 'cruise-a', services: [{ serviceId: 'service-a', serviceName: 'Dịch vụ thử', unitPrice: 1000, currency: 'VND', canBuyPreCruise: true, canBuyOnboard: true, canSellIndependently: true, requiresSchedule: false, remainingCapacity: 3, placements: [], schedules: [] }] }
test('D07 T07/T09/T10/T23: service dialogs reset per passenger and foreign cruise is rejected', async () => {
  const page = await pageFor('booking', '?services'); let wrongCruise = false
  const request = { id: 'request-a', passengerId: 'identity-a', bookingId: 'booking-a', bookingPassengerId: 'passenger-a', serviceId: 'service-a', serviceName: 'Dịch vụ của An', quantity: 1, status: 'REQUESTED', requestTime: '2026-12-09T00:00:00Z', unitPriceSnapshot: 1000, currencySnapshot: 'VND' }
  await page.route(url => url.pathname.startsWith('/api/'), route => new URL(route.request().url()).pathname.endsWith('/catalogue') ? ok(route, { ...catalogue, cruiseId: wrongCruise ? 'cruise-other' : 'cruise-a' }) : ok(route, [request]))
  await page.open(); await page.getByRole('button', { name: 'Chỉnh sửa', exact: true }).click()
  await page.evaluate(() => window.d07.select('booking-b'))
  assert.equal(await page.getByRole('dialog').count(), 0)
  await page.getByLabel('Chọn hành khách trong đặt chỗ').selectOption('passenger-b')
  await page.getByText('Hành khách chưa có yêu cầu dịch vụ nào cho chuyến đi này.').waitFor()
  wrongCruise = true; await page.getByRole('button', { name: 'Làm mới danh mục', exact: true }).click()
  await page.getByText(/Danh mục dịch vụ không thuộc chuyến đi đang chọn/).waitFor()
  await page.screenshot({ path: path.join(shots, 'D07-05-passenger-service-entitlement-FIXTURE.png'), fullPage: true })
  assert.deepEqual(page.errors, []); await page.close()
})

test('D07 stale readback disables an already-open settlement confirmation', async () => {
  const page = await pageFor(); let unavailable = false
  await financeRoutes(page, route => unavailable ? fail(route, 503, 'UNAVAILABLE', 'Unavailable') : absent(route))
  await page.open(); const confirm = await openSettlement(page)
  unavailable = true
  await page.evaluate(() => [...document.querySelectorAll('button')].find(el => el.textContent === 'Kiểm tra lại quyết toán').click())
  await page.getByText('Không tải được dữ liệu', { exact: true }).waitFor()
  assert.equal(await confirm.isDisabled(), true)
  await page.close()
})
test('D07 T06: unauthorized online passenger does not expose a check-in mutation', async () => {
  const page = await pageFor('booking')
  await page.route(url => url.pathname.startsWith('/api/'), route => fail(route, 403, 'ACCESS_DENIED', 'Forbidden'))
  await page.open(); await page.getByTestId('online-checkin-row-passenger-a').getByText('Không có quyền thao tác', { exact: true }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Bắt đầu Check-in online', exact: true }).count(), 0)
  await page.setViewportSize({ width: 390, height: 844 }); await page.screenshot({ path: path.join(shots, 'D07-online-checkin-forbidden-narrow-FIXTURE.png'), fullPage: true })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  await page.close()
})
const savedRequest = { id: 'request-a', passengerId: 'identity-a', bookingId: 'booking-a', bookingPassengerId: 'passenger-a', serviceId: 'service-a', serviceName: 'Dịch vụ thử', quantity: 1, status: 'REQUESTED', requestTime: '2026-12-09T00:00:00Z', unitPriceSnapshot: 1000, currencySnapshot: 'VND' }
test('D07 service creation interruption survives reload and recovers by original operation key', async () => {
  const page = await pageFor('booking', '?services'); let posts = 0, recovered = false
  await page.route(url => url.pathname.startsWith('/api/'), route => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/catalogue')) return ok(route, catalogue)
    if (route.request().method() === 'POST') { posts++; return route.abort('failed') }
    if (url.pathname.endsWith('/by-operation-key')) { assert.ok(url.searchParams.get('key')); recovered = true; return ok(route, savedRequest) }
    return ok(route, recovered ? [savedRequest] : [])
  })
  await page.open(); await page.getByLabel('Chọn dịch vụ *', { exact: true }).selectOption('service-a')
  await page.getByRole('button', { name: 'Gửi yêu cầu dịch vụ', exact: true }).click()
  await page.getByRole('button', { name: 'Kiểm tra kết quả vừa gửi', exact: true }).waitFor()
  await page.reload(); await page.getByRole('button', { name: 'Kiểm tra kết quả vừa gửi', exact: true }).click()
  await page.getByRole('button', { name: 'Chỉnh sửa', exact: true }).waitFor()
  assert.equal(posts, 1); assert.equal(recovered, true)
  assert.equal(await page.evaluate(() => sessionStorage.getItem('service-request-pending:fixture-passenger:booking-a:passenger-a:cruise-a')), null)
  await page.close()
})
test('D07 R01: matching service values do not attribute an uncertain edit to a committed operation', async () => {
  const page = await pageFor('booking', '?services'); let puts = 0
  await page.route(url => url.pathname.startsWith('/api/'), route => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/catalogue')) return ok(route, catalogue)
    if (route.request().method() === 'PUT') { puts++; return route.abort('failed') }
    const saved = { ...savedRequest, quantity: puts ? 2 : 1 }
    return ok(route, url.pathname.endsWith('/request-a') ? saved : [saved])
  })
  await page.open(); await page.getByRole('button', { name: 'Chỉnh sửa', exact: true }).click()
  const dialog = page.getByRole('dialog'); await dialog.getByLabel('Số lượng *', { exact: true }).fill('2')
  await dialog.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click()
  await dialog.getByRole('button', { name: 'Kiểm tra kết quả cập nhật', exact: true }).click()
  await page.getByText(/Dữ liệu hiện tại khớp nội dung cần cập nhật, nhưng chưa xác định được kết quả/).waitFor()
  assert.equal(await dialog.getByRole('button', { name: 'Lưu thay đổi', exact: true }).isDisabled(), true)
  assert.equal(await page.getByText('Đã đối chiếu và xác nhận cập nhật yêu cầu dịch vụ trên hệ thống.', { exact: true }).count(), 0)
  assert.equal(puts, 1); await page.close()
})

test('D07 R01: unrelated latest statement never clears an uncertain settlement intent', async () => {
  const page = await pageFor(); let posts = 0, hasStatement = false
  await financeRoutes(page, route => {
    if (route.request().method() === 'POST') { posts++; hasStatement = true; return route.abort('failed') }
    return hasStatement ? ok(route, { ...statement, settlementId: 'another-actors-statement' }) : absent(route)
  })
  await page.open(); await (await openSettlement(page)).click()
  await page.getByText(/Kết quả lập quyết toán chưa xác định/).waitFor()
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click()
  await page.getByRole('button', { name: 'Kiểm tra lại quyết toán', exact: true }).click()
  await page.getByText(/Bảng quyết toán hiện có chưa đủ để xác định kết quả/).waitFor()
  assert.equal(await page.evaluate(() => sessionStorage.getItem('settlement-pending:fixture-finance:booking-a')), 'account-a')
  assert.equal(await page.getByText('Yêu cầu đã được ghi nhận', { exact: true }).count(), 0)
  await page.reload(); await page.getByText(/Bảng quyết toán hiện có chưa đủ để xác định kết quả/).waitFor()
  assert.equal(posts, 1); await page.close()
})
test('D07 R01: confirmed settlement intent clears only on matching account and settlement ID', async () => {
  const page = await pageFor(); let created = false, exact = false, posts = 0
  await financeRoutes(page, route => {
    if (route.request().method() === 'POST') { posts++; created = true; return ok(route, statement) }
    return created ? ok(route, { ...statement, settlementId: exact ? 'settlement-a' : 'another-statement' }) : absent(route)
  })
  await page.open(); await (await openSettlement(page)).click()
  await page.getByText(/Bảng quyết toán hiện có chưa đủ để xác định kết quả/).waitFor()
  assert.deepEqual(await page.evaluate(() => JSON.parse(sessionStorage.getItem('settlement-pending:fixture-finance:booking-a'))), { accountId: 'account-a', settlementId: 'settlement-a' })
  exact = true; await page.getByRole('button', { name: 'Kiểm tra lại quyết toán', exact: true }).click()
  await page.waitForFunction(() => !sessionStorage.getItem('settlement-pending:fixture-finance:booking-a'))
  assert.equal(posts, 1); await page.close()
})
test('D07 R01: pending create stores no plaintext note and is isolated across logout, user and cruise', async () => {
  const page = await pageFor('booking', '?services'); let posts = 0
  await page.route(url => url.pathname.startsWith('/api/'), route => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/catalogue')) return ok(route, catalogue)
    if (route.request().method() === 'POST') { posts++; return route.abort('failed') }
    return ok(route, [])
  })
  await page.open(); await page.getByLabel('Chọn dịch vụ *', { exact: true }).selectOption('service-a')
  await page.getByLabel(/Ghi chú cho bộ phận phục vụ/).fill('sensitive-fixture-note-not-for-storage')
  await page.getByRole('button', { name: 'Gửi yêu cầu dịch vụ', exact: true }).evaluate(el => { el.click(); el.click() })
  await page.getByRole('button', { name: 'Kiểm tra kết quả vừa gửi', exact: true }).waitFor()
  const raw = await page.evaluate(() => sessionStorage.getItem('service-request-pending:fixture-passenger:booking-a:passenger-a:cruise-a'))
  const saved = JSON.parse(raw)
  assert.deepEqual(Object.keys(saved).sort(), ['key', 'signature'])
  assert.match(saved.signature, /^sha256:[a-f0-9]{64}$/)
  assert.equal(raw.includes('sensitive-fixture-note'), false)
  await page.evaluate(() => window.d07.switchUser(null))
  await page.evaluate(() => window.d07.switchUser('fixture-second-passenger'))
  await page.getByRole('button', { name: 'Gửi yêu cầu dịch vụ', exact: true }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Kiểm tra kết quả vừa gửi', exact: true }).count(), 0)
  await page.evaluate(() => window.d07.switchUser('fixture-passenger'))
  await page.getByRole('button', { name: 'Kiểm tra kết quả vừa gửi', exact: true }).waitFor()
  await page.evaluate(() => window.d07.selectCruise('cruise-other'))
  assert.equal(await page.getByRole('button', { name: 'Kiểm tra kết quả vừa gửi', exact: true }).count(), 0)
  assert.equal(await page.evaluate(() => sessionStorage.getItem('service-request-pending:fixture-passenger:booking-a:passenger-a:cruise-a')), raw)
  assert.equal(posts, 1); await page.close()
})
