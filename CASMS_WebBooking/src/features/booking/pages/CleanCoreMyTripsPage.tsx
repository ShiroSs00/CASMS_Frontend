import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router'
import { Badge, Button, Empty, Field, Loading, Modal, Notice } from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { getCleanCoreServerNowMs } from '@/shared/api/clean-core-session'
import {
  getPassengerHome,
  getPersonalTripDetail,
  listMyPersonalTrips,
  PERSONAL_TRIP_PHASE_LABELS,
  requestPassengerClaim,
  verifyPassengerClaim,
  type PassengerHomeView,
  type PersonalTripDetailView,
  type PersonalTripPhase,
  type PersonalTripView,
} from '../api/clean-core-passenger-api'
import { formatDateTimeIct, formatDeckLabelVi } from '../lib/clean-core-format'
import {
  extractScheduledEntitlementHighlights,
  formatPassengerCount,
  resolvePassengerOverviewFocus,
  selectRelevantTripStop,
} from '../lib/passenger-overview'
import {
  PassengerEntitlementProgress,
  PassengerJourneyTimeline,
} from '../components/PassengerOverviewCharts'
import styles from './CleanCoreBooking.module.css'
import overviewStyles from './CleanCoreMyTripsOverview.module.css'

const PAGE_SIZE = 12
// BE-29 merged on main (60e63fca): enabled by default; set VITE_ENABLE_CLAIM_BY_CODE=false to disable.
const claimByCode = import.meta.env.VITE_ENABLE_CLAIM_BY_CODE !== 'false'

type HomeSnapshot = {
  key: string
  data: PassengerHomeView | null
  error: string | null
}

type DetailSnapshot = {
  key: string
  data: PersonalTripDetailView | null
  error: string | null
}

type ListSnapshot = {
  key: string
  items: readonly PersonalTripView[]
  page: number
  hasMore: boolean
  error: string | null
}

export function CleanCoreMyTripsPage({ isAuthenticated }: { isAuthenticated: boolean }) {
  const navigate = useNavigate()

  const [homeReloadTick, setHomeReloadTick] = useState(0)
  const [homeSnap, setHomeSnap] = useState<HomeSnapshot | null>(null)

  const [detailReloadTick, setDetailReloadTick] = useState(0)
  const [detailSnap, setDetailSnap] = useState<DetailSnapshot | null>(null)

  const [phase, setPhase] = useState('')
  const [activeTripDetailTab, setActiveTripDetailTab] = useState<'TIMELINE' | 'ENTITLEMENTS'>('TIMELINE')
  const [q, setQ] = useState('')
  const [debouncedQ, setDebouncedQ] = useState('')
  const [listReloadTick, setListReloadTick] = useState(0)
  const [listSnap, setListSnap] = useState<ListSnapshot | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)

  const [claimTarget, setClaimTarget] = useState<{ bookingCode: string; bookingPassengerId: string | null; title: string } | null>(null)
  const [claimChallenge, setClaimChallenge] = useState<{ bookingPassengerId: string; destinationMasked: string; expiresAt: string } | null>(null)
  const claimRequest = useRef<AbortController | null>(null)
  useEffect(() => () => { claimRequest.current?.abort() }, [])
  const [claimOtp, setClaimOtp] = useState('')
  const [claimBusy, setClaimBusy] = useState(false)
  const [claimError, setClaimError] = useState<string | null>(null)
  const [claimSuccess, setClaimSuccess] = useState<string | null>(null)
  const [claimResendCooldownSec, setClaimResendCooldownSec] = useState(0)

  useEffect(() => {
    if (claimResendCooldownSec <= 0) return
    const timer = window.setInterval(() => {
      setClaimResendCooldownSec(sec => (sec <= 1 ? 0 : sec - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [claimResendCooldownSec])

  const homeSeqRef = useRef(0)
  const listSeqRef = useRef(0)
  const detailSeqRef = useRef(0)
  const loadMoreControllerRef = useRef<AbortController | null>(null)
  const [nowMs, setNowMs] = useState(() => getCleanCoreServerNowMs())
  useEffect(() => {
    const update = () => setNowMs(getCleanCoreServerNowMs())
    const resume = () => {
      if (document.visibilityState === 'visible') {
        update()
        setDetailReloadTick(t => t + 1)
      }
    }
    const timer = window.setInterval(update, 15_000)
    document.addEventListener('visibilitychange', resume)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQ(q), 300)
    return () => window.clearTimeout(timer)
  }, [q])

  // 1. Independent Passenger Home loader (never reloaded when typing search q or filtering phase)
  const homeKey = isAuthenticated ? `home:${homeReloadTick}` : ''
  const homeLoading = Boolean(homeKey) && homeSnap?.key !== homeKey
  const home = isAuthenticated && homeSnap?.key === homeKey ? homeSnap.data : null
  const homeError = isAuthenticated && homeSnap?.key === homeKey ? homeSnap.error : null

  useEffect(() => {
    if (!homeKey) return
    const controller = new AbortController()
    const seq = ++homeSeqRef.current

    getPassengerHome({ signal: controller.signal })
      .then(homeData => {
        if (controller.signal.aborted || seq !== homeSeqRef.current) return
        setHomeSnap({ key: homeKey, data: homeData, error: null })
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== homeSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setHomeSnap({
          key: homeKey,
          data: null,
          error: err instanceof CleanCoreApiError
            ? err.message
            : 'Không thể tải phần tổng quan chuyến đi của bạn lúc này.',
        })
      })

    return () => controller.abort()
  }, [homeKey])

  // 2. Load real schedule & meeting points ONLY for single unambiguous active participant trip (never issues QR!)
  const activeParticipantBookingId = home && !home.currentTripConflict && home.currentTrip?.isParticipant
    ? home.currentTrip.bookingId
    : null
  const detailKey = isAuthenticated && activeParticipantBookingId
    ? `detail:${activeParticipantBookingId}:${detailReloadTick}`
    : ''
  const currentDetailLoading = Boolean(detailKey) && detailSnap?.key !== detailKey
  const currentDetail = detailKey && detailSnap?.key === detailKey ? detailSnap.data : null
  const currentDetailError = detailKey && detailSnap?.key === detailKey ? detailSnap.error : null

  useEffect(() => {
    if (!detailKey || !activeParticipantBookingId) return
    const controller = new AbortController()
    const seq = ++detailSeqRef.current

    getPersonalTripDetail({ bookingId: activeParticipantBookingId, signal: controller.signal })
      .then(detail => {
        if (controller.signal.aborted || seq !== detailSeqRef.current) return
        setDetailSnap({ key: detailKey, data: detail, error: null })
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== detailSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setDetailSnap({
          key: detailKey,
          data: null,
          error: err instanceof CleanCoreApiError
            ? err.message
            : 'Chưa tải được lịch điểm dừng và quyền lợi hôm nay.',
        })
      })

    return () => controller.abort()
  }, [activeParticipantBookingId, detailKey])

  // 3. Independent searchable personal trips list loader
  const requestKey = isAuthenticated ? `${phase}|${debouncedQ.trim()}|${listReloadTick}` : ''
  const listLoading = Boolean(requestKey) && listSnap?.key !== requestKey
  const trips = useMemo(
    () => (isAuthenticated && listSnap?.key === requestKey ? listSnap.items : []),
    [isAuthenticated, listSnap, requestKey],
  )
  const page = isAuthenticated && listSnap?.key === requestKey ? listSnap.page : 0
  const hasMore = isAuthenticated && listSnap?.key === requestKey ? listSnap.hasMore : false
  const listError = isAuthenticated && listSnap?.key === requestKey ? listSnap.error : null

  useEffect(() => {
    if (!requestKey) return
    loadMoreControllerRef.current?.abort()
    loadMoreControllerRef.current = null
    const controller = new AbortController()
    const seq = ++listSeqRef.current

    listMyPersonalTrips({
      phase: (phase || undefined) as PersonalTripPhase | undefined,
      q: debouncedQ.trim() || undefined,
      page: 0,
      size: PAGE_SIZE,
      signal: controller.signal,
    })
      .then(tripList => {
        if (controller.signal.aborted || seq !== listSeqRef.current) return
        setLoadingMore(false)
        setListSnap({
          key: requestKey,
          items: tripList,
          page: 0,
          hasMore: tripList.length >= PAGE_SIZE,
          error: null,
        })
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== listSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setLoadingMore(false)
        setListSnap({
          key: requestKey,
          items: [],
          page: 0,
          hasMore: false,
          error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách chuyến đi của bạn.',
        })
      })

    return () => {
      controller.abort()
      loadMoreControllerRef.current?.abort()
      loadMoreControllerRef.current = null
    }
  }, [debouncedQ, phase, requestKey])

  const focus = useMemo(() => (home ? resolvePassengerOverviewFocus(home) : null), [home])
  const relevantStop = useMemo(() => (currentDetail ? selectRelevantTripStop(currentDetail, nowMs) : null), [currentDetail, nowMs])
  const scheduledBenefits = useMemo(
    () => (currentDetail ? extractScheduledEntitlementHighlights(currentDetail, nowMs) : []),
    [currentDetail, nowMs],
  )
  const conflictingActiveTrips = useMemo(
    () => trips.filter(t => t.cruiseStatus === 'IN_PROGRESS' && t.linkStatus === 'ACTIVE' && t.myBookingPassengerId),
    [trips],
  )

  if (!isAuthenticated) {
    return <Navigate to="/login?next=%2Fmy-trips" replace />
  }

  async function handleLoadMore() {
    if (loadingMore || listLoading || !hasMore) return
    const nextPage = page + 1
    const seq = listSeqRef.current
    const activeKey = requestKey
    loadMoreControllerRef.current?.abort()
    const controller = new AbortController()
    loadMoreControllerRef.current = controller
    setLoadingMore(true)
    try {
      const nextTrips = await listMyPersonalTrips({
        phase: (phase || undefined) as PersonalTripPhase | undefined,
        q: debouncedQ.trim() || undefined,
        page: nextPage,
        size: PAGE_SIZE,
        signal: controller.signal,
      })
      if (controller.signal.aborted || seq !== listSeqRef.current) return
      setListSnap(prev => {
        if (!prev || prev.key !== activeKey) return prev
        const seen = new Set(prev.items.map(t => `${t.bookingId}:${t.myBookingPassengerId ?? ''}`))
        const merged = [...prev.items]
        for (const item of nextTrips) {
          const key = `${item.bookingId}:${item.myBookingPassengerId ?? ''}`
          if (!seen.has(key)) {
            seen.add(key)
            merged.push(item)
          }
        }
        return {
          ...prev,
          items: merged,
          page: nextPage,
          hasMore: nextTrips.length >= PAGE_SIZE,
        }
      })
    } catch (err) {
      if (controller.signal.aborted || seq !== listSeqRef.current) return
      if (err instanceof CleanCoreApiError && err.kind !== 'abort') {
        setListSnap(prev => (prev && prev.key === activeKey ? { ...prev, error: err.message } : prev))
      }
    } finally {
      if (loadMoreControllerRef.current === controller) {
        loadMoreControllerRef.current = null
      }
      if (!controller.signal.aborted && seq === listSeqRef.current) {
        setLoadingMore(false)
      }
    }
  }

  const accountMissingPhone = Boolean(home?.profile && !home.profile.normalizedPhone?.trim())

  function closeClaim() {
    setClaimTarget(null)
    setClaimChallenge(null)
    setClaimOtp('')
    setClaimError(null)
    setClaimResendCooldownSec(0)
  }

  async function handleRequestClaimOtp() {
    if (accountMissingPhone) {
      setClaimError('Tài khoản hiện chưa gắn số điện thoại nên không thể xác minh nhận chuyến qua OTP.')
      return
    }
    if (!claimTarget?.bookingCode.trim() || claimRequest.current || claimResendCooldownSec > 0 || (!claimByCode && !claimTarget.bookingPassengerId)) return
    const controller = new AbortController()
    claimRequest.current = controller
    setClaimBusy(true)
    setClaimError(null)
    setClaimSuccess(null)
    try {
      const res = await requestPassengerClaim({
        bookingCode: claimTarget.bookingCode,
        bookingPassengerId: claimChallenge?.bookingPassengerId ?? claimTarget.bookingPassengerId,
        signal: controller.signal,
      })
      if (controller.signal.aborted) return
      if (!res.bookingPassengerId) {
        setClaimError('Chưa xác định được hành khách cho mã đặt chỗ này. Vui lòng liên hệ hỗ trợ để xác minh, không cần yêu cầu thêm mã OTP.')
        return
      }
      setNowMs(getCleanCoreServerNowMs())
      setClaimOtp('')
      setClaimChallenge({ bookingPassengerId: res.bookingPassengerId, destinationMasked: res.destinationMasked, expiresAt: res.expiresAt })
      setClaimResendCooldownSec(60)
    } catch (err) {
      if (controller.signal.aborted) return
      if (err instanceof CleanCoreApiError && err.code === 'ALREADY_LINKED') {
        setClaimSuccess(err.message)
        closeClaim()
        setHomeReloadTick(t => t + 1)
        setListReloadTick(t => t + 1)
        setDetailReloadTick(t => t + 1)
        return
      }
      if (err instanceof CleanCoreApiError && (err.code === 'OTP_RESEND_COOLDOWN' || err.status === 429)) {
        setClaimError(err.message)
        setClaimResendCooldownSec(prev => (prev > 0 ? prev : 60))
        return
      }
      setClaimError(err instanceof CleanCoreApiError && [400, 403, 404, 409].includes(err.status)
        ? 'Không thể liên kết mã đặt chỗ này với tài khoản của bạn. Kiểm tra lại mã hoặc liên hệ hỗ trợ.'
        : err instanceof CleanCoreApiError ? err.message : 'Không thể gửi yêu cầu xác minh lúc này.')
    } finally {
      claimRequest.current = null
      if (!controller.signal.aborted) setClaimBusy(false)
    }
  }

  async function handleVerifyClaimOtp() {
    if (!claimTarget || !claimChallenge || !claimOtp.trim() || claimRequest.current) return
    if (getCleanCoreServerNowMs() >= Date.parse(claimChallenge.expiresAt)) {
      setClaimOtp('')
      setClaimError('Mã OTP đã hết hạn. Vui lòng bấm "Gửi lại mã mới" để tiếp tục xác minh.')
      setNowMs(getCleanCoreServerNowMs())
      return
    }
    const controller = new AbortController()
    claimRequest.current = controller
    setClaimBusy(true)
    setClaimError(null)
    try {
      const verified = await verifyPassengerClaim({
        bookingPassengerId: claimChallenge.bookingPassengerId,
        otpCode: claimOtp,
        signal: controller.signal,
      })
      if (controller.signal.aborted) return
      if (verified.linkStatus !== 'ACTIVE') {
        setClaimError('Chưa xác nhận được liên kết. Hãy tải lại danh sách chuyến đi.')
        return
      }
      setClaimSuccess(`Đã xác minh liên kết chuyến ${claimTarget.title || claimTarget.bookingCode.trim()}.`)
      closeClaim()
      setHomeReloadTick(t => t + 1)
      setListReloadTick(t => t + 1)
      setDetailReloadTick(t => t + 1)
    } catch (err) {
      if (controller.signal.aborted) return
      setClaimOtp('')
      setClaimError(err instanceof CleanCoreApiError ? err.message : 'Không thể xác minh. Hãy thử lại.')
    } finally {
      claimRequest.current = null
      if (!controller.signal.aborted) setClaimBusy(false)
    }
  }

  const claimExpired = claimChallenge !== null && nowMs >= Date.parse(claimChallenge.expiresAt)

  function openClaimModal(target: { bookingCode: string; bookingPassengerId: string | null; title: string }) {
    setClaimSuccess(null)
    setClaimError(null)
    setClaimChallenge(null)
    setClaimOtp('')
    setClaimResendCooldownSec(0)
    setClaimTarget(target)
  }

  return (
    <div className={styles.container}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 className={styles.pageHeading}>Chuyến tôi tham gia</h1>
          <p className={styles.mutedText} style={{ marginTop: 6 }}>
            Theo dõi chuyến đang diễn ra, lịch khởi hành sắp tới, phòng nghỉ, quyền lợi cá nhân và các đơn đặt chỗ liên quan đến bạn.
          </p>
        </div>
        <div className={styles.actionRow}>
          {claimByCode && (
            <Button
              type="button"
              tone="secondary"
              autoWidth
              onClick={() => openClaimModal({ bookingCode: '', bookingPassengerId: null, title: '' })}
            >
              Liên kết chuyến bằng mã đơn
            </Button>
          )}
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

      {/* Passenger Overview Region — Independent of list search & never swallowed into empty state */}
      {homeError ? (
        <Notice tone="error" title="Chưa thể tải phần tổng quan chuyến đi">
          <p style={{ margin: '0 0 8px' }}>{homeError}</p>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setHomeReloadTick(t => t + 1)}>
            Tải lại tổng quan
          </Button>
        </Notice>
      ) : homeLoading && !home ? (
        <Loading label="Đang tải tổng quan chuyến đi của bạn…" />
      ) : home && focus && (
        <section aria-label="Tổng quan chuyến đi cá nhân" style={{ display: 'grid', gap: 16 }}>
          {focus === 'CONFLICT' && (
            <Notice tone="warning" title="Có nhiều chuyến đang diễn ra cùng lúc — vui lòng chọn đúng chuyến">
              <p style={{ margin: '0 0 10px' }}>
                Hệ thống ghi nhận tài khoản của bạn liên quan tới hơn một chuyến đang vận hành. Vui lòng chọn đúng chuyến bạn đang tham gia bên dưới để xem lịch trình, điểm hẹn và điều kiện mở mã QR cá nhân.
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {conflictingActiveTrips.length > 0 ? (
                  conflictingActiveTrips.map(t => (
                    <Button
                      key={t.bookingId}
                      type="button"
                      tone="primary"
                      size="compact"
                      autoWidth
                      onClick={() => navigate(`/my-trips/${t.bookingId}`)}
                    >
                      Chọn {t.cruiseTitle} (Mã đơn {t.bookingCode})
                    </Button>
                  ))
                ) : (
                  <Button
                    type="button"
                    tone="secondary"
                    size="compact"
                    autoWidth
                    onClick={() => setPhase('IN_PROGRESS')}
                  >
                    Lọc các chuyến đang diễn ra
                  </Button>
                )}
              </div>
            </Notice>
          )}

          {focus === 'CURRENT' && home.currentTrip && (
            <div className={overviewStyles.overviewGrid}>
              <article className={overviewStyles.boardingHero} aria-label="Chuyến đi đang diễn ra">
                <div style={{ display: 'grid', gap: 8 }}>
                  <div className={overviewStyles.boardingEyebrow}>
                    Đang diễn ra · Tàu {home.currentTrip.shipName}
                  </div>
                  <h2 className={overviewStyles.boardingTitle}>{home.currentTrip.cruiseTitle}</h2>
                  {relevantStop?.overdueAllAboardDeadlineAt ? (
                    <>
                      <p className={overviewStyles.boardingSub} role="alert" style={{ fontWeight: 700, color: '#FFD6D6' }}>
                        Đã quá hạn có mặt lại trên tàu tại {relevantStop.stop.portName ?? relevantStop.stop.portCode} — vui lòng quay lại tàu ngay
                      </p>
                      <div className={overviewStyles.boardingBigTime}>
                        {formatDateTimeIct(relevantStop.overdueAllAboardDeadlineAt)}
                      </div>
                      {relevantStop.departureAt && (
                        <p className={overviewStyles.boardingSub}>
                          Dự kiến rời cảng: {formatDateTimeIct(relevantStop.departureAt)}
                        </p>
                      )}
                    </>
                  ) : relevantStop?.allAboardDeadlineAt ? (
                    <>
                      <p className={overviewStyles.boardingSub}>
                        Hạn có mặt lại trên tàu tại {relevantStop.stop.portName ?? relevantStop.stop.portCode}
                      </p>
                      <div className={overviewStyles.boardingBigTime}>
                        {formatDateTimeIct(relevantStop.allAboardDeadlineAt)}
                      </div>
                      {relevantStop.departureAt && (
                        <p className={overviewStyles.boardingSub}>
                          Dự kiến rời cảng: {formatDateTimeIct(relevantStop.departureAt)}
                        </p>
                      )}
                    </>
                  ) : (
                    <p className={overviewStyles.boardingSub}>
                      Khởi hành: {formatDateTimeIct(home.currentTrip.departureAt)} · Trở về: {formatDateTimeIct(home.currentTrip.returnAt)}
                    </p>
                  )}
                  <div className={overviewStyles.boardingMetaGrid}>
                    <span>Mã đơn: <strong>{home.currentTrip.bookingCode}</strong></span>
                    {home.currentTrip.myCabinCode && <span>Phòng: <strong>{home.currentTrip.myCabinCode}</strong></span>}
                    <span>Vai trò: <strong>{home.currentTrip.isParticipant ? 'Hành khách tham gia' : 'Người đặt hộ'}</strong></span>
                    <span>
                      Mã QR cá nhân: <strong>{home.currentTrip.isParticipant ? (home.currentTrip.qrEligible ? 'Đủ điều kiện mở trong chi tiết' : 'Chưa đủ điều kiện mở mã') : 'Không áp dụng cho người đặt hộ'}</strong>
                    </span>
                  </div>
                </div>

                <div className={overviewStyles.boardingActions}>
                  {home.currentTrip.isParticipant ? (
                    <Button
                      type="button"
                      tone="secondary"
                      autoWidth
                      onClick={() => navigate(`/my-trips/${home.currentTrip!.bookingId}`)}
                    >
                      Mở hành trình & QR cá nhân
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      tone="secondary"
                      autoWidth
                      onClick={() => navigate(`/my-bookings/${home.currentTrip!.bookingId}`)}
                    >
                      Xem đơn đặt hộ
                    </Button>
                  )}
                  {home.currentTrip.isBooker && home.currentTrip.isParticipant && (
                    <button
                      type="button"
                      className={overviewStyles.heroSecondaryBtn}
                      onClick={() => navigate(`/my-bookings/${home.currentTrip!.bookingId}`)}
                    >
                      Quản lý đơn đặt chỗ
                    </button>
                  )}
                </div>
              </article>

              <div className={overviewStyles.summaryCard}>
                <div className={overviewStyles.summaryCardHeader}>
                  <h2 className={overviewStyles.summaryCardTitle}>Lịch trình & quyền lợi trên chuyến</h2>
                  <Badge
                    label={home.currentTrip.isParticipant ? 'Hành khách tham gia' : 'Người đặt hộ'}
                    tone={home.currentTrip.isParticipant ? 'success' : 'info'}
                  />
                </div>

                {!home.currentTrip.isParticipant ? (
                  <Notice tone="info" title="Bạn là người đặt hộ cho chuyến này">
                    Mã QR cá nhân và quyền lợi trải nghiệm thuộc về hành khách tham gia chuyến. Bạn có thể theo dõi tình trạng đơn trong mục Đơn tôi đặt.
                  </Notice>
                ) : currentDetailLoading ? (
                  <Loading label="Đang tải điểm dừng và quyền lợi của bạn…" />
                ) : currentDetailError ? (
                  <Notice tone="warning" title="Chưa tải được chi tiết lịch hôm nay">
                    <p style={{ margin: '0 0 8px' }}>{currentDetailError}</p>
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setDetailReloadTick(t => t + 1)}>
                      Thử lại chi tiết
                    </Button>
                  </Notice>
                ) : (
                  <>
                    <dl className={overviewStyles.factList}>
                      <div className={overviewStyles.factRow}>
                        <dt className={overviewStyles.factTerm}>Phòng nghỉ của bạn</dt>
                        <dd className={overviewStyles.factValue}>
                          {currentDetail?.myCabinCode ?? home.currentTrip.myCabinCode ?? 'Chưa phân phòng'}
                          {(() => {
                            const deckLabel = formatDeckLabelVi(null, currentDetail?.myDeckCode)
                            return deckLabel ? ` · ${deckLabel}` : ''
                          })()}
                        </dd>
                      </div>
                      <div className={overviewStyles.factRow}>
                        <dt className={overviewStyles.factTerm}>Quyền lợi đã cấp</dt>
                        <dd className={overviewStyles.factValue}>
                          {formatPassengerCount(home.currentTrip.activeEntitlementCount, 'mục')}
                        </dd>
                      </div>
                      <div className={overviewStyles.factRow}>
                        <dt className={overviewStyles.factTerm}>Người đi cùng được quản lý</dt>
                        <dd className={overviewStyles.factValue}>
                          {formatPassengerCount(home.currentTrip.managedCompanionCount, 'người')}
                        </dd>
                      </div>
                    </dl>

                    {scheduledBenefits.length > 0 && (
                      <div className={overviewStyles.stopTimeline}>
                        {scheduledBenefits.slice(0, 2).map(item => (
                          <div key={item.entitlement.entitlementId} className={overviewStyles.stopRow}>
                            <strong>{item.entitlement.offeringName}</strong>
                            {item.nextWindowStart && (
                              <span className={styles.mutedText}>
                                Khung giờ: {formatDateTimeIct(item.nextWindowStart)}
                                {item.nextWindowEnd ? ` – ${formatDateTimeIct(item.nextWindowEnd)}` : ''}
                              </span>
                            )}
                            {item.meetingPoint && (
                              <span className={styles.mutedText}>Điểm hẹn: {item.meetingPoint}</span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          {focus === 'CURRENT' && home.currentTrip?.isParticipant && currentDetail && !currentDetailLoading && (
            <div className={overviewStyles.activeTripTabsWrap}>
              <div className={overviewStyles.activeTripTabBar} role="tablist" aria-label="Chi tiết chuyến đang diễn ra">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTripDetailTab === 'TIMELINE'}
                  className={`${overviewStyles.activeTripTabBtn} ${activeTripDetailTab === 'TIMELINE' ? overviewStyles.activeTripTabBtnActive : ''}`.trim()}
                  onClick={() => setActiveTripDetailTab('TIMELINE')}
                >
                  <span>Hành trình các chặng</span>
                  <span className={overviewStyles.activeTripTabCount}>{currentDetail.itinerary.length}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTripDetailTab === 'ENTITLEMENTS'}
                  className={`${overviewStyles.activeTripTabBtn} ${activeTripDetailTab === 'ENTITLEMENTS' ? overviewStyles.activeTripTabBtnActive : ''}`.trim()}
                  onClick={() => setActiveTripDetailTab('ENTITLEMENTS')}
                >
                  <span>Quyền lợi cá nhân</span>
                  <span className={overviewStyles.activeTripTabCount}>{currentDetail.entitlements.length}</span>
                </button>
              </div>
              {activeTripDetailTab === 'TIMELINE' ? (
                <PassengerJourneyTimeline detail={currentDetail} nowMs={nowMs} />
              ) : (
                <PassengerEntitlementProgress detail={currentDetail} nowMs={nowMs} initialLimit={5} />
              )}
            </div>
          )}

          {focus === 'UPCOMING' && home.nearestUpcomingTrip && (() => {
            const upcoming = home.nearestUpcomingTrip
            const depMs = Date.parse(upcoming.departureAt)
            const daysUntil = Number.isFinite(depMs) ? Math.ceil((depMs - nowMs) / 86_400_000) : null
            const countdownLabel = daysUntil === null
              ? 'Sắp khởi hành'
              : daysUntil <= 0
                ? 'Khởi hành hôm nay'
                : daysUntil === 1
                  ? 'Khởi hành ngày mai'
                  : `Còn ${daysUntil} ngày nữa khởi hành`
            return (
              <article className={overviewStyles.upcomingPassCard} aria-label="Thẻ chuyến đi sắp tới gần nhất">
                <div className={overviewStyles.upcomingPassMain}>
                  <div className={overviewStyles.upcomingPassBadges}>
                    <span className={overviewStyles.upcomingCountdownPill}>{countdownLabel}</span>
                    <Badge
                      label={upcoming.isParticipant ? 'Bạn tham gia' : 'Bạn đặt hộ'}
                      tone={upcoming.isParticipant ? 'success' : 'info'}
                    />
                    {upcoming.isParticipant && (
                      <Badge
                        label={upcoming.qrEligible ? 'Sẵn sàng mở QR' : 'Chưa đến giờ mở QR'}
                        tone={upcoming.qrEligible ? 'info' : 'neutral'}
                      />
                    )}
                  </div>

                  <div>
                    <h2 className={overviewStyles.upcomingPassTitle}>{upcoming.cruiseTitle}</h2>
                    <p className={styles.mutedText} style={{ margin: '4px 0 0' }}>
                      Tàu <strong>{upcoming.shipName}</strong> · Mã đơn <strong>{upcoming.bookingCode}</strong>
                    </p>
                  </div>

                  <div className={overviewStyles.upcomingPassDates}>
                    <div>
                      <span className={overviewStyles.upcomingPassMetaLabel}>Khởi hành (giờ VN)</span>
                      <strong className={overviewStyles.upcomingPassMetaVal}>{formatDateTimeIct(upcoming.departureAt)}</strong>
                    </div>
                    <div>
                      <span className={overviewStyles.upcomingPassMetaLabel}>Trở về (giờ VN)</span>
                      <strong className={overviewStyles.upcomingPassMetaVal}>{formatDateTimeIct(upcoming.returnAt)}</strong>
                    </div>
                  </div>
                </div>

                <div className={overviewStyles.upcomingPassSide}>
                  <dl className={overviewStyles.factList}>
                    {upcoming.myCabinCode && (
                      <div className={overviewStyles.factRow}>
                        <dt className={overviewStyles.factTerm}>Phòng của bạn</dt>
                        <dd className={overviewStyles.factValue}>{upcoming.myCabinCode}</dd>
                      </div>
                    )}
                    {upcoming.isParticipant && (
                      <div className={overviewStyles.factRow}>
                        <dt className={overviewStyles.factTerm}>Quyền lợi đã cấp</dt>
                        <dd className={overviewStyles.factValue}>
                          {formatPassengerCount(upcoming.activeEntitlementCount, 'mục')}
                        </dd>
                      </div>
                    )}
                    {(home.managedCompanionCount ?? 0) > 0 && (
                      <div className={overviewStyles.factRow}>
                        <dt className={overviewStyles.factTerm}>Người đi cùng được quản lý</dt>
                        <dd className={overviewStyles.factValue}>
                          {formatPassengerCount(home.managedCompanionCount, 'người')}
                        </dd>
                      </div>
                    )}
                    <div className={overviewStyles.factRow}>
                      <dt className={overviewStyles.factTerm}>Mã QR lên tàu</dt>
                      <dd className={overviewStyles.factValue}>
                        {upcoming.isParticipant
                          ? upcoming.qrEligible
                            ? 'Mở trong chi tiết chuyến'
                            : 'Mở khi đến giờ làm thủ tục'
                          : 'Cấp cho hành khách tham gia'}
                      </dd>
                    </div>
                  </dl>

                  <p className={styles.mutedText} style={{ margin: 0, fontSize: 12.5 }}>
                    {upcoming.isParticipant
                      ? 'Trang tổng quan không tự phát mã QR; hãy mở chi tiết chuyến khi cần cấp mã.'
                      : 'Bạn đặt hộ chuyến này — hành khách tham gia sẽ dùng mã QR trong tài khoản đã liên kết.'}
                  </p>

                  <div className={styles.actionRow}>
                    {upcoming.isParticipant ? (
                      <Button
                        type="button"
                        tone="primary"
                        autoWidth
                        onClick={() => navigate(`/my-trips/${upcoming.bookingId}`)}
                      >
                        Xem chi tiết chuyến đi
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        tone="primary"
                        autoWidth
                        onClick={() => navigate(`/my-bookings/${upcoming.bookingId}`)}
                      >
                        Xem đơn đặt hộ
                      </Button>
                    )}
                  </div>
                </div>
              </article>
            )
          })()}

          {focus === 'BOOKER_ONLY' && (
            <Notice tone="info" title="Bạn hiện chỉ có đơn đặt hộ cho người khác">
              <p style={{ margin: '0 0 8px' }}>
                Hệ thống ghi nhận {formatPassengerCount(home.bookerOnlyBookingCount, 'đơn đặt hộ')}. Mã QR và quyền lợi cá nhân thuộc về hành khách tham gia.
              </p>
              <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/my-bookings')}>
                Mở danh sách đơn tôi đặt
              </Button>
            </Notice>
          )}

          {(home.pendingClaimCount ?? 0) > 0 && (claimByCode || !trips.some(t => t.linkStatus === 'PENDING_VERIFICATION' && t.myBookingPassengerId)) && (
            <Notice tone="info" title={`Bạn có ${home.pendingClaimCount} chuyến đang chờ xác minh liên kết`}>
              <p style={{ margin: '0 0 8px' }}>
                {claimByCode ? 'Nhập mã đặt chỗ do người đặt hộ cung cấp để nhận mã xác minh qua điện thoại.' : 'Nếu chuyến chưa xuất hiện sau khi thanh toán, hãy tải lại hoặc liên hệ hỗ trợ kèm mã đặt chỗ.'}
              </p>
              <div className={styles.actionRow}>
                {claimByCode && (
                  <Button
                    type="button"
                    autoWidth
                    size="compact"
                    onClick={() => openClaimModal({ bookingCode: '', bookingPassengerId: null, title: '' })}
                  >
                    Nhập mã đặt chỗ
                  </Button>
                )}
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  onClick={() => {
                    setHomeReloadTick(t => t + 1)
                    setListReloadTick(t => t + 1)
                  }}
                >
                  Tải lại danh sách liên kết
                </Button>
              </div>
            </Notice>
          )}
        </section>
      )}

      {/* Section 2: Personal Trips Directory — visually separated from Active/Upcoming Focus above */}
      <section aria-label="Danh sách tất cả chuyến đi của bạn" className={overviewStyles.tripsDirectorySection}>
        <div className={overviewStyles.tripsDirectoryHeader}>
          <h2 className={overviewStyles.tripsDirectoryTitle}>Danh sách chuyến đi của bạn</h2>
          {home && (
            <div className={overviewStyles.phasePillStrip} aria-label="Lọc nhanh theo trạng thái chuyến đi của bạn">
              <button
                type="button"
                className={`${overviewStyles.phasePillBtn} ${phase === '' ? overviewStyles.phasePillBtnActive : ''}`.trim()}
                aria-pressed={phase === ''}
                onClick={() => setPhase('')}
              >
                <span>Tất cả</span>
              </button>
              <button
                type="button"
                className={`${overviewStyles.phasePillBtn} ${phase === 'UPCOMING' ? overviewStyles.phasePillBtnActive : ''}`.trim()}
                aria-pressed={phase === 'UPCOMING'}
                onClick={() => setPhase(prev => (prev === 'UPCOMING' ? '' : 'UPCOMING'))}
              >
                <span>Sắp khởi hành:</span>
                <strong>{formatPassengerCount(home.upcomingTripCount, 'chuyến')}</strong>
              </button>
              <button
                type="button"
                className={`${overviewStyles.phasePillBtn} ${phase === 'COMPLETED' ? overviewStyles.phasePillBtnActive : ''}`.trim()}
                aria-pressed={phase === 'COMPLETED'}
                onClick={() => setPhase(prev => (prev === 'COMPLETED' ? '' : 'COMPLETED'))}
              >
                <span>Đã hoàn thành:</span>
                <strong>{formatPassengerCount(home.completedTripCount, 'chuyến')}</strong>
              </button>
              {(home.bookerOnlyBookingCount ?? 0) > 0 && (
                <button
                  type="button"
                  className={overviewStyles.phasePillBtn}
                  onClick={() => navigate('/my-bookings')}
                >
                  <span>Đơn đặt hộ:</span>
                  <strong>{formatPassengerCount(home.bookerOnlyBookingCount, 'đơn')}</strong>
                </button>
              )}
              {(home.pendingClaimCount ?? 0) > 0 && (
                <span className={overviewStyles.phasePillWarn}>
                  Chờ xác minh liên kết: <strong>{formatPassengerCount(home.pendingClaimCount, 'chuyến')}</strong>
                </span>
              )}
            </div>
          )}
        </div>

        {/* Search & Phase Filter (operates strictly on listMyPersonalTrips without reloading overview) */}
        <div className={styles.filterPanel}>
          <div className={styles.filterTwoColRow}>
            <Field htmlFor="cc-mt-q" label="Tìm theo tên chuyến hoặc mã đơn">
              <input
                id="cc-mt-q"
                type="search"
                maxLength={120}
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

          {(q.trim() || phase) && (
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border-soft, #d5e0e4)' }}>
              <span className={styles.mutedText}>
                Đang lọc danh sách chuyến đi
                {q.trim() ? ` · Từ khóa "${q.trim()}"` : ''}
                {phase ? ` · ${PERSONAL_TRIP_PHASE_LABELS[phase as PersonalTripPhase] ?? 'Giai đoạn chuyến'}` : ''}
              </span>
              <Button
                type="button"
                tone="secondary"
                size="compact"
                autoWidth
                onClick={() => {
                  setQ('')
                  setDebouncedQ('')
                  setPhase('')
                }}
              >
                Xóa bộ lọc
              </Button>
            </div>
          )}
        </div>
      </section>

      {listError && (
        <Notice tone="error" title="Không thể tải danh sách chuyến đi">
          <p style={{ margin: '0 0 8px' }}>{listError}</p>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setListReloadTick(t => t + 1)}>
            Thử lại
          </Button>
        </Notice>
      )}

      {listLoading ? (
        <Loading label="Đang tải danh sách chuyến đi của bạn…" />
      ) : listError && trips.length === 0 ? null : trips.length === 0 ? (
        q.trim() || phase ? (
          <Empty title="Không tìm thấy chuyến đi khớp bộ lọc">
            <p className={styles.mutedText}>
              Thử xóa bộ lọc hoặc nhập lại tên chuyến / mã đơn khác để xem toàn bộ chuyến đi của bạn.
            </p>
            <div className={styles.actionRow} style={{ marginTop: 12, justifyContent: 'center' }}>
              <Button
                type="button"
                tone="primary"
                autoWidth
                onClick={() => {
                  setQ('')
                  setDebouncedQ('')
                  setPhase('')
                }}
              >
                Xóa bộ lọc
              </Button>
            </div>
          </Empty>
        ) : (
          <Empty title="Chưa có chuyến đi nào phù hợp trong danh sách">
            <p className={styles.mutedText}>
              Nếu bạn đã đặt hộ cho người khác, hãy xem mục "Đơn tôi đặt". Nếu bạn đi cùng chuyến do người khác đặt, chuyến sẽ hiển thị sau khi tài khoản được liên kết.
            </p>
            <div className={styles.actionRow} style={{ marginTop: 12, justifyContent: 'center' }}>
              <Button type="button" tone="secondary" autoWidth onClick={() => navigate('/my-bookings')}>
                Xem đơn tôi đặt
              </Button>
              <Button type="button" tone="primary" autoWidth onClick={() => navigate('/cruises')}>
                Khám phá chuyến
              </Button>
            </div>
          </Empty>
        )
      ) : (
        <div className={trips.length <= 2 ? styles.cardGridCompact : styles.cardGrid}>
          {trips.map(trip => {
            const isLinked = trip.linkStatus === 'ACTIVE'
            const isParticipant = isLinked && Boolean(trip.myBookingPassengerId)
            const isConflict = trip.linkStatus === 'IDENTITY_CONFLICT'
            const needsVerification = trip.linkStatus === 'PENDING_VERIFICATION' && Boolean(trip.myBookingPassengerId)
            const isNearest = home?.nearestUpcomingTrip?.bookingId === trip.bookingId
            const isCurrent = !home?.currentTripConflict && home?.currentTrip?.bookingId === trip.bookingId
            return (
              <article key={trip.bookingId} className={styles.cruiseCard}>
                <div className={styles.chipRow}>
                  {isCurrent && <Badge label="Đang diễn ra" tone="success" />}
                  {!isCurrent && isNearest && <Badge label="Chuyến sắp tới gần nhất" tone="info" />}
                  {isParticipant ? (
                    <Badge label="Hành khách tham gia" tone="success" />
                  ) : trip.isBooker ? (
                    <Badge label="Người đặt hộ" tone="info" />
                  ) : null}
                  {trip.linkStatus && (
                    <Badge
                      label={isLinked ? 'Đã liên kết' : isConflict ? 'Cần hỗ trợ liên kết' : 'Chờ xác minh liên kết'}
                      tone={isLinked ? 'success' : isConflict ? 'error' : 'warning'}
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
                  {isParticipant && trip.myCabinCode && (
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
                      Xem chi tiết chuyến đi
                    </Button>
                  ) : trip.isBooker ? (
                    <Button type="button" tone="secondary" onClick={() => navigate(`/my-bookings/${trip.bookingId}`)}>
                      Xem đơn tôi đặt
                    </Button>
                  ) : null}
                  {needsVerification && trip.myBookingPassengerId && (
                    <Button
                      type="button"
                      tone="secondary"
                      onClick={() => openClaimModal({
                        bookingCode: trip.bookingCode,
                        bookingPassengerId: trip.myBookingPassengerId!,
                        title: trip.cruiseTitle,
                      })}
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

      {!listLoading && hasMore && (
        <div style={{ display: 'flex', justifyContent: 'center', marginTop: 12 }}>
          <Button type="button" tone="secondary" autoWidth busy={loadingMore} onClick={() => void handleLoadMore()}>
            {loadingMore ? 'Đang tải thêm…' : 'Tải thêm chuyến đi'}
          </Button>
        </div>
      )}

      {claimTarget && (
        <Modal
          title="Xác minh liên kết chuyến"
          busy={claimBusy}
          dirty={!accountMissingPhone && Boolean(!claimChallenge ? claimTarget.bookingCode.trim() : claimOtp.trim())}
          onClose={closeClaim}
          footer={
            <div className={styles.actionRow} style={{ justifyContent: 'flex-end', width: '100%' }}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={claimBusy} onClick={closeClaim}>
                {accountMissingPhone ? 'Đóng' : 'Hủy'}
              </Button>
              {accountMissingPhone ? null : !claimChallenge ? (
                <Button
                  type="submit"
                  form="cc-claim-trip-form"
                  tone="primary"
                  autoWidth
                  busy={claimBusy}
                  disabled={!claimTarget.bookingCode.trim()}
                >
                  Gửi mã OTP xác minh
                </Button>
              ) : !claimExpired ? (
                <Button
                  type="submit"
                  form="cc-claim-trip-form"
                  tone="primary"
                  autoWidth
                  busy={claimBusy}
                  disabled={!claimOtp.trim()}
                >
                  Xác nhận liên kết
                </Button>
              ) : (
                <Button
                  type="button"
                  tone="primary"
                  autoWidth
                  disabled={claimBusy || claimResendCooldownSec > 0}
                  onClick={() => void handleRequestClaimOtp()}
                >
                  {claimResendCooldownSec > 0 ? `Gửi lại mã sau ${claimResendCooldownSec}s` : 'Gửi lại mã mới'}
                </Button>
              )}
            </div>
          }
        >
          {accountMissingPhone ? (
            <Notice tone="info" title="Tài khoản chưa gắn số điện thoại">
              <p style={{ margin: '0 0 8px' }}>
                Tính năng liên kết chuyến bằng mã đơn yêu cầu xác minh mã OTP qua số điện thoại gắn với tài khoản hành khách. Tài khoản đăng nhập bằng tên người dùng hiện chưa có số điện thoại nên không thể tự nhận chuyến đặt hộ qua OTP.
              </p>
              <p style={{ margin: 0 }}>
                Nếu người đặt đã nhập số điện thoại của bạn trong đơn, hãy sử dụng trang{' '}
                <Link to="/activate">Kích hoạt tài khoản bằng OTP</Link> hoặc{' '}
                <Link to="/register">Đăng ký bằng số điện thoại</Link>, hoặc liên hệ bộ phận hỗ trợ OceVie để được hỗ trợ.
              </p>
            </Notice>
          ) : (
            <form
              id="cc-claim-trip-form"
              className={styles.metaList}
              onSubmit={e => {
                e.preventDefault()
                if (claimChallenge) void handleVerifyClaimOtp()
                else void handleRequestClaimOtp()
              }}
            >
            {!claimTarget.bookingPassengerId && !claimChallenge ? (
              <Field htmlFor="claim-code" label="Mã đặt chỗ" hint="Dùng mã trên xác nhận đặt chỗ của người đặt hộ.">
                <input id="claim-code" value={claimTarget.bookingCode} disabled={claimBusy} required
                  onChange={e => {
                    setClaimTarget({ ...claimTarget, bookingCode: e.target.value })
                    setClaimError(null)
                  }} />
              </Field>
            ) : (
              <p className={styles.mutedText}>{claimTarget.title && `${claimTarget.title} · `}Mã đặt chỗ <strong>{claimTarget.bookingCode}</strong></p>
            )}
            {claimError && <Notice tone="error" title="Chưa thể xác minh">{claimError}</Notice>}
            {claimChallenge && (
              <>
                {claimExpired ? <Notice tone="warning" title="Mã OTP đã hết hạn">Yêu cầu mã mới để tiếp tục.</Notice> : (
                  <Field htmlFor="cc-claim-otp" label="Mã OTP" hint={`Đã gửi tới ${claimChallenge.destinationMasked}. Có hiệu lực đến ${formatDateTimeIct(claimChallenge.expiresAt)}.`}>
                    <input
                      id="cc-claim-otp"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      required
                      maxLength={16}
                      value={claimOtp}
                      onChange={e => {
                        setClaimOtp(e.target.value)
                        if (claimError) setClaimError(null)
                      }}
                      disabled={claimBusy}
                    />
                  </Field>
                )}
                <div className={styles.actionRow}>
                  {!claimExpired && (
                    <Button
                      type="button"
                      tone="secondary"
                      size="compact"
                      autoWidth
                      disabled={claimBusy || claimResendCooldownSec > 0}
                      onClick={() => void handleRequestClaimOtp()}
                    >
                      {claimResendCooldownSec > 0 ? `Gửi lại mã sau ${claimResendCooldownSec}s` : 'Gửi lại mã'}
                    </Button>
                  )}
                  {!claimTarget.bookingPassengerId && (
                    <Button
                      type="button"
                      tone="secondary"
                      size="compact"
                      autoWidth
                      disabled={claimBusy}
                      onClick={() => {
                        setClaimChallenge(null)
                        setClaimOtp('')
                        setClaimError(null)
                        setClaimResendCooldownSec(0)
                      }}
                    >
                      Đổi mã đặt chỗ
                    </Button>
                  )}
                </div>
              </>
            )}
          </form>
          )}
        </Modal>
      )}
    </div>
  )
}
