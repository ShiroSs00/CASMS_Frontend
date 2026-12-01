import test from 'node:test'
import assert from 'node:assert/strict'
import {
  HOLD_EXPIRED_CUSTOMER_COPY,
  isBookingHoldExpired,
  isQrOrderExpired,
} from '../src/features/booking/model/booking-hold-expiry.ts'

test('MF3-B01: Draft booking is expired at exact boundary now == holdExpiresAt and after', () => {
  const deadline = '2026-12-01T14:30:00Z'
  const deadlineMs = Date.parse(deadline)
  assert.equal(isBookingHoldExpired('Draft', deadline, deadlineMs - 1), false)
  assert.equal(isBookingHoldExpired('Draft', deadline, deadlineMs), true)
  assert.equal(isBookingHoldExpired('Draft', deadline, deadlineMs + 60_000), true)
})

test('MF3-B01: Confirmed or Cancelled booking is never treated as Draft hold expired', () => {
  const past = '2026-12-01T10:00:00Z'
  const now = Date.parse('2026-12-01T14:30:00Z')
  assert.equal(isBookingHoldExpired('Confirmed', past, now), false)
  assert.equal(isBookingHoldExpired('Cancelled', past, now), false)
  assert.equal(isBookingHoldExpired('Draft', null, now), false)
})

test('MF3-B01: QR order expiry treats exact boundary now == expiresAt as expired', () => {
  const expiresAt = '2026-12-01T14:15:00Z'
  const expiresMs = Date.parse(expiresAt)
  assert.equal(isQrOrderExpired(expiresAt, expiresMs - 1000), false)
  assert.equal(isQrOrderExpired(expiresAt, expiresMs), true)
  assert.equal(isQrOrderExpired(expiresAt, expiresMs + 1000), true)
  assert.equal(isQrOrderExpired(null, expiresMs), false)
})

test('MF3-B01: Customer hold-expired microcopy matches required text', () => {
  assert.equal(
    HOLD_EXPIRED_CUSTOMER_COPY,
    'Thời hạn giữ chỗ đã kết thúc. Nếu bạn đã chuyển khoản, vui lòng kiểm tra trạng thái giao dịch hoặc liên hệ bộ phận hỗ trợ trước khi thực hiện thanh toán mới.',
  )
})
