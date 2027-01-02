import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveApiProxyTarget } from '../vite.config.ts'
import { assertLegacyTransportAllowed, resolveCleanCoreApiBaseUrl, resolveRuntimeMode } from '../src/shared/api/clean-core-env.ts'
import {
  canonicalRevision,
  cleanCoreRequest,
  createIdempotencyAttempt,
  validateCleanCoreRelativePath,
} from '../src/shared/api/clean-core-client.ts'
import {
  beginCleanCoreAuthAttempt,
  clearCleanCoreSession,
  decodeJwtExpMs,
  getCleanCoreAccessToken,
  getCleanCoreSessionGeneration,
  notifyCleanCoreUnauthorized,
  setCleanCoreAccessToken,
  subscribeCleanCoreUnauthorized,
} from '../src/shared/api/clean-core-session.ts'
import { CleanCoreApiError, parseCleanCoreHttpError } from '../src/shared/api/clean-core-errors.ts'
import {
  assertValidGlb2Binary,
  buildInternalModelAssetPath,
  fetchModelVersionAsset,
} from '../src/shared/api/clean-core-asset.ts'
import {
  activateCleanCoreAccount,
  captureCleanCoreActivationToken,
  decodeCleanCoreIdentity,
  loginCleanCoreStaff,
  safeCleanCoreStaffReturnTo,
  validateCleanCoreActivationInput,
  validateCleanCoreLoginInput,
} from '../src/features/auth/clean-core/clean-core-iam.ts'

function makeFakeJwt(expSec) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')
  const payload = Buffer.from(JSON.stringify({ sub: '11111111-1111-1111-1111-111111111111', exp: expSec })).toString('base64url')
  return `${header}.${payload}.sig`
}

function makeValidGlb2(byteLength = 24) {
  const buf = new ArrayBuffer(byteLength)
  const view = new DataView(buf)
  view.setUint32(0, 0x46546c67, true) // "glTF"
  view.setUint32(4, 2, true)
  view.setUint32(8, byteLength, true)
  return buf
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

test('F01-02: Vite Clean Core mode enforces explicit loopback target & rejects remote/credentials/path/double-api', () => {
  assert.equal(resolveApiProxyTarget('backend-clean-core', { CASMS_CLEAN_CORE_API_TARGET: 'http://127.0.0.1:8081' }), 'http://127.0.0.1:8081')
  assert.throws(() => resolveApiProxyTarget('backend-clean-core', {}), /required/i)
  assert.throws(() => resolveApiProxyTarget('backend-clean-core', { CASMS_CLEAN_CORE_API_TARGET: 'https://fcraft.io.vn' }), /loopback/i)
  assert.throws(() => resolveApiProxyTarget('backend-clean-core', { CASMS_CLEAN_CORE_API_TARGET: 'http://user:pass@127.0.0.1:8081' }), /credentials|origin/i)
  assert.throws(() => resolveApiProxyTarget('backend-clean-core', { CASMS_CLEAN_CORE_API_TARGET: 'http://127.0.0.1:8081/api' }), /origin|path/i)
  assert.throws(() => resolveApiProxyTarget('backend-clean-core', { CASMS_CLEAN_CORE_API_TARGET: 'http://127.0.0.1' }), /port/i)
  assert.throws(() => resolveApiProxyTarget('backend-clean-core', { CASMS_CLEAN_CORE_API_TARGET: 'http://127.0.0.1:8081', VITE_API_BASE_URL: '/api/api' }), /\/api/i)
  // Legacy modes preserved
  assert.equal(resolveApiProxyTarget('backend-local', {}), 'http://127.0.0.1:8080')
  assert.equal(resolveApiProxyTarget('deploy', { CASMS_API_PROXY_TARGET: 'https://fcraft.io.vn' }), 'https://fcraft.io.vn')
  assert.equal(resolveRuntimeMode({ MODE: 'backend-clean-core' }), 'clean-core')
  assert.equal(resolveRuntimeMode({ MODE: 'deploy' }), 'legacy')
  assert.equal(resolveCleanCoreApiBaseUrl('/api'), '/api')
  assert.throws(() => resolveCleanCoreApiBaseUrl('https://fcraft.io.vn/api'))
})

test('F01-04 & F01-05: Login raw JSON + /auth/me admits 5 staff/supplier roles, rejects PASSENGER & unknown role', async () => {
  clearCleanCoreSession()
  const jwt = makeFakeJwt(Math.floor(Date.now() / 1000) + 900)
  const roles = ['ADMIN', 'OPERATIONS_MANAGER', 'SHIP_MANAGER', 'ACTIVITY_SERVICE_MANAGER', 'SUPPLIER']

  for (const role of roles) {
    const supplierId = role === 'SUPPLIER' ? '22222222-2222-2222-2222-222222222222' : null
    const calls = []
    const session = await loginCleanCoreStaff({
      username: `user_${role.toLowerCase()}`,
      password: 'valid-password',
      fetchImpl: async (url, init) => {
        calls.push({ url, auth: init.headers.Authorization })
        if (String(url).endsWith('/auth/login')) return jsonResponse({ accessToken: jwt }, 200)
        if (String(url).endsWith('/auth/me')) {
          return jsonResponse({ id: '11111111-1111-1111-1111-111111111111', username: `user_${role.toLowerCase()}`, role, supplierId }, 200)
        }
        throw new Error(`Unexpected URL ${url}`)
      },
    })
    assert.equal(session.identity.role, role)
    assert.equal(session.identity.supplierId, supplierId)
    assert.equal(calls[0].auth, undefined) // public login never attaches Authorization
    assert.equal(calls[1].auth, `Bearer ${jwt}`)
    assert.equal(getCleanCoreAccessToken(), jwt)
  }

  // PASSENGER rejected in WebAdmin & token cleared
  await assert.rejects(
    () => loginCleanCoreStaff({
      username: 'pax1',
      password: 'valid-password',
      fetchImpl: async url => String(url).endsWith('/auth/login')
        ? jsonResponse({ accessToken: jwt })
        : jsonResponse({ id: '11111111-1111-1111-1111-111111111111', username: 'pax1', role: 'PASSENGER', supplierId: null }),
    }),
    err => err instanceof CleanCoreApiError && err.status === 403 && err.code === 'CROSS_APP_ROLE_DENIED',
  )
  assert.equal(getCleanCoreAccessToken(), null)

  // Unknown role rejected fail-closed (V25 has 9 HumanRoles; CAPTAIN is not a canonical role)
  assert.throws(
    () => decodeCleanCoreIdentity({ id: '11111111-1111-1111-1111-111111111111', username: 'x', role: 'CAPTAIN', supplierId: null }),
    err => err instanceof CleanCoreApiError && err.code === 'UNKNOWN_CLEAN_CORE_ROLE',
  )
})

test('F01-06: Login succeeds but /auth/me fails clears staged token (no partial auth)', async () => {
  clearCleanCoreSession()
  const jwt = makeFakeJwt(Math.floor(Date.now() / 1000) + 900)
  await assert.rejects(
    () => loginCleanCoreStaff({
      username: 'ops1',
      password: 'pw',
      fetchImpl: async url => String(url).endsWith('/auth/login')
        ? jsonResponse({ accessToken: jwt })
        : new Response('<html>502 Bad Gateway</html>', { status: 502, headers: { 'content-type': 'text/html' } }),
    }),
    err => err instanceof CleanCoreApiError && err.status === 502,
  )
  assert.equal(getCleanCoreAccessToken(), null)
})

test('F01-08: Activation handles 204 No Content, validation rules & URL token scrub', async () => {
  assert.ok(validateCleanCoreActivationInput('tok', 'short11char', 'short11char').password)
  assert.equal(validateCleanCoreActivationInput('tok', 'valid12chars!', 'valid12chars!').password, undefined)
  // Login does NOT require 12 chars
  assert.equal(validateCleanCoreLoginInput('ops1', 'short').password, undefined)

  let capturedPath = ''
  await activateCleanCoreAccount({
    token: 'invite-token-123',
    password: 'validPassword123',
    fetchImpl: async (url, init) => {
      capturedPath = String(url)
      assert.deepEqual(JSON.parse(init.body), { token: 'invite-token-123', password: 'validPassword123' })
      return new Response(null, { status: 204 })
    },
  })
  assert.equal(capturedPath, '/api/auth/activate')

  // Fragment token captured & scrubbed from URL; query token rejected & stripped
  let replacedUrl = ''
  const tok = captureCleanCoreActivationToken({
    location: { pathname: '/activate', search: '', hash: '#token=abc_123' },
    history: { state: null, replaceState: (_s, _t, u) => { replacedUrl = u } },
  })
  assert.equal(tok, 'abc_123')
  assert.equal(replacedUrl, '/activate')

  const rejectedQuery = captureCleanCoreActivationToken({
    location: { pathname: '/activate', search: '?token=leak', hash: '#token=abc_123' },
    history: { state: null, replaceState: (_s, _t, u) => { replacedUrl = u } },
  })
  assert.equal(rejectedQuery, null)
  assert.equal(replacedUrl, '/activate')
})

test('F01-09, F01-10, F01-11: Session generation race & stale 401 never logs out newer session', () => {
  clearCleanCoreSession()
  let unauthCount = 0
  const unsub = subscribeCleanCoreUnauthorized(() => { unauthCount += 1 })
  try {
    const genA = beginCleanCoreAuthAttempt()
    setCleanCoreAccessToken(makeFakeJwt(Math.floor(Date.now() / 1000) + 900), genA)
    const genB = beginCleanCoreAuthAttempt()
    const tokenB = makeFakeJwt(Math.floor(Date.now() / 1000) + 900)
    setCleanCoreAccessToken(tokenB, genB)
    assert.ok(genB > genA)
    // Stale 401 from genA MUST be ignored
    notifyCleanCoreUnauthorized(genA)
    assert.equal(unauthCount, 0)
    assert.equal(getCleanCoreAccessToken(), tokenB)
    // Current 401 from genB clears session & notifies
    notifyCleanCoreUnauthorized(genB)
    assert.equal(unauthCount, 1)
    assert.equal(getCleanCoreAccessToken(), null)
    assert.equal(decodeJwtExpMs('malformed'), null)
  } finally {
    unsub()
  }
})

test('F01-13: safeCleanCoreStaffReturnTo rejects external, traversal, encoded & sensitive query URLs', () => {
  assert.equal(safeCleanCoreStaffReturnTo('/overview', 'OPERATIONS_MANAGER'), '/overview')
  assert.equal(safeCleanCoreStaffReturnTo('/ops', 'OPERATIONS_MANAGER'), '/ops')
  assert.equal(safeCleanCoreStaffReturnTo('/ops/cruises', 'OPERATIONS_MANAGER'), '/ops/cruises')
  assert.equal(safeCleanCoreStaffReturnTo('/admin', 'OPERATIONS_MANAGER'), '/overview')
  assert.equal(safeCleanCoreStaffReturnTo('https://evil.example/ops', 'OPERATIONS_MANAGER'), '/overview')
  assert.equal(safeCleanCoreStaffReturnTo('//evil.example/ops', 'OPERATIONS_MANAGER'), '/overview')
  assert.equal(safeCleanCoreStaffReturnTo('/ops?token=abc', 'OPERATIONS_MANAGER'), '/overview')
  assert.equal(safeCleanCoreStaffReturnTo('/ops?returnTo=/overview', 'OPERATIONS_MANAGER'), '/overview')
  assert.equal(safeCleanCoreStaffReturnTo('/ops%2f..%2fadmin', 'OPERATIONS_MANAGER'), '/overview')
  assert.equal(safeCleanCoreStaffReturnTo('/login', 'ADMIN'), '/overview')
})

test('F01-14, F01-15, F01-17, F01-18: Error normalization, path security, idempotency & revision helpers', async () => {
  for (const status of [400, 401, 403, 404, 409, 422, 503]) {
    const err = parseCleanCoreHttpError(status, JSON.stringify({ status, error: 'Err' }), 'application/json')
    assert.equal(err.status, status)
    assert.ok(err.message.length > 0)
  }
  const htmlErr = parseCleanCoreHttpError(500, '<html><body>SQL EXCEPTION</body></html>', 'text/html')
  assert.ok(!htmlErr.message.includes('SQL EXCEPTION'))

  assert.throws(() => validateCleanCoreRelativePath('https://evil.com/auth/login'))
  assert.throws(() => validateCleanCoreRelativePath('/api/auth/login'))
  assert.throws(() => validateCleanCoreRelativePath('/auth/../admin/users'))
  assert.throws(() => validateCleanCoreRelativePath('/bookings')) // unregistered in CC-FE-01

  const idem = createIdempotencyAttempt(() => 'fixed-key-1')
  assert.equal(idem.keyFor('fp-A'), 'fixed-key-1')
  assert.equal(idem.keyFor('fp-A'), 'fixed-key-1') // same payload retains exact key
  assert.throws(() => idem.keyFor('fp-B'), err => err instanceof CleanCoreApiError && err.status === 409)
  idem.reset()
  assert.equal(idem.keyFor('fp-B'), 'fixed-key-1')
  assert.equal(canonicalRevision(7), 7)
  assert.throws(() => canonicalRevision(-1))

  // Public request with expired token in memory does NOT attach Authorization
  setCleanCoreAccessToken(makeFakeJwt(1))
  await cleanCoreRequest({
    method: 'POST',
    path: '/auth/login',
    auth: 'public',
    body: { username: 'u', password: 'p' },
    decode: raw => raw,
    fetchImpl: async (_u, init) => {
      assert.equal(init.headers.Authorization, undefined)
      return jsonResponse({ accessToken: 'tok' })
    },
  })
  clearCleanCoreSession()
})

test('F01-19 & F01-20: Internal H03-ASSET GLB transport UUID guard, binary validation, 403/404 & stale session', async () => {
  const mId = '11111111-1111-1111-1111-111111111111'
  const vId = '22222222-2222-2222-2222-222222222222'
  assert.equal(buildInternalModelAssetPath(mId, vId), `/ship-models/${mId}/versions/${vId}/asset`)
  assert.throws(() => buildInternalModelAssetPath('../etc', vId), err => err instanceof CleanCoreApiError && err.code === 'INVALID_ASSET_UUID')
  assert.throws(() => assertValidGlb2Binary(new ArrayBuffer(8)), err => err instanceof CleanCoreApiError && err.code === 'INVALID_GLB_HEADER')

  // Unauthenticated rejected before fetch
  clearCleanCoreSession()
  await assert.rejects(() => fetchModelVersionAsset({ modelId: mId, versionId: vId }), err => err instanceof CleanCoreApiError && err.status === 401)

  // Authenticated valid GLB 2.0
  const jwt = makeFakeJwt(Math.floor(Date.now() / 1000) + 900)
  setCleanCoreAccessToken(jwt)
  const glb = makeValidGlb2(32)
  const res = await fetchModelVersionAsset({
    modelId: mId,
    versionId: vId,
    fetchImpl: async (url, init) => {
      assert.equal(url, `/api/ship-models/${mId}/versions/${vId}/asset`)
      assert.equal(init.headers.Authorization, `Bearer ${jwt}`)
      assert.equal(init.cache, 'no-store')
      return new Response(glb, { status: 200, headers: { 'content-type': 'model/gltf-binary', etag: '"sha256-abc"' } })
    },
  })
  assert.equal(res.byteLength, 32)
  assert.equal(res.etag, '"sha256-abc"')

  // 403 retains session; 404 metadata-only throws typed error
  await assert.rejects(
    () => fetchModelVersionAsset({
      modelId: mId,
      versionId: vId,
      fetchImpl: async () => jsonResponse({ status: 403, error: 'Forbidden' }, 403),
    }),
    err => err instanceof CleanCoreApiError && err.status === 403,
  )
  assert.equal(getCleanCoreAccessToken(), jwt)

  await assert.rejects(
    () => fetchModelVersionAsset({
      modelId: mId,
      versionId: vId,
      fetchImpl: async () => jsonResponse({ status: 404, error: 'Not Found' }, 404),
    }),
    err => err instanceof CleanCoreApiError && err.status === 404,
  )

  // Session switch mid-flight discards stale asset
  const genBefore = getCleanCoreSessionGeneration()
  await assert.rejects(
    () => fetchModelVersionAsset({
      modelId: mId,
      versionId: vId,
      fetchImpl: async () => {
        clearCleanCoreSession()
        return new Response(glb, { status: 200, headers: { 'content-type': 'model/gltf-binary' } })
      },
    }),
    err => err instanceof CleanCoreApiError && err.code === 'SESSION_CHANGED',
  )
  assert.ok(getCleanCoreSessionGeneration() > genBefore)
})

test('R02: Rejects Clean Core runtime flag in legacy/deploy modes & conflicting env/proxy targets', () => {
  // Legacy / deploy modes + clean-core runtime flag MUST fail closed
  assert.throws(() => resolveApiProxyTarget('deploy', { CASMS_API_PROXY_TARGET: 'https://fcraft.io.vn', VITE_CASMS_RUNTIME_MODE: 'clean-core' }), /Conflicting environment/i)
  assert.throws(() => resolveApiProxyTarget('backend-local', { VITE_CASMS_RUNTIME_MODE: 'clean-core' }), /Conflicting environment/i)
  assert.throws(() => resolveApiProxyTarget('development', { VITE_CASMS_RUNTIME_MODE: 'clean-core' }), /Conflicting environment/i)
  assert.throws(() => resolveApiProxyTarget('backend-clean-core', { CASMS_CLEAN_CORE_API_TARGET: 'http://127.0.0.1:8081', VITE_CASMS_RUNTIME_MODE: 'legacy' }), /Conflicting environment/i)
  // Conflicting proxy targets
  assert.throws(() => resolveApiProxyTarget('backend-clean-core', { CASMS_CLEAN_CORE_API_TARGET: 'http://127.0.0.1:8081', CASMS_API_PROXY_TARGET: 'http://127.0.0.1:8082' }), /Conflicting Clean Core proxy targets/i)
  // Static build allowed without live serve target, still enforces /api
  assert.equal(resolveApiProxyTarget('backend-clean-core', { VITE_API_BASE_URL: '/api' }, 'build'), 'http://127.0.0.1:8081')
  assert.throws(() => resolveApiProxyTarget('backend-clean-core', { VITE_API_BASE_URL: 'https://fcraft.io.vn/api' }, 'build'), /\/api/i)
  // Runtime resolver fail-closed on conflicting MODE vs VITE_CASMS_RUNTIME_MODE
  assert.throws(() => resolveRuntimeMode({ MODE: 'deploy', VITE_CASMS_RUNTIME_MODE: 'clean-core' }), /Conflicting runtime mode/i)
  assert.throws(() => resolveRuntimeMode({ MODE: 'backend-local', VITE_CASMS_RUNTIME_MODE: 'clean-core' }), /Conflicting runtime mode/i)
  assert.throws(() => resolveRuntimeMode({ MODE: 'backend-clean-core', VITE_CASMS_RUNTIME_MODE: 'legacy' }), /Conflicting runtime mode/i)
  // Legacy transport guard blocks calls when Clean Core mode is active
  assert.throws(() => assertLegacyTransportAllowed('apiRequest:/cruises', true), /Blocked legacy transport/i)
  assert.doesNotThrow(() => assertLegacyTransportAllowed('apiRequest:/cruises', false))
})

test('R03: Real async concurrent Login A/B race, zero /refresh or /logout calls, tab-scoped sessionStorage only (0 localStorage) & network error', async () => {
  clearCleanCoreSession()
  const jwtA = makeFakeJwt(Math.floor(Date.now() / 1000) + 900)
  const jwtB = makeFakeJwt(Math.floor(Date.now() / 1000) + 1200)
  const calledPaths = []

  // Spy on localStorage to prove 0 reads/writes; provide real in-memory sessionStorage to verify tab-scoped mirroring & cleanup.
  let localStorageTouches = 0
  const sessionMap = new Map()
  const prevLocal = globalThis.localStorage
  const prevSession = globalThis.sessionStorage
  const localTrap = new Proxy({}, {
    get() { localStorageTouches += 1; return () => { localStorageTouches += 1 } },
  })
  globalThis.localStorage = localTrap
  globalThis.sessionStorage = {
    getItem: key => (sessionMap.has(key) ? sessionMap.get(key) : null),
    setItem: (key, value) => { sessionMap.set(key, String(value)) },
    removeItem: key => { sessionMap.delete(key) },
  }

  try {
    let releaseLoginA
    const loginAPromise = loginCleanCoreStaff({
      username: 'ops_a',
      password: 'pwA',
      fetchImpl: async url => {
        calledPaths.push(String(url))
        if (String(url).endsWith('/auth/login')) {
          await new Promise(resolve => { releaseLoginA = resolve })
          return jsonResponse({ accessToken: jwtA })
        }
        return jsonResponse({ id: '11111111-1111-1111-1111-111111111111', username: 'ops_a', role: 'OPERATIONS_MANAGER', supplierId: null })
      },
    })

    // Login B starts and completes while Login A is still in flight
    const sessionB = await loginCleanCoreStaff({
      username: 'ship_b',
      password: 'pwB',
      fetchImpl: async url => {
        calledPaths.push(String(url))
        if (String(url).endsWith('/auth/login')) return jsonResponse({ accessToken: jwtB })
        return jsonResponse({ id: '22222222-2222-2222-2222-222222222222', username: 'ship_b', role: 'SHIP_MANAGER', supplierId: null })
      },
    })

    // Now Login A finishes late — MUST be discarded and NEVER overwrite sessionB
    releaseLoginA()
    await assert.rejects(() => loginAPromise, err => err instanceof CleanCoreApiError && err.code === 'SESSION_CHANGED')
    assert.equal(sessionB.identity.role, 'SHIP_MANAGER')
    assert.equal(getCleanCoreAccessToken(), jwtB)
    assert.equal(sessionMap.get('ocevie.admin.cc.token.v1'), jwtB)

    // Backend unreachable -> clean network error, never fallback
    await assert.rejects(
      () => loginCleanCoreStaff({
        username: 'ops_c',
        password: 'pwC',
        fetchImpl: async () => { throw new TypeError('fetch failed') },
      }),
      err => err instanceof CleanCoreApiError && err.kind === 'network',
    )

    clearCleanCoreSession()
    assert.equal(localStorageTouches, 0)
    assert.equal(sessionMap.size, 0)
    assert.ok(!calledPaths.some(p => p.includes('/auth/refresh') || p.includes('/auth/logout')))
  } finally {
    globalThis.localStorage = prevLocal
    globalThis.sessionStorage = prevSession
  }
})
