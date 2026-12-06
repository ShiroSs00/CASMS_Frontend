import { useCallback, useState, type ReactNode } from 'react'
import { Badge, Button, DataTable, Empty, Notice, Panel, RecordFacts } from '@/shared/ui'
import { useSessionAccess } from '@/shared/auth'
import type { BookingDetail } from '../api/real-booking-api'
import { getContractHtml } from '../api/contract-document-api'
import { ContractDocumentViewer } from './ContractDocumentViewer'
import { bookingRoomEvidence } from '../model/cabin-only-booking'
import { bookingMoney, cabinTypeName } from '../model/booking-presentation'
import { useDeadlinePassed } from '@/shared/lib/use-deadline'
import { bookingBirthDate, bookingContractStatus, bookingNationalityName, bookingStatusName, bookingWhen } from '../model/real-booking-view'
import { BookingInstallments } from './BookingInstallments'
import styles from './BookingAgent.module.css'

export function BookingStatusBadge({ status }: { status: BookingDetail['bookingStatus'] }) {
  return <Badge label={bookingStatusName[status]} tone={status === 'Confirmed' ? 'success' : status === 'Cancelled' ? 'neutral' : 'warning'} />
}

export function BookingPaymentFacts({ booking }: { booking: BookingDetail }) {
  const money = (amount?: number | null) => amount == null ? 'Chưa cung cấp' : bookingMoney(amount, booking.currency)
  const collectible = booking.collectibleOutstanding ?? booking.outstandingBalance
  const balanceClass = booking.bookingStatus === 'Cancelled'
    ? undefined
    : collectible != null
      ? (collectible > 0 ? styles.balanceDue : styles.balanceSettled)
      : undefined
  return <dl className={styles.financialSummary} aria-label="Số tiền theo đặt chỗ">
    <div><dt>Tổng giá trị đặt chỗ</dt><dd>{money(booking.agreedFareAmount)}</dd></div>
    {booking.grossCollectedAmount != null && (
      <div><dt>Tổng tiền đã thu</dt><dd>{money(booking.grossCollectedAmount)}</dd></div>
    )}
    {booking.completedRefundAmount != null && booking.completedRefundAmount > 0 && (
      <div><dt>Đã hoàn tiền</dt><dd>{money(booking.completedRefundAmount)}</dd></div>
    )}
    <div><dt>{booking.completedRefundAmount != null && booking.completedRefundAmount > 0 ? 'Thực thu sau hoàn' : 'Đã thanh toán'}</dt><dd>{money(booking.totalPaidAmount)}</dd></div>
    <div><dt>{booking.bookingStatus === 'Cancelled' ? 'Còn phải thu (đã hủy)' : 'Số tiền còn được phép thu'}</dt><dd className={balanceClass}>{booking.bookingStatus === 'Cancelled' ? money(0) : money(collectible)}</dd></div>
    <div><dt>{booking.paymentPlan === 'FULL' ? 'Số tiền cần tất toán' : 'Đặt cọc yêu cầu'}</dt><dd>{money(booking.requiredDepositAmount)}</dd></div>
  </dl>
}

export function BookingRecord({ booking, contractAction, summaryInHeader = false }:
  { booking: BookingDetail; contractAction?: ReactNode; summaryInHeader?: boolean }) {
  const access = useSessionAccess()
  const [contractViewerOpen, setContractViewerOpen] = useState(false)
  const canReadContract = access.status === 'ready' && access.canDo('BOOKING_READ')
  const loadContract = useCallback(
    (signal: AbortSignal) => getContractHtml(booking.bookingId, signal),
    [booking.bookingId],
  )
  const holdExpired = useDeadlinePassed(booking.holdExpiresAt, booking.bookingStatus === 'Draft')
  const rooms = bookingRoomEvidence(booking)
  return <div className={styles.sections}>
    <Panel title="Thông tin chuyến">
      <RecordFacts entries={[
        ...(!summaryInHeader ? [
          ['Mã đặt chỗ', booking.bookingReference],
          ['Trạng thái', <BookingStatusBadge status={booking.bookingStatus} />],
          ['Chuyến khởi hành', booking.cruiseName],
        ] as const : []),
        ['Mã chuyến', booking.cruiseCode ?? 'Chưa cung cấp'],
        ['Tàu', booking.shipName ?? 'Chưa cung cấp'],
        ['Khởi hành', bookingWhen(booking.departureDatetime)],
        ['Kết thúc', bookingWhen(booking.returnDatetime)],
        ...(booking.bookingStatus === 'Draft' && booking.holdExpiresAt ? [['Hạn giữ chỗ', `${bookingWhen(String(booking.holdExpiresAt))}${holdExpired ? ' (Đã hết hạn)' : ''}`]] as const : []),
      ]} />
      {booking.cancellationReason && (
        <p>
          Lý do hủy:{' '}
          {booking.cancellationReason === 'HOLD_EXPIRED'
            ? 'Hết thời hạn giữ chỗ trước khi hoàn tất điều kiện xác nhận (HOLD_EXPIRED)'
            : booking.cancellationReason}
        </p>
      )}
    </Panel>
    <Panel title="Hành khách và cabin" className={styles.table}>
      {rooms.mode === 'cabin-only' && <div className={styles.registerResults}>
        <p>Bán phòng độc lập</p>
        <dl>{rooms.groups.map(room => <div key={room.groupKey}>
          <dt>Phòng {room.members[0].cabinNumber ?? 'chưa rõ số'} · {cabinTypeName(room.cabinType)} · {room.members.length} khách</dt>
          <dd>{room.members.map(person => person.fullName).join(', ')}</dd>
        </div>)}</dl>
      </div>}
      {rooms.mode === 'unverified' && <Notice title="Chưa xác minh được phương án đặt chỗ">Bảng dưới hiển thị phân phòng thực tế. Hồ sơ chưa cung cấp bằng chứng để xác minh loại đặt chỗ và nhóm phòng.</Notice>}
      {booking.passengers.length ? <DataTable label="Hành khách đặt chỗ" headers={['Hành khách', 'Ngày sinh / Quốc tịch', 'Liên hệ', 'Cabin', 'Gói đã chọn', 'Trạng thái']}>
        {booking.passengers.map(person => <tr key={person.bookingPassengerId}>
          <th scope="row">{person.fullName}{booking.representativeBookingPassengerId === person.bookingPassengerId && <small className={styles.helper}>Người đại diện đặt chỗ</small>}</th>
          <td>{bookingBirthDate(person.dateOfBirth)}<br />{bookingNationalityName(person.nationality)}</td>
          <td>{person.email ?? 'Chưa cung cấp'}<br />{person.phoneNumber ?? 'Chưa cung cấp'}</td>
          <td>{person.cabinNumber ?? (person.cabinSelectionMode === 'CATEGORY_HOLD' ? 'Giữ chỗ theo hạng' : 'Chưa phân cabin')}</td>
          <td>{person.selectedFare?.templateName ?? person.tourPackageName ?? (rooms.mode === 'cabin-only' ? 'Phòng độc lập V3' : rooms.mode === 'unverified' ? '—' : 'Chưa chọn gói')}</td>
          <td><Badge label={person.participationStatus === 'Active' ? 'Tham gia' : 'Đã hủy'} tone={person.participationStatus === 'Active' ? 'success' : 'neutral'} /></td>
        </tr>)}
      </DataTable> : <Empty title="Chưa có thông tin hành khách" />}
    </Panel>
    <Panel id={summaryInHeader ? 'booking-contract' : undefined} title="Hợp đồng">
      <RecordFacts entries={[
        ['Trạng thái hợp đồng', <Badge label={bookingContractStatus(booking.contractStatus)} tone={booking.contractStatus === 'Accepted' || booking.contractStatus === 'Signed' ? 'success' : booking.contractStatus === 'Cancelled' || booking.contractStatus === 'Voided' ? 'neutral' : 'warning'} />],
        ['Mã hợp đồng', booking.contractReference ?? 'Chưa cung cấp'],
        ['Mã hồ sơ bản ký', booking.contractDocumentReference ?? 'Chưa cung cấp'],
        ['Ghi nhận bản ký lúc', bookingWhen(booking.contractAcceptedAt)],
      ]} />
      {booking.contractSigningInstructions && <p>{booking.contractSigningInstructions}</p>}
      {canReadContract && (
        <div className={styles.actions}>
          <Button tone="secondary" size="compact" autoWidth onClick={() => setContractViewerOpen(true)}>
            Xem &amp; in hợp đồng
          </Button>
        </div>
      )}
      <ContractDocumentViewer
        open={contractViewerOpen}
        scopeKey={`admin-record:${access.userId ?? ''}:${booking.bookingId}`}
        bookingReference={booking.bookingReference}
        contractStatus={booking.contractStatus}
        contractDocumentReference={booking.contractDocumentReference}
        loadHtml={loadContract}
        onClose={() => setContractViewerOpen(false)}
      />
      {contractAction}
    </Panel>
    <Panel id={summaryInHeader ? 'booking-payment' : undefined} title="Thanh toán">
      <BookingPaymentFacts booking={booking} />
      {holdExpired && (
        (booking.totalPaidAmount ?? 0) > 0 ? (
          <Notice title="Đặt chỗ nháp đã hết hạn giữ chỗ nhưng đã có khoản thanh toán" tone="warning">
            Giữ chỗ đã quá hạn sau khi ghi nhận thanh toán nhưng chưa hoàn tất xác nhận. Cần bộ phận Tài chính đối soát; không xác nhận thủ công hoặc thu thêm trên đặt chỗ đã hết hạn.
          </Notice>
        ) : (
          <Notice title="Đã hết hạn giữ chỗ" tone="error">
            Đặt chỗ nháp đã quá hạn giữ chỗ và không thể thu tiền hoặc xác nhận mới.
          </Notice>
        )
      )}
      {!holdExpired && booking.finalPaymentDueAt && booking.bookingStatus !== 'Cancelled' && (booking.outstandingBalance == null || booking.outstandingBalance > 0) && (
        <p>Hạn thanh toán phần còn lại: {bookingWhen(booking.finalPaymentDueAt)}</p>
      )}
      <BookingInstallments booking={booking} showContract={false} />
    </Panel>
  </div>
}
