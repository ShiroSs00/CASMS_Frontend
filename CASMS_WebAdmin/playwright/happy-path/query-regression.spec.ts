import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/playwright/happy-path/fixtures/query.html')
  await expect(page.getByLabel('Data', { exact: true })).toHaveText('empty')
})

test('failed background refresh preserves data and disables mutation until recovery', async ({ page }) => {
  await page.getByRole('button', { name: 'Resolve oldest', exact: true }).click()
  await expect(page.getByLabel('Data', { exact: true })).toHaveText('first snapshot')
  await expect(page.getByRole('button', { name: 'Mutate', exact: true })).toBeEnabled()
  await page.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Mutate', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Reject', exact: true }).click()
  await expect(page.getByLabel('Error', { exact: true })).toHaveText('Refresh unavailable')
  await expect(page.getByLabel('Data', { exact: true })).toHaveText('first snapshot')
  await expect(page.getByRole('button', { name: 'Mutate', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Refresh', exact: true }).click()
  await page.getByRole('button', { name: 'Resolve newest', exact: true }).click()
  await expect(page.getByLabel('Data', { exact: true })).toHaveText('latest snapshot')
  await expect(page.getByRole('button', { name: 'Mutate', exact: true })).toBeEnabled()
})

test('switching actors clears old data and ignores late response from previous actor', async ({ page }) => {
  await page.getByRole('button', { name: 'Resolve oldest', exact: true }).click()
  await expect(page.getByLabel('Data', { exact: true })).toHaveText('first snapshot')
  await page.getByRole('button', { name: 'Refresh', exact: true }).click()
  await page.getByRole('button', { name: 'Switch actor', exact: true }).click()
  await expect(page.getByLabel('Data', { exact: true })).toHaveText('empty')
  await page.getByRole('button', { name: 'Resolve newest', exact: true }).click()
  await expect(page.getByLabel('Data', { exact: true })).toHaveText('latest snapshot')
  await page.getByRole('button', { name: 'Resolve oldest', exact: true }).click()
  await expect(page.getByLabel('Data', { exact: true })).toHaveText('latest snapshot')
})

test('focus and visibility events from one activation trigger one refresh', async ({ page }) => {
  const before = Number(await page.getByLabel('Activations', { exact: true }).textContent())
  await page.getByRole('button', { name: 'Activate tab', exact: true }).click()
  await expect(page.getByLabel('Activations', { exact: true })).toHaveText(String(before + 1))
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())))
  await expect(page.getByLabel('Activations', { exact: true })).toHaveText(String(before + 1))
})

test('new revision retains the record while requiring a fresh read', async ({ page }) => {
  await page.getByRole('button', { name: 'Resolve oldest', exact: true }).click()
  await page.getByRole('button', { name: 'Advance revision', exact: true }).click()
  await expect(page.getByLabel('Data', { exact: true })).toHaveText('first snapshot')
  await expect(page.getByRole('button', { name: 'Mutate', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Resolve newest', exact: true }).click()
  await expect(page.getByLabel('Data', { exact: true })).toHaveText('latest snapshot')
  await expect(page.getByRole('button', { name: 'Mutate', exact: true })).toBeEnabled()
})

test('changing the loader cannot leave old data authoritative', async ({ page }) => {
  await page.getByRole('button', { name: 'Resolve oldest', exact: true }).click()
  await page.getByRole('button', { name: 'Change loader', exact: true }).click()
  await expect(page.getByLabel('Data', { exact: true })).toHaveText('first snapshot')
  await expect(page.getByRole('button', { name: 'Mutate', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Resolve newest', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Mutate', exact: true })).toBeEnabled()
})

test('revoked read permission clears retained data and disables mutation', async ({ page }) => {
  await page.getByRole('button', { name: 'Resolve oldest', exact: true }).click()
  await expect(page.getByLabel('Data', { exact: true })).toHaveText('first snapshot')
  await page.getByRole('button', { name: 'Refresh', exact: true }).click()
  await page.getByRole('button', { name: 'Revoke access', exact: true }).click()
  await expect(page.getByLabel('Error', { exact: true })).toHaveText('Access denied')
  await expect(page.getByLabel('Data', { exact: true })).toHaveText('empty')
  await expect(page.getByRole('button', { name: 'Mutate', exact: true })).toBeDisabled()
})

test('staffing updates refresh only the current account and subscribed domain', async ({ page }) => {
  const activations = page.getByLabel('Activations', { exact: true })
  const before = Number(await activations.textContent())
  await page.getByRole('button', { name: 'Receive other account notification', exact: true }).click()
  await page.getByRole('button', { name: 'Receive unrelated notification', exact: true }).click()
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())))
  await expect(activations).toHaveText(String(before))
  await page.getByRole('button', { name: 'Receive staffing notification', exact: true }).click()
  await expect(activations).toHaveText(String(before + 1))
  await page.getByRole('button', { name: 'Switch actor', exact: true }).click()
  await page.getByRole('button', { name: 'Receive staffing notification', exact: true }).click()
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())))
  await expect(activations).toHaveText(String(before + 1))
})
