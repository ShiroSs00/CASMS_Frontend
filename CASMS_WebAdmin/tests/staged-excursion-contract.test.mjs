import assert from 'node:assert/strict'
import test from 'node:test'
import { decodeCommercialExcursions } from '../src/features/cruises/api/scoped-excursion.ts'

test('a planned copied tour retains unknown capacity and price until ASM explicitly configures it', () => {
  const row = { id: 'tour-a', name: 'Tour chưa cấu hình', capacity: null, price: null, currency: null }
  assert.deepEqual(decodeCommercialExcursions([row]), [row])
  assert.equal(decodeCommercialExcursions([{ ...row, capacity: 10, price: 0, currency: 'VND' }])[0].price, 0)
})

test('unknown capacity does not permit missing or invalid capacity values in the read contract', () => {
  const row = { id: 'tour-a', name: 'Tour', capacity: 10, price: null, currency: null }
  for (const capacity of [undefined, 0, -1, 1.5, '10', Infinity]) assert.throws(() => decodeCommercialExcursions([{ ...row, capacity }]))
  for (const price of [undefined, -1, '0', Infinity]) assert.throws(() => decodeCommercialExcursions([{ ...row, price }]))
})
