import { useCallback, useState } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Badge, Button, DataTable, Notice, Panel } from '@/shared/ui'
import type { BookingDetail } from '../api/real-booking-api'
import { canCustomerReadBookingInvoices, customerInvoiceApi } from '../api/invoice-api'
import { bookingMoney } from '../model/booking-presentation'
import { bookingWhen } from '../model/real-booking-view'
import styles from './LiveBooking.module.css'

const statusLabels: Record<string, string> = {
  Draft: 'Bản nháp',
  Issued: 'Đã phát hành',
  Superseded: 'Đã thay thế',
  Voided: 'Đã hủy hiệu lực',
}

const typeLabels: Record<string, string> = {
  BookingInvoice: 'Hóa đơn đặt chỗ',
  PreliminaryFolio: 'Bảng kê tạm tính',
  FinalStatement: 'Bảng quyết toán',
  AdjustmentStatement: 'Chứng từ điều chỉnh',
}

export function BookingInvoicesPanel({ booking }: { booking: BookingDetail }) {
  const access = useSessionAccess()
  const eligible = canCustomerReadBookingInvoices({
    status: access.status,
    userId: access.userId,
    roles: access.roles,
    hasPaymentRead: access.canDo('PAYMENT_READ'),
    bookedByUserId: booking.bookedByUserId,
  })
  const query = useReadQuery(
    `customer-booking-invoices:${access.userId ?? ''}:${booking.bookingId}:${eligible}`,
    useCallback(
      (signal: AbortSignal) => (eligible ? customerInvoiceApi.listForBooking(booking.bookingId, signal) : Promise.resolve(null)),
      [booking.bookingId, eligible],
    ),
  )
  const [expandedId, setExpandedId] = useState<string | null>(null)

  if (!eligible) return null
  if (query.error instanceof ApiError && (query.error.status === 403 || query.error.status === 404)) return null

  const items = query.data ?? []
  const inspected = items.find(item => item.invoiceId === expandedId) ?? null

  return (
    <Panel title="Hóa đơn và chứng từ">
      <p className={styles.helper}>
        Chứng từ tài chính của đặt chỗ được hệ thống ghi nhận theo từng phiên bản (chỉ đọc; không phải hóa đơn điện tử VAT doanh nghiệp).
      </p>
      {query.loading && <p role="status">Đang tải danh sách hóa đơn và chứng từ…</p>}
      {query.error && (
        <Notice title="Chưa tải được danh sách hóa đơn" tone="error">
          <Button tone="secondary" size="compact" autoWidth onClick={query.retry}>Thử lại</Button>
        </Notice>
      )}
      {query.data && (items.length > 0 ? (
        <DataTable
          label="Danh sách hóa đơn và chứng từ đặt chỗ"
          headers={['Số chứng từ', 'Loại chứng từ', 'Trạng thái', 'Tổng snapshot', 'Giá trị ròng', 'Ngày phát hành', 'Chi tiết']}
        >
          {items.map(inv => {
            const label = statusLabels[inv.status] ?? 'Chưa xác định'
            const tone = inv.status === 'Issued' ? 'success' : inv.status === 'Draft' ? 'warning' : 'neutral'
            return (
              <tr key={inv.invoiceId}>
                <td className={styles.monoCode}>
                  {inv.invoiceReference}
                  <small>Phiên bản {inv.versionNo}</small>
                </td>
                <td>{typeLabels[inv.documentType] ?? 'Chưa xác định'}</td>
                <td><Badge label={label} tone={tone} /></td>
                <td className={styles.numericCell}>{bookingMoney(inv.snapshotTotalAmount, inv.currency)}</td>
                <td className={styles.numericCell}>{bookingMoney(inv.snapshotNetAmountDue, inv.currency)}</td>
                <td>{bookingWhen(inv.issuedAt)}</td>
                <td>
                  <Button
                    tone="secondary"
                    size="compact"
                    autoWidth
                    aria-expanded={expandedId === inv.invoiceId}
                    onClick={() => setExpandedId(expandedId === inv.invoiceId ? null : inv.invoiceId)}
                  >
                    {expandedId === inv.invoiceId ? 'Đóng chi tiết' : 'Xem chứng từ'}
                  </Button>
                </td>
              </tr>
            )
          })}
        </DataTable>
      ) : (
        <p className={styles.helper}>Chưa có hóa đơn hoặc chứng từ tài chính nào được phát hành cho đặt chỗ này.</p>
      ))}
      {inspected && (
        <section aria-label={`Chi tiết ${inspected.invoiceReference}`}>
          <h3>
            {inspected.invoiceReference} · {typeLabels[inspected.documentType]} · Phiên bản {inspected.versionNo}
          </h3>
          {inspected.documentReference && (
            <p className={styles.helper}>Mã tham chiếu chứng từ: {inspected.documentReference}</p>
          )}
          {inspected.lines.length > 0 ? (
            <DataTable
              label="Khoản mục chứng từ"
              headers={['Nội dung', 'Số lượng', 'Trước thuế', 'Thuế', 'Thành tiền']}
            >
              {inspected.lines.map(line => (
                <tr key={line.invoiceLineId}>
                  <td>{line.descriptionSnapshot}</td>
                  <td className={styles.numericCell}>{line.quantitySnapshot}</td>
                  <td className={styles.numericCell}>{bookingMoney(line.baseAmountSnapshot, inspected.currency)}</td>
                  <td className={styles.numericCell}>{bookingMoney(line.taxAmountSnapshot, inspected.currency)}</td>
                  <td className={styles.numericCell}>{bookingMoney(line.totalAmountSnapshot, inspected.currency)}</td>
                </tr>
              ))}
            </DataTable>
          ) : (
            <p className={styles.helper}>Chứng từ chưa có chi tiết khoản mục.</p>
          )}
        </section>
      )}
    </Panel>
  )
}
