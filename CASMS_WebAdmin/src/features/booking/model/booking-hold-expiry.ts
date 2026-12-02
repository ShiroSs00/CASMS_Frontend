/**
 * Hold expiry helper aligned with Backend BookingPaymentBalanceHelper.isHoldExpired():
 * Draft booking is expired when holdExpiresAt != null && now >= holdExpiresAt.
 */
export function isBookingHoldExpired(
  bookingStatus: string | null | undefined,
  holdExpiresAt: string | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (bookingStatus !== 'Draft' || !holdExpiresAt) return false
  const parsed = Date.parse(holdExpiresAt)
  if (Number.isNaN(parsed)) return false
  return parsed <= nowMs
}
