import { useCallback, useState, type ReactNode } from 'react'
import { BookingInstallments } from './BookingInstallments'
import { UsdReference } from './UsdReference'
import { Badge, Button, DataTable, Notice, Panel } from '@/shared/ui'
import { useSessionAccess } from '@/shared/auth'
import type { BookingDetail } from '../api/real-booking-api'
import {
  getContractHtml,
  getGuestContractHtml,
  type GuestContractLookupProof,
} from '../api/contract-document-api'
import { ContractDocumentViewer } from './ContractDocumentViewer'
import { bookingMoney } from '../model/booking-presentation'
import { collectibleBalance, financialMoney, paymentState } from '../model/booking-financials'
import { isVerifiedBookingOwner } from '../model/booking-ownership'
import { BookingPaymentHistory } from './BookingPaymentHistory'
import { useDeadlinePassed } from '@/shared/lib/use-deadline'
import { bookingBirthDate, bookingNationalityName, bookingStatusName, bookingWhen, bookingPlanName } from '../model/real-booking-view'
import styles from './LiveBooking.module.css'

export function PublicBookingRecord({
  booking,
  showPassengerDetails = false,
  paymentAction,
  guestContractProof,
}: {
  booking: BookingDetail
  showPassengerDetails?: boolean
  paymentAction?: ReactNode
  guestContractProof?: GuestContractLookupProof | null
}) {
  const access = useSessionAccess()
  const [viewerOpen, setViewerOpen] = useState(false)
  const canReadAuthenticatedContract = isVerifiedBookingOwner(access, booking.bookedByUserId) && access.canDo('BOOKING_READ')
  const hasGuestProof = Boolean(
    guestContractProof?.reference.trim()
    && (guestContractProof.email?.trim() || guestContractProof.phoneNumber?.trim()),
  )
  const canViewContract = canReadAuthenticatedContract || hasGuestProof
  const loadContractHtml = useCallback(
    (signal: AbortSignal) => {
      if (canReadAuthenticatedContract) {
        return getContractHtml(booking.bookingId, signal)
      }
      if (guestContractProof) {
        return getGuestContractHtml(guestContractProof, signal)
      }
      return Promise.reject(new Error('Vui lòng xác thực lại thông tin tra cứu đặt chỗ để xem hợp đồng.'))
    },
    [booking.bookingId, canReadAuthenticatedContract, guestContractProof],
  )
  const viewerScopeKey = canReadAuthenticatedContract
    ? `auth:${access.userId ?? ''}:${booking.bookingId}`
    : `guest:${booking.bookingId}:${booking.bookingReference}:${hasGuestProof ? 'ok' : 'none'}`
  const holdExpired = useDeadlinePassed(booking.holdExpiresAt, booking.bookingStatus === 'Draft')
  const remaining = collectibleBalance(booking)
  const isElectronicContract = Boolean(
    booking.contractStatus === 'Accepted'
    && booking.contractDocumentReference?.startsWith('E-CONTRACT-'),
  )
  const contract = booking.contractStatus === 'Accepted'
    ? (isElectronicContract
        ? 'Đã chấp thuận hợp đồng điện tử'
        : booking.contractDocumentReference
          ? 'Đã chấp thuận (đối chiếu bản cứng)'
          : 'Đã chấp thuận')
    : booking.contractStatus
      ? ({ Draft: 'Bản nháp', Cancelled: 'Đã hủy' } as Record<string, string>)[booking.contractStatus] ?? 'Đang cập nhật'
      : 'Chưa có trạng thái'
  const plan = bookingPlanName(booking.paymentPlan)
  const isHoldExpiredCancel = booking.bookingStatus === 'Cancelled' && booking.cancellationReason === 'HOLD_EXPIRED'
  const cancellationReason = isHoldExpiredCancel
    ? 'Hết thời hạn giữ chỗ trước khi hoàn tất đủ điều kiện xác nhận (bao gồm chấp thuận hợp đồng).'
    : booking.cancellationReason
  const depositCoveredWaitingContract =
    booking.bookingStatus === 'Draft'
    && !holdExpired
    && booking.contractStatus !== 'Accepted'
    && booking.totalPaidAmount != null
    && booking.requiredDepositAmount > 0
    && booking.totalPaidAmount >= booking.requiredDepositAmount

  return (
    <div className={styles.publicRecord}>
      {booking.bookingStatus === 'Draft' && !holdExpired && (
        <Notice title="Đặt chỗ đang chờ xác nhận" tone="info">
          {depositCoveredWaitingContract
            ? 'OceVie đã tiếp nhận đủ khoản cọc yêu cầu. Bước tiếp theo: chấp nhận hợp đồng điện tử trực tuyến bên dưới (hoặc ký bản cứng) để đặt chỗ chuyển sang Đã xác nhận.'
            : 'Đặt chỗ sẽ được xác nhận tự động khi OceVie nhận đủ khoản thanh toán yêu cầu và bạn đã chấp nhận hợp đồng điện tử.'}
        </Notice>
      )}
      {booking.bookingStatus === 'Confirmed' && (
        <Notice title="Đặt chỗ đã được xác nhận" tone="success">
          {showPassengerDetails
            ? 'Đặt chỗ của bạn đã được xác nhận. Bạn có thể theo dõi lịch thanh toán, hợp đồng và thực hiện check-in trực tuyến ngay trên trang này.'
            : 'Bạn có thể nhận email xác nhận kèm thông tin truy cập tài khoản. Nếu chưa nhận được email, vui lòng liên hệ hỗ trợ.'}
          {remaining != null && remaining > 0 && (
            <> Đặt chỗ vẫn còn số tiền cần thanh toán {bookingMoney(remaining, booking.currency)} theo lịch bên dưới.</>
          )}
        </Notice>
      )}
      <Panel title="Trạng thái đặt chỗ">
        <div className={styles.sectionHeading}>
          <h3>{booking.cruiseName}</h3>
          <Badge
            label={bookingStatusName[booking.bookingStatus]}
            tone={booking.bookingStatus === 'Confirmed' ? 'success' : booking.bookingStatus === 'Cancelled' ? 'neutral' : 'warning'}
          />
        </div>
        <dl className={styles.recordFacts}>
          <div>
            <dt>Mã đặt chỗ</dt>
            <dd>{booking.bookingReference}</dd>
          </div>
          <div>
            <dt>Thời gian · giờ Việt Nam</dt>
            <dd>
              {bookingWhen(booking.departureDatetime)} → {bookingWhen(booking.returnDatetime)}
            </dd>
          </div>
          <div>
            <dt>Hợp đồng</dt>
            <dd>
              {booking.contractReference ?? 'Chưa có'} · {contract}
            </dd>
          </div>
          {canViewContract && (
            <div>
              <dt>Tài liệu hợp đồng</dt>
              <dd>
                <Button tone="secondary" size="compact" autoWidth onClick={() => setViewerOpen(true)}>
                  Xem &amp; in hợp đồng
                </Button>
              </dd>
            </div>
          )}
          <div>
            <dt>Kế hoạch thanh toán</dt>
            <dd>{plan}</dd>
          </div>
          {booking.bookingStatus === 'Draft' && booking.holdExpiresAt && (
            <div>
              <dt>Hạn giữ chỗ</dt>
              <dd>{bookingWhen(booking.holdExpiresAt)}</dd>
            </div>
          )}
        </dl>
        {cancellationReason && <p>Lý do hủy: {cancellationReason}</p>}
        {isHoldExpiredCancel && (
          <Notice title="Đặt chỗ đã hết thời hạn giữ chỗ" tone="warning">
            <p>
              Đặt chỗ này đã hết hạn trước khi hoàn tất đủ điều kiện xác nhận và không thể mở lại.
              {(booking.completedRefundAmount ?? 0) > 0
                ? ' Khoản thanh toán đã ghi nhận được bảo toàn trong lịch sử tài chính và đã có giao dịch hoàn tiền hoàn tất.'
                : (booking.grossCollectedAmount ?? booking.totalPaidAmount ?? 0) > 0
                  ? ' Khoản thanh toán đã ghi nhận được bảo toàn và chuyển bộ phận tài chính xem xét theo quy trình hoàn tiền.'
                  : ' Bạn có thể tạo đặt chỗ mới theo quy trình thông thường.'}
            </p>
          </Notice>
        )}
      </Panel>
      <ContractDocumentViewer
        open={viewerOpen}
        scopeKey={viewerScopeKey}
        bookingReference={booking.bookingReference}
        contractStatus={booking.contractStatus}
        contractDocumentReference={booking.contractDocumentReference}
        loadHtml={loadContractHtml}
        onClose={() => setViewerOpen(false)}
      />
      <Panel title="Thanh toán">
        <dl className={`${styles.recordFacts} ${styles.financialFacts}`}>
          <div>
            <dt>Tổng tiền đặt chỗ</dt>
            <dd>{bookingMoney(booking.agreedFareAmount, booking.currency)}</dd>
          </div>
          <div>
            <dt>{(booking.completedRefundAmount ?? 0) > 0 ? 'Thực thu sau hoàn' : 'Đã thanh toán'}</dt>
            <dd>{financialMoney(booking.totalPaidAmount, booking.currency)}</dd>
          </div>
          <div>
            <dt>Còn cần thanh toán</dt>
            <dd>{financialMoney(remaining, booking.currency)}</dd>
          </div>
          <div>
            <dt>Trạng thái thanh toán</dt>
            <dd>{booking.bookingStatus === 'Cancelled' ? 'Đã dừng thu tiền' : holdExpired ? 'Đã hết hạn giữ chỗ' : paymentState(booking.fullyPaid)}</dd>
          </div>
          {booking.installments.length === 0 && booking.finalPaymentDueAt && (
            <div>
              <dt>Hạn thanh toán cuối</dt>
              <dd>{bookingWhen(booking.finalPaymentDueAt)}</dd>
            </div>
          )}
        </dl>
        {(booking.bookingStatus === 'Cancelled' || (booking.completedRefundAmount ?? 0) > 0) && <dl className={`${styles.recordFacts} ${styles.financialFacts}`}>
          <div><dt>Tổng tiền đã thu</dt><dd>{financialMoney(booking.grossCollectedAmount, booking.currency)}</dd></div>
          <div><dt>Đã hoàn tiền</dt><dd>{financialMoney(booking.completedRefundAmount, booking.currency)}</dd></div>
        </dl>}
        {paymentAction}
        {booking.bookingStatus !== 'Cancelled' && !holdExpired && remaining != null && remaining > 0 && (
          <UsdReference amount={remaining} currency={booking.currency} />
        )}
        {booking.bookingStatus === 'Cancelled' && (
          <p>Đặt chỗ đã hủy. Số dư hiển thị không phải yêu cầu thanh toán hoặc xác nhận hoàn tiền.</p>
        )}
        <BookingInstallments booking={booking} />
        {booking.bookingStatus !== 'Cancelled' && !holdExpired && booking.contractSigningInstructions && booking.contractStatus !== 'Accepted' && (
          <div className={styles.selection}>
            <strong>Hướng dẫn hợp đồng</strong>
            <p>{booking.contractSigningInstructions}</p>
          </div>
        )}
      </Panel>
      <BookingPaymentHistory bookingId={booking.bookingId} bookedByUserId={booking.bookedByUserId} />
      <Panel title="Hành khách & phòng">
        <DataTable label="Hành khách đặt chỗ" headers={['Hành khách', 'Phòng', 'Gói đã chọn', 'Trạng thái']}>
          {booking.passengers.map(person => (
            <tr key={person.bookingPassengerId}>
              <td>{person.fullName}</td>
              <td>{person.cabinNumber ?? 'Chưa gán phòng'}</td>
              <td>{person.purchasedFare?.fare.templateName ?? person.selectedFare?.templateName ?? person.tourPackageName ?? '—'}</td>
              <td>{person.participationStatus === 'Active' ? 'Đang tham gia' : 'Đã hủy'}</td>
            </tr>
          ))}
        </DataTable>
      </Panel>
      {showPassengerDetails && (
        <Panel title="Thông tin hành khách đã ghi nhận">
          {booking.passengers.map(person => (
            <section key={person.bookingPassengerId}>
              <h3>{person.fullName}</h3>
              <dl className={styles.recordFacts}>
                <div>
                  <dt>Ngày sinh</dt>
                  <dd>{bookingBirthDate(person.dateOfBirth)}</dd>
                </div>
                <div>
                  <dt>Quốc tịch</dt>
                  <dd>{bookingNationalityName(person.nationality)}</dd>
                </div>
                <div>
                  <dt>Email</dt>
                  <dd>{person.email ?? 'Chưa cung cấp'}</dd>
                </div>
                <div>
                  <dt>Số điện thoại</dt>
                  <dd>{person.phoneNumber ?? 'Chưa cung cấp'}</dd>
                </div>
              </dl>
            </section>
          ))}
        </Panel>
      )}
    </div>
  )
}
