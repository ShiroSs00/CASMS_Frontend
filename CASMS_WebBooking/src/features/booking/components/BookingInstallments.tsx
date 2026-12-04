import { Badge } from '@/shared/ui'
import type { BookingDetail } from '../api/real-booking-api'
import { bookingMoney } from '../model/booking-presentation'
import { collectibleBalance, financialMoney, paymentState } from '../model/booking-financials'
import { useDeadlinePassed } from '@/shared/lib/use-deadline'
import { bookingWhen } from '../model/real-booking-view'
import styles from './LiveBooking.module.css'

export function BookingInstallments({ booking }: { booking: BookingDetail }) {
  const installments = [...booking.installments].sort((a, b) => a.sequenceNo - b.sequenceNo)
  const total = booking.agreedFareAmount
  const paidKnown = booking.totalPaidAmount != null
  const remainingKnown = collectibleBalance(booking) != null
  const paid = paidKnown ? Math.max(0, booking.totalPaidAmount as number) : null
  const remaining = remainingKnown ? Math.max(0, collectibleBalance(booking) as number) : null
  const pct = total > 0 && paid != null ? Math.min(100, Math.round((paid / total) * 100)) : null
  const isBookingCancelled = booking.bookingStatus === 'Cancelled'
  const holdExpired = useDeadlinePassed(booking.holdExpiresAt, booking.bookingStatus === 'Draft')
  const firstUnpaidSeq = installments.find(i => i.status !== 'Cancelled' && i.paid === false)?.sequenceNo ?? null

  return (
    <div className={styles.installmentWrap}>
      {!isBookingCancelled && <div className={styles.paymentProgressCard} role="region" aria-label="Tiến độ thanh toán đặt chỗ">
        <div className={styles.paymentProgressHead}>
          <div>
            <span className={styles.helper}>Tiến độ thanh toán</span>
            <strong>{financialMoney(paid, booking.currency)} / {financialMoney(total, booking.currency)}</strong>
          </div>
          <Badge
            label={
              isBookingCancelled
                ? 'Đặt chỗ đã hủy'
                : holdExpired
                  ? 'Hết hạn giữ chỗ'
                  : remaining == null
                    ? 'Chưa cập nhật số dư'
                    : remaining === 0
                      ? 'Đã thanh toán đủ'
                      : `Còn lại ${financialMoney(remaining, booking.currency)}`
            }
            tone={isBookingCancelled ? 'neutral' : holdExpired ? 'error' : remaining === 0 ? 'success' : 'info'}
          />
        </div>
        <div className={styles.paymentProgressTrack} aria-hidden="true">
          <div className={styles.paymentProgressFill} style={{ width: `${pct ?? 0}%` }} />
        </div>
        <p className={styles.helper}>
          {isBookingCancelled
            ? 'Đặt chỗ này đã hủy. Các đợt thanh toán chưa thu không còn hiệu lực.'
            : holdExpired
              ? `Thời hạn giữ chỗ đã kết thúc lúc ${bookingWhen(booking.holdExpiresAt)}. Không thực hiện thanh toán mới theo lịch giữ chỗ này; nếu đã chuyển khoản, hãy kiểm tra trạng thái giao dịch hoặc liên hệ hỗ trợ.`
              : pct == null
                ? 'Trạng thái thanh toán đang được cập nhật từ máy chủ.'
                : <>Đã hoàn thành <strong>{pct}%</strong> tổng giá trị đặt chỗ
                    {booking.holdExpiresAt && (remaining == null || remaining > 0) ? ` · Hạn giữ chỗ: ${bookingWhen(booking.holdExpiresAt)}` : ''}</>}
        </p>
      </div>}

      <h3>Lịch thanh toán từng đợt ({installments.length} đợt)</h3>
      {!installments.length && <p>Chưa có lịch thanh toán. Liên hệ bộ phận đặt chỗ để được hỗ trợ.</p>}
      <ol className={styles.installmentTimeline} aria-label="Các đợt thanh toán">
        {installments.map(item => {
          const isPaid = item.paid === true || item.status === 'Paid'
          const partiallyPaid = !isPaid && (item.paidAmount ?? 0) > 0
          const isUnpaid = item.paid === false
          const isUnknown = item.paid == null
          const isCancelled = item.status === 'Cancelled' || isBookingCancelled
          const isExpiredUnpaid = holdExpired && !isPaid && !isCancelled
          const isNextDue = isUnpaid && !isCancelled && !isExpiredUnpaid && item.sequenceNo === firstUnpaidSeq
          const title = item.description?.trim() || `Đợt ${item.sequenceNo} · ${item.installmentType === 'Deposit' ? 'Đặt cọc' : item.installmentType === 'FinalFare' ? 'Thanh toán phần còn lại' : 'Thanh toán theo hợp đồng'}`
          return (
            <li
              key={item.sequenceNo}
              className={`${styles.installmentRow} ${isPaid ? styles.installmentRowPaid : isNextDue ? styles.installmentRowDue : ''}`}
            >
              <div className={styles.installmentRail} aria-hidden="true">
                <span className={styles.installmentNode}>{isPaid ? '✓' : item.sequenceNo}</span>
              </div>
              <div className={styles.installmentCard}>
                <div className={styles.installmentCardHead}>
                  <div>
                    <p className={styles.helper}>
                      Đợt {item.sequenceNo} · {isBookingCancelled ? 'Đơn đã hủy' : isCancelled ? 'Đợt đã hủy' : 'Theo lịch hợp đồng'}
                    </p>
                    <h4>{title}</h4>
                  </div>
                  <Badge
                    label={
                      isPaid
                        ? 'Đã thanh toán'
                        : partiallyPaid
                          ? 'Đã thanh toán một phần'
                        : isCancelled
                          ? 'Đã hủy'
                          : isExpiredUnpaid
                            ? 'Hết hạn giữ chỗ'
                            : isUnknown
                              ? 'Chưa xác minh trạng thái'
                              : isNextDue
                                ? 'Cần thanh toán'
                                : 'Chưa thanh toán'
                    }
                    tone={
                      isPaid
                        ? 'success'
                        : partiallyPaid
                          ? 'info'
                        : isCancelled
                          ? 'neutral'
                          : isExpiredUnpaid
                            ? 'error'
                            : isUnknown
                              ? 'neutral'
                              : isNextDue
                                ? 'warning'
                                : 'info'
                    }
                  />
                </div>
                <div className={styles.installmentCardGrid}>
                  <div>
                    <span className={styles.helper}>Số tiền đợt này</span>
                    <strong className={styles.installmentAmountMain}>{bookingMoney(item.requiredAmount, item.currency)}</strong>
                  </div>
                  <div>
                    <span className={styles.helper}>Hạn thanh toán (Giờ VN)</span>
                    <strong>{bookingWhen(item.dueAt)}</strong>
                  </div>
                  <div>
                    <span className={styles.helper}>Đã thanh toán / Còn lại</span>
                    <strong>
                      {financialMoney(item.paidAmount, item.currency)} / {financialMoney(item.outstandingAmount, item.currency)}
                    </strong>
                  </div>
                </div>
                {!isPaid && !isCancelled && (
                  <p className={styles.helper}>
                    {isExpiredUnpaid
                      ? 'Hạn giữ chỗ đã kết thúc — không thực hiện thanh toán mới cho đợt này.'
                      : isUnknown
                        ? 'Chưa xác minh trạng thái thanh toán của đợt này từ máy chủ.'
                        : paymentState(item.paid)}
                  </p>
                )}
              </div>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
