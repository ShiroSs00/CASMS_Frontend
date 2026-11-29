import { expect, type Page } from '@playwright/test'

export async function createPublishedTemplate(page: Page, state: Record<string, string>) {
  await page.goto('/admin/cruise-package-templates')
  await page.getByRole('button', { name: 'Tạo mẫu gói mới', exact: true }).click()
  await page.locator('#fare-version-name').fill(`Khám phá OceVie ${state.runId}`)
  await page.locator('#fare-source-ship').selectOption(state.shipId)
  await expect(page.locator('#fare-template-create input[type="checkbox"]').first()).toBeEnabled()
  await page.locator('#fare-template-create input[type="checkbox"]').first().check()
  await page.getByRole('button', { name: 'Thêm quyền lợi đi kèm', exact: true }).click()
  await page.locator('#fare-benefit-type').selectOption('ACTIVITY')
  await expect(page.locator('#fare-benefit-resource')).toBeEnabled()
  await page.locator('#fare-benefit-resource').selectOption(state.activitySourceId)
  await page.locator('#fare-inclusion').selectOption('LIMITED_INCLUDED')
  await page.locator('#fare-benefit-limit').fill('1')
  await page.locator('#fare-benefit-eligibility').fill('Mỗi hành khách được tham gia một lần; đăng ký trước trong thời gian hoạt động của chuyến.')
  await page.getByRole('checkbox', { name: /Xác nhận áp dụng/ }).check()
  await page.getByRole('button', { name: 'Thêm vào danh sách quyền lợi', exact: true }).click()
  const response = page.waitForResponse(r => r.url().includes('/cruise-package-templates/with-version') && r.request().method() === 'POST')
  await page.getByRole('button', { name: 'Tạo mẫu gói', exact: true }).click()
  const saved = await response
  expect(saved.ok()).toBe(true)
  const envelope = await saved.json()
  state.templateId = envelope.data.version.templateId
  state.templateVersionId = envelope.data.version.id
  await page.getByRole('button', { name: 'Phát hành phiên bản 1', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Phát hành phiên bản', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText('Đã phát hành', { exact: true }).first()).toBeVisible()
}
