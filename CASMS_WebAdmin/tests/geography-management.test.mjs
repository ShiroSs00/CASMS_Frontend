import assert from 'node:assert/strict'
import test from 'node:test'
import { geographyApi, decodeGeography } from '../src/features/trip-planning/api/geography.ts'
import { apiPermissionRequirement, hasPermissions } from '../src/shared/auth/permission-policy.ts'
import { setApiAccessToken } from '../src/shared/api/client.ts'
import { getSessionAccess, setSessionAccess } from '../src/shared/auth/session-access.ts'
import { canRoleOpenAdminPath, roleNavigationItems } from '../src/shared/ui/admin-shell/admin-navigation.ts'

test('geography route, navigation and all APIs are available only to Cruise manager', () => {
  const paths = [['GET', '/trip-planning/catalogs/geography'], ['GET', '/trip-planning/catalogs/geography/country-options'], ['POST', '/trip-planning/catalogs/geography/countries'], ['PATCH', '/trip-planning/catalogs/geography/COUNTRY/KR/status']]
  for (const role of ['CRUISE_MANAGER', 'ADMIN', 'OPERATIONS_MANAGER', 'SHIP_MANAGER', 'ACTIVITY_SERVICE_MANAGER']) {
    const access = { status: 'ready', roles: [role], permissions: ['TRIP_READ', 'TRIP_UPDATE', 'TRIP_CREATE'] }
    const allowed = role === 'CRUISE_MANAGER'
    assert.equal(canRoleOpenAdminPath(access.roles, '/admin/trips/geography', '', access), allowed, role)
    assert.equal(roleNavigationItems(access.roles, access).some(item => item.to === '/admin/trips/geography'), allowed, role)
    for (const [method, path] of paths) {
      const requirement = apiPermissionRequirement(path, method)
      assert.ok(requirement, path)
      assert.equal(hasPermissions(access, requirement), allowed, `${role} ${method} ${path}`)
    }
  }
})

test('geography rejects malformed status data and preserves hidden countries and regions', () => {
  const rows = [{ kind: 'REGION', code: 'BAC_BO', label: 'Bắc Bộ', status: 'INACTIVE' }, { kind: 'COUNTRY', code: 'VN', label: 'Việt Nam', status: 'ACTIVE' }]
  assert.deepEqual(decodeGeography(rows), rows)
  for (const bad of [null, {}, [{ ...rows[0], status: 'HIDDEN' }], [{ ...rows[0], label: '' }]]) assert.throws(() => decodeGeography(bad))
})

test('country addition and region visibility use the existing backend mutation contracts', async () => {
  const previousFetch = globalThis.fetch
  const previousAccess = getSessionAccess()
  const calls = []
  setSessionAccess({ status: 'ready', userId: 'crm', roles: ['CRUISE_MANAGER'], permissions: ['TRIP_READ'], error: '' })
  setApiAccessToken('geography-test-token')
  globalThis.fetch = async (url, options) => {
    calls.push([String(url), options.method, JSON.parse(options.body)])
    return Response.json({ success: true, data: {} })
  }
  try {
    await geographyApi.add({ code: 'KR', label: 'Hàn Quốc' })
    await geographyApi.status({ kind: 'REGION', code: 'BAC_BO', label: 'Bắc Bộ', status: 'ACTIVE' }, 'INACTIVE')
    assert.ok(calls[0][0].endsWith('/trip-planning/catalogs/geography/countries'))
    assert.deepEqual(calls[0].slice(1), ['POST', { code: 'KR', label: 'Hàn Quốc' }])
    assert.ok(calls[1][0].endsWith('/trip-planning/catalogs/geography/REGION/BAC_BO/status'))
    assert.deepEqual(calls[1].slice(1), ['PATCH', { status: 'INACTIVE' }])
  } finally {
    globalThis.fetch = previousFetch
    setApiAccessToken(null)
    setSessionAccess(previousAccess)
  }
})
