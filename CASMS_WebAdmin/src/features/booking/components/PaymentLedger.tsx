import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Badge, Button, DataTable, Field, Modal, Notice, Panel } from '@/shared/ui'
import { BookingReadState } from './RealBookingUI'
import { bookingMoney } from '../model/booking-presentation'
import { isBookingHoldExpired } from '../model/booking-hold-expiry'
import { bookingWhen } from '../model/real-booking-view'
import styles from './LiveBooking.module.css'
import {
  isManualConfirmEligible,
  isProviderManagedMethod,
  paymentApi,
  summarizeConfirmedCollectionsByCurrency,
  type Payment,
} from '../api/payment-api'
import { paymentConfirmation, paymentIntent } from '../model/payment-intent'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { paymentSourceLabel, paymentStatusLabels } from '../model/experience-copy'

const paymentStatusTone: Record<Payment['status'], 'warning' | 'success' | 'error' | 'info' | 'neutral'> = {
  Initiated: 'neutral',
  Pending: 'warning',
  Authorized: 'info',
  Captured: 'info',
  Confirmed: 'success',
  Failed: 'error',
  Cancelled: 'neutral',
  PartiallyRefunded: 'warning',
  Refunded: 'neutral',
}

const CONFLICT_ERROR_CODES = new Set([
  'CONFIRMED_AMOUNT_EXCEEDS_OUTSTANDING',
  'OUTSTANDING_BALANCE_EXCEEDED',
  'PAYMENT_BALANCE_CHANGED',
  'PAYMENT_NOT_PENDING',
  'PAYMENT_ALREADY_CONFIRMED',
  'PAYMENT_BOOKING_CHANGED',
  'BOOKING_CANCELLED',
  'BOOKING_HOLD_EXPIRED',
  'BOOKING_ALREADY_PAID',
])

function isBalanceOrLifecycleConflict(reason: unknown): boolean {
  if (!(reason instanceof ApiError)) return false
  return reason.status === 409 || (reason.code != null && CONFLICT_ERROR_CODES.has(reason.code))
}

function formatFailureReason(reason: string | null | undefined): string | null {
  if (!reason) return null
  if (reason === 'SUPERSEDED_BALANCE_CHANGED') return 'Đã thay thế do số dư đặt chỗ thay đổi'
  if (reason === 'SUPERSEDED_OPTION_CHANGED') return 'Đã thay thế khi khách đổi khoản thanh toán'
  return reason
}

export function PaymentLedger({
  bookingId,
  currency,
  bookingStatus,
  holdExpiresAt,
  bookingTotalPaid,
  bookingOutstanding,
  onChanged,
}: {
  bookingId: string
  currency: string
  bookingStatus?: string | null
  holdExpiresAt?: string | null
  bookingTotalPaid?: number | null
  bookingOutstanding?: number | null
  onChanged: () => void
}) {
  const access = useSessionAccess()
  return (
    <PaymentLedgerContent
      key={access.userId + ':' + bookingId}
      bookingId={bookingId}
      currency={currency}
      bookingStatus={bookingStatus}
      holdExpiresAt={holdExpiresAt}
      bookingTotalPaid={bookingTotalPaid}
      bookingOutstanding={bookingOutstanding}
      onChanged={onChanged}
    />
  )
}

function PaymentLedgerContent({
  bookingId,
  currency,
  bookingStatus,
  holdExpiresAt,
  bookingTotalPaid,
  bookingOutstanding,
  onChanged,
}: {
  bookingId: string
  currency: string
  bookingStatus?: string | null
  holdExpiresAt?: string | null
  bookingTotalPaid?: number | null
  bookingOutstanding?: number | null
  onChanged: () => void
}) {
  const access = useSessionAccess()
  const canRead = access.canDo('PAYMENT_READ') || access.canDo('PAYMENT_REPORT')
  const canWrite = access.canDo('PAYMENT_PROCESS')
  const query = useReadQuery(
    `payments:${access.userId}:${bookingId}:${canRead}`,
    useCallback(signal => (canRead ? paymentApi.list(bookingId, signal) : Promise.resolve([])), [canRead, bookingId]),
  )
  const [intent] = useState(() =>
    paymentIntent(access.userId ?? '', bookingId, {
      getItem: key => sessionStorage.getItem(key),
      setItem: (key, value) => sessionStorage.setItem(key, value),
    }),
  )
  const [amount, setAmount] = useState(() => (intent.record ? String(intent.record.payload.requestedAmount) : ''))
  const [method, setMethod] = useState(() => intent.record?.payload.paymentMethod ?? 'Cash')
  const [reference, setReference] = useState('')
  const [pending, setPending] = useState<Payment | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)
  const [confirmation] = useState(() =>
    paymentConfirmation(access.userId ?? '', bookingId, {
      getItem: key => sessionStorage.getItem(key),
      setItem: (key, value) => sessionStorage.setItem(key, value),
    }),
  )
  const [confirmUnknown, setConfirmUnknown] = useState(() => Boolean(confirmation.pending) || confirmation.storageError)
  const confirmReadback =
    confirmUnknown && !query.loading && !query.error && confirmation.pending
      ? confirmation.classifyReadback(query.data)
      : 'unknown'
  const canReconcileMatched = confirmReadback === 'matched'
  const confirmEvidenceConflicted = confirmReadback === 'conflicted'
  const confirmNotCommitted = confirmReadback === 'not_committed'
  const [holdClock, setHoldClock] = useState(Date.now)
  useEffect(() => {
    if (bookingStatus !== 'Draft' || !holdExpiresAt) return
    const target = Date.parse(holdExpiresAt)
    if (!Number.isFinite(target)) return
    const remaining = target - Date.now()
    const timer = setTimeout(() => setHoldClock(Date.now()), Math.max(0, remaining + 50))
    return () => clearTimeout(timer)
  }, [bookingStatus, holdExpiresAt])
  const holdExpired = isBookingHoldExpired(bookingStatus, holdExpiresAt, holdClock)
  const bookingBlockedForCollection = bookingStatus === 'Cancelled' || holdExpired
  const frozen = Boolean(intent.record) || intent.storageError || confirmUnknown
  const rows = query.data ?? []
  const confirmedByCurrency = summarizeConfirmedCollectionsByCurrency(rows)
  const currencyEntries = Object.entries(confirmedByCurrency)

  async function create(event: FormEvent) {
    event.preventDefault()
    if (isBookingHoldExpired(bookingStatus, holdExpiresAt, Date.now())) {
      setHoldClock(Date.now())
      setError('Thời hạn giữ phòng đã hết. Không thể tạo giao dịch thu tiền mới.')
      return
    }
    const parsedAmount = Number(amount)
    if (
      lock.current
      || bookingBlockedForCollection
      || confirmUnknown
      || intent.storageError
      || !canWrite
      || !['USD', 'VND'].includes(currency)
      || !Number.isFinite(parsedAmount)
      || parsedAmount <= 0
    ) {
      return
    }
    if (currency === 'VND' && !Number.isSafeInteger(parsedAmount)) {
      setError('Số tiền thu bằng VND phải là số đồng nguyên dương.')
      return
    }
    if (bookingOutstanding == null && !intent.record) {
      setError('Chưa xác minh được số dư còn được phép thu theo đặt chỗ. Tải lại hồ sơ trước khi tạo giao dịch mới.')
      return
    }
    if (bookingOutstanding != null && !intent.record && parsedAmount > bookingOutstanding) {
      setError('Số tiền yêu cầu thu vượt quá số tiền còn được phép thu theo đặt chỗ.')
      return
    }
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await intent.execute({ bookingId, requestedAmount: parsedAmount, currency, paymentMethod: method }, paymentApi.create)
      query.retry()
      onChanged()
      setAmount('')
    } catch (reason) {
      if (isBalanceOrLifecycleConflict(reason)) {
        query.retry()
        onChanged()
        setError(
          `${reason instanceof Error ? reason.message : 'Số dư hoặc trạng thái đặt chỗ vừa thay đổi.'} Hệ thống đã tải lại dữ liệu mới nhất — vui lòng kiểm tra lại số tiền còn phải thu trước khi thao tác tiếp.`,
        )
      } else {
        setError(reason instanceof Error ? reason.message : 'Chưa tạo được giao dịch. Kiểm tra lịch sử trước khi gửi lại.')
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function confirm() {
    if (isBookingHoldExpired(bookingStatus, holdExpiresAt, Date.now())) {
      setHoldClock(Date.now())
      setPending(null)
      setError('Thời hạn giữ phòng đã hết. Không thể xác nhận giao dịch thu tiền.')
      return
    }
    if (!pending || bookingBlockedForCollection || !isManualConfirmEligible(pending) || lock.current || confirmUnknown || intent.record || intent.storageError || !canWrite || !reference.trim()) {
      return
    }
    if (!confirmation.begin(pending, reference)) {
      setConfirmUnknown(true)
      setError('Không lưu được trạng thái xác nhận. Đối chiếu lịch sử trước khi tiếp tục.')
      return
    }
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await paymentApi.confirm(pending, reference)
      if (!confirmation.clear()) setConfirmUnknown(true)
      setPending(null)
      setReference('')
      query.retry()
      onChanged()
    } catch (reason) {
      if (mutationOutcomeUnknown(reason) || !confirmation.clear()) {
        setConfirmUnknown(true)
      }
      if (isBalanceOrLifecycleConflict(reason)) {
        // Reload authoritative booking and ledger state while preserving the entered receipt reference for review
        query.retry()
        onChanged()
        setError(
          `${reason instanceof Error ? reason.message : 'Số dư hoặc trạng thái đặt chỗ vừa thay đổi.'} Hệ thống đã tải lại dữ liệu mới nhất — vui lòng đối chiếu lại trước khi thao tác tiếp.`,
        )
      } else {
        setError(reason instanceof Error ? reason.message : 'Chưa xác nhận được giao dịch.')
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return (
    <Panel
      title="Thu tiền & lịch sử giao dịch"
    >
      {frozen && (
        <Notice
          title={
            confirmEvidenceConflicted
              ? 'Xung đột chứng từ xác nhận giao dịch'
              : 'Cần đối chiếu khoản thu trước khi tiếp tục'
          }
          tone={confirmEvidenceConflicted ? 'error' : 'warning'}
        >
          {intent.storageError
            ? 'Không đọc hoặc lưu được mã yêu cầu trên trình duyệt; chưa gửi yêu cầu mới.'
            : confirmEvidenceConflicted
              ? 'Giao dịch đã được ghi nhận với thông tin xác nhận khác. Vui lòng đối chiếu chứng từ trước khi thực hiện thao tác tiếp theo.'
              : confirmUnknown
                ? confirmNotCommitted
                  ? 'Yêu cầu xác nhận trước chưa ghi sổ trên máy chủ (giao dịch vẫn ở trạng thái Chờ xác nhận). Vui lòng đối chiếu và mở khóa nếu cần thao tác lại.'
                  : 'Chưa xác định kết quả xác nhận hoặc không lưu được trạng thái. Đối chiếu lịch sử với bộ phận thanh toán trước khi tiếp tục; không gửi lại xác nhận tự động.'
                : 'Chưa xác minh được kết quả yêu cầu thu tiền trước đó. Vui lòng kiểm tra lịch sử giao dịch trước khi tiếp tục.'}
        </Notice>
      )}
      {(canReconcileMatched || confirmEvidenceConflicted || confirmNotCommitted) && (
        <div className={styles.formActions}>
          <Button
            tone="secondary"
            size="compact"
            autoWidth
            onClick={() => {
              if (confirmation.clear()) setConfirmUnknown(false)
            }}
          >
            {canReconcileMatched
              ? 'Đã đối chiếu giao dịch khớp số tiền và chứng từ'
              : confirmEvidenceConflicted
                ? 'Đã đối chiếu chứng từ khác — mở khóa'
                : 'Xác nhận chưa ghi sổ — mở khóa để thử lại'}
          </Button>
        </div>
      )}

      {canRead && !query.loading && !query.error && query.data ? (
        <div className={styles.financeToolbar}>
          <div className={styles.financeToolbarStats}>
            <span>
              Tổng giao dịch: <strong>{rows.length}</strong>
            </span>
            {bookingTotalPaid != null && ['USD', 'VND'].includes(currency) ? (
              <span>
                Thực thu sau hoàn: <strong>{bookingMoney(bookingTotalPaid, currency)}</strong>
              </span>
            ) : (
              currencyEntries.map(([curr, total]) => (
                <span key={curr}>
                  Tổng thu sổ giao dịch ({curr}, chưa trừ hoàn): <strong>{bookingMoney(total, curr)}</strong>
                </span>
              ))
            )}
            {bookingOutstanding != null && ['USD', 'VND'].includes(currency) && (
              <span>
                Còn phải thu: <strong>{bookingMoney(bookingOutstanding, currency)}</strong>
              </span>
            )}
          </div>
          <Button
            tone="secondary"
            size="compact"
            autoWidth
            disabled={busy || query.loading}
            onClick={() => {
              setPending(null)
              setError('')
              query.retry()
              onChanged()
            }}
          >
            Tải lại khoản thu
          </Button>
        </div>
      ) : !canRead ? (
        <Notice title="Chưa có quyền xem khoản thu">
          Tài khoản cần quyền đọc hoặc báo cáo thanh toán để đối chiếu lịch sử.
        </Notice>
      ) : null}

      {canWrite && !['USD', 'VND'].includes(currency) && (
        <Notice title="Cần đối chiếu tiền tệ" tone="warning">
          Cần xác định đơn vị tiền tệ của đặt chỗ trước khi thu.
        </Notice>
      )}

      {canRead && (
        <>
          <BookingReadState {...query} />
          {query.data &&
            (query.data.length > 0 ? (
              <DataTable
                label="Lịch sử thanh toán"
                headers={['Nguồn', 'Yêu cầu', 'Thực thu', 'Trạng thái', 'Mã đối soát', 'Thao tác']}
              >
                {query.data.map(row => {
                  const manualEligible = canWrite && isManualConfirmEligible(row)
                  const failureText = formatFailureReason(row.failureReason)
                  return (
                    <tr key={row.paymentId}>
                      <td>
                        <strong>{paymentSourceLabel(row)}</strong>
                        {row.sequenceNo != null && <small>Đợt {row.sequenceNo}</small>}
                        {row.requestedAt && <small>{bookingWhen(row.requestedAt)}</small>}
                      </td>
                      <td className={styles.numericCell}>{bookingMoney(row.requestedAmount, row.currency)}</td>
                      <td className={styles.numericCell}>
                        {row.confirmedAmount == null ? '—' : bookingMoney(row.confirmedAmount, row.currency)}
                      </td>
                      <td>
                        <Badge label={paymentStatusLabels[row.status]} tone={paymentStatusTone[row.status]} />
                        {failureText && <small>{failureText}</small>}
                      </td>
                      <td className={styles.monoCode}>
                        <div>{row.internalReceiptReference || '—'}</div>
                        {row.processorReference && row.processorReference !== row.internalReceiptReference && (
                          <small>{row.processorReference}</small>
                        )}
                      </td>
                      <td>
                        {manualEligible ? (
                          <Button
                            tone="primary"
                            size="compact"
                            autoWidth
                            disabled={busy || frozen || bookingBlockedForCollection}
                            onClick={() => {
                              setPending(row)
                              setReference('')
                              setError('')
                            }}
                          >
                            Xác nhận đã thu
                          </Button>
                        ) : isProviderManagedMethod(row.paymentMethod) && row.status === 'Pending' ? (
                          <span className={styles.helper}>
                            Giao dịch này được xác nhận từ cổng thanh toán hoặc quy trình đối soát.
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  )
                })}
              </DataTable>
            ) : (
              <p className={styles.helper}>Chưa có giao dịch thanh toán nào cho đặt chỗ này.</p>
            ))}
        </>
      )}

      {error && !pending && (
        <Notice title="Chưa ghi nhận được" tone="error">
          {error}
        </Notice>
      )}

      {canWrite && ['USD', 'VND'].includes(currency) && (bookingBlockedForCollection ? (
        <Notice
          title={holdExpired ? 'Đã hết hạn giữ chỗ — khóa thu tiền mới' : 'Đặt chỗ đã hủy — khóa thu tiền mới'}
          tone={holdExpired ? 'warning' : 'neutral'}
        >
          {holdExpired
            ? 'Đặt chỗ nháp đã hết hạn giữ chỗ nên không thể tạo hoặc xác nhận khoản thu mới. Lịch sử giao dịch bên trên vẫn được giữ nguyên để bộ phận Tài chính đối soát.'
            : 'Đặt chỗ đã hủy nên không thể tạo hoặc xác nhận khoản thu mới. Lịch sử giao dịch bên trên vẫn được giữ nguyên để đối soát.'}
        </Notice>
      ) : bookingOutstanding == null && !intent.record ? (
        <Notice title="Chưa xác minh được số dư còn được phép thu — khóa tạo giao dịch mới" tone="warning">
          Chưa có thông tin số tiền còn được phép thu (collectibleOutstanding) từ hồ sơ đặt chỗ. Vui lòng tải lại đặt chỗ trước khi ghi nhận khoản thu mới.
        </Notice>
      ) : bookingOutstanding != null && bookingOutstanding <= 0 && !intent.record ? (
        <Notice title="Đặt chỗ đã thanh toán đủ" tone="success">
          Số tiền còn phải thu là {bookingMoney(0, currency)}. Không cần tạo thêm giao dịch thu tiền thủ công.
        </Notice>
      ) : (
        <div className={styles.financeFormSection}>
          <h3 className={styles.financeSubheading}>Ghi nhận giao dịch thu thủ công</h3>
          <form noValidate onSubmit={create} className={styles.financePaymentForm}>
            <div className={styles.financePaymentFields}>
              <Field htmlFor="payment-amount" label={`Số tiền yêu cầu thu (${currency})`}>
                <input
                  id="payment-amount"
                  type="number"
                  min={currency === 'VND' ? 1 : 0.01}
                  step={currency === 'VND' ? 1 : 0.01}
                  placeholder={currency === 'VND' ? 'Ví dụ: 5000000' : 'Ví dụ: 150'}
                  required
                  disabled={busy || frozen}
                  value={amount}
                  onChange={event => setAmount(event.target.value)}
                />
              </Field>
              <Field htmlFor="payment-method" label="Phương thức">
                <select
                  id="payment-method"
                  disabled={busy || frozen}
                  value={method}
                  onChange={event => setMethod(event.target.value)}
                >
                  <option value="Cash">Tiền mặt tại quầy</option>
                  <option value="GatewaySandbox">Cổng thanh toán thử nghiệm</option>
                </select>
              </Field>
            </div>
            <div className={styles.formActions}>
              <Button type="submit" autoWidth disabled={busy || confirmUnknown || intent.storageError}>
                {intent.record ? 'Gửi lại đúng yêu cầu thu tiền' : 'Tạo giao dịch chờ xác nhận'}
              </Button>
            </div>
          </form>
        </div>
      ))}

      <p className={styles.helper}>
        Giao dịch VietQR được hệ thống ghi nhận tự động khi tiền vào khớp chính xác lệnh thu; mọi khoản sai lệch được
        chuyển sang mục Đối soát VietQR / SePay. Ghi nhận tiền không thay thế việc chấp nhận hợp đồng điện tử hoặc đối chiếu bản ký.
      </p>

      {pending && (
        <Modal title="Xác nhận khoản đã thu" busy={busy} onClose={() => setPending(null)}>
          <p>
            Số tiền: <strong>{bookingMoney(pending.requestedAmount, pending.currency)}</strong> ·{' '}
            {paymentSourceLabel(pending)}
          </p>
          <Field htmlFor="payment-reference" label="Mã biên nhận / tham chiếu giao dịch *">
            <input
              id="payment-reference"
              value={reference}
              disabled={busy}
              onChange={event => setReference(event.target.value)}
            />
          </Field>
          {error && (
            <Notice title="Chưa xác nhận được" tone="error">
              {error}
            </Notice>
          )}
          <div className={styles.formActions}>
            <Button autoWidth disabled={busy || confirmUnknown || !reference.trim()} onClick={() => void confirm()}>
              Xác nhận đã đối chiếu và thu đủ
            </Button>
            <Button tone="secondary" autoWidth disabled={busy} onClick={() => setPending(null)}>
              Hủy
            </Button>
          </div>
        </Modal>
      )}
    </Panel>
  )
}
