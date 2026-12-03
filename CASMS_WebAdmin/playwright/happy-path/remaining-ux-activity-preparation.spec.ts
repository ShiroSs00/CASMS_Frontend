import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

const OUT_DIR = 'C:/Users/USER/.gemini/antigravity/brain/74dcd429-754a-47b6-881d-6113119a3adb/prompt08-evidence'
const BASE = 'http://127.0.0.1:5174'
const DRAFT_CRUISE = '08000000-0000-4000-8000-000000000020'
const DRAFT_ACT = '08000000-0000-4000-8000-000000000030'
const PUB_ACT = '08000000-0000-4000-8000-000000000031'

test.beforeAll(() => {
  fs.mkdirSync(OUT_DIR, { recursive: true })
})

async function loginAsm(page: import('@playwright/test').Page) {
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
  await page.locator('input[type="text"], input[name="username"]').first().fill('asm_p08_ui')
  await page.locator('input[type="password"]').first().fill('Password123!')
  await page.getByRole('button', { name: /đăng nhập/i }).click()
  await page.waitForURL(url => !url.pathname.includes('/login'), { timeout: 15000 })
}

test('08-AC01/04/05: ASM preparation detail hides operations/registration, shows clear capacity semantics, and returns to exact program context', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await loginAsm(page)

  // Track any unexpected registration fetches during preparation
  const registrationCalls: string[] = []
  page.on('request', req => {
    if (req.url().includes('/activities/registrations')) {
      registrationCalls.push(req.url())
    }
  })

  await page.goto(`${BASE}/admin/cruises/${DRAFT_CRUISE}?work=program&asmTab=program`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByText('Workshop Làm Đèn Lồng (Chuẩn bị)')).toBeVisible({ timeout: 15000 })

  const viewBtn = page.getByRole('link', { name: /Xem chi tiết hoạt động: Workshop Làm Đèn Lồng/i })
  await expect(viewBtn).toBeVisible()
  await expect(page.getByRole('link', { name: /Điều hành hoạt động: Workshop Làm Đèn Lồng/i })).toHaveCount(0)

  await page.screenshot({ path: path.join(OUT_DIR, 'after-asm-program-1440x900.png'), fullPage: true })

  // Navigate to activity detail from program
  await viewBtn.click()
  await page.waitForURL(url => url.pathname === `/admin/activities/${DRAFT_ACT}`, { timeout: 15000 })
  await expect(page.getByText('Chuẩn bị hoạt động')).toBeVisible({ timeout: 15000 })
  await expect(page.getByText('Chuyến đang trong giai đoạn chuẩn bị')).toBeVisible()

  // 08-AC01: No operational / registration / BOOKING_READ controls in preparation
  await expect(page.getByRole('button', { name: 'Mở đăng ký' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Dời lịch do thời tiết' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Hủy hoạt động' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Đăng ký tham gia' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Tham gia & điểm danh' })).toHaveCount(0)
  await expect(page.getByText('Cần quyền xem đặt chỗ')).toHaveCount(0)
  expect(registrationCalls).toHaveLength(0)

  // 08-AC05: Clear separation of registration state vs physical capacity (never "Chỗ còn lại: 0")
  await expect(page.getByText('Chưa nhận đăng ký (chuyến đang chuẩn bị)')).toBeVisible()
  await expect(page.getByText('Sức chứa cấu hình')).toBeVisible()
  await expect(page.getByText('Sức chứa vật lý còn lại')).toBeVisible()
  await expect(page.getByText('30 chỗ').first()).toBeVisible()

  await page.screenshot({ path: path.join(OUT_DIR, 'after-activity-prep-detail-1440x900.png'), fullPage: true })

  // 1280x800 check
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.waitForTimeout(300)
  await page.screenshot({ path: path.join(OUT_DIR, 'after-activity-prep-detail-1280x800.png'), fullPage: true })

  // 08-AC04: Reload preserves return context & returns to exact cruise/work/asmTab
  await page.reload({ waitUntil: 'domcontentloaded' })
  const backLink = page.getByRole('link', { name: 'Quay lại chương trình chuyến' }).first()
  await expect(backLink).toBeVisible({ timeout: 15000 })
  await backLink.click()
  await page.waitForURL(url =>
    url.pathname === `/admin/cruises/${DRAFT_CRUISE}`
    && url.searchParams.get('work') === 'program'
    && url.searchParams.get('asmTab') === 'program',
  { timeout: 15000 })

  // 08-AC04 negative: external returnTo is sanitized to same-cruise safe fallback
  await page.goto(
    `${BASE}/admin/activities/${DRAFT_ACT}?cruiseId=${DRAFT_CRUISE}&returnTo=${encodeURIComponent('https://evil.example/phish')}`,
    { waitUntil: 'domcontentloaded' },
  )
  const sanitizedLink = page.getByRole('link', { name: 'Quay lại chương trình chuyến' }).first()
  await expect(sanitizedLink).toBeVisible({ timeout: 15000 })
  const href = await sanitizedLink.getAttribute('href')
  expect(href).toBe(`/admin/cruises/${DRAFT_CRUISE}?section=program`)
})

test('08-AC06: Operational activity on PUBLISHED cruise keeps lifecycle, weather reschedule, and registration panels', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await loginAsm(page)

  await page.goto(`${BASE}/admin/activities/${PUB_ACT}`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByText('Gala Hoàng Hôn (Vận hành)')).toBeVisible({ timeout: 15000 })
  await expect(page.getByRole('heading', { name: 'Điều hành hoạt động' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Dời lịch do thời tiết' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Hủy hoạt động' })).toBeVisible()
  await expect(page.getByText('Đang nhận đăng ký')).toBeVisible()
  await expect(page.getByText('40 chỗ').first()).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Đăng ký tham gia' })).toBeVisible()

  await page.screenshot({ path: path.join(OUT_DIR, 'after-activity-operation-detail-1440x900.png'), fullPage: true })
})

test('08-AC07/08: Package Coverage real backend + 403/500/decode errors without hiding panel or breaking program', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await loginAsm(page)

  // 1. Real backend coverage
  await page.goto(`${BASE}/admin/cruises/${DRAFT_CRUISE}?work=program&asmTab=program`, { waitUntil: 'domcontentloaded' })
  const covHeading = page.getByRole('heading', { name: 'Dịch vụ cần chuẩn bị theo gói dự kiến' })
  await expect(covHeading).toBeVisible({ timeout: 15000 })
  await expect(page.getByText('Đối chiếu dịch vụ từ các gói được chọn ở bước lập kế hoạch.')).toBeVisible()
  await expect(page.getByText('Spa Thảo Mộc Boong 5')).toBeVisible()
  await expect(page.getByText('Bắt buộc (G02)')).toHaveCount(0)
  await covHeading.scrollIntoViewIfNeeded()
  await page.waitForTimeout(300)
  await page.screenshot({ path: path.join(OUT_DIR, 'after-package-coverage-1440x900.png'), fullPage: false })

  // 2. 403 Forbidden -> panel stays visible (never return null), program intact
  await page.route(`**/cruise-plans/${DRAFT_CRUISE}/package-coverage`, route =>
    route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ success: false, code: 'ACCESS_DENIED', error: 'Forbidden' }) }),
  )
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByText('Workshop Làm Đèn Lồng (Chuẩn bị)')).toBeVisible({ timeout: 15000 })
  await expect(page.getByText('Chưa có quyền đối chiếu dịch vụ theo gói dự kiến')).toBeVisible({ timeout: 15000 })
  await page.unroute(`**/cruise-plans/${DRAFT_CRUISE}/package-coverage`)

  // 3. 500 Server Error -> clear notice + scoped retry, no fake 0 count, program intact
  await page.route(`**/cruise-plans/${DRAFT_CRUISE}/package-coverage`, route =>
    route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ success: false, code: 'INTERNAL_ERROR', error: 'Server failure' }) }),
  )
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByText('Workshop Làm Đèn Lồng (Chuẩn bị)')).toBeVisible({ timeout: 15000 })
  await expect(page.getByText('Máy chủ gặp sự cố khi đối chiếu gói dự kiến')).toBeVisible({ timeout: 15000 })
  await expect(page.getByRole('button', { name: 'Tải lại mục đối chiếu' })).toBeVisible()
  await expect(page.getByText('Bắt buộc: 0')).toHaveCount(0)
  await page.getByText('Máy chủ gặp sự cố khi đối chiếu gói dự kiến').scrollIntoViewIfNeeded()
  await page.waitForTimeout(200)
  await page.screenshot({ path: path.join(OUT_DIR, 'after-package-coverage-500-1440x900.png'), fullPage: false })
  await page.unroute(`**/cruise-plans/${DRAFT_CRUISE}/package-coverage`)

  // 4. Decode Error -> distinct from network error
  await page.route(`**/cruise-plans/${DRAFT_CRUISE}/package-coverage`, route =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: { unexpected: true } }) }),
  )
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByText('Dữ liệu phản hồi không đúng định dạng')).toBeVisible({ timeout: 15000 })
  await page.unroute(`**/cruise-plans/${DRAFT_CRUISE}/package-coverage`)
})
