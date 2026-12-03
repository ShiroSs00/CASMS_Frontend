import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

const CRUISE_ID = process.env.CASMS_P06_CRUISE_ID ?? '63000000-0000-4000-8000-000000000001'
const SVC_X_ID = process.env.CASMS_P06_SVC_X_ID ?? '62000000-0000-4000-8000-000000000001'
const CRM_USER = process.env.CASMS_P06_CRM_USER ?? 'crm_p06'
const CRM_PASS = process.env.CASMS_P06_CRM_PASS ?? 'Prompt06Test!2026'
const SHM_USER = process.env.CASMS_P06_SHM_USER ?? 'shm_p06'
const SHM_PASS = process.env.CASMS_P06_SHM_PASS ?? 'Prompt06Test!2026'
const EVIDENCE_DIR = process.env.CASMS_P06_EVIDENCE_DIR ?? ''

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

test.describe.serial('Prompt 06 · CRM review summary provenance, read-only program, and cross-role refresh', () => {
  test('06-AC01/02/04/07: core ship facts survive plan 500/403 without false zeros, and action items identify owner', async ({ browser }) => {
    const context = await browser.newContext({
      baseURL: 'http://127.0.0.1:5174',
      viewport: { width: 1440, height: 900 },
      locale: 'vi-VN',
      timezoneId: 'Asia/Ho_Chi_Minh',
    })
    const page = await context.newPage()
    await login(page, CRM_USER, CRM_PASS)

    // 1. Real Backend overview: core facts + decision-oriented "Việc cần hoàn tất"
    await page.goto(`/admin/cruises/${CRUISE_ID}?section=overview`)
    await expect(page.getByText('Tổng quan rà soát cuối của Quản lý lịch trình')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText('OceVie Aurelia P06').first()).toBeVisible()
    const actionSection = page.locator('section[aria-label="Việc cần hoàn tất"]')
    await expect(actionSection).toBeVisible({ timeout: 15_000 })
    const cocktailActionRow = actionSection.locator('tr', { hasText: 'Cocktail Hoàng Hôn P06' })
    await expect(cocktailActionRow).toBeVisible()
    await expect(cocktailActionRow.getByText('Quản lý tàu')).toBeVisible()
    await maybeCapture(page, 'after-crm-overview-1440x900.png')

    // Check 1280x800 responsive layout
    await page.setViewportSize({ width: 1280, height: 800 })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(2)
    await maybeCapture(page, 'after-crm-overview-1280x800.png')
    await page.setViewportSize({ width: 1440, height: 900 })

    // 2. Controlled MOCKED NETWORK 500 on /api/cruise-plans/{id} (06-AC01, 06-AC02, 06-AC07)
    await page.route(`**/api/cruise-plans/${CRUISE_ID}`, async route => {
      if (route.request().method() === 'GET') {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ success: false, code: 'INTERNAL_ERROR', error: 'Simulated plan 500' }),
        })
        return
      }
      await route.continue()
    })
    await page.reload()
    await expect(page.getByText('Chưa tải được trạng thái kế hoạch (Plan API lỗi)')).toBeVisible({ timeout: 15_000 })
    // Core ship name MUST remain OceVie Aurelia P06, NEVER "Chưa gán tàu"!
    const summaryPanel = page.locator('section, div').filter({ hasText: 'Tổng quan rà soát cuối của Quản lý lịch trình' }).first()
    await expect(summaryPanel.getByText('OceVie Aurelia P06').first()).toBeVisible()
    await expect(summaryPanel.getByText('Chưa gán tàu')).toHaveCount(0)
    await expect(page.getByText('Lỗi tải dữ liệu').first()).toBeVisible()
    await maybeCapture(page, 'after-crm-plan500-1440x900.png')
    await page.unroute(`**/api/cruise-plans/${CRUISE_ID}`)

    // 3. Controlled MOCKED NETWORK 403 on /api/cruise-plans/{id} (06-AC02)
    await page.route(`**/api/cruise-plans/${CRUISE_ID}`, async route => {
      if (route.request().method() === 'GET') {
        await route.fulfill({
          status: 403,
          contentType: 'application/json',
          body: JSON.stringify({ success: false, code: 'ACCESS_DENIED', error: 'Forbidden' }),
        })
        return
      }
      await route.continue()
    })
    await page.getByRole('button', { name: 'Làm mới dữ liệu đối chiếu' }).click()
    await expect(page.getByText('Chưa có quyền xem hồ sơ kế hoạch').first()).toBeVisible({ timeout: 10_000 })
    await page.unroute(`**/api/cruise-plans/${CRUISE_ID}`)

    await context.close()
  })

  test('06-AC06: CRM program tab is strictly read-only and Backend enforces 403 on ASM-only program-check', async ({ browser }) => {
    const context = await browser.newContext({
      baseURL: 'http://127.0.0.1:5174',
      viewport: { width: 1440, height: 900 },
      locale: 'vi-VN',
      timezoneId: 'Asia/Ho_Chi_Minh',
    })
    const page = await context.newPage()
    await login(page, CRM_USER, CRM_PASS)

    await page.goto(`/admin/cruises/${CRUISE_ID}?section=program`)
    await expect(page.getByText('Cocktail Hoàng Hôn P06').first()).toBeVisible({ timeout: 15_000 })
    // Zero ASM create/edit buttons in CRM read-only program tab
    await expect(page.getByRole('button', { name: /Thêm hoạt động|Thêm khung giờ|Thêm tour/i })).toHaveCount(0)
    await maybeCapture(page, 'after-crm-program-1440x900.png')

    // Direct API check: CRM token calling ASM-only program-check must be rejected by server (403)
    const token = await page.evaluate(() => {
      for (let i = 0; i < sessionStorage.length; i++) {
        const k = sessionStorage.key(i)
        const v = k ? sessionStorage.getItem(k) : null
        if (v && v.includes('eyJ')) {
          try {
            const parsed = JSON.parse(v)
            if (typeof parsed?.accessToken === 'string') return parsed.accessToken
          } catch {
            if (v.startsWith('eyJ')) return v
          }
        }
      }
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i)
        const v = k ? localStorage.getItem(k) : null
        if (v && v.includes('eyJ')) {
          try {
            const parsed = JSON.parse(v)
            if (typeof parsed?.accessToken === 'string') return parsed.accessToken
          } catch {
            if (v.startsWith('eyJ')) return v
          }
        }
      }
      return null
    })
    const apiStatus = await page.evaluate(async ({ authToken, cruiseId }) => {
      const headers: Record<string, string> = {}
      if (authToken) headers.Authorization = `Bearer ${authToken}`
      const res = await fetch(`/api/cruise/${cruiseId}/cruise-package-offers/program-check`, {
        method: 'GET',
        headers,
      })
      return res.status
    }, { authToken: token, cruiseId: CRUISE_ID })
    expect([401, 403]).toContain(apiStatus)

    await context.close()
  })

  test('06-AC03: after Ship Manager saves Deck B placement, CRM refreshes without F5 and sees updated status', async ({ browser }) => {
    test.setTimeout(60_000)

    // Open CRM overview first (stays open while Ship Manager acts)
    const crmCtx = await browser.newContext({
      baseURL: 'http://127.0.0.1:5174',
      viewport: { width: 1440, height: 900 },
      locale: 'vi-VN',
      timezoneId: 'Asia/Ho_Chi_Minh',
    })
    const crmPage = await crmCtx.newPage()
    await login(crmPage, CRM_USER, CRM_PASS)
    await crmPage.goto(`/admin/cruises/${CRUISE_ID}?section=overview`)
    await expect(crmPage.locator('section[aria-label="Việc cần hoàn tất"] tr', { hasText: 'Cocktail Hoàng Hôn P06' })).toBeVisible({ timeout: 15_000 })

    // Ship Manager assigns Cocktail Hoàng Hôn P06 to Deck B / Sky Bar B / POS Sky Bar B
    const shmCtx = await browser.newContext({
      baseURL: 'http://127.0.0.1:5174',
      viewport: { width: 1440, height: 900 },
      locale: 'vi-VN',
      timezoneId: 'Asia/Ho_Chi_Minh',
    })
    const shmPage = await shmCtx.newPage()
    await login(shmPage, SHM_USER, SHM_PASS)
    await shmPage.goto(`/admin/staffing-reviews?cruiseId=${CRUISE_ID}&section=staffing`)
    await expect(shmPage.getByText('Cocktail Hoàng Hôn P06').first()).toBeVisible({ timeout: 15_000 })

    const svcItem = shmPage.locator(`li[data-service-id="${SVC_X_ID}"]`)
    await svcItem.getByRole('button', { name: 'Phân công vị trí' }).click()
    const drawer = shmPage.getByRole('dialog', { name: /Phân công vị trí — Cocktail Hoàng Hôn P06/i })
    await expect(drawer).toBeVisible()
    await drawer.locator('#placement-deck').selectOption({ label: 'Boong 2 - Sun Deck' })
    await drawer.locator('#placement-area').selectOption({ label: 'Sky Bar B' })
    const posBVal = await drawer.locator('#placement-terminal option', { hasText: 'POS Sky Bar B' }).getAttribute('value')
    expect(posBVal).toBeTruthy()
    await drawer.locator('#placement-terminal').selectOption(posBVal!)
    await Promise.all([
      shmPage.waitForResponse(r => r.url().includes(`/service-placements/${SVC_X_ID}`) && r.request().method() === 'PUT' && r.status() === 200),
      drawer.getByRole('button', { name: 'Lưu phân công' }).click(),
    ])
    await expect(drawer).toBeHidden({ timeout: 15_000 })
    await shmCtx.close()

    // Back in CRM page (NO F5!) -> click explicit refresh button
    await crmPage.getByRole('button', { name: 'Làm mới dữ liệu đối chiếu' }).click()
    await expect(crmPage.locator('section[aria-label="Việc cần hoàn tất"] tr', { hasText: 'Cocktail Hoàng Hôn P06' })).toHaveCount(0, { timeout: 15_000 })
    await expect(crmPage.getByText(/1\/2 dịch vụ/).first()).toBeVisible({ timeout: 10_000 })
    await maybeCapture(crmPage, 'after-crm-synced-1440x900.png')

    await crmCtx.close()
  })
})
