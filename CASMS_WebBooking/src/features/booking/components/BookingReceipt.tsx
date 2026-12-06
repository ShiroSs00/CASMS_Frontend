import { useState, type Ref } from 'react'
import { useSessionAccess } from '@/shared/auth'
import { Button, ButtonLink, Notice } from '@/shared/ui'
import type { BookingDetail } from '../api/real-booking-api'
import { BookingRecord } from '../pages/RealBookingPages'
import styles from './BookingParty.module.css'
import { collectibleBalance } from '../model/booking-financials'
import { isVerifiedBookingOwner } from '../model/booking-ownership'
import { useDeadlinePassed } from '@/shared/lib/use-deadline'

export function BookingReceipt({ booking, headingRef, onNew }: { booking: BookingDetail; headingRef: Ref<HTMLHeadingElement>; onNew: () => void }) {
  const [copied, setCopied] = useState('')
  const access = useSessionAccess()
  const isOwner = isVerifiedBookingOwner(access, booking.bookedByUserId)
  const isSignedInDifferentAccount = access.status === 'ready' && Boolean(access.userId) && !isOwner
  const holdExpired = useDeadlinePassed(booking.holdExpiresAt, booking.bookingStatus === 'Draft')
  const canPayVnd = booking.bookingStatus !== 'Cancelled' && !holdExpired
    && booking.currency === 'VND' && (collectibleBalance(booking) ?? 0) > 0

  return <div className={styles.flow}>
    <section className={styles.receiptHero} aria-label="Xác nhận tiếp nhận đặt chỗ">
      <div className={styles.receiptHeroTop}>
        <span className={styles.receiptCheck} aria-hidden="true">✓</span>
        <div>
          <h1 ref={headingRef} tabIndex={-1}>{booking.bookingStatus === 'Draft' && !holdExpired ? 'Đã tạo đặt chỗ — đang giữ phòng' : 'Đã tiếp nhận đặt chỗ'}</h1>
          <p>Lưu lại mã đặt chỗ bên dưới để tra cứu lịch trình, ký hợp đồng và theo dõi thanh toán.</p>
        </div>
      </div>

      <div className={styles.receiptCodeBox}>
        <div>
          <span className={styles.receiptCodeLabel}>Mã đặt chỗ của bạn</span>
          <p className={styles.receiptCodeValue}>{booking.bookingReference}</p>
        </div>
        <Button
          tone="secondary"
          autoWidth
          onClick={() => {
            void navigator.clipboard.writeText(booking.bookingReference).then(
              () => setCopied('Đã sao chép mã đặt chỗ.'),
              () => setCopied('Bạn có thể chọn và sao chép mã phía trên.'),
            )
          }}
        >
          Sao chép mã
        </Button>
      </div>
      {copied && <p role="status">{copied}</p>}

      <div className={styles.receiptActions}>
        {canPayVnd && isOwner && (
          <ButtonLink to={`/my-bookings/${booking.bookingId}`}>Thanh toán qua VietQR</ButtonLink>
        )}
        {canPayVnd && !isOwner && !isSignedInDifferentAccount && (
          <ButtonLink to={`/login?next=${encodeURIComponent(`/my-bookings/${booking.bookingId}`)}&reference=${encodeURIComponent(booking.bookingReference)}`}>Đăng nhập để thanh toán VietQR</ButtonLink>
        )}
        <ButtonLink tone="secondary" to={'/booking/lookup?reference=' + encodeURIComponent(booking.bookingReference)}>Tra cứu đặt chỗ</ButtonLink>
        <Button tone="secondary" autoWidth onClick={onNew}>Đặt thêm chuyến khác</Button>
      </div>
    </section>

    <BookingRecord
      booking={booking}
      paymentAction={
        canPayVnd && !isOwner ? (
          isSignedInDifferentAccount ? (
            <Notice title="Cần đăng nhập đúng tài khoản chủ đặt chỗ" tone="info">
              Phiên đăng nhập hiện tại chưa được xác minh là chủ sở hữu đặt chỗ này. Vui lòng đăng xuất và đăng nhập bằng
              tài khoản hành khách của đặt chỗ để thanh toán VietQR, hoặc sử dụng tra cứu đặt chỗ công khai.
            </Notice>
          ) : (
            <Notice title="Tiếp tục thanh toán qua VietQR" tone="info">
              Kiểm tra email người liên hệ để nhận thông tin đặt chỗ và hướng dẫn đăng nhập. Nếu đã có tài khoản, sử
              dụng thông tin đăng nhập hiện tại. Nếu chưa nhận được email, vui lòng liên hệ bộ phận hỗ trợ.
            </Notice>
          )
        ) : null
      }
    />
  </div>
}
