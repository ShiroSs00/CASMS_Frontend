import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('DEF-03: CrmWorkforceWorkspace gates optionsQuery on preparationSource !== loading and isolates retentionKey by includePlanning', () => {
  const src = readFileSync(
    new URL('../src/features/cruises/components/CrmWorkforceWorkspace.tsx', import.meta.url),
    'utf8',
  )
  assert.match(src, /const shouldFetchOptions = canReadOptions && preparationSource !== 'loading'/)
  assert.match(src, /`crm-workforce-options:\$\{cruiseId\}:\$\{includePlanning\}`/)
  assert.doesNotMatch(src, /`crm-workforce-options:\$\{cruiseId\}`\s*,?\s*\)/)
})

test('DEF-04: NotificationBell strictly guards SSE stream behind authenticated session and access token', () => {
  const src = readFileSync(
    new URL('../src/features/notifications/NotificationBell.tsx', import.meta.url),
    'utf8',
  )
  assert.match(src, /const authenticated = access\.status === 'ready' && Boolean\(access\.userId\)/)
  assert.match(src, /if \(!authenticated\) return/)
  assert.match(src, /if \(cancelled \|\| !authenticated\) return/)
  assert.match(src, /const token = getApiAccessToken\(\)\s*\r?\n\s*if \(!token\) return/)
  assert.match(src, /activeController\?\.abort\(\)/)
})

test('DEF-05: OPS WorkforceRequirementsPage status cell prevents mid-word badge wrapping', () => {
  const css = readFileSync(
    new URL('../src/features/suppliers/operations/components/SupplierOperations.module.css', import.meta.url),
    'utf8',
  )
  const page = readFileSync(
    new URL('../src/features/suppliers/operations/pages/WorkforceRequirementsPage.tsx', import.meta.url),
    'utf8',
  )
  assert.match(css, /\.requirementStatusCell\s*\{[^}]*white-space:\s*nowrap/)
  assert.match(page, /className=\{styles\.requirementStatusCell\}/)
})

test('DEF-06: ShipOverview retains valid capacity data during background refresh without inventing missing fields', () => {
  const src = readFileSync(
    new URL('../src/features/ship-deck-cabin/components/ShipOverview.tsx', import.meta.url),
    'utf8',
  )
  assert.match(src, /const metrics = capacity\.error \? null : capacity\.data/)
  assert.match(src, /metrics\?\.actualDeckCount\?\?'—'/)
  assert.match(src, /metrics\?\.actualCabinCount\?\?'—'/)
  assert.match(src, /metrics\?\.availableCabinCount\?\?'—'/)
})
