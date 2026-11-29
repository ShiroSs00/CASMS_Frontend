import type { Page } from '@playwright/test'

/** Normalize scroll before full-page evidence so fixed chrome is captured at the page top. */
export async function capture(page: Page, options: NonNullable<Parameters<Page['screenshot']>[0]>) {
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())))
  return page.screenshot(options)
}
