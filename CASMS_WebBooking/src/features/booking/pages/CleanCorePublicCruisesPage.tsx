import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { Badge, Button, CleanCoreDateInput, Empty, Field, Loading, Notice } from '@/shared/ui'
import { CLEAN_CORE_COUNTRIES, getCleanCoreCountryLabel } from '@/shared/lib/clean-core-countries'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  listPublicCruises,
  PUBLIC_CRUISE_SORT_OPTIONS,
  PUBLIC_SALE_STATE_LABELS,
  resolvePublicCruiseAvailabilityView,
  validatePublicCruiseFilters,
  type PublicCruiseSaleState,
  type PublicCruiseSort,
  type PublicCruiseSummary,
} from '../api/clean-core-public-booking-api'
import { formatDateTimeIct, formatDurationLabel, formatSaleOpenScheduleLabel, formatVnd } from '../lib/clean-core-format'
import {
  COMMON_VN_DESTINATION_PORTS,
  FEATURED_VN_DESTINATIONS,
  matchFeaturedDestination,
  resolveVoyageHeroImage,
} from '../lib/ocevie-media'
import styles from './CleanCoreBooking.module.css'

const PAGE_SIZE = 12

type FilterState = {
  q: string
  originPortCode: string
  destinationPortCode: string
  departureFrom: string
  departureTo: string
  passengers: string
  minDays: string
  maxDays: string
  minPriceVnd: string
  maxPriceVnd: string
  country: string
  saleState: string
  sort: PublicCruiseSort
}

const ALLOWED_PUBLIC_SALE_STATE_FILTERS = new Set(['OPEN', 'NOT_YET_OPEN', 'SOLD_OUT'])

function readFiltersFromParams(sp: URLSearchParams): FilterState {
  const sortRaw = sp.get('sort') ?? 'DEPARTURE_ASC'
  const validSort = PUBLIC_CRUISE_SORT_OPTIONS.some(o => o.value === sortRaw)
    ? (sortRaw as PublicCruiseSort)
    : 'DEPARTURE_ASC'
  const rawSaleState = (sp.get('saleState') ?? '').trim().toUpperCase()
  const saleState = ALLOWED_PUBLIC_SALE_STATE_FILTERS.has(rawSaleState) ? rawSaleState : ''
  return {
    q: sp.get('q') ?? '',
    originPortCode: sp.get('originPortCode') ?? '',
    destinationPortCode: sp.get('destinationPortCode') ?? '',
    departureFrom: sp.get('departureFrom') ?? '',
    departureTo: sp.get('departureTo') ?? '',
    passengers: sp.get('passengers') ?? '',
    minDays: sp.get('minDays') ?? '',
    maxDays: sp.get('maxDays') ?? '',
    minPriceVnd: sp.get('minPriceVnd') ?? '',
    maxPriceVnd: sp.get('maxPriceVnd') ?? '',
    country: sp.get('country') ?? '',
    saleState,
    sort: validSort,
  }
}

function parseOptionalInt(raw: string): number | undefined {
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  if (!/^-?\d+$/.test(trimmed)) return Number.NaN
  const n = Number(trimmed)
  return Number.isSafeInteger(n) ? n : Number.NaN
}

function parseOptionalVndInt(raw: string): number | undefined {
  const cleaned = raw.trim().replace(/[.,\s]/g, '')
  if (!cleaned) return undefined
  if (!/^\d+$/.test(cleaned)) return Number.NaN
  const n = Number(cleaned)
  return Number.isSafeInteger(n) ? n : Number.NaN
}

function formatCommonPortLabel(label: string): string {
  return label.replace(/\s*\([A-Z0-9_-]+\)\s*$/, '').trim() || label
}

export function CleanCorePublicCruisesPage({
  isHome = false,
  isAuthenticated = false,
}: {
  isHome?: boolean
  isAuthenticated?: boolean
}) {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()

  const searchKey = searchParams.toString()
  const [syncedSearchKey, setSyncedSearchKey] = useState(searchKey)
  const [draft, setDraft] = useState<FilterState>(() => readFiltersFromParams(searchParams))
  const [debouncedQ, setDebouncedQ] = useState(() => readFiltersFromParams(searchParams).q)

  if (syncedSearchKey !== searchKey) {
    setSyncedSearchKey(searchKey)
    const next = readFiltersFromParams(searchParams)
    setDraft(prev => ({
      ...next,
      // Preserve in-progress partial/invalid date input when unrelated URL params sync
      departureFrom: !next.departureFrom && (prev.departureFrom.startsWith('PARTIAL:') || prev.departureFrom.startsWith('INVALID:'))
        ? prev.departureFrom
        : next.departureFrom,
      departureTo: !next.departureTo && (prev.departureTo.startsWith('PARTIAL:') || prev.departureTo.startsWith('INVALID:'))
        ? prev.departureTo
        : next.departureTo,
    }))
    setDebouncedQ(next.q)
  }

  const [showAdvanced, setShowAdvanced] = useState(
    () =>
      Boolean(
        draft.destinationPortCode
        || draft.minDays
        || draft.maxDays
        || draft.minPriceVnd
        || draft.maxPriceVnd
        || draft.country
        || draft.saleState,
      ),
  )

  const [items, setItems] = useState<readonly PublicCruiseSummary[]>([])
  const [homeFeaturedItems, setHomeFeaturedItems] = useState<readonly PublicCruiseSummary[]>([])
  const [homeFeaturedHasMore, setHomeFeaturedHasMore] = useState(false)
  const [knownPorts, setKnownPorts] = useState<readonly { code: string; name: string }[]>([])
  const [page, setPage] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [settledKey, setSettledKey] = useState('')
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)
  const [filterResetTick, setFilterResetTick] = useState(0)
  const [fromBlurredIncomplete, setFromBlurredIncomplete] = useState(false)
  const [toBlurredIncomplete, setToBlurredIncomplete] = useState(false)
  const requestSeqRef = useRef(0)
  const loadMoreControllerRef = useRef<AbortController | null>(null)

  // Debounce free-text search input
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQ(draft.q)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [draft.q])

  const parsedPassengers = parseOptionalInt(draft.passengers)
  const parsedMinDays = parseOptionalInt(draft.minDays)
  const parsedMaxDays = parseOptionalInt(draft.maxDays)
  const parsedMinPrice = parseOptionalVndInt(draft.minPriceVnd)
  const parsedMaxPrice = parseOptionalVndInt(draft.maxPriceVnd)

  const originPortOptions = useMemo(() => {
    const map = new Map<string, string>()
    for (const port of COMMON_VN_DESTINATION_PORTS) {
      map.set(port.code, formatCommonPortLabel(port.label))
    }
    for (const port of knownPorts) {
      map.set(port.code, port.name)
    }
    return [...map.entries()]
      .map(([code, name]) => ({ code, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'))
  }, [knownPorts])

  function resolvePortDisplayName(code: string): string {
    const normalized = code.trim().toUpperCase()
    const known = knownPorts.find(p => p.code.toUpperCase() === normalized)
    if (known) return known.name
    const common = COMMON_VN_DESTINATION_PORTS.find(p => p.code.toUpperCase() === normalized)
    if (common) return formatCommonPortLabel(common.label)
    return code
  }

  const effectiveDepartureFrom = draft.departureFrom.startsWith('PARTIAL:')
    ? (fromBlurredIncomplete ? draft.departureFrom : '')
    : draft.departureFrom
  const effectiveDepartureTo = draft.departureTo.startsWith('PARTIAL:')
    ? (toBlurredIncomplete ? draft.departureTo : '')
    : draft.departureTo

  const filterErrors = useMemo(
    () =>
      validatePublicCruiseFilters({
        departureFrom: effectiveDepartureFrom || undefined,
        departureTo: effectiveDepartureTo || undefined,
        minDays: parsedMinDays,
        maxDays: parsedMaxDays,
        minPriceVnd: parsedMinPrice,
        maxPriceVnd: parsedMaxPrice,
        passengers: parsedPassengers,
      }),
    [effectiveDepartureFrom, effectiveDepartureTo, parsedMaxDays, parsedMaxPrice, parsedMinDays, parsedMinPrice, parsedPassengers],
  )

  const hasFilterValidationError = Boolean(
    filterErrors.departureFrom
    || filterErrors.departureTo
    || filterErrors.departureRange
    || filterErrors.daysRange
    || filterErrors.priceRange
    || filterErrors.passengers,
  )

  const apiDepartureFrom = /^\d{4}-\d{2}-\d{2}$/.test(draft.departureFrom) ? draft.departureFrom : ''
  const apiDepartureTo = /^\d{4}-\d{2}-\d{2}$/.test(draft.departureTo) ? draft.departureTo : ''

  const activeQueryKey = JSON.stringify({
    q: debouncedQ.trim(),
    originPortCode: draft.originPortCode,
    destinationPortCode: draft.destinationPortCode.trim(),
    departureFrom: apiDepartureFrom,
    departureTo: apiDepartureTo,
    passengers: parsedPassengers,
    minDays: parsedMinDays,
    maxDays: parsedMaxDays,
    minPriceVnd: parsedMinPrice,
    maxPriceVnd: parsedMaxPrice,
    country: draft.country.trim().toUpperCase(),
    saleState: draft.saleState,
    sort: draft.sort,
  })

  // Sync URL params on /cruises when filters change
  useEffect(() => {
    if (isHome || hasFilterValidationError) return
    const nextParams = new URLSearchParams()
    if (debouncedQ.trim()) nextParams.set('q', debouncedQ.trim())
    if (draft.originPortCode) nextParams.set('originPortCode', draft.originPortCode)
    if (draft.destinationPortCode.trim()) nextParams.set('destinationPortCode', draft.destinationPortCode.trim())
    if (apiDepartureFrom) nextParams.set('departureFrom', apiDepartureFrom)
    if (apiDepartureTo) nextParams.set('departureTo', apiDepartureTo)
    if (draft.passengers.trim()) nextParams.set('passengers', draft.passengers.trim())
    if (draft.minDays.trim()) nextParams.set('minDays', draft.minDays.trim())
    if (draft.maxDays.trim()) nextParams.set('maxDays', draft.maxDays.trim())
    if (parsedMinPrice !== undefined && Number.isFinite(parsedMinPrice)) nextParams.set('minPriceVnd', String(parsedMinPrice))
    if (parsedMaxPrice !== undefined && Number.isFinite(parsedMaxPrice)) nextParams.set('maxPriceVnd', String(parsedMaxPrice))
    if (draft.country.trim()) nextParams.set('country', draft.country.trim().toUpperCase())
    if (draft.saleState) nextParams.set('saleState', draft.saleState)
    if (draft.sort && draft.sort !== 'DEPARTURE_ASC') nextParams.set('sort', draft.sort)

    if (nextParams.toString() !== searchParams.toString()) {
      setSearchParams(nextParams, { replace: true })
    }
  }, [
    activeQueryKey,
    apiDepartureFrom,
    apiDepartureTo,
    debouncedQ,
    draft.country,
    draft.destinationPortCode,
    draft.maxDays,
    draft.minDays,
    draft.originPortCode,
    draft.passengers,
    draft.saleState,
    draft.sort,
    hasFilterValidationError,
    isHome,
    parsedMaxPrice,
    parsedMinPrice,
    searchParams,
    setSearchParams,
  ])

  const requestKey = `${activeQueryKey}|${reloadTick}`
  const loading = !hasFilterValidationError && settledKey !== requestKey

  // Fetch unfiltered homepage slice for featured destinations so typing in Hero search never corrupts destination cards
  useEffect(() => {
    if (!isHome) return
    const controller = new AbortController()
    listPublicCruises({
      sort: 'DEPARTURE_ASC',
      page: 0,
      size: PAGE_SIZE,
      signal: controller.signal,
    })
      .then(list => {
        if (controller.signal.aborted) return
        setHomeFeaturedItems(list.filter(c => c.publicDisplayEligible))
        setHomeFeaturedHasMore(list.length >= PAGE_SIZE)
      })
      .catch(() => {
        // Non-blocking: featured cards remain navigable even if catalog preview fails
      })
    return () => controller.abort()
  }, [isHome, reloadTick])

  // Fetch page 0 whenever filters change
  useEffect(() => {
    if (hasFilterValidationError) return
    loadMoreControllerRef.current?.abort()
    loadMoreControllerRef.current = null
    const controller = new AbortController()
    const seq = ++requestSeqRef.current

    listPublicCruises({
      q: debouncedQ.trim() || undefined,
      originPortCode: draft.originPortCode || undefined,
      destinationPortCode: draft.destinationPortCode.trim() || undefined,
      departureFrom: apiDepartureFrom || undefined,
      departureTo: apiDepartureTo || undefined,
      passengers: parsedPassengers,
      minDays: parsedMinDays,
      maxDays: parsedMaxDays,
      minPriceVnd: parsedMinPrice,
      maxPriceVnd: parsedMaxPrice,
      country: draft.country.trim() || undefined,
      saleState: (draft.saleState || undefined) as PublicCruiseSaleState | undefined,
      sort: draft.sort,
      page: 0,
      size: PAGE_SIZE,
      signal: controller.signal,
    })
      .then(list => {
        if (controller.signal.aborted || seq !== requestSeqRef.current) return
        const eligible = list.filter(c => c.publicDisplayEligible)
        setItems(eligible)
        setPage(0)
        setHasMore(list.length >= PAGE_SIZE)
        setLoadingMore(false)
        setError(null)
        setKnownPorts(prev => {
          const map = new Map(prev.map(p => [p.code, p.name]))
          for (const c of eligible) {
            if (c.originPortCode && c.originPortName) {
              map.set(c.originPortCode, c.originPortName)
            }
          }
          return [...map.entries()]
            .map(([code, name]) => ({ code, name }))
            .sort((a, b) => a.name.localeCompare(b.name, 'vi'))
        })
        setSettledKey(requestKey)
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== requestSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setLoadingMore(false)
        setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách chuyến du thuyền.')
        setSettledKey(requestKey)
      })

    return () => {
      controller.abort()
      loadMoreControllerRef.current?.abort()
      loadMoreControllerRef.current = null
    }
  }, [
    apiDepartureFrom,
    apiDepartureTo,
    debouncedQ,
    draft.country,
    draft.destinationPortCode,
    draft.originPortCode,
    draft.saleState,
    draft.sort,
    hasFilterValidationError,
    parsedMaxDays,
    parsedMaxPrice,
    parsedMinDays,
    parsedMinPrice,
    parsedPassengers,
    requestKey,
  ])

  async function handleLoadMore() {
    if (loadingMore || loading || !hasMore || hasFilterValidationError) return
    const nextPage = page + 1
    const seq = requestSeqRef.current
    loadMoreControllerRef.current?.abort()
    const controller = new AbortController()
    loadMoreControllerRef.current = controller
    setLoadingMore(true)
    setError(null)
    try {
      const list = await listPublicCruises({
        q: debouncedQ.trim() || undefined,
        originPortCode: draft.originPortCode || undefined,
        destinationPortCode: draft.destinationPortCode.trim() || undefined,
        departureFrom: apiDepartureFrom || undefined,
        departureTo: apiDepartureTo || undefined,
        passengers: parsedPassengers,
        minDays: parsedMinDays,
        maxDays: parsedMaxDays,
        minPriceVnd: parsedMinPrice,
        maxPriceVnd: parsedMaxPrice,
        country: draft.country.trim() || undefined,
        saleState: (draft.saleState || undefined) as PublicCruiseSaleState | undefined,
        sort: draft.sort,
        page: nextPage,
        size: PAGE_SIZE,
        signal: controller.signal,
      })
      if (controller.signal.aborted || seq !== requestSeqRef.current) return
      const eligible = list.filter(c => c.publicDisplayEligible)
      setItems(prev => {
        const seen = new Set(prev.map(i => i.id))
        const merged = [...prev]
        for (const item of eligible) {
          if (!seen.has(item.id)) {
            seen.add(item.id)
            merged.push(item)
          }
        }
        return merged
      })
      setPage(nextPage)
      setHasMore(list.length >= PAGE_SIZE)
    } catch (err) {
      if (controller.signal.aborted || seq !== requestSeqRef.current) return
      if (err instanceof CleanCoreApiError && err.kind === 'abort') return
      setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải thêm chuyến du thuyền.')
    } finally {
      if (loadMoreControllerRef.current === controller) {
        loadMoreControllerRef.current = null
      }
      if (!controller.signal.aborted && seq === requestSeqRef.current) {
        setLoadingMore(false)
      }
    }
  }

  function clearAllFilters() {
    setFilterResetTick(t => t + 1)
    setFromBlurredIncomplete(false)
    setToBlurredIncomplete(false)
    const empty: FilterState = {
      q: '',
      originPortCode: '',
      destinationPortCode: '',
      departureFrom: '',
      departureTo: '',
      passengers: '',
      minDays: '',
      maxDays: '',
      minPriceVnd: '',
      maxPriceVnd: '',
      country: '',
      saleState: '',
      sort: 'DEPARTURE_ASC',
    }
    setDraft(empty)
    setDebouncedQ('')
    if (!isHome) setSearchParams({}, { replace: true })
  }

  function handleHomeSearchSubmit(e: FormEvent) {
    e.preventDefault()
    if (draft.departureFrom.startsWith('PARTIAL:')) {
      setFromBlurredIncomplete(true)
      return
    }
    if (hasFilterValidationError) return
    const nextParams = new URLSearchParams()
    if (draft.q.trim()) nextParams.set('q', draft.q.trim())
    if (draft.originPortCode) nextParams.set('originPortCode', draft.originPortCode)
    if (apiDepartureFrom) nextParams.set('departureFrom', apiDepartureFrom)
    if (draft.passengers.trim()) nextParams.set('passengers', draft.passengers.trim())
    const qs = nextParams.toString()
    navigate(qs ? `/cruises?${qs}` : '/cruises')
  }

  const activeChips: { key: string; label: string; onClear: () => void }[] = []
  if (draft.q.trim()) activeChips.push({ key: 'q', label: `Từ khóa: ${draft.q.trim()}`, onClear: () => setDraft(d => ({ ...d, q: '' })) })
  if (draft.originPortCode) {
    const portLabel = resolvePortDisplayName(draft.originPortCode)
    activeChips.push({ key: 'origin', label: `Nơi đi: ${portLabel}`, onClear: () => setDraft(d => ({ ...d, originPortCode: '' })) })
  }
  if (draft.destinationPortCode.trim()) {
    const destLabel = resolvePortDisplayName(draft.destinationPortCode.trim())
    activeChips.push({ key: 'destination', label: `Điểm đến: ${destLabel}`, onClear: () => setDraft(d => ({ ...d, destinationPortCode: '' })) })
  }
  if (draft.country.trim()) {
    activeChips.push({ key: 'country', label: `Quốc gia: ${getCleanCoreCountryLabel(draft.country.trim().toUpperCase())}`, onClear: () => setDraft(d => ({ ...d, country: '' })) })
  }
  if (apiDepartureFrom) {
    const fmt = /^(\d{4})-(\d{2})-(\d{2})$/.exec(apiDepartureFrom)
    const labelDate = fmt ? `${fmt[3]}/${fmt[2]}/${fmt[1]}` : apiDepartureFrom
    activeChips.push({ key: 'from', label: `Từ ngày: ${labelDate}`, onClear: () => { setFromBlurredIncomplete(false); setDraft(d => ({ ...d, departureFrom: '' })) } })
  }
  if (apiDepartureTo) {
    const fmt = /^(\d{4})-(\d{2})-(\d{2})$/.exec(apiDepartureTo)
    const labelDate = fmt ? `${fmt[3]}/${fmt[2]}/${fmt[1]}` : apiDepartureTo
    activeChips.push({ key: 'to', label: `Đến ngày: ${labelDate}`, onClear: () => { setToBlurredIncomplete(false); setDraft(d => ({ ...d, departureTo: '' })) } })
  }
  if (draft.passengers.trim() && !filterErrors.passengers) activeChips.push({ key: 'pax', label: `${draft.passengers.trim()} khách`, onClear: () => setDraft(d => ({ ...d, passengers: '' })) })
  if (draft.saleState) {
    const st = PUBLIC_SALE_STATE_LABELS[draft.saleState as PublicCruiseSaleState] ?? 'Trạng thái mở bán'
    activeChips.push({ key: 'state', label: `Trạng thái: ${st}`, onClear: () => setDraft(d => ({ ...d, saleState: '' })) })
  }
  if ((parsedMinPrice !== undefined || parsedMaxPrice !== undefined) && !filterErrors.priceRange) {
    activeChips.push({
      key: 'price',
      label: `Giá phòng: ${parsedMinPrice !== undefined && Number.isFinite(parsedMinPrice) ? formatVnd(parsedMinPrice) : '0 ₫'} – ${parsedMaxPrice !== undefined && Number.isFinite(parsedMaxPrice) ? formatVnd(parsedMaxPrice) : 'không giới hạn'}`,
      onClear: () => setDraft(d => ({ ...d, minPriceVnd: '', maxPriceVnd: '' })),
    })
  }
  if ((draft.minDays || draft.maxDays) && !filterErrors.daysRange) {
    activeChips.push({
      key: 'days',
      label: `Thời lượng: ${draft.minDays || '1'}–${draft.maxDays || '∞'} ngày`,
      onClear: () => setDraft(d => ({ ...d, minDays: '', maxDays: '' })),
    })
  }

  return (
    <div className={styles.container}>
      {isHome ? (
        <section className={styles.hero} aria-label="Giới thiệu OceVie">
          <img
            src="/images/ports/ha-long-bay.webp"
            alt=""
            className={styles.heroMedia}
            aria-hidden="true"
          />
          <div className={styles.heroContent}>
            <p className={styles.eyebrow}>HẢI TRÌNH DU THUYỀN OCEVIE</p>
            <h1 className={styles.heroTitle}>Tìm chuyến du thuyền cho kỳ nghỉ của bạn</h1>
            <p className={styles.heroSubtitle}>
              {isAuthenticated
                ? 'Xem lịch trình công bố, so sánh quyền lợi các gói dịch vụ, chọn phòng theo nhu cầu và nhận báo giá tham khảo trực tuyến.'
                : 'Xem lịch trình công bố, so sánh quyền lợi các gói dịch vụ, chọn phòng theo nhu cầu và xem báo giá tham khảo trước khi đăng nhập.'}
            </p>
            <div className={styles.heroActions}>
              <button type="button" className={styles.heroPrimaryBtn} onClick={() => navigate('/cruises')}>
                Khám phá tất cả chuyến
              </button>
              {isAuthenticated ? (
                <>
                  <button type="button" className={styles.heroSecondaryBtn} onClick={() => navigate('/my-bookings')}>
                    Đơn tôi đặt
                  </button>
                  <button type="button" className={styles.heroSecondaryBtn} onClick={() => navigate('/my-trips')}>
                    Chuyến tôi tham gia
                  </button>
                </>
              ) : (
                <Link to="/login" className={styles.heroSecondaryLink}>
                  Đăng nhập hành khách
                </Link>
              )}
            </div>
          </div>
        </section>
      ) : (
        <header className={styles.catalogHeader}>
          <p className={styles.catalogEyebrow}>LỊCH KHỞI HÀNH CÔNG BỐ OCEVIE</p>
          <h1 className={styles.pageHeading}>Khám phá chuyến du thuyền OceVie</h1>
          <p className={styles.mutedText}>
            Lọc theo điểm khởi hành, thời gian, ngân sách phòng và số khách. Giá hiển thị tách rõ giá phòng khởi điểm và gói dịch vụ theo từng khách.
          </p>
        </header>
      )}

      <form
        className={styles.filterPanel}
        onSubmit={isHome ? handleHomeSearchSubmit : e => e.preventDefault()}
        noValidate
        aria-label="Bộ lọc tìm kiếm chuyến du thuyền"
      >
        <div className={isHome ? styles.filterPrimaryRowHome : styles.filterPrimaryRow}>
          <Field htmlFor="cc-filter-q" label="Tìm chuyến hoặc điểm đến">
            <input
              id="cc-filter-q"
              type="search"
              maxLength={120}
              placeholder="Tên tàu, cảng, điểm đến"
              value={draft.q}
              onChange={e => setDraft(d => ({ ...d, q: e.target.value }))}
            />
          </Field>

          <Field htmlFor="cc-filter-origin" label="Cảng khởi hành">
            <select
              id="cc-filter-origin"
              value={draft.originPortCode}
              onChange={e => setDraft(d => ({ ...d, originPortCode: e.target.value }))}
            >
              <option value="">Tất cả cảng</option>
              {originPortOptions.map(port => (
                <option key={port.code} value={port.code}>
                  {port.name}
                </option>
              ))}
              {draft.originPortCode && !originPortOptions.some(port => port.code === draft.originPortCode) && (
                <option value={draft.originPortCode}>{resolvePortDisplayName(draft.originPortCode)}</option>
              )}
            </select>
          </Field>

          <Field htmlFor="cc-filter-from" label="Khởi hành từ (dd/MM/yyyy)" error={filterErrors.departureFrom ?? filterErrors.departureRange}>
            <CleanCoreDateInput
              key={`cc-from-${filterResetTick}`}
              id="cc-filter-from"
              value={draft.departureFrom}
              onChangeIso={nextIso => {
                setFromBlurredIncomplete(false)
                setDraft(d => ({ ...d, departureFrom: nextIso }))
              }}
              onBlur={() => {
                if (draft.departureFrom.startsWith('PARTIAL:')) setFromBlurredIncomplete(true)
              }}
            />
          </Field>

          <Field htmlFor="cc-filter-pax" label="Số khách" error={filterErrors.passengers}>
            <input
              id="cc-filter-pax"
              type="number"
              min={1}
              step={1}
              placeholder="VD: 2"
              value={draft.passengers}
              onChange={e => setDraft(d => ({ ...d, passengers: e.target.value }))}
            />
          </Field>

          {isHome && (
            <div className={styles.filterSubmitCell}>
              <Button type="submit" tone="primary" autoWidth disabled={hasFilterValidationError}>
                Tìm chuyến
              </Button>
            </div>
          )}
        </div>

        {!isHome && (
          <>
            <div className={styles.filterToolbarAligned}>
              <div className={styles.actionRow}>
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  aria-expanded={showAdvanced}
                  onClick={() => setShowAdvanced(v => !v)}
                >
                  {showAdvanced ? 'Ẩn bộ lọc nâng cao' : 'Bộ lọc nâng cao'}
                </Button>
                {activeChips.length > 0 && (
                  <Button type="button" tone="secondary" size="compact" autoWidth onClick={clearAllFilters}>
                    Xóa bộ lọc
                  </Button>
                )}
              </div>

              <div className={styles.filterSortWrap}>
                <Field htmlFor="cc-filter-sort" label="Sắp xếp theo">
                  <select
                    id="cc-filter-sort"
                    value={draft.sort}
                    onChange={e => setDraft(d => ({ ...d, sort: e.target.value as PublicCruiseSort }))}
                  >
                    {PUBLIC_CRUISE_SORT_OPTIONS.map(opt => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </Field>
              </div>
            </div>

            {showAdvanced && (
              <div className={styles.filterAdvancedRow}>
                <Field htmlFor="cc-filter-to" label="Khởi hành đến (dd/MM/yyyy)" error={filterErrors.departureTo ?? filterErrors.departureRange}>
                  <CleanCoreDateInput
                    key={`cc-to-${filterResetTick}`}
                    id="cc-filter-to"
                    value={draft.departureTo}
                    onChangeIso={nextIso => {
                      setToBlurredIncomplete(false)
                      setDraft(d => ({ ...d, departureTo: nextIso }))
                    }}
                    onBlur={() => {
                      if (draft.departureTo.startsWith('PARTIAL:')) setToBlurredIncomplete(true)
                    }}
                  />
                </Field>

                <Field
                  htmlFor="cc-filter-dest"
                  label="Cảng điểm đến (tùy chọn)"
                  hint="Chọn cảng điểm đến theo hải trình hoặc tìm tên địa danh ở ô phía trên."
                >
                  <select
                    id="cc-filter-dest"
                    value={draft.destinationPortCode}
                    onChange={e => setDraft(d => ({ ...d, destinationPortCode: e.target.value }))}
                  >
                    <option value="">Tất cả cảng điểm đến</option>
                    {originPortOptions.map(port => (
                      <option key={port.code} value={port.code}>
                        {port.name}
                      </option>
                    ))}
                    {draft.destinationPortCode && !originPortOptions.some(port => port.code === draft.destinationPortCode) && (
                      <option value={draft.destinationPortCode}>{resolvePortDisplayName(draft.destinationPortCode)}</option>
                    )}
                  </select>
                </Field>

                <Field htmlFor="cc-filter-min-days" label="Số ngày tối thiểu" error={filterErrors.daysRange}>
                  <input
                    id="cc-filter-min-days"
                    type="number"
                    min={1}
                    placeholder="VD: 2"
                    value={draft.minDays}
                    onChange={e => setDraft(d => ({ ...d, minDays: e.target.value }))}
                  />
                </Field>

                <Field htmlFor="cc-filter-max-days" label="Số ngày tối đa">
                  <input
                    id="cc-filter-max-days"
                    type="number"
                    min={1}
                    aria-invalid={Boolean(filterErrors.daysRange) || undefined}
                    placeholder="VD: 4"
                    value={draft.maxDays}
                    onChange={e => setDraft(d => ({ ...d, maxDays: e.target.value }))}
                  />
                </Field>

                <Field
                  htmlFor="cc-filter-min-price"
                  label="Giá phòng từ (VND)"
                  hint={parsedMinPrice !== undefined && Number.isFinite(parsedMinPrice) ? `Hiển thị: ${formatVnd(parsedMinPrice)}` : 'Nhập số nguyên VNĐ (VD: 2000000).'}
                  error={filterErrors.priceRange}
                >
                  <input
                    id="cc-filter-min-price"
                    type="text"
                    inputMode="numeric"
                    placeholder="VD: 2000000"
                    value={draft.minPriceVnd}
                    onChange={e => setDraft(d => ({ ...d, minPriceVnd: e.target.value.replace(/[^\d.,\s]/g, '') }))}
                  />
                </Field>

                <Field
                  htmlFor="cc-filter-max-price"
                  label="Giá phòng đến (VND)"
                  hint={parsedMaxPrice !== undefined && Number.isFinite(parsedMaxPrice) ? `Hiển thị: ${formatVnd(parsedMaxPrice)}` : 'Để trống nếu không giới hạn.'}
                >
                  <input
                    id="cc-filter-max-price"
                    type="text"
                    inputMode="numeric"
                    aria-invalid={Boolean(filterErrors.priceRange) || undefined}
                    placeholder="VD: 6000000"
                    value={draft.maxPriceVnd}
                    onChange={e => setDraft(d => ({ ...d, maxPriceVnd: e.target.value.replace(/[^\d.,\s]/g, '') }))}
                  />
                </Field>

                <Field htmlFor="cc-filter-country" label="Quốc gia">
                  <select
                    id="cc-filter-country"
                    value={draft.country.trim().toUpperCase()}
                    onChange={e => setDraft(d => ({ ...d, country: e.target.value }))}
                  >
                    <option value="">Tất cả quốc gia</option>
                    {CLEAN_CORE_COUNTRIES.map(c => (
                      <option key={c.code} value={c.code}>{c.label}</option>
                    ))}
                    {draft.country.trim() && !CLEAN_CORE_COUNTRIES.some(c => c.code === draft.country.trim().toUpperCase()) && (
                      <option value={draft.country.trim().toUpperCase()}>{getCleanCoreCountryLabel(draft.country.trim().toUpperCase())}</option>
                    )}
                  </select>
                </Field>

                <Field htmlFor="cc-filter-state" label="Trạng thái mở bán">
                  <select
                    id="cc-filter-state"
                    value={draft.saleState}
                    onChange={e => setDraft(d => ({ ...d, saleState: e.target.value }))}
                  >
                    <option value="">Tất cả trạng thái</option>
                    <option value="OPEN">{PUBLIC_SALE_STATE_LABELS.OPEN}</option>
                    <option value="NOT_YET_OPEN">{PUBLIC_SALE_STATE_LABELS.NOT_YET_OPEN}</option>
                    <option value="SOLD_OUT">{PUBLIC_SALE_STATE_LABELS.SOLD_OUT}</option>
                  </select>
                </Field>
              </div>
            )}

            {activeChips.length > 0 && (
              <div className={styles.chipRow} aria-label="Bộ lọc đang áp dụng">
                {activeChips.map(chip => (
                  <span key={chip.key} className={styles.chip}>
                    {chip.label}
                    <button
                      type="button"
                      className={styles.chipRemove}
                      aria-label={`Bỏ lọc ${chip.label}`}
                      onClick={chip.onClear}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </>
        )}
      </form>

      {hasFilterValidationError && (
        <Notice tone="warning" title="Bộ lọc có thông tin chưa hợp lệ">
          Danh sách bên dưới đang tạm giữ kết quả trước đó. Vui lòng chỉnh lại các trường được đánh dấu lỗi để cập nhật kết quả tìm kiếm mới.
        </Notice>
      )}

      {error && (
        <Notice tone="error" title="Không thể tải danh sách chuyến du thuyền">
          <p style={{ margin: '0 0 8px' }}>{error}</p>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
            Thử tải lại
          </Button>
        </Notice>
      )}

      {loading ? (
        <Loading label="Đang tải danh sách chuyến du thuyền…" />
      ) : error && items.length === 0 ? null : items.length === 0 ? (
        <Empty title={activeChips.length > 0 ? 'Không có chuyến phù hợp với bộ lọc hiện tại' : 'Hiện chưa có chuyến du thuyền nào được công bố'}>
          {activeChips.length > 0 ? (
            <div style={{ marginTop: 12 }}>
              <Button type="button" tone="secondary" autoWidth onClick={clearAllFilters}>
                Xóa bộ lọc để xem tất cả chuyến
              </Button>
            </div>
          ) : (
            <p className={styles.mutedText}>Vui lòng quay lại sau khi lịch khởi hành mới được công bố.</p>
          )}
        </Empty>
      ) : (
        <>
          <div className={styles.filterToolbar}>
            <p className={styles.mutedText} role="status">
              {isHome && items.length > 6
                ? `Hiển thị 6 trên ${items.length} chuyến đã tải · Giá hiển thị là mức tham khảo tối thiểu cho 1 phòng`
                : `Đang hiển thị ${items.length} chuyến${hasMore ? ' (còn thêm)' : ''}${activeChips.length > 0 ? ' theo bộ lọc hiện tại' : ''} · Giá hiển thị là mức tham khảo tối thiểu cho 1 phòng`}
            </p>
            {isHome && items.length > 6 && (
              <Button
                type="button"
                tone="secondary"
                size="compact"
                autoWidth
                onClick={() => {
                  const nextParams = new URLSearchParams()
                  if (draft.q.trim()) nextParams.set('q', draft.q.trim())
                  if (draft.originPortCode) nextParams.set('originPortCode', draft.originPortCode)
                  if (apiDepartureFrom) nextParams.set('departureFrom', apiDepartureFrom)
                  if (draft.passengers.trim()) nextParams.set('passengers', draft.passengers.trim())
                  const qs = nextParams.toString()
                  navigate(qs ? `/cruises?${qs}` : '/cruises')
                }}
              >
                Xem tất cả {items.length} chuyến
              </Button>
            )}
          </div>

          <div
            className={(isHome ? items.slice(0, 6) : items).length <= 2 ? styles.cardGridCompact : styles.cardGrid}
            aria-label="Danh sách chuyến du thuyền"
          >
            {(isHome ? items.slice(0, 6) : items).map(cruise => {
              const availability = resolvePublicCruiseAvailabilityView(cruise)
              const detailLink = parsedPassengers && parsedPassengers >= 1
                ? `/cruises/${cruise.id}?passengers=${parsedPassengers}`
                : `/cruises/${cruise.id}`
              const portVisual = resolveVoyageHeroImage({
                originPortCode: cruise.originPortCode,
                originPortName: cruise.originPortName,
                title: cruise.title,
                shipName: cruise.shipName,
              })
              return (
                <article key={cruise.id} className={styles.cruiseCard}>
                  <div className={styles.cardVisual}>
                    <img
                      src={portVisual.src}
                      alt=""
                      aria-hidden="true"
                      loading="lazy"
                      className={styles.cardVisualImg}
                    />
                    <div className={styles.cardVisualScrim} aria-hidden="true" />
                    <div className={styles.cardVisualTop}>
                      <Badge label={availability.label} tone={availability.tone} />
                    </div>
                    <div className={styles.cardVisualCaption}>
                      <span className={styles.cardVisualShip}>{cruise.shipName}</span>
                      <span className={`${styles.cardVisualDuration} ${styles.tabular}`}>
                        {formatDurationLabel(cruise.durationDays, cruise.departureAt, cruise.returnAt)}
                      </span>
                    </div>
                  </div>

                  <div className={styles.cardTop}>
                    <h2 className={styles.cardTitle}>{cruise.title}</h2>
                  </div>

                  <div className={styles.metaList}>
                    {cruise.originPortName && (
                      <div>Cảng khởi hành: <strong>{cruise.originPortName}</strong></div>
                    )}
                    <div className={styles.tabular}>
                      Giờ khởi hành: <strong>{formatDateTimeIct(cruise.departureAt)}</strong>
                    </div>
                    {cruise.saleState === 'NOT_YET_OPEN' && cruise.saleOpenAt && (() => {
                      const openInfo = formatSaleOpenScheduleLabel(cruise.saleOpenAt)
                      return (
                        <div className={`${styles.saleScheduleLine} ${styles.tabular}`}>
                          {openInfo.isPast ? (
                            <strong>{openInfo.text}</strong>
                          ) : (
                            <>Mở bán từ: <strong>{openInfo.text}</strong></>
                          )}
                        </div>
                      )
                    })()}
                    <div className={styles.metaRow}>
                      <span className={styles.tabular}>Phòng còn: <strong>{cruise.availableCabins}</strong></span>
                      <span className={styles.tabular}>Sức chứa còn: <strong>{cruise.remainingPassengerCapacity} khách</strong></span>
                    </div>
                  </div>

                  <div className={styles.priceBox}>
                    <div className={styles.priceLine}>
                      <span>Tổng ước tính tối thiểu</span>
                      <span className={styles.priceEmphasis}>{formatVnd(cruise.minimumEstimatedBookingPriceVnd)}</span>
                    </div>
                    <div className={styles.priceLine}>
                      <span>Giá phòng từ</span>
                      <span className={styles.priceValue}>{formatVnd(cruise.startingRoomPriceVnd)}</span>
                    </div>
                    <div className={styles.priceLine}>
                      <span>Gói dịch vụ từ</span>
                      <span className={styles.priceValue}>
                        {cruise.startingPackagePriceVnd !== null ? `${formatVnd(cruise.startingPackagePriceVnd)}/khách` : 'Chưa công bố'}
                      </span>
                    </div>
                  </div>

                  <Button
                    type="button"
                    tone={availability.canProceedBooking ? 'primary' : 'secondary'}
                    onClick={() => navigate(detailLink)}
                  >
                    Xem hành trình
                  </Button>
                </article>
              )
            })}
          </div>

          {!isHome && hasMore && (
            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <Button type="button" tone="secondary" autoWidth busy={loadingMore} onClick={() => void handleLoadMore()}>
                {loadingMore ? 'Đang tải thêm…' : 'Tải thêm chuyến'}
              </Button>
            </div>
          )}
        </>
      )}

      {isHome && (
        <>
          <section className={styles.editorialSection} aria-labelledby="home-destinations-heading">
            <div className={styles.editorialSectionHead}>
              <div>
                <p className={styles.catalogEyebrow}>ĐIỂM ĐẾN TIÊU BIỂU</p>
                <h2 id="home-destinations-heading" className={styles.sectionHeading}>
                  Khám phá theo vùng vịnh &amp; hải trình
                </h2>
              </div>
              <Link to="/cruises" className={styles.editorialMoreLink}>
                Xem tất cả lịch khởi hành →
              </Link>
            </div>

            <div className={styles.destinationGrid}>
              {FEATURED_VN_DESTINATIONS.map(dest => {
                const matchedCruises = homeFeaturedItems.filter(c => matchFeaturedDestination(dest, c))
                const matchedCount = matchedCruises.length
                const hasVoyages = matchedCount > 0
                const uniqueOriginPorts = [
                  ...new Set(matchedCruises.map(c => c.originPortCode?.trim()).filter((x): x is string => Boolean(x))),
                ]
                const destinationHref = !hasVoyages
                  ? (homeFeaturedHasMore ? `/cruises?q=${encodeURIComponent(dest.searchQuery)}` : '/cruises')
                  : uniqueOriginPorts.length === 1
                    ? `/cruises?originPortCode=${encodeURIComponent(uniqueOriginPorts[0])}`
                    : `/cruises?q=${encodeURIComponent(dest.searchQuery)}`
                const badgeLabel = hasVoyages
                  ? `${matchedCount}${homeFeaturedHasMore ? '+' : ''} chuyến đang công bố`
                  : homeFeaturedHasMore
                    ? 'Khám phá lịch trình'
                    : 'Sắp có lịch trình'
                return (
                  <Link
                    key={dest.id}
                    to={destinationHref}
                    className={styles.destinationCard}
                  >
                    <img
                      src={dest.image.src}
                      alt=""
                      aria-hidden="true"
                      loading="lazy"
                      className={styles.destinationCardImg}
                    />
                    <div className={styles.destinationCardScrim} aria-hidden="true" />
                    <div className={styles.destinationCardContent}>
                      <div style={{ marginBottom: 4 }}>
                        <Badge
                          label={badgeLabel}
                          tone={hasVoyages ? 'success' : 'neutral'}
                        />
                      </div>
                      <strong className={styles.destinationCardTitle}>{dest.name}</strong>
                      <span className={styles.destinationCardSub}>
                        {hasVoyages || homeFeaturedHasMore ? dest.subtitle : `${dest.subtitle} · Xem các hành trình khác`}
                      </span>
                    </div>
                  </Link>
                )
              })}
            </div>
          </section>

          <section className={styles.trustSection} aria-labelledby="home-steps-heading">
            <div className={styles.editorialSectionHead}>
              <div>
                <p className={styles.catalogEyebrow}>TRẢI NGHIỆM ĐẶT CHỖ TRỰC TIẾP</p>
                <h2 id="home-steps-heading" className={styles.sectionHeading}>
                  Ba bước minh bạch trước khi khởi hành
                </h2>
              </div>
            </div>

            <ol className={styles.stepGrid}>
              <li className={styles.stepCard}>
                <span className={`${styles.stepNumber} ${styles.tabular}`} aria-hidden="true">01</span>
                <strong className={styles.stepTitle}>Xem lịch trình &amp; quyền lợi công bố</strong>
                <p className={styles.mutedText}>
                  Kiểm tra đầy đủ điểm dừng, hạn lên tàu lại và so sánh chi tiết quyền lợi từng gói dịch vụ ngay cả khi chưa đăng nhập.
                </p>
              </li>
              <li className={styles.stepCard}>
                <span className={`${styles.stepNumber} ${styles.tabular}`} aria-hidden="true">02</span>
                <strong className={styles.stepTitle}>Chọn phòng cụ thể &amp; nhận báo giá thực</strong>
                <p className={styles.mutedText}>
                  Giá phòng trọn căn và giá gói dịch vụ theo khách luôn tách bạch; có gợi ý chia phòng cho cả đoàn và xác nhận báo giá tức thì.
                </p>
              </li>
              <li className={styles.stepCard}>
                <span className={`${styles.stepNumber} ${styles.tabular}`} aria-hidden="true">03</span>
                <strong className={styles.stepTitle}>Thanh toán VietQR &amp; nhận mã lên tàu</strong>
                <p className={styles.mutedText}>
                  Chuyển khoản xác nhận tự động trong thời hạn giữ chỗ, sau đó mỗi hành khách tự xem lịch trình và mã QR lên tàu cá nhân.
                </p>
              </li>
            </ol>
          </section>
        </>
      )}
    </div>
  )
}
