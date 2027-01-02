import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { fetchModelVersionAsset } from '@/shared/api/clean-core-asset'
import {
  clearCleanCoreSession,
  getCleanCoreAccessToken,
  readPersistedCleanCoreAccessToken,
  setCleanCoreAccessToken,
} from '@/shared/api/clean-core-session'
import {
  loginCleanCoreStaff,
  restoreCleanCoreStaffSession,
} from '@/features/auth/clean-core/clean-core-iam'
import {
  formatDeckCodeOrFallback,
  formatModelCabinCodeVi,
  formatPosDeviceModelVi,
  formatRegulationCodeVi,
} from '@/shared/lib/clean-core-labels'
import { formatSettlementLineDescriptionVi } from '@/features/finance-clean-core/finance-ops-logic'

const __dirname = dirname(fileURLToPath(import.meta.url))
const srcDir = resolve(__dirname, '../src')

function readSrc(relPath) {
  return readFileSync(resolve(srcDir, relPath), 'utf8')
}

function makeFakeJwt(expSec) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')
  const payload = Buffer.from(JSON.stringify({ sub: '11111111-1111-1111-1111-111111111111', exp: expSec })).toString('base64url')
  return `${header}.${payload}.sig`
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

test('FE-ADM-01: Tab-scoped sessionStorage restores staff session via /api/auth/me on reload with 0 localStorage touches', async () => {
  clearCleanCoreSession()
  const jwt = makeFakeJwt(Math.floor(Date.now() / 1000) + 1800)
  const expiredJwt = makeFakeJwt(Math.floor(Date.now() / 1000) - 60)

  let localStorageTouches = 0
  const sessionMap = new Map()
  const prevLocal = globalThis.localStorage
  const prevSession = globalThis.sessionStorage
  globalThis.localStorage = new Proxy({}, {
    get() { localStorageTouches += 1; return () => { localStorageTouches += 1 } },
  })
  globalThis.sessionStorage = {
    getItem: key => (sessionMap.has(key) ? sessionMap.get(key) : null),
    setItem: (key, value) => { sessionMap.set(key, String(value)) },
    removeItem: key => { sessionMap.delete(key) },
  }

  try {
    const loggedIn = await loginCleanCoreStaff({
      username: 'ops-01',
      password: 'valid12chars!',
      fetchImpl: async url => String(url).endsWith('/auth/login')
        ? jsonResponse({ accessToken: jwt })
        : jsonResponse({ id: '11111111-1111-1111-1111-111111111111', username: 'ops-01', role: 'OPERATIONS_MANAGER', supplierId: null }),
    })
    assert.equal(loggedIn.identity.role, 'OPERATIONS_MANAGER')
    assert.equal(sessionMap.get('ocevie.admin.cc.token.v1'), jwt)
    assert.equal(localStorageTouches, 0)

    // Simulate hard reload: reset in-memory token while keeping tab sessionStorage
    const persisted = sessionMap.get('ocevie.admin.cc.token.v1')
    clearCleanCoreSession()
    assert.equal(getCleanCoreAccessToken(), null)
    sessionMap.set('ocevie.admin.cc.token.v1', persisted)

    const restored = await restoreCleanCoreStaffSession({
      fetchImpl: async (url, init) => {
        assert.ok(String(url).endsWith('/auth/me'))
        assert.equal(init?.headers?.Authorization, `Bearer ${jwt}`)
        return jsonResponse({ id: '11111111-1111-1111-1111-111111111111', username: 'ops-01', role: 'OPERATIONS_MANAGER', supplierId: null })
      },
    })
    assert.ok(restored)
    assert.equal(restored.identity.username, 'ops-01')
    assert.equal(getCleanCoreAccessToken(), jwt)

    // Cross-app PASSENGER token rejected & purged on restore
    clearCleanCoreSession()
    sessionMap.set('ocevie.admin.cc.token.v1', jwt)
    const denied = await restoreCleanCoreStaffSession({
      fetchImpl: async () => jsonResponse({ id: '33333333-3333-3333-3333-333333333333', username: 'pax', role: 'PASSENGER', supplierId: null }),
    })
    assert.equal(denied, null)
    assert.equal(sessionMap.size, 0)

    // Expired JWT purged without calling network
    sessionMap.set('ocevie.admin.cc.token.v1', expiredJwt)
    assert.equal(readPersistedCleanCoreAccessToken(), null)
    assert.equal(sessionMap.size, 0)
    assert.equal(localStorageTouches, 0)
  } finally {
    clearCleanCoreSession()
    globalThis.localStorage = prevLocal
    globalThis.sessionStorage = prevSession
  }

  const shellSrc = readSrc('features/auth/clean-core/CleanCoreShell.tsx')
  const authScreensSrc = readSrc('features/auth/clean-core/CleanCoreAuthScreens.tsx')
  assert.match(shellSrc, /status === 'restoring'/)
  assert.match(authScreensSrc, /status === 'restoring'/)
})

test('FE-ADM-02: 3D model asset loader enforces stall timeout & canvas provides parse timeout and quick retry', async () => {
  clearCleanCoreSession()
  const jwt = makeFakeJwt(Math.floor(Date.now() / 1000) + 1800)
  setCleanCoreAccessToken(jwt)

  try {
    await assert.rejects(
      () => fetchModelVersionAsset({
        modelId: '11111111-1111-4111-8111-111111111111',
        versionId: '22222222-2222-4222-8222-222222222222',
        stallTimeoutMs: 40,
        timeoutMs: 200,
        fetchImpl: (_url, init) => new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('aborted')
            err.name = 'AbortError'
            reject(err)
          })
        }),
      }),
      err => err instanceof CleanCoreApiError && err.kind === 'timeout' && err.code === 'ASSET_TIMEOUT' && err.retryableRead === true,
    )
  } finally {
    clearCleanCoreSession()
  }

  const canvasSrc = readSrc('features/ship-model-viewer/ModelCanvasCore.tsx')
  assert.match(canvasSrc, /MODEL_PARSE_TIMEOUT_MS/)
  assert.match(canvasSrc, /SLOW_CONNECT_HINT_MS/)
  assert.match(canvasSrc, /Thử tải lại ngay/)
  assert.match(canvasSrc, /Tải lại mô hình/)
})

test('FE-ADM-03 & FE-ADM-04: Sticky table layout, modal backdrop/scroll, weather modal actions/history & stepper wrap', () => {
  const adminCss = readSrc('shared/ui/AdminUI.module.css')
  assert.match(adminCss, /\.tableStickyLast\s*\{\s*border-collapse:\s*separate;\s*border-spacing:\s*0;/)

  const overlayCss = readSrc('shared/ui/Overlay.module.css')
  assert.match(overlayCss, /z-index:\s*1000/)
  assert.match(overlayCss, /rgb\(6 23 37 \/ 58%\)/)

  const planCss = readSrc('features/planning-clean-core/PlanningWorkspace.module.css')
  assert.match(planCss, /\.reviewStepperBar[\s\S]*flex-wrap:\s*wrap/)

  const weatherSrc = readSrc('features/planning-clean-core/WeatherMonitoringPage.tsx')
  assert.match(weatherSrc, /id="wx-detail-alert-tabs"/)
  assert.match(weatherSrc, /label:\s*'Lịch sử cảnh báo'/)
  assert.match(weatherSrc, /Xác nhận đã xem/)

  const resourcesSrc = readSrc('features/planning-clean-core/StudioResourcesTab.tsx')
  assert.match(resourcesSrc, /formatWeatherWarningVi/)

  const fleetCss = readSrc('features/fleet-clean-core/FleetWorkspace.module.css')
  assert.match(fleetCss, /\.structureTabsWrap/)

  for (const rel of [
    'features/dashboard-clean-core/CruiseManagerOverviewView.tsx',
    'features/dashboard-clean-core/FinanceOverviewView.tsx',
    'features/dashboard-clean-core/OperationsOverviewView.tsx',
    'features/dashboard-clean-core/SupplierOverviewView.tsx',
  ]) {
    assert.doesNotMatch(readSrc(rel), /flex:\s*'0 0 118px'/)
  }
})

test('FE-ADM-05: Fallback CTA returns to Tổng quan when authenticated & /staff opens inline offline review modal', () => {
  const authScreensSrc = readSrc('features/auth/clean-core/CleanCoreAuthScreens.tsx')
  assert.match(authScreensSrc, /Quay lại Tổng quan/)

  const portOpsSrc = readSrc('features/planning-clean-core/PortOperationsWorkspacePage.tsx')
  assert.doesNotMatch(portOpsSrc, /navigate\('\/overview'\)/)
  assert.match(portOpsSrc, /setOfflineReviewsOpen\(true\)/)
  assert.match(portOpsSrc, /listCruiseOfflineReviewsForStudio/)
  assert.match(portOpsSrc, /resolveCruiseOfflineReview/)
})

test('FE-ADM-06: Labels, breadcrumbs, raw technical codes, POS dedup, currency ₫ & non-crew supplier overview', () => {
  // Pure formatters
  assert.equal(formatModelCabinCodeVi('BHAYA_SOUL_CABIN_0101'), 'Phòng 101')
  assert.equal(formatDeckCodeOrFallback('BHAYA_SOUL_DECK_02_UPPER'), 'Boong trên (Tầng 2)')
  assert.equal(formatRegulationCodeVi('CHECKIN'), 'Thủ tục lên tàu')
  assert.equal(formatRegulationCodeVi('ONBOARD-SAFETY'), 'An toàn trên tàu')
  assert.equal(formatRegulationCodeVi('SHORE-TIME'), 'Giờ lên xuống bờ')
  assert.equal(formatPosDeviceModelVi('Máy tính bảng', 'Máy tính bảng POS'), 'Máy tính bảng POS')
  assert.equal(formatPosDeviceModelVi('Máy cầm tay', 'Sunmi V2'), 'Máy cầm tay · Sunmi V2')
  assert.equal(formatSettlementLineDescriptionVi('Phí bảo hiểm 25.000.000 VND'), 'Phí bảo hiểm 25.000.000\u00A0₫')
  assert.equal(formatSettlementLineDescriptionVi('CASE-COST-01: 500.000 VND'), 'Khoản chi phí vận hành: 500.000\u00A0₫')

  // EntityIdentity deduplicates identical name & code (e.g. OCV-05-POS-01)
  assert.match(readSrc('shared/ui/AdminUI.tsx'), /isDuplicateCode/)

  // ShipModelsPage deduplicates Bhaya Soul model code
  assert.match(readSrc('features/fleet-clean-core/ShipModelsPage.tsx'), /const formattedModelCode = formatShipModelCodeVi\(model\.code\)/)

  // ShipsWorkspacePage & SuppliersWorkspacePage remove duplicate PageHeader breadcrumbItems on detail views
  const shipsSrc = readSrc('features/fleet-clean-core/ShipsWorkspacePage.tsx')
  assert.doesNotMatch(shipsSrc, /label: `Cabin \(\$\{cabins\.length\}\)`/)
  assert.match(shipsSrc, /label: `Phòng \(\$\{cabins\.length\}\)`/)
  assert.doesNotMatch(shipsSrc, /breadcrumbItems=\{\[\{ label: isShipManager \? 'Tàu của tôi'/)

  const supWsSrc = readSrc('features/catalog-clean-core/SuppliersWorkspacePage.tsx')
  assert.doesNotMatch(supWsSrc, /breadcrumbItems=\{\[\{ label: isAsm \? 'Đối tác cung ứng'/)

  // DashboardPrimitives separates KPI value and caption in DOM textContent
  assert.match(readSrc('features/dashboard-clean-core/DashboardPrimitives.tsx'), /<span className=\{styles\.srOnly\}> — <\/span>/)

  // SupplierOverviewView hides crew subtotal for SERVICE_ACTIVITY suppliers
  const supOvSrc = readSrc('features/dashboard-clean-core/SupplierOverviewView.tsx')
  assert.match(supOvSrc, /const isServiceOnlySupplier = data\?\.supplierKind === 'SERVICE_ACTIVITY'/)
  assert.match(supOvSrc, /!isServiceOnlySupplier && !isCrewSupplier/)

  // OpsGovernancePage localizes regulation codes and StudioCommercialTab hides raw package slugs
  assert.match(readSrc('features/planning-clean-core/OpsGovernancePage.tsx'), /formatRegulationCodeVi\(r\.code\)/)
  assert.doesNotMatch(readSrc('features/planning-clean-core/StudioCommercialTab.tsx'), /code=\{pkg\.code\}/)
})
