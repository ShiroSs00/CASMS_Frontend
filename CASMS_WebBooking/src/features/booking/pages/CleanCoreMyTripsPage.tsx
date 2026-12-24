import { useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router'
import { Badge, Button, Empty, Field, Loading, Modal, Notice, Panel } from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  getPassengerHome,
  listMyPersonalTrips,
  PERSONAL_TRIP_PHASE_LABELS,
  requestPassengerClaim,
  verifyPassengerClaim,
  type PassengerHomeView,
  type PersonalTripPhase,
  type PersonalTripView,
} from '../api/clean-core-passenger-api'
import { formatDateTimeIct } from '../lib/clean-core-format'
import styles from './CleanCoreBooking.module.css'

const PAGE_SIZE = 12

export function CleanCoreMyTripsPage({ isAuthenticated }: { isAuthenticated: boolean }) {
  const navigate = useNavigate()

  const [home, setHome] = useState<PassengerHomeView | null>(null)
  const [trips, setTrips] = useState<readonly PersonalTripView[]>([])
  const [page, setPage] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [phase, setPhase] = useState('')
  const [q, setQ] = useState('')
  const [debouncedQ, setDebouncedQ] = useState('')
  const [settledKey, setSettledKey] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)

  // Contextual OTP claim modal (uses bookingCode & authorized bookingPassengerId from trip data — never raw UUID input)
  const [claimTarget, setClaimTarget] = useState<{ bookingCode: string; bookingPassengerId: string; title: string } | null>(null)
  const [claimChallenge, setClaimChallenge] = useState<{ destinationMasked: string; expiresAt: string } | null>(null)
  const [claimOtp, setClaimOtp] = useState('')
  const [claimBusy, setClaimBusy] = useState(false)
  const [claimError, setClaimError] = useState<string | null>(null)
  const [claimSuccess, setClaimSuccess] = useState<string | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQ(q), 300)
    return () => window.clearTimeout(timer)
  }, [q])

  const requestKey = `${phase}|${debouncedQ.trim()}|${reloadTick}`
  const loading = isAuthenticated && settledKey !== requestKey

  useEffect(() => {
    if (!isAuthenticated) return
    const controller = new AbortController()

    Promise.all([
      getPassengerHome({ signal: controller.signal }).catch(() => null),
      listMyPersonalTrips({
        phase: (phase || undefined) as PersonalTripPhase | undefined,
        q: debouncedQ.trim() || undefined,
        page: 0,
        size: PAGE_SIZE,
        signal: controller.signal,
      }),
    ])
      .then(([homeData, tripList]) => {
        if (controller.signal.aborted) return
        setHome(homeData)
        setTrips(tripList)
        setPage(0)
        setHasMore(tripList.length >= PAGE_SIZE)
        setError(null)
        setSettledKey(requestKey)
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách chuyến đi của bạn.')
        setSettledKey(requestKey)
      })

    return () => controller.abort()
  }, [debouncedQ, isAuthenticated, phase, requestKey])

  if (!isAuthenticated) {
    return <Navigate to="/login?next=%2Fmy-trips" replace />
  }

  async function handleLoadMore() {
    if (loadingMore || !hasMore) return
    const nextPage = page + 1
    setLoadingMore(true)
    try {
      const nextTrips = await listMyPersonalTrips({
        phase: (phase || undefined) as PersonalTripPhase | undefined,
        q: debouncedQ.trim() || undefined,
        page: nextPage,
        size: PAGE_SIZE,
      })
      setTrips(prev => {
        const seen = new Set(prev.map(t => `${t.bookingId}:${t.myBookingPassengerId ?? ''}`))
        const merged = [...prev]
        for (const item of nextTrips) {
          const key = `${item.bookingId}:${item.myBookingPassengerId ?? ''}`
          if (!seen.has(key)) {
            seen.add(key)
            merged.push(item)
          }
        }
        return merged
      })
      setPage(nextPage)
      setHasMore(nextTrips.length >= PAGE_SIZE)
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.kind !== 'abort') {
        setError(err.message)
      }
    } finally {
      setLoadingMore(false)
    }
  }

  async function handleRequestClaimOtp() {
    if (!claimTarget || claimBusy) return
    setClaimBusy(true)
    setClaimError(null)
    try {
      const res = await requestPassengerClaim({
        bookingCode: claimTarget.bookingCode,
        bookingPassengerId: claimTarget.bookingPassengerId,
      })
      setClaimChallenge({ destinationMasked: res.destinationMasked, expiresAt: res.expiresAt })
    } catch (err) {
      setClaimError(err instanceof CleanCoreApiError ? err.message : 'Không thể gửi yêu cầu xác minh lúc này.')
    } finally {
      setClaimBusy(false)
    }
  }

  async function handleVerifyClaimOtp() {
    if (!claimTarget || !claimOtp.trim() || claimBusy) return
    setClaimBusy(true)
    setClaimError(null)
    try {
      await verifyPassengerClaim({
        bookingPassengerId: claimTarget.bookingPassengerId,
        otpCode: claimOtp,
      })
      setClaimSuccess(`Đã xác minh liên kết chuyến ${claimTarget.title}.`)
      setClaimTarget(null)
      setClaimChallenge(null)
      setClaimOtp('')
      setReloadTick(t => t + 1)
    } catch (err) {
      setClaimError(err instanceof CleanCoreApiError ? err.message : 'Mã xác minh chưa đúng hoặc đã hết hạn.')
    } finally {
      setClaimBusy(false)
    }
  }

  return (
    <div className={styles.container}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontFamily: 'var(--font-display)' }}>Chuyến tôi tham gia</h1>
          <p className={styles.mutedText} style={{ marginTop: 6 }}>
            Xem lịch trình, phòng nghỉ, quyền lợi cá nhân và sơ đồ tàu cho các chuyến đi được liên kết với tài khoản của bạn.
          </p>
        </div>
        <div className={styles.actionRow}>
          <Button type="button" tone="secondary" autoWidth onClick={() => navigate('/my-bookings')}>
            Đơn tôi đặt
          </Button>
          <Button type="button" tone="primary" autoWidth onClick={() => navigate('/cruises')}>
            Khám phá chuyến
          </Button>
        </div>
      </header>

      {claimSuccess && (
        <Notice tone="success" title="Liên kết chuyến thành công">
          {claimSuccess}
        </Notice>
      )}

      {home && (
        <Panel title="Tổng quan chuyến đi của bạn">
          <div className={styles.filterPrimaryRow}>
            <div>
              <span className={styles.mutedText}>Sắp khởi hành</span>
              <div className={styles.priceHighlight}>{home.upcomingTripCount} chuyến</div>
            </div>
            <div>
              <span className={styles.mutedText}>Đã hoàn thành</span>
              <div className={styles.priceHighlight}>{home.completedTripCount} chuyến</div>
            </div>
            <div>
              <span className={styles.mutedText}>Quyền lợi hiệu lực</span>
              <div className={styles.priceHighlight}>{home.totalActiveEntitlementCount} mục</div>
            </div>
            {home.pendingClaimCount > 0 && (
              <div>
                <span className={styles.mutedText}>Chờ xác minh liên kết</span>
                <div className={styles.priceHighlight}>{home.pendingClaimCount} chuyến</div>
              </div>
            )}
          </div>
        </Panel>
      )}

      <div className={styles.filterPanel}>
        <div className={styles.filterPrimaryRow}>
          <Field htmlFor="cc-mt-q" label="Tìm theo tên chuyến hoặc mã đơn">
            <input
              id="cc-mt-q"
              type="search"
              placeholder="Tên chuyến, mã đơn…"
              value={q}
              onChange={e => setQ(e.target.value)}
            />
          </Field>

          <Field htmlFor="cc-mt-phase" label="Giai đoạn chuyến">
            <select id="cc-mt-phase" value={phase} onChange={e => setPhase(e.target.value)}>
              <option value="">Tất cả giai đoạn</option>
              {(['UPCOMING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] as const).map(p => (
                <option key={p} value={p}>{PERSONAL_TRIP_PHASE_LABELS[p]}</option>
              ))}
            </select>
          </Field>
        </div>
      </div>

      {error && (
        <Notice tone="error" title="Không thể tải danh sách chuyến đi">
          <p style={{ margin: '0 0 8px' }}>{error}</p>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
            Thử lại
          </Button>
        </Notice>
      )}

      {loading ? (
        <Loading label="Đang tải danh sách chuyến đi của bạn…" />
      ) : trips.length === 0 ? (
        <Empty title="Chưa có chuyến đi nào được liên kết với tài khoản của bạn">
          <p className={styles.mutedText}>
            Nếu bạn đã đặt hộ cho người khác, hãy xem mục "Đơn tôi đã đặt". Nếu bạn đi cùng chuyến do người khác đặt, chuyến sẽ hiển thị sau khi tài khoản được liên kết.
          </p>
          <div className={styles.actionRow} style={{ marginTop: 12, justifyContent: 'center' }}>
            <Button type="button" tone="secondary" autoWidth onClick={() => navigate('/my-bookings')}>
              Xem đơn tôi đã đặt
            </Button>
            <Button type="button" tone="primary" autoWidth onClick={() => navigate('/cruises')}>
              Khám phá chuyến
            </Button>
          </div>
        </Empty>
      ) : (
        <div className={trips.length <= 2 ? styles.cardGridCompact : styles.cardGrid}>
          {trips.map(trip => {
            const isParticipant = Boolean(trip.myBookingPassengerId)
            const needsVerification = trip.linkStatus !== null && trip.linkStatus !== 'VERIFIED' && trip.myBookingPassengerId !== null
            const isNearest = home?.nearestUpcomingTrip?.bookingId === trip.bookingId
            const isCurrent = home?.currentTrip?.bookingId === trip.bookingId
            return (
              <article key={trip.bookingId} className={styles.cruiseCard}>
                <div className={styles.chipRow}>
                  {isCurrent && <Badge label="Đang diễn ra" tone="success" />}
                  {!isCurrent && isNearest && <Badge label="Chuyến sắp tới gần nhất" tone="info" />}
                  {isParticipant ? (
                    <Badge label="Hành khách tham gia" tone="success" />
                  ) : (
                    <Badge label="Người đặt hộ" tone="info" />
                  )}
                  {trip.linkStatus && (
                    <Badge
                      label={trip.linkStatus === 'VERIFIED' ? 'Đã liên kết' : 'Chờ xác minh liên kết'}
                      tone={trip.linkStatus === 'VERIFIED' ? 'success' : 'warning'}
                    />
                  )}
                </div>

                <div className={styles.cardTop}>
                  <div className={styles.mutedText}>Mã đơn: <strong>{trip.bookingCode}</strong></div>
                  <h2 className={styles.cardTitle}>{trip.cruiseTitle}</h2>
                </div>

                <div className={styles.metaList}>
                  <div>Tàu: <strong>{trip.shipName}</strong></div>
                  <div className={styles.tabular}>
                    Khởi hành: <strong>{formatDateTimeIct(trip.departureAt)}</strong>
                  </div>
                  {trip.myCabinCode && (
                    <div>Phòng của bạn: <strong>{trip.myCabinCode}</strong>{trip.myCabinTypeName ? ` (${trip.myCabinTypeName})` : ''}</div>
                  )}
                  {isParticipant && (
                    <div>Quyền lợi cá nhân: <strong>{trip.myEntitlements.length} mục</strong></div>
                  )}
                  {trip.managedCompanions.length > 0 && (
                    <div>Người đi cùng được quản lý: <strong>{trip.managedCompanions.length} người</strong></div>
                  )}
                </div>

                <div className={styles.actionRow} style={{ marginTop: 'auto' }}>
                  {isParticipant ? (
                    <Button type="button" tone="primary" onClick={() => navigate(`/my-trips/${trip.bookingId}`)}>
                      Xem chuyến tôi tham gia
                    </Button>
                  ) : (
                    <Button type="button" tone="secondary" onClick={() => navigate(`/my-bookings/${trip.bookingId}`)}>
                      Xem đơn tôi đặt
                    </Button>
                  )}
                  {needsVerification && trip.myBookingPassengerId && (
                    <Button
                      type="button"
                      tone="secondary"
                      onClick={() => {
                        setClaimTarget({
                          bookingCode: trip.bookingCode,
                          bookingPassengerId: trip.myBookingPassengerId!,
                          title: trip.cruiseTitle,
                        })
                        setClaimChallenge(null)
                        setClaimOtp('')
                        setClaimError(null)
                      }}
                    >
                      Xác minh liên kết OTP
                    </Button>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}

      {!loading && hasMore && (
        <div style={{ display: 'flex', justifyContent: 'center', marginTop: 12 }}>
          <Button type="button" tone="secondary" autoWidth busy={loadingMore} onClick={() => void handleLoadMore()}>
            {loadingMore ? 'Đang tải thêm…' : 'Tải thêm chuyến đi'}
          </Button>
        </div>
      )}

      {claimTarget && (
        <Modal
          title={`Xác minh liên kết chuyến (${claimTarget.bookingCode})`}
          onClose={() => {
            if (!claimBusy) {
              setClaimTarget(null)
              setClaimChallenge(null)
              setClaimOtp('')
              setClaimError(null)
            }
          }}
        >
          <div style={{ display: 'grid', gap: 12 }}>
            <p className={styles.mutedText}>
              Xác minh bằng mã OTP một lần để liên kết quyền lợi và thông tin hành khách của chuyến <strong>{claimTarget.title}</strong> với tài khoản của bạn.
            </p>
            {claimError && <Notice tone="error" title="Chưa thể xác minh">{claimError}</Notice>}

            {!claimChallenge ? (
              <Button type="button" tone="primary" busy={claimBusy} onClick={() => void handleRequestClaimOtp()}>
                {claimBusy ? 'Đang gửi mã xác minh…' : 'Gửi mã OTP xác minh'}
              </Button>
            ) : (
              <>
                <Notice tone="info" title="Đã gửi mã xác minh">
                  Mã OTP đã được gửi tới <strong>{claimChallenge.destinationMasked}</strong> (hiệu lực đến {formatDateTimeIct(claimChallenge.expiresAt)}).
                </Notice>
                <Field htmlFor="cc-claim-otp" label="Mã OTP xác minh liên kết chuyến *">
                  <input
                    id="cc-claim-otp"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={claimOtp}
                    onChange={e => setClaimOtp(e.target.value)}
                    disabled={claimBusy}
                  />
                </Field>
                <Button type="button" tone="primary" busy={claimBusy} disabled={!claimOtp.trim() || claimBusy} onClick={() => void handleVerifyClaimOtp()}>
                  {claimBusy ? 'Đang xác minh…' : 'Xác nhận liên kết'}
                </Button>
              </>
            )}
          </div>
        </Modal>
      )}
    </div>
  )
}
