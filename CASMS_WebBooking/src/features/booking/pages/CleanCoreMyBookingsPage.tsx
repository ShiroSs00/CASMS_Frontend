import { useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router'
import { Badge, Button, Empty, Field, Loading, Notice } from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { getCleanCoreServerNowMs } from '@/shared/api/clean-core-session'
import {
  BOOKING_STATUS_LABELS,
  computeEarliestHoldDeadlineMs,
  evaluatePaymentActionGuard,
  getBookingHoldDeadlineMs,
  listMyCleanCoreBookings,
  PAYMENT_STATUS_LABELS,
  type BookingCruisePhase,
  type BookingDetail,
  type BookingStatus,
  type PaymentStatus,
} from '../api/clean-core-bookings-api'
import { formatDateTimeIct, formatVnd } from '../lib/clean-core-format'
import styles from './CleanCoreBooking.module.css'

const PAGE_SIZE = 12

function bookingTone(status: BookingStatus): 'success' | 'warning' | 'error' | 'neutral' {
  if (status === 'CONFIRMED') return 'success'
  if (status === 'PENDING_PAYMENT') return 'warning'
  if (status === 'EXPIRED') return 'error'
  return 'neutral'
}

function paymentTone(status: PaymentStatus): 'success' | 'warning' | 'error' | 'neutral' {
  if (status === 'PAID') return 'success'
  if (status === 'UNPAID') return 'neutral'
  return 'error'
}

export function CleanCoreMyBookingsPage({ isAuthenticated }: { isAuthenticated: boolean }) {
  const navigate = useNavigate()

  const [q, setQ] = useState('')
  const [debouncedQ, setDebouncedQ] = useState('')
  const [bookingStatus, setBookingStatus] = useState('')
  const [paymentStatus, setPaymentStatus] = useState('')
  const [cruisePhase, setCruisePhase] = useState('')

  const [bookings, setBookings] = useState<readonly BookingDetail[]>([])
  const [page, setPage] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [settledKey, setSettledKey] = useState('')
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)
  const [nowMs, setNowMs] = useState(() => getCleanCoreServerNowMs())

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQ(q), 300)
    return () => window.clearTimeout(timer)
  }, [q])

  const requestKey = `${bookingStatus}|${paymentStatus}|${cruisePhase}|${debouncedQ.trim()}|${reloadTick}`
  const loading = isAuthenticated && settledKey !== requestKey

  useEffect(() => {
    if (!isAuthenticated) return
    const controller = new AbortController()

    listMyCleanCoreBookings({
      bookingStatus: (bookingStatus || undefined) as BookingStatus | undefined,
      paymentStatus: (paymentStatus || undefined) as PaymentStatus | undefined,
      cruisePhase: (cruisePhase || undefined) as BookingCruisePhase | undefined,
      q: debouncedQ.trim() || undefined,
      page: 0,
      size: PAGE_SIZE,
      signal: controller.signal,
    })
      .then(list => {
        if (controller.signal.aborted) return
        setBookings(list)
        setPage(0)
        setHasMore(list.length >= PAGE_SIZE)
        setError(null)
        setNowMs(getCleanCoreServerNowMs())
        setSettledKey(requestKey)
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách đơn đặt chỗ.')
        setSettledKey(requestKey)
      })

    return () => controller.abort()
  }, [bookingStatus, cruisePhase, debouncedQ, isAuthenticated, paymentStatus, requestKey])

  // Sync booking list when returning to the tab (bounded: triggers only on hidden -> visible transition)
  useEffect(() => {
    if (!isAuthenticated) return
    const onVisibilityChange = () => {
      if (!document.hidden) {
        setNowMs(getCleanCoreServerNowMs())
        setReloadTick(t => t + 1)
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => document.removeEventListener('visibilitychange', onVisibilityChange)
  }, [isAuthenticated])

  const hasPendingBooking = bookings.some(b => b.bookingStatus === 'PENDING_PAYMENT')
  useEffect(() => {
    if (!isAuthenticated || !hasPendingBooking) return
    const timer = window.setInterval(() => setNowMs(getCleanCoreServerNowMs()), 15_000)
    return () => window.clearInterval(timer)
  }, [hasPendingBooking, isAuthenticated])

  if (!isAuthenticated) {
    return <Navigate to="/login?next=%2Fmy-bookings" replace />
  }

  async function handleLoadMore() {
    if (loadingMore || !hasMore) return
    const nextPage = page + 1
    setLoadingMore(true)
    try {
      const list = await listMyCleanCoreBookings({
        bookingStatus: (bookingStatus || undefined) as BookingStatus | undefined,
        paymentStatus: (paymentStatus || undefined) as PaymentStatus | undefined,
        cruisePhase: (cruisePhase || undefined) as BookingCruisePhase | undefined,
        q: debouncedQ.trim() || undefined,
        page: nextPage,
        size: PAGE_SIZE,
      })
      setBookings(prev => {
        const seen = new Set(prev.map(b => b.id))
        const merged = [...prev]
        for (const item of list) {
          if (!seen.has(item.id)) {
            seen.add(item.id)
            merged.push(item)
          }
        }
        return merged
      })
      setPage(nextPage)
      setHasMore(list.length >= PAGE_SIZE)
      setNowMs(getCleanCoreServerNowMs())
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.kind !== 'abort') {
        setError(err.message)
      }
    } finally {
      setLoadingMore(false)
    }
  }

  return (
    <div className={styles.container}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontFamily: 'var(--font-display)' }}>Đơn tôi đặt</h1>
          <p className={styles.mutedText} style={{ marginTop: 6 }}>
            Theo dõi trạng thái giữ chỗ, trạng thái thanh toán và chi tiết phòng cho các đơn do bạn đặt.
          </p>
        </div>
        <Button type="button" tone="primary" autoWidth onClick={() => navigate('/cruises')}>
          Khám phá chuyến
        </Button>
      </header>

      <div className={styles.filterPanel}>
        <div className={styles.filterPrimaryRow}>
          <Field htmlFor="cc-mb-q" label="Tìm theo mã đơn hoặc tên chuyến">
            <input
              id="cc-mb-q"
              type="search"
              placeholder="Mã đơn, tên chuyến…"
              value={q}
              onChange={e => setQ(e.target.value)}
            />
          </Field>

          <Field htmlFor="cc-mb-status" label="Trạng thái đơn">
            <select id="cc-mb-status" value={bookingStatus} onChange={e => setBookingStatus(e.target.value)}>
              <option value="">Tất cả</option>
              <option value="PENDING_PAYMENT">Đang giữ chỗ · Chờ thanh toán</option>
              <option value="CONFIRMED">Đã xác nhận</option>
              <option value="EXPIRED">Đã hết hạn giữ chỗ</option>
              <option value="CANCELLED">Đã hủy</option>
            </select>
          </Field>

          <Field htmlFor="cc-mb-pay" label="Trạng thái thanh toán">
            <select id="cc-mb-pay" value={paymentStatus} onChange={e => setPaymentStatus(e.target.value)}>
              <option value="">Tất cả</option>
              <option value="UNPAID">Chưa thanh toán</option>
              <option value="PAID">Đã thanh toán</option>
              <option value="EXCEPTION">Cần đối soát</option>
              <option value="REFUND_REQUIRED">Cần hoàn tiền</option>
            </select>
          </Field>

          <Field htmlFor="cc-mb-phase" label="Giai đoạn chuyến">
            <select id="cc-mb-phase" value={cruisePhase} onChange={e => setCruisePhase(e.target.value)}>
              <option value="">Tất cả</option>
              <option value="UPCOMING">Sắp khởi hành</option>
              <option value="COMPLETED">Đã hoàn thành</option>
            </select>
          </Field>
        </div>
      </div>

      {error && (
        <Notice tone="error" title="Không thể tải đơn đặt chỗ">
          <p style={{ margin: '0 0 8px' }}>{error}</p>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
            Thử lại
          </Button>
        </Notice>
      )}

      {loading && bookings.length === 0 ? (
        <Loading label="Đang tải danh sách đơn đặt chỗ…" />
      ) : error && bookings.length === 0 ? null : bookings.length === 0 ? (
        <Empty title={(q.trim() || bookingStatus || paymentStatus || cruisePhase) ? 'Không có đơn đặt chỗ khớp bộ lọc hiện tại' : 'Bạn chưa có đơn đặt chỗ nào phù hợp'}>
          <div className={styles.actionRow} style={{ marginTop: 12, justifyContent: 'center' }}>
            {(q.trim() || bookingStatus || paymentStatus || cruisePhase) && (
              <Button
                type="button"
                tone="secondary"
                autoWidth
                onClick={() => {
                  setQ('')
                  setBookingStatus('')
                  setPaymentStatus('')
                  setCruisePhase('')
                }}
              >
                Xóa bộ lọc
              </Button>
            )}
            <Button type="button" tone="primary" autoWidth onClick={() => navigate('/cruises')}>
              Khám phá chuyến
            </Button>
          </div>
        </Empty>
      ) : (
        <>
          <div className={bookings.length === 1 ? undefined : styles.cardGrid}>
            {bookings.map(b => {
              const canShowPaymentCta = evaluatePaymentActionGuard(b, nowMs).canPay
              const showSeparatePaymentBadge = !(b.bookingStatus === 'PENDING_PAYMENT' && b.paymentStatus === 'UNPAID')
              const earliestDeadlineMs = computeEarliestHoldDeadlineMs(b)
              const holdDeadlineMs = getBookingHoldDeadlineMs(b)
              const paymentExpiresEarlier =
                earliestDeadlineMs !== null
                && holdDeadlineMs !== null
                && earliestDeadlineMs < holdDeadlineMs
              const effectiveDeadlineIso = paymentExpiresEarlier
                ? b.paymentInstruction?.expiresAt ?? b.holdExpiresAt
                : b.holdExpiresAt
              const deadlineLabel = paymentExpiresEarlier ? 'Hạn thanh toán' : 'Hạn giữ chỗ'
              if (bookings.length === 1) {
                return (
                  <article key={b.id} className={styles.bookingSingleRow}>
                    <div style={{ display: 'grid', gap: 10 }}>
                      <div className={styles.chipRow}>
                        <Badge label={BOOKING_STATUS_LABELS[b.bookingStatus]} tone={bookingTone(b.bookingStatus)} />
                        {showSeparatePaymentBadge && (
                          <Badge label={PAYMENT_STATUS_LABELS[b.paymentStatus]} tone={paymentTone(b.paymentStatus)} />
                        )}
                      </div>
                      <div>
                        <div className={styles.mutedText}>Mã đơn: <strong>{b.bookingCode}</strong></div>
                        <h2 className={styles.cardTitle}>{b.cruiseTitle}</h2>
                      </div>
                      <div className={styles.metaList}>
                        <div>Tàu: <strong>{b.shipName}</strong> · Khởi hành: <strong className={styles.tabular}>{formatDateTimeIct(b.departureAt)}</strong></div>
                        <div>{b.rooms.length} phòng · {b.passengerCount} hành khách</div>
                      </div>
                    </div>

                    <div className={styles.bookingSingleSide}>
                      <div className={styles.summaryRow}>
                        <span className={styles.mutedText}>Tổng đơn</span>
                        <span className={styles.priceHighlight}>{formatVnd(b.totalAmountVnd)}</span>
                      </div>
                      {b.bookingStatus === 'PENDING_PAYMENT' && effectiveDeadlineIso && (
                        <div className={styles.mutedText}>
                          {deadlineLabel}: <strong className={styles.tabular}>{formatDateTimeIct(effectiveDeadlineIso)}</strong>
                        </div>
                      )}
                      <Button
                        type="button"
                        tone={canShowPaymentCta ? 'primary' : 'secondary'}
                        onClick={() => navigate(`/my-bookings/${b.id}`)}
                      >
                        {canShowPaymentCta ? 'Xem hướng dẫn thanh toán' : 'Xem chi tiết đơn'}
                      </Button>
                    </div>
                  </article>
                )
              }
              return (
                <article key={b.id} className={styles.cruiseCard}>
                  <div className={styles.chipRow}>
                    <Badge label={BOOKING_STATUS_LABELS[b.bookingStatus]} tone={bookingTone(b.bookingStatus)} />
                    {showSeparatePaymentBadge && (
                      <Badge label={PAYMENT_STATUS_LABELS[b.paymentStatus]} tone={paymentTone(b.paymentStatus)} />
                    )}
                  </div>
                  <div className={styles.cardTop}>
                    <div className={styles.mutedText}>Mã đơn: <strong>{b.bookingCode}</strong></div>
                    <h2 className={styles.cardTitle}>{b.cruiseTitle}</h2>
                  </div>

                  <div className={styles.metaList}>
                    <div>Tàu: <strong>{b.shipName}</strong></div>
                    <div className={styles.tabular}>Khởi hành: <strong>{formatDateTimeIct(b.departureAt)}</strong></div>
                    <div className={styles.metaRow}>
                      <span>{b.rooms.length} phòng · {b.passengerCount} hành khách</span>
                      <span className={styles.priceHighlight}>{formatVnd(b.totalAmountVnd)}</span>
                    </div>
                    {b.bookingStatus === 'PENDING_PAYMENT' && effectiveDeadlineIso && (
                      <div className={styles.mutedText}>
                        {deadlineLabel}: <strong className={styles.tabular}>{formatDateTimeIct(effectiveDeadlineIso)}</strong>
                      </div>
                    )}
                  </div>

                  <Button
                    type="button"
                    tone={canShowPaymentCta ? 'primary' : 'secondary'}
                    onClick={() => navigate(`/my-bookings/${b.id}`)}
                  >
                    {canShowPaymentCta ? 'Xem hướng dẫn thanh toán' : 'Xem chi tiết đơn'}
                  </Button>
                </article>
              )
            })}
          </div>

          {hasMore && (
            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <Button type="button" tone="secondary" autoWidth busy={loadingMore} onClick={() => void handleLoadMore()}>
                {loadingMore ? 'Đang tải thêm…' : 'Tải thêm đơn'}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
