import test from 'node:test'
import assert from 'node:assert/strict'
import { isBookingHoldExpired } from '../src/features/booking/model/booking-hold-expiry.ts'

test('MF3-B01 Admin: Draft booking hold expiry matches exact boundary now >= holdExpiresAt', () => {
  const deadline = '2026-12-01T14:30:00Z'
  const deadlineMs = Date.parse(deadline)
  assert.equal(isBookingHoldExpired('Draft', deadline, deadlineMs - 1), false)
  assert.equal(isBookingHoldExpired('Draft', deadline, deadlineMs), true)
  assert.equal(isBookingHoldExpired('Draft', deadline, deadlineMs + 120_000), true)
  assert.equal(isBookingHoldExpired('Confirmed', deadline, deadlineMs + 120_000), false)
  assert.equal(isBookingHoldExpired('Cancelled', deadline, deadlineMs + 120_000), false)
})
