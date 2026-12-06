import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Badge, Button, Notice } from '@/shared/ui'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { realBookingApi, type BookingDetail } from '../api/real-booking-api'
import { contractReviewScopeKey, getContractHtml } from '../api/contract-document-api'
import { ContractDocumentViewer } from './ContractDocumentViewer'
import {
  CheckoutOutcomeUncertainError,
  matchesPendingAttemptIntent,
  sepayPaymentApi,
  vietQrAttemptStorage,
  type BookingPaymentOptions,
  type CheckoutPaymentType,
  type PendingAttemptIntent,
  type SepayCheckoutOrder,
} from '../api/sepay-payment-api'
import { bookingMoney } from '../model/booking-presentation'
import { collectibleBalance } from '../model/booking-financials'
import { isVerifiedBookingOwner } from '../model/booking-ownership'
import { HOLD_EXPIRED_CUSTOMER_COPY, isBookingHoldExpired } from '../model/booking-hold-expiry'
import { bookingWhen } from '../model/real-booking-view'
import { VietQrCheckoutModal } from './VietQrCheckoutModal'
import styles from './LiveBooking.module.css'

const BALANCE_CONFLICT_CODES = new Set([
  'PAYMENT_BALANCE_CHANGED',
  'CONFIRMED_AMOUNT_EXCEEDS_OUTSTANDING',
  'OUTSTANDING_BALANCE_EXCEEDED',
  'BOOKING_ALREADY_PAID',
  'BOOKING_CANCELLED',
  'BOOKING_HOLD_EXPIRED',
])

const BALANCE_CHANGED_CUSTOMER_COPY =
  'Số dư đặt chỗ vừa thay đổi do có giao dịch khác được ghi nhận. Vui lòng kiểm tra thông tin thanh toán mới nhất trước khi tiếp tục.'

type ChoiceMode = 'RECOMMENDED' | 'FULL'

export function BookingPaymentActionCard({
  booking,
  onBookingReload,
}: {
  booking: BookingDetail
  onBookingReload: () => void
}) {
  const access = useSessionAccess()
  const isPassenger = isVerifiedBookingOwner(access, booking.bookedByUserId)
  const userId = access.userId ?? ''
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [paidDraftContractBusy, setPaidDraftContractBusy] = useState(false)
  const [paidDraftContractUnknown, setPaidDraftContractUnknown] = useState(false)
  const [paidDraftContractError, setPaidDraftContractError] = useState('')
  const [paidDraftContractNotice, setPaidDraftContractNotice] = useState('')
  const [paidDraftViewerOpen, setPaidDraftViewerOpen] = useState(false)
  const reviewScope = contractReviewScopeKey(userId, booking)
  const [paidDraftReview, setPaidDraftReview] = useState<{ scope: string; docHash: string | null; checked: boolean }>({
    scope: reviewScope,
    docHash: null,
    checked: false,
  })
  const currentPaidDraftReview = paidDraftReview.scope === reviewScope
    ? paidDraftReview
    : { scope: reviewScope, docHash: null, checked: false }
  const loadPaidDraftContract = useCallback(
    (signal: AbortSignal) => getContractHtml(booking.bookingId, signal),
    [booking.bookingId],
  )

  // BP-002: Schedule automatic expiry transition at holdExpiresAt without requiring manual reload.
  useEffect(() => {
    if (booking.bookingStatus !== 'Draft' || !booking.holdExpiresAt) return
    const expiresMs = Date.parse(booking.holdExpiresAt)
    if (Number.isNaN(expiresMs)) return
    const delayMs = expiresMs - Date.now()
    if (delayMs <= 0) {
      const timer = window.setTimeout(() => setNowMs(Date.now()), 0)
      return () => window.clearTimeout(timer)
    }
    const cappedDelay = Math.min(delayMs + 250, 2_147_483_647)
    const timer = window.setTimeout(() => {
      setNowMs(Date.now())
      onBookingReload()
    }, cappedDelay)
    return () => window.clearTimeout(timer)
  }, [booking.bookingStatus, booking.holdExpiresAt, onBookingReload])

  if (!isPassenger) return null
  if (booking.bookingStatus === 'Cancelled') return null
  const isFullyPaid = booking.fullyPaid === true
  const collectionBlocked = collectibleBalance(booking) === 0 && !isFullyPaid
  const draftHoldExpired = isBookingHoldExpired(booking.bookingStatus, booking.holdExpiresAt, nowMs)
  const needsContractAcceptance =
    booking.bookingStatus === 'Draft' && booking.contractStatus !== 'Accepted'

  async function acceptPaidDraftContract() {
    if (
      !isPassenger
      || !userId
      || paidDraftContractBusy
      || paidDraftContractUnknown
      || !currentPaidDraftReview.checked
      || booking.bookingStatus !== 'Draft'
      || booking.contractStatus === 'Accepted'
    ) return
    if (isBookingHoldExpired(booking.bookingStatus, booking.holdExpiresAt, Date.now())) {
      setNowMs(Date.now())
      setPaidDraftContractError(HOLD_EXPIRED_CUSTOMER_COPY)
      onBookingReload()
      return
    }
    setPaidDraftContractBusy(true)
    setPaidDraftContractError('')
    setPaidDraftContractNotice('')
    try {
      await realBookingApi.acceptContract(booking.bookingId, `E-CONTRACT-${booking.bookingReference}`)
      setPaidDraftContractNotice('Đã chấp nhận hợp đồng điện tử thành công.')
      onBookingReload()
    } catch (reason) {
      if (mutationOutcomeUnknown(reason)) {
        setPaidDraftContractUnknown(true)
        setPaidDraftContractError(
          'Chưa xác định được kết quả chấp nhận hợp đồng. Vui lòng tải lại để đối chiếu trước khi thử lại.',
        )
      } else {
        setPaidDraftContractError(
          reason instanceof Error ? reason.message : 'Chưa thể chấp nhận hợp đồng điện tử. Vui lòng thử lại.',
        )
      }
    } finally {
      setPaidDraftContractBusy(false)
    }
  }

  // BP-001: Only short-circuit to completed state when contract is accepted and booking is Confirmed.
  if (isFullyPaid && !draftHoldExpired && !needsContractAcceptance) {
    if (booking.bookingStatus === 'Draft') {
      return (
        <div className={styles.paymentActionBox} role="status">
          <div className={styles.paymentHeaderRow}>
            <strong>Trạng thái thanh toán</strong>
            <Badge label="Đã thanh toán đủ" tone="success" />
          </div>
          <Notice title="Đang chờ hệ thống xác nhận đặt chỗ" tone="info">
            <p>
              Khoản thanh toán và hợp đồng đã được ghi nhận, nhưng đặt chỗ vẫn đang ở trạng thái Nháp. Vui lòng tải lại
              để đối chiếu trạng thái xác nhận mới nhất; không thanh toán lại.
            </p>
            <div className={styles.actions}>
              <Button tone="secondary" size="compact" autoWidth onClick={onBookingReload}>
                Tải lại trạng thái đặt chỗ
              </Button>
            </div>
          </Notice>
        </div>
      )
    }
    return (
      <div className={styles.paymentActionBox} role="status">
        <div className={styles.paymentHeaderRow}>
          <strong>Trạng thái thanh toán</strong>
          <Badge label="Đã thanh toán đủ" tone="success" />
        </div>
        <p className={styles.helper}>
          Đặt chỗ đã hoàn tất thanh toán. Không còn khoản phải trả trước khi khởi hành.
        </p>
      </div>
    )
  }
  if (isFullyPaid && !draftHoldExpired && needsContractAcceptance) {
    return (
      <div className={styles.paymentActionBox} role="region" aria-label="Hoàn tất hợp đồng điện tử">
        <div className={styles.paymentHeaderRow}>
          <strong>Trạng thái thanh toán</strong>
          <Badge label="Đã thanh toán đủ" tone="success" />
        </div>
        <Notice title="Xác nhận hợp đồng điện tử để hoàn tất đặt chỗ" tone="info">
          <p>
            Đặt chỗ đã thanh toán đủ. Vui lòng xem và chấp nhận hợp đồng điện tử để hệ thống chuyển đặt chỗ sang{' '}
            <strong>Đã xác nhận</strong> trước khi hết thời hạn giữ chỗ.
          </p>
          <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', margin: '8px 0' }}>
            <input
              type="checkbox"
              checked={currentPaidDraftReview.checked}
              disabled={paidDraftContractBusy || paidDraftContractUnknown}
              onChange={event => {
                setPaidDraftReview({
                  scope: reviewScope,
                  docHash: currentPaidDraftReview.docHash,
                  checked: event.target.checked,
                })
                setPaidDraftContractError('')
              }}
            />
            <span>Tôi đã xem và đồng ý với nội dung hợp đồng điện tử của đặt chỗ này.</span>
          </label>
          <div className={styles.actions}>
            <Button
              tone="secondary"
              size="compact"
              autoWidth
              disabled={paidDraftContractBusy}
              onClick={() => setPaidDraftViewerOpen(true)}
            >
              Xem hợp đồng
            </Button>
            <Button
              autoWidth
              busy={paidDraftContractBusy}
              disabled={paidDraftContractBusy || paidDraftContractUnknown || !currentPaidDraftReview.checked}
              onClick={() => void acceptPaidDraftContract()}
            >
              {paidDraftContractBusy ? 'Đang ghi nhận hợp đồng…' : 'Chấp nhận hợp đồng điện tử'}
            </Button>
            {paidDraftContractUnknown && (
              <Button tone="secondary" size="compact" autoWidth onClick={onBookingReload}>
                Tải lại để đối chiếu hợp đồng
              </Button>
            )}
          </div>
        </Notice>
        <ContractDocumentViewer
          open={paidDraftViewerOpen}
          scopeKey={`paid-draft:${reviewScope}`}
          bookingReference={booking.bookingReference}
          contractStatus={booking.contractStatus}
          contractDocumentReference={booking.contractDocumentReference}
          loadHtml={loadPaidDraftContract}
          onClose={() => setPaidDraftViewerOpen(false)}
          onDocumentLoaded={nextHash => {
            setPaidDraftReview(prev => {
              const sameScope = prev.scope === reviewScope
              const docChanged = sameScope && prev.docHash !== null && prev.docHash !== nextHash
              return {
                scope: reviewScope,
                docHash: nextHash,
                checked: sameScope && !docChanged ? prev.checked : false,
              }
            })
          }}
        />
        {paidDraftContractNotice && (
          <Notice title="Hợp đồng điện tử" tone="success">
            {paidDraftContractNotice}
          </Notice>
        )}
        {paidDraftContractError && (
          <Notice title="Chưa thể chấp nhận hợp đồng" tone="error">
            {paidDraftContractError}
          </Notice>
        )}
      </div>
    )
  }
  if (isFullyPaid && draftHoldExpired) {
    return (
      <div className={styles.paymentActionBox} role="status">
        <Notice title="Thời hạn giữ chỗ đã kết thúc" tone="warning">
          <p>{HOLD_EXPIRED_CUSTOMER_COPY}</p>
        </Notice>
      </div>
    )
  }
  if (collectionBlocked) return <Notice title="Không có khoản cần thanh toán thêm" tone="info">Các khoản đã ghi nhận đang được đối chiếu. Bạn có thể xem số tiền và lịch sử giao dịch bên dưới.</Notice>
  return (
    <BookingPaymentActionCardContent
      key={`${userId}:${booking.bookingId}`}
      userId={userId}
      booking={booking}
      nowMs={nowMs}
      onBookingReload={onBookingReload}
    />
  )
}

function BookingPaymentActionCardContent({
  userId,
  booking,
  nowMs,
  onBookingReload,
}: {
  userId: string
  booking: BookingDetail
  nowMs: number
  onBookingReload: () => void
}) {
  const optionsQuery = useReadQuery(
    `sepay-options:${userId}:${booking.bookingId}:true`,
    useCallback(
      signal => sepayPaymentApi.getOptions(booking.bookingId, signal),
      [booking.bookingId],
    ),
  )

  const [choiceMode, setChoiceMode] = useState<ChoiceMode>('RECOMMENDED')
  const [activeOrder, setActiveOrder] = useState<SepayCheckoutOrder | null>(null)
  const [busy, setBusy] = useState(false)
  const [contractBusy, setContractBusy] = useState(false)
  const [contractUnknown, setContractUnknown] = useState(false)
  const [contractNotice, setContractNotice] = useState('')
  const [contractViewerOpen, setContractViewerOpen] = useState(false)
  const reviewScope = contractReviewScopeKey(userId, booking)
  const [contractReview, setContractReview] = useState<{ scope: string; docHash: string | null; checked: boolean }>({
    scope: reviewScope,
    docHash: null,
    checked: false,
  })
  const currentContractReview = contractReview.scope === reviewScope
    ? contractReview
    : { scope: reviewScope, docHash: null, checked: false }
  const loadOnlineContract = useCallback(
    (signal: AbortSignal) => getContractHtml(booking.bookingId, signal),
    [booking.bookingId],
  )
  const [error, setError] = useState('')
  const [balanceChanged, setBalanceChanged] = useState(false)
  const [unresolvedIntent, setUnresolvedIntent] = useState<PendingAttemptIntent | null>(() =>
    userId ? vietQrAttemptStorage.read(userId, booking.bookingId) : null,
  )
  const [storageUnavailable, setStorageUnavailable] = useState(false)
  const lock = useRef(false)

  async function acceptOnlineContract() {
    if (
      !userId
      || contractBusy
      || contractUnknown
      || lock.current
      || !currentContractReview.checked
      || booking.bookingStatus !== 'Draft'
      || booking.contractStatus === 'Accepted'
    ) return
    if (
      isBookingHoldExpired(
        optionsQuery.data?.bookingStatus ?? booking.bookingStatus,
        optionsQuery.data?.holdExpiresAt ?? booking.holdExpiresAt,
        Date.now(),
      )
    ) {
      setError(HOLD_EXPIRED_CUSTOMER_COPY)
      onBookingReload()
      optionsQuery.retry()
      return
    }
    setContractBusy(true)
    setError('')
    setContractNotice('')
    try {
      await realBookingApi.acceptContract(booking.bookingId, `E-CONTRACT-${booking.bookingReference}`)
      setContractNotice('Đã chấp nhận hợp đồng điện tử thành công.')
      onBookingReload()
      optionsQuery.retry()
    } catch (reason) {
      if (mutationOutcomeUnknown(reason)) {
        setContractUnknown(true)
        setError('Chưa xác định được kết quả chấp nhận hợp đồng. Vui lòng tải lại để đối chiếu trước khi thử lại.')
      } else {
        setError(reason instanceof Error ? reason.message : 'Chưa thể chấp nhận hợp đồng điện tử. Vui lòng thử lại.')
      }
    } finally {
      setContractBusy(false)
    }
  }

  if (optionsQuery.loading && !optionsQuery.data) {
    return (
      <div className={styles.paymentActionBox} role="status">
        <p className={styles.helper}>Đang kiểm tra khoản cần thanh toán và lệnh VietQR từ hệ thống…</p>
      </div>
    )
  }

  if (optionsQuery.error && !optionsQuery.data) {
    const forbidden = optionsQuery.error instanceof ApiError && optionsQuery.error.status === 403
    return (
      <Notice
        title={forbidden ? 'Không thuộc phạm vi thanh toán của tài khoản này' : 'Chưa tải được thông tin thanh toán VietQR'}
        tone={forbidden ? 'warning' : 'error'}
      >
        {forbidden ? (
          'Đặt chỗ này thuộc tài khoản hành khách khác. Vui lòng đăng nhập đúng tài khoản đã đặt chỗ để thanh toán.'
        ) : (
          <>
            <p>{optionsQuery.error instanceof Error ? optionsQuery.error.message : 'Vui lòng thử tải lại.'}</p>
            <Button tone="secondary" size="compact" autoWidth onClick={optionsQuery.retry}>
              Tải lại thông tin thanh toán
            </Button>
          </>
        )}
      </Notice>
    )
  }

  const options: BookingPaymentOptions | null = optionsQuery.data
  if (!options) return null

  const pendingOrder = options.activePendingOrder
  const payablePendingOrder = pendingOrder && !pendingOrder.stale && pendingOrder.status === 'Pending'
    ? pendingOrder
    : null
  const recommended = options.recommendedOption
  const holdExpired = isBookingHoldExpired(
    options.bookingStatus ?? booking.bookingStatus,
    options.holdExpiresAt ?? booking.holdExpiresAt,
    nowMs,
  )
  const isResolvingUnknown = Boolean(unresolvedIntent)
  const canSwitchToFull = Boolean(
    !holdExpired
      && !isResolvingUnknown
      && options.vietQrEligible
      && recommended
      && recommended.paymentType !== 'FULL'
      && options.fullPaymentOption?.available
      && options.fullPaymentOption.amountVnd > recommended.amountVnd,
  )

  const selectedType: CheckoutPaymentType =
    choiceMode === 'FULL' && canSwitchToFull ? 'FULL' : (recommended?.paymentType ?? 'FULL')
  const selectedAmountVnd =
    selectedType === 'FULL'
      ? (options.fullPaymentOption?.amountVnd ?? options.outstandingBalanceVnd)
      : (recommended?.amountVnd ?? options.outstandingBalanceVnd)
  const selectedInstallmentId = selectedType === 'FULL' ? null : (recommended?.installmentId ?? null)
  const selectedSequenceNo = selectedType === 'FULL' ? null : (recommended?.sequenceNo ?? null)
  const selectedLabel =
    selectedType === 'FULL'
      ? 'Thanh toán số tiền còn được thu'
      : (recommended?.label ?? 'Thanh toán đặt chỗ')
  const selectedDueAt =
    selectedType === 'FULL' ? (options.fullPaymentOption?.dueAt ?? null) : (recommended?.dueAt ?? null)

  async function startCheckout(replayOnly = false) {
    if (lock.current || !options || !options.vietQrEligible || holdExpired) return
    if (
      isBookingHoldExpired(
        options.bookingStatus ?? booking.bookingStatus,
        options.holdExpiresAt ?? booking.holdExpiresAt,
        Date.now(),
      )
    ) {
      setError(HOLD_EXPIRED_CUSTOMER_COPY)
      onBookingReload()
      optionsQuery.retry()
      return
    }
    if (unresolvedIntent && !replayOnly) return
    lock.current = true
    setBusy(true)
    setError('')
    setBalanceChanged(false)

    // B03-03: Preserve original unresolved intent verbatim; never silently generate a replacement key while unknown.
    const intent: PendingAttemptIntent = unresolvedIntent ?? {
      bookingId: booking.bookingId,
      idempotencyKey: `VQR-${booking.bookingId.slice(0, 8)}-${selectedType}-${selectedSequenceNo ?? 0}-${crypto.randomUUID().slice(0, 8)}`,
      paymentType: selectedType,
      installmentId: selectedInstallmentId,
      sequenceNo: selectedSequenceNo,
      expectedAmountVnd: selectedAmountVnd,
      expectedOutstandingBalance:
        booking.currency === 'VND' ? options.outstandingBalanceVnd : options.outstandingBalance,
    }

    const persisted = vietQrAttemptStorage.write(userId, booking.bookingId, intent)
    if (!persisted) setStorageUnavailable(true)

    try {
      const created = await sepayPaymentApi.createCheckout({
        bookingId: booking.bookingId,
        paymentType: intent.paymentType,
        installmentId: intent.installmentId,
        sequenceNo: intent.sequenceNo,
        idempotencyKey: intent.idempotencyKey,
        expectedOutstandingBalance: intent.expectedOutstandingBalance,
        expectedAmountVnd: intent.expectedAmountVnd,
      })
      vietQrAttemptStorage.clear(userId, booking.bookingId)
      setUnresolvedIntent(null)
      setActiveOrder(created)
      optionsQuery.retry()
    } catch (reason) {
      if (
        reason instanceof ApiError
        && (reason.status === 409 || (reason.code != null && BALANCE_CONFLICT_CODES.has(reason.code)))
      ) {
        if (!unresolvedIntent) {
          // A definitively rejected new attempt can be discarded. An earlier unknown
          // attempt must remain available for readback even when its replay conflicts.
          vietQrAttemptStorage.clear(userId, booking.bookingId)
          setUnresolvedIntent(null)
        }
        setBalanceChanged(true)
        setError(
          reason.code === 'BOOKING_HOLD_EXPIRED'
            ? HOLD_EXPIRED_CUSTOMER_COPY
            : BALANCE_CHANGED_CUSTOMER_COPY,
        )
        onBookingReload()
        optionsQuery.retry()
      } else if (reason instanceof CheckoutOutcomeUncertainError || mutationOutcomeUnknown(reason)) {
        setUnresolvedIntent(intent)
        setError(
          reason instanceof CheckoutOutcomeUncertainError
            ? reason.message
            : 'Chưa nhận được phản hồi rõ ràng từ máy chủ. Không tự tạo mã mới; hãy tải lại để kiểm tra lệnh đã tạo hoặc thử lại đúng yêu cầu cũ.',
        )
      } else {
        vietQrAttemptStorage.clear(userId, booking.bookingId)
        setUnresolvedIntent(null)
        setError(reason instanceof Error ? reason.message : 'Chưa tạo được mã VietQR. Vui lòng thử lại.')
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  function handleReloadAll() {
    setError('')
    setBalanceChanged(false)
    onBookingReload()
    optionsQuery.retry()
  }

  function reopenMatchingPending(order: SepayCheckoutOrder) {
    if (unresolvedIntent && matchesPendingAttemptIntent(unresolvedIntent, order)) {
      vietQrAttemptStorage.clear(userId, booking.bookingId)
      setUnresolvedIntent(null)
    }
    setError('')
    setActiveOrder(order)
  }

  return (
    <div className={styles.paymentActionBox}>
      {booking.bookingStatus === 'Draft' && booking.contractStatus !== 'Accepted' && !holdExpired && (
        <Notice title="Xác nhận hợp đồng điện tử" tone="info">
          <p>
            Để đặt chỗ tự động chuyển sang <strong>Đã xác nhận</strong> ngay khi thanh toán đủ khoản yêu cầu qua
            VietQR, vui lòng xem và chấp nhận hợp đồng điện tử trực tuyến.
          </p>
          <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', margin: '8px 0' }}>
            <input
              type="checkbox"
              checked={currentContractReview.checked}
              disabled={contractBusy || contractUnknown || busy}
              onChange={event => {
                setContractReview({
                  scope: reviewScope,
                  docHash: currentContractReview.docHash,
                  checked: event.target.checked,
                })
                setError('')
              }}
            />
            <span>Tôi đã xem và đồng ý với nội dung hợp đồng điện tử của đặt chỗ này.</span>
          </label>
          <div className={styles.actions}>
            <Button
              tone="secondary"
              size="compact"
              autoWidth
              disabled={contractBusy || busy}
              onClick={() => setContractViewerOpen(true)}
            >
              Xem hợp đồng
            </Button>
            <Button
              autoWidth
              busy={contractBusy}
              disabled={contractBusy || contractUnknown || busy || !currentContractReview.checked}
              onClick={() => void acceptOnlineContract()}
            >
              {contractBusy ? 'Đang ghi nhận hợp đồng…' : 'Chấp nhận hợp đồng điện tử'}
            </Button>
            {contractUnknown && (
              <Button tone="secondary" size="compact" autoWidth onClick={handleReloadAll}>
                Tải lại để đối chiếu hợp đồng
              </Button>
            )}
          </div>
        </Notice>
      )}
      <ContractDocumentViewer
        open={contractViewerOpen}
        scopeKey={`online:${reviewScope}`}
        bookingReference={booking.bookingReference}
        contractStatus={booking.contractStatus}
        contractDocumentReference={booking.contractDocumentReference}
        loadHtml={loadOnlineContract}
        onClose={() => setContractViewerOpen(false)}
        onDocumentLoaded={nextHash => {
          setContractReview(prev => {
            const sameScope = prev.scope === reviewScope
            const docChanged = sameScope && prev.docHash !== null && prev.docHash !== nextHash
            return {
              scope: reviewScope,
              docHash: nextHash,
              checked: sameScope && !docChanged ? prev.checked : false,
            }
          })
        }}
      />
      {contractNotice && (
        <Notice title="Hợp đồng điện tử" tone="success">
          {contractNotice}
        </Notice>
      )}
      {holdExpired ? (
        <Notice title="Thời hạn giữ chỗ đã kết thúc" tone="warning">
          <p>{HOLD_EXPIRED_CUSTOMER_COPY}</p>
          <div className={styles.actions}>
            {pendingOrder && (
              <Button tone="secondary" size="compact" autoWidth onClick={() => setActiveOrder(pendingOrder)}>
                Kiểm tra trạng thái giao dịch
              </Button>
            )}
            <Button tone="secondary" size="compact" autoWidth onClick={handleReloadAll}>
              Tải lại thông tin đặt chỗ
            </Button>
          </div>
        </Notice>
      ) : !options.vietQrEligible ? (
        <Notice
          title={options.fullyPaid ? 'Đặt chỗ đã thanh toán đủ' : 'Chưa thể tạo lệnh thanh toán VietQR'}
          tone={options.fullyPaid ? 'success' : 'neutral'}
        >
          {options.ineligibleReason ?? 'Đặt chỗ hiện không đủ điều kiện tạo mã VietQR.'}
        </Notice>
      ) : (
        <>
          {payablePendingOrder && (
            <div className={styles.pendingOrderBanner}>
              <div className={styles.pendingOrderHead}>
                <div>
                  <Badge label="Đang có lệnh VietQR chờ chuyển khoản" tone="warning" />
                  <h3>
                    {payablePendingOrder.stageDescription ?? 'Thanh toán đặt chỗ'} ·{' '}
                    <strong>{bookingMoney(payablePendingOrder.amountVnd, 'VND')}</strong>
                  </h3>
                  <p className={styles.helper}>
                    Nội dung chuyển khoản: <strong className={styles.monoCode}>{payablePendingOrder.transferContent}</strong>
                  </p>
                </div>
                <Button tone={booking.bookingStatus === 'Draft' && booking.contractStatus !== 'Accepted' ? 'secondary' : 'primary'} autoWidth onClick={() => reopenMatchingPending(payablePendingOrder)}>
                  Mở lại mã VietQR đang chờ
                </Button>
              </div>
            </div>
          )}

          {pendingOrder && pendingOrder.stale && (
            <Notice title="Lệnh VietQR trước đã lệch với số dư hiện tại" tone="warning">
              Số dư đặt chỗ đã thay đổi sau khi tạo mã QR cũ ({bookingMoney(pendingOrder.amountVnd, 'VND')}). Không dùng
              lại mã cũ; hãy kiểm tra số tiền mới nhất từ hệ thống bên dưới.
            </Notice>
          )}

          {unresolvedIntent && (
            <Notice title="Yêu cầu tạo mã VietQR trước chưa rõ kết quả" tone="warning">
              <p>
                Hệ thống đang giữ nguyên yêu cầu cho khoản{' '}
                <strong>{bookingMoney(unresolvedIntent.expectedAmountVnd, 'VND')}</strong> để tránh tạo trùng lệnh
                thanh toán. Hãy tải lại trạng thái đặt chỗ trước, hoặc thử lại đúng yêu cầu cũ.
              </p>
              {payablePendingOrder && !matchesPendingAttemptIntent(unresolvedIntent, payablePendingOrder) && (
                <p>Mã VietQR đang chờ bên trên thuộc khoản khác. Yêu cầu trước vẫn được giữ lại; không chuyển khoản lần nữa khi chưa đối chiếu kết quả.</p>
              )}
              {storageUnavailable && (
                <p className={styles.helper}>
                  Trình duyệt chưa lưu được yêu cầu này. Giữ trang đang mở và kiểm tra kết quả trước khi thử lại.
                </p>
              )}
              <div className={styles.actions}>
                <Button tone="secondary" size="compact" autoWidth disabled={busy} onClick={handleReloadAll}>
                  Tải lại để kiểm tra lệnh đã tạo
                </Button>
                <Button autoWidth busy={busy} disabled={busy} onClick={() => void startCheckout(true)}>
                  {busy
                    ? 'Đang đối chiếu yêu cầu cũ…'
                    : `Thử lại đúng yêu cầu ${bookingMoney(unresolvedIntent.expectedAmountVnd, 'VND')}`}
                </Button>
              </div>
            </Notice>
          )}

          {!payablePendingOrder && !unresolvedIntent && recommended && (
            <div className={styles.payableSummary}>
              <div className={styles.payableCopy}>
                <span className={styles.payableEyebrow}>Thanh toán trực tuyến qua VietQR (VND)</span>
                <h3>
                  {selectedLabel} · <strong>{bookingMoney(selectedAmountVnd, 'VND')}</strong>
                </h3>
                <p className={styles.helper}>
                  {selectedDueAt ? `Hạn thanh toán đợt: ${bookingWhen(selectedDueAt)}. ` : ''}
                  {options.holdExpiresAt && options.bookingStatus === 'Draft'
                    ? `Hạn giữ chỗ: ${bookingWhen(options.holdExpiresAt)}.`
                    : ''}
                </p>
              </div>

              {canSwitchToFull && (
                <div className={styles.choiceSwitch} role="radiogroup" aria-label="Chọn khoản thanh toán VietQR">
                  <label className={styles.choiceOption}>
                    <input
                      type="radio"
                      name={`vietqr-choice-${booking.bookingId}`}
                      checked={choiceMode === 'RECOMMENDED'}
                      disabled={busy || isResolvingUnknown}
                      onChange={() => setChoiceMode('RECOMMENDED')}
                    />
                    <span>
                      <strong>{recommended.label}</strong> · {bookingMoney(recommended.amountVnd, 'VND')}
                    </span>
                  </label>
                  <label className={styles.choiceOption}>
                    <input
                      type="radio"
                      name={`vietqr-choice-${booking.bookingId}`}
                      checked={choiceMode === 'FULL'}
                      disabled={busy || isResolvingUnknown}
                      onChange={() => setChoiceMode('FULL')}
                    />
                    <span>
                      <strong>Thanh toán số tiền còn được thu</strong> ·{' '}
                      {bookingMoney(options.fullPaymentOption?.amountVnd ?? options.outstandingBalanceVnd, 'VND')}
                    </span>
                  </label>
                </div>
              )}

              <div className={styles.actions}>
                <Button tone={booking.bookingStatus === 'Draft' && booking.contractStatus !== 'Accepted' ? 'secondary' : 'primary'} autoWidth busy={busy} disabled={busy} onClick={() => void startCheckout(false)}>
                  {busy
                    ? 'Đang tạo mã VietQR…'
                    : `Thanh toán qua VietQR · ${bookingMoney(selectedAmountVnd, 'VND')}`}
                </Button>
                <Button tone="secondary" size="compact" autoWidth disabled={busy} onClick={handleReloadAll}>
                  Làm mới số dư
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      {error && (
        <Notice title={balanceChanged ? 'Số dư đặt chỗ vừa thay đổi' : 'Chưa thể tạo mã VietQR'} tone={balanceChanged ? 'warning' : 'error'}>
          <p>{error}</p>
          <div className={styles.actions}>
            <Button tone="secondary" size="compact" autoWidth onClick={handleReloadAll}>
              Tải lại thông tin đặt chỗ
            </Button>
          </div>
        </Notice>
      )}

      {activeOrder && (
        <VietQrCheckoutModal
          order={activeOrder}
          onClose={() => {
            setActiveOrder(null)
            onBookingReload()
            optionsQuery.retry()
          }}
          onPaid={() => {
            vietQrAttemptStorage.clear(userId, booking.bookingId)
            setUnresolvedIntent(null)
          }}
        />
      )}
    </div>
  )
}
