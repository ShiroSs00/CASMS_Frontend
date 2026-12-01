import test from 'node:test'
import assert from 'node:assert/strict'
import {
  decodePayment,
  decodeSepayTransaction,
  isManualConfirmEligible,
  summarizeConfirmedCollectionsByCurrency,
} from '../src/features/booking/api/payment-api.ts'
import { apiPermissionRequirement, hasPermissions } from '../src/shared/auth/permission-policy.ts'
import { paymentSourceLabel } from '../src/features/booking/model/experience-copy.ts'

const BOOKING_ID = '11111111-2222-3333-4444-555555555555'

test('FE-03 / PAY-09: decodes Cash, GatewaySandbox and Sepay payments accurately and restricts manual confirm strictly to manual eligible rows', () => {
  const cashPending = decodePayment({
    paymentId: 'p-cash',
    bookingId: BOOKING_ID,
    operationType: 'Collect',
    paymentMethod: 'Cash',
    requestedAmount: 3000000,
    confirmedAmount: null,
    currency: 'VND',
    status: 'Pending',
  }, BOOKING_ID)

  const sandboxPending = decodePayment({
    paymentId: 'p-sandbox',
    bookingId: BOOKING_ID,
    operationType: 'Collect',
    paymentMethod: 'GatewaySandbox',
    requestedAmount: 3000000,
    confirmedAmount: null,
    currency: 'VND',
    status: 'Pending',
  }, BOOKING_ID)

  const sepayPending = decodePayment({
    paymentId: 'p-sepay-pending',
    bookingId: BOOKING_ID,
    operationType: 'Collect',
    paymentMethod: 'Sepay',
    provider: 'SEPAY_VIETQR',
    requestedAmount: 3000000,
    confirmedAmount: null,
    currency: 'VND',
    status: 'Pending',
    internalReceiptReference: 'CASMS BK8801S1',
  }, BOOKING_ID)

  const sepayConfirmed = decodePayment({
    paymentId: 'p-sepay-ok',
    bookingId: BOOKING_ID,
    operationType: 'Collect',
    paymentMethod: 'Sepay',
    provider: 'SEPAY_VIETQR',
    requestedAmount: 3000000,
    confirmedAmount: 3000000,
    currency: 'VND',
    status: 'Confirmed',
    internalReceiptReference: 'CASMS BK8801S1',
    processorReference: 'SEPAY-92704',
  }, BOOKING_ID)

  const refundConfirmed = decodePayment({
    paymentId: 'p-refund',
    bookingId: BOOKING_ID,
    operationType: 'Refund',
    paymentMethod: 'Cash',
    requestedAmount: 500000,
    confirmedAmount: 500000,
    currency: 'VND',
    status: 'Confirmed',
  }, BOOKING_ID)

  const usdConfirmed = decodePayment({
    paymentId: 'p-usd',
    bookingId: BOOKING_ID,
    operationType: 'Collect',
    paymentMethod: 'Cash',
    requestedAmount: 100,
    confirmedAmount: 100,
    currency: 'USD',
    status: 'Confirmed',
  }, BOOKING_ID)

  assert.equal(isManualConfirmEligible(cashPending), true)
  assert.equal(isManualConfirmEligible(sandboxPending), true)
  assert.equal(isManualConfirmEligible(sepayPending), false)
  assert.equal(isManualConfirmEligible(sepayConfirmed), false)
  assert.equal(isManualConfirmEligible(refundConfirmed), false)

  assert.equal(paymentSourceLabel(sepayConfirmed), 'VietQR (SePay)')
  assert.equal(paymentSourceLabel(cashPending), 'Tiền mặt tại quầy')

  const totals = summarizeConfirmedCollectionsByCurrency([
    cashPending,
    sepayPending,
    sepayConfirmed,
    refundConfirmed,
    usdConfirmed,
  ])
  assert.deepEqual(totals, { VND: 3000000, USD: 100 })
})

test('FE-04: decodes SePay reconciliation exceptions and enforces Finance permissions', () => {
  const tx = decodeSepayTransaction({
    id: 'tx-1',
    sepayId: 991002,
    gateway: 'MBBank',
    accountNumber: '0901452366',
    transferType: 'in',
    transferAmount: 3500000,
    currency: 'VND',
    expectedAmount: 3000000,
    varianceAmount: 500000,
    content: 'CASMS BK8801S1',
    referenceCode: 'FT263240001',
    bookingId: BOOKING_ID,
    bookingReference: 'BK-8801',
    bookingStatus: 'Draft',
    status: 'AMOUNT_MISMATCH',
    exceptionCode: 'OVERPAID',
    exceptionReason: 'Số tiền thực nhận cao hơn lệnh thu.',
    reconciliationStatus: 'PENDING_REVIEW',
    retryCount: 0,
    createdAt: '2026-11-20T03:00:00Z',
    auditHistory: [
      {
        id: 'aud-1',
        action: 'MARKED_EXCEPTION',
        actorUsername: 'SYSTEM_SEPAY_WEBHOOK',
        reason: '[OVERPAID] Dư 500,000 VND',
        createdAt: '2026-11-20T03:00:01Z',
      },
    ],
  })

  assert.equal(tx.varianceAmount, 500000)
  assert.equal(tx.reconciliationStatus, 'PENDING_REVIEW')
  assert.equal(tx.auditHistory?.length, 1)

  const financeAccess = { status: 'ready', roles: ['FINANCE_OFFICER'], permissions: ['PAYMENT_REPORT', 'PAYMENT_PROCESS'] }
  const agentAccess = { status: 'ready', roles: ['BOOKING_AGENT'], permissions: ['BOOKING_READ', 'BOOKING_CONTRACT_MANAGE'] }
  const passengerAccess = { status: 'ready', roles: ['PASSENGER'], permissions: ['PAYMENT_READ', 'BOOKING_READ'] }

  assert.equal(hasPermissions(financeAccess, apiPermissionRequirement('/payment/sepay/reconciliation', 'GET')), true)
  assert.equal(hasPermissions(financeAccess, apiPermissionRequirement('/payment/sepay/reconciliation/tx-1/resolve', 'POST')), true)
  assert.equal(hasPermissions(agentAccess, apiPermissionRequirement('/payment/sepay/reconciliation', 'GET')), false)
  assert.equal(hasPermissions(passengerAccess, apiPermissionRequirement('/payment/sepay/reconciliation', 'GET')), false)
})
