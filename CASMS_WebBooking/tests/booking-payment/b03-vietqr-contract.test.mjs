import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CheckoutOutcomeUncertainError,
  decodeCheckoutOrder,
  decodePaymentOptions,
  decodePaymentStatus,
  verifyCheckoutOrderIdentity,
  vietQrAttemptStorage,
} from '../../src/features/booking/api/sepay-payment-api.ts'

const BOOKING_ID = '11111111-2222-3333-4444-555555555555'
const OTHER_BOOKING_ID = '99999999-8888-7777-6666-555555555555'

function validOrder(overrides = {}) {
  return {
    paymentId: 'pay-1',
    bookingId: BOOKING_ID,
    bookingReference: 'BK-9001',
    paymentType: 'DEPOSIT',
    installmentId: 'inst-1',
    sequenceNo: 1,
    stageDescription: 'Đợt 1: Đặt cọc giữ chỗ',
    amountVnd: 1_650_000,
    paymentCurrency: 'VND',
    chargedAmount: 1_650_000,
    paymentChannel: 'VIETQR',
    bankName: 'MBBank',
    accountNumber: '0901452366',
    accountHolderName: 'CONG TY DU THUYEN CASMS',
    transferContent: 'CASMS BK9001D1',
    qrCodeUrl: 'https://qr.sepay.vn/img?acc=0901452366&bank=MBBank&amount=1650000&des=CASMS+BK9001D1',
    status: 'Pending',
    stale: false,
    ...overrides,
  }
}

function validOptions(overrides = {}) {
  return {
    bookingId: BOOKING_ID,
    bookingReference: 'BK-9001',
    bookingStatus: 'Draft',
    contractStatus: 'Accepted',
    holdExpiresAt: '2026-12-01T15:30:00Z',
    currency: 'VND',
    agreedFareAmountVnd: 5_500_000,
    totalPaidAmountVnd: 0,
    outstandingBalance: 5_500_000,
    outstandingBalanceVnd: 5_500_000,
    fullyPaid: false,
    vietQrEligible: true,
    configuredPaymentPlan: 'DEPOSIT',
    recommendedOption: {
      paymentType: 'DEPOSIT',
      installmentId: 'inst-1',
      sequenceNo: 1,
      label: 'Thanh toán đặt cọc',
      description: 'Đợt 1: Đặt cọc giữ chỗ',
      amount: 1_650_000,
      amountVnd: 1_650_000,
      currency: 'VND',
      dueAt: '2026-12-01T15:30:00Z',
    },
    activePendingOrder: null,
    fullPaymentOption: {
      available: true,
      amountVnd: 5_500_000,
      dueAt: '2026-12-20T09:00:00Z',
      description: 'Thanh toán toàn bộ',
    },
    ...overrides,
  }
}

test('B03-T01a: decodeCheckoutOrder rejects unknown paymentType instead of coercing to FULL', () => {
  assert.throws(() => decodeCheckoutOrder(validOrder({ paymentType: 'UNKNOWN_TYPE' })))
})

test('B03-T01b: decodeCheckoutOrder rejects missing/unknown status instead of coercing to Pending', () => {
  assert.throws(() => decodeCheckoutOrder(validOrder({ status: undefined })))
  assert.throws(() => decodeCheckoutOrder(validOrder({ status: 'MYSTERY_STATUS' })))
})

test('B03-T01c: decodeCheckoutOrder rejects missing paymentCurrency or paymentChannel', () => {
  assert.throws(() => decodeCheckoutOrder(validOrder({ paymentCurrency: undefined })))
  assert.throws(() => decodeCheckoutOrder(validOrder({ paymentChannel: undefined })))
})

test('B03-T01d: decodeCheckoutOrder rejects non-whole or non-positive VND amount', () => {
  assert.throws(() => decodeCheckoutOrder(validOrder({ amountVnd: 0 })))
  assert.throws(() => decodeCheckoutOrder(validOrder({ amountVnd: -5000 })))
  assert.throws(() => decodeCheckoutOrder(validOrder({ amountVnd: 1_650_000.5 })))
})

test('B03-T01e: decodePaymentStatus rejects arbitrary unknown status string and missing currency', () => {
  assert.throws(() =>
    decodePaymentStatus({
      paymentId: 'pay-1',
      bookingId: BOOKING_ID,
      status: 'NOT_A_REAL_STATUS',
      requestedAmount: 1_650_000,
      currency: 'VND',
    }),
  )
  assert.throws(() =>
    decodePaymentStatus({
      paymentId: 'pay-1',
      bookingId: BOOKING_ID,
      status: 'Pending',
      requestedAmount: 1_650_000,
      currency: undefined,
    }),
  )
})

test('B03-T01f: decodePaymentOptions rejects activePendingOrder belonging to another booking', () => {
  assert.throws(() =>
    decodePaymentOptions(
      validOptions({
        activePendingOrder: validOrder({ bookingId: OTHER_BOOKING_ID }),
      }),
      BOOKING_ID,
    ),
  )
})

test('B03-T02a: verifyCheckoutOrderIdentity rejects wrong bookingId, installment, or amount as uncertain outcome', () => {
  const order = decodeCheckoutOrder(validOrder())
  const baseReq = {
    bookingId: BOOKING_ID,
    paymentType: 'DEPOSIT',
    installmentId: 'inst-1',
    sequenceNo: 1,
    idempotencyKey: 'VQR-1',
    expectedAmountVnd: 1_650_000,
  }
  assert.equal(verifyCheckoutOrderIdentity(order, baseReq).paymentId, 'pay-1')
  assert.throws(
    () => verifyCheckoutOrderIdentity(order, { ...baseReq, bookingId: OTHER_BOOKING_ID }),
    CheckoutOutcomeUncertainError,
  )
  assert.throws(
    () => verifyCheckoutOrderIdentity(order, { ...baseReq, installmentId: 'inst-other' }),
    CheckoutOutcomeUncertainError,
  )
  assert.throws(
    () => verifyCheckoutOrderIdentity(order, { ...baseReq, expectedAmountVnd: 2_000_000 }),
    CheckoutOutcomeUncertainError,
  )
})

test('B03-T02b: decodePaymentStatus rejects status response for wrong paymentId or wrong bookingId', () => {
  const payload = {
    paymentId: 'pay-1',
    bookingId: BOOKING_ID,
    status: 'Confirmed',
    requestedAmount: 1_650_000,
    confirmedAmount: 1_650_000,
    currency: 'VND',
  }
  assert.equal(decodePaymentStatus(payload, 'pay-1', BOOKING_ID).status, 'Confirmed')
  assert.throws(() => decodePaymentStatus(payload, 'pay-OTHER', BOOKING_ID))
  assert.throws(() => decodePaymentStatus(payload, 'pay-1', OTHER_BOOKING_ID))
})

test('B03-T03/T04: vietQrAttemptStorage preserves expectedOutstandingBalance, scopes by user+booking, and handles unavailable storage', () => {
  const store = new Map()
  globalThis.sessionStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, v) },
    removeItem: k => { store.delete(k) },
  }
  const intent = {
    idempotencyKey: 'VQR-key-1',
    paymentType: 'DEPOSIT',
    installmentId: 'inst-1',
    sequenceNo: 1,
    expectedAmountVnd: 1_650_000,
    expectedOutstandingBalance: 5_500_000,
  }
  assert.equal(vietQrAttemptStorage.write('user-A', BOOKING_ID, intent), true)
  assert.deepEqual(vietQrAttemptStorage.read('user-A', BOOKING_ID), intent)
  assert.equal(vietQrAttemptStorage.read('user-B', BOOKING_ID), null)
  assert.equal(vietQrAttemptStorage.read('user-A', OTHER_BOOKING_ID), null)
  vietQrAttemptStorage.clear('user-A', BOOKING_ID)
  assert.equal(vietQrAttemptStorage.read('user-A', BOOKING_ID), null)

  // Storage unavailable
  globalThis.sessionStorage = {
    getItem: () => { throw new Error('SecurityError') },
    setItem: () => { throw new Error('QuotaExceededError') },
    removeItem: () => { throw new Error('SecurityError') },
  }
  assert.equal(vietQrAttemptStorage.write('user-A', BOOKING_ID, intent), false)
  assert.equal(vietQrAttemptStorage.read('user-A', BOOKING_ID), null)
})
