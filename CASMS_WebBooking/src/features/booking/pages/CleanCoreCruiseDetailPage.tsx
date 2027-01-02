import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { Badge, Button, Empty, Field, Loading, Notice, Panel } from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  BENEFIT_CATEGORY_LABELS,
  COVERAGE_MODE_LABELS,
  getPublicCruiseAvailableCabins,
  getPublicCruiseDetail,
  resolvePublicCruiseAvailabilityView,
  type PublicAvailableCabin,
  type PublicAvailableCabinsResponse,
  type PublicBenefitItem,
  type PublicCruiseDetail,
} from '../api/clean-core-public-booking-api'
import {
  suggestCabinAllocation,
  validateSelectionForQuote,
  type SelectedCabinRoom,
} from '../lib/booking-selection'
import {
  formatDateIct,
  formatDateTimeIct,
  formatDeckLabelVi,
  formatDurationLabel,
  formatSaleOpenScheduleLabel,
  formatTimeIct,
  formatVnd,
  isUuid,
  localizeVenueSummary,
  sanitizeCustomerFacingCopy,
} from '../lib/clean-core-format'
import {
  resolveCabinTypeImage,
  resolveCabinTypeVietnameseDescription,
  resolvePackageExperienceImage,
  resolveVoyageHeroImage,
} from '../lib/ocevie-media'
import {
  useBookingQuote,
  useCleanCoreBookingSession,
} from '../state/booking-session-hooks'
import styles from './CleanCoreBooking.module.css'

function BenefitCardList({
  items,
  emptyText,
  unknownText = 'Chưa có thông tin quyền lợi.',
}: {
  items: readonly PublicBenefitItem[] | null
  emptyText: string
  unknownText?: string
}) {
  if (items === null) {
    return <p className={styles.mutedText}>{unknownText}</p>
  }
  if (items.length === 0) {
    return <p className={styles.mutedText}>{emptyText}</p>
  }
  return (
    <ul className={styles.benefitList}>
      {items.map(item => {
        const cleanDesc = sanitizeCustomerFacingCopy(item.description)
        const cleanCond = sanitizeCustomerFacingCopy(item.usageConditions)
        const cleanLocation = localizeVenueSummary(item.locationSummary)
        return (
          <li key={item.cruiseOfferingId || item.name}>
            <strong>{item.name}</strong>{' '}
            <span className={styles.mutedText}>
              ({BENEFIT_CATEGORY_LABELS[item.benefitCategory] ?? 'Quyền lợi khác'}
              {cleanLocation ? ` · ${cleanLocation}` : ''})
            </span>
            {(cleanDesc || cleanCond || item.scheduledWindows.length > 0 || item.coverageMode) && (
              <details className={styles.detailsDisclosure}>
                <summary>Xem điều kiện &amp; khung giờ</summary>
                <div style={{ display: 'grid', gap: 4, paddingTop: 4 }}>
                  {item.coverageMode && (
                    <div>Hình thức: {COVERAGE_MODE_LABELS[item.coverageMode] ?? 'Theo chương trình chuyến'}</div>
                  )}
                  {cleanDesc && <div>{cleanDesc}</div>}
                  {cleanCond && <div>Điều kiện áp dụng: {cleanCond}</div>}
                  {item.scheduledWindows.length > 0 && (
                    <div>
                      Khung giờ:{' '}
                      {item.scheduledWindows.map(w => (
                        <span key={w.windowId} className={styles.tabular} style={{ marginRight: 10 }}>
                          {formatDateTimeIct(w.startsAt)}–{formatTimeIct(w.endsAt)} (tối đa {w.capacity} khách)
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </details>
            )}
          </li>
        )
      })}
    </ul>
  )
}

export function CleanCoreCruiseDetailPage({ isAuthenticated = false }: { isAuthenticated?: boolean }) {
  const { cruiseId } = useParams<{ cruiseId: string }>()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const { state, dispatch } = useCleanCoreBookingSession()
  const { quote, isQuoteFresh, quoting, quoteError, requestQuote, clearQuoteError } = useBookingQuote()

  const [detail, setDetail] = useState<PublicCruiseDetail | null>(null)
  const [availability, setAvailability] = useState<PublicAvailableCabinsResponse | null>(null)
  const [totalAvailableCabinsCount, setTotalAvailableCabinsCount] = useState<number | null>(null)
  const [detailSettledKey, setDetailSettledKey] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [cabinsSettledKey, setCabinsSettledKey] = useState('')
  const [cabinsError, setCabinsError] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)

  // Optional filters for GET /available-cabins
  const [syncedCruiseId, setSyncedCruiseId] = useState(cruiseId ?? '')
  const [filterCabinTypeId, setFilterCabinTypeId] = useState('')
  const [filterDeckCode, setFilterDeckCode] = useState('')
  const [knownDecks, setKnownDecks] = useState<readonly { code: string; label: string }[]>([])
  const [filterRoomOccupancy, setFilterRoomOccupancy] = useState('')
  const [expandedCabinGroups, setExpandedCabinGroups] = useState<Record<string, boolean>>({})
  const [removedNotice, setRemovedNotice] = useState<string | null>(null)
  const [paxDraft, setPaxDraft] = useState<string | null>(null)
  const [pendingSuggestion, setPendingSuggestion] = useState<SelectedCabinRoom[] | null>(null)
  const [suggestionError, setSuggestionError] = useState<string | null>(null)
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false)

  if (syncedCruiseId !== (cruiseId ?? '')) {
    setSyncedCruiseId(cruiseId ?? '')
    setFilterCabinTypeId('')
    setFilterDeckCode('')
    setKnownDecks([])
    setFilterRoomOccupancy('')
    setExpandedCabinGroups({})
    setPendingSuggestion(null)
    setSuggestionError(null)
    setRemovedNotice(null)
  }

  const roomsRef = useRef(state.rooms)
  useEffect(() => {
    roomsRef.current = state.rooms
  }, [state.rooms])

  const initialPaxParam = Number(searchParams.get('passengers'))

  // Bind cruiseId into session selection (clears selection from another cruise)
  useEffect(() => {
    if (!cruiseId) return
    dispatch({
      type: 'SET_CRUISE',
      cruiseId,
      initialPassengers: Number.isInteger(initialPaxParam) && initialPaxParam >= 1 ? initialPaxParam : undefined,
    })
  }, [cruiseId, dispatch, initialPaxParam])

  const validCruiseId = isUuid(cruiseId)
  const detailRequestKey = `${cruiseId ?? ''}|${reloadTick}`
  const loading = validCruiseId && detailSettledKey !== detailRequestKey

  // Load cruise detail
  useEffect(() => {
    if (!validCruiseId) return
    const controller = new AbortController()
    getPublicCruiseDetail({ cruiseId, signal: controller.signal })
      .then(res => {
        if (controller.signal.aborted) return
        if (!res.publicDisplayEligible) {
          setDetail(null)
          setError('Chuyến này hiện không còn hiển thị công khai.')
        } else {
          setDetail(res)
          setError(null)
        }
        setDetailSettledKey(detailRequestKey)
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setDetail(null)
        setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải chi tiết chuyến du thuyền.')
        setDetailSettledKey(detailRequestKey)
      })
    return () => controller.abort()
  }, [cruiseId, detailRequestKey, validCruiseId])

  const [unfilteredCabins, setUnfilteredCabins] = useState<readonly PublicAvailableCabin[] | null>(null)
  const [suggestionBlockedByFilter, setSuggestionBlockedByFilter] = useState(false)

  const trimmedRoomOcc = filterRoomOccupancy.trim()
  const parsedRoomOccupancy = trimmedRoomOcc ? Number(trimmedRoomOcc) : undefined
  const roomOccupancyError =
    trimmedRoomOcc
      && (parsedRoomOccupancy === undefined
        || !Number.isInteger(parsedRoomOccupancy)
        || parsedRoomOccupancy < 1
        || parsedRoomOccupancy > 20)
      ? 'Số khách trong 1 phòng phải là số nguyên từ 1 đến 20.'
      : undefined

  const cabinsRequestKey = `${detail?.id ?? ''}|${detail?.sellable ? '1' : '0'}|${filterCabinTypeId}|${roomOccupancyError ? 'invalid' : trimmedRoomOcc}|${reloadTick}`
  const cabinsLoading = Boolean(detail?.sellable && !roomOccupancyError) && cabinsSettledKey !== cabinsRequestKey

  // Load available cabins when sellable
  useEffect(() => {
    if (!validCruiseId || !detail?.sellable || roomOccupancyError) return
    const controller = new AbortController()
    getPublicCruiseAvailableCabins({
      cruiseId,
      cabinTypeId: filterCabinTypeId || undefined,
      requestedOccupancy: parsedRoomOccupancy,
      signal: controller.signal,
    })
      .then(res => {
        if (controller.signal.aborted) return
        setAvailability(res)
        setCabinsError(null)
        if (!filterCabinTypeId && !trimmedRoomOcc) {
          setUnfilteredCabins(res.cabins)
          setTotalAvailableCabinsCount(res.cabins.filter(c => c.available).length)
          const deckMap = new Map<string, string>()
          for (const c of res.cabins) {
            const key = (c.deckCode ?? c.deckName ?? '').trim()
            if (!key || deckMap.has(key)) continue
            deckMap.set(key, formatDeckLabelVi(c.deckName, c.deckCode) ?? c.deckName?.trim() ?? c.deckCode?.trim() ?? key)
          }
          setKnownDecks(
            [...deckMap.entries()]
              .map(([code, label]) => ({ code, label }))
              .sort((a, b) => a.label.localeCompare(b.label, 'vi', { numeric: true })),
          )
          const availIds = new Set(res.cabins.filter(c => c.available).map(c => c.cruiseCabinId))
          const missingCodes = roomsRef.current
            .filter(r => !availIds.has(r.cruiseCabinId))
            .map(r => r.cabinCode)
          if (missingCodes.length > 0) {
            setRemovedNotice(`Phòng ${missingCodes.join(', ')} hiện không còn trống. Vui lòng chọn phòng khác thay thế.`)
          }
          dispatch({ type: 'RECONCILE_INVENTORY', availableCabins: res.cabins })
        } else {
          // Even when filtered, reconcile any selected room explicitly reported unavailable in this slice
          const unavailableInSlice = new Set(res.cabins.filter(c => !c.available).map(c => c.cruiseCabinId))
          const missingCodes = roomsRef.current
            .filter(r => unavailableInSlice.has(r.cruiseCabinId))
            .map(r => r.cabinCode)
          if (missingCodes.length > 0) {
            setRemovedNotice(`Phòng ${missingCodes.join(', ')} hiện không còn trống. Vui lòng chọn phòng khác thay thế.`)
            for (const r of roomsRef.current) {
              if (unavailableInSlice.has(r.cruiseCabinId)) {
                dispatch({ type: 'REMOVE_CABIN', cruiseCabinId: r.cruiseCabinId })
              }
            }
          }
        }
        setCabinsSettledKey(cabinsRequestKey)
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setCabinsError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách phòng trống.')
        setCabinsSettledKey(cabinsRequestKey)
      })
    return () => controller.abort()
  }, [cabinsRequestKey, cruiseId, detail?.sellable, dispatch, filterCabinTypeId, parsedRoomOccupancy, roomOccupancyError, trimmedRoomOcc, validCruiseId])

  async function handleRequestQuoteClick() {
    const res = await requestQuote()
    if (
      res.errorCode === 'CABIN_UNAVAILABLE'
      || res.errorCode === 'SALE_UNAVAILABLE'
      || res.errorCode === 'ROOM_OCCUPANCY_INVALID'
      || res.errorStatus === 409
      || res.errorStatus === 422
    ) {
      setReloadTick(t => t + 1)
    }
  }

  const availableDecks = useMemo(() => {
    const cabins = availability?.cabins ?? []
    const map = new Map<string, string>()
    for (const c of cabins) {
      const key = (c.deckCode ?? c.deckName ?? '').trim()
      if (!key) continue
      if (!map.has(key)) {
        map.set(key, formatDeckLabelVi(c.deckName, c.deckCode) ?? c.deckName?.trim() ?? c.deckCode?.trim() ?? key)
      }
    }
    return [...map.entries()]
      .map(([code, label]) => ({ code, label }))
      .sort((a, b) => a.label.localeCompare(b.label, 'vi', { numeric: true }))
  }, [availability])

  const deckOptions = useMemo(() => {
    const map = new Map<string, string>()
    for (const d of knownDecks) map.set(d.code, formatDeckLabelVi(d.label, d.code) ?? d.label)
    for (const d of availableDecks) {
      if (!map.has(d.code)) map.set(d.code, formatDeckLabelVi(d.label, d.code) ?? d.label)
    }
    if (filterDeckCode && !map.has(filterDeckCode)) {
      map.set(filterDeckCode, formatDeckLabelVi(null, filterDeckCode) ?? filterDeckCode)
    }
    return [...map.entries()]
      .map(([code, label]) => ({ code, label }))
      .sort((a, b) => a.label.localeCompare(b.label, 'vi', { numeric: true }))
  }, [availableDecks, filterDeckCode, knownDecks])

  const groupedCabins = useMemo(() => {
    const cabins = availability?.cabins ?? []
    const groups = new Map<string, { cabinTypeId: string; cabinTypeName: string; cabins: PublicAvailableCabin[] }>()
    for (const cabin of cabins) {
      if (filterDeckCode) {
        const cabinDeckKey = (cabin.deckCode ?? cabin.deckName ?? '').trim()
        if (cabinDeckKey !== filterDeckCode) continue
      }
      const existing = groups.get(cabin.cabinTypeId)
      if (existing) {
        existing.cabins.push(cabin)
      } else {
        groups.set(cabin.cabinTypeId, {
          cabinTypeId: cabin.cabinTypeId,
          cabinTypeName: cabin.cabinTypeName,
          cabins: [cabin],
        })
      }
    }
    return [...groups.values()]
  }, [availability, filterDeckCode])

  const selectedCabinIds = useMemo(
    () => new Set(state.rooms.map(r => r.cruiseCabinId)),
    [state.rooms],
  )

  function isCabinGroupOpen(group: { cabinTypeId: string; cabins: PublicAvailableCabin[] }, index: number): boolean {
    if (filterCabinTypeId) return true
    if (group.cabins.some(c => selectedCabinIds.has(c.cruiseCabinId))) return true
    const explicit = expandedCabinGroups[group.cabinTypeId]
    if (typeof explicit === 'boolean') return explicit
    return index === 0
  }

  function toggleCabinGroup(cabinTypeId: string, currentlyOpen: boolean) {
    setExpandedCabinGroups(prev => ({
      ...prev,
      [cabinTypeId]: !currentlyOpen,
    }))
  }

  const allGroupsExpanded = groupedCabins.length > 0 && groupedCabins.every((g, idx) => isCabinGroupOpen(g, idx))

  function handleToggleAllCabinGroups() {
    const nextOpen = !allGroupsExpanded
    const nextMap: Record<string, boolean> = {}
    for (const g of groupedCabins) {
      nextMap[g.cabinTypeId] = nextOpen
    }
    setExpandedCabinGroups(nextMap)
  }

  const remainingCapacity = availability?.remainingPassengerCapacity ?? detail?.remainingPassengerCapacity ?? 0
  const validation = useMemo(
    () => validateSelectionForQuote(state, remainingCapacity),
    [remainingCapacity, state],
  )

  const selectedPackage = useMemo(
    () => detail?.packages.find(p => p.packageId === state.servicePackageId) ?? null,
    [detail?.packages, state.servicePackageId],
  )

  const estimatedRoomsSubtotal = useMemo(
    () => state.rooms.reduce((sum, r) => sum + r.approvedRoomPriceVnd, 0),
    [state.rooms],
  )
  const estimatedPackageSubtotal = selectedPackage ? selectedPackage.unitPriceVnd * state.totalPassengers : 0
  const estimatedTotal = estimatedRoomsSubtotal + estimatedPackageSubtotal

  function handleBuildSuggestion(sourceCabins?: readonly PublicAvailableCabin[], activeFiltersOverride?: boolean) {
    setSuggestionError(null)
    setSuggestionBlockedByFilter(false)
    const activeFilter = activeFiltersOverride ?? Boolean(filterCabinTypeId || filterDeckCode || filterRoomOccupancy.trim())
    const pool = sourceCabins
      ?? (availability
        ? (filterDeckCode
            ? availability.cabins.filter(c => (c.deckCode ?? c.deckName ?? '').trim() === filterDeckCode)
            : availability.cabins)
        : null)
    if (!pool) {
      setSuggestionError('Chưa có danh sách phòng trống để đề xuất.')
      return
    }
    const proposal = suggestCabinAllocation(pool, state.totalPassengers, remainingCapacity)
    if (!proposal) {
      if (activeFilter) {
        setSuggestionError(
          `Chưa tìm được tổ hợp phòng phù hợp cho ${state.totalPassengers} khách trong danh sách đang lọc. Bộ lọc hạng phòng, boong hoặc sức chứa hiện đang thu hẹp kết quả.`,
        )
        setSuggestionBlockedByFilter(true)
      } else {
        setSuggestionError(`Chưa tìm được tổ hợp phòng phù hợp cho ${state.totalPassengers} khách với số phòng hiện có.`)
      }
      setPendingSuggestion(null)
      return
    }
    setPendingSuggestion(proposal)
  }

  function handleClearCabinFiltersAndSuggest() {
    setFilterCabinTypeId('')
    setFilterDeckCode('')
    setFilterRoomOccupancy('')
    setSuggestionBlockedByFilter(false)
    if (unfilteredCabins) {
      handleBuildSuggestion(unfilteredCabins, false)
    } else {
      setSuggestionError(null)
    }
  }

  function handleApplySuggestion() {
    if (!pendingSuggestion) return
    dispatch({ type: 'APPLY_SUGGESTION', rooms: pendingSuggestion })
    setPendingSuggestion(null)
    setRemovedNotice(null)
    clearQuoteError()
  }

  function handleProceedToCheckout() {
    if (!detail || !quote || !isQuoteFresh) return
    if (!quote.sellable || !quote.transactionReady || !detail.sellable || !detail.transactionReady) return
    dispatch({ type: 'SYNC_PASSENGER_SLOTS' })
    const checkoutPath = `/cruises/${detail.id}/checkout`
    if (!isAuthenticated) {
      navigate(`/login?next=${encodeURIComponent(checkoutPath)}`)
      return
    }
    navigate(checkoutPath)
  }

  if (loading) {
    return (
      <div className={styles.container}>
        <Loading label="Đang tải chi tiết chuyến du thuyền…" />
      </div>
    )
  }

  if (error || !detail) {
    return (
      <div className={styles.container}>
        <Notice tone="error" title={!validCruiseId ? 'Mã chuyến đi không hợp lệ' : 'Chuyến du thuyền không khả dụng'}>
          <p style={{ margin: '0 0 12px' }}>
            {!validCruiseId
              ? 'Đường dẫn chuyến du thuyền bạn truy cập không hợp lệ. Vui lòng chọn một chuyến từ danh mục công bố.'
              : (error ?? 'Chuyến du thuyền không tồn tại hoặc không còn hiển thị công khai.')}
          </p>
          <div className={styles.actionRow}>
            <Button type="button" tone="secondary" autoWidth onClick={() => navigate('/cruises')}>
              Quay về danh sách chuyến
            </Button>
            {validCruiseId && (
              <Button type="button" tone="primary" autoWidth onClick={() => setReloadTick(t => t + 1)}>
                Thử tải lại
              </Button>
            )}
          </div>
        </Notice>
      </div>
    )
  }

  const availView = resolvePublicCruiseAvailabilityView(detail)
  const quoteFlagMismatch = Boolean(
    quote && isQuoteFresh && (quote.sellable !== detail.sellable || quote.transactionReady !== detail.transactionReady),
  )
  const canProceedToBooking = Boolean(
    quote
      && isQuoteFresh
      && !quoteFlagMismatch
      && detail.sellable
      && detail.transactionReady
      && quote.sellable
      && quote.transactionReady,
  )

  const hasCabinFilter = Boolean(filterCabinTypeId || filterDeckCode || filterRoomOccupancy.trim())
  const filteredCabinsCount = (availability?.cabins ?? []).filter(c => {
    if (!c.available) return false
    if (filterDeckCode && (c.deckCode ?? c.deckName ?? '').trim() !== filterDeckCode) return false
    return true
  }).length
  const departureDateStr = formatDateIct(detail.departureAt)
  const heroVisual = resolveVoyageHeroImage({
    originPortCode: detail.itinerary[0]?.portCode,
    originPortName: detail.itinerary[0]?.portName,
    title: detail.title,
    shipName: detail.shipSummary?.name,
    itineraryPortNames: detail.itinerary.map(s => s.portName ?? s.portCode),
  })
  const durationLabel = formatDurationLabel(detail.durationDays, detail.departureAt, detail.returnAt)

  const missingStepTarget = !state.servicePackageId
    ? { href: '#sec-packages', label: 'Đi tới bước chọn gói dịch vụ' }
    : !validation.valid
      ? { href: '#sec-cabins', label: 'Đi tới bước chọn phòng' }
      : null

  return (
    <div className={`${styles.container} ${availView.canRequestQuote ? styles.containerWithStickyBar : ''}`}>
      <header className={styles.detailHeroHeader}>
        <section className={styles.detailHero} aria-label="Tổng quan chuyến du thuyền">
          <img
            src={heroVisual.src}
            alt=""
            aria-hidden="true"
            className={styles.detailHeroMedia}
          />
          <div className={styles.detailHeroScrim} aria-hidden="true" />
          <div className={styles.detailHeroContent}>
            <div className={styles.detailHeroTop}>
              <button
                type="button"
                className={styles.detailHeroBackBtn}
                onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/cruises'))}
              >
                ← Quay lại
              </button>
              <Badge label={availView.label} tone={availView.tone} />
            </div>

            <div className={styles.detailHeroHeadingBlock}>
              <p className={styles.eyebrow}>
                HẢI TRÌNH OCEVIE · {detail.shipSummary?.name ?? 'DU THUYỀN NGHỈ DƯỠNG'}
              </p>
              <h1 className={styles.heroTitle}>{detail.title}</h1>
            </div>

            <div className={styles.detailHeroFacts}>
              <div className={styles.detailHeroFact}>
                <span className={styles.detailHeroFactLabel}>Lịch khởi hành · {durationLabel}</span>
                <strong className={`${styles.detailHeroFactValue} ${styles.tabular}`}>
                  {formatDateTimeIct(detail.departureAt)} → {formatDateTimeIct(detail.returnAt)}
                </strong>
              </div>
              <div className={styles.detailHeroFact}>
                <span className={styles.detailHeroFactLabel}>Du thuyền vận hành</span>
                <strong className={styles.detailHeroFactValue}>
                  {detail.shipSummary?.name ?? 'Đang cập nhật'}
                  {detail.shipSummary?.operatingCapacity ? ` (${detail.shipSummary.operatingCapacity} khách)` : ''}
                </strong>
              </div>
              <div className={styles.detailHeroFact}>
                <span className={styles.detailHeroFactLabel}>Sức chứa còn lại</span>
                <strong className={`${styles.detailHeroFactValue} ${styles.tabular}`}>
                  {remainingCapacity} khách · {detail.itinerary.length} điểm dừng
                </strong>
              </div>
            </div>
          </div>
        </section>

        <nav className={styles.jumpNav} aria-label="Lối tắt nội dung chuyến">
          <a className={styles.jumpLink} href="#sec-itinerary">Lịch trình</a>
          <a className={styles.jumpLink} href="#sec-packages">{availView.canRequestQuote ? 'Chọn gói' : 'Gói dịch vụ'}</a>
          <a className={styles.jumpLink} href="#sec-cabins">{availView.canRequestQuote ? 'Chọn phòng' : 'Hạng phòng'}</a>
          {availView.canRequestQuote && <a className={styles.jumpLink} href="#sec-quote">Báo giá</a>}
        </nav>
      </header>

      {availView.reason && (
        <Notice tone={availView.tone === 'info' ? 'info' : 'warning'} title={availView.label}>
          <p style={{ margin: 0 }}>
            {availView.reason}
            {detail.saleState === 'NOT_YET_OPEN' && detail.saleOpenAt ? (() => {
              const openInfo = formatSaleOpenScheduleLabel(detail.saleOpenAt)
              return openInfo.isPast ? (
                <> Trạng thái hiện tại: <strong>{openInfo.text}</strong>.</>
              ) : (
                <>
                  {' '}Thời gian mở bán công bố:{' '}
                  <strong className={styles.tabular}>{openInfo.text}</strong>.
                </>
              )
            })() : null}
          </p>
        </Notice>
      )}

      <div className={availView.canRequestQuote ? styles.twoColLayout : styles.singleColLayout}>
        <div className={styles.mainStack}>
          {/* 1. Itinerary */}
          <div id="sec-itinerary" className={styles.anchorSection}>
            <Panel title="Lịch trình các điểm dừng" subtitle="Giờ địa phương Việt Nam (24 giờ)">
              {detail.itinerary.length === 0 ? (
                <Empty title="Chưa có lịch trình chi tiết công bố" />
              ) : (
                <ol className={styles.itineraryList}>
                  {detail.itinerary.map((stop, idx) => {
                    const isFirstStop = idx === 0
                    const isLastStop = idx === detail.itinerary.length - 1 && detail.itinerary.length > 1
                    const sameArrivalDeparture = Boolean(stop.arrivalAt && stop.departureAt && stop.arrivalAt === stop.departureAt)
                    const arrivalDateStr = stop.arrivalAt ? formatDateIct(stop.arrivalAt) : null
                    const departureDateStopStr = stop.departureAt ? formatDateIct(stop.departureAt) : null
                    const isOvernightStop = Boolean(arrivalDateStr && departureDateStopStr && arrivalDateStr !== departureDateStopStr)
                    const isNextDay = Boolean(arrivalDateStr && arrivalDateStr !== departureDateStr)
                    return (
                      <li key={`${stop.seq}-${stop.portCode}`} className={styles.itineraryStop}>
                        <div className={styles.metaRow}>
                          <div className={styles.itineraryStopHeader}>
                            <span className={`${styles.itineraryStepBadge} ${styles.tabular}`} aria-hidden="true">
                              {String(stop.seq).padStart(2, '0')}
                            </span>
                            <strong>
                              Điểm dừng {stop.seq}: {stop.portName ?? stop.portCode}
                            </strong>
                          </div>
                          {(isOvernightStop || isNextDay) && (
                            <Badge label={isOvernightStop ? 'Qua đêm tại điểm dừng' : `Ngày ${arrivalDateStr}`} tone="info" />
                          )}
                        </div>
                        <div className={styles.mutedText}>
                          {isFirstStop && stop.departureAt && (!stop.arrivalAt || sameArrivalDeparture) ? (
                            <span className={styles.tabular}>
                              Giờ khởi hành: <strong>{formatDateTimeIct(stop.departureAt)}</strong>
                            </span>
                          ) : isLastStop && stop.arrivalAt && (!stop.departureAt || sameArrivalDeparture) ? (
                            <span className={styles.tabular}>
                              Giờ cập bến kết thúc: <strong>{formatDateTimeIct(stop.arrivalAt)}</strong>
                            </span>
                          ) : (
                            <>
                              {stop.arrivalAt && (
                                <span className={styles.tabular} style={{ marginRight: 16 }}>
                                  Đến dự kiến: <strong>{formatDateTimeIct(stop.arrivalAt)}</strong>
                                </span>
                              )}
                              {stop.departureAt && (
                                <span className={styles.tabular}>
                                  Rời dự kiến: <strong>{formatDateTimeIct(stop.departureAt)}</strong>
                                </span>
                              )}
                            </>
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
                              <span className={styles.allAboardHighlight}>
                                Hạn lên tàu lại: {formatDateTimeIct(stop.allAboardDeadlineAt)}
                              </span>
                            )}
                          </div>
                        )}
                      </li>
                    )
                  })}
                </ol>
              )}
            </Panel>
          </div>

          {/* 2. Ship-included benefits */}
          <Panel
            title="Quyền lợi chung trên tàu"
            subtitle="Áp dụng chung cho hành khách trên tàu, tách riêng với quyền lợi từng gói dịch vụ."
          >
            <BenefitCardList
              items={detail.shipIncludedBenefits}
              emptyText="Chưa có quyền lợi chung riêng biệt được công bố."
            />
          </Panel>

          {/* 3. Package comparison & selection */}
          <div id="sec-packages" className={styles.anchorSection}>
            <Panel
              title={availView.canRequestQuote ? 'Chọn 1 gói dịch vụ chung cho cả đoàn' : 'Các gói dịch vụ công bố'}
              subtitle="Mọi hành khách trong cùng đơn sử dụng chung một gói dịch vụ đã chọn."
            >
              {detail.packages.length === 0 ? (
                <Empty title="Chưa có gói dịch vụ nào được mở cho chuyến này" />
              ) : (
                <div className={`${styles.packageGrid} ${detail.packages.length === 3 ? styles.packageGridThree : ''}`}>
                  {detail.packages.map(pkg => {
                    const selected = state.servicePackageId === pkg.packageId
                    const pkgVisual = resolvePackageExperienceImage({
                      code: pkg.code,
                      name: pkg.name,
                      benefitNames: pkg.benefits?.map(b => b.name),
                    })
                    return (
                      <div
                        key={pkg.packageId}
                        className={`${styles.selectableCard} ${selected ? styles.selectableCardActive : ''}`}
                      >
                        <div className={styles.selectableCardVisual}>
                          <img
                            src={pkgVisual.src}
                            alt=""
                            aria-hidden="true"
                            loading="lazy"
                            className={styles.selectableCardVisualImg}
                          />
                          <div className={styles.cardVisualScrim} aria-hidden="true" />
                          {selected && (
                            <div className={styles.cardVisualTop}>
                              <Badge label="Đang chọn" tone="info" />
                            </div>
                          )}
                        </div>
                        <div style={{ display: 'grid', gap: 6 }}>
                          <strong className={styles.selectableCardTitle} title={pkg.name}>{pkg.name}</strong>
                          <div className={styles.metaRow}>
                            <span className={styles.priceHighlight}>{formatVnd(pkg.unitPriceVnd)} / khách</span>
                            {pkg.benefits && pkg.benefits.length > 0 && (
                              <Badge label={`Gồm ${pkg.benefits.length} quyền lợi`} tone="neutral" />
                            )}
                          </div>
                        </div>
                        <BenefitCardList
                          items={pkg.benefits}
                          emptyText="Gói này chưa có quyền lợi bổ sung."
                          unknownText="Chưa có thông tin quyền lợi của gói."
                        />
                        {availView.canRequestQuote && (
                          <div className={styles.selectableCardFooter}>
                            <Button
                              type="button"
                              tone={selected ? 'primary' : 'secondary'}
                              size="compact"
                              aria-pressed={selected}
                              onClick={() => {
                                dispatch({ type: 'SET_PACKAGE', servicePackageId: pkg.packageId })
                                clearQuoteError()
                              }}
                            >
                              {selected ? 'Đang chọn gói này' : 'Chọn gói này'}
                            </Button>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </Panel>
          </div>

          {/* 4. Cabin types overview & concrete cabin selection */}
          <div id="sec-cabins" className={styles.anchorSection}>
            <Panel
              title={availView.canRequestQuote ? 'Hạng phòng & chọn phòng cụ thể' : 'Hạng phòng công bố'}
              subtitle={
                availView.canRequestQuote
                  ? 'Giá hiển thị là giá trọn mỗi phòng. Bấm vào hạng phòng để lọc nhanh danh sách phòng trống bên dưới.'
                  : 'Giá hiển thị là giá trọn mỗi phòng theo hạng phòng công bố.'
              }
            >
              {detail.cabinTypes.length > 0 && (
                <div style={{ display: 'grid', gap: 10, marginBottom: 16 }}>
                  <div className={styles.filterToolbar}>
                    <strong style={{ fontSize: '0.92rem' }}>Các hạng phòng trên chuyến</strong>
                    {availView.canRequestQuote && hasCabinFilter && (
                      <Button
                        type="button"
                        tone="text"
                        size="compact"
                        autoWidth
                        onClick={() => {
                          setFilterCabinTypeId('')
                          setFilterDeckCode('')
                          setFilterRoomOccupancy('')
                        }}
                      >
                        Xóa bộ lọc phòng
                      </Button>
                    )}
                  </div>
                  <div className={detail.cabinTypes.length === 2 || detail.cabinTypes.length === 4 ? styles.cabinTypeGridEven : styles.cabinList}>
                    {detail.cabinTypes.map(ct => {
                      const active = availView.canRequestQuote && filterCabinTypeId === ct.cabinTypeId
                      const cabinVisual = resolveCabinTypeImage({ code: ct.code, name: ct.name })
                      const cabinViDesc = resolveCabinTypeVietnameseDescription({ code: ct.code, name: ct.name })
                      const cardInner = (
                        <>
                          <div className={styles.cabinTypeVisual}>
                            <img
                              src={cabinVisual.src}
                              alt=""
                              aria-hidden="true"
                              loading="lazy"
                              className={styles.cabinTypeVisualImg}
                            />
                            <div className={styles.cardVisualScrim} aria-hidden="true" />
                            <div className={styles.cabinTypeVisualBadge}>
                              <Badge label={`Còn ${ct.availableCabins} phòng`} tone={active ? 'info' : 'neutral'} />
                            </div>
                          </div>
                          <div className={styles.cabinTypeBody}>
                            <strong className={styles.cabinTypeName}>{ct.name}</strong>
                            {cabinViDesc && <span className={styles.cabinTypeSubtitle}>{cabinViDesc}</span>}
                            <div className={styles.mutedText}>Sức chứa: {ct.minOccupancy}–{ct.maxOccupancy} khách/phòng</div>
                            <div className={styles.priceHighlight}>{formatVnd(ct.roomPriceVnd)} / phòng</div>
                          </div>
                        </>
                      )
                      if (!availView.canRequestQuote) {
                        return (
                          <article key={ct.cabinTypeId} className={styles.cabinTypeCard}>
                            {cardInner}
                          </article>
                        )
                      }
                      return (
                        <button
                          key={ct.cabinTypeId}
                          type="button"
                          aria-pressed={active}
                          className={`${styles.cabinTypeButton} ${active ? styles.cabinTypeButtonActive : ''}`}
                          onClick={() => {
                            const nextId = filterCabinTypeId === ct.cabinTypeId ? '' : ct.cabinTypeId
                            setFilterCabinTypeId(nextId)
                            if (nextId) {
                              setExpandedCabinGroups(prev => ({ ...prev, [nextId]: true }))
                              const targetEl = document.getElementById('sec-cabin-list')
                              if (targetEl) {
                                targetEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
                              }
                            }
                          }}
                        >
                          {cardInner}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {!availView.canRequestQuote ? (
                <Notice tone="info" title="Chưa mở chọn phòng">
                  Chuyến hiện chưa mở bán nên không thể chọn phòng hay xem báo giá.
                </Notice>
              ) : (
                <div style={{ display: 'grid', gap: 16 }}>
                  <div className={`${styles.cabinControlBar} ${(deckOptions.length > 1 || Boolean(filterDeckCode)) ? styles.cabinControlBarWithDeck : ''}`.trim()}>
                    <Field
                      htmlFor="cc-detail-pax"
                      label="Tổng số hành khách *"
                      error={
                        paxDraft !== null && paxDraft !== '' && Number(paxDraft) === 0
                          ? 'Số hành khách tối thiểu là 1.'
                          : remainingCapacity > 0 && state.totalPassengers > remainingCapacity
                            ? `Số hành khách (${state.totalPassengers}) vượt quá sức chứa còn lại của chuyến (${remainingCapacity} khách).`
                            : undefined
                      }
                      hint={
                        paxDraft !== null && Number(paxDraft) > Math.max(1, remainingCapacity)
                          ? `Sức chứa còn lại tối đa của chuyến là ${remainingCapacity} khách — hệ thống đang áp dụng ${remainingCapacity} khách.`
                          : `Tối đa ${remainingCapacity} khách còn trống.`
                      }
                    >
                      <input
                        id="cc-detail-pax"
                        type="text"
                        inputMode="numeric"
                        value={paxDraft ?? String(state.totalPassengers)}
                        onChange={e => {
                          const raw = e.target.value.replace(/[^\d]/g, '')
                          setPaxDraft(raw)
                          const val = Number(raw)
                          if (raw !== '' && Number.isInteger(val) && val >= 1) {
                            const clamped = Math.min(val, Math.max(1, remainingCapacity))
                            dispatch({ type: 'SET_TOTAL_PASSENGERS', totalPassengers: clamped })
                            setPendingSuggestion(null)
                            clearQuoteError()
                          }
                        }}
                        onBlur={() => setPaxDraft(null)}
                      />
                    </Field>

                    <Field htmlFor="cc-cabin-type-filter" label="Lọc theo hạng phòng">
                      <select
                        id="cc-cabin-type-filter"
                        value={filterCabinTypeId}
                        onChange={e => setFilterCabinTypeId(e.target.value)}
                      >
                        <option value="">Tất cả hạng phòng</option>
                        {detail.cabinTypes.map(ct => (
                          <option key={ct.cabinTypeId} value={ct.cabinTypeId}>
                            {ct.name} ({ct.availableCabins} phòng)
                          </option>
                        ))}
                      </select>
                    </Field>

                    {(deckOptions.length > 1 || Boolean(filterDeckCode)) && (
                      <Field htmlFor="cc-cabin-deck-filter" label="Lọc theo boong">
                        <select
                          id="cc-cabin-deck-filter"
                          value={filterDeckCode}
                          onChange={e => setFilterDeckCode(e.target.value)}
                        >
                          <option value="">Tất cả boong ({deckOptions.length})</option>
                          {deckOptions.map(deck => (
                            <option key={deck.code} value={deck.code}>
                              {deck.label}
                            </option>
                          ))}
                        </select>
                      </Field>
                    )}

                    <Field
                      htmlFor="cc-room-occ-filter"
                      label="Số khách / phòng"
                      error={roomOccupancyError}
                    >
                      <input
                        id="cc-room-occ-filter"
                        type="number"
                        min={1}
                        max={20}
                        step={1}
                        placeholder="Tùy chọn, VD: 2"
                        value={filterRoomOccupancy}
                        onChange={e => setFilterRoomOccupancy(e.target.value)}
                      />
                    </Field>

                    <div className={styles.cabinControlActionCell}>
                      <span className={styles.controlLabelSpacer} aria-hidden="true">&nbsp;</span>
                      <Button type="button" tone="secondary" autoWidth onClick={() => handleBuildSuggestion()}>
                        Đề xuất chia phòng
                      </Button>
                    </div>
                  </div>

                  {suggestionError && (
                    <Notice tone="warning" title="Chưa có đề xuất tự động">
                      <p style={{ margin: suggestionBlockedByFilter ? '0 0 8px' : 0 }}>{suggestionError}</p>
                      {suggestionBlockedByFilter && (
                        <Button
                          type="button"
                          tone="secondary"
                          size="compact"
                          autoWidth
                          onClick={handleClearCabinFiltersAndSuggest}
                        >
                          Xóa bộ lọc &amp; đề xuất lại
                        </Button>
                      )}
                    </Notice>
                  )}

                  {pendingSuggestion && (
                    <Notice tone="info" title="Đề xuất phân bổ phòng (chưa bảo đảm giữ chỗ)">
                      <p style={{ margin: '0 0 8px' }}>
                        Đề xuất cho {state.totalPassengers} khách:{' '}
                        {pendingSuggestion.map(r => {
                          const deckLabel = formatDeckLabelVi(r.deckName, r.deckCode)
                          return `Phòng ${r.cabinCode} (${r.cabinTypeName}${deckLabel ? ` · ${deckLabel}` : ''}, ${r.passengerCount} khách)`
                        }).join(' · ')}.
                        Tình trạng phòng thực tế được kiểm tra lại khi xem báo giá và tạo đơn.
                      </p>
                      <div className={styles.actionRow}>
                        <Button type="button" tone="primary" size="compact" autoWidth onClick={handleApplySuggestion}>
                          Áp dụng đề xuất này
                        </Button>
                        <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setPendingSuggestion(null)}>
                          Bỏ qua
                        </Button>
                      </div>
                    </Notice>
                  )}

                  {removedNotice && (
                    <Notice tone="warning" title="Tình trạng phòng vừa thay đổi">
                      {removedNotice}
                    </Notice>
                  )}

                  <div className={styles.filterToolbar}>
                    <span className={styles.mutedText}>
                      {hasCabinFilter && totalAvailableCabinsCount !== null
                        ? `Đang hiển thị ${filteredCabinsCount} / ${totalAvailableCabinsCount} phòng trống theo bộ lọc (các phòng bạn đã chọn vẫn được giữ nguyên).`
                        : totalAvailableCabinsCount !== null
                          ? `Tổng cộng ${totalAvailableCabinsCount} phòng trống có thể chọn.`
                          : ''}
                    </span>
                    {groupedCabins.length > 1 && !filterCabinTypeId && (
                      <Button
                        type="button"
                        tone="text"
                        size="compact"
                        autoWidth
                        onClick={handleToggleAllCabinGroups}
                      >
                        {allGroupsExpanded ? 'Thu gọn hạng phòng' : `Mở rộng tất cả (${groupedCabins.length} hạng)`}
                      </Button>
                    )}
                  </div>

                  <Notice
                    tone={validation.valid ? 'success' : 'info'}
                    title={
                      validation.valid
                        ? `Đã xếp đủ ${validation.assignedCount}/${state.totalPassengers} khách vào ${state.rooms.length} phòng`
                        : validation.message ?? `Đã xếp ${validation.assignedCount}/${state.totalPassengers} khách`
                    }
                  >
                    {validation.valid
                      ? (isQuoteFresh && quote
                          ? 'Báo giá tham khảo đã hiển thị ở cột tóm tắt bên phải. Bạn có thể tiếp tục đặt chỗ hoặc điều chỉnh phòng.'
                          : 'Bạn có thể bấm "Xem báo giá" để nhận báo giá theo lựa chọn hiện tại.')
                      : 'Chọn thêm phòng hoặc điều chỉnh số khách từng phòng cho khớp tổng số khách của nhóm.'}
                  </Notice>

                  {cabinsError && (
                    <Notice tone="error" title="Không thể tải danh sách phòng trống">
                      <p style={{ margin: '0 0 8px' }}>{cabinsError}</p>
                      <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
                        Tải lại danh sách phòng
                      </Button>
                    </Notice>
                  )}

                  {cabinsLoading ? (
                    <Loading label="Đang tải danh sách phòng trống…" />
                  ) : cabinsError && groupedCabins.length === 0 ? null : groupedCabins.length === 0 ? (
                    <Empty title="Không có phòng trống phù hợp với bộ lọc hiện tại">
                      {hasCabinFilter && (
                        <div style={{ marginTop: 10 }}>
                          <Button
                            type="button"
                            tone="secondary"
                            size="compact"
                            autoWidth
                            onClick={() => {
                              setFilterCabinTypeId('')
                              setFilterDeckCode('')
                              setFilterRoomOccupancy('')
                            }}
                          >
                            Xem lại tất cả phòng trống
                          </Button>
                        </div>
                      )}
                    </Empty>
                  ) : (
                    <div id="sec-cabin-list" style={{ display: 'grid', gap: 14 }}>
                      {groupedCabins.map((group, idx) => {
                        const isOpen = isCabinGroupOpen(group, idx)
                        const selectedInGroupCount = group.cabins.filter(c => selectedCabinIds.has(c.cruiseCabinId)).length
                        const minGroupPrice = group.cabins.reduce(
                          (min, c) => (c.approvedRoomPriceVnd < min ? c.approvedRoomPriceVnd : min),
                          group.cabins[0]?.approvedRoomPriceVnd ?? 0,
                        )
                        return (
                          <div key={group.cabinTypeId} className={styles.cabinGroup}>
                            <button
                              type="button"
                              className={styles.cabinGroupToggle}
                              aria-expanded={isOpen}
                              onClick={() => toggleCabinGroup(group.cabinTypeId, isOpen)}
                            >
                              <span className={styles.cabinGroupToggleMain}>
                                <strong>{group.cabinTypeName}</strong>
                                <span className={styles.mutedText}>
                                  {group.cabins.length} phòng trống · từ {formatVnd(minGroupPrice)}/phòng
                                </span>
                              </span>
                              <span className={styles.cabinGroupToggleMeta}>
                                {selectedInGroupCount > 0 && (
                                  <Badge label={`Đã chọn ${selectedInGroupCount}`} tone="info" />
                                )}
                                <span className={styles.cabinGroupToggleAction}>
                                  {isOpen ? 'Thu gọn ▴' : `Xem ${group.cabins.length} phòng ▾`}
                                </span>
                              </span>
                            </button>

                            {isOpen && (
                              <div className={styles.cabinList}>
                                {group.cabins.map(cabin => {
                                  const selectedRoom = state.rooms.find(r => r.cruiseCabinId === cabin.cruiseCabinId)
                                  return (
                                    <div
                                      key={cabin.cruiseCabinId}
                                      className={`${styles.cabinItem} ${selectedRoom ? styles.cabinItemSelected : ''}`}
                                    >
                                      <div className={styles.metaRow}>
                                        <strong>Phòng {cabin.cabinCode}</strong>
                                        <Badge
                                          label={selectedRoom ? 'Đã chọn' : cabin.available ? 'Còn trống' : 'Không khả dụng'}
                                          tone={selectedRoom ? 'info' : cabin.available ? 'success' : 'neutral'}
                                        />
                                      </div>
                                      <div className={styles.mutedText}>
                                        Sức chứa: {cabin.minOccupancy}–{cabin.maxOccupancy} khách
                                        {(cabin.deckName || cabin.deckCode) ? ` · ${formatDeckLabelVi(cabin.deckName, cabin.deckCode) ?? cabin.deckCode}` : ''}
                                      </div>
                                      <div className={styles.priceValue}>{formatVnd(cabin.approvedRoomPriceVnd)} / phòng</div>

                                      {selectedRoom ? (
                                        <div style={{ display: 'grid', gap: 8 }}>
                                          <div className={styles.stepperRow}>
                                            <span className={styles.mutedText}>Số khách:</span>
                                            <div className={styles.stepperControl}>
                                              <Button
                                                type="button"
                                                tone="secondary"
                                                size="compact"
                                                autoWidth
                                                disabled={selectedRoom.passengerCount <= selectedRoom.minOccupancy}
                                                aria-label={`Giảm số khách phòng ${cabin.cabinCode}`}
                                                onClick={() => {
                                                  dispatch({
                                                    type: 'SET_ROOM_PASSENGER_COUNT',
                                                    cruiseCabinId: cabin.cruiseCabinId,
                                                    passengerCount: selectedRoom.passengerCount - 1,
                                                  })
                                                  clearQuoteError()
                                                }}
                                              >
                                                −
                                              </Button>
                                              <strong className={styles.tabular}>{selectedRoom.passengerCount}</strong>
                                              <Button
                                                type="button"
                                                tone="secondary"
                                                size="compact"
                                                autoWidth
                                                disabled={selectedRoom.passengerCount >= selectedRoom.maxOccupancy}
                                                aria-label={`Tăng số khách phòng ${cabin.cabinCode}`}
                                                onClick={() => {
                                                  dispatch({
                                                    type: 'SET_ROOM_PASSENGER_COUNT',
                                                    cruiseCabinId: cabin.cruiseCabinId,
                                                    passengerCount: selectedRoom.passengerCount + 1,
                                                  })
                                                  clearQuoteError()
                                                }}
                                              >
                                                +
                                              </Button>
                                            </div>
                                          </div>
                                          <Button
                                            type="button"
                                            tone="danger"
                                            size="compact"
                                            autoWidth
                                            aria-label={`Bỏ chọn phòng ${cabin.cabinCode}`}
                                            onClick={() => {
                                              dispatch({ type: 'REMOVE_CABIN', cruiseCabinId: cabin.cruiseCabinId })
                                              clearQuoteError()
                                            }}
                                          >
                                            Bỏ chọn
                                          </Button>
                                        </div>
                                      ) : (
                                        <Button
                                          type="button"
                                          tone="secondary"
                                          size="compact"
                                          disabled={!cabin.available}
                                          onClick={() => {
                                            dispatch({ type: 'ADD_CABIN', cabin })
                                            clearQuoteError()
                                          }}
                                        >
                                          Chọn phòng {cabin.cabinCode}
                                        </Button>
                                      )}
                                    </div>
                                  )
                                })}
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )}
            </Panel>
          </div>

          {/* 5. Regulations */}
          <Panel title="Quy định hành trình" subtitle="Áp dụng cho hành khách tham gia chuyến du thuyền.">
            {detail.regulations.length === 0 ? (
              <p className={styles.mutedText}>Chưa có quy định bổ sung công bố cho chuyến này.</p>
            ) : detail.regulations.length <= 2 ? (
              <div style={{ display: 'grid', gap: 12 }}>
                {detail.regulations.map(reg => (
                  <article key={`${reg.code}-${reg.version}`}>
                    <strong>{reg.title}</strong>
                    <p className={styles.mutedText} style={{ marginTop: 4 }}>{reg.body}</p>
                  </article>
                ))}
              </div>
            ) : (
              <div style={{ display: 'grid', gap: 8 }}>
                {detail.regulations.map((reg, idx) => (
                  <details
                    key={`${reg.code}-${reg.version}`}
                    open={idx === 0}
                    style={{
                      border: '1px solid var(--border-soft, #d5e0e4)',
                      borderRadius: 10,
                      padding: '10px 14px',
                      background: 'var(--surface, #ffffff)',
                    }}
                  >
                    <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
                      {reg.title}
                    </summary>
                    <p className={styles.mutedText} style={{ margin: '8px 0 0' }}>{reg.body}</p>
                  </details>
                ))}
              </div>
            )}
          </Panel>
        </div>

        {/* Sticky summary & Quote sidebar — only shown when cruise allows room/package selection & quoting */}
        {availView.canRequestQuote && (
        <aside id="sec-quote" className={`${styles.stickyAside} ${styles.anchorSection}`} aria-label="Tóm tắt lựa chọn và báo giá">
          <Panel title="Tóm tắt lựa chọn">
            <ul className={styles.summaryList}>
              <li className={styles.summaryRow}>
                <span>Tổng số hành khách</span>
                <strong className={styles.tabular}>{state.totalPassengers} khách</strong>
              </li>
              <li className={styles.summaryRow}>
                <span className={styles.summaryLabelNoWrap}>Gói dịch vụ</span>
                <strong>{selectedPackage ? selectedPackage.name : 'Chưa chọn'}</strong>
              </li>
              <li className={styles.summaryRow}>
                <span>Số phòng đã chọn</span>
                <strong className={styles.tabular}>{state.rooms.length} phòng</strong>
              </li>
              {availView.canProceedBooking && detail.saleCloseAt && (
                <li className={styles.summaryRow} style={{ fontSize: '0.85rem' }}>
                  <span className={styles.mutedText}>Nhận đặt chỗ đến</span>
                  <span className={styles.tabular}>{formatDateTimeIct(detail.saleCloseAt)}</span>
                </li>
              )}
              {!(quote && isQuoteFresh) && state.rooms.map(r => {
                const deckLabel = formatDeckLabelVi(r.deckName, r.deckCode)
                return (
                  <li key={r.cruiseCabinId} className={styles.summaryRow} style={{ fontSize: '0.85rem' }}>
                    <span>Phòng {r.cabinCode} ({r.cabinTypeName}{deckLabel ? ` · ${deckLabel}` : ''}, {r.passengerCount} khách)</span>
                    <span className={styles.priceValue}>{formatVnd(r.approvedRoomPriceVnd)}</span>
                  </li>
                )
              })}
              {state.rooms.length > 0 && selectedPackage && !isQuoteFresh && (
                <li className={`${styles.summaryRow} ${styles.summaryTotal}`}>
                  <span>Tạm tính chưa báo giá</span>
                  <span className={styles.priceHighlight}>{formatVnd(estimatedTotal)}</span>
                </li>
              )}
            </ul>

            {availView.canRequestQuote && (
              <div className={styles.desktopSummaryActions}>
                {missingStepTarget && (
                  <a className={styles.jumpLink} href={missingStepTarget.href}>
                    {missingStepTarget.label} →
                  </a>
                )}

                <Button
                  type="button"
                  tone={isQuoteFresh ? 'secondary' : 'primary'}
                  className={isQuoteFresh ? styles.quoteRefreshBtn : undefined}
                  busy={quoting}
                  disabled={!validation.valid || quoting}
                  onClick={() => void handleRequestQuoteClick()}
                >
                  {quoting ? 'Đang tính báo giá…' : isQuoteFresh ? 'Cập nhật lại báo giá' : 'Xem báo giá'}
                </Button>

                {quoteError && (
                  <Notice tone="error" title="Không thể lấy báo giá">
                    {quoteError}
                  </Notice>
                )}

                {quote && isQuoteFresh && (
                  <div style={{ display: 'grid', gap: 10 }}>
                    <div className={styles.quoteResultCard} role="status" aria-live="polite">
                      <div className={styles.quoteResultHeader}>
                        <span className={styles.quoteResultTitle}>
                          <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                            <circle cx="10" cy="10" r="8.5" stroke="currentColor" strokeWidth="1.6" />
                            <path d="M6.5 10.3 8.8 12.6 13.7 7.6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                          Báo giá tham khảo
                        </span>
                        <span className={styles.quoteResultHint}>Chưa giữ phòng</span>
                      </div>
                      <ul className={styles.summaryList}>
                        {quote.rooms.map(r => (
                          <li key={r.cruiseCabinId} className={styles.summaryRow} style={{ fontSize: '0.84rem' }}>
                            <span>Phòng {r.cabinCode} · {r.cabinTypeName} ({r.passengerCount} khách)</span>
                            <span className={styles.priceValue}>{formatVnd(r.roomPriceVnd)}</span>
                          </li>
                        ))}
                        {quote.rooms.length > 1 && (
                          <li className={styles.summaryRow} style={{ fontSize: '0.84rem' }}>
                            <span>Tổng tiền phòng ({quote.rooms.length} phòng)</span>
                            <span className={styles.priceValue}>{formatVnd(quote.roomTotalVnd)}</span>
                          </li>
                        )}
                        <li className={styles.summaryRow} style={{ fontSize: '0.84rem' }}>
                          <span>Gói ({formatVnd(quote.packageUnitPriceVnd)} × {quote.passengerCount} khách)</span>
                          <span className={styles.priceValue}>{formatVnd(quote.packageTotalVnd)}</span>
                        </li>
                        <li className={`${styles.summaryRow} ${styles.summaryTotal}`}>
                          <span className={styles.summaryLabelNoWrap}>Tổng cộng</span>
                          <span className={styles.priceHighlight}>{formatVnd(quote.totalAmountVnd)}</span>
                        </li>
                      </ul>
                    </div>

                    {quoteFlagMismatch ? (
                      <Notice tone="warning" title="Trạng thái mở bán cần kiểm tra lại">
                        <p style={{ margin: '0 0 8px' }}>
                          Trạng thái chuyến vừa thay đổi giữa lúc xem chi tiết và báo giá. Vui lòng tải lại trước khi tiếp tục.
                        </p>
                        <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
                          Tải lại trạng thái chuyến
                        </Button>
                      </Notice>
                    ) : canProceedToBooking ? (
                      <div style={{ display: 'grid', gap: 6 }}>
                        <Button type="button" tone="primary" onClick={handleProceedToCheckout}>
                          Tiếp tục đặt chỗ
                        </Button>
                        {!isAuthenticated && (
                          <p className={styles.priceNote}>
                            Bạn sẽ đăng nhập ở bước kế tiếp — toàn bộ phòng, gói dịch vụ và báo giá đã chọn sẽ được giữ nguyên.
                          </p>
                        )}
                      </div>
                    ) : (
                      <Notice tone="info" title="Chỉ xem giá · Chưa nhận đặt chỗ">
                        Bạn có thể chọn thử và xem giá. Chuyến này hiện chưa nhận đặt chỗ.
                      </Notice>
                    )}
                  </div>
                )}
              </div>
            )}
          </Panel>
        </aside>
        )}
      </div>

      {/* Mobile expandable summary sheet + single sticky bar */}
      {availView.canRequestQuote && (quoteError || quoteFlagMismatch) && !mobileSheetOpen && (
        <div className={styles.mobileInlineNotice}>
          {quoteError && (
            <Notice tone="error" title="Không thể lấy báo giá">
              {quoteError}
            </Notice>
          )}
          {quoteFlagMismatch && (
            <Notice tone="warning" title="Trạng thái mở bán cần kiểm tra lại">
              <p style={{ margin: '0 0 8px' }}>Trạng thái chuyến vừa thay đổi. Vui lòng tải lại trước khi tiếp tục.</p>
              <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
                Tải lại trạng thái chuyến
              </Button>
            </Notice>
          )}
        </div>
      )}
      {availView.canRequestQuote && mobileSheetOpen && (
        <div className={styles.mobileSheet} role="region" aria-label="Chi tiết báo giá nhanh">
          <div className={styles.filterToolbar}>
            <strong>{isQuoteFresh && quote ? 'Báo giá tham khảo (chưa giữ phòng)' : 'Tóm tắt lựa chọn'}</strong>
            <Button type="button" tone="text" size="compact" autoWidth onClick={() => setMobileSheetOpen(false)}>
              Đóng
            </Button>
          </div>
          {quoteError && (
            <Notice tone="error" title="Không thể lấy báo giá">
              {quoteError}
            </Notice>
          )}
          {quoteFlagMismatch && (
            <Notice tone="warning" title="Trạng thái mở bán cần kiểm tra lại">
              <p style={{ margin: '0 0 8px' }}>Trạng thái chuyến vừa thay đổi. Vui lòng tải lại trước khi tiếp tục.</p>
              <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
                Tải lại trạng thái chuyến
              </Button>
            </Notice>
          )}
          {isQuoteFresh && quote && !quoteFlagMismatch && !canProceedToBooking && (
            <Notice tone="info" title="Chỉ xem giá · Chưa nhận đặt chỗ">
              Bạn có thể chọn thử và xem giá. Chuyến này hiện chưa nhận đặt chỗ.
            </Notice>
          )}
          {isQuoteFresh && quote && !quoteFlagMismatch && canProceedToBooking && !isAuthenticated && (
            <p className={styles.priceNote} style={{ margin: 0 }}>
              Bạn sẽ đăng nhập ở bước kế tiếp — toàn bộ phòng, gói dịch vụ và báo giá đã chọn sẽ được giữ nguyên.
            </p>
          )}
          {quote && isQuoteFresh ? (
            <ul className={styles.summaryList}>
              {quote.rooms.map(r => (
                <li key={r.cruiseCabinId} className={styles.summaryRow}>
                  <span>Phòng {r.cabinCode} ({r.cabinTypeName}, {r.passengerCount} khách)</span>
                  <span className={styles.priceValue}>{formatVnd(r.roomPriceVnd)}</span>
                </li>
              ))}
              {quote.rooms.length > 1 && (
                <li className={styles.summaryRow}>
                  <span>Tổng tiền phòng ({quote.rooms.length} phòng)</span>
                  <span className={styles.priceValue}>{formatVnd(quote.roomTotalVnd)}</span>
                </li>
              )}
              <li className={styles.summaryRow}>
                <span>Gói ({formatVnd(quote.packageUnitPriceVnd)} × {quote.passengerCount} khách)</span>
                <span className={styles.priceValue}>{formatVnd(quote.packageTotalVnd)}</span>
              </li>
              <li className={`${styles.summaryRow} ${styles.summaryTotal}`}>
                <span>Tổng cộng</span>
                <span className={styles.priceHighlight}>{formatVnd(quote.totalAmountVnd)}</span>
              </li>
            </ul>
          ) : (
            <div style={{ display: 'grid', gap: 8 }}>
              <p className={styles.mutedText} style={{ margin: 0 }}>
                {validation.message ?? `Đã chọn ${state.rooms.length} phòng cho ${state.totalPassengers} khách.`}
              </p>
              {state.rooms.length > 0 && (
                <ul className={styles.summaryList}>
                  {state.rooms.map(r => (
                    <li key={r.cruiseCabinId} className={styles.summaryRow} style={{ fontSize: '0.85rem' }}>
                      <span>Phòng {r.cabinCode} ({r.cabinTypeName}, {r.passengerCount} khách)</span>
                      <span className={styles.priceValue}>{formatVnd(r.approvedRoomPriceVnd)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      {availView.canRequestQuote && (
        <div className={styles.mobileStickyBar} data-mobile-sticky-bar="true" aria-label="Thanh thao tác nhanh">
          <button
            type="button"
            onClick={() => setMobileSheetOpen(v => !v)}
            style={{ background: 'transparent', border: 0, padding: 0, textAlign: 'left', cursor: 'pointer' }}
            aria-expanded={mobileSheetOpen}
          >
            <div className={styles.mutedText}>
              {isQuoteFresh && quote
                ? 'Báo giá (chưa giữ phòng) ▴'
                : state.rooms.length === 0
                  ? 'Chưa chọn phòng ▴'
                  : 'Tạm tính lựa chọn ▴'}
            </div>
            <strong className={styles.priceHighlight}>
              {isQuoteFresh && quote
                ? formatVnd(quote.totalAmountVnd)
                : state.rooms.length > 0
                  ? formatVnd(estimatedTotal)
                  : `${state.totalPassengers} khách`}
            </strong>
          </button>
          {canProceedToBooking ? (
            <Button type="button" tone="primary" autoWidth onClick={handleProceedToCheckout}>
              Tiếp tục đặt chỗ
            </Button>
          ) : !validation.valid && missingStepTarget ? (
            <Button
              type="button"
              tone="primary"
              autoWidth
              onClick={() => {
                const targetId = missingStepTarget.href.replace(/^#/, '')
                document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }}
            >
              {!state.servicePackageId ? 'Chọn gói dịch vụ' : 'Chọn phòng'}
            </Button>
          ) : (
            <Button
              type="button"
              tone="primary"
              autoWidth
              busy={quoting}
              disabled={!validation.valid || quoting}
              onClick={() => void handleRequestQuoteClick()}
            >
              {quoting ? 'Đang tính…' : isQuoteFresh ? 'Cập nhật báo giá' : 'Xem báo giá'}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
