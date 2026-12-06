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
export function financialMoney(value: number | null | undefined, currency: string | null | undefined) {
  if (value == null) return 'Chưa cập nhật'
  const code = currency?.trim().toUpperCase() ?? ''
  if (!/^[A-Z]{3}$/.test(code)) return 'Chưa xác định tiền tệ'
  return bookingMoney(value, code)
}
export function paymentState(paid: boolean | null | undefined) {
  return paid === true ? 'Đã thanh toán đủ' : paid === false ? 'Chưa thanh toán đủ' : 'Chưa cập nhật'
}

export type QuoteTaxFeeSource = {
  taxesAmount: number | null
  portFeesAmount: number | null
  taxesAndFeesAmount: number | null
}

export function buildQuoteTaxFeeRows(
  quote: QuoteTaxFeeSource,
  currency: string | null | undefined,
): { key: string; label: string; value: string }[] {
  const hasTax = quote.taxesAmount != null
  const hasPortFee = quote.portFeesAmount != null
  const hasAggregate = quote.taxesAndFeesAmount != null

  if (hasTax && hasPortFee) {
    return [
      { key: 'port-fees', label: 'Phí cảng', value: financialMoney(quote.portFeesAmount, currency) },
      { key: 'taxes', label: 'Thuế áp dụng', value: financialMoney(quote.taxesAmount, currency) },
    ]
  }
  if (!hasTax && !hasPortFee) {
    if (hasAggregate) {
      return [{ key: 'taxes-and-fees', label: 'Thuế và phí cảng', value: financialMoney(quote.taxesAndFeesAmount, currency) }]
    }
    return [{ key: 'taxes-and-fees-unavailable', label: 'Thuế và phí cảng', value: 'Chưa có chi tiết tách riêng' }]
  }
  if (hasAggregate) {
    return [
      { key: 'taxes-and-fees', label: 'Thuế và phí cảng', value: financialMoney(quote.taxesAndFeesAmount, currency) },
      {
        key: hasTax ? 'taxes-partial' : 'port-fees-partial',
        label: hasTax ? 'Trong đó thuế (phần chi tiết còn lại chưa tách riêng)' : 'Trong đó phí cảng (phần chi tiết còn lại chưa tách riêng)',
        value: financialMoney(hasTax ? quote.taxesAmount : quote.portFeesAmount, currency),
      },
    ]
  }
  return [
    { key: 'port-fees', label: 'Phí cảng', value: hasPortFee ? financialMoney(quote.portFeesAmount, currency) : 'Chưa cập nhật' },
    { key: 'taxes', label: 'Thuế áp dụng', value: hasTax ? financialMoney(quote.taxesAmount, currency) : 'Chưa cập nhật' },
  ]
}
