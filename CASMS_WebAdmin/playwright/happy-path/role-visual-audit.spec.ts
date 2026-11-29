import fs from 'node:fs'
import path from 'node:path'
import { expect, test } from '@playwright/test'
import { capture } from './capture'
import { openSession } from './session'
import { verifyPublicSale } from './public-sale'
import type { DemoRole, DemoAccount } from './credentials'

function latestPassedState() {
  const root = path.resolve('artifacts/happy-path')
  const file = fs.readdirSync(root).filter(name => name.startsWith('DEMO-')).sort().reverse()
    .map(name => path.join(root, name, 'run-state.json'))
    .find(file => fs.existsSync(file) && JSON.parse(fs.readFileSync(file, 'utf8')).outcome === 'PASSED_SHIP_TO_PUBLIC_SALE')
  if (!file) throw new Error('Run the full UI happy path successfully before the visual audit')
  return file
}
const statePath = process.env.CASMS_AUDIT_RUN_STATE ?? latestPassedState()
const state: Record<string, string> = JSON.parse(fs.readFileSync(statePath, 'utf8'))
const evidence = path.resolve('artifacts/happy-path', `AUDIT-${Date.now()}`)
const widths = [[1280, 720], [1366, 768], [1440, 900], [1920, 1080]]

const cases: Array<{ role: DemoRole; account?: DemoAccount; route: string; heading: string }> = [
  { role: 'ADMIN', route: `/admin/ships/${state.shipId}?tab=areas`, heading: state.shipName },
  { role: 'SHIP_MANAGER', route: `/admin/ships/${state.shipId}`, heading: state.shipName },
  { role: 'HR_MANAGER', route: `/admin/staffing?tab=tracking&requestId=${state.staffingRequestId}`, heading: `OceVie Hải trình ${state.runId}` },
  { role: 'ACTIVITY_SERVICE_MANAGER', route: `/admin/cruises/${state.cruiseId}?work=program&asmTab=packages`, heading: `OceVie Hải trình ${state.runId}` },
  { role: 'CRUISE_MANAGER', route: `/admin/cruises/${state.cruiseId}?section=overview&step=review`, heading: `OceVie Hải trình ${state.runId}` },
  { role: 'OPERATIONS_MANAGER', account: 'OPS_REVIEWER', route: `/admin/cruises/${state.cruiseId}?section=overview&step=review`, heading: `OceVie Hải trình ${state.runId}` },
]

for (const item of cases) test(`four-width visual and keyboard audit: ${item.role}`, async ({ browser }) => {
  expect(state.outcome, 'Audit must reference a completed real UI happy path').toBe('PASSED_SHIP_TO_PUBLIC_SALE')
  const session = await openSession(browser, item.role, evidence, item.account)
  const { page } = session
  const writes: string[] = []
  page.on('request', request => {
    if (request.url().includes('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(`${request.method()} ${request.url()}`)
  })
  try {
    await page.goto(item.route)
    await expect(page.getByRole('heading', { name: item.heading, exact: true })).toBeVisible()
    await expect(page.locator('main').getByRole('status').filter({ hasText: /^Đang (tải|kiểm tra|mở|xác định)/ })).toHaveCount(0)
    await expect(page.locator('main').getByText(/^Đang (tải|kiểm tra|xác định|cập nhật)(?:[ .…]|$)/)).toHaveCount(0)
    if (item.role === 'CRUISE_MANAGER' || item.role === 'OPERATIONS_MANAGER') await expect(page.getByText('Hồ sơ chờ duyệt', { exact: true })).toHaveCount(0)
    for (const [width, height] of widths) {
      await page.setViewportSize({ width, height })
      await page.evaluate(() => document.fonts.ready)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${item.role} should fit ${width}px`).toBe(true)
      const missingLabels = await page.locator('main').evaluate(main => Array.from(main.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input,select,textarea'))
        .filter(control => control.getClientRects().length && !['hidden', 'submit', 'button', 'reset'].includes(control.type))
        .filter(control => !control.labels?.length && !control.getAttribute('aria-label') && !control.getAttribute('aria-labelledby'))
        .map(control => control.id || control.name || control.tagName))
      expect(missingLabels, 'Visible form controls need persistent labels').toEqual([])
      await capture(page, { path: path.join(evidence, `${item.role}-${width}x${height}-full.png`), fullPage: true })
      await capture(page, { path: path.join(evidence, `${item.role}-${width}x${height}-viewport.png`) })
    }
    if (item.role === 'SHIP_MANAGER') {
      await page.getByRole('button', { name: 'Đổi tên', exact: true }).click()
      const dialog = page.getByRole('dialog', { name: 'Đổi tên tàu', exact: true })
      const name = dialog.getByLabel('Tên tàu *', { exact: true })
      await name.fill(`${state.shipName} · Nháp QA`)
      await page.keyboard.press('Escape')
      const keep = dialog.getByRole('button', { name: 'Tiếp tục chỉnh sửa', exact: true })
      await expect(keep).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(name).toHaveValue(`${state.shipName} · Nháp QA`)
      await page.keyboard.press('Escape')
      await dialog.getByRole('button', { name: 'Bỏ thay đổi', exact: true }).click()
      await expect(dialog).toHaveCount(0)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(state.shipName)
    }
    expect(writes, 'Visual audit must not change business data').toEqual([])
    fs.writeFileSync(path.join(evidence, `${item.role}-dom.txt`), await page.locator('main').innerText())
  } finally { await session.close() }
})

test('public sale images and responsive detail use the same completed cruise', async ({ browser }) => {
  expect(state.outcome).toBe('PASSED_SHIP_TO_PUBLIC_SALE')
  await verifyPublicSale(browser, state, evidence)
})
