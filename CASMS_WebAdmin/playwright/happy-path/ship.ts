import { expect, type Page } from '@playwright/test'
import fs from 'node:fs'

export async function configureShipService(page: Page, state: Record<string, string>) {
  const response = page.waitForResponse(r => new URL(r.url()).pathname === `/api/ships/${state.shipId}/areas` && r.request().method() === 'GET')
  await page.goto(`/admin/ships/${state.shipId}?tab=areas`)
  const read = await response
  expect(read.ok()).toBe(true)
  const areas = (await read.json()).data as { id: string; name: string; deckId: string }[]
  const area = areas.find(item => /lounge|restaurant|dining|atrium|lido/i.test(item.name))
  expect(area, 'The imported ship must have a real guest service area').toBeTruthy()
  state.serviceDeckId = area!.deckId
  state.serviceAreaId = area!.id
  state.serviceAreaName = area!.name
  await page.locator('#service-area-deck').selectOption(state.serviceDeckId)
  await page.locator('#area-pos-select-area').selectOption(state.serviceAreaId)
  const configured = JSON.parse(fs.readFileSync('../docs/ux-redesign/evidence/deadline-recovery/legitimate-service.json', 'utf8')).service
  expect(configured.requiresSchedule).toBe(true)
  const service = page.locator('#area-pos-select-service').getByRole('option', { name: configured.name, exact: true })
  state.serviceId = (await service.getAttribute('value'))!
  state.serviceName = (await service.textContent())!
  await page.locator('#area-pos-select-service').selectOption(state.serviceId)
  await page.getByRole('button', { name: 'Gắn dịch vụ vào khu vực', exact: true }).click()
  await expect(page.getByText('Đã gắn dịch vụ vào khu vực 3D và đồng bộ lên boong.', { exact: true })).toBeVisible()
  await page.locator('#pos-terminal-area').selectOption(state.serviceAreaId)
  await page.locator('#pos-terminal-code').fill(`${state.runId}-POS`)
  await page.locator('#pos-terminal-name').fill(`Quầy trà chiều ${state.runId}`)
  await page.getByRole('button', { name: 'Đăng ký máy POS offline', exact: true }).click()
  await expect(page.locator('#created-pos-secret')).toHaveAttribute('type', 'password')
}

export async function confirmCabins(page: Page, state: Record<string, string>) {
  await page.goto(`/admin/ships/${state.shipId}?tab=cabins`)
  await page.locator('#mapping-category').selectOption({ index: 1 })
  const cabins = page.getByRole('group', { name: 'Cabin trên tàu', exact: true }).getByRole('checkbox')
  await expect(cabins.first()).toBeVisible()
  const count = Math.min(10, await cabins.count())
  for (let index = 0; index < count; index++) await cabins.nth(index).check()
  await page.getByRole('button', { name: 'Lưu lựa chọn hạng này', exact: true }).click()
  await page.getByRole('button', { name: 'Xác nhận cabin', exact: true }).click()
  await expect(page.getByText(/Đã xác nhận cabin/).first()).toBeVisible()
}
