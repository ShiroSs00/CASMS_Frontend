import { bookingMoney } from './booking-presentation'
import { isBookingHoldExpired } from './booking-hold-expiry'

export function collectibleBalance(booking: { bookingStatus?: string; collectibleOutstanding?: number | null; outstandingBalance?: number | null }): number | null {
  return booking.bookingStatus === 'Cancelled' ? 0 : (booking.collectibleOutstanding ?? booking.outstandingBalance ?? null)
}

export function bookingNextAction(booking: { bookingStatus: string; holdExpiresAt?: string | null; contractStatus?: string | null; fullyPaid?: boolean | null; collectibleOutstanding?: number | null; outstandingBalance?: number | null }, now = Date.now()): string {
  if (booking.bookingStatus === 'Cancelled' || isBookingHoldExpired(booking.bookingStatus, booking.holdExpiresAt, now)) return 'Xem chi tiết'
  if (booking.bookingStatus === 'Confirmed') return 'Quản lý chuyến đi'
  if (booking.fullyPaid === true && booking.contractStatus === 'Draft') return 'Chấp nhận hợp đồng'
  return (collectibleBalance(booking) ?? 0) > 0 ? 'Tiếp tục thanh toán' : 'Xem chi tiết'
}

export function financialAmount(value: unknown): number | null {
  if (value == null) return null
  // At 2^39, binary64 spacing exceeds the Backend NUMERIC(19,4) unit of 0.0001.
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value >= 2 ** 39) throw new Error('Thông tin thanh toán không hợp lệ.')
  return value
}
export function financialFlag(value: unknown): boolean | null {
  if (value == null) return null
  if (typeof value !== 'boolean') throw new Error('Trạng thái thanh toán không hợp lệ.')
  return value
}
export function financialMoney(value: number | null | undefined, currency: string) {
  return value == null ? 'Chưa cập nhật' : bookingMoney(value, currency)
}
export function paymentState(paid: boolean | null | undefined) {
  return paid === true ? 'Đã thanh toán đủ' : paid === false ? 'Chưa thanh toán đủ' : 'Chưa cập nhật'
}
