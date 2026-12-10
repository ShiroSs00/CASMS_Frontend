import test from 'node:test'
import assert from 'node:assert/strict'
import { customerExtrasApi } from '../src/features/booking/api/customer-extras-api.ts'
import { setSessionAccess } from '../src/shared/auth/index.ts'
import { setApiAccessToken } from '../src/shared/api/index.ts'
test('D07 passenger catalogue rejects another cruise without inventing a fallback', async () => {
  setSessionAccess({ status: 'ready', userId: 'passenger', roles: ['PASSENGER'], permissions: ['SERVICE_REQUEST_READ'], error: '' })
  setApiAccessToken('fixture-only')
  const original = globalThis.fetch
  globalThis.fetch = async () => new Response(JSON.stringify({ success: true, data: { cruiseId: 'cruise-a', services: [] } }), { status: 200 })
  try {
    assert.equal((await customerExtrasApi.passengerCatalogue('passenger-a', undefined, 'cruise-a')).cruiseId, 'cruise-a')
    await assert.rejects(customerExtrasApi.passengerCatalogue('passenger-a', undefined, 'cruise-b'), /không thuộc chuyến/)
  } finally { globalThis.fetch = original; setApiAccessToken(null) }
})
