import type { BookingDetail } from '../api/real-booking-api'
import { bookingMoney } from '../model/booking-presentation'
import { isBookingHoldExpired } from '../model/booking-hold-expiry'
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
  const holdExpired = isBookingHoldExpired(booking.bookingStatus, booking.holdExpiresAt)
  return <>{showContract && booking.bookingStatus === 'Draft' && booking.contractStatus !== 'Accepted' && !holdExpired && <Notice title="Chưa thể xác nhận đặt chỗ" tone="warning">Hợp đồng chưa được ghi nhận chấp nhận. Bộ phận được phân quyền cần đối chiếu bản ký và ghi nhận hợp đồng trước khi xác nhận đặt chỗ.</Notice>}
    
    <dl className={styles.summary}>
      {showContract && <div><dt>Hợp đồng</dt><dd><span className={styles.monoCode}>{booking.contractReference ?? 'Chưa có'}</span> {contractMeta ? <Badge label={contractMeta.label} tone={contractMeta.tone} /> : <Badge label={booking.contractStatus ?? 'Chưa xác định'} tone="neutral" />}</dd></div>}
      <div><dt>Hình thức thanh toán đã chọn</dt><dd>{({ FULL: 'Thanh toán một lần', DEPOSIT: 'Đặt cọc và thanh toán phần còn lại', STAGES: 'Thanh toán theo đợt' } as Record<string, string>)[booking.paymentPlan ?? ''] ?? 'Chưa xác định'}</dd></div>
    </dl>
    {!installments.length && <p className={styles.helper}>Chưa có lịch thanh toán. Liên hệ bộ phận đặt chỗ để được hỗ trợ.</p>}
    {installments.length > 0 && <ol className={styles.installments} aria-label="Các đợt thanh toán">
    {installments.map((item,index)=>{
      const cancelled = item.status === 'Cancelled' || booking.bookingStatus === 'Cancelled'
      const paidFlag = item.paid
      const isPaid = !cancelled && paidFlag === true
      const isUnpaid = !cancelled && paidFlag === false
      const isUnknown = !cancelled && paidFlag == null
      const expiredUnpaid = !cancelled && !isPaid && holdExpired
      const scheduleStateLabel = cancelled ? 'Đã hủy' : 'Theo lịch hợp đồng'
      const collectionBadge = cancelled
        ? { label: 'Đã hủy', tone: 'error' as const }
        : isPaid
          ? { label: 'Đã thanh toán', tone: 'success' as const }
          : expiredUnpaid
            ? { label: 'Hết hạn giữ chỗ', tone: 'error' as const }
            : isUnpaid
              ? { label: 'Chưa thanh toán', tone: 'warning' as const }
              : { label: 'Chưa xác minh trạng thái', tone: 'neutral' as const }
      const fallbackTitle = booking.paymentPlan === 'STAGES' && installments.length === 3
        ? ['Đợt 1: Đặt cọc giữ chỗ', 'Đợt 2: Thanh toán giữa kỳ', 'Đợt 3: Thanh toán phần còn lại'][index]
        : item.installmentType === 'FinalFare'
          ? (booking.paymentPlan === 'FULL' ? 'Thanh toán toàn bộ' : 'Đợt 2: Thanh toán phần còn lại')
          : 'Đợt 1: Đặt cọc giữ chỗ'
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
        <span className={styles.helper}>Phải thu</span>
        <strong className={styles.numericCell}>{bookingMoney(item.requiredAmount, item.currency)}</strong>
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
