import { useCallback, useRef, useState, type FormEvent } from 'react'
import { useSessionAccess } from '@/shared/auth'
import { Button, Field, Modal, Notice } from '@/shared/ui'
import { realBookingApi, type BookingDetail } from '../api/real-booking-api'
import { getContractHtml } from '../api/contract-document-api'
import { ContractDocumentViewer } from './ContractDocumentViewer'
import { isBookingHoldExpired } from '../model/booking-hold-expiry'
import { bookingMutationFailure } from '../model/booking-mutation'
import styles from './BookingAgent.module.css'

export function BookingContractAcceptance({
  booking,
  onChanged,
  onRefresh,
}: {
  booking: BookingDetail
  onChanged: () => void
  onRefresh: () => void
}) {
  const access = useSessionAccess()
  return (
    <BookingContractAcceptanceContent
      key={`${access.userId ?? ''}:${booking.bookingId}`}
      booking={booking}
      onChanged={onChanged}
      onRefresh={onRefresh}
    />
  )
}

function BookingContractAcceptanceContent({
  booking,
  onChanged,
  onRefresh,
}: {
  booking: BookingDetail
  onChanged: () => void
  onRefresh: () => void
}) {
  const access = useSessionAccess()
  const lock = useRef(false)
  const [reference, setReference] = useState('')
  const [intentRef, setIntentRef] = useState<string | null>(null)
  const [review, setReview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [unknown, setUnknown] = useState(false)
  const [fieldError, setFieldError] = useState('')
  const [viewerOpen, setViewerOpen] = useState(false)
  const canReadContract = access.status === 'ready' && access.canDo('BOOKING_READ')
  const loadContract = useCallback(
    (signal: AbortSignal) => getContractHtml(booking.bookingId, signal),
    [booking.bookingId],
  )

  const holdExpired = isBookingHoldExpired(booking.bookingStatus, booking.holdExpiresAt)
  const allowed =
    access.canDo('BOOKING_CONTRACT_MANAGE')
    && booking.bookingStatus === 'Draft'
    && booking.contractStatus === 'Draft'
    && !holdExpired

  // Reconcile lost-response outcome after refresh when server already committed Accepted
  if (intentRef && booking.contractStatus === 'Accepted') {
    const matched = booking.contractDocumentReference === intentRef
    return (
      <Notice
        title={matched ? 'Đã đối chiếu hợp đồng được ghi nhận' : 'Hợp đồng đã được ghi nhận với mã hồ sơ khác'}
        tone={matched ? 'success' : 'warning'}
      >
        {matched
          ? `Hồ sơ bản ký ${intentRef} đã được hệ thống lưu thành công.`
          : `Yêu cầu trước gửi mã ${intentRef}, nhưng hệ thống đang lưu mã ${booking.contractDocumentReference ?? 'chưa xác định'}. Không gửi ghi đè; kiểm tra lịch sử xử lý.`}
      </Notice>
    )
  }

  async function save() {
    const trimmed = reference.trim()
    if (!allowed || lock.current || unknown || !trimmed || trimmed.length > 255) return
    lock.current = true
    setBusy(true)
    setError('')
    setIntentRef(trimmed)
    try {
      const saved = await realBookingApi.acceptContract(booking.bookingId, trimmed)
      if (saved.contractDocumentReference && saved.contractDocumentReference !== trimmed) {
        setError(
          `Hệ thống trả về mã hồ sơ ${saved.contractDocumentReference} khác với mã đã gửi (${trimmed}). Vui lòng tải lại để đối chiếu.`,
        )
        setUnknown(true)
        return
      }
      setReview(false)
      onChanged()
    } catch (reason) {
      const failure = bookingMutationFailure(reason)
      setError(failure.message)
      setUnknown(failure.uncertain)
      if (!failure.uncertain) setIntentRef(null)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  function requestReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || unknown) return
    if (!reference.trim() || reference.trim().length > 255) {
      setFieldError('Nhập mã hồ sơ bản ký từ 1 đến 255 ký tự.')
      event.currentTarget.querySelector('input')?.focus()
      return
    }
    setError('')
    setReview(true)
  }

  if (!allowed) return null

  return (
    <div className={styles.contractAction}>
      <p>Đối chiếu chữ ký và mã đặt chỗ trên hợp đồng trước khi ghi nhận bản ký.</p>
      {canReadContract && (
        <div className={styles.actions}>
          <Button type="button" tone="secondary" size="compact" autoWidth disabled={busy} onClick={() => setViewerOpen(true)}>
            Xem &amp; in hợp đồng của đặt chỗ này
          </Button>
        </div>
      )}
      <ContractDocumentViewer
        open={viewerOpen}
        scopeKey={`admin-accept:${access.userId ?? ''}:${booking.bookingId}`}
        bookingReference={booking.bookingReference}
        contractStatus={booking.contractStatus}
        contractDocumentReference={booking.contractDocumentReference}
        loadHtml={loadContract}
        onClose={() => setViewerOpen(false)}
      />
      <form noValidate onSubmit={requestReview}>
        <Field
          htmlFor="booking-contract-document"
          label="Mã hồ sơ bản ký *"
          hint="Chỉ lưu mã tham chiếu hồ sơ. Tối đa 255 ký tự."
          error={fieldError}
        >
          <input
            id="booking-contract-document"
            required
            maxLength={255}
            value={reference}
            disabled={busy || unknown}
            onChange={event => {
              setReference(event.target.value)
              setFieldError('')
            }}
          />
        </Field>
        <Button type="submit" autoWidth tone="secondary" disabled={busy || unknown}>
          Kiểm tra và ghi nhận bản ký
        </Button>
      </form>
      {unknown && (
        <Notice title="Cần kiểm tra kết quả" tone="warning">
          Chưa nhận được phản hồi rõ ràng cho mã hồ sơ <strong>{intentRef ?? reference.trim()}</strong>. Tải lại hồ sơ
          để đối chiếu trạng thái hợp đồng; không nhập mã khác để gửi lại.{' '}
          <Button tone="text" onClick={onRefresh}>
            Tải lại hồ sơ
          </Button>
        </Notice>
      )}
      {review && (
        <Modal
          title="Xác nhận hợp đồng đã ký"
          busy={busy}
          onClose={() => setReview(false)}
          footer={
            <>
              <Button tone="secondary" disabled={busy} onClick={() => setReview(false)}>
                Quay lại
              </Button>
              <Button busy={busy} disabled={unknown} onClick={() => void save()}>
                Xác nhận đã đối chiếu bản ký
              </Button>
            </>
          }
        >
          <p>
            Đặt chỗ: <strong>{booking.bookingReference}</strong>
          </p>
          <p>
            Hồ sơ bản ký: <strong>{reference.trim()}</strong>
          </p>
          <p>Chỉ xác nhận khi hồ sơ này là bản ký đã đối chiếu của đúng đặt chỗ.</p>
          {error && (
            <Notice title="Chưa ghi nhận được hợp đồng" tone="error">
              {error}
            </Notice>
          )}
        </Modal>
      )}
    </div>
  )
}
