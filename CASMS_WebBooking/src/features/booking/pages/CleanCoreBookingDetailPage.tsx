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
  isDisplayableUnmaskedAccountNumber,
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
import {
  formatCheckinStatusLabel,
  formatCountdownMs,
  formatCruiseStatusCustomerBadge,
  formatDateTimeIct,
  formatLocalDateVn,
  formatOperationalStatusLabel,
  formatVnd,
  isUuid,
} from '../lib/clean-core-format'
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
  const [entitlementsError, setEntitlementsError] = useState<string | null>(null)
  const [provisioning, setProvisioning] = useState<BookingProvisioningStatusView | null>(null)
  const [provisioningError, setProvisioningError] = useState<string | null>(null)
  const [secondaryReloadTick, setSecondaryReloadTick] = useState(0)
  const [settledKey, setSettledKey] = useState('')
  const [reloadTick, setReloadTick] = useState(0)
  const [checkingPayment, setCheckingPayment] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [forbidden, setForbidden] = useState(false)
  const [qrImgFailed, setQrImgFailed] = useState(false)
  const [copiedField, setCopiedField] = useState<string | null>(null)
  const [copyError, setCopyError] = useState<string | null>(null)
  const [autoPollPaused, setAutoPollPaused] = useState(false)
  const [pollRestartTick, setPollRestartTick] = useState(0)
  const [cancelBannerError, setCancelBannerError] = useState<string | null>(null)
  const [nowMs, setNowMs] = useState(() => getCleanCoreServerNowMs())

  // Cancel modal state
  const [cancelOpen, setCancelOpen] = useState(false)
  const [cancelReason, setCancelReason] = useState('')
  const [cancelling, setCancelling] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)
  const [passengerQrById, setPassengerQrById] = useState<Record<string, QrIssueResponse>>({})
  const [qrBusyPassengerId, setQrBusyPassengerId] = useState<string | null>(null)
  const [qrErrorByPassengerId, setQrErrorByPassengerId] = useState<Record<string, string>>({})
  const [qrRevokedNoticeByPassengerId, setQrRevokedNoticeByPassengerId] = useState<Record<string, string>>({})
  const [revokeQrTarget, setRevokeQrTarget] = useState<{ id: string; fullName: string } | null>(null)
  const [refreshError, setRefreshError] = useState<string | null>(null)

  const pollCountRef = useRef(0)
  const inFlightRef = useRef(false)
  const lastBookingStatusRef = useRef<string | null>(null)
  const lastQrUrlRef = useRef<string | null>(null)

  const validBookingId = isUuid(bookingId)
  const requestKey = `${bookingId ?? ''}|${reloadTick}`
  const loading = Boolean(validBookingId && isAuthenticated) && settledKey !== requestKey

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
      const nextQrUrl = data.paymentInstruction?.qrUrl ?? null
      if (nextQrUrl && nextQrUrl !== lastQrUrlRef.current) {
        lastQrUrlRef.current = nextQrUrl
        setQrImgFailed(false)
      }
      setBooking(data)
      if (transitionedToConfirmed) {
        setSecondaryReloadTick(t => t + 1)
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
    if (!validBookingId || !isAuthenticated) return
    const controller = new AbortController()
    pollCountRef.current = 0

    getCleanCoreBookingDetail({ bookingId, signal: controller.signal })
      .then(data => {
        if (controller.signal.aborted) return
        lastBookingStatusRef.current = data.bookingStatus
        lastQrUrlRef.current = data.paymentInstruction?.qrUrl ?? null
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

    return () => controller.abort()
  }, [bookingId, isAuthenticated, requestKey, validBookingId])

  // Secondary loads: entitlements & passenger account provisioning (surface errors instead of swallowing silently)
  const bookingStatusForSecondary = booking?.bookingStatus ?? null
  useEffect(() => {
    if (!validBookingId || !isAuthenticated || !bookingStatusForSecondary || bookingStatusForSecondary === 'PENDING_PAYMENT') {
      return
    }
    const controller = new AbortController()

    listCleanCoreBookingEntitlements({ bookingId, signal: controller.signal })
      .then(list => {
        if (controller.signal.aborted) return
        setEntitlements(list)
        setEntitlementsError(null)
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && (err.kind === 'abort' || err.status === 403 || err.status === 404)) {
          return
        }
        setEntitlementsError(
          err instanceof CleanCoreApiError
            ? err.message
            : 'Chưa thể tải danh sách quyền lợi của đơn lúc này.',
        )
      })

    getCleanCoreBookingProvisioningStatus({ bookingId, signal: controller.signal })
      .then(status => {
        if (controller.signal.aborted) return
        setProvisioning(status)
        setProvisioningError(null)
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && (err.kind === 'abort' || err.status === 403 || err.status === 404)) {
          return
        }
        setProvisioningError(
          err instanceof CleanCoreApiError
            ? err.message
            : 'Chưa thể tải trạng thái liên kết tài khoản hành khách lúc này.',
        )
      })

    return () => controller.abort()
  }, [bookingId, bookingStatusForSecondary, isAuthenticated, reloadTick, secondaryReloadTick, validBookingId])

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
      if (cancelled || document.hidden) return
      if (pollCountRef.current >= MAX_AUTO_POLLS) {
        setAutoPollPaused(true)
        return
      }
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
  }, [booking?.bookingStatus, booking?.paymentStatus, pollRestartTick, refreshBookingSilent]) // eslint-disable-line react-hooks/exhaustive-deps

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
    setCopyError(null)
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text)
      } else {
        const area = document.createElement('textarea')
        area.value = text
        area.setAttribute('readonly', '')
        area.style.position = 'fixed'
        area.style.opacity = '0'
        document.body.appendChild(area)
        area.select()
        const ok = document.execCommand('copy')
        document.body.removeChild(area)
        if (!ok) throw new Error('copy_failed')
      }
      setCopiedField(fieldKey)
      window.setTimeout(() => setCopiedField(prev => (prev === fieldKey ? null : prev)), 2500)
    } catch {
      setCopyError('Trình duyệt không cho phép sao chép tự động. Vui lòng bôi đen và sao chép thủ công.')
    }
  }

  async function handleIssueBookerPassengerQr(passengerId: string) {
    if (!booking || qrBusyPassengerId) return
    setQrBusyPassengerId(passengerId)
    setQrErrorByPassengerId(prev => ({ ...prev, [passengerId]: '' }))
    setQrRevokedNoticeByPassengerId(prev => ({ ...prev, [passengerId]: '' }))
    try {
      const issued = await issuePassengerQr({ bookingId: booking.id, passengerId })
      setPassengerQrById(prev => ({ ...prev, [passengerId]: issued }))
    } catch (err) {
      setQrErrorByPassengerId(prev => ({
        ...prev,
        [passengerId]: err instanceof CleanCoreApiError ? err.message : 'Chưa thể cấp mã lên tàu lúc này.',
      }))
      if (err instanceof CleanCoreApiError && err.code === 'QR_UNAVAILABLE') {
        void refreshBookingSilent()
      }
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
      setQrRevokedNoticeByPassengerId(prev => ({
        ...prev,
        [passengerId]: 'Đã thu hồi mã lên tàu đang hiệu lực của hành khách này.',
      }))
      setRevokeQrTarget(null)
    } catch (err) {
      setRevokeQrTarget(null)
      setQrErrorByPassengerId(prev => ({
        ...prev,
        [passengerId]: err instanceof CleanCoreApiError ? err.message : 'Chưa thể thu hồi mã lên tàu lúc này.',
      }))
      if (err instanceof CleanCoreApiError && err.code === 'QR_UNAVAILABLE') {
        void refreshBookingSilent()
      }
    } finally {
      setQrBusyPassengerId(null)
    }
  }

  function closeCancelModal() {
    if (cancelling) return
    setCancelOpen(false)
    setCancelReason('')
    setCancelError(null)
  }

  async function handleCancelConfirm() {
    if (!booking || cancelling) return
    setCancelling(true)
    setCancelError(null)
    setCancelBannerError(null)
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
          setCancelBannerError(err.message)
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
            {!forbidden && validBookingId && (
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
  const voyageBadge = formatCruiseStatusCustomerBadge(booking.cruiseStatus)
  const normalizedCruiseStatus = booking.cruiseStatus.toUpperCase()
  const copyLiveAnnouncement =
    copiedField === 'amount'
      ? 'Đã sao chép số tiền chuyển khoản vào bộ nhớ tạm.'
      : copiedField === 'ref'
        ? 'Đã sao chép nội dung chuyển khoản vào bộ nhớ tạm.'
        : copiedField === 'account'
          ? 'Đã sao chép số tài khoản vào bộ nhớ tạm.'
          : ''

  return (
    <div className={styles.container}>
      <div
        role="status"
        aria-live="polite"
        style={{
          position: 'absolute',
          width: 1,
          height: 1,
          overflow: 'hidden',
          clip: 'rect(0, 0, 0, 0)',
          whiteSpace: 'nowrap',
        }}
      >
        {copyLiveAnnouncement}
      </div>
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
          {voyageBadge && (
            <Badge label={voyageBadge.label} tone={voyageBadge.tone} />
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
        normalizedCruiseStatus === 'CANCELLED' ? (
          <Notice tone="error" title="Chuyến du thuyền này đã bị hủy">
            <p style={{ margin: '0 0 10px' }}>
              Đơn <strong>{booking.bookingCode}</strong> đã được ghi nhận thanh toán ({formatVnd(booking.paidAmountVnd)}), nhưng chuyến du thuyền đã bị hủy lịch khởi hành nên mã lên tàu không còn hiệu lực. Vui lòng theo dõi xử lý hoàn tiền hoặc liên hệ bộ phận hỗ trợ OceVie kèm mã đơn <strong>{booking.bookingCode}</strong>.
            </p>
            <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate(`/my-trips/${booking.id}`)}>
              Xem hồ sơ chuyến đi
            </Button>
          </Notice>
        ) : normalizedCruiseStatus === 'COMPLETED' ? (
          <Notice tone="info" title="Chuyến du thuyền đã hoàn thành">
            <p style={{ margin: '0 0 10px' }}>
              Đơn <strong>{booking.bookingCode}</strong> đã thanh toán đầy đủ ({formatVnd(booking.paidAmountVnd)}) và hành trình đã kết thúc. Bạn có thể xem lại lịch trình và lịch sử sử dụng dịch vụ tại mục Chuyến tôi tham gia.
            </p>
            <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate(`/my-trips/${booking.id}`)}>
              Xem lại hồ sơ chuyến đi
            </Button>
          </Notice>
        ) : (
          <Notice tone="success" title="Đơn đặt chỗ đã được xác nhận và thanh toán">
            <p style={{ margin: '0 0 10px' }}>
              Hệ thống đã ghi nhận thanh toán đầy đủ ({formatVnd(booking.paidAmountVnd)}).
              {booking.activeEntitlementCount > 0
                ? ' Hành khách tham gia chuyến có thể xem lịch trình, quyền lợi, sơ đồ tàu và mã lên tàu tại mục Chuyến tôi tham gia.'
                : ' Bạn có thể theo dõi lịch trình, thông tin phòng, sơ đồ tàu và tình trạng liên kết tài khoản tại mục Chuyến tôi tham gia hoặc ngay trên trang này.'}
            </p>
            <Button type="button" tone="primary" size="compact" autoWidth onClick={() => navigate(`/my-trips/${booking.id}`)}>
              Xem chuyến tôi tham gia
            </Button>
          </Notice>
        )
      )}

      {(booking.bookingStatus === 'EXPIRED' || booking.bookingStatus === 'CANCELLED') && (
        <Notice
          tone="info"
          title={booking.bookingStatus === 'EXPIRED' ? 'Đơn giữ chỗ đã hết thời hạn thanh toán' : 'Đơn đặt chỗ đã được hủy'}
        >
          <p style={{ margin: '0 0 10px' }}>
            {booking.bookingStatus === 'EXPIRED'
              ? 'Phòng trong đơn đã được mở lại cho hệ thống. Nếu bạn vẫn có nhu cầu tham gia hành trình này, bạn có thể kiểm tra phòng trống và đặt lại.'
              : 'Đơn đặt chỗ này đã hủy và không còn giữ phòng. Bạn có thể quay lại chuyến này hoặc tìm hành trình phù hợp khác.'}
          </p>
          <div className={styles.actionRow}>
            <Button type="button" tone="primary" size="compact" autoWidth onClick={() => navigate(`/cruises/${booking.cruiseId}`)}>
              Xem lại chuyến để đặt mới
            </Button>
            <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/cruises')}>
              Khám phá chuyến khác
            </Button>
          </div>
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
                      {isDisplayableUnmaskedAccountNumber(instruction.accountNumber) ? (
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
                      ) : (
                        <div>
                          Số tài khoản (đã che): <strong className={styles.tabular}>{instruction.accountNumberMasked}</strong>
                        </div>
                      )}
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
                      <Notice tone="info" title="Chuyển chính xác số tiền từ mã QR">
                        Vui lòng giữ nguyên đúng số tiền và nội dung chuyển khoản khi quét QR. Hệ thống chỉ xác nhận giao dịch khớp chính xác toàn bộ giá trị đơn (không áp dụng chuyển thiếu hoặc chuyển bù nhiều lần).
                      </Notice>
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
                      Ảnh QR hiện chưa hiển thị được. Bạn có thể sao chép đầy đủ thông tin tài khoản, chuyển chính xác toàn bộ số tiền và nội dung bên dưới (không áp dụng chuyển thiếu hoặc chuyển bù nhiều lần).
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

                {autoPollPaused && booking.bookingStatus === 'PENDING_PAYMENT' && booking.paymentStatus === 'UNPAID' && (
                  <Notice tone="info" title="Tự động kiểm tra thanh toán đang tạm dừng">
                    Sau khi chuyển khoản, bấm <strong>Kiểm tra thanh toán</strong> bên dưới để đồng bộ trạng thái xác nhận mới nhất.
                  </Notice>
                )}

                {copyError && (
                  <Notice tone="warning" title="Chưa thể sao chép tự động">
                    {copyError}
                  </Notice>
                )}

                <div className={styles.actionRow}>
                  <Button
                    type="button"
                    tone="primary"
                    autoWidth
                    busy={checkingPayment}
                    onClick={() => {
                      pollCountRef.current = 0
                      setAutoPollPaused(false)
                      setPollRestartTick(t => t + 1)
                      void refreshBookingSilent()
                    }}
                  >
                    {checkingPayment ? 'Đang kiểm tra…' : 'Kiểm tra thanh toán'}
                  </Button>
                  <Button
                    type="button"
                    tone="secondary"
                    autoWidth
                    disabled={checkingPayment}
                    onClick={() => {
                      pollCountRef.current = 0
                      setAutoPollPaused(false)
                      setPollRestartTick(t => t + 1)
                      setQrImgFailed(false)
                      void refreshBookingSilent()
                    }}
                  >
                    Tải lại hướng dẫn thanh toán
                  </Button>
                  {canCancel && (
                    <Button
                      type="button"
                      tone="danger"
                      autoWidth
                      onClick={() => {
                        setCancelError(null)
                        setCancelOpen(true)
                      }}
                    >
                      Hủy giữ chỗ
                    </Button>
                  )}
                </div>
                {!canCancel && cancelGuard.hasPaymentException && cancelGuard.blockReason && (
                  <p className={styles.mutedText} style={{ margin: 0 }}>
                    {cancelGuard.blockReason}
                  </p>
                )}
                {cancelBannerError && (
                  <Notice tone="warning" title="Cập nhật trạng thái hủy đơn">
                    {cancelBannerError}
                  </Notice>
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
                        const qrRevokedNotice = qrRevokedNoticeByPassengerId[p.id] ?? ''
                        const qrBusy = qrBusyPassengerId === p.id
                        return (
                          <li key={p.id}>
                            <strong>{p.fullName}</strong>
                            {p.dateOfBirth ? ` · Sinh ngày ${formatLocalDateVn(p.dateOfBirth)}` : ''}
                            {p.nationality ? ` · Quốc tịch ${getCleanCoreCountryLabel(p.nationality)}` : ''}
                            {booking.bookingStatus === 'CONFIRMED' && p.checkinStatus ? ` · Thủ tục: ${formatCheckinStatusLabel(p.checkinStatus)}` : ''}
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
                                    <Button
                                      type="button"
                                      tone="danger"
                                      size="compact"
                                      autoWidth
                                      disabled={Boolean(qrBusyPassengerId)}
                                      onClick={() => setRevokeQrTarget({ id: p.id, fullName: p.fullName })}
                                    >
                                      {issuedQr ? 'Thu hồi mã' : 'Thu hồi mã đang hiệu lực'}
                                    </Button>
                                  </div>
                                )}
                                {bookerQr.canManageByBackend && bookerQr.canRenderScannableQr && (
                                  <div className={styles.mutedText} style={{ fontSize: '0.8rem' }}>
                                    Lưu ý: Cấp lại mã lên tàu mới sẽ tự động vô hiệu hóa mã QR đã cấp trước đó cho hành khách này.
                                  </div>
                                )}
                                {qrRevokedNotice && !qrErr && (
                                  <Notice tone="info" title="Đã thu hồi mã lên tàu">
                                    {qrRevokedNotice}
                                  </Notice>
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

          {/* Entitlements grouped by passenger */}
          {entitlementsError && booking.bookingStatus === 'CONFIRMED' && (!entitlements || entitlements.length === 0) && (
            <Panel title="Quyền lợi của đơn">
              <Notice tone="warning" title="Chưa tải được danh sách quyền lợi">
                <p style={{ margin: '0 0 8px' }}>{entitlementsError}</p>
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setSecondaryReloadTick(t => t + 1)}>
                  Thử tải lại
                </Button>
              </Notice>
            </Panel>
          )}
          {entitlements && entitlements.length > 0 && (() => {
            const passengerById = new Map(booking.passengers.map(p => [p.id, p]))
            const roomById = new Map(booking.rooms.map(r => [r.id, r]))
            const grouped = new Map<string, { label: string; meta: string; items: BookingEntitlementView[] }>()
            for (const ent of entitlements) {
              const pax = ent.bookingPassengerId ? passengerById.get(ent.bookingPassengerId) : undefined
              const key = pax ? pax.id : 'shared'
              const room = pax?.bookingRoomId ? roomById.get(pax.bookingRoomId) : undefined
              if (!grouped.has(key)) {
                grouped.set(key, {
                  label: pax ? pax.fullName : 'Quyền lợi chung của đơn',
                  meta: room ? `Phòng ${room.cabinCode}` : '',
                  items: [],
                })
              }
              grouped.get(key)!.items.push(ent)
            }
            const groups = [...grouped.entries()]
            return (
              <Panel
                title={`Quyền lợi của đơn (${entitlements.length} mục · ${groups.length} hành khách)`}
                subtitle="Quyền lợi được gom theo từng hành khách để dễ đối chiếu."
              >
                <div style={{ display: 'grid', gap: 10 }}>
                  {groups.map(([key, group], idx) => (
                    <details key={key} className={styles.passengerCard} open={idx === 0 || groups.length <= 2}>
                      <summary style={{ cursor: 'pointer', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <span>
                          <strong>{group.label}</strong>
                          {group.meta ? <span className={styles.mutedText}> · {group.meta}</span> : null}
                        </span>
                        <Badge label={`${group.items.length} quyền lợi`} tone="neutral" />
                      </summary>
                      <ul className={styles.benefitList} style={{ marginTop: 10 }}>
                        {group.items.map(ent => (
                          <li key={ent.id}>
                            <strong>{ent.offeringName}</strong> · Trạng thái: {formatOperationalStatusLabel(ent.status)}
                          </li>
                        ))}
                      </ul>
                    </details>
                  ))}
                </div>
              </Panel>
            )
          })()}

          {/* Provisioning status (customer-safe projection, zero lastError / unmasked phone) */}
          {provisioningError && booking.bookingStatus === 'CONFIRMED' && !provisioning && (
            <Panel title="Trạng thái liên kết tài khoản hành khách">
              <Notice tone="warning" title="Chưa tải được trạng thái liên kết tài khoản">
                <p style={{ margin: '0 0 8px' }}>{provisioningError}</p>
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setSecondaryReloadTick(t => t + 1)}>
                  Thử tải lại
                </Button>
              </Notice>
            </Panel>
          )}
          {provisioning && booking.bookingStatus !== 'PENDING_PAYMENT' && (() => {
            const bookingInactive = booking.bookingStatus === 'EXPIRED' || booking.bookingStatus === 'CANCELLED'
            const resolveProvisioningTone = (rawStatus: string | null | undefined): 'success' | 'warning' | 'error' | 'neutral' => {
              const norm = (rawStatus ?? '').toUpperCase()
              if (norm === 'IDENTITY_CONFLICT' || norm === 'FAILED' || norm === 'FAILED_PERMANENT') return 'error'
              if (norm === 'PENDING_VERIFICATION' || norm === 'VERIFICATION_REQUIRED' || norm === 'FAILED_RETRYABLE') return 'warning'
              if (norm === 'ACTIVE' || norm === 'COMPLETED' || norm === 'LINKED' || norm === 'VERIFIED' || norm === 'ALREADY_EXISTS' || norm === 'PROVISIONED') return 'success'
              return 'neutral'
            }
            return (
              <Panel
                title="Trạng thái liên kết tài khoản hành khách"
                subtitle="Hiển thị độc lập với trạng thái thanh toán và quyền lợi dịch vụ."
              >
                {bookingInactive ? (
                  <Notice
                    tone="info"
                    title={booking.bookingStatus === 'EXPIRED' ? 'Đơn đặt chỗ đã hết hạn' : 'Đơn đặt chỗ đã bị hủy'}
                  >
                    Hệ thống không tiếp tục kích hoạt hoặc liên kết tài khoản hành khách cho đơn đã hết hiệu lực.
                  </Notice>
                ) : (
                  <div style={{ display: 'grid', gap: 8 }}>
                    <div className={styles.mutedText}>
                      Trạng thái xử lý: <strong>{formatOperationalStatusLabel(provisioning.taskStatus)}</strong>
                      {provisioning.emailNotification?.recipientMasked
                        ? ` · Email thông báo: ${provisioning.emailNotification.recipientMasked} (${formatOperationalStatusLabel(provisioning.emailNotification.status)})`
                        : ''}
                    </div>
                    {provisioning.passengers.length > 0 && (
                      <>
                        <ul className={styles.benefitList}>
                          {provisioning.passengers.map(p => (
                            <li key={p.bookingPassengerId}>
                              <strong>{p.fullName}</strong>
                              {p.maskedPhone ? ` (${p.maskedPhone})` : ''} · Liên kết:{' '}
                              <Badge
                                label={formatOperationalStatusLabel(p.linkStatus)}
                                tone={resolveProvisioningTone(p.linkStatus)}
                              />{' '}
                              · Tài khoản:{' '}
                              <Badge
                                label={formatOperationalStatusLabel(p.provisioningStatus)}
                                tone={resolveProvisioningTone(p.provisioningStatus)}
                              />
                            </li>
                          ))}
                        </ul>
                        {provisioning.passengers.some(p => {
                          const ls = (p.linkStatus ?? '').toUpperCase()
                          const ps = (p.provisioningStatus ?? '').toUpperCase()
                          return (
                            ls === 'PENDING_VERIFICATION'
                            || ls === 'VERIFICATION_REQUIRED'
                            || ls === 'UNLINKED'
                            || ps === 'PENDING_ACTIVATION'
                            || ps === 'PENDING_VERIFICATION'
                            || ps === 'VERIFICATION_REQUIRED'
                          )
                        }) && (
                          <p className={styles.mutedText} style={{ margin: '4px 0 0' }}>
                            Hướng dẫn cho hành khách đi cùng: Hành khách có thể vào mục <strong>Kích hoạt tài khoản</strong> hoặc chọn <strong>Liên kết chuyến bằng mã đơn</strong> ({booking.bookingCode}) tại Chuyến tôi tham gia bằng số điện thoại đã đăng ký để nhận vé và lịch trình cá nhân.
                          </p>
                        )}
                      </>
                    )}
                  </div>
                )}
              </Panel>
            )
          })()}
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

      {revokeQrTarget && (
        <Modal
          title="Xác nhận thu hồi mã lên tàu"
          busy={qrBusyPassengerId === revokeQrTarget.id}
          protectChanges={false}
          onClose={() => {
            if (!qrBusyPassengerId) setRevokeQrTarget(null)
          }}
          footer={
            <div className={styles.actionRow} style={{ justifyContent: 'flex-end', width: '100%' }}>
              <Button
                type="button"
                tone="secondary"
                autoWidth
                data-overlay-dismiss
                disabled={Boolean(qrBusyPassengerId)}
                onClick={() => setRevokeQrTarget(null)}
              >
                Giữ nguyên mã
              </Button>
              <Button
                type="button"
                tone="danger"
                autoWidth
                busy={qrBusyPassengerId === revokeQrTarget.id}
                onClick={() => void handleRevokeBookerPassengerQr(revokeQrTarget.id)}
              >
                {qrBusyPassengerId === revokeQrTarget.id ? 'Đang thu hồi…' : 'Xác nhận thu hồi mã'}
              </Button>
            </div>
          }
        >
          <Notice tone="warning" title="Mã QR hiện tại sẽ mất hiệu lực ngay">
            Mã lên tàu hiện tại của hành khách <strong>{revokeQrTarget.fullName}</strong> sẽ bị vô hiệu hóa ngay lập tức và không thể quét tại cổng lên tàu. Bạn vẫn có thể cấp lại mã mới khi cần.
          </Notice>
        </Modal>
      )}

      {cancelOpen && (
        <Modal
          title={`Xác nhận hủy đơn ${booking.bookingCode}`}
          busy={cancelling}
          dirty={Boolean(cancelReason.trim())}
          onClose={closeCancelModal}
          footer={
            <div className={styles.actionRow} style={{ justifyContent: 'flex-end', width: '100%' }}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={cancelling} onClick={closeCancelModal}>
                Giữ lại đơn
              </Button>
              <Button type="button" tone="danger" autoWidth busy={cancelling} onClick={() => void handleCancelConfirm()}>
                {cancelling ? 'Đang hủy đơn…' : `Xác nhận hủy ${booking.bookingCode}`}
              </Button>
            </div>
          }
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
            <Field htmlFor="cc-cancel-reason" label="Lý do hủy (không bắt buộc, tối đa 500 ký tự)">
              <input
                id="cc-cancel-reason"
                type="text"
                maxLength={500}
                placeholder="Ví dụ: Thay đổi kế hoạch"
                value={cancelReason}
                onChange={e => setCancelReason(e.target.value)}
                disabled={cancelling}
              />
            </Field>
          </div>
        </Modal>
      )}
    </div>
  )
}
