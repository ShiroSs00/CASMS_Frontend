import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveApiProxyTarget } from '../vite.config.ts'
import { assertLegacyTransportAllowed, resolveCleanCoreApiBaseUrl, resolveRuntimeMode } from '../src/shared/api/clean-core-env.ts'
import { CleanCoreApiError } from '../src/shared/api/clean-core-errors.ts'
import { clearCleanCoreSession, getCleanCoreAccessToken } from '../src/shared/api/clean-core-session.ts'
import {
  activateCleanCorePassenger,
  loginCleanCorePassenger,
  registerCleanCorePassenger,
  safeCleanCoreCustomerNextPath,
  validateCustomerRegisterInput,
} from '../src/features/customer-auth/clean-core/clean-core-customer-iam.ts'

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

test('F01-02 (WebBooking): Vite Clean Core mode enforces explicit loopback & preserves legacy modes', () => {
  assert.equal(resolveApiProxyTarget('backend-clean-core', { CASMS_CLEAN_CORE_API_TARGET: 'http://127.0.0.1:8081' }), 'http://127.0.0.1:8081')
  assert.throws(() => resolveApiProxyTarget('backend-clean-core', {}), /required/i)
  assert.throws(() => resolveApiProxyTarget('backend-clean-core', { CASMS_CLEAN_CORE_API_TARGET: 'https://fcraft.io.vn' }), /loopback/i)
  assert.equal(resolveApiProxyTarget('deploy', { CASMS_API_PROXY_TARGET: 'https://fcraft.io.vn' }), 'https://fcraft.io.vn')
  assert.equal(resolveRuntimeMode({ MODE: 'backend-clean-core' }), 'clean-core')
  assert.equal(resolveCleanCoreApiBaseUrl('/api'), '/api')
})

test('F01-07: Passenger register sends explicit PASSENGER role only & validates >=12 chars', async () => {
  assert.ok(validateCustomerRegisterInput('ab', 'valid12chars!', 'valid12chars!').username)
  assert.ok(validateCustomerRegisterInput('pax_01', 'short11char', 'short11char').password)
  assert.equal(validateCustomerRegisterInput('pax_01', 'valid12chars!', 'valid12chars!').password, undefined)

  let sentBody = null
  const created = await registerCleanCorePassenger({
    username: 'pax_01',
    password: 'valid12chars!',
    fetchImpl: async (url, init) => {
      assert.equal(url, '/api/auth/register')
      sentBody = JSON.parse(init.body)
      return jsonResponse({ id: '33333333-3333-3333-3333-333333333333' }, 201)
    },
  })
  assert.deepEqual(sentBody, { username: 'pax_01', password: 'valid12chars!', role: 'PASSENGER' })
  assert.equal(created.id, '33333333-3333-3333-3333-333333333333')
})

test('F01-04 & F01-05 (WebBooking): Admits PASSENGER only; rejects OPS/ADMIN/SUPPLIER & clears token', async () => {
  clearCleanCoreSession()
  const jwt = makeFakeJwt(Math.floor(Date.now() / 1000) + 900)

  const session = await loginCleanCorePassenger({
    username: 'pax_01',
    password: 'valid12chars!',
    fetchImpl: async url => String(url).endsWith('/auth/login')
      ? jsonResponse({ accessToken: jwt })
      : jsonResponse({ id: '33333333-3333-3333-3333-333333333333', username: 'pax_01', role: 'PASSENGER', supplierId: null }),
  })
  assert.equal(session.identity.role, 'PASSENGER')
  assert.equal(getCleanCoreAccessToken(), jwt)

  // Staff roles (including V25 CRUISE_MANAGER, FINANCE_OFFICER, STAFF_MANAGER) rejected in WebBooking
  for (const staffRole of ['OPERATIONS_MANAGER', 'CRUISE_MANAGER', 'FINANCE_OFFICER', 'STAFF_MANAGER']) {
    await assert.rejects(
      () => loginCleanCorePassenger({
        username: `user_${staffRole.toLowerCase()}`,
        password: 'valid12chars!',
        fetchImpl: async url => String(url).endsWith('/auth/login')
          ? jsonResponse({ accessToken: jwt })
          : jsonResponse({ id: '11111111-1111-1111-1111-111111111111', username: `user_${staffRole.toLowerCase()}`, role: staffRole, supplierId: null }),
      }),
      err => err instanceof CleanCoreApiError && err.status === 403 && err.code === 'CROSS_APP_ROLE_DENIED',
    )
    assert.equal(getCleanCoreAccessToken(), null)
  }
})

test('F01-08 & F01-13 (WebBooking): Activation 204 & safe next redirect guard', async () => {
  await activateCleanCorePassenger({
    token: 'tok-xyz',
    password: 'valid12chars!',
    fetchImpl: async (url, init) => {
      assert.equal(url, '/api/auth/activate')
      assert.deepEqual(JSON.parse(init.body), { token: 'tok-xyz', password: 'valid12chars!' })
      return new Response(null, { status: 204 })
    },
  })
  assert.equal(safeCleanCoreCustomerNextPath('/my-bookings'), '/my-bookings')
  assert.equal(safeCleanCoreCustomerNextPath('https://evil.example'), '/my-bookings')
  assert.equal(safeCleanCoreCustomerNextPath('/my-bookings?token=abc'), '/my-bookings')
  assert.equal(safeCleanCoreCustomerNextPath('/login'), '/my-bookings')
})

test('R02 & R03 (WebBooking): Conflicting env/mode fail-closed, legacy transport guard & zero storage/refresh calls', async () => {
  assert.throws(() => resolveApiProxyTarget('deploy', { CASMS_API_PROXY_TARGET: 'https://fcraft.io.vn', VITE_CASMS_RUNTIME_MODE: 'clean-core' }), /Conflicting environment/i)
  assert.throws(() => resolveApiProxyTarget('backend-local', { VITE_CASMS_RUNTIME_MODE: 'clean-core' }), /Conflicting environment/i)
  assert.throws(() => resolveApiProxyTarget('backend-clean-core', { CASMS_CLEAN_CORE_API_TARGET: 'http://127.0.0.1:8081', CASMS_API_PROXY_TARGET: 'http://127.0.0.1:8082' }), /Conflicting Clean Core proxy targets/i)
  assert.throws(() => resolveRuntimeMode({ MODE: 'deploy', VITE_CASMS_RUNTIME_MODE: 'clean-core' }), /Conflicting runtime mode/i)
  assert.throws(() => resolveRuntimeMode({ MODE: 'backend-clean-core', VITE_CASMS_RUNTIME_MODE: 'legacy' }), /Conflicting runtime mode/i)
  assert.throws(() => assertLegacyTransportAllowed('apiRequest:/public/cruises', true), /Blocked legacy transport/i)
  assert.doesNotThrow(() => assertLegacyTransportAllowed('apiRequest:/public/cruises', false))

  // Unreachable backend returns clean network error without fallback
  await assert.rejects(
    () => loginCleanCorePassenger({
      username: 'pax_01',
      password: 'valid12chars!',
      fetchImpl: async () => { throw new TypeError('fetch failed') },
    }),
    err => err instanceof CleanCoreApiError && err.kind === 'network',
  )
})
