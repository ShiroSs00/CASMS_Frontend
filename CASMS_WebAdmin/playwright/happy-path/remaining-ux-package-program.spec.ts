import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

const CRUISE_ID = process.env.CASMS_P03_CRUISE_ID ?? '31000000-0000-4000-8000-000000000001'
const ASM_USER = process.env.CASMS_DEMO_ACTIVITY_SERVICE_MANAGER_USERNAME ?? 'asm_prompt03'
const ASM_PASS = process.env.CASMS_DEMO_ACTIVITY_SERVICE_MANAGER_PASSWORD ?? 'Prompt03Test!2026'
const EVIDENCE_DIR = process.env.CASMS_P03_EVIDENCE_DIR ?? ''

async function loginAsAsm(page: Page) {
  await page.goto('/login')
  await page.locator('#auth-username').fill(ASM_USER)
  await page.locator('#auth-password').fill(ASM_PASS)
  await Promise.all([
    page.waitForResponse(r => r.url().includes('/api/auth/me') && r.status() === 200),
    page.getByRole('button', { name: 'Đăng nhập', exact: true }).click(),
  ])
  await expect(page).not.toHaveURL(/\/login/)
}

async function openPackagesTab(page: Page) {
  await page.goto(`/admin/cruises/${CRUISE_ID}?work=program`)
  await page.getByRole('tab', { name: 'Gói du thuyền và giá bán' }).click()
  await page.getByRole('button', { name: 'Kiểm tra và bổ sung dịch vụ, hoạt động' }).waitFor({ timeout: 15_000 })
}

async function maybeCapture(page: Page, name: string) {
  if (!EVIDENCE_DIR) return
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true })
  await page.screenshot({ path: path.join(EVIDENCE_DIR, name), fullPage: true })
}

test.describe('Prompt 03 · Package program-check/update, missing shore tour, and resilient programs workspace', () => {
  test('03-AC01 & 03-AC02: single selected detail card and REAL 422 missing shore tour preserves form', async ({ browser }) => {
    for (const vp of [{ width: 1440, height: 900 }, { width: 1280, height: 800 }]) {
      const ctx = await browser.newContext({
        baseURL: 'http://127.0.0.1:5174',
        viewport: vp,
        locale: 'vi-VN',
        timezoneId: 'Asia/Ho_Chi_Minh',
      })
      const page = await ctx.newPage()
      await loginAsAsm(page)
      await openPackagesTab(page)

      // 03-AC01: Summary shows both offers; only ONE OfferCard rendered in detail pane
      const offerCards = page.locator('article')
      await expect(offerCards).toHaveCount(1)
      await expect(offerCards.first().getByRole('heading', { name: 'Standard P03' })).toBeVisible()

      await maybeCapture(page, `after-packages-${vp.width}x${vp.height}.png`)

      // Switch detail to Premium P03
      await page.getByRole('button', { name: 'Xem chi tiết' }).first().click()
      await expect(offerCards).toHaveCount(1)
      await expect(offerCards.first().getByRole('heading', { name: 'Premium P03' })).toBeVisible()

      if (vp.width === 1440) {
        // 03-AC02: Apply template requiring missing shore tour -> REAL 422 FARE_PACKAGE_SHORE_TOURS_MISSING
        await page.getByRole('button', { name: 'Thêm gói du thuyền' }).click()
        const drawer = page.getByRole('dialog')
        await expect(drawer).toBeVisible()
        await drawer.getByLabel('Mẫu gói đã phát hành').selectOption({ label: 'Luxury Tour P03' })
        await drawer.getByLabel('Hạng cabin trên tàu').waitFor({ timeout: 10_000 })
        await drawer.getByLabel('Hạng cabin trên tàu').selectOption({ index: 1 })

        const [createResp] = await Promise.all([
          page.waitForResponse(r => r.url().includes('/cruise-package-offers') && r.request().method() === 'POST'),
          drawer.getByRole('button', { name: 'Lưu gói nháp' }).click(),
        ])
        expect(createResp.status()).toBe(422)
        await expect(drawer).toBeVisible()
        await expect(drawer.getByText(/Không thể áp dụng gói Luxury Tour P03/)).toBeVisible()
        await expect(drawer.getByText('Tham quan Đảo Cát Bà').first()).toBeVisible()
        await expect(drawer.getByRole('link', { name: 'Mở danh sách mẫu gói' })).toBeVisible()
        await maybeCapture(page, 'after-missing-tour-422-1440x900.png')
        await drawer.getByRole('button', { name: 'Hủy' }).click()
      }

      await ctx.close()
    }
  })

  test('03-AC03..06: REAL program-check grouped targets, supplement drawer defaults, error handling [MOCKED UI], REAL program-update & tab refresh without F5', async ({ page }) => {
    await loginAsAsm(page)
    await openPackagesTab(page)

    // 03-AC03: Open check modal -> REAL GET /program-check
    const [checkResp] = await Promise.all([
      page.waitForResponse(r => r.url().includes('/program-check') && r.request().method() === 'GET'),
      page.getByRole('button', { name: 'Kiểm tra và bổ sung dịch vụ, hoạt động' }).click(),
    ])
    expect(checkResp.status()).toBe(200)

    const modal = page.getByRole('dialog')
    await expect(modal.getByRole('heading', { name: /Dịch vụ chưa được bổ sung \(2\)/ })).toBeVisible()
    await expect(modal.getByRole('heading', { name: /Hoạt động chưa được bổ sung \(1\)/ })).toBeVisible()
    await expect(modal.getByText('Spa Thư Giãn Hoàng Hôn')).toBeVisible()
    await expect(modal.getByText('Wi-Fi Tốc Độ Cao')).toBeVisible()
    await expect(modal.getByText('Đêm nhạc Sunset Gala')).toBeVisible()
    await expect(modal.getByText('Trên tàu')).toBeVisible()

    await maybeCapture(page, 'after-program-check-modal-1440x900.png')

    // 03-AC04: Open supplement drawer from snapshot
    await modal.getByRole('button', { name: 'Bổ sung (3)' }).click()
    const drawer = page.getByRole('dialog')
    await expect(drawer.getByRole('heading', { name: 'Bổ sung dịch vụ và hoạt động vào chương trình chuyến' })).toBeVisible()

    // Wait for program-options to load (deck options become available)
    const deckSelects = drawer.locator('select[id^="supp-deck-"]')
    await expect(deckSelects).toHaveCount(2)
    await expect(deckSelects.first().locator('option')).toHaveCount(3, { timeout: 10_000 })

    // Verify conditional schedule: only 1 service has serviceSchedule inputs (Spa), Wi-Fi does NOT
    await expect(drawer.locator('input[id^="supp-svc-cap-"]')).toHaveCount(1)
    await expect(drawer.locator('input[id^="supp-svc-cap-"]').first()).toHaveValue('8')
    await expect(drawer.locator('input[id^="supp-svc-staff-"]').first()).toHaveValue('2')
    await expect(drawer.locator('input[id^="supp-act-cap-"]').first()).toHaveValue('60')
    await expect(drawer.locator('input[id^="supp-act-staff-"]').first()).toHaveValue('3')

    // Fill SERVICE 1 & SERVICE 2 decks and notes
    for (let i = 0; i < 2; i++) {
      await deckSelects.nth(i).selectOption({ index: 1 })
      await drawer.locator('textarea[id^="supp-note-"]').nth(i).fill(`Đề xuất bố trí tại boong 1 cho dịch vụ ${i + 1}`)
    }

    // Fill all date & 24h HH:mm time inputs on DateTime24Field (2 for Spa, 2 for Gala)
    const allDateInputs = drawer.locator('input[type="date"]')
    await expect(allDateInputs).toHaveCount(4)
    await allDateInputs.nth(0).fill('2031-07-11')
    await allDateInputs.nth(1).fill('2031-07-11')
    await allDateInputs.nth(2).fill('2031-07-11')
    await allDateInputs.nth(3).fill('2031-07-11')

    const allTimeInputs = drawer.locator('input[id$="-time"]')
    await expect(allTimeInputs).toHaveCount(4)
    await allTimeInputs.nth(0).fill('10:00')
    await allTimeInputs.nth(1).fill('12:00')
    await allTimeInputs.nth(2).fill('18:00')
    await allTimeInputs.nth(3).fill('20:00')

    await drawer.locator('input[id^="supp-svc-loc-"]').first().fill('Khu Spa Boong 1')
    await drawer.locator('select[id^="supp-act-area-"]').first().selectOption({ index: 1 })
    await maybeCapture(page, 'after-supplement-drawer-1440x900.png')

    // 03-AC05 [MOCKED UI]: 400 VALIDATION_FAILED maps indexed error, preserves draft
    await page.route('**/program-update', async route => {
      const body = route.request().postDataJSON() as { items: { resourceType: string }[] }
      const svcIndex = body.items.findIndex(item => item.resourceType === 'SERVICE')
      await route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({
          success: false,
          code: 'VALIDATION_FAILED',
          message: 'Dữ liệu bổ sung chưa hợp lệ.',
          details: { [`items[${svcIndex}].serviceLocationNote`]: 'Ghi chú không hợp lệ từ server' },
        }),
      })
    })
    await drawer.getByRole('button', { name: 'Cập nhật (3)' }).click()
    await expect(drawer.getByText('Ghi chú không hợp lệ từ server')).toBeVisible()
    await page.unroute('**/program-update')

    // 03-AC05 [MOCKED UI]: 409 FARE_PROGRAM_STALE refreshes check, preserves draft, no auto-resend
    let stalePosts = 0
    await page.route('**/program-update', async route => {
      stalePosts++
      await route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({
          success: false,
          code: 'FARE_PROGRAM_STALE',
          message: 'Phiên bản chuyến đã thay đổi.',
        }),
      })
    })
    await drawer.getByRole('button', { name: 'Cập nhật (3)' }).click()
    await expect(drawer.getByText('Dữ liệu gói hoặc phiên bản chuyến đã thay đổi')).toBeVisible()
    expect(stalePosts).toBe(1)
    await expect(drawer.locator('input[id^="supp-svc-loc-"]').first()).toHaveValue('Khu Spa Boong 1')
    await page.unroute('**/program-update')

    // 03-AC06: REAL POST /program-update -> 200 OK
    const [updateResp] = await Promise.all([
      page.waitForResponse(r => r.url().includes('/program-update') && r.request().method() === 'POST'),
      drawer.getByRole('button', { name: 'Cập nhật (3)' }).click(),
    ])
    expect(updateResp.status()).toBe(200)
    await expect(page.getByText('Đã cập nhật thành phần chương trình')).toBeVisible()

    // Re-check confirms 0 missing items
    await page.getByRole('button', { name: 'Kiểm tra và bổ sung dịch vụ, hoạt động' }).click()
    const emptyModal = page.getByRole('dialog')
    await expect(emptyModal.getByText('Tất cả dịch vụ và hoạt động thuộc các gói du thuyền đã được bổ sung vào chuyến.')).toBeVisible()
    await emptyModal.getByRole('button', { name: 'Đóng', exact: true }).click()

    // Switch tabs WITHOUT F5 -> new activity, serving window, and service location proposals are visible!
    await page.getByRole('tab', { name: 'Hoạt động, tour và dịch vụ' }).click()
    await expect(page.getByText('Đêm nhạc Sunset Gala')).toBeVisible()
    // PO addendum: preparation link is "Xem chi tiết", NOT "Điều hành"
    await expect(page.getByRole('link', { name: /Xem chi tiết/ })).toBeVisible()
    await expect(page.getByRole('link', { name: /^Điều hành$/ })).toHaveCount(0)

    await page.locator('#cruise-program-tab-serving-windows').click()
    await expect(page.getByText('Spa Thư Giãn Hoàng Hôn')).toBeVisible()
    await maybeCapture(page, 'after-programs-refreshed-1440x900.png')

    await page.getByRole('tab', { name: 'Bố trí dịch vụ trên boong' }).click()
    await expect(page.getByText('Spa Thư Giãn Hoàng Hôn').first()).toBeVisible()
    await expect(page.getByText('Wi-Fi Tốc Độ Cao').first()).toBeVisible()
  })

  test('03-AC07 [MOCKED UI]: operational-windows 500 shows error+retry while other groups remain visible', async ({ page }) => {
    await loginAsAsm(page)
    await page.route('**/operational-windows*', async route => {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ success: false, code: 'INTERNAL_ERROR', message: 'Lỗi tải khung giờ vận hành.' }),
      })
    })
    await page.goto(`/admin/cruises/${CRUISE_ID}?work=program`)
    await expect(page.getByText('Đêm nhạc Sunset Gala')).toBeVisible()
    await page.locator('#cruise-program-tab-serving-windows').click()
    await expect(page.getByText('Chưa tải được khung giờ vận hành')).toBeVisible()
    await expect(page.getByText('Spa Thư Giãn Hoàng Hôn')).toBeVisible()
    await expect(page.getByText(/0 khung đang hoạt động/)).toHaveCount(0)
    await maybeCapture(page, 'after-op-windows-500-1440x900.png')
  })
})
