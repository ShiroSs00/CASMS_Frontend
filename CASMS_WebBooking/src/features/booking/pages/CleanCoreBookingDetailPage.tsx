import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate, useParams } from 'react-router'
import { Badge, Button, Field, Loading, Modal, Notice, Panel } from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { getCleanCoreServerNowMs } from '@/shared/api/clean-core-session'
import {
  BOOKING_STATUS_LABELS,
  cancelCleanCoreBooking,
  computePaymentDeadlineMs,
  evaluateCancelActionGuard,
  getBookingHoldDeadlineMs,
  getCleanCoreBookingDetail,
  getCleanCoreBookingProvisioningStatus,
  listCleanCoreBookingEntitlements,
  PAYMENT_STATUS_LABELS,
  resolvePaymentDisplayMode,
  type BookingDetail,
  type BookingEntitlementView,
  type BookingProvisioningStatusView,
} from '../api/clean-core-bookings-api'
import {
  evaluateBookerPassengerQrEligibility,
  issuePassengerQr,
  revokePassengerQr,
  type QrIssueResponse,
} from '../api/clean-core-passenger-api'
import { LocalQrSvg } from '../components/LocalQrSvg'
import { getCleanCoreCountryLabel } from '@/shared/lib/clean-core-countries'
import { formatCountdownMs, formatDateTimeIct, formatLocalDateVn, formatOperationalStatusLabel, formatVnd } from '../lib/clean-core-format'
import styles from './CleanCoreBooking.module.css'

const POLL_BACKOFF_MS = [5000, 8000, 12000, 15000, 20000, 30000]
const MAX_AUTO_POLLS = 35

export function CleanCoreBookingDetailPage({ isAuthenticated }: { isAuthenticated: boolean }) {
  const { bookingId } = useParams<{ bookingId: string }>()
  const navigate = useNavigate()
  const location = useLocation()

  const priceDiffNote = (location.state as { priceDiffNote?: string } | null)?.priceDiffNote ?? null

  const [booking, setBooking] = useState<BookingDetail | null>(null)
  const [entitlements, setEntitlements] = useState<readonly BookingEntitlementView[] | null>(null)
  const [provisioning, setProvisioning] = useState<BookingProvisioningStatusView | null>(null)
  const [settledKey, setSettledKey] = useState('')
  const [reloadTick, setReloadTick] = useState(0)
  const [checkingPayment, setCheckingPayment] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [forbidden, setForbidden] = useState(false)
  const [qrImgFailed, setQrImgFailed] = useState(false)
  const [copiedField, setCopiedField] = useState<string | null>(null)
  const [nowMs, setNowMs] = useState(() => getCleanCoreServerNowMs())

  // Cancel modal state
  const [cancelOpen, setCancelOpen] = useState(false)
  const [cancelReason, setCancelReason] = useState('')
  const [cancelling, setCancelling] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)
  const [passengerQrById, setPassengerQrById] = useState<Record<string, QrIssueResponse>>({})
  const [qrBusyPassengerId, setQrBusyPassengerId] = useState<string | null>(null)
  const [qrErrorByPassengerId, setQrErrorByPassengerId] = useState<Record<string, string>>({})
  const [refreshError, setRefreshError] = useState<string | null>(null)

  const pollCountRef = useRef(0)
  const inFlightRef = useRef(false)
  const lastBookingStatusRef = useRef<string | null>(null)

  const requestKey = `${bookingId ?? ''}|${reloadTick}`
  const loading = Boolean(bookingId && isAuthenticated) && settledKey !== requestKey

  const refreshBookingSilent = useCallback(async (signal?: AbortSignal, opts?: { background?: boolean }) => {
    if (!bookingId || inFlightRef.current) return
    inFlightRef.current = true
    if (!opts?.background) setCheckingPayment(true)
    try {
      const data = await getCleanCoreBookingDetail({ bookingId, signal })
      if (signal?.aborted) return
      const transitionedToConfirmed =
        lastBookingStatusRef.current !== null
        && lastBookingStatusRef.current !== 'CONFIRMED'
        && data.bookingStatus === 'CONFIRMED'
      lastBookingStatusRef.current = data.bookingStatus
      setBooking(data)
      if (transitionedToConfirmed) {
        listCleanCoreBookingEntitlements({ bookingId, signal })
          .then(list => { if (!signal?.aborted) setEntitlements(list) })
          .catch(() => {})
        getCleanCoreBookingProvisioningStatus({ bookingId, signal })
          .then(status => { if (!signal?.aborted) setProvisioning(status) })
          .catch(() => {})
      }
      setError(null)
      setRefreshError(null)
      setForbidden(false)
      setNowMs(getCleanCoreServerNowMs())
    } catch (err) {
      if (signal?.aborted) return
      if (err instanceof CleanCoreApiError) {
        if (err.kind === 'abort') return
        if (err.status === 403) {
          setForbidden(true)
          setError('Bạn không có quyền xem đơn đặt chỗ này.')
        } else {
          // Keep existing booking & active QR mounted on transient poll failure
          setRefreshError(err.message)
        }
      } else {
        setRefreshError('Không thể cập nhật trạng thái đơn lúc này. Thông tin hiện tại vẫn được giữ nguyên.')
      }
    } finally {
      inFlightRef.current = false
      if (!opts?.background) setCheckingPayment(false)
    }
  }, [bookingId])

  // Initial load of booking detail + optional entitlements & provisioning status
  useEffect(() => {
    if (!bookingId || !isAuthenticated) return
    const controller = new AbortController()
    pollCountRef.current = 0

    getCleanCoreBookingDetail({ bookingId, signal: controller.signal })
      .then(data => {
        if (controller.signal.aborted) return
        lastBookingStatusRef.current = data.bookingStatus
        setBooking(data)
        setError(null)
        setForbidden(false)
        setQrImgFailed(false)
        setNowMs(getCleanCoreServerNowMs())
        setSettledKey(requestKey)
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError) {
          if (err.kind === 'abort') return
          if (err.status === 403) {
            setForbidden(true)
            setError('Bạn không có quyền xem đơn đặt chỗ này.')
          } else {
            setError(err.message)
          }
        } else {
          setError('Không thể tải chi tiết đơn đặt chỗ.')
        }
        setSettledKey(requestKey)
      })

    listCleanCoreBookingEntitlements({ bookingId, signal: controller.signal })
      .then(list => {
        if (!controller.signal.aborted) setEntitlements(list)
      })
      .catch(() => {
        // Optional or role-restricted
      })

    getCleanCoreBookingProvisioningStatus({ bookingId, signal: controller.signal })
      .then(status => {
        if (!controller.signal.aborted) setProvisioning(status)
      })
      .catch(() => {
        // Optional or role-restricted
      })

    return () => controller.abort()
  }, [bookingId, isAuthenticated, requestKey])

  // 1-second absolute clock ticker while pending payment
  const paymentDeadlineMs = useMemo(() => (booking ? computePaymentDeadlineMs(booking) : null), [booking])
  const holdDeadlineMs = useMemo(() => (booking ? getBookingHoldDeadlineMs(booking) : null), [booking])
  useEffect(() => {
    if (!booking || booking.bookingStatus !== 'PENDING_PAYMENT') return
    const interval = window.setInterval(() => {
      setNowMs(getCleanCoreServerNowMs())
    }, 1000)
    return () => window.clearInterval(interval)
  }, [booking])

  // Bounded backoff polling while PENDING_PAYMENT + UNPAID; pauses when tab hidden, refreshes on tab return
  useEffect(() => {
    if (!booking || booking.bookingStatus !== 'PENDING_PAYMENT' || booking.paymentStatus !== 'UNPAID') return

    let timer: number | null = null
    let cancelled = false

    const scheduleNext = () => {
      if (cancelled || document.hidden || pollCountRef.current >= MAX_AUTO_POLLS) return
      const delay = POLL_BACKOFF_MS[Math.min(pollCountRef.current, POLL_BACKOFF_MS.length - 1)]
      timer = window.setTimeout(async () => {
        if (cancelled || document.hidden) return
        pollCountRef.current += 1
        await refreshBookingSilent(undefined, { background: true })
        scheduleNext()
      }, delay)
    }

    const onVisibilityChange = () => {
      if (document.hidden) {
        if (timer !== null) {
          window.clearTimeout(timer)
          timer = null
        }
      } else if (!cancelled) {
        void refreshBookingSilent(undefined, { background: true }).then(() => scheduleNext())
      }
    }

    scheduleNext()
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      cancelled = true
      if (timer !== null) window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [booking?.bookingStatus, booking?.paymentStatus, refreshBookingSilent]) // eslint-disable-line react-hooks/exhaustive-deps

  // Trigger ONE readback when clock crosses payment instruction deadline and ONE when crossing hold deadline
  const payDeadlineReadbackKeyRef = useRef<string | null>(null)
  const holdDeadlineReadbackKeyRef = useRef<string | null>(null)
  useEffect(() => {
    if (!booking || booking.bookingStatus !== 'PENDING_PAYMENT') {
      payDeadlineReadbackKeyRef.current = null
      holdDeadlineReadbackKeyRef.current = null
      return
    }
    if (paymentDeadlineMs !== null && nowMs >= paymentDeadlineMs) {
      const key = `${booking.id}|${booking.revision}|pay|${paymentDeadlineMs}`
      if (payDeadlineReadbackKeyRef.current !== key) {
        payDeadlineReadbackKeyRef.current = key
        void refreshBookingSilent()
      }
    }
    if (holdDeadlineMs !== null && nowMs >= holdDeadlineMs) {
      const key = `${booking.id}|${booking.revision}|hold|${holdDeadlineMs}`
      if (holdDeadlineReadbackKeyRef.current !== key) {
        holdDeadlineReadbackKeyRef.current = key
        void refreshBookingSilent()
      }
    }
  }, [booking, holdDeadlineMs, nowMs, paymentDeadlineMs, refreshBookingSilent])

  if (!bookingId) return <Navigate to="/my-bookings" replace />
  if (!isAuthenticated) {
    return <Navigate to={`/login?next=${encodeURIComponent(`/my-bookings/${bookingId}`)}`} replace />
  }

  async function handleCopyField(fieldKey: string, text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedField(fieldKey)
      window.setTimeout(() => setCopiedField(prev => (prev === fieldKey ? null : prev)), 2500)
    } catch {
      // Clipboard API may be unavailable
    }
  }

  async function handleIssueBookerPassengerQr(passengerId: string) {
    if (!booking || qrBusyPassengerId) return
    setQrBusyPassengerId(passengerId)
    setQrErrorByPassengerId(prev => ({ ...prev, [passengerId]: '' }))
    try {
      const issued = await issuePassengerQr({ bookingId: booking.id, passengerId })
      setPassengerQrById(prev => ({ ...prev, [passengerId]: issued }))
    } catch (err) {
      setQrErrorByPassengerId(prev => ({
        ...prev,
        [passengerId]: err instanceof CleanCoreApiError ? err.message : 'Chưa thể cấp mã lên tàu lúc này.',
      }))
    } finally {
      setQrBusyPassengerId(null)
    }
  }

  async function handleRevokeBookerPassengerQr(passengerId: string) {
    if (!booking || qrBusyPassengerId) return
    setQrBusyPassengerId(passengerId)
    setQrErrorByPassengerId(prev => ({ ...prev, [passengerId]: '' }))
    try {
      await revokePassengerQr({ bookingId: booking.id, passengerId })
      setPassengerQrById(prev => {
        const next = { ...prev }
        delete next[passengerId]
        return next
      })
    } catch (err) {
      setQrErrorByPassengerId(prev => ({
        ...prev,
        [passengerId]: err instanceof CleanCoreApiError ? err.message : 'Chưa thể thu hồi mã lên tàu lúc này.',
      }))
    } finally {
      setQrBusyPassengerId(null)
    }
  }

  async function handleCancelConfirm() {
    if (!booking || cancelling) return
    setCancelling(true)
    setCancelError(null)
    try {
      const updated = await cancelCleanCoreBooking({
        bookingId: booking.id,
        revision: booking.revision,
        reason: cancelReason,
      })
      setBooking(updated)
      setCancelOpen(false)
      setCancelReason('')
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.status === 409) {
        setCancelError(err.message)
        // Reload fresh booking detail immediately; NEVER auto-increment revision or auto-retry cancel
        await refreshBookingSilent()
        if (
          err.code === 'HOLD_EXPIRED'
          || err.code === 'PAYMENT_EXCEPTION_REQUIRES_RECONCILIATION'
          || lastBookingStatusRef.current !== 'PENDING_PAYMENT'
        ) {
          setCancelOpen(false)
        }
      } else {
        setCancelError(err instanceof CleanCoreApiError ? err.message : 'Không thể hủy đơn lúc này.')
      }
    } finally {
      setCancelling(false)
    }
  }

  if (loading) {
    return (
      <div className={styles.container}>
        <Loading label="Đang tải chi tiết đơn đặt chỗ…" />
      </div>
    )
  }

  if (forbidden || error || !booking) {
    return (
      <div className={styles.container}>
        <Notice tone="error" title={forbidden ? 'Không có quyền truy cập' : 'Không thể tải đơn đặt chỗ'}>
          <p style={{ margin: '0 0 12px' }}>{error ?? 'Không tìm thấy đơn đặt chỗ.'}</p>
          <div className={styles.actionRow}>
            <Button type="button" tone="secondary" autoWidth onClick={() => navigate('/my-bookings')}>
              Về danh sách đơn của tôi
            </Button>
            {!forbidden && (
              <Button type="button" tone="primary" autoWidth onClick={() => setReloadTick(t => t + 1)}>
                Thử tải lại
              </Button>
            )}
          </div>
        </Notice>
      </div>
    )
  }

  const { mode: payMode, guard: payGuard, recoveryMessage } = resolvePaymentDisplayMode(booking, qrImgFailed, nowMs)
  const cancelGuard = evaluateCancelActionGuard(booking, nowMs)
  const canCancel = cancelGuard.canCancel
  const remainingPayMs = paymentDeadlineMs !== null ? Math.max(0, paymentDeadlineMs - nowMs) : null
  const remainingHoldMs = holdDeadlineMs !== null ? Math.max(0, holdDeadlineMs - nowMs) : null
  const remainingMs = remainingPayMs ?? remainingHoldMs
  const instruction = booking.paymentInstruction

  return (
    <div className={styles.container}>
      <header className={styles.pageHeader}>
        <div className={styles.actionRow}>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/my-bookings')}>
            ← Đơn tôi đặt
          </Button>
          <Badge
            label={BOOKING_STATUS_LABELS[booking.bookingStatus]}
            tone={booking.bookingStatus === 'CONFIRMED' ? 'success' : booking.bookingStatus === 'PENDING_PAYMENT' ? 'warning' : 'neutral'}
          />
          {!(booking.bookingStatus === 'PENDING_PAYMENT' && booking.paymentStatus === 'UNPAID') && (
            <Badge
              label={PAYMENT_STATUS_LABELS[booking.paymentStatus]}
              tone={booking.paymentStatus === 'PAID' ? 'success' : booking.paymentStatus === 'UNPAID' ? 'neutral' : 'error'}
            />
          )}
        </div>
        <h1 className={styles.pageHeading}>Đơn đặt chỗ {booking.bookingCode}</h1>
        <p className={styles.pageCruiseTitle}>{booking.cruiseTitle}</p>
        <p className={styles.mutedText}>
          Tàu: <strong>{booking.shipName}</strong> · Khởi hành: <strong className={styles.tabular}>{formatDateTimeIct(booking.departureAt)}</strong> → <strong className={styles.tabular}>{formatDateTimeIct(booking.returnAt)}</strong>
        </p>
      </header>

      {refreshError && (
        <Notice tone="warning" title="Tạm thời chưa đồng bộ được trạng thái mới nhất">
          <div className={styles.actionRow} style={{ justifyContent: 'space-between' }}>
            <span>{refreshError}</span>
            <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => void refreshBookingSilent()}>
              Kiểm tra lại
            </Button>
          </div>
        </Notice>
      )}

      {priceDiffNote && (
        <Notice tone="warning" title="Lưu ý chênh lệch số tiền khi tạo đơn">
          {priceDiffNote}
        </Notice>
      )}

      {booking.bookingStatus === 'CONFIRMED' && booking.paymentStatus === 'PAID' && (
        <Notice tone="success" title="Đơn đặt chỗ đã được xác nhận và thanh toán">
          <p style={{ margin: '0 0 10px' }}>
            Hệ thống đã ghi nhận thanh toán đầy đủ ({formatVnd(booking.paidAmountVnd)}).
            {booking.activeEntitlementCount > 0
              ? ' Hành khách tham gia chuyến có thể xem lịch trình, quyền lợi và sơ đồ tàu tại mục Chuyến tôi tham gia.'
              : ' Bạn có thể theo dõi danh sách phòng, hành khách và tình trạng liên kết tài khoản của đơn ngay trên trang này.'}
          </p>
          {booking.activeEntitlementCount > 0 && (
            <Button type="button" tone="primary" size="compact" autoWidth onClick={() => navigate(`/my-trips/${booking.id}`)}>
              Xem chuyến tôi tham gia
            </Button>
          )}
        </Notice>
      )}

      {(booking.paymentStatus === 'EXCEPTION' || booking.paymentStatus === 'REFUND_REQUIRED') && (
        <Notice tone="error" title="Giao dịch cần đối soát">
          {booking.paymentStatus === 'REFUND_REQUIRED'
            ? 'Giao dịch đang trong diện cần xử lý hoàn tiền và đối soát bởi bộ phận tài chính. Vui lòng không chuyển khoản lại.'
            : 'Hệ thống ghi nhận giao dịch cần đối soát thêm. Vui lòng không chuyển khoản lại và liên hệ bộ phận hỗ trợ kèm mã đơn.'}
        </Notice>
      )}

      <div className={styles.twoColLayout}>
        <div className={styles.mainStack}>
          {/* Payment Instruction Block */}
          {booking.bookingStatus === 'PENDING_PAYMENT' && (
            <Panel
              title={
                payMode === 'qr_ready' || payMode === 'manual_transfer_available'
                  ? 'Hướng dẫn chuyển khoản giữ chỗ'
                  : 'Trạng thái thanh toán giữ chỗ'
              }
              subtitle={
                payMode === 'qr_ready' || payMode === 'manual_transfer_available'
                  ? 'Vui lòng chuyển đúng số tiền và đúng nội dung chuyển khoản trước khi hết hạn giữ chỗ.'
                  : undefined
              }
            >
              <div style={{ display: 'grid', gap: 14 }}>
                <div className={styles.actionRow}>
                  {remainingMs !== null && !payGuard.isExpiredByClock && (
                    <span className={styles.countdownPill}>
                      {remainingPayMs !== null && holdDeadlineMs !== null && paymentDeadlineMs !== null && paymentDeadlineMs < holdDeadlineMs
                        ? `Hiệu lực hướng dẫn thanh toán: ${formatCountdownMs(remainingPayMs)}`
                        : `Thời gian giữ chỗ còn lại: ${formatCountdownMs(remainingMs)}`}
                    </span>
                  )}
                  {booking.holdExpiresAt && (
                    <span className={styles.mutedText}>
                      Hạn giữ chỗ: <strong className={styles.tabular}>{formatDateTimeIct(booking.holdExpiresAt)}</strong>
                    </span>
                  )}
                </div>

                {payMode === 'blocked' && recoveryMessage && (
                  <Notice tone="warning" title={payGuard.isExpiredByClock ? 'Đang kiểm tra thời hạn giữ chỗ' : 'Tạm khóa hướng dẫn thanh toán'}>
                    {recoveryMessage}
                  </Notice>
                )}

                {payMode === 'incomplete_recovery' && recoveryMessage && (
                  <Notice tone="warning" title="Chưa thể hiển thị đầy đủ thông tin chuyển khoản">
                    {recoveryMessage}
                  </Notice>
                )}

                {payMode === 'qr_ready' && instruction && instruction.qrUrl && (
                  <div className={styles.paymentBox}>
                    <div style={{ display: 'grid', gap: 8 }}>
                      <div>Ngân hàng: <strong>{instruction.bankName}</strong></div>
                      <div>Chủ tài khoản: <strong>{instruction.accountName}</strong></div>
                      <div>
                        Số tài khoản (đã che): <strong className={styles.tabular}>{instruction.accountNumberMasked}</strong>
                      </div>
                      <div className={styles.actionRow}>
                        <span>
                          Số tiền cần chuyển: <strong className={styles.priceHighlight}>{formatVnd(instruction.expectedAmountVnd)}</strong>
                        </span>
                        <Button
                          type="button"
                          tone="secondary"
                          size="compact"
                          autoWidth
                          onClick={() => void handleCopyField('amount', String(instruction.expectedAmountVnd))}
                        >
                          {copiedField === 'amount' ? 'Đã sao chép' : 'Sao chép số tiền'}
                        </Button>
                      </div>
                      <div className={styles.actionRow}>
                        <span>
                          Nội dung chuyển khoản: <strong className={styles.tabular}>{instruction.paymentReference}</strong>
                        </span>
                        <Button
                          type="button"
                          tone="secondary"
                          size="compact"
                          autoWidth
                          onClick={() => void handleCopyField('ref', instruction.paymentReference)}
                        >
                          {copiedField === 'ref' ? 'Đã sao chép' : 'Sao chép nội dung'}
                        </Button>
                      </div>
                      {instruction.expiresAt && (
                        <div className={styles.mutedText}>
                          Hiệu lực hướng dẫn đến: <strong className={styles.tabular}>{formatDateTimeIct(instruction.expiresAt)}</strong>
                        </div>
                      )}
                    </div>

                    <div className={styles.qrFrame}>
                      <img
                        src={instruction.qrUrl}
                        alt="Mã QR chuyển khoản ngân hàng cho đơn đặt chỗ"
                        className={styles.qrImage}
                        onError={() => setQrImgFailed(true)}
                      />
                      <span className={styles.mutedText}>Quét bằng ứng dụng ngân hàng</span>
                    </div>
                  </div>
                )}

                {payMode === 'manual_transfer_available' && instruction && instruction.accountNumber && (
                  <div style={{ display: 'grid', gap: 10 }}>
                    <Notice tone="info" title="Chuyển khoản theo thông tin tài khoản">
                      Ảnh QR hiện chưa hiển thị được. Bạn có thể sao chép đầy đủ thông tin tài khoản, số tiền và nội dung chuyển khoản bên dưới.
                    </Notice>
                    <div>Ngân hàng: <strong>{instruction.bankName}</strong></div>
                    <div>Chủ tài khoản: <strong>{instruction.accountName}</strong></div>
                    <div className={styles.actionRow}>
                      <span>
                        Số tài khoản: <strong className={styles.tabular}>{instruction.accountNumber}</strong>
                      </span>
                      <Button
                        type="button"
                        tone="secondary"
                        size="compact"
                        autoWidth
                        onClick={() => void handleCopyField('account', instruction.accountNumber!)}
                      >
                        {copiedField === 'account' ? 'Đã sao chép' : 'Sao chép số tài khoản'}
                      </Button>
                    </div>
                    <div className={styles.actionRow}>
                      <span>
                        Số tiền cần chuyển: <strong className={styles.priceHighlight}>{formatVnd(instruction.expectedAmountVnd)}</strong>
                      </span>
                      <Button
                        type="button"
                        tone="secondary"
                        size="compact"
                        autoWidth
                        onClick={() => void handleCopyField('amount', String(instruction.expectedAmountVnd))}
                      >
                        {copiedField === 'amount' ? 'Đã sao chép' : 'Sao chép số tiền'}
                      </Button>
                    </div>
                    <div className={styles.actionRow}>
                      <span>
                        Nội dung chuyển khoản: <strong className={styles.tabular}>{instruction.paymentReference}</strong>
                      </span>
                      <Button
                        type="button"
                        tone="secondary"
                        size="compact"
                        autoWidth
                        onClick={() => void handleCopyField('ref', instruction.paymentReference)}
                      >
                        {copiedField === 'ref' ? 'Đã sao chép' : 'Sao chép nội dung'}
                      </Button>
                    </div>
                  </div>
                )}

                <div className={styles.actionRow}>
                  <Button
                    type="button"
                    tone="primary"
                    autoWidth
                    busy={checkingPayment}
                    onClick={() => void refreshBookingSilent()}
                  >
                    {checkingPayment ? 'Đang kiểm tra…' : 'Kiểm tra thanh toán'}
                  </Button>
                  <Button
                    type="button"
                    tone="secondary"
                    autoWidth
                    disabled={checkingPayment}
                    onClick={() => {
                      setQrImgFailed(false)
                      void refreshBookingSilent()
                    }}
                  >
                    Tải lại hướng dẫn thanh toán
                  </Button>
                  {canCancel && (
                    <Button type="button" tone="danger" autoWidth onClick={() => setCancelOpen(true)}>
                      Hủy giữ chỗ
                    </Button>
                  )}
                </div>
                {!canCancel && cancelGuard.hasPaymentException && cancelGuard.blockReason && (
                  <p className={styles.mutedText} style={{ margin: 0 }}>
                    {cancelGuard.blockReason}
                  </p>
                )}
              </div>
            </Panel>
          )}

          {/* Rooms & Passengers mapped by bookingRoomId */}
          <Panel title="Phòng & hành khách theo đơn">
            <div style={{ display: 'grid', gap: 12 }}>
              {booking.rooms.map(room => {
                const roomPassengers = booking.passengers.filter(p => p.bookingRoomId === room.id)
                return (
                  <div key={room.id} className={styles.passengerCard}>
                    <div className={styles.metaRow}>
                      <strong>Phòng {room.cabinCode} — {room.cabinTypeName}</strong>
                      <span className={styles.priceValue}>{formatVnd(room.roomPriceSnapshotVnd)}</span>
                    </div>
                    <ul className={styles.benefitList}>
                      {roomPassengers.map(p => {
                        const bookerQr = evaluateBookerPassengerQrEligibility(booking, p)
                        const issuedQr = passengerQrById[p.id] ?? null
                        const qrErr = qrErrorByPassengerId[p.id] ?? ''
                        const qrBusy = qrBusyPassengerId === p.id
                        return (
                          <li key={p.id}>
                            <strong>{p.fullName}</strong>
                            {p.dateOfBirth ? ` · Sinh ngày ${formatLocalDateVn(p.dateOfBirth)}` : ''}
                            {p.nationality ? ` · Quốc tịch ${getCleanCoreCountryLabel(p.nationality)}` : ''}
                            {booking.bookingStatus === 'CONFIRMED' && booking.paymentStatus === 'PAID' && (
                              <div style={{ display: 'grid', gap: 8, marginTop: 6 }}>
                                <div className={styles.mutedText}>
                                  Vé lên tàu: {bookerQr.reason}
                                </div>
                                {bookerQr.canManageByBackend && bookerQr.canRenderScannableQr && (
                                  <div className={styles.actionRow}>
                                    <Button
                                      type="button"
                                      tone={issuedQr ? 'secondary' : 'primary'}
                                      size="compact"
                                      autoWidth
                                      busy={qrBusy}
                                      disabled={Boolean(qrBusyPassengerId)}
                                      onClick={() => void handleIssueBookerPassengerQr(p.id)}
                                    >
                                      {issuedQr ? 'Cấp lại mã lên tàu' : 'Hiển thị mã lên tàu'}
                                    </Button>
                                    {issuedQr && (
                                      <Button
                                        type="button"
                                        tone="text"
                                        size="compact"
                                        autoWidth
                                        disabled={Boolean(qrBusyPassengerId)}
                                        onClick={() => void handleRevokeBookerPassengerQr(p.id)}
                                      >
                                        Thu hồi mã
                                      </Button>
                                    )}
                                  </div>
                                )}
                                {qrErr && (
                                  <Notice tone="error" title="Không thể xử lý mã lên tàu">
                                    {qrErr}
                                  </Notice>
                                )}
                                {issuedQr && (
                                  <div style={{ display: 'grid', gap: 6, justifyItems: 'start', paddingTop: 4 }}>
                                    <LocalQrSvg
                                      value={issuedQr.qrToken}
                                      label={`Mã lên tàu của hành khách ${p.fullName}`}
                                      sizePx={168}
                                    />
                                    <span className={styles.mutedText}>
                                      Mã lên tàu riêng của hành khách (khác mã chuyển khoản ngân hàng)
                                      {issuedQr.expiresAt ? ` · Hiệu lực đến ${formatDateTimeIct(issuedQr.expiresAt)}` : ''}.
                                    </span>
                                  </div>
                                )}
                              </div>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                )
              })}
            </div>
          </Panel>

          {/* Entitlements */}
          {entitlements && entitlements.length > 0 && (
            <Panel title="Quyền lợi của đơn">
              <ul className={styles.benefitList}>
                {entitlements.map(ent => (
                  <li key={ent.id}>
                    <strong>{ent.offeringName}</strong> · Trạng thái: {formatOperationalStatusLabel(ent.status)}
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          {/* Provisioning status (customer-safe projection, zero lastError / unmasked phone) */}
          {provisioning && (
            <Panel
              title="Trạng thái liên kết tài khoản hành khách"
              subtitle="Hiển thị độc lập với trạng thái thanh toán và quyền lợi dịch vụ."
            >
              <div style={{ display: 'grid', gap: 8 }}>
                <div className={styles.mutedText}>
                  Trạng thái xử lý: <strong>{formatOperationalStatusLabel(provisioning.taskStatus)}</strong>
                  {provisioning.emailNotification?.recipientMasked
                    ? ` · Email thông báo: ${provisioning.emailNotification.recipientMasked} (${formatOperationalStatusLabel(provisioning.emailNotification.status)})`
                    : ''}
                </div>
                {provisioning.passengers.length > 0 && (
                  <ul className={styles.benefitList}>
                    {provisioning.passengers.map(p => {
                      const isConflict = p.linkStatus === 'IDENTITY_CONFLICT' || p.provisioningStatus === 'IDENTITY_CONFLICT'
                      const needsVerify = !isConflict && (p.linkStatus === 'PENDING_VERIFICATION' || p.provisioningStatus === 'VERIFICATION_REQUIRED')
                      return (
                        <li key={p.bookingPassengerId}>
                          <strong>{p.fullName}</strong>
                          {p.maskedPhone ? ` (${p.maskedPhone})` : ''} · Liên kết:{' '}
                          <Badge
                            label={formatOperationalStatusLabel(p.linkStatus)}
                            tone={isConflict ? 'error' : needsVerify ? 'warning' : 'success'}
                          />{' '}
                          · Tài khoản:{' '}
                          <Badge
                            label={formatOperationalStatusLabel(p.provisioningStatus)}
                            tone={isConflict ? 'error' : needsVerify ? 'warning' : 'neutral'}
                          />
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            </Panel>
          )}
        </div>

        <aside className={styles.stickyAside}>
          <Panel title="Chi tiết giá đặt chỗ">
            <ul className={styles.summaryList}>
              <li className={styles.summaryRow}>
                <span>Gói dịch vụ</span>
                <strong>{booking.packageName}</strong>
              </li>
              <li className={styles.summaryRow}>
                <span>Tổng tiền phòng</span>
                <span className={styles.priceValue}>{formatVnd(booking.roomTotalVnd)}</span>
              </li>
              <li className={styles.summaryRow}>
                <span>Gói ({formatVnd(booking.packageUnitPriceVnd)} × {booking.passengerCount})</span>
                <span className={styles.priceValue}>{formatVnd(booking.packageTotalVnd)}</span>
              </li>
              <li className={`${styles.summaryRow} ${styles.summaryTotal}`}>
                <span>Tổng đơn ({booking.currency})</span>
                <span className={styles.tabular}>{formatVnd(booking.totalAmountVnd)}</span>
              </li>
              <li className={styles.summaryRow}>
                <span>Đã thanh toán</span>
                <strong className={styles.tabular}>{formatVnd(booking.paidAmountVnd)}</strong>
              </li>
            </ul>
            <p className={styles.priceNote} style={{ marginTop: 10 }}>
              Giá được chốt theo thời điểm tạo đơn {formatDateTimeIct(booking.createdAt)}.
            </p>
          </Panel>
        </aside>
      </div>

      {cancelOpen && (
        <Modal
          title={`Xác nhận hủy đơn ${booking.bookingCode}`}
          busy={cancelling}
          onClose={() => {
            if (!cancelling) setCancelOpen(false)
          }}
        >
          <div style={{ display: 'grid', gap: 14 }}>
            <Notice tone="warning" title="Lưu ý trước khi hủy giữ chỗ">
              Đơn <strong>{booking.bookingCode}</strong> đang có {booking.rooms.length} phòng trong danh sách giữ chỗ. Sau khi xác nhận hủy, bạn không thể khôi phục đơn đã hủy.
            </Notice>
            {cancelGuard.hasPaymentException && (
              <Notice tone="error" title="Giao dịch đang trong diện đối soát">
                Đơn này đang có ghi nhận thanh toán cần đối soát. Nếu bạn đã chuyển khoản, hãy liên hệ bộ phận hỗ trợ trước khi hủy để đảm bảo quyền lợi đối soát.
              </Notice>
            )}
            {cancelError && (
              <Notice tone="error" title="Không thể hủy đơn">
                {cancelError}
              </Notice>
            )}
            <Field htmlFor="cc-cancel-reason" label="Lý do hủy (không bắt buộc)">
              <input
                id="cc-cancel-reason"
                type="text"
                placeholder="Ví dụ: Thay đổi kế hoạch"
                value={cancelReason}
                onChange={e => setCancelReason(e.target.value)}
                disabled={cancelling}
              />
            </Field>
            <div className={styles.actionRow}>
              <Button type="button" tone="danger" autoWidth busy={cancelling} onClick={() => void handleCancelConfirm()}>
                {cancelling ? 'Đang hủy đơn…' : `Xác nhận hủy ${booking.bookingCode}`}
              </Button>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={cancelling} onClick={() => setCancelOpen(false)}>
                Giữ lại đơn
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
