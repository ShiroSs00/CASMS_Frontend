import { useCallback } from 'react'
import { apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Badge, Button, DataTable, Notice, Panel } from '@/shared/ui'
import { financialMoney } from '../model/booking-financials'
import { isVerifiedBookingOwner } from '../model/booking-ownership'
import { bookingWhen } from '../model/real-booking-view'
import { decodePaymentHistory, paymentHistoryStatusLabels as states } from '../model/payment-history'
import styles from './BookingPaymentHistory.module.css'

export function BookingPaymentHistory({
  bookingId,
  bookedByUserId,
}: {
  bookingId: string
  bookedByUserId?: string | null
}) {
  const access = useSessionAccess()
  const allowed = isVerifiedBookingOwner(access, bookedByUserId)
    && access.permissions.some(p => p === 'PAYMENT_READ' || p === 'PAYMENT_REPORT')
  const query = useReadQuery(`customer-payment-history:${access.userId}:${bookingId}:${allowed}`,
    useCallback(async signal => allowed
      ? decodePaymentHistory(await apiRequest<unknown>(`/payment/booking/${encodeURIComponent(bookingId)}`, { signal }), bookingId)
      : null, [allowed, bookingId]))
  if (!allowed) return null
  return <Panel title="Lịch sử giao dịch">
    <p>Các giao dịch đã ghi nhận được giữ lại cả khi đặt chỗ đã hủy. Yêu cầu hoàn tiền được xử lý riêng theo kết quả xét duyệt.</p>
    <Button tone="secondary" autoWidth disabled={query.loading} onClick={query.retry}>Cập nhật lịch sử</Button>
    {query.loading && <p role="status">Đang tải lịch sử giao dịch…</p>}
    {query.error && <Notice title="Chưa tải được lịch sử giao dịch" tone="warning">
      Không thể đối chiếu các giao dịch lúc này. Các khoản tiền đã ghi nhận vẫn được giữ nguyên.
      <Button tone="secondary" autoWidth onClick={query.retry}>Tải lại lịch sử</Button>
    </Notice>}
    {!query.loading && !query.error && query.data?.length === 0 && <p>Chưa có giao dịch được ghi nhận cho đặt chỗ này.</p>}
    {Boolean(query.data?.length) && <><div className={styles.desktop}><DataTable label="Lịch sử giao dịch của đặt chỗ" headers={['Thời gian', 'Số tiền yêu cầu', 'Số tiền đã ghi nhận', 'Trạng thái']}>
      {query.data?.map(row => <tr key={row.paymentId}>
        <td>{bookingWhen(row.requestedAt)}</td>
        <td>{financialMoney(row.requestedAmount, row.currency)}</td>
        <td>{financialMoney(row.confirmedAmount, row.currency)}</td>
        <td><Badge label={states[row.status]} tone={['Confirmed', 'Captured'].includes(row.status) ? 'success' : row.status === 'Failed' ? 'error' : 'neutral'}/></td>
      </tr>)}
    </DataTable></div>
    <ul className={styles.mobile} aria-label="Lịch sử giao dịch của đặt chỗ">
      {query.data?.map(row => <li key={row.paymentId}>
        <div className={styles.heading}><strong>{bookingWhen(row.requestedAt)}</strong><Badge label={states[row.status]} tone={['Confirmed', 'Captured'].includes(row.status) ? 'success' : 'neutral'}/></div>
        <dl><div><dt>Số tiền yêu cầu</dt><dd>{financialMoney(row.requestedAmount, row.currency)}</dd></div>
          <div><dt>Số tiền đã ghi nhận</dt><dd>{financialMoney(row.confirmedAmount, row.currency)}</dd></div></dl>
      </li>)}
    </ul></>}
  </Panel>
}
