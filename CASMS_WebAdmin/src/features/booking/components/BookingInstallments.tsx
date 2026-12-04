import type { BookingDetail } from '../api/real-booking-api'
import { bookingMoney } from '../model/booking-presentation'
import { useDeadlinePassed } from '@/shared/lib/use-deadline'
import { bookingWhen } from '../model/real-booking-view'
import styles from './LiveBooking.module.css'
import { Badge, Notice } from '@/shared/ui'

const contractStatusMap: Record<string, { label: string; tone: 'warning' | 'success' | 'error' | 'neutral' }> = {
  Draft: { label: 'Chưa ghi nhận đã ký', tone: 'warning' },
  Accepted: { label: 'Đã chấp nhận', tone: 'success' },
  Cancelled: { label: 'Đã hủy', tone: 'error' },
}

export function BookingInstallments({ booking, showContract = true }: { booking: BookingDetail; showContract?: boolean }) {
  const installments = [...booking.installments].sort((a,b)=>a.sequenceNo-b.sequenceNo)
  const contractMeta = booking.contractStatus ? contractStatusMap[booking.contractStatus] : undefined
  const holdExpired = useDeadlinePassed(booking.holdExpiresAt, booking.bookingStatus === 'Draft')
  return <>{showContract && booking.bookingStatus === 'Draft' && booking.contractStatus !== 'Accepted' && !holdExpired && <Notice title="Chưa thể xác nhận đặt chỗ" tone="warning">Hợp đồng chưa được ghi nhận chấp nhận. Bộ phận được phân quyền cần đối chiếu bản ký và ghi nhận hợp đồng trước khi xác nhận đặt chỗ.</Notice>}
    
    <dl className={styles.summary}>
      {showContract && <div><dt>Hợp đồng</dt><dd><span className={styles.monoCode}>{booking.contractReference ?? 'Chưa có'}</span> {contractMeta ? <Badge label={contractMeta.label} tone={contractMeta.tone} /> : <Badge label={booking.contractStatus ?? 'Chưa xác định'} tone="neutral" />}</dd></div>}
      <div><dt>Hình thức thanh toán đã chọn</dt><dd>{({ FULL: 'Thanh toán một lần', DEPOSIT: 'Đặt cọc và thanh toán phần còn lại', STAGES: 'Thanh toán theo đợt' } as Record<string, string>)[booking.paymentPlan ?? ''] ?? 'Chưa xác định'}</dd></div>
    </dl>
    {!installments.length && <p className={styles.helper}>Chưa có lịch thanh toán. Liên hệ bộ phận đặt chỗ để được hỗ trợ.</p>}
    {installments.length > 0 && <ol className={styles.installments} aria-label="Các đợt thanh toán">
    {installments.map(item=>{
      const cancelled = item.status === 'Cancelled' || booking.bookingStatus === 'Cancelled'
      const paidFlag = item.paid
      const isPaid = paidFlag === true || item.status === 'Paid'
      const partiallyPaid = !isPaid && (item.paidAmount ?? 0) > 0
      const isUnpaid = !cancelled && paidFlag === false
      const isUnknown = !cancelled && paidFlag == null
      const expiredUnpaid = !cancelled && !isPaid && holdExpired
      const scheduleStateLabel = booking.bookingStatus === 'Cancelled' ? 'Đơn đã hủy' : cancelled ? 'Đợt đã hủy' : 'Theo lịch hợp đồng'
      const collectionBadge = isPaid
        ? { label: 'Đã thanh toán', tone: 'success' as const }
        : partiallyPaid
          ? { label: 'Đã thanh toán một phần', tone: 'info' as const }
        : cancelled
          ? { label: 'Đã hủy', tone: 'neutral' as const }
          : expiredUnpaid
            ? { label: 'Hết hạn giữ chỗ', tone: 'error' as const }
            : isUnpaid
              ? { label: 'Chưa thanh toán', tone: 'warning' as const }
              : { label: 'Chưa xác minh trạng thái', tone: 'neutral' as const }
      const fallbackTitle = `Đợt ${item.sequenceNo} · ${item.installmentType === 'Deposit' ? 'Đặt cọc' : item.installmentType === 'FinalFare' ? 'Thanh toán phần còn lại' : 'Thanh toán theo hợp đồng'}`
      const formatOptionalMoney = (value: number | null | undefined) =>
        value == null ? 'Chưa cập nhật' : bookingMoney(value, item.currency)
      return <li key={item.installmentId ?? item.sequenceNo}>
      <span className={styles.installmentNumber} aria-hidden="true">{item.sequenceNo}</span>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div className={styles.installmentHead}>
          <span className={styles.helper}>Đợt {item.sequenceNo} · {scheduleStateLabel}</span>
          <Badge label={collectionBadge.label} tone={collectionBadge.tone} />
        </div>
        <h3>{item.description ?? fallbackTitle}</h3>
        <span className={styles.helper}>{cancelled ? 'Giá trị đợt thanh toán' : 'Phải thu'}</span>
        <strong>{bookingMoney(item.requiredAmount, item.currency)}</strong>
        <p className={styles.helper}>
          Đã thu: <strong>{formatOptionalMoney(item.paidAmount)}</strong> · Còn lại:{' '}
          <strong>{formatOptionalMoney(item.outstandingAmount)}</strong>
        </p>
        {!isPaid && !cancelled && (
          <p>
            Hạn thanh toán: {bookingWhen(item.dueAt)}
            {expiredUnpaid ? ' (Đã hết hạn giữ chỗ)' : isUnknown ? ' · Chưa xác minh trạng thái thu' : ''}
          </p>
        )}
      </div>
    </li>})}
  </ol>}</>
}
