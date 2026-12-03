import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

const CRUISE_ID = process.env.CASMS_P02_CRUISE_ID ?? '30000000-0000-4000-8000-000000000001'
const ASM_USER = process.env.CASMS_DEMO_ACTIVITY_SERVICE_MANAGER_USERNAME ?? 'asm_prompt02'
const ASM_PASS = process.env.CASMS_DEMO_ACTIVITY_SERVICE_MANAGER_PASSWORD ?? 'Prompt02Test!2026'
const EVIDENCE_DIR = process.env.CASMS_P02_EVIDENCE_DIR ?? ''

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

async function openServiceLocations(page: Page) {
  await page.goto(`/admin/cruises/${CRUISE_ID}`)
  const locTab = page.getByRole('tab', { name: /Bố trí dịch vụ|Vị trí dịch vụ/i })
  await locTab.first().waitFor({ timeout: 15_000 })
  await locTab.first().click()
  await page.getByRole('heading', { name: 'Dịch vụ có thể bố trí' }).waitFor({ timeout: 15_000 })
  await page.locator('section[aria-label="Dịch vụ có thể bố trí"] table tbody tr').first().waitFor({ timeout: 15_000 })
}

async function maybeCapture(page: Page, name: string) {
  if (!EVIDENCE_DIR) return
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true })
  await page.screenshot({ path: path.join(EVIDENCE_DIR, name), fullPage: true })
}

test.describe('Prompt 02 · ASM bulk service selection, inline notes, and numeric alignment', () => {
  test('02-AC06: numeric th and td align right while text columns stay start at 1440x900 and 1280x800', async ({ browser }) => {
    for (const vp of [{ width: 1440, height: 900 }, { width: 1280, height: 800 }]) {
      const context = await browser.newContext({
        baseURL: 'http://127.0.0.1:5174',
        viewport: vp,
        locale: 'vi-VN',
        timezoneId: 'Asia/Ho_Chi_Minh',
      })
      const page = await context.newPage()
      await loginAsAsm(page)
      await openServiceLocations(page)

      const metrics = await page.evaluate(() => {
        const tbl = document.querySelector('section[aria-label="Dịch vụ có thể bố trí"] table')
        if (!tbl) return null
        const ths = Array.from(tbl.querySelectorAll('thead th')).map(el => ({
          text: el.textContent?.trim(),
          align: getComputedStyle(el).textAlign,
          hasAttr: el.hasAttribute('data-numeric'),
        }))
        const cells = Array.from(tbl.querySelectorAll('tbody tr:first-child > *')).map(el => ({
          text: el.textContent?.trim(),
          align: getComputedStyle(el).textAlign,
          hasAttr: el.hasAttribute('data-numeric'),
        }))
        return { ths, cells }
      })

      expect(metrics).not.toBeNull()
      // Columns 3 (Sức chứa) and 4 (Nhân sự mặc định) are numeric
      expect(metrics!.ths[3].hasAttr).toBe(true)
      expect(metrics!.ths[4].hasAttr).toBe(true)
      expect(metrics!.ths[3].align).toBe('right')
      expect(metrics!.ths[4].align).toBe('right')
      expect(metrics!.cells[3].hasAttr).toBe(true)
      expect(metrics!.cells[4].hasAttr).toBe(true)
      expect(metrics!.cells[3].align).toBe('right')
      expect(metrics!.cells[4].align).toBe('right')

      // Text columns (index 1: Dịch vụ, index 2: Loại) remain start/left aligned
      expect(['left', 'start']).toContain(metrics!.cells[1].align)
      expect(['left', 'start']).toContain(metrics!.cells[2].align)

      await maybeCapture(page, `after-catalog-${vp.width}x${vp.height}.png`)
      await context.close()
    }
  })

  test('02-AC01..04: cross-page select, filter preserve, checked-only bulk deck, inline Vietnamese notes, validation focus, and REAL batch POST', async ({ page }) => {
    await loginAsAsm(page)
    await openServiceLocations(page)

    const catalogTable = page.locator('section[aria-label="Dịch vụ có thể bố trí"] table')
    const page1Checkboxes = catalogTable.locator('tbody input[type="checkbox"]:not(:disabled)')
    await expect(page1Checkboxes.first()).toBeVisible()

    // Select 2 items on page 1
    await page1Checkboxes.nth(0).check()
    await page1Checkboxes.nth(1).check()
    await expect(page.getByText(/Đã chọn xuyên trang:\s*2\s*dịch vụ/)).toBeVisible()

    // Navigate to page 2 and select 1 more item
    await page.getByRole('button', { name: 'Trang sau' }).first().click()
    await expect(page.getByText(/Trang 2\//)).toBeVisible()
    const page2Checkbox = catalogTable.locator('tbody input[type="checkbox"]:not(:disabled)').first()
    await page2Checkbox.check()
    await expect(page.getByText(/Đã chọn xuyên trang:\s*3\s*dịch vụ/)).toBeVisible()

    // Filter then clear filter -> selection count stays 3
    await page.getByLabel('Tìm dịch vụ').fill('P02')
    await page.getByRole('button', { name: 'Tìm kiếm' }).click()
    await expect(page.getByRole('button', { name: 'Xóa bộ lọc' })).toBeVisible()
    await expect(page.getByText(/Đã chọn xuyên trang:\s*3\s*dịch vụ/)).toBeVisible()
    await page.getByRole('button', { name: 'Xóa bộ lọc' }).click()
    await expect(page.getByText(/Đã chọn xuyên trang:\s*3\s*dịch vụ/)).toBeVisible()

    // Move all 3 picked services into drafts in one click
    await page.getByRole('button', { name: 'Thêm vào đề xuất (3)' }).click()
    await expect(page.getByRole('heading', { name: 'Dịch vụ đã chọn (3)' })).toBeVisible()
    await expect(page.getByText('Boong là gợi ý. Quản lý tàu sẽ chọn vị trí phục vụ và máy POS thực tế.')).toBeVisible()

    const draftTable = page.locator('section[aria-label="Dịch vụ đã chọn"] table').first()
    const draftRows = draftTable.locator('tbody tr').filter({ has: page.locator('select') })
    await expect(draftRows).toHaveCount(3)

    // Uncheck row 3 (C), keeping rows 1 & 2 (A & B) checked
    await draftRows.nth(2).locator('input[type="checkbox"]').uncheck()
    await expect(page.getByRole('button', { name: 'Áp dụng boong (2)' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Gửi đề xuất (2)' })).toBeVisible()

    // Apply bulk deck -> only checked A & B change, unchecked C remains empty
    const bulkDeckSelect = page.getByLabel('Gán nhanh boong cho các dòng đã chọn')
    await bulkDeckSelect.selectOption({ index: 1 })
    const expectedDeckId = await bulkDeckSelect.inputValue()
    await page.getByRole('button', { name: 'Áp dụng boong (2)' }).click()

    await expect(draftRows.nth(0).locator('select')).toHaveValue(expectedDeckId)
    await expect(draftRows.nth(1).locator('select')).toHaveValue(expectedDeckId)
    await expect(draftRows.nth(2).locator('select')).toHaveValue('')

    // 02-AC03: Type Vietnamese multiline notes inline with Enter & Tab without opening overlays
    const note0 = draftRows.nth(0).locator('textarea')
    const note1 = draftRows.nth(1).locator('textarea')
    await note0.focus()
    await page.keyboard.type('Khu vực thoáng mát gần sảnh chính')
    await page.keyboard.press('Enter')
    await page.keyboard.type('Cần 2 bàn phục vụ giờ cao điểm')
    await expect(note0).toHaveValue('Khu vực thoáng mát gần sảnh chính\nCần 2 bàn phục vụ giờ cao điểm')
    await expect(draftRows.nth(0).getByText('Bản nháp — chưa gửi')).toBeVisible()

    await note1.fill('Phục vụ khách VIP tầng 1\nƯu tiên yên tĩnh')
    await expect(draftRows.nth(1).getByText('Bản nháp — chưa gửi')).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)

    await maybeCapture(page, 'after-draft-1440x900.png')

    // 02-AC04: Validation blocks invalid submission (empty note & >500 chars) without POST
    let invalidPostAttempts = 0
    await page.route('**/service-locations/batch', route => {
      invalidPostAttempts++
      return route.continue()
    })

    await note0.fill('   ')
    await page.getByRole('button', { name: 'Gửi đề xuất (2)' }).click()
    await expect(draftRows.nth(0).getByRole('alert')).toContainText('Nhập nhu cầu bố trí trước khi gửi.')
    await expect(note0).toBeFocused()
    expect(invalidPostAttempts).toBe(0)

    await note0.fill('a'.repeat(505))
    await expect(draftRows.nth(0).getByText('505/500 ký tự')).toBeVisible()
    await page.getByRole('button', { name: 'Gửi đề xuất (2)' }).click()
    await expect(draftRows.nth(0).getByRole('alert')).toContainText('Nhu cầu bố trí tối đa 500 ký tự.')
    expect(invalidPostAttempts).toBe(0)

    await page.unroute('**/service-locations/batch')

    // Restore valid multiline Vietnamese note and execute REAL POST /service-locations/batch
    await note0.fill('Khu vực thoáng mát gần sảnh chính\nCần 2 bàn phục vụ giờ cao điểm')
    const [batchResp] = await Promise.all([
      page.waitForResponse(r => r.url().includes('/service-locations/batch') && r.request().method() === 'POST'),
      page.getByRole('button', { name: 'Gửi đề xuất (2)' }).click(),
    ])
    expect(batchResp.status()).toBe(200)
    await expect(page.getByText('Đã gửi lô đề xuất bố trí')).toBeVisible()
    // 2 confirmed rows removed; unchecked row C remains in draft
    await expect(page.getByRole('heading', { name: 'Dịch vụ đã chọn (1)' })).toBeVisible()
    // Readback visible in sent table
    const sentTable = page.locator('section[aria-label="Dịch vụ đã chọn"] table').last()
    await expect(sentTable).toBeVisible()
    await expect(sentTable.locator('tbody tr')).toHaveCount(2)

    await maybeCapture(page, 'after-sent-1440x900.png')
  })

  test('02-AC05 & 02-AC07 [MOCKED UI]: 422 atomic, 409 conflict, timeout reconciliation, and catalog error preserve drafts', async ({ page }) => {
    await loginAsAsm(page)
    await openServiceLocations(page)

    const catalogTable = page.locator('section[aria-label="Dịch vụ có thể bố trí"] table')
    const boxes = catalogTable.locator('tbody input[type="checkbox"]:not(:disabled)')
    await boxes.nth(0).check()
    await boxes.nth(1).check()
    await page.getByRole('button', { name: 'Thêm vào đề xuất (2)' }).click()

    const draftTable = page.locator('section[aria-label="Dịch vụ đã chọn"] table').first()
    const draftRows = draftTable.locator('tbody tr').filter({ has: page.locator('select') })
    await expect(draftRows).toHaveCount(2)

    const bulkDeckSelect = page.getByLabel('Gán nhanh boong cho các dòng đã chọn')
    await bulkDeckSelect.selectOption({ index: 1 })
    await page.getByRole('button', { name: 'Áp dụng boong (2)' }).click()
    await draftRows.nth(0).locator('textarea').fill('Ghi chú kiểm thử lỗi 422/409/timeout dòng 1')
    await draftRows.nth(1).locator('textarea').fill('Ghi chú kiểm thử lỗi 422/409/timeout dòng 2')

    // 1) 422 atomic with details.rowErrors -> preserves all drafts, maps row error, no false success
    await page.route('**/service-locations/batch', async route => {
      const body = route.request().postDataJSON() as { items: { serviceId: string }[] }
      await route.fulfill({
        status: 422,
        contentType: 'application/json',
        body: JSON.stringify({
          success: false,
          code: 'SERVICE_LOCATION_BATCH_VALIDATION_FAILED',
          message: 'Có dòng đề xuất không hợp lệ; chưa có đề xuất nào trong lô được lưu.',
          details: {
            rowErrors: [{ serviceId: body.items[0].serviceId, code: 'DECK_INVALID', message: 'Boong này tạm khóa phục vụ.' }],
          },
        }),
      })
    })
    await page.getByRole('button', { name: 'Gửi đề xuất (2)' }).click()
    await expect(page.getByText('Lô đề xuất bị từ chối (chưa lưu dòng nào)')).toBeVisible()
    await expect(draftTable.getByRole('alert').first()).toContainText('Boong này tạm khóa phục vụ.')
    await expect(draftRows).toHaveCount(2)
    await page.unroute('**/service-locations/batch')

    // 2) 409 revision conflict -> preserves drafts and refreshes view
    await page.route('**/service-locations/batch', async route => {
      await route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({
          success: false,
          code: 'CONCURRENT_MODIFICATION',
          message: 'Dữ liệu chuyến đã thay đổi trên máy chủ.',
        }),
      })
    })
    await page.getByRole('button', { name: 'Gửi đề xuất (2)' }).click()
    await expect(page.getByText('Phiên bản chuyến đã thay đổi')).toBeVisible()
    await expect(draftRows).toHaveCount(2)
    await page.unroute('**/service-locations/batch')

    // 3) Timeout / network abort -> reconciles via GET, does NOT auto-POST, preserves drafts
    let batchPosts = 0
    await page.route('**/service-locations/batch', async route => {
      batchPosts++
      await route.abort('timedout')
    })
    await page.getByRole('button', { name: 'Gửi đề xuất (2)' }).click()
    await expect(page.getByText('Chưa xác nhận được kết quả từ máy chủ')).toBeVisible()
    expect(batchPosts).toBe(1)
    await expect(draftRows).toHaveCount(2)
    await page.unroute('**/service-locations/batch')

    // 4) 02-AC07: Catalog load error shows error+retry (NOT empty state) and keeps drafts intact
    await page.route('**/service-locations/options*', async route => {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ success: false, code: 'INTERNAL_ERROR', message: 'Không thể truy vấn danh mục dịch vụ.' }),
      })
    })
    await page.getByRole('button', { name: 'Tải lại danh mục' }).click()
    await expect(page.getByText('Chưa tải được danh mục dịch vụ')).toBeVisible()
    await expect(page.getByText('Không có dịch vụ phù hợp')).toHaveCount(0)
    await expect(draftRows).toHaveCount(2)
    await page.unroute('**/service-locations/options*')

    // Retry recovers catalog
    await page.getByRole('button', { name: 'Thử lại' }).click()
    await expect(catalogTable).toBeVisible()
    await expect(draftRows).toHaveCount(2)
  })
})
