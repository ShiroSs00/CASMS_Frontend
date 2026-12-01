import test from 'node:test'
import assert from 'node:assert/strict'
import {
  decodeRefundList,
  decodeRefundRecord,
  decodeRefundTotals,
  evaluateRefundRecovery,
  hashRefundText,
} from '../src/features/booking/api/refund-api.ts'

const validRefund = {
  refundId: '11111111-1111-1111-1111-111111111111',
  originalPaymentId: '22222222-2222-2222-2222-222222222222',
  refundReason: 'Hoàn tiền hủy đặt chỗ',
  requestedAmount: 5000000,
  approvedAmount: 4000000,
  currency: 'VND',
  requestedAt: '2026-12-01T10:00:00Z',
  approvedByUserId: '33333333-3333-3333-3333-333333333333',
  approvedAt: '2026-12-01T11:00:00Z',
  completedAt: '2026-12-01T12:00:00Z',
  processorOrReceiptReference: 'BANK-REF-001',
  adjustmentInvoiceId: '44444444-4444-4444-4444-444444444444',
  status: 'Completed',
  idempotencyKey: 'CANCEL_CASE:aaa:bbb',
  lines: [],
}

test('E02 FE contract: valid RefundResponse decodes all fields cleanly', () => {
  const decoded = decodeRefundRecord(validRefund)
  assert.equal(decoded.refundId, validRefund.refundId)
  assert.equal(decoded.originalPaymentId, validRefund.originalPaymentId)
  assert.equal(decoded.approvedAmount, 4000000)
  assert.equal(decoded.processorOrReceiptReference, 'BANK-REF-001')
  assert.equal(decoded.adjustmentInvoiceId, validRefund.adjustmentInvoiceId)
})

test('E02 FE contract: malformed refund status, amounts, timestamps, or duplicate list rejected', () => {
  assert.throws(() => decodeRefundRecord({ ...validRefund, status: 'UNKNOWN' }))
  assert.throws(() => decodeRefundRecord({ ...validRefund, refundId: '' }))
  assert.throws(() => decodeRefundRecord({ ...validRefund, originalPaymentId: '' }))
  assert.throws(() => decodeRefundRecord({ ...validRefund, requestedAmount: 0 }))
  assert.throws(() => decodeRefundRecord({ ...validRefund, approvedAmount: -100 }))
  assert.throws(() => decodeRefundRecord({ ...validRefund, requestedAt: 'bad-date' }))
  assert.throws(() => decodeRefundList([validRefund, validRefund]))
  assert.throws(() => decodeRefundTotals([{ currency: 'VND', status: 'Completed', count: -1, requestedAmount: 0, approvedAmount: 0 }]))
})

test('E02 FE recovery: lost completion response verifies exact receipt reference and flags conflicts', () => {
  const decoded = decodeRefundRecord(validRefund)
  const matched = evaluateRefundRecovery({ action: 'complete', receiptRef: 'BANK-REF-001' }, decoded)
  assert.equal(matched.kind, 'matched')

  // Different receipt recorded by another Finance session -> conflict, never matched!
  const conflict = evaluateRefundRecovery({ action: 'complete', receiptRef: 'BANK-REF-OTHER' }, decoded)
  assert.equal(conflict.kind, 'conflict')

  // Legacy action-only storage record -> reviewed conflict (does not fabricate evidence)
  const legacy = evaluateRefundRecovery({ action: 'complete', legacyActionOnly: true }, decoded)
  assert.equal(legacy.kind, 'conflict')

  // Approval recovery: exact amount vs different amount
  const approvedRec = decodeRefundRecord({ ...validRefund, status: 'Approved', completedAt: null, processorOrReceiptReference: null })
  assert.equal(evaluateRefundRecovery({ action: 'approve', approvedAmount: '4000000' }, approvedRec).kind, 'matched')
  assert.equal(evaluateRefundRecovery({ action: 'approve', approvedAmount: '3500000' }, approvedRec).kind, 'conflict')

  // Rejection recovery: matching reasonHash vs different reason
  const rejectedRec = decodeRefundRecord({ ...validRefund, status: 'Rejected', rejectionReason: 'Ngoài thời hạn hoàn' })
  assert.equal(evaluateRefundRecovery({ action: 'reject', reasonHash: hashRefundText('Ngoài thời hạn hoàn') }, rejectedRec).kind, 'matched')
  assert.equal(evaluateRefundRecovery({ action: 'reject', reasonHash: hashRefundText('Lý do khác') }, rejectedRec).kind, 'conflict')
})
