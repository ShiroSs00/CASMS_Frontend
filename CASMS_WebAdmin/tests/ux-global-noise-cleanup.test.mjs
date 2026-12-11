import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('UX-GLOBAL Rule 01: ASM bundle and supply pickers do not render unavailable option lists', () => {
  const bundleSrc = readFileSync(
    new URL('../src/features/cruises/components/AsmServiceBundleWorkspace.tsx', import.meta.url),
    'utf8',
  )
  const supplySrc = readFileSync(
    new URL('../src/features/cruises/components/AsmSupplySelection.tsx', import.meta.url),
    'utf8',
  )
  const addonsSrc = readFileSync(
    new URL('../src/domain/cruise-package/Addons.tsx', import.meta.url),
    'utf8',
  )
  assert.doesNotMatch(bundleSrc, /Không thể đưa vào gói \(/)
  assert.doesNotMatch(supplySrc, /Nhân sự chưa phù hợp với công việc hướng dẫn/)
  assert.doesNotMatch(supplySrc, /nguồn cung chưa đáp ứng điều kiện của công việc/)
  assert.doesNotMatch(addonsSrc, /· Chưa đủ điều kiện/)
})

test('UX-GLOBAL Rule 02: OPS supplier panels do not expose expectedRevision or SERVICE_READ diagnostics', () => {
  const stationsSrc = readFileSync(
    new URL('../src/features/suppliers/operations/components/SupplierStationsPanel.tsx', import.meta.url),
    'utf8',
  )
  const workforceSrc = readFileSync(
    new URL('../src/features/suppliers/operations/components/SupplierWorkforcePanel.tsx', import.meta.url),
    'utf8',
  )
  assert.doesNotMatch(stationsSrc, /Phiên bản đồng bộ \(expectedRevision\)/)
  assert.doesNotMatch(stationsSrc, /expectedRevision = 0/)
  assert.doesNotMatch(stationsSrc, /quyền SERVICE_READ/)
  assert.doesNotMatch(workforceSrc, /Phiên bản đồng bộ \(expectedRevision\)/)
})
