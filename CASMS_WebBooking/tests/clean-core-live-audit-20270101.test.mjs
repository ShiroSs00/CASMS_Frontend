import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { CleanCoreApiError } from '../src/shared/api/clean-core-errors.ts'
import { cleanCoreBinaryRequest } from '../src/shared/api/clean-core-client.ts'
import {
  clearCleanCoreSession,
  getCleanCoreAccessToken,
  readPersistedCleanCoreAccessToken,
  setCleanCoreAccessToken,
} from '../src/shared/api/clean-core-session.ts'
import {
  loginCleanCorePassenger,
  restoreCleanCoreCustomerSession,
} from '../src/features/customer-auth/clean-core/clean-core-customer-iam.ts'
import { formatDeckLabelVi } from '../src/features/booking/lib/clean-core-format.ts'

const __dirname = dirname(fileURLToPath(import.meta.url))
const srcDir = resolve(__dirname, '../src')

function readSrc(relPath) {
  return readFileSync(resolve(srcDir, relPath), 'utf8')
}

function makeFakeJwt(expSec) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')
  const payload = Buffer.from(JSON.stringify({ sub: '33333333-3333-3333-3333-333333333333', exp: expSec })).toString('base64url')
  return `${header}.${payload}.sig`
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function makeValidGlbBytes(extraBytes = 16) {
  const total = 12 + extraBytes
  const buf = new ArrayBuffer(total)
  const view = new DataView(buf)
  view.setUint32(0, 0x46546c67, true) // "glTF"
  view.setUint32(4, 2, true)
  view.setUint32(8, total, true)
  return new Uint8Array(buf)
}

test('FE-WB-02: Tab-scoped sessionStorage persists & restores PASSENGER via /api/auth/me with 0 localStorage touches', async () => {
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
    const loggedIn = await loginCleanCorePassenger({
      username: 'kh-006325',
      password: 'valid12chars!',
      fetchImpl: async url => String(url).endsWith('/auth/login')
        ? jsonResponse({ accessToken: jwt })
        : jsonResponse({ id: '33333333-3333-3333-3333-333333333333', username: 'kh-006325', role: 'PASSENGER', supplierId: null }),
    })
    assert.equal(loggedIn.identity.username, 'kh-006325')
    assert.equal(sessionMap.get('ocevie.booking.cc.token.v1'), jwt)
    assert.equal(localStorageTouches, 0)

    // Simulate hard reload: clear in-memory session while keeping tab sessionStorage
    const saved = sessionMap.get('ocevie.booking.cc.token.v1')
    clearCleanCoreSession()
    assert.equal(getCleanCoreAccessToken(), null)
    assert.equal(sessionMap.size, 0)
    sessionMap.set('ocevie.booking.cc.token.v1', saved)

    const calledPaths = []
    const restored = await restoreCleanCoreCustomerSession({
      fetchImpl: async (url, init) => {
        calledPaths.push(String(url))
        assert.equal(init?.headers?.Authorization, `Bearer ${jwt}`)
        return jsonResponse({ id: '33333333-3333-3333-3333-333333333333', username: 'kh-006325', role: 'PASSENGER', supplierId: null })
      },
    })
    assert.ok(restored)
    assert.equal(restored.identity.role, 'PASSENGER')
    assert.equal(getCleanCoreAccessToken(), jwt)
    assert.deepEqual(calledPaths, ['/api/auth/me'])

    // Expired JWT in sessionStorage is immediately purged
    clearCleanCoreSession()
    sessionMap.set('ocevie.booking.cc.token.v1', expiredJwt)
    assert.equal(readPersistedCleanCoreAccessToken(), null)
    assert.equal(sessionMap.size, 0)

    // 401 during restore clears sessionStorage cleanly
    sessionMap.set('ocevie.booking.cc.token.v1', jwt)
    const rejected = await restoreCleanCoreCustomerSession({
      fetchImpl: async () => jsonResponse({ message: 'Unauthorized' }, 401),
    })
    assert.equal(rejected, null)
    assert.equal(getCleanCoreAccessToken(), null)
    assert.equal(sessionMap.size, 0)
    assert.equal(localStorageTouches, 0)
  } finally {
    clearCleanCoreSession()
    globalThis.localStorage = prevLocal
    globalThis.sessionStorage = prevSession
  }

  // Protected wrappers and Profile wait for 'restoring' instead of kicking to /login
  const wrappers = readSrc('app/CleanCoreRouteWrappers.tsx')
  const screens = readSrc('features/customer-auth/clean-core/CleanCoreCustomerScreens.tsx')
  assert.match(wrappers, /status === 'restoring'/)
  assert.match(screens, /status === 'restoring'/)
})

test('FE-WB-01: Binary 3D ship-map loader enforces stall timeout, streams progress & canvas exposes retry/2D fallback', async () => {
  clearCleanCoreSession()
  const jwt = makeFakeJwt(Math.floor(Date.now() / 1000) + 1800)
  setCleanCoreAccessToken(jwt)
  const bookingId = '11111111-1111-4111-8111-111111111111'

  try {
    // 1. Stall timeout rejects cleanly instead of hanging forever
    await assert.rejects(
      () => cleanCoreBinaryRequest({
        path: `/passenger/me/trips/${bookingId}/ship-map/asset`,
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
      err => err instanceof CleanCoreApiError && err.kind === 'timeout' && err.retryableRead === true,
    )

    // 2. Streaming progress works and validates GLB header
    const glb = makeValidGlbBytes(32)
    const progressEvents = []
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(glb.slice(0, 16))
        controller.enqueue(glb.slice(16))
        controller.close()
      },
    })
    const loaded = await cleanCoreBinaryRequest({
      path: `/passenger/me/trips/${bookingId}/ship-map/asset`,
      onProgress: (bytes, total) => progressEvents.push([bytes, total]),
      fetchImpl: async () => new Response(stream, {
        status: 200,
        headers: {
          'content-type': 'model/gltf-binary',
          'content-length': String(glb.byteLength),
        },
      }),
    })
    assert.equal(loaded.byteLength, glb.byteLength)
    assert.ok(progressEvents.length >= 2)
    assert.equal(progressEvents[progressEvents.length - 1][0], glb.byteLength)
  } finally {
    clearCleanCoreSession()
  }

  // 3. Canvas guards GLB parse timeout, never ignores abort while mounted, and offers retry + 2D fallback
  const canvasSrc = readSrc('features/ship-model-viewer/CleanCoreShipMapCanvas.tsx')
  assert.match(canvasSrc, /GLB_PARSE_TIMEOUT_MS/)
  assert.match(canvasSrc, /Thử tải lại mô hình/)
  assert.match(canvasSrc, /onClose3D/)
  assert.doesNotMatch(canvasSrc, /if\s*\(\s*err instanceof CleanCoreApiError && err\.kind === 'abort'\s*\)\s*return/)
})

test('FE-WB-03 & FE-WB-04: Menu heading deduplication, prefixed deck codes, /me redirect, high-contrast quote refresh button & compact sticky aside', () => {
  assert.equal(formatDeckLabelVi(null, 'BHAYA_SOUL_DECK_01_MAIN'), 'Boong chính')
  assert.equal(formatDeckLabelVi(null, 'CAPELLA_DECK_02_UPPER'), 'Boong trên')

  const tripSrc = readSrc('features/booking/pages/CleanCorePersonalTripPage.tsx')
  assert.match(tripSrc, /normMenu\.includes\(normOffering\)/)
  assert.match(tripSrc, /showDeckSuffix/)

  const routerSrc = readSrc('app/clean-core-router.tsx')
  assert.match(routerSrc, /path:\s*'\/me'.*redirect\('\/my-trips'\)/)

  const detailSrc = readSrc('features/booking/pages/CleanCoreCruiseDetailPage.tsx')
  assert.match(detailSrc, /quoteRefreshBtn/)

  const cssSrc = readSrc('features/booking/pages/CleanCoreBooking.module.css')
  assert.match(cssSrc, /\.stickyAside[\s\S]*max-height:\s*calc\(100dvh - 104px\)/)
  assert.match(cssSrc, /\.quoteRefreshBtn/)
  assert.match(cssSrc, /\.cabinControlBar/)
  assert.match(cssSrc, /\.quoteResultCard/)
  assert.match(cssSrc, /\.summaryRow[\s\S]*justify-content:\s*space-between/)
  assert.match(cssSrc, /\.summaryRow\s*>\s*:last-child[\s\S]*overflow-wrap:\s*break-word/)

  const primCss = readSrc('shared/ui/Primitives.module.css')
  assert.match(primCss, /\.field select\s*\{[^}]*white-space:\s*nowrap/)
})
