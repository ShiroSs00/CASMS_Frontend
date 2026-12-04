import { financialAmount } from './booking-financials'

export const paymentHistoryStatusLabels: Record<string, string> = {
  Pending: 'Chờ ghi nhận', Initiated: 'Đã khởi tạo', Authorized: 'Đã giữ tiền',
  Captured: 'Đã thu tiền', Confirmed: 'Đã thu tiền', Failed: 'Không thành công',
  Cancelled: 'Đã đóng yêu cầu', PartiallyRefunded: 'Đã hoàn một phần', Refunded: 'Đã hoàn tiền',
}
type HistoryRow = { paymentId: string; status: string; currency: string; requestedAmount: number | null; confirmedAmount: number | null; requestedAt: string | null }
export function decodePaymentHistory(value: unknown, bookingId: string): HistoryRow[] {
  if (!Array.isArray(value)) throw new Error('Chưa đọc được lịch sử giao dịch. Vui lòng thử lại.')
  const seen = new Set<string>()
  return value.map(raw => {
    const row = raw as Record<string, unknown>
    if (!row || row.bookingId !== bookingId || typeof row.paymentId !== 'string' || !row.paymentId
      || seen.has(row.paymentId) || typeof row.status !== 'string' || !paymentHistoryStatusLabels[row.status]
      || typeof row.currency !== 'string' || !/^[A-Z]{3}$/.test(row.currency)
      || (row.requestedAt != null && (typeof row.requestedAt !== 'string' || !Number.isFinite(Date.parse(row.requestedAt))))) {
      throw new Error('Lịch sử giao dịch chưa khớp đặt chỗ. Vui lòng tải lại để đối chiếu.')
    }
    seen.add(row.paymentId)
    return { paymentId: row.paymentId, status: row.status, currency: row.currency,
      requestedAmount: financialAmount(row.requestedAmount), confirmedAmount: financialAmount(row.confirmedAmount),
      requestedAt: typeof row.requestedAt === 'string' ? row.requestedAt : null }
  })
}
