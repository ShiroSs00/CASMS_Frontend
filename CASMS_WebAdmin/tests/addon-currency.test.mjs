import assert from 'node:assert/strict'
import test from 'node:test'
import { addonPrice, addonPriceLabel, sameAddonAmount } from '../src/domain/cruise-package/addon-price.ts'
import { cruisePackageApi } from '../src/domain/cruise-package/api.ts'
import { setApiAccessToken } from '../src/shared/api/client.ts'
import { setSessionAccess } from '../src/shared/auth/index.ts'

test('VND readback preserves full monetary precision and formats without Number rounding', () => {
  const value = addonPrice({ amount: '999999999999999.1234', currencyCode: 'VND' })
  assert.equal(value.amount, '999999999999999.1234')
  assert.equal(addonPriceLabel(value.amount, value.currencyCode), '999.999.999.999.999,1234 VND')
  assert.equal(addonPriceLabel('250000.0000', 'VND'), '250.000 VND')
  assert.equal(sameAddonAmount('250000.0000', '0250000'), true)
  assert.equal(sameAddonAmount('999999999999999.1234', '999999999999999.1235'), false)
})

test('historical USD is displayed as USD with no conversion or relabeling', () => {
  const value = addonPrice({ amount: '12.5000', currencyCode: 'USD' })
  assert.equal(value.currencyCode, 'USD')
  assert.equal(addonPriceLabel(value.amount, value.currencyCode), '12,5 USD')
})

test('unknown currencies, implicit currencies and invalid amounts fail closed', () => {
  for (const currencyCode of [undefined, null, 'EUR', 'vnd']) {
    assert.throws(() => addonPrice({ amount: '250000', currencyCode }))
  }
  for (const amount of ['-1', '250.000.000', '1,5', '1e5', '1.12345', '1000000000000000', 250000]) {
    assert.throws(() => addonPrice({ amount, currencyCode: 'VND' }))
  }
  assert.equal(addonPriceLabel('0', 'VND'), '0 VND')
})

test('old or USD-only backend configuration blocks VND writes before opening the form', async t => {
  const cruiseId = '11111111-1111-4111-8111-111111111111'
  setApiAccessToken('qa-fixture')
  setSessionAccess({ status: 'ready', userId: 'asm', error: '', roles: ['ACTIVITY_SERVICE_MANAGER'], permissions: ['TOUR_PACKAGE_MANAGE'] })
  t.after(() => setApiAccessToken(null))
  let currencyCode
  t.mock.method(globalThis, 'fetch', async () => Response.json({ success: true, data: {
    cruiseId, shipId: null, canCreate: false, reason: 'Chưa phân công tàu', currencyCode,
    departureAt: null, returnAt: null, bookingOpensAt: null, bookingClosesAt: null, candidates: [],
  } }))
  await assert.rejects(cruisePackageApi.addonConfiguration(cruiseId), /chưa xác nhận hỗ trợ/)
  currencyCode = 'USD'
  await assert.rejects(cruisePackageApi.addonConfiguration(cruiseId), /chưa xác nhận hỗ trợ/)
  currencyCode = 'VND'
  assert.equal((await cruisePackageApi.addonConfiguration(cruiseId)).currencyCode, 'VND')
})
