import { capture } from './capture'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import { execFileSync } from 'node:child_process'
import { expect, type Browser } from '@playwright/test'
import { loadRoleCredentials, sanitizeString, type DemoRole, type DemoAccount } from './credentials'

export async function openSession(browser: Browser, role: DemoRole, evidenceRoot?: string, account: DemoAccount = role, sensitive = false, origin = 'http://127.0.0.1:5174') {
  const evidence = path.resolve(evidenceRoot ?? 'artifacts/happy-path/sessions', account.toLowerCase() + '-' + Date.now())
  fs.mkdirSync(evidence, { recursive: true })
  const context = await browser.newContext({
    baseURL: origin,
    viewport: { width: 1440, height: 900 },
    locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh',
  })
  context.setDefaultTimeout(20_000)
  context.setDefaultNavigationTimeout(30_000)
  const page = await context.newPage()
  const errors: { kind: string; message: string; url: string }[] = []
  const network: { method: string; url: string; status: number; startedAt: number; durationMs: number }[] = []
  page.on('pageerror', error => errors.push({ kind: 'pageerror', message: sanitizeString(error.message), url: page.url() }))
  page.on('console', message => { if (message.type() === 'error') errors.push({ kind: 'console', message: sanitizeString(message.text()), url: page.url() }) })
  page.on('response', response => {
    if (response.status() >= 400 && response.url().includes('/api/')) errors.push({ kind: 'http', message: `${response.status()} ${response.request().method()}`, url: response.url() })
  })
  page.on('requestfinished', request => {
    if (!request.url().includes('/api/')) return
    void request.response().then(response => {
      if (response) network.push({ method: request.method(), url: sanitizeString(request.url()), status: response.status(), startedAt: request.timing().startTime, durationMs: request.timing().responseEnd })
    })
  })
  page.on('requestfailed', request => {
    const message = request.failure()?.errorText ?? 'request failed'
    if (!message.includes('ERR_ABORTED')) errors.push({ kind: 'network', message, url: sanitizeString(request.url()) })
  })
  const creds = loadRoleCredentials(account)
  await page.goto('/login')
  await page.locator('#auth-username').fill(creds.username)
  await page.locator('#auth-password').fill(creds.password)
  const me = page.waitForResponse(response => response.url().includes('/api/auth/me') && response.request().method() === 'GET')
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
  const response = await me.catch(async error => {
    // Failed login evidence must not serialize the submitted password in the DOM.
    await page.locator('#auth-password').fill('').catch(() => {})
    throw error
  })
  expect(response.status()).toBe(200)
  const identity = await response.json()
  expect(identity.data.roles).toContain(role)
  await expect(page).not.toHaveURL(/\/login/)
  await context.tracing.start({ screenshots: !sensitive, snapshots: !sensitive, sources: false })
  const read = async <T,>(apiPath: string): Promise<T> => {
    if (!apiPath.startsWith('/') || apiPath.startsWith('//')) throw new Error('Read assertions require a local API path')
    const token = await page.evaluate(() => JSON.parse(sessionStorage.getItem('ocevie.admin.auth.session.v1') ?? '{}').accessToken as string | undefined)
    expect(token, 'UI login must establish an authenticated session before read assertions').toBeTruthy()
    const startedAt = Date.now()
    const response = await context.request.get(`${origin}/api${apiPath}`, { headers: { Authorization: `Bearer ${token}` } })
    network.push({ method: 'GET', url: response.url(), status: response.status(), startedAt, durationMs: Date.now() - startedAt })
    expect(response.ok(), `Read-only assertion GET ${apiPath}`).toBe(true)
    return (await response.json()).data as T
  }
  return { context, page, errors, read, userId: identity.data.userId as string, close: async () => {
    fs.writeFileSync(path.join(evidence, 'final-page.json'), JSON.stringify({ role, actualRoles: identity.data.roles, url: page.url(), title: await page.title(), headings: await page.getByRole('heading').allTextContents(), text: await page.locator('main').innerText().catch(() => page.locator('body').innerText()) }, null, 2))
    await capture(page, { path: path.join(evidence, 'final.png'), fullPage: true })
    fs.writeFileSync(path.join(evidence, 'session.json'), JSON.stringify({ role, account, actualRoles: identity.data.roles, userId: identity.data.userId, url: page.url(), errors, network }, null, 2))
    const raw = path.join(os.tmpdir(), `casms-demo-${role}-${Date.now()}.trace.zip`)
    await context.tracing.stop({ path: raw })
    const sanitization = execFileSync('python', [path.resolve('playwright/happy-path/sanitize-trace.py'), raw, path.join(evidence, 'trace.zip')], { encoding: 'utf8' })
    fs.writeFileSync(path.join(evidence, 'trace-sanitization.json'), sanitization)
    fs.unlinkSync(raw)
    await context.close()
    expect(errors, `${account} UI must have no console or API errors`).toEqual([])
  } }
}
