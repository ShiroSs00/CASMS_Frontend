/**
 * Hold expiry & QR order expiry helpers aligned with Backend BookingPaymentBalanceHelper.isHoldExpired():
 * Draft booking is expired when holdExpiresAt != null && now >= holdExpiresAt.
 */
export const HOLD_EXPIRED_CUSTOMER_COPY =
  'Thời hạn giữ chỗ đã kết thúc. Nếu bạn đã chuyển khoản, vui lòng kiểm tra trạng thái giao dịch hoặc liên hệ bộ phận hỗ trợ trước khi thực hiện thanh toán mới.'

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

export function isQrOrderExpired(
  expiresAt: string | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!expiresAt) return false
  const parsed = Date.parse(expiresAt)
  if (Number.isNaN(parsed)) return false
  return parsed <= nowMs
}
