import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router'
import { Badge, Button, Empty, Loading, Modal, Notice, Panel } from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { getCleanCoreServerNowMs } from '@/shared/api/clean-core-session'
import {
  evaluatePassengerQrEligibility,
  getPersonalTripDetail,
  getPersonalTripShipMap,
  issuePassengerQr,
  revokePassengerQr,
  type PersonalTripDetailView,
  type QrIssueResponse,
  type ShipMapView,
} from '../api/clean-core-passenger-api'
import { LocalQrSvg } from '../components/LocalQrSvg'
import { BENEFIT_CATEGORY_LABELS } from '../api/clean-core-public-booking-api'
import { isPassengerEntitlementRevoked, passengerBenefitState, resolveJourneyStopPhase } from '../lib/passenger-overview'
import {
  classifyUsageSyncCompleteness,
  evaluateTripStopTiming,
  formatCheckinStatusLabel,
  formatCruiseStatusCustomerBadge,
  formatDateTimeIct,
  formatDeckLabelVi,
  formatDurationLabel,
  formatEntitlementSourceLabel,
  formatLocationContextLabel,
  formatTimeIct,
  formatTimingStatusLabel,
  isPassengerVisibleShipArea,
  isUuid,
  localizeVenueSummary,
  sanitizeCustomerFacingCopy,
} from '../lib/clean-core-format'
import styles from './CleanCoreBooking.module.css'

const ACTIVE_QR_VOYAGE_STATUSES = new Set(['APPROVED', 'IN_PROGRESS'])

export function CleanCorePersonalTripPage({
  isAuthenticated,
  username,
  render3DShipMap,
}: {
  isAuthenticated: boolean
  username: string
  render3DShipMap?: (params: {
    bookingId: string
    modelVersionId: string | null
    selectedNode: string
    onPickNode: (node: string) => boolean | void
    onClose3D: () => void
  }) => ReactNode
}) {
  const { bookingId } = useParams<{ bookingId: string }>()
  const navigate = useNavigate()

  const [trip, setTrip] = useState<PersonalTripDetailView | null>(null)
  const [tripSettledKey, setTripSettledKey] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [forbidden, setForbidden] = useState(false)
  const [reloadTick, setReloadTick] = useState(0)
  const [nowMs, setNowMs] = useState(() => getCleanCoreServerNowMs())
  const [revokeQrConfirm, setRevokeQrConfirm] = useState<
    | { kind: 'self'; fullName: string }
    | { kind: 'companion'; passengerId: string; fullName: string }
    | null
  >(null)

  useEffect(() => {
    if (trip?.cruiseTitle) {
      document.title = `${trip.cruiseTitle} — OceVie`
    }
  }, [trip?.cruiseTitle])

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(getCleanCoreServerNowMs()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  // Ship map state
  const [shipMap, setShipMap] = useState<ShipMapView | null>(null)
  const [mapSettledKey, setMapSettledKey] = useState('')
  const [mapError, setMapError] = useState<string | null>(null)
  const [show3DForBooking, setShow3DForBooking] = useState<string | null>(null)
  const [deckSelection, setDeckSelection] = useState<{ bookingId: string; deckCode: string } | null>(null)
  const [areaSelection, setAreaSelection] = useState<{ bookingId: string; areaCode: string } | null>(null)

  const selectedDeck = bookingId && deckSelection?.bookingId === bookingId ? deckSelection.deckCode : ''
  const selectedAreaCode = bookingId && areaSelection?.bookingId === bookingId ? areaSelection.areaCode : ''
  const setSelectedDeck = (deckCode: string) => {
    if (bookingId) setDeckSelection({ bookingId, deckCode })
  }
  const setSelectedAreaCode = (areaCode: string) => {
    if (bookingId) setAreaSelection({ bookingId, areaCode })
  }

  // Personal boarding QR state (explicit click-only issuance, memory-only, cleared on unmount or bookingId change)
  const [issuedQrState, setIssuedQrState] = useState<{ bookingId: string; data: QrIssueResponse } | null>(null)
  const [qrBusy, setQrBusy] = useState(false)
  const [qrError, setQrError] = useState<string | null>(null)
  const [companionQrById, setCompanionQrById] = useState<Record<string, QrIssueResponse>>({})
  const [companionQrBusyId, setCompanionQrBusyId] = useState<string | null>(null)
  const [companionQrErrorById, setCompanionQrErrorById] = useState<Record<string, string>>({})
  const [companionQrRevokedById, setCompanionQrRevokedById] = useState<Record<string, string>>({})

  const activeIssuedQr = issuedQrState && issuedQrState.bookingId === bookingId ? issuedQrState.data : null
  const hasServerActiveQr = trip?.qrMetadata?.activeCredentialStatus === 'ACTIVE'
  const canServerRevokeQr = Boolean(
    activeIssuedQr
    || hasServerActiveQr
    || trip?.qrMetadata?.allowedActions.includes('REVOKE_QR'),
  )

  async function handleIssuePersonalQr() {
    if (!trip || !trip.myBookingPassengerId || qrBusy) return
    setQrBusy(true)
    setQrError(null)
    try {
      const issued = await issuePassengerQr({
        bookingId: trip.bookingId,
        passengerId: trip.myBookingPassengerId,
      })
      setIssuedQrState({ bookingId: trip.bookingId, data: issued })
      setReloadTick(t => t + 1)
    } catch (err) {
      setQrError(err instanceof CleanCoreApiError ? err.message : 'Chưa thể cấp mã lên tàu lúc này.')
      if (err instanceof CleanCoreApiError && err.code === 'QR_UNAVAILABLE') {
        setReloadTick(t => t + 1)
      }
    } finally {
      setQrBusy(false)
    }
  }

  async function handleRevokePersonalQr() {
    if (!trip || !trip.myBookingPassengerId || qrBusy) return
    setQrBusy(true)
    setQrError(null)
    try {
      await revokePassengerQr({
        bookingId: trip.bookingId,
        passengerId: trip.myBookingPassengerId,
      })
      setIssuedQrState(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setQrError(err instanceof CleanCoreApiError ? err.message : 'Chưa thể thu hồi mã lên tàu lúc này.')
      if (err instanceof CleanCoreApiError && err.code === 'QR_UNAVAILABLE') {
        setReloadTick(t => t + 1)
      }
    } finally {
      setQrBusy(false)
    }
  }

  async function handleIssueManagedCompanionQr(passengerId: string) {
    if (!trip || companionQrBusyId) return
    setCompanionQrBusyId(passengerId)
    setCompanionQrErrorById(prev => ({ ...prev, [passengerId]: '' }))
    setCompanionQrRevokedById(prev => ({ ...prev, [passengerId]: '' }))
    try {
      const issued = await issuePassengerQr({ bookingId: trip.bookingId, passengerId })
      setCompanionQrById(prev => ({ ...prev, [passengerId]: issued }))
    } catch (err) {
      setCompanionQrErrorById(prev => ({
        ...prev,
        [passengerId]: err instanceof CleanCoreApiError ? err.message : 'Chưa thể cấp mã lên tàu cho người đi cùng.',
      }))
      if (err instanceof CleanCoreApiError && err.code === 'QR_UNAVAILABLE') {
        setReloadTick(t => t + 1)
      }
    } finally {
      setCompanionQrBusyId(null)
    }
  }

  async function handleRevokeManagedCompanionQr(passengerId: string) {
    if (!trip || companionQrBusyId) return
    setCompanionQrBusyId(passengerId)
    setCompanionQrErrorById(prev => ({ ...prev, [passengerId]: '' }))
    try {
      await revokePassengerQr({ bookingId: trip.bookingId, passengerId })
      setCompanionQrById(prev => {
        const next = { ...prev }
        delete next[passengerId]
        return next
      })
      setCompanionQrRevokedById(prev => ({
        ...prev,
        [passengerId]: 'Đã thu hồi mã lên tàu đang hiệu lực của hành khách này.',
      }))
    } catch (err) {
      setCompanionQrErrorById(prev => ({
        ...prev,
        [passengerId]: err instanceof CleanCoreApiError ? err.message : 'Chưa thể thu hồi mã lên tàu.',
      }))
    } finally {
      setCompanionQrBusyId(null)
    }
  }

  const validBookingId = isUuid(bookingId)
  const tripRequestKey = `${bookingId ?? ''}|${reloadTick}`
  const loading = Boolean(validBookingId && isAuthenticated) && tripSettledKey !== tripRequestKey

  useEffect(() => {
    if (!validBookingId || !isAuthenticated) return
    const controller = new AbortController()
    getPersonalTripDetail({ bookingId, signal: controller.signal })
      .then(data => {
        if (controller.signal.aborted) return
        setTrip(data)
        setError(null)
        setForbidden(false)
        setTripSettledKey(tripRequestKey)
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError) {
          if (err.kind === 'abort') return
          if (err.status === 403) {
            setForbidden(true)
            setError('Bạn không có quyền xem thông tin chuyến đi cá nhân này.')
          } else {
            setError(err.message)
          }
        } else {
          setError('Không thể tải chi tiết chuyến đi.')
        }
        setTripSettledKey(tripRequestKey)
      })
    return () => controller.abort()
  }, [bookingId, isAuthenticated, tripRequestKey, validBookingId])

  const mapRequestKey = `${bookingId ?? ''}|${trip?.shipMapAvailable ? '1' : '0'}|${reloadTick}`
  const loadingMap = Boolean(validBookingId && isAuthenticated && trip?.shipMapAvailable) && mapSettledKey !== mapRequestKey

  // Load ship map metadata when trip says shipMapAvailable
  useEffect(() => {
    if (!validBookingId || !trip?.shipMapAvailable || !isAuthenticated) return
    const controller = new AbortController()
    getPersonalTripShipMap({ bookingId, signal: controller.signal })
      .then(mapData => {
        if (controller.signal.aborted) return
        setShipMap(mapData)
        setMapError(null)
        setMapSettledKey(mapRequestKey)
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setMapError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải dữ liệu sơ đồ tàu.')
        setMapSettledKey(mapRequestKey)
      })
    return () => controller.abort()
  }, [bookingId, isAuthenticated, mapRequestKey, trip?.shipMapAvailable, validBookingId])

  if (!bookingId) return <Navigate to="/my-trips" replace />
  if (!isAuthenticated) {
    return <Navigate to={`/login?next=${encodeURIComponent(`/my-trips/${bookingId}`)}`} replace />
  }
  if (!validBookingId) {
    return (
      <div className={styles.container}>
        <Notice tone="error" title="Mã chuyến đi không hợp lệ">
          <p style={{ margin: '0 0 12px' }}>Đường dẫn chuyến đi bạn truy cập không hợp lệ. Vui lòng chọn từ danh sách chuyến bạn tham gia.</p>
          <Button type="button" tone="secondary" autoWidth onClick={() => navigate('/my-trips')}>
            Quay lại Chuyến tôi tham gia
          </Button>
        </Notice>
      </div>
    )
  }

  const show3D = show3DForBooking === bookingId

  if (loading) {
    return (
      <div className={styles.container}>
        <Loading label="Đang tải thông tin chuyến đi của bạn…" />
      </div>
    )
  }

  if (forbidden || error || !trip) {
    return (
      <div className={styles.container}>
        <Notice tone="error" title={forbidden ? 'Không có quyền truy cập' : 'Không thể hiển thị chuyến đi'}>
          <p style={{ margin: '0 0 12px' }}>{error ?? 'Không tìm thấy chuyến đi.'}</p>
          <div className={styles.actionRow}>
            <Button type="button" tone="secondary" autoWidth onClick={() => navigate('/my-trips')}>
              Quay lại Chuyến tôi tham gia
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

  const qrGuard = evaluatePassengerQrEligibility(trip)
  const prioritizeQrOnMobile = Boolean(
    trip.isParticipant
    && qrGuard.canIssueByBackend
    && qrGuard.canRenderScannableQr
    && trip.cruiseStatus !== 'COMPLETED'
    && trip.cruiseStatus !== 'CANCELLED',
  )
  const stopsWithScheduleUpdates = trip.itinerary
    .map(stop => ({ stop, timing: evaluateTripStopTiming(stop) }))
    .filter(item => item.timing.hasScheduleUpdate)
  const otherCompanions = trip.travelCompanions.filter(c => !c.self)
  const safeShipDecks = shipMap
    ? shipMap.decks.map(deck => ({
        ...deck,
        areas: deck.areas.filter(area => isPassengerVisibleShipArea(area)),
      }))
    : []
  const areaCodeByModelAreaId = new Map<string, string>()
  for (const deck of safeShipDecks) {
    for (const area of deck.areas) {
      if (area.modelAreaId && area.areaCode) {
        areaCodeByModelAreaId.set(area.modelAreaId, area.areaCode)
      }
    }
  }
  const visibleDecks = selectedDeck
    ? safeShipDecks.filter(d => d.deckCode === selectedDeck)
    : safeShipDecks
  const voyageBadge = formatCruiseStatusCustomerBadge(trip.cruiseStatus)
  const usageHasRecordedEvents = Boolean(
    trip.usageHistory
      && (trip.usageHistory.usageEvents.length > 0 || trip.usageHistory.attendanceEvents.length > 0),
  )
  const usageSyncDisplay = trip.usageHistory
    ? classifyUsageSyncCompleteness(trip.usageHistory.syncCompleteness, usageHasRecordedEvents)
    : null

  return (
    <div className={styles.container}>
      <header style={{ display: 'grid', gap: 8 }}>
        <div className={styles.actionRow}>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/my-trips')}>
            ← Chuyến tôi tham gia
          </Button>
          {voyageBadge && <Badge label={voyageBadge.label} tone={voyageBadge.tone} />}
          {trip.isParticipant && <Badge label="Hành khách tham gia" tone="success" />}
          {trip.isBooker && <Badge label="Người đặt đơn" tone="info" />}
          {trip.isParticipant && trip.myCheckinStatus && (
            <Badge label={formatCheckinStatusLabel(trip.myCheckinStatus)} tone="neutral" />
          )}
        </div>
        <h1 className={styles.pageHeading}>{trip.cruiseTitle}</h1>
        <p className={styles.mutedText}>
          Mã đơn: <strong>{trip.bookingCode}</strong> · Tàu: <strong>{trip.shipSummary?.name ?? '—'}</strong> · Khởi hành:{' '}
          <strong className={styles.tabular}>{formatDateTimeIct(trip.departureAt)}</strong> →{' '}
          <strong className={styles.tabular}>{formatDateTimeIct(trip.returnAt)}</strong> ({formatDurationLabel(trip.durationDays, trip.departureAt, trip.returnAt)})
        </p>
        {(trip.actualStartAt || trip.actualCompletionAt) && (
          <p className={styles.mutedText} style={{ margin: 0 }}>
            {trip.actualStartAt && (
              <>
                Khởi hành thực tế: <strong className={styles.tabular}>{formatDateTimeIct(trip.actualStartAt)}</strong>
              </>
            )}
            {trip.actualStartAt && trip.actualCompletionAt ? ' · ' : ''}
            {trip.actualCompletionAt && (
              <>
                Hoàn thành thực tế: <strong className={styles.tabular}>{formatDateTimeIct(trip.actualCompletionAt)}</strong>
              </>
            )}
          </p>
        )}
      </header>

      {!trip.isParticipant && trip.isBooker && (
        <Notice tone="info" title="Bạn là người đặt hộ cho đơn này">
          <p style={{ margin: '0 0 10px' }}>
            Bạn không nằm trong danh sách hành khách trực tiếp của chuyến nên không có mã lên tàu hoặc quyền lợi cá nhân riêng. Bạn có thể quản lý phòng, hành khách và thanh toán tại mục Đơn tôi đặt.
          </p>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate(`/my-bookings/${trip.bookingId}`)}>
            Xem đơn tôi đặt
          </Button>
        </Notice>
      )}

      {stopsWithScheduleUpdates.length > 0 && (
        <Notice tone="warning" title={`Cập nhật giờ hành trình (${stopsWithScheduleUpdates.length} điểm dừng)`}>
          <ul className={styles.benefitList} style={{ marginTop: 6 }}>
            {stopsWithScheduleUpdates.map(({ stop, timing }) => (
              <li key={`upd-${stop.seq}-${stop.portCode}`}>
                <strong>Điểm dừng {stop.seq} ({stop.portName ?? stop.portCode}):</strong>{' '}
                {timing.safeMessage
                  ? timing.safeMessage
                  : `Giờ cập nhật: ${formatDateTimeIct(stop.actualArrivedAt ?? stop.effectiveArrivalAt ?? stop.plannedArrivalAt)} — ${formatDateTimeIct(stop.actualDepartedAt ?? stop.effectiveDepartureAt ?? stop.plannedDepartureAt)}`}
                {stop.delayMinutes !== null && stop.delayMinutes > 0 ? ` (lệch +${stop.delayMinutes} phút)` : ''}
                {stop.allAboardDeadlineAt ? ` · Hạn lên tàu lại: ${formatDateTimeIct(stop.allAboardDeadlineAt)}` : ''}
              </li>
            ))}
          </ul>
        </Notice>
      )}

      <nav className={styles.tripQuickNav} aria-label="Điều hướng nhanh mục chuyến đi">
        {trip.isParticipant && (
          <a href="#sec-boarding-qr" className={`${styles.tripQuickLink} ${prioritizeQrOnMobile ? styles.tripQuickLinkPrimary : ''}`.trim()}>
            Mã lên tàu
          </a>
        )}
        <a href="#sec-itinerary" className={styles.tripQuickLink}>Hải trình</a>
        <a href="#sec-entitlements" className={styles.tripQuickLink}>Quyền lợi ({trip.entitlements.length})</a>
        {trip.shipMapAvailable && (
          <a href="#sec-ship-map" className={styles.tripQuickLink}>Sơ đồ tàu</a>
        )}
      </nav>

      <div className={styles.twoColLayout}>
        <div className={styles.mainStack}>
          {/* Cabin & Companion info */}
          {trip.isParticipant && (
            <Panel title="Thông tin phòng & hành khách của bạn">
              <div style={{ display: 'grid', gap: 8 }}>
                <div>Hành khách: <strong>{trip.myFullName ?? username}</strong></div>
                <div>
                  Phòng: <strong>{trip.myCabinCode ?? 'Chưa phân phòng'}</strong>
                  {trip.myCabinTypeName ? ` (${trip.myCabinTypeName})` : ''}
                  {trip.myDeckCode ? ` · ${formatDeckLabelVi(null, trip.myDeckCode) ?? `Boong ${trip.myDeckCode}`}` : ''}
                </div>
                {trip.packageName && <div>Gói dịch vụ: <strong>{trip.packageName}</strong></div>}
              </div>
            </Panel>
          )}

          {/* Itinerary */}
          <div id="sec-itinerary" className={styles.anchorSection}>
          <Panel title="Hải trình & các mốc giờ quan trọng">
            {trip.itinerary.length === 0 ? (
              <Empty title="Chưa có lịch trình chi tiết" />
            ) : (
              <ol className={styles.itineraryList}>
                {trip.itinerary.map(stop => {
                  const timing = evaluateTripStopTiming(stop)
                  const stopPhase = resolveJourneyStopPhase(stop, nowMs)
                  const arrivalDisplay = stop.actualArrivedAt ?? stop.effectiveArrivalAt ?? stop.plannedArrivalAt
                  const departureDisplay = stop.actualDepartedAt ?? stop.effectiveDepartureAt ?? stop.plannedDepartureAt
                  const allAboardMs = stop.allAboardDeadlineAt ? Date.parse(stop.allAboardDeadlineAt) : Number.NaN
                  const isAllAboardOverdue = Boolean(
                    trip.cruiseStatus.toUpperCase() === 'IN_PROGRESS'
                      && stopPhase === 'ARRIVED'
                      && !stop.actualDepartedAt
                      && Number.isFinite(allAboardMs)
                      && nowMs >= allAboardMs,
                  )
                  return (
                    <li key={`${stop.seq}-${stop.portCode}`} className={styles.itineraryStop}>
                      <div className={styles.metaRow}>
                        <strong>Điểm dừng {stop.seq}: {stop.portName ?? stop.portCode}</strong>
                        <div className={styles.actionRow} style={{ gap: 6 }}>
                          {stop.delayMinutes !== null && stop.delayMinutes > 0 && (
                            <Badge label={`Lệch +${stop.delayMinutes} phút`} tone="warning" />
                          )}
                          {stop.timingStatus && (
                            <Badge label={formatTimingStatusLabel(stop.timingStatus)} tone={timing.badgeTone} />
                          )}
                        </div>
                      </div>
                      <div className={styles.mutedText}>
                        {arrivalDisplay && (
                          <span className={styles.tabular} style={{ marginRight: 14 }}>
                            {stop.actualArrivedAt ? 'Đã đến thực tế: ' : timing.arrChanged ? 'Đến (cập nhật): ' : 'Đến dự kiến: '}
                            <strong>{formatDateTimeIct(arrivalDisplay)}</strong>
                            {(timing.arrChanged || (stop.actualArrivedAt && stop.plannedArrivalAt && stop.actualArrivedAt !== stop.plannedArrivalAt)) && stop.plannedArrivalAt && (
                              <span className={styles.plannedTimeNote} title="Giờ kế hoạch gốc">
                                {formatDateTimeIct(stop.plannedArrivalAt)}
                              </span>
                            )}
                          </span>
                        )}
                        {departureDisplay && (
                          <span className={styles.tabular}>
                            {stop.actualDepartedAt ? 'Đã rời cảng thực tế: ' : timing.depChanged ? 'Rời (cập nhật): ' : 'Rời dự kiến: '}
                            <strong>{formatDateTimeIct(departureDisplay)}</strong>
                            {(timing.depChanged || (stop.actualDepartedAt && stop.plannedDepartureAt && stop.actualDepartedAt !== stop.plannedDepartureAt)) && stop.plannedDepartureAt && (
                              <span className={styles.plannedTimeNote} title="Giờ kế hoạch gốc">
                                {formatDateTimeIct(stop.plannedDepartureAt)}
                              </span>
                            )}
                          </span>
                        )}
                      </div>
                      {(stop.earliestDisembarkAt || stop.allAboardDeadlineAt) && (
                        <div className={styles.actionRow}>
                          {stop.earliestDisembarkAt && (
                            <span className={styles.mutedText}>
                              Rời tàu sớm nhất: <strong className={styles.tabular}>{formatDateTimeIct(stop.earliestDisembarkAt)}</strong>
                            </span>
                          )}
                          {stop.allAboardDeadlineAt && (
                            isAllAboardOverdue ? (
                              <Badge
                                label={`Đã quá hạn lên tàu lại (${formatDateTimeIct(stop.allAboardDeadlineAt)}) — vui lòng quay lại tàu ngay`}
                                tone="error"
                              />
                            ) : (
                              <span className={styles.allAboardHighlight}>
                                Hạn lên tàu lại: {formatDateTimeIct(stop.allAboardDeadlineAt)}
                              </span>
                            )
                          )}
                        </div>
                      )}
                      {timing.safeMessage && (
                        <div className={styles.scheduleNoticeBox}>{timing.safeMessage}</div>
                      )}
                    </li>
                  )
                })}
              </ol>
            )}
          </Panel>
          </div>

          {/* Personal Entitlements */}
          <div id="sec-entitlements" className={styles.anchorSection}>
          <Panel title="Quyền lợi của bạn trong chuyến">
            {trip.entitlements.length === 0 ? (
              <p className={styles.mutedText}>
                {trip.isParticipant
                  ? 'Hiện chưa có quyền lợi nào được hiển thị. Nếu tài khoản vừa liên kết, vui lòng tải lại sau ít phút.'
                  : 'Quyền lợi chỉ hiển thị cho hành khách tham gia chuyến.'}
              </p>
            ) : (
              <ul className={styles.benefitList}>
                {trip.entitlements.map(ent => {
                  const cleanDesc = sanitizeCustomerFacingCopy(ent.description)
                  const cleanCond = sanitizeCustomerFacingCopy(ent.usageConditions)
                  const isRevoked = isPassengerEntitlementRevoked(ent)
                  const bState = passengerBenefitState(ent, nowMs)
                  const stateBadge =
                    bState === 'used'
                      ? { label: 'Đã sử dụng', tone: 'success' as const }
                      : bState === 'scheduled'
                        ? { label: 'Đang có khung giờ', tone: 'info' as const }
                        : bState === 'available'
                          ? { label: 'Còn hiệu lực', tone: 'neutral' as const }
                          : bState === 'future'
                            ? { label: 'Chưa đến hạn', tone: 'neutral' as const }
                            : bState === 'expired'
                              ? isRevoked
                                ? { label: 'Đã thu hồi', tone: 'error' as const }
                                : { label: 'Hết hiệu lực', tone: 'warning' as const }
                              : null
                  const locationText = ent.locationSummary
                    ? (localizeVenueSummary(ent.locationSummary) ?? ent.locationSummary)
                    : null
                  const deckText = ent.deckCode
                    ? (formatDeckLabelVi(null, ent.deckCode) ?? `Boong ${ent.deckCode}`)
                    : null
                  const showDeckSuffix = Boolean(
                    deckText
                      && (!locationText
                        || !locationText.toLocaleLowerCase('vi-VN').includes(deckText.toLocaleLowerCase('vi-VN'))),
                  )
                  return (
                    <li key={ent.entitlementId}>
                      <div className={styles.actionRow} style={{ gap: 6 }}>
                        <strong>{ent.offeringName}</strong>
                        {stateBadge && <Badge label={stateBadge.label} tone={stateBadge.tone} />}
                      </div>
                      <span className={styles.mutedText}>
                        {BENEFIT_CATEGORY_LABELS[ent.benefitCategory] ?? 'Quyền lợi khác'}
                        {formatEntitlementSourceLabel(ent.entitlementSource) ? ` · ${formatEntitlementSourceLabel(ent.entitlementSource)}` : ''}
                        {locationText ? ` · ${locationText}` : ''}
                        {showDeckSuffix && deckText ? ` · ${deckText}` : ''}
                      </span>
                      {cleanDesc && <div className={styles.mutedText}>{cleanDesc}</div>}
                      {cleanCond && <div className={styles.mutedText}>Điều kiện: {cleanCond}</div>}
                      {ent.scheduledWindows.length > 0 && (
                        <div className={styles.mutedText}>
                          Lịch:{' '}
                          {ent.scheduledWindows.map(w => (
                            <span key={w.windowId} className={styles.tabular} style={{ marginRight: 10 }}>
                              {formatDateTimeIct(w.startsAt)}–{formatTimeIct(w.endsAt)}
                            </span>
                          ))}
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </Panel>
          </div>

          {/* Menus */}
          {trip.menus.length > 0 && (
            <Panel title="Thực đơn dịch vụ đi kèm">
              <div style={{ display: 'grid', gap: 12 }}>
                {trip.menus.map(menu => {
                  const enabledItems = menu.items.filter(i => i.enabled)
                  const normMenu = menu.menuName.trim().toLocaleLowerCase('vi-VN')
                  const normOffering = menu.offeringName.trim().toLocaleLowerCase('vi-VN')
                  const menuHeading =
                    !normOffering || normMenu.includes(normOffering)
                      ? menu.menuName
                      : normOffering.includes(normMenu)
                        ? menu.offeringName
                        : `${menu.menuName} — ${menu.offeringName}`
                  return (
                    <div key={menu.menuId} className={styles.passengerCard}>
                      <strong>{menuHeading}</strong>
                      {menu.locationSummary && <div className={styles.mutedText}>Địa điểm: {localizeVenueSummary(menu.locationSummary) ?? menu.locationSummary}</div>}
                      {enabledItems.length === 0 ? (
                        <p className={styles.mutedText}>Thực đơn đang được cập nhật món.</p>
                      ) : (
                        <ul className={styles.benefitList}>
                          {enabledItems.map(item => (
                            <li key={item.menuItemId}>
                              {item.displayName}{item.portionDescription ? ` (${item.portionDescription})` : ''}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )
                })}
              </div>
            </Panel>
          )}

          {/* Usage History — map all 9 BE syncCompleteness codes accurately */}
          {trip.usageHistory && usageSyncDisplay?.showPanel && (
            <Panel title="Lịch sử sử dụng dịch vụ & tham gia hoạt động">
              <div style={{ display: 'grid', gap: 8 }}>
                <div className={styles.mutedText}>
                  Lượt dịch vụ đã ghi nhận: <strong>{trip.usageHistory.validUsageCount}</strong> · Hoạt động đã điểm danh: <strong>{trip.usageHistory.attendanceCount}</strong>
                  {trip.usageHistory.lastSyncedAt ? ` · Đồng bộ gần nhất: ${formatDateTimeIct(trip.usageHistory.lastSyncedAt)}` : ''}
                </div>
                {usageSyncDisplay.notice && (
                  <Notice tone={usageSyncDisplay.notice.tone} title={usageSyncDisplay.notice.title}>
                    {usageSyncDisplay.notice.body}
                  </Notice>
                )}
                {trip.usageHistory.usageEvents.length > 0 && (
                  <div>
                    <strong style={{ fontSize: '0.9rem' }}>Lượt sử dụng dịch vụ</strong>
                    <ul className={styles.benefitList} style={{ marginTop: 6 }}>
                      {trip.usageHistory.usageEvents.map(u => (
                        <li key={u.usageEventId}>
                          <strong>{u.offeringName}</strong> · <span className={styles.tabular}>{formatDateTimeIct(u.occurredAt)}</span>
                          {u.locationSummary ? ` · ${localizeVenueSummary(u.locationSummary) ?? u.locationSummary}` : ''}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {trip.usageHistory.attendanceEvents.length > 0 && (
                  <div>
                    <strong style={{ fontSize: '0.9rem' }}>Lượt điểm danh hoạt động</strong>
                    <ul className={styles.benefitList} style={{ marginTop: 6 }}>
                      {trip.usageHistory.attendanceEvents.map(a => {
                        const locationLabel = formatLocationContextLabel(a.locationContext)
                        return (
                          <li key={a.attendanceId}>
                            <strong>{a.offeringName}</strong> · <span className={styles.tabular}>{formatDateTimeIct(a.occurredAt)}</span>
                            {locationLabel ? ` · ${locationLabel}` : ''}
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                )}
              </div>
            </Panel>
          )}

          {/* Ship Map & Accessible Deck Fallback */}
          <div id="sec-ship-map" className={styles.anchorSection}>
          <Panel
            title="Sơ đồ tàu & vị trí dịch vụ"
            subtitle="Bạn có thể xem danh sách boong/phòng hoặc mở mô hình 3D khi cần."
          >
            {loadingMap ? (
              <Loading label="Đang tải thông tin sơ đồ tàu…" />
            ) : mapError ? (
              <Notice tone="warning" title="Chưa tải được sơ đồ tàu">
                {mapError}
              </Notice>
            ) : !trip.shipMapAvailable || !shipMap ? (
              <Empty title="Chuyến này chưa có sơ đồ tàu công bố" />
            ) : (
              <div style={{ display: 'grid', gap: 16 }}>
                <div className={show3D ? styles.shipMapStickyBar : styles.actionRow}>
                  {shipMap.assetAvailability === 'AVAILABLE' && render3DShipMap && (
                    <Button
                      type="button"
                      tone={show3D ? 'secondary' : 'primary'}
                      size="compact"
                      autoWidth
                      onClick={() => setShow3DForBooking(prev => (prev === bookingId ? null : bookingId))}
                    >
                      {show3D ? 'Ẩn mô hình 3D' : 'Mở mô hình tàu 3D'}
                    </Button>
                  )}
                  {shipMap.assetAvailability !== 'AVAILABLE' && (
                    <span className={styles.mutedText}>Mô hình 3D chưa sẵn sàng — đang hiển thị danh sách boong và vị trí dịch vụ.</span>
                  )}
                </div>

                {show3D && shipMap.assetAvailability === 'AVAILABLE' && render3DShipMap && (
                  <div style={{ display: 'grid', gap: 10 }}>
                    {render3DShipMap({
                      bookingId: trip.bookingId,
                      modelVersionId: shipMap.modelVersionId,
                      selectedNode: selectedAreaCode,
                      onClose3D: () => setShow3DForBooking(null),
                      onPickNode: nodeName => {
                        const norm = nodeName.trim().toUpperCase()
                        if (!norm) return false
                        const matchedArea = safeShipDecks
                          .flatMap(d => d.areas)
                          .find(a => a.areaCode.trim().toUpperCase() === norm || a.displayName.trim().toUpperCase() === norm)
                        if (matchedArea) {
                          setSelectedAreaCode(matchedArea.areaCode)
                          return true
                        }
                        const matchedCabin = shipMap.cabinMarkers.find(
                          m =>
                            m.cabinCode.trim().toUpperCase() === norm
                            || (m.modelCabinCode?.trim().toUpperCase() === norm),
                        )
                        if (matchedCabin) {
                          setSelectedAreaCode(matchedCabin.modelCabinCode || matchedCabin.cabinCode)
                          return true
                        }
                        return false
                      },
                    })}
                    {selectedAreaCode && (() => {
                      const matchedArea = safeShipDecks
                        .flatMap(d => d.areas.map(a => ({ ...a, deckName: d.displayName, deckCode: d.deckCode })))
                        .find(a => a.areaCode === selectedAreaCode || a.displayName === selectedAreaCode)
                      const matchedCabin = matchedArea
                        ? null
                        : shipMap.cabinMarkers.find(
                            m => m.cabinCode === selectedAreaCode || m.modelCabinCode === selectedAreaCode,
                          )
                      return (
                        <div className={styles.metaRow} role="status" aria-live="polite">
                          <span className={styles.mutedText}>
                            {matchedCabin ? 'Phòng đang chọn trên sơ đồ: ' : 'Khu vực đang chọn trên sơ đồ: '}
                            <strong>
                              {matchedArea
                                ? `${localizeVenueSummary(matchedArea.displayName) ?? matchedArea.displayName} (${formatDeckLabelVi(matchedArea.deckName, matchedArea.deckCode) ?? matchedArea.deckName})`
                                : matchedCabin
                                  ? `Phòng ${matchedCabin.cabinCode} (${matchedCabin.cabinTypeName} · ${formatDeckLabelVi(null, matchedCabin.deckCode) ?? `Boong ${matchedCabin.deckCode}`})`
                                  : localizeVenueSummary(selectedAreaCode) ?? selectedAreaCode}
                            </strong>
                          </span>
                          <Button type="button" tone="text" size="compact" autoWidth onClick={() => setSelectedAreaCode('')}>
                            Bỏ chọn
                          </Button>
                        </div>
                      )
                    })()}
                  </div>
                )}

                {shipMap.cabinMarkers.length > 0 && (
                  <div>
                    <strong>Vị trí phòng của bạn & người đi cùng</strong>
                    <ul className={styles.benefitList} style={{ marginTop: 6 }}>
                      {shipMap.cabinMarkers.map(m => {
                        const target3DNode = m.modelCabinCode || m.cabinCode
                        const isCabinPicked = Boolean(show3D && selectedAreaCode === target3DNode)
                        return (
                          <li key={m.bookingPassengerId}>
                            <div className={styles.actionRow} style={{ gap: 8 }}>
                              <span>
                                <strong>Phòng {m.cabinCode}</strong> ({m.cabinTypeName}) · {formatDeckLabelVi(null, m.deckCode) ?? `Boong ${m.deckCode}`} · {m.label}
                              </span>
                              {shipMap.assetAvailability === 'AVAILABLE' && render3DShipMap && (
                                <Button
                                  type="button"
                                  tone={isCabinPicked ? 'primary' : 'secondary'}
                                  size="compact"
                                  autoWidth
                                  aria-pressed={isCabinPicked}
                                  onClick={() => {
                                    if (isCabinPicked) {
                                      setSelectedAreaCode('')
                                      return
                                    }
                                    setShow3DForBooking(bookingId ?? null)
                                    setSelectedAreaCode(target3DNode)
                                    requestAnimationFrame(() => {
                                      const el = document.getElementById('sec-ship-map')
                                      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
                                      el?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
                                    })
                                  }}
                                >
                                  {isCabinPicked ? 'Đang định vị 3D' : 'Xem trên 3D'}
                                </Button>
                              )}
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                )}

                {shipMap.decks.length > 0 && (() => {
                  const deckTabKeys = ['', ...shipMap.decks.map(d => d.deckCode)]
                  const handleDeckTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, currentIdx: number) => {
                    let nextIdx = -1
                    if (e.key === 'ArrowRight') nextIdx = (currentIdx + 1) % deckTabKeys.length
                    else if (e.key === 'ArrowLeft') nextIdx = (currentIdx - 1 + deckTabKeys.length) % deckTabKeys.length
                    else if (e.key === 'Home') nextIdx = 0
                    else if (e.key === 'End') nextIdx = deckTabKeys.length - 1
                    if (nextIdx >= 0) {
                      e.preventDefault()
                      setSelectedDeck(deckTabKeys[nextIdx])
                      const tablist = e.currentTarget.closest('[role="tablist"]')
                      const tabs = tablist?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
                      tabs?.[nextIdx]?.focus()
                    }
                  }
                  return (
                  <div style={{ display: 'grid', gap: 10 }}>
                    <div className={styles.tabBar} role="tablist" aria-label="Chọn boong tàu">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={selectedDeck === ''}
                        tabIndex={selectedDeck === '' ? 0 : -1}
                        className={`${styles.tabBtn} ${selectedDeck === '' ? styles.tabBtnActive : ''}`}
                        onClick={() => setSelectedDeck('')}
                        onKeyDown={e => handleDeckTabKeyDown(e, 0)}
                      >
                        Tất cả boong ({shipMap.decks.length})
                      </button>
                      {shipMap.decks.map((d, idx) => (
                        <button
                          key={d.deckCode}
                          type="button"
                          role="tab"
                          aria-selected={selectedDeck === d.deckCode}
                          tabIndex={selectedDeck === d.deckCode ? 0 : -1}
                          className={`${styles.tabBtn} ${selectedDeck === d.deckCode ? styles.tabBtnActive : ''}`}
                          onClick={() => setSelectedDeck(d.deckCode)}
                          onKeyDown={e => handleDeckTabKeyDown(e, idx + 1)}
                        >
                          {formatDeckLabelVi(d.displayName, d.deckCode) ?? d.displayName}
                        </button>
                      ))}
                    </div>

                    {visibleDecks.map(deck => (
                      <div key={deck.deckCode} className={styles.passengerCard}>
                        <strong>{formatDeckLabelVi(deck.displayName, deck.deckCode) ?? deck.displayName}</strong>
                        {deck.areas.length === 0 ? (
                          <p className={styles.mutedText}>Không có khu vực công bố trên boong này.</p>
                        ) : (
                          <ul className={styles.benefitList}>
                            {deck.areas.map(area => {
                              const isPicked = selectedAreaCode === area.areaCode
                              return (
                                <li key={area.modelAreaId}>
                                  <strong>{localizeVenueSummary(area.displayName) ?? area.displayName}</strong>
                                  {area.capacity ? ` · Sức chứa ${area.capacity} khách` : ''}
                                  {show3D && (
                                    <>
                                      {' '}
                                      <Button
                                        type="button"
                                        tone={isPicked ? 'primary' : 'secondary'}
                                        size="compact"
                                        autoWidth
                                        aria-pressed={isPicked}
                                        onClick={() => setSelectedAreaCode(isPicked ? '' : area.areaCode)}
                                      >
                                        {isPicked ? 'Đang định vị 3D' : 'Định vị trên 3D'}
                                      </Button>
                                    </>
                                  )}
                                </li>
                              )
                            })}
                          </ul>
                        )}
                      </div>
                    ))}
                  </div>
                  )
                })()}

                {shipMap.onboardServices.length > 0 && (
                  <div>
                    <strong>Dịch vụ trên tàu</strong>
                    <ul className={styles.benefitList} style={{ marginTop: 6 }}>
                      {shipMap.onboardServices.map(s => {
                        const targetAreaCode = s.modelAreaId ? areaCodeByModelAreaId.get(s.modelAreaId) : undefined
                        const isServicePicked = Boolean(targetAreaCode && selectedAreaCode === targetAreaCode)
                        return (
                          <li key={s.cruiseOfferingId}>
                            <strong>{s.offeringName}</strong>
                            {s.deckCode ? ` · ${formatDeckLabelVi(null, s.deckCode) ?? `Boong ${s.deckCode}`}` : ''}
                            {s.locationSummary ? ` · ${localizeVenueSummary(s.locationSummary) ?? s.locationSummary}` : ''}{' '}
                            <Badge label={s.hasEntitlement ? 'Có quyền lợi' : 'Tham khảo'} tone={s.hasEntitlement ? 'success' : 'neutral'} />
                            {show3D && targetAreaCode && (
                              <>
                                {' '}
                                <Button
                                  type="button"
                                  tone={isServicePicked ? 'primary' : 'secondary'}
                                  size="compact"
                                  autoWidth
                                  aria-pressed={isServicePicked}
                                  onClick={() => setSelectedAreaCode(isServicePicked ? '' : targetAreaCode)}
                                >
                                  {isServicePicked ? 'Đang định vị 3D' : 'Định vị trên 3D'}
                                </Button>
                              </>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                )}

                {shipMap.shoreActivities.length > 0 && (
                  <div>
                    <strong>Hoạt động trên bờ theo điểm dừng</strong>
                    <ul className={styles.benefitList} style={{ marginTop: 6 }}>
                      {shipMap.shoreActivities.map((sa, idx) => (
                        <li key={`${sa.cruiseOfferingId}-${idx}`}>
                          <strong>{sa.offeringName}</strong>
                          {sa.locationSummary ? ` · ${localizeVenueSummary(sa.locationSummary) ?? sa.locationSummary}` : ''}{' '}
                          <Badge label={sa.hasEntitlement ? 'Có quyền lợi' : 'Tham khảo'} tone={sa.hasEntitlement ? 'success' : 'neutral'} />
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </Panel>
          </div>

          {/* Regulations */}
          {trip.regulations.length > 0 && (
            <Panel title="Quy định chuyến đi">
              <div style={{ display: 'grid', gap: 10 }}>
                {trip.regulations.map(r => (
                  <article key={`${r.code}-${r.version}`}>
                    <strong>{r.title}</strong>
                    <p className={styles.mutedText}>{r.body}</p>
                  </article>
                ))}
              </div>
            </Panel>
          )}
        </div>

        {/* Right sidebar: Personal QR & Companions */}
        <aside id="sec-boarding-qr" className={`${styles.stickyAside} ${styles.anchorSection}`} data-priority-qr={prioritizeQrOnMobile ? 'true' : undefined}>
          <Panel
            title="Mã lên tàu cá nhân"
            subtitle="Mã lên tàu cá nhân tách biệt hoàn toàn với mã chuyển khoản ngân hàng."
          >
            {qrGuard.isConflict ? (
              <Notice tone="warning" title="Cần kiểm tra lại điều kiện mã lên tàu">
                <p style={{ margin: '0 0 8px' }}>{qrGuard.reason}</p>
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
                  Tải lại trạng thái
                </Button>
              </Notice>
            ) : !qrGuard.canIssueByBackend ? (
              <Notice tone="info" title="Chưa thể hiển thị mã lên tàu">
                {qrGuard.reason}
              </Notice>
            ) : !qrGuard.canRenderScannableQr ? (
              <Notice tone="info" title="Hiện chưa thể hiển thị mã lên tàu">
                {qrGuard.reason}
              </Notice>
            ) : (
              <div style={{ display: 'grid', gap: 12 }}>
                <p className={styles.mutedText} style={{ margin: 0 }}>
                  {qrGuard.reason}{' '}
                  {hasServerActiveQr && !activeIssuedQr
                    ? `Bạn đã có mã lên tàu đang hoạt động${trip.qrMetadata?.activeCredentialExpiresAt ? ` (hiệu lực đến ${formatDateTimeIct(trip.qrMetadata.activeCredentialExpiresAt)})` : ''}. Chọn đổi mã mới sẽ tự động vô hiệu hóa mã trước đó.`
                    : 'Bấm nút bên dưới để tạo mã QR lên tàu cá nhân ngay trên thiết bị.'}
                </p>
                {qrError && (
                  <Notice tone="error" title="Không thể tạo mã lên tàu">
                    {qrError}
                  </Notice>
                )}
                {activeIssuedQr && (
                  <div style={{ display: 'grid', gap: 8, justifyItems: 'center', padding: '12px 8px', background: 'var(--surface-muted, #f6f4ef)', borderRadius: 10 }}>
                    <LocalQrSvg
                      value={activeIssuedQr.qrToken}
                      label={`Mã QR lên tàu cá nhân cho đơn ${trip.bookingCode}`}
                      sizePx={204}
                    />
                    <div className={styles.mutedText} style={{ textAlign: 'center', fontSize: '0.84rem' }}>
                      Xuất trình trực tiếp mã này tại quầy làm thủ tục lên tàu.
                      {activeIssuedQr.expiresAt ? ` Hiệu lực đến ${formatDateTimeIct(activeIssuedQr.expiresAt)}.` : ''}
                    </div>
                  </div>
                )}
                <div className={styles.actionRow}>
                  <Button
                    type="button"
                    tone={activeIssuedQr || hasServerActiveQr ? 'secondary' : 'primary'}
                    size="compact"
                    autoWidth
                    busy={qrBusy}
                    onClick={() => void handleIssuePersonalQr()}
                  >
                    {activeIssuedQr || hasServerActiveQr ? 'Đổi mã lên tàu mới' : 'Hiển thị mã lên tàu'}
                  </Button>
                  {canServerRevokeQr && (
                    <Button
                      type="button"
                      tone="danger"
                      size="compact"
                      autoWidth
                      disabled={qrBusy}
                      onClick={() => setRevokeQrConfirm({ kind: 'self', fullName: trip.myFullName ?? username })}
                    >
                      Thu hồi mã
                    </Button>
                  )}
                </div>
              </div>
            )}
          </Panel>

          {trip.managedCompanions.length > 0 && (
            <Panel title={`Người đi cùng bạn quản lý (${trip.managedCompanions.length})`}>
              <div style={{ display: 'grid', gap: 10 }}>
                {trip.managedCompanions.map(mc => {
                  const issuedMc = companionQrById[mc.bookingPassengerId] ?? null
                  const mcErr = companionQrErrorById[mc.bookingPassengerId] ?? ''
                  const mcRevoked = companionQrRevokedById[mc.bookingPassengerId] ?? ''
                  const mcBusy = companionQrBusyId === mc.bookingPassengerId
                  const canManageMcQr = ACTIVE_QR_VOYAGE_STATUSES.has(trip.cruiseStatus.toUpperCase())
                    && mc.passengerStatus.toUpperCase() === 'CONFIRMED'
                    && Boolean(trip.qrMetadata?.qrIssuanceEligible || trip.qrMetadata?.allowedActions.includes('ISSUE_QR'))
                  return (
                    <div key={mc.bookingPassengerId} style={{ display: 'grid', gap: 6, paddingBottom: 8, borderBottom: '1px solid var(--border-soft, #d5e0e4)' }}>
                      <strong>{mc.fullName}</strong>
                      <div className={styles.mutedText}>
                        {mc.cabinCode ? `Phòng ${mc.cabinCode} · ` : ''}
                        Thủ tục: {formatCheckinStatusLabel(mc.checkinStatus)} · {mc.activeEntitlementCount} quyền lợi
                      </div>
                      {canManageMcQr && (
                        <>
                          <div className={styles.actionRow}>
                            <Button
                              type="button"
                              tone={issuedMc ? 'secondary' : 'primary'}
                              size="compact"
                              autoWidth
                              busy={mcBusy}
                              disabled={Boolean(companionQrBusyId)}
                              onClick={() => void handleIssueManagedCompanionQr(mc.bookingPassengerId)}
                            >
                              {issuedMc ? 'Đổi mã lên tàu' : 'Hiển thị mã lên tàu'}
                            </Button>
                            <Button
                              type="button"
                              tone="danger"
                              size="compact"
                              autoWidth
                              disabled={Boolean(companionQrBusyId)}
                              onClick={() => setRevokeQrConfirm({ kind: 'companion', passengerId: mc.bookingPassengerId, fullName: mc.fullName })}
                            >
                              {issuedMc ? 'Thu hồi mã' : 'Thu hồi mã đang hiệu lực'}
                            </Button>
                          </div>
                          <div className={styles.mutedText} style={{ fontSize: '0.8rem' }}>
                            Lưu ý: Cấp lại mã mới sẽ tự động vô hiệu hóa mã lên tàu đã cấp trước đó.
                          </div>
                        </>
                      )}
                      {mcRevoked && !mcErr && <Notice tone="info" title="Đã thu hồi mã lên tàu">{mcRevoked}</Notice>}
                      {mcErr && <Notice tone="error" title="Chưa thể xử lý mã lên tàu">{mcErr}</Notice>}
                      {issuedMc && (
                        <div style={{ display: 'grid', gap: 4, justifyItems: 'start', paddingTop: 4 }}>
                          <LocalQrSvg value={issuedMc.qrToken} label={`Mã lên tàu của ${mc.fullName}`} sizePx={160} />
                          <span className={styles.mutedText}>
                            {issuedMc.expiresAt ? `Hiệu lực đến ${formatDateTimeIct(issuedMc.expiresAt)}` : 'Mã lên tàu đang hiệu lực'}
                          </span>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </Panel>
          )}

          {otherCompanions.length > 0 && (
            <Panel title="Người đi cùng trong đơn">
              <ul className={styles.benefitList}>
                {otherCompanions.map(c => (
                  <li key={c.bookingPassengerId}>
                    <strong>{c.displayName}</strong>
                    {c.managedCompanion ? ' (Bạn quản lý)' : ''}
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </aside>
      </div>

      {revokeQrConfirm && (() => {
        const revoking =
          revokeQrConfirm.kind === 'self'
            ? qrBusy
            : companionQrBusyId === revokeQrConfirm.passengerId
        return (
          <Modal
            title="Xác nhận thu hồi mã lên tàu"
            busy={revoking}
            protectChanges={false}
            onClose={() => {
              if (!revoking) setRevokeQrConfirm(null)
            }}
            footer={
              <div className={styles.actionRow} style={{ justifyContent: 'flex-end', width: '100%' }}>
                <Button
                  type="button"
                  tone="secondary"
                  autoWidth
                  data-overlay-dismiss
                  disabled={revoking}
                  onClick={() => setRevokeQrConfirm(null)}
                >
                  Giữ nguyên mã
                </Button>
                <Button
                  type="button"
                  tone="danger"
                  autoWidth
                  busy={revoking}
                  onClick={async () => {
                    if (revokeQrConfirm.kind === 'self') {
                      await handleRevokePersonalQr()
                    } else {
                      await handleRevokeManagedCompanionQr(revokeQrConfirm.passengerId)
                    }
                    setRevokeQrConfirm(null)
                  }}
                >
                  {revoking ? 'Đang thu hồi…' : 'Xác nhận thu hồi mã'}
                </Button>
              </div>
            }
          >
            <Notice tone="warning" title="Mã QR hiện tại sẽ mất hiệu lực ngay">
              Mã lên tàu hiện tại của hành khách <strong>{revokeQrConfirm.fullName}</strong> sẽ bị vô hiệu hóa ngay lập tức và không thể quét tại cổng lên tàu. Bạn có thể cấp lại mã mới bất cứ lúc nào khi cần.
            </Notice>
          </Modal>
        )
      })()}
    </div>
  )
}
