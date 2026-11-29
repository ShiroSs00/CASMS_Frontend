import { expect, type Page } from '@playwright/test'

export async function assignCrew(page: Page, state: Record<string, string>, onAssigned?: () => Promise<void>) {
  await page.goto(`/admin/staffing?tab=assign&requestId=${state.staffingRequestId}`)
  await expect(page.getByRole('heading', { name: `OceVie Hải trình ${state.runId}`, exact: true })).toBeVisible()
  const serviceStaff = page.locator(`#hire-svc-${state.serviceId}`)
  state.serviceStaffUsername = await serviceStaff.locator('option').nth(1).innerText()
  await serviceStaff.selectOption({ index: 1 })
  for (const name of [state.activityName, state.tourName]) {
    const shift = page.getByRole('button').filter({ has: page.getByText(name, { exact: true }) })
    await shift.click()
    const candidates = page.getByRole('list', { name: 'Nhân viên trên chuyến', exact: true })
    const assign = candidates.getByRole('button', { name: 'Phân ca', exact: true })
    const qualify = candidates.getByRole('button', { name: 'Cho phép phụ trách', exact: true })
    await expect(assign.or(qualify).first()).toBeVisible()
    if (await assign.count() === 0) {
      await qualify.first().click()
      await expect(assign.first()).toBeEnabled()
    }
    await assign.first().click()
    await expect(shift).toContainText('1/1 nhân sự')
  }
  await onAssigned?.()
  await page.getByRole('button', { name: 'Gửi Quản lý tàu xác nhận', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Gửi Quản lý tàu xác nhận', exact: true })).toHaveCount(0)
  await expect(page.getByRole('row').filter({ has: page.getByText(`OceVie Hải trình ${state.runId}`, { exact: true }) })).toHaveCount(0)
}
