import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router'
import { Badge, Button, Empty, Loading, Notice, Panel } from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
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
import {
  formatCheckinStatusLabel,
  formatDateTimeIct,
  formatDurationLabel,
  formatTimeIct,
  formatTimingStatusLabel,
} from '../lib/clean-core-format'
import styles from './CleanCoreBooking.module.css'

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
    onPickNode: (node: string) => void
  }) => ReactNode
}) {
  const { bookingId } = useParams<{ bookingId: string }>()
  const navigate = useNavigate()

  const [trip, setTrip] = useState<PersonalTripDetailView | null>(null)
  const [tripSettledKey, setTripSettledKey] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [forbidden, setForbidden] = useState(false)
  const [reloadTick, setReloadTick] = useState(0)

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

  const activeIssuedQr = issuedQrState && issuedQrState.bookingId === bookingId ? issuedQrState.data : null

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
    } catch (err) {
      setQrError(err instanceof CleanCoreApiError ? err.message : 'Chưa thể cấp mã lên tàu lúc này.')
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
    } catch (err) {
      setQrError(err instanceof CleanCoreApiError ? err.message : 'Chưa thể thu hồi mã lên tàu lúc này.')
    } finally {
      setQrBusy(false)
    }
  }

  const tripRequestKey = `${bookingId ?? ''}|${reloadTick}`
  const loading = Boolean(bookingId && isAuthenticated) && tripSettledKey !== tripRequestKey

  useEffect(() => {
    if (!bookingId || !isAuthenticated) return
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
  }, [bookingId, isAuthenticated, tripRequestKey])

  const mapRequestKey = `${bookingId ?? ''}|${trip?.shipMapAvailable ? '1' : '0'}|${reloadTick}`
  const loadingMap = Boolean(bookingId && isAuthenticated && trip?.shipMapAvailable) && mapSettledKey !== mapRequestKey

  // Load ship map metadata when trip says shipMapAvailable
  useEffect(() => {
    if (!bookingId || !trip?.shipMapAvailable || !isAuthenticated) return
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
  }, [bookingId, isAuthenticated, mapRequestKey, trip?.shipMapAvailable])

  if (!bookingId) return <Navigate to="/my-trips" replace />
  if (!isAuthenticated) {
    return <Navigate to={`/login?next=${encodeURIComponent(`/my-trips/${bookingId}`)}`} replace />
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
  const otherCompanions = trip.travelCompanions.filter(c => !c.self)
  const visibleDecks = shipMap
    ? selectedDeck
      ? shipMap.decks.filter(d => d.deckCode === selectedDeck)
      : shipMap.decks
    : []

  return (
    <div className={styles.container}>
      <header style={{ display: 'grid', gap: 8 }}>
        <div className={styles.actionRow}>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/my-trips')}>
            ← Chuyến tôi tham gia
          </Button>
          {trip.isParticipant && <Badge label="Hành khách tham gia" tone="success" />}
          {trip.isBooker && <Badge label="Người đặt đơn" tone="info" />}
          {trip.isParticipant && trip.myCheckinStatus && (
            <Badge label={formatCheckinStatusLabel(trip.myCheckinStatus)} tone="neutral" />
          )}
        </div>
        <h1 style={{ margin: 0, fontFamily: 'var(--font-display)' }}>{trip.cruiseTitle}</h1>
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
                  {trip.myDeckCode ? ` · Boong ${trip.myDeckCode}` : ''}
                </div>
                {trip.packageName && <div>Gói dịch vụ: <strong>{trip.packageName}</strong></div>}
              </div>
            </Panel>
          )}

          {/* Itinerary */}
          <Panel title="Hải trình & các mốc giờ quan trọng">
            {trip.itinerary.length === 0 ? (
              <Empty title="Chưa có lịch trình chi tiết" />
            ) : (
              <ol className={styles.itineraryList}>
                {trip.itinerary.map(stop => (
                  <li key={`${stop.seq}-${stop.portCode}`} className={styles.itineraryStop}>
                    <div className={styles.metaRow}>
                      <strong>Điểm dừng {stop.seq}: {stop.portName ?? stop.portCode}</strong>
                      {stop.timingStatus && <Badge label={formatTimingStatusLabel(stop.timingStatus)} tone="neutral" />}
                    </div>
                    <div className={styles.mutedText}>
                      {(stop.effectiveArrivalAt || stop.plannedArrivalAt) && (
                        <span className={styles.tabular} style={{ marginRight: 14 }}>
                          Đến: <strong>{formatDateTimeIct(stop.effectiveArrivalAt ?? stop.plannedArrivalAt)}</strong>
                        </span>
                      )}
                      {(stop.effectiveDepartureAt || stop.plannedDepartureAt) && (
                        <span className={styles.tabular}>
                          Rời: <strong>{formatDateTimeIct(stop.effectiveDepartureAt ?? stop.plannedDepartureAt)}</strong>
                        </span>
                      )}
                    </div>
                    {stop.allAboardDeadlineAt && (
                      <div>
                        <span className={styles.allAboardHighlight}>
                          Hạn lên tàu lại: {formatDateTimeIct(stop.allAboardDeadlineAt)}
                        </span>
                      </div>
                    )}
                    {stop.publicSafeMessage && <div className={styles.mutedText}>{stop.publicSafeMessage}</div>}
                  </li>
                ))}
              </ol>
            )}
          </Panel>

          {/* Personal Entitlements */}
          <Panel title="Quyền lợi của bạn trong chuyến">
            {trip.entitlements.length === 0 ? (
              <p className={styles.mutedText}>
                {trip.isParticipant
                  ? 'Hiện chưa có quyền lợi nào được hiển thị. Nếu tài khoản vừa liên kết, vui lòng tải lại sau ít phút.'
                  : 'Quyền lợi chỉ hiển thị cho hành khách tham gia chuyến.'}
              </p>
            ) : (
              <ul className={styles.benefitList}>
                {trip.entitlements.map(ent => (
                  <li key={ent.entitlementId}>
                    <strong>{ent.offeringName}</strong>{' '}
                    <span className={styles.mutedText}>
                      ({BENEFIT_CATEGORY_LABELS[ent.benefitCategory] ?? ent.benefitCategory}
                      {ent.locationSummary ? ` · ${ent.locationSummary}` : ''}
                      {ent.deckCode ? ` · Boong ${ent.deckCode}` : ''})
                    </span>
                    {ent.description && <div className={styles.mutedText}>{ent.description}</div>}
                    {ent.usageConditions && <div className={styles.mutedText}>Điều kiện: {ent.usageConditions}</div>}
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
                ))}
              </ul>
            )}
          </Panel>

          {/* Menus */}
          {trip.menus.length > 0 && (
            <Panel title="Thực đơn dịch vụ đi kèm">
              <div style={{ display: 'grid', gap: 12 }}>
                {trip.menus.map(menu => (
                  <div key={menu.menuId} className={styles.passengerCard}>
                    <strong>{menu.menuName} — {menu.offeringName}</strong>
                    {menu.locationSummary && <div className={styles.mutedText}>Địa điểm: {menu.locationSummary}</div>}
                    <ul className={styles.benefitList}>
                      {menu.items.filter(i => i.enabled).map(item => (
                        <li key={item.menuItemId}>
                          {item.displayName}{item.portionDescription ? ` (${item.portionDescription})` : ''}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </Panel>
          )}

          {/* Usage History */}
          {trip.usageHistory && (trip.usageHistory.usageEvents.length > 0 || trip.usageHistory.attendanceEvents.length > 0) && (
            <Panel title="Lịch sử sử dụng dịch vụ & tham gia hoạt động">
              <div style={{ display: 'grid', gap: 8 }}>
                <div className={styles.mutedText}>
                  Lượt dịch vụ đã ghi nhận: <strong>{trip.usageHistory.validUsageCount}</strong> · Hoạt động đã điểm danh: <strong>{trip.usageHistory.attendanceCount}</strong>
                </div>
                {trip.usageHistory.usageEvents.length > 0 && (
                  <div>
                    <strong style={{ fontSize: '0.9rem' }}>Lượt sử dụng dịch vụ</strong>
                    <ul className={styles.benefitList} style={{ marginTop: 6 }}>
                      {trip.usageHistory.usageEvents.map(u => (
                        <li key={u.usageEventId}>
                          <strong>{u.offeringName}</strong> · <span className={styles.tabular}>{formatDateTimeIct(u.occurredAt)}</span>
                          {u.locationSummary ? ` · ${u.locationSummary}` : ''}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {trip.usageHistory.attendanceEvents.length > 0 && (
                  <div>
                    <strong style={{ fontSize: '0.9rem' }}>Lượt điểm danh hoạt động</strong>
                    <ul className={styles.benefitList} style={{ marginTop: 6 }}>
                      {trip.usageHistory.attendanceEvents.map(a => (
                        <li key={a.attendanceId}>
                          <strong>{a.offeringName}</strong> · <span className={styles.tabular}>{formatDateTimeIct(a.occurredAt)}</span>
                          {a.locationContext ? ` · ${a.locationContext}` : ''}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </Panel>
          )}

          {/* Ship Map & Accessible Deck Fallback */}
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
                <div className={styles.actionRow}>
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
                      onPickNode: setSelectedAreaCode,
                    })}
                    {selectedAreaCode && (() => {
                      const matchedArea = shipMap.decks
                        .flatMap(d => d.areas.map(a => ({ ...a, deckName: d.displayName })))
                        .find(a => a.areaCode === selectedAreaCode || a.displayName === selectedAreaCode)
                      return (
                        <div className={styles.metaRow} role="status" aria-live="polite">
                          <span className={styles.mutedText}>
                            Khu vực đang chọn trên sơ đồ:{' '}
                            <strong>
                              {matchedArea
                                ? `${matchedArea.displayName} (${matchedArea.areaCode} · ${matchedArea.deckName})`
                                : selectedAreaCode}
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
                      {shipMap.cabinMarkers.map(m => (
                        <li key={m.bookingPassengerId}>
                          <strong>Phòng {m.cabinCode}</strong> ({m.cabinTypeName}) · Boong {m.deckCode} · {m.label}
                        </li>
                      ))}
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
                          {d.displayName} ({d.deckCode})
                        </button>
                      ))}
                    </div>

                    {visibleDecks.map(deck => (
                      <div key={deck.deckCode} className={styles.passengerCard}>
                        <strong>{deck.displayName} (Boong {deck.deckCode})</strong>
                        {deck.areas.length === 0 ? (
                          <p className={styles.mutedText}>Không có khu vực công bố trên boong này.</p>
                        ) : (
                          <ul className={styles.benefitList}>
                            {deck.areas.map(area => {
                              const isPicked = selectedAreaCode === area.areaCode
                              return (
                                <li key={area.modelAreaId}>
                                  <strong>{area.displayName}</strong> ({area.areaCode})
                                  {area.capacity ? ` · Sức chứa ${area.capacity}` : ''}
                                  {show3D && (
                                    <>
                                      {' '}
                                      <Button
                                        type="button"
                                        tone={isPicked ? 'primary' : 'text'}
                                        size="compact"
                                        autoWidth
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
                      {shipMap.onboardServices.map(s => (
                        <li key={s.cruiseOfferingId}>
                          <strong>{s.offeringName}</strong>
                          {s.deckCode ? ` · Boong ${s.deckCode}` : ''}
                          {s.locationSummary ? ` · ${s.locationSummary}` : ''}{' '}
                          <Badge label={s.hasEntitlement ? 'Có quyền lợi' : 'Tham khảo'} tone={s.hasEntitlement ? 'success' : 'neutral'} />
                        </li>
                      ))}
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
                          {sa.locationSummary ? ` · ${sa.locationSummary}` : ''}{' '}
                          <Badge label={sa.hasEntitlement ? 'Có quyền lợi' : 'Tham khảo'} tone={sa.hasEntitlement ? 'success' : 'neutral'} />
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </Panel>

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
        <aside className={styles.stickyAside}>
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
                  {qrGuard.reason} Bấm nút bên dưới để tạo mã QR lên tàu cá nhân ngay trên thiết bị.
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
                    tone={activeIssuedQr ? 'secondary' : 'primary'}
                    size="compact"
                    autoWidth
                    busy={qrBusy}
                    onClick={() => void handleIssuePersonalQr()}
                  >
                    {activeIssuedQr ? 'Đổi mã lên tàu mới' : 'Hiển thị mã lên tàu'}
                  </Button>
                  {activeIssuedQr && (
                    <Button
                      type="button"
                      tone="text"
                      size="compact"
                      autoWidth
                      disabled={qrBusy}
                      onClick={() => void handleRevokePersonalQr()}
                    >
                      Thu hồi mã
                    </Button>
                  )}
                </div>
              </div>
            )}
          </Panel>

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
    </div>
  )
}
