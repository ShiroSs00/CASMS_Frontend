import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

const CRUISE_ID = process.env.CASMS_P05_CRUISE_ID ?? '53000000-0000-4000-8000-000000000001'
const SVC_X_ID = process.env.CASMS_P05_SVC_X_ID ?? '52000000-0000-4000-8000-000000000001'
const SHM_USER = process.env.CASMS_P05_SHM_USER ?? 'shm_p05'
const SHM_PASS = process.env.CASMS_P05_SHM_PASS ?? 'Prompt05Test!2026'
const ASM_USER = process.env.CASMS_P05_ASM_USER ?? 'asm_p05'
const ASM_PASS = process.env.CASMS_P05_ASM_PASS ?? 'Prompt05Test!2026'
const EVIDENCE_DIR = process.env.CASMS_P05_EVIDENCE_DIR ?? ''

async function login(page: Page, username: string, password: string) {
  await page.goto('/login')
  await page.locator('#auth-username').fill(username)
  await page.locator('#auth-password').fill(password)
  await Promise.all([
    page.waitForResponse(r => r.url().includes('/api/auth/me') && r.status() === 200),
    page.getByRole('button', { name: 'Đăng nhập', exact: true }).click(),
  ])
  await expect(page).not.toHaveURL(/\/login/)
}

async function maybeCapture(page: Page, name: string) {
  if (!EVIDENCE_DIR) return
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true })
  await page.screenshot({ path: path.join(EVIDENCE_DIR, name), fullPage: true })
}

test.describe.serial('Prompt 05 · Ship Manager actual Deck/Area/POS placement & workflow return', () => {
  test('05-AC01/03/04/06: queue context, historical CONFIRMED unplaced, blocked POS, and zero implicit mutation on Cancel', async ({ browser }) => {
    const context = await browser.newContext({
      baseURL: 'http://127.0.0.1:5174',
      viewport: { width: 1440, height: 900 },
      locale: 'vi-VN',
      timezoneId: 'Asia/Ho_Chi_Minh',
    })
    const page = await context.newPage()
    const mutations: string[] = []
    page.on('request', req => {
      if (['PUT', 'POST', 'DELETE'].includes(req.method()) && (
        req.url().includes('/service-placements/')
        || req.url().includes('/area-pos/')
        || req.url().includes('/ship-plan')
        || req.url().includes('/service-locations/')
      )) {
        mutations.push(`${req.method()} ${req.url()}`)
      }
    })

    await login(page, SHM_USER, SHM_PASS)
    await page.goto('/admin/staffing-reviews')
    await expect(page.getByText('P05-HL-01').first()).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText('OceVie Horizon P05').first()).toBeVisible()
    await expect(page.getByText('Chấp thuận boong')).toHaveCount(0)
    await maybeCapture(page, 'after-queue-1440x900.png')

    // Open service-locations section for cruise
    await page.goto(`/admin/staffing-reviews?cruiseId=${CRUISE_ID}&section=service-locations`)
    await expect(page.getByText('Cocktail Hoàng Hôn').first()).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText('Spa Thư Giãn').first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Chấp thuận boong' })).toHaveCount(0)

    // 05-AC06: Historical CONFIRMED Spa Thư Giãn without StaffingServicePlacement is still unplaced
    const spaRow = page.locator('tr', { hasText: 'Spa Thư Giãn' })
    await expect(spaRow.getByText('Chưa có phân công hợp lệ')).toBeVisible()
    await maybeCapture(page, 'after-detail-locations-1440x900.png')

    // 05-AC01: Click Phân công vị trí on Cocktail Hoàng Hôn -> opens StaffingV2 drawer for exact service
    const cocktailRow = page.locator('tr', { hasText: 'Cocktail Hoàng Hôn' })
    await cocktailRow.getByRole('button', { name: 'Phân công vị trí' }).click()
    await expect(page).toHaveURL(new RegExp(`section=staffing.*serviceId=${SVC_X_ID}|serviceId=${SVC_X_ID}.*section=staffing`))
    const drawer = page.getByRole('dialog', { name: /Phân công vị trí — Cocktail Hoàng Hôn/i })
    await expect(drawer).toBeVisible({ timeout: 15_000 })
    await expect(drawer.getByText('P05-HL-01 · Hải trình Hạ Long P05')).toBeVisible()
    await expect(drawer.getByText('Tham khảo từ ASM')).toBeVisible()

    // 05-AC04: Choose Deck B -> Sky Bar B -> blocked POS (lacks SERVICE_READ)
    await drawer.locator('#placement-deck').selectOption({ label: 'Boong 2 - Sun Deck' })
    await drawer.locator('#placement-area').selectOption({ label: 'Sky Bar B' })
    await drawer.locator('#placement-terminal').selectOption({ index: 1 })
    const blockedOptValue = await drawer.locator('#placement-terminal option', { hasText: 'POS Check-in' }).getAttribute('value')
    expect(blockedOptValue).toBeTruthy()
    await drawer.locator('#placement-terminal').selectOption(blockedOptValue!)
    await expect(drawer.getByText('Không thể lưu với lựa chọn hiện tại')).toBeVisible()
    await expect(drawer.getByRole('button', { name: 'Lưu phân công' })).toBeDisabled()
    await maybeCapture(page, 'after-drawer-blocked-pos-1440x900.png')

    // 05-AC03: Cancel discards local draft with ZERO mutation requests
    await drawer.getByRole('button', { name: 'Hủy' }).click()
    // If dirty confirm dialog appears, confirm discard
    const confirmDiscard = page.getByRole('button', { name: /Bỏ thay đổi|Rời đi|Đóng không lưu/i })
    if (await confirmDiscard.isVisible().catch(() => false)) {
      await confirmDiscard.click()
    }
    await expect(drawer).toBeHidden({ timeout: 5_000 })
    expect(mutations).toEqual([])

    await context.close()
  })

  test('05-AC02/05/08: 409 preserves draft without autosave, then real Deck B save updates both views without F5', async ({ browser }) => {
    test.setTimeout(60_000)
    const context = await browser.newContext({
      baseURL: 'http://127.0.0.1:5174',
      viewport: { width: 1440, height: 900 },
      locale: 'vi-VN',
      timezoneId: 'Asia/Ho_Chi_Minh',
    })
    const page = await context.newPage()
    await login(page, SHM_USER, SHM_PASS)
    await page.goto(`/admin/staffing-reviews?cruiseId=${CRUISE_ID}&section=staffing`)
    await expect(page.getByText('Cocktail Hoàng Hôn').first()).toBeVisible({ timeout: 15_000 })

    // Open drawer for Cocktail Hoàng Hôn
    const svcItem = page.locator(`li[data-service-id="${SVC_X_ID}"]`)
    await svcItem.getByRole('button', { name: 'Phân công vị trí' }).click()
    const drawer = page.getByRole('dialog', { name: /Phân công vị trí — Cocktail Hoàng Hôn/i })
    await expect(drawer).toBeVisible()

    // Select Deck B -> Sky Bar B -> POS Sky Bar B (different from ASM's suggested Deck A!)
    await drawer.locator('#placement-deck').selectOption({ label: 'Boong 2 - Sun Deck' })
    await drawer.locator('#placement-area').selectOption({ label: 'Sky Bar B' })
    const validPosValue = await drawer.locator('#placement-terminal option', { hasText: 'POS Sky Bar B' }).getAttribute('value')
    expect(validPosValue).toBeTruthy()
    await drawer.locator('#placement-terminal').selectOption(validPosValue!)
    await expect(drawer.getByText('Tóm tắt phân công sẽ lưu')).toBeVisible()
    await expect(drawer.getByText(/Khác boong gợi ý/)).toBeVisible()
    await maybeCapture(page, 'after-drawer-deckB-1440x900.png')

    // 05-AC05 (controlled MOCKED UI 409 once): draft stays open, error shown, NO autosave
    let intercepted = 0
    await page.route('**/api/cruises/staffing-requests/*/ship-plan', async route => {
      if (route.request().method() === 'PUT' && intercepted === 0) {
        intercepted += 1
        await route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({
            success: false,
            code: 'STAFFING_REVISION_CONFLICT',
            error: 'Yêu cầu đã được cập nhật. Tải lại trước khi gửi.',
          }),
        })
        return
      }
      await route.continue()
    })
    await drawer.getByRole('button', { name: 'Lưu phân công' }).click()
    await expect(drawer.getByText('Chưa lưu được phân công vị trí')).toBeVisible({ timeout: 10_000 })
    await expect(drawer.locator('#placement-terminal')).toHaveValue(validPosValue!)
    expect(intercepted).toBe(1)
    await page.unroute('**/api/cruises/staffing-requests/*/ship-plan')

    // Reload latest revision then save against REAL Backend
    const reloadBtn = drawer.getByRole('button', { name: 'Tải lại phiên bản mới nhất' })
    if (await reloadBtn.isVisible()) {
      await Promise.all([
        page.waitForResponse(r => r.url().includes('/review-details') && r.status() === 200),
        reloadBtn.click(),
      ])
    }

    await Promise.all([
      page.waitForResponse(r => r.url().includes(`/service-placements/${SVC_X_ID}`) && r.request().method() === 'PUT' && r.status() === 200),
      drawer.getByRole('button', { name: 'Lưu phân công' }).click(),
    ])
    await expect(drawer).toBeHidden({ timeout: 15_000 })

    // 05-AC02: Verified readback shows Deck B / Sky Bar B / POS Sky Bar B
    await expect(svcItem.getByText('Đã phân công')).toBeVisible({ timeout: 10_000 })
    await expect(svcItem.getByText(/Boong 2 - Sun Deck.*Sky Bar B.*POS Sky Bar B/)).toBeVisible()
    await maybeCapture(page, 'after-detail-staffing-1440x900.png')

    // Check 1280x800 responsive layout (no horizontal overflow)
    await page.setViewportSize({ width: 1280, height: 800 })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(2)
    await maybeCapture(page, 'after-detail-staffing-1280x800.png')

    // 05-AC08: Switch to Dịch vụ cần bố trí tab WITHOUT F5 -> actual placement updated, Spa still unplaced
    await page.getByRole('tab', { name: /Dịch vụ cần bố trí/i }).click()
    const cocktailLocRow = page.locator('tr', { hasText: 'Cocktail Hoàng Hôn' })
    await expect(cocktailLocRow.getByText('Đã phân công')).toBeVisible({ timeout: 10_000 })
    await expect(cocktailLocRow.getByText(/Boong 2 - Sun Deck/)).toBeVisible()
    const spaLocRow = page.locator('tr', { hasText: 'Spa Thư Giãn' })
    await expect(spaLocRow.getByText('Chưa có phân công hợp lệ')).toBeVisible()

    await context.close()
  })

  test('05-AC07: SHIP_RETURN_ASM reopens workflow so ASM can accept and regain edit permission', async ({ browser }) => {
    test.setTimeout(60_000)
    const shmCtx = await browser.newContext({
      baseURL: 'http://127.0.0.1:5174',
      viewport: { width: 1440, height: 900 },
      locale: 'vi-VN',
      timezoneId: 'Asia/Ho_Chi_Minh',
    })
    const shmPage = await shmCtx.newPage()
    await login(shmPage, SHM_USER, SHM_PASS)
    await shmPage.goto(`/admin/staffing-reviews?cruiseId=${CRUISE_ID}&section=staffing`)
    await expect(shmPage.getByText('Cocktail Hoàng Hôn').first()).toBeVisible({ timeout: 15_000 })

    // Trigger workflow-level SHIP_RETURN_ASM
    await shmPage.getByRole('button', { name: /Trả Quản lý dịch vụ và hoạt động bổ sung chương trình/i }).click()
    await shmPage.locator('textarea').last().fill('Cần bổ sung thêm khung giờ phục vụ buổi tối cho chuyến')
    await shmPage.getByRole('button', { name: /Trả Quản lý dịch vụ và hoạt động bổ sung chương trình/i }).click()
    const confirmModal = shmPage.getByRole('dialog', { name: /Xác nhận trả phương án nhân sự/i })
    await expect(confirmModal).toBeVisible()
    await Promise.all([
      shmPage.waitForResponse(r => r.url().includes('/SHIP_RETURN_ASM') && r.status() === 200),
      confirmModal.getByRole('button', { name: 'Tiếp tục' }).click(),
    ])
    await shmCtx.close()

    // ASM logs in via real UI, opens the cruise, accepts reopened handoff, and regains edit access
    const asmCtx = await browser.newContext({
      baseURL: 'http://127.0.0.1:5174',
      viewport: { width: 1440, height: 900 },
      locale: 'vi-VN',
      timezoneId: 'Asia/Ho_Chi_Minh',
    })
    const asmPage = await asmCtx.newPage()
    await login(asmPage, ASM_USER, ASM_PASS)

    await asmPage.goto('/admin/preparation-requests')
    await expect(asmPage.getByText('P05-HL-01').first()).toBeVisible({ timeout: 15_000 })
    await expect(asmPage.getByText('Cần bổ sung thêm khung giờ phục vụ buổi tối cho chuyến')).toBeVisible({ timeout: 10_000 })
    const acceptBtn = asmPage.getByRole('button', { name: 'Tiếp nhận yêu cầu', exact: true })
    await expect(acceptBtn).toBeVisible({ timeout: 10_000 })
    await Promise.all([
      asmPage.waitForResponse(r => r.url().includes(`/cruise-work/${CRUISE_ID}/ASM`) && ['PUT', 'POST'].includes(r.request().method()) && r.status() === 200),
      acceptBtn.click(),
    ])

    await asmPage.goto(`/admin/cruises/${CRUISE_ID}`)
    const locTab = asmPage.getByRole('tab', { name: /Bố trí dịch vụ|Vị trí dịch vụ/i }).first()
    await expect(locTab).toBeVisible({ timeout: 15_000 })
    await locTab.click()
    await expect(asmPage.getByRole('heading', { name: 'Dịch vụ có thể bố trí' })).toBeVisible({ timeout: 15_000 })
    await maybeCapture(asmPage, 'after-asm-reopened-1440x900.png')

    await asmCtx.close()
  })
})
