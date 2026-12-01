import test from 'node:test'
import assert from 'node:assert/strict'
import { isManualConfirmEligible, isProviderManagedMethod } from './payment-api.ts'

function basePayment(overrides = {}) {
  return {
    paymentId: 'pay-1',
    bookingId: 'bk-1',
    installmentId: null,
    sequenceNo: 1,
    operationType: 'Collect',
    requestedAmount: 5_000_000,
    confirmedAmount: null,
    currency: 'VND',
    paymentMethod: 'Cash',
    provider: null,
    status: 'Pending',
    requestedAt: '2026-12-01T10:00:00Z',
    confirmedAt: null,
    processorReference: null,
    internalReceiptReference: null,
    failureReason: null,
    idempotencyKey: 'idem-1',
    ...overrides,
  }
}

test('C01-FE-01: Pending Cash with explicit operationType Collect is manual-confirm eligible', () => {
  assert.equal(isManualConfirmEligible(basePayment({ paymentMethod: 'Cash', operationType: 'Collect', status: 'Pending' })), true)
  assert.equal(isManualConfirmEligible(basePayment({ paymentMethod: 'GatewaySandbox', operationType: 'Collect', status: 'Pending' })), true)
})

test('C01-FE-02: Missing or non-Collect operationType is NEVER manual-confirm eligible', () => {
  assert.equal(isManualConfirmEligible(basePayment({ paymentMethod: 'Cash', operationType: null, status: 'Pending' })), false)
  assert.equal(isManualConfirmEligible(basePayment({ paymentMethod: 'Cash', operationType: 'Refund', status: 'Pending' })), false)
})

test('C01-FE-03: Provider-managed methods (Sepay, CreditCard, TokenizedCard) are NEVER manual-confirm eligible', () => {
  for (const method of ['Sepay', 'CreditCard', 'TokenizedCard']) {
    assert.equal(isProviderManagedMethod(method), true)
    assert.equal(isManualConfirmEligible(basePayment({ paymentMethod: method, operationType: 'Collect', status: 'Pending' })), false)
  }
  assert.equal(isProviderManagedMethod('Cash'), false)
  assert.equal(isProviderManagedMethod('GatewaySandbox'), false)
})

test('C01-FE-04: Already Confirmed or Failed Cash payment is NOT manual-confirm eligible', () => {
  assert.equal(isManualConfirmEligible(basePayment({ paymentMethod: 'Cash', status: 'Confirmed' })), false)
  assert.equal(isManualConfirmEligible(basePayment({ paymentMethod: 'Cash', status: 'Failed' })), false)
})
