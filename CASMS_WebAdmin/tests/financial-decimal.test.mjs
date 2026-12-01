import assert from 'node:assert/strict'
import test from 'node:test'
import { decimalUnits, validRefundAmount } from '../src/features/booking/model/financial-decimal.ts'

test('decimal money comparison preserves four digits without floating point arithmetic', () => {
  assert.equal(decimalUnits('0.1001'), 1001n)
  assert.equal(decimalUnits('9007199254740993.1250'), 90071992547409931250n)
  assert.equal(decimalUnits(9007199254740992), null)
  assert.equal(decimalUnits('1.00001'), null)
  assert.equal(decimalUnits('1e4'), null)
})
test('refund input cannot exceed the server amount and preserves currency precision', () => {
  assert.ok(validRefundAmount('0.1001', '0.1001', 'USD'))
  assert.equal(validRefundAmount('0.1002', '0.1001', 'USD'), false)
  assert.equal(validRefundAmount('0', '100', 'USD'), false)
  assert.equal(validRefundAmount('1.5', '100', 'VND'), false)
  assert.ok(validRefundAmount('100.0000', '100', 'VND'))
  assert.equal(validRefundAmount('101', '100', 'VND'), false)
})
