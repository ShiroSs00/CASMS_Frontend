import { capture } from './capture'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'
import { expect, type Browser } from '@playwright/test'
import { sanitizeString } from './credentials'

export async function verifyPublicSale(browser: Browser, state: Record<string, string>, evidenceRoot: string) {
  const evidence = path.join(evidenceRoot, 'public-booking')
  fs.mkdirSync(evidence, { recursive: true })
  const context = await browser.newContext({ locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh', viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  const errors: string[] = []
  const modelUnavailable: string[] = []
  const modelPath = `/api/ships/${state.shipId}/public-model`
  const isModelRequest = (url: string) => { try { return new URL(url).pathname === modelPath } catch { return false } }
  page.on('pageerror', error => errors.push(sanitizeString(error.message)))
  page.on('console', message => {
    if (message.type() !== 'error') return
    if (isModelRequest(message.location().url) && message.text().includes('404')) return
    errors.push(sanitizeString(message.text()))
  })
  page.on('response', response => {
    if (isModelRequest(response.url()) && response.status() === 404) { modelUnavailable.push(sanitizeString(response.url())); return }
    if (response.url().includes('/api/') && response.status() >= 400) errors.push(`${response.status()} ${sanitizeString(response.url())}`)
  })
  page.on('request', request => {
    if (request.url().includes('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) errors.push(`Unexpected public write: ${request.method()} ${sanitizeString(request.url())}`)
  })
  await context.tracing.start({ screenshots: true, snapshots: true, sources: false })
  try {
    await page.goto('http://127.0.0.1:5173/cruises')
    await page.getByRole('searchbox', { name: 'Tên tour hoặc điểm đến', exact: true }).fill(state.runId)
    await page.getByRole('button', { name: 'Tìm hải trình', exact: true }).click()
    const card = page.getByRole('article', { name: `OceVie Hải trình ${state.runId}`, exact: true })
    await expect(card).toContainText(state.shipName)
    await card.getByRole('link', { name: `OceVie Hải trình ${state.runId}`, exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`/cruises/${state.cruiseId}(?:\\?|$)`))
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`OceVie Hải trình ${state.runId}`)
    await expect(page.getByText(state.shipName, { exact: true }).first()).toBeVisible()
    // New ships have no public approval; UX70 requires a neutral404 and preserved booking UI.
    await expect(page.getByText('Chưa có mô hình 3D để xem', { exact: true })).toBeVisible()
    expect(modelUnavailable.length).toBeGreaterThan(0)
    await expect(page.getByText('Bạn vẫn có thể xem thông tin hạng phòng và chọn cabin trực tiếp từ danh sách phòng trống.', { exact: true })).toBeVisible()
    await expect(page.locator('main')).not.toContainText('FOOD_BEVERAGE')
    const offer = page.getByRole('article').filter({ has: page.getByRole('heading', { name: `Khám phá OceVie ${state.runId}`, exact: true }) })
    const amount = Number(state.offerAmount ?? '250')
    const currency = state.offerCurrency ?? 'VND'
    await expect(offer).toContainText(`${new Intl.NumberFormat('vi-VN').format(amount)} ${currency}`)
    await expect(offer).toContainText(state.activityName)
    await expect(offer.getByRole('link', { name: 'Đặt gói này', exact: true })).toBeVisible()
    if (state.offerId) await expect(offer.getByRole('link', { name: 'Đặt gói này', exact: true })).toHaveAttribute('href', new RegExp(`offerId=${state.offerId}(?:&|$)`))
    const date = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(`${state.departureDate}T08:00:00+07:00`))
    await expect(page.locator('main')).toContainText(date)
    fs.writeFileSync(path.join(evidence, 'expected.json'), JSON.stringify({ cruiseId: state.cruiseId, shipId: state.shipId, shipName: state.shipName, departureDate: state.departureDate, formattedDate: date, amount, currency, benefit: state.activityName }, null, 2))
    fs.writeFileSync(path.join(evidence, 'detail-dom.txt'), await page.locator('main').innerText())
    // Visit the actual image positions before full-page evidence. Native lazy images
    // outside the initial viewport must load through normal scrolling, not DOM rewrites.
    for (const img of await page.locator('img').all()) {
      if (!await img.isVisible()) continue
      await img.scrollIntoViewIfNeeded()
      await img.evaluate(async element => {
        const image = element as HTMLImageElement
        await image.decode()
        if (!image.naturalWidth) throw new Error('Visible image did not load')
      })
    }
    for (const [width, height] of [[1280, 720], [1366, 768], [1440, 900], [1920, 1080]]) {
      await page.setViewportSize({ width, height })
      await page.evaluate(() => document.fonts.ready)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `Public detail should fit ${width}px`).toBe(true)
      await capture(page, { path: path.join(evidence, `detail-${width}x${height}.png`), fullPage: true })
    }
    expect(errors, 'Anonymous Booking UI must have no console or API errors').toEqual([])
  } finally {
    fs.writeFileSync(path.join(evidence, 'session.json'), JSON.stringify({ role: 'PUBLIC_ANONYMOUS', url: page.url(), errors, expectedModelUnavailable: modelUnavailable, expectedPolicy: 'UX70-DEC-01: new model UNREVIEWED; no private asset fallback' }, null, 2))
    await capture(page, { path: path.join(evidence, 'final.png'), fullPage: true })
    const raw = path.join(os.tmpdir(), `casms-public-${Date.now()}.trace.zip`)
    await context.tracing.stop({ path: raw })
    const result = execFileSync('python', [path.resolve('playwright/happy-path/sanitize-trace.py'), raw, path.join(evidence, 'trace.zip')], { encoding: 'utf8' })
    fs.writeFileSync(path.join(evidence, 'trace-sanitization.json'), result)
    fs.unlinkSync(raw)
    await context.close()
  }
}
