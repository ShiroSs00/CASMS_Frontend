import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('PUX-HF01: BleDevicePanel guards loading with null (not undefined) and defaults embedded viewMode to list', () => {
  const viewerSrc = readFileSync(
    new URL('../src/features/ship-model-viewer/ModelViewerPage.tsx', import.meta.url),
    'utf8',
  )
  assert.doesNotMatch(
    viewerSrc,
    /activeModelQuery\.data\s*===\s*undefined/,
    'useReadQuery returns null while loading, never undefined',
  )
  assert.match(viewerSrc, /activeModelQuery\.loading\s*&&\s*activeModelQuery\.data\s*===\s*null/)
  assert.match(viewerSrc, /defaultViewMode="list"/)

  const bleSetupSrc = readFileSync(
    new URL('../src/features/ship-model-viewer/BleSetup.tsx', import.meta.url),
    'utf8',
  )
  assert.match(bleSetupSrc, /defaultViewMode\?:\s*'3d'\s*\|\s*'list'/)
  assert.match(bleSetupSrc, /const sceneMarkers = useMemo\(/)
  assert.match(bleSetupSrc, /const noopPick = useCallback\(/)
  assert.match(bleSetupSrc, /markers=\{sceneMarkers\}/)
})

test('PUX-HF02: CrmV3SupplySummary uses canonical Vietnamese role label without ASM acronym', () => {
  const supplySrc = readFileSync(
    new URL('../src/features/cruises/components/CrmV3SupplySummary.tsx', import.meta.url),
    'utf8',
  )
  assert.match(supplySrc, /Nguồn cung chương trình do Quản lý dịch vụ lựa chọn/)
  assert.doesNotMatch(supplySrc, /do ASM chọn/)
})

test('PUX-HF02: AdminShell mobile drawer stays fully off-screen without shadow or pointer bleed when closed', () => {
  const css = readFileSync(
    new URL('../src/shared/ui/admin-shell/AdminShell.module.css', import.meta.url),
    'utf8',
  )
  assert.match(css, /overflow-x:\s*clip;/)
  assert.match(css, /transform:\s*translateX\(calc\(-100%\s*-\s*24px\)\);/)
  assert.match(css, /pointer-events:\s*none;/)
  assert.match(css, /box-shadow:\s*none;/)
})
