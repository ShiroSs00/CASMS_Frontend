import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { Badge, Button, DataTable, Empty, Icon, Loading, Modal, Notice } from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import type {
  DashboardCruiseDetailPort,
  DashboardCruiseReadinessPort,
  DashboardDepartureReadinessPort,
  DashboardPorts,
  DashboardTimelinePort,
  DashboardWeatherAlertsSummaryPort,
} from './dashboard-ports'
import {
  getOperationsDashboard,
  type OperationsCruiseItem,
  type OperationsDashboardView,
} from './dashboard-api'
import {
  addDaysYmd,
  cruiseStatusTone,
  formatBlockerCategoryLabel,
  formatCruiseStatusLabel,
  formatInspectionStatusLabel,
  formatSaleControlLabel,
  formatSaleStateLabel,
  formatTransactionNotReadyReason,
  formatVnDateTime,
  formatVnShortDateTime,
  formatYmdDisplay,
  formatYmdShort,
  todayVnYmd,
} from './dashboard-format'
import {
  buildOperationsStatusBreakdown,
  classifyOperationsWorkItems,
  isActiveActivityImpactWarning,
  needsSaleReview,
  computeVnScheduleWindow,
  detectOperationsReadinessDiscrepancy,
  isScheduleWindowOverlapConfirmed,
} from './dashboard-logic'
import {
  ActionRow,
  DashboardHeader,
  DashboardTabs,
  FactList,
  FleetCalendarPanel,
  KpiTileStrip,
  PaginationControls,
  PriorityAlertStrip,
  ViewToggle,
  type KpiTileEntry,
} from './DashboardPrimitives'
import styles from './Dashboard.module.css'

type OpsPhaseTab = 'UPCOMING' | 'IN_PROGRESS' | 'COMPLETED'
type OpsQueueTab = 'ACTIONABLE' | 'WEATHER' | 'COORDINATION'
type OpsMainViewMode = 'CALENDAR' | 'TABLE'
type OpsMetricDrawerKind = 'IN_PROGRESS' | 'APPROVAL' | 'OPEN_SALE' | 'OPEN_SALE_NOT_READY' | null

const STRICT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const STATUS_DOT_COLOR: Record<string, string> = {
  IN_PROGRESS: 'var(--fg-2, #0E6B7A)',
  APPROVED: 'var(--fg, #0B2A4A)',
  PENDING_APPROVAL: 'var(--warn, #995700)',
  DRAFT: 'var(--border, #718391)',
  COMPLETED: 'var(--success, #167347)',
  CANCELLED: 'var(--danger, #B42318)',
}

type PersistedOpsFilter = {
  anchorYmd: string
  spanDays: 1 | 7
  shipId: string
  shipCode: string
  shipName: string
  phaseTab: OpsPhaseTab
  queueTab: OpsQueueTab
}

type OpsDashSnapshot = {
  reqKey: string
  scopeKey: string
  data: OperationsDashboardView | null
  error: string | null
  staleNotice: string | null
}

type OpsDetailSnapshot = {
  key: string
  cruise: DashboardCruiseDetailPort | null
  readiness: DashboardCruiseReadinessPort | null
  departureReadiness: DashboardDepartureReadinessPort | null
  timeline: DashboardTimelinePort | null
  error: string | null
}

function loadOpsFilter(actorId: string): PersistedOpsFilter {
  const fallback: PersistedOpsFilter = {
    anchorYmd: todayVnYmd(),
    spanDays: 7,
    shipId: '',
    shipCode: '',
    shipName: '',
    phaseTab: 'UPCOMING',
    queueTab: 'ACTIONABLE',
  }
  try {
    const raw = window.sessionStorage.getItem(`ocevie_ops_ov_${actorId}`)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<PersistedOpsFilter>
    const validShipId = typeof parsed.shipId === 'string' && STRICT_UUID.test(parsed.shipId) ? parsed.shipId : ''
    return {
      anchorYmd: typeof parsed.anchorYmd === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.anchorYmd) ? parsed.anchorYmd : fallback.anchorYmd,
      spanDays: parsed.spanDays === 1 ? 1 : 7,
      shipId: validShipId,
      shipCode: validShipId && typeof parsed.shipCode === 'string' ? parsed.shipCode : '',
      shipName: validShipId && typeof parsed.shipName === 'string' ? parsed.shipName : '',
      phaseTab: parsed.phaseTab === 'IN_PROGRESS' || parsed.phaseTab === 'COMPLETED' ? parsed.phaseTab : 'UPCOMING',
      queueTab: parsed.queueTab === 'COORDINATION' || parsed.queueTab === 'WEATHER' ? parsed.queueTab : 'ACTIONABLE',
    }
  } catch {
    return fallback
  }
}

export function OperationsOverviewView({ actorId, ports }: { actorId: string; ports: DashboardPorts }) {
  const navigate = useNavigate()
  const initialFilter = useMemo(() => loadOpsFilter(actorId), [actorId])
  const [fallbackNowMs] = useState(() => Date.now())

  const [anchorYmd, setAnchorYmd] = useState(initialFilter.anchorYmd)
  const [spanDays, setSpanDays] = useState<1 | 7>(initialFilter.spanDays)
  const [shipId, setShipId] = useState(initialFilter.shipId)
  const [statusFilter, setStatusFilter] = useState('')
  const [saleControlFilter, setSaleControlFilter] = useState('')
  const [blockerFilter, setBlockerFilter] = useState('')
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [mainViewMode, setMainViewMode] = useState<OpsMainViewMode>('CALENDAR')
  const [boardSearch, setBoardSearch] = useState('')
  const [boardPage, setBoardPage] = useState(0)
  const [boardPageSize, setBoardPageSize] = useState(8)
  const [queueExpanded, setQueueExpanded] = useState(false)
  const [phaseTab, setPhaseTab] = useState<OpsPhaseTab>(initialFilter.phaseTab)
  const [queueTab, setQueueTab] = useState<OpsQueueTab>(initialFilter.queueTab)
  const [reloadTick, setReloadTick] = useState(0)

  const [dashSnap, setDashSnap] = useState<OpsDashSnapshot | null>(null)
  const [weatherSnap, setWeatherSnap] = useState<{
    key: string
    data: DashboardWeatherAlertsSummaryPort | null
    error: string | null
  }>({ key: '', data: null, error: null })
  const weatherReqKey = `${actorId}|${reloadTick}`
  const weatherLoading = Boolean(ports.loadOpsWeatherAlertsSummary) && weatherSnap.key !== weatherReqKey
  const weatherSummary = weatherSnap.key === weatherReqKey ? weatherSnap.data : null
  const weatherError = weatherSnap.key === weatherReqKey ? weatherSnap.error : null
  const [knownShips, setKnownShips] = useState<ReadonlyArray<{ shipId: string; shipCode: string; shipName: string }>>(() =>
    initialFilter.shipId
      ? [{
          shipId: initialFilter.shipId,
          shipCode: initialFilter.shipCode || 'Đang lọc',
          shipName: initialFilter.shipName || 'Tàu đã chọn',
        }]
      : [],
  )

  const [metricDrawer, setMetricDrawer] = useState<OpsMetricDrawerKind>(null)
  const [selectedCruise, setSelectedCruise] = useState<OperationsCruiseItem | null>(null)
  const [detailReloadTick, setDetailReloadTick] = useState(0)
  const [detailSnap, setDetailSnap] = useState<OpsDetailSnapshot | null>(null)

  const reqSeqRef = useRef(0)
  const detailSeqRef = useRef(0)

  useEffect(() => {
    const loadShips = ports.loadAuthorizedShips
    if (!loadShips) return
    const controller = new AbortController()
    loadShips(controller.signal)
      .then(ships => {
        if (controller.signal.aborted) return
        setKnownShips(prev => {
          const map = new Map(prev.map(s => [s.shipId, s]))
          for (const s of ships) {
            map.set(s.id, { shipId: s.id, shipCode: s.code, shipName: s.name })
          }
          return [...map.values()].sort((a, b) => a.shipName.localeCompare(b.shipName, 'vi'))
        })
      })
      .catch(() => {
        // Non-blocking fallback: ship selector still populates from dashboard response
      })
    return () => controller.abort()
  }, [actorId, ports])

  useEffect(() => {
    const loadWeather = ports.loadOpsWeatherAlertsSummary
    if (!loadWeather) return
    const controller = new AbortController()
    loadWeather(controller.signal)
      .then(summary => {
        if (!controller.signal.aborted) {
          setWeatherSnap({ key: weatherReqKey, data: summary, error: null })
        }
      })
      .catch(err => {
        if (controller.signal.aborted || (err instanceof CleanCoreApiError && err.kind === 'abort') || (err instanceof DOMException && err.name === 'AbortError')) return
        const msg = err instanceof Error && err.message ? err.message : 'Không thể tải trạng thái cảnh báo thời tiết.'
        setWeatherSnap({ key: weatherReqKey, data: null, error: msg })
      })
    return () => controller.abort()
  }, [actorId, ports, reloadTick, weatherReqKey])

  useEffect(() => {
    try {
      const activeShip = shipId ? knownShips.find(s => s.shipId === shipId) : null
      window.sessionStorage.setItem(
        `ocevie_ops_ov_${actorId}`,
        JSON.stringify({
          anchorYmd,
          spanDays,
          shipId,
          shipCode: activeShip?.shipCode ?? '',
          shipName: activeShip?.shipName ?? '',
          phaseTab,
          queueTab,
        }),
      )
    } catch {
      // Ignore storage quota restrictions
    }
  }, [actorId, anchorYmd, knownShips, phaseTab, queueTab, shipId, spanDays])

  const windowSpec = useMemo(() => computeVnScheduleWindow(anchorYmd, spanDays), [anchorYmd, spanDays])
  const currentScopeKey = `${actorId}|${windowSpec.windowFromIso}|${windowSpec.windowToExclusiveIso}|${shipId}|${statusFilter}|${saleControlFilter}|${blockerFilter}`
  const currentReqKey = `${currentScopeKey}|${reloadTick}`

  const loading = dashSnap?.reqKey !== currentReqKey
  const data = dashSnap && dashSnap.scopeKey === currentScopeKey ? dashSnap.data : null
  const error = dashSnap?.reqKey === currentReqKey ? dashSnap.error : null
  const staleNotice = dashSnap?.reqKey === currentReqKey ? dashSnap.staleNotice : null

  useEffect(() => {
    const controller = new AbortController()
    const seq = ++reqSeqRef.current

    getOperationsDashboard({
      windowFrom: windowSpec.windowFromIso,
      windowToExclusive: windowSpec.windowToExclusiveIso,
      shipId: shipId || undefined,
      status: statusFilter || undefined,
      saleControl: saleControlFilter || undefined,
      blockerCategory: blockerFilter || undefined,
      signal: controller.signal,
    })
      .then(res => {
        if (controller.signal.aborted || seq !== reqSeqRef.current) return
        setDashSnap({
          reqKey: currentReqKey,
          scopeKey: currentScopeKey,
          data: res,
          error: null,
          staleNotice: null,
        })
        setSelectedCruise(prev => (prev ? (res.cruises.find(c => c.cruiseId === prev.cruiseId) ?? prev) : null))
        setKnownShips(prev => {
          const map = new Map(prev.map(s => [s.shipId, s]))
          for (const c of res.cruises) {
            if (!map.has(c.shipId)) {
              map.set(c.shipId, { shipId: c.shipId, shipCode: c.shipCode, shipName: c.shipName })
            }
          }
          return [...map.values()].sort((a, b) => a.shipName.localeCompare(b.shipName, 'vi'))
        })
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== reqSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        const msg = err instanceof CleanCoreApiError
          ? err.message
          : 'Không thể tải dữ liệu tổng quan vận hành lúc này.'
        setDashSnap({ reqKey: currentReqKey, scopeKey: currentScopeKey, data: null, error: msg, staleNotice: null })
        setSelectedCruise(null)
        setMetricDrawer(null)
        setDetailSnap(null)
        if (err instanceof CleanCoreApiError && [401, 403].includes(err.status)) setKnownShips([])
      })

    return () => controller.abort()
  }, [blockerFilter, currentReqKey, currentScopeKey, saleControlFilter, shipId, statusFilter, windowSpec.windowFromIso, windowSpec.windowToExclusiveIso])

  const detailKey = selectedCruise ? `${selectedCruise.cruiseId}|${detailReloadTick}` : ''
  const detailLoading = Boolean(detailKey) && detailSnap?.key !== detailKey
  const detailData = detailKey && detailSnap?.key === detailKey ? detailSnap : null
  const detailError = detailKey && detailSnap?.key === detailKey ? detailSnap.error : null

  useEffect(() => {
    if (!selectedCruise || !detailKey) return
    const controller = new AbortController()
    const seq = ++detailSeqRef.current
    const cid = selectedCruise.cruiseId
    const shouldFetchDeparture = selectedCruise.status === 'APPROVED' || selectedCruise.status === 'IN_PROGRESS'
    const shouldFetchTimeline = selectedCruise.status === 'IN_PROGRESS'

    Promise.allSettled([
      ports.loadCruiseDetail(cid, controller.signal),
      ports.loadCruiseReadiness(cid, controller.signal),
      shouldFetchDeparture
        ? ports.loadCruiseDepartureReadiness(cid, controller.signal)
        : Promise.resolve(null),
      shouldFetchTimeline
        ? ports.loadOperationalTimeline(cid, controller.signal)
        : Promise.resolve(null),
    ])
      .then(([cruise, readiness, departureReadiness, timeline]) => {
        if (controller.signal.aborted || seq !== detailSeqRef.current) return
        const missing = [
          cruise.status === 'rejected' && 'hồ sơ chuyến',
          readiness.status === 'rejected' && 'điều kiện bán',
          departureReadiness.status === 'rejected' && 'điều kiện khởi hành',
          timeline.status === 'rejected' && 'lịch cảng và cảnh báo',
        ].filter(Boolean)
        setDetailSnap({
          key: detailKey,
          cruise: cruise.status === 'fulfilled' ? cruise.value : null,
          readiness: readiness.status === 'fulfilled' ? readiness.value : null,
          departureReadiness: departureReadiness.status === 'fulfilled' ? departureReadiness.value : null,
          timeline: timeline.status === 'fulfilled' ? timeline.value : null,
          error: missing.length ? `Chưa đối chiếu được ${missing.join(', ')}.` : null,
        })
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== detailSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setDetailSnap({
          key: detailKey,
          cruise: null,
          readiness: null,
          departureReadiness: null,
          timeline: null,
          error: err instanceof CleanCoreApiError
            ? err.message
            : 'Không thể tải chi tiết đối chiếu cho chuyến đã chọn.',
        })
      })

    return () => controller.abort()
  }, [detailKey, ports, selectedCruise])

  const asOfIso = data?.meta.asOf ?? null
  const nowMs = useMemo(() => {
    const asOfMs = asOfIso ? Date.parse(asOfIso) : NaN
    return Number.isFinite(asOfMs) ? asOfMs : fallbackNowMs
  }, [asOfIso, fallbackNowMs])

  const overlapConfirmed = isScheduleWindowOverlapConfirmed(data?.meta)
  const cruisesList = useMemo(() => data?.cruises ?? [], [data])

  const classified = useMemo(
    () => classifyOperationsWorkItems(cruisesList, nowMs),
    [cruisesList, nowMs],
  )

  const statusBreakdown = useMemo(
    () => buildOperationsStatusBreakdown(cruisesList),
    [cruisesList],
  )

  const phaseBuckets = useMemo(() => {
    const upcoming = cruisesList.filter(c => c.status === 'DRAFT' || c.status === 'PENDING_APPROVAL' || c.status === 'APPROVED')
    const inProgress = cruisesList.filter(c => c.status === 'IN_PROGRESS')
    const completed = cruisesList.filter(c => c.status === 'COMPLETED' || c.status === 'CANCELLED')
    return { upcoming, inProgress, completed }
  }, [cruisesList])

  const selectedShipLabel = useMemo(() => {
    if (!shipId) return 'Tất cả tàu'
    const found = knownShips.find(s => s.shipId === shipId)
    return found ? `${found.shipName} (${found.shipCode})` : 'Tàu đang lọc'
  }, [knownShips, shipId])

  const handleOpenStudio = useCallback(
    (cruiseId: string) => {
      setSelectedCruise(null)
      navigate(`/ops/cruises/${cruiseId}`)
    },
    [navigate],
  )

  const weatherOpenTotal = weatherSummary && !weatherSummary.isPartial && weatherSummary.totalDistinctCount !== null
    ? weatherSummary.totalDistinctCount
    : null
  const weatherLoadedCount = weatherSummary ? weatherSummary.loadedDistinctCount : 0
  const kpiEntries: readonly KpiTileEntry[] = useMemo(() => {
    if (!data) return []
    const needsReview = data.cruises.filter(needsSaleReview).length
    const hasWeatherIssue = (weatherOpenTotal ?? weatherLoadedCount) > 0
    const hasOfflineIssue = data.totalOpenOfflineReviews > 0
    const weatherUnavailable = Boolean(ports.loadOpsWeatherAlertsSummary) && !weatherLoading && (Boolean(weatherError) || !weatherSummary)
    const weatherPartial = Boolean(weatherSummary?.isPartial)
    const criticalCount = weatherSummary
      ? (weatherSummary.criticalOrHighCount ?? weatherSummary.loadedCriticalOrHighCount)
      : 0
    return [
      {
        id: 'in-progress',
        icon: 'ship',
        label: 'Đang vận hành',
        value: String(data.inProgressCount),
        caption: data.inProgressCount > 0 ? 'Bấm để xem chuyến đang chạy' : 'Không có chuyến đang chạy',
        tone: data.inProgressCount > 0 ? 'info' : 'neutral',
        onClick: () => setMetricDrawer('IN_PROGRESS'),
      },
      {
        id: 'approval',
        icon: 'clipboardList',
        label: 'Chờ phê duyệt',
        value: String(data.approvalQueueCount),
        caption: data.approvalQueueCount > 0
          ? 'Trong cửa sổ lịch · Bấm xét duyệt'
          : '0 trong cửa sổ lịch · Bấm xem thêm',
        hint: 'Đếm số hồ sơ chờ duyệt có lịch chạy giao với cửa sổ ngày đang chọn; bấm "Phê duyệt & mở bán" để xem toàn bộ hồ sơ mọi kỳ.',
        tone: data.approvalQueueCount > 0 ? 'warning' : 'neutral',
        onClick: () => setMetricDrawer('APPROVAL'),
      },
      {
        id: 'open-sale',
        icon: 'calendarCheck',
        label: 'Sẵn sàng đặt / Bật bán',
        value: `${data.sellableTransactionReadyCount} / ${data.openSaleCount}`,
        caption: needsReview > 0
          ? `${needsReview} chuyến bật bán chưa nhận đặt chỗ`
          : `${data.openSaleCount} chuyến bật bán ổn định`,
        tone: needsReview > 0 ? 'error' : 'success',
        onClick: () => setMetricDrawer(needsReview > 0 ? 'OPEN_SALE_NOT_READY' : 'OPEN_SALE'),
      },
      {
        id: 'weather-offline',
        icon: hasWeatherIssue ? 'radar' : 'triangleAlert',
        label: 'Thời tiết & Ngoại tuyến',
        value: weatherLoading
          ? 'Đang tải…'
          : weatherUnavailable
            ? `Chưa rõ · ${data.totalOpenOfflineReviews} ngoại tuyến`
            : weatherPartial
              ? `${weatherLoadedCount}+ cảnh báo (thiếu)`
              : `${weatherOpenTotal ?? 0} cảnh báo`,
        caption: weatherLoading
          ? 'Đang kiểm tra cảnh báo thời tiết…'
          : weatherUnavailable
            ? 'Không tải được nguồn cảnh báo thời tiết · Bấm để mở trang thời tiết'
            : weatherPartial
              ? `${criticalCount > 0 ? `${criticalCount} khẩn/cao trong nhóm đã tải · ` : ''}Dữ liệu thời tiết chưa đủ · ${data.totalOpenOfflineReviews} ngoại tuyến`
              : `${criticalCount > 0 ? `${criticalCount} khẩn/cao · ` : ''}${data.totalOpenOfflineReviews} ngoại tuyến chờ rà soát`,
        tone: criticalCount > 0
          ? 'error'
          : weatherUnavailable || weatherPartial || hasWeatherIssue || hasOfflineIssue
            ? 'warning'
            : 'success',
        onClick: () => {
          if (weatherSummary && (weatherOpenTotal ?? weatherLoadedCount) > 0) setQueueTab('WEATHER')
          else navigate('/ops/weather')
        },
      },
    ]
  }, [data, navigate, ports.loadOpsWeatherAlertsSummary, weatherError, weatherLoadedCount, weatherLoading, weatherOpenTotal, weatherSummary])

  const detailReadiness = detailData?.readiness ?? null
  const discrepancy = useMemo(() => {
    if (!selectedCruise || !detailReadiness) return null
    return detectOperationsReadinessDiscrepancy(selectedCruise, {
      sellable: detailReadiness.sellable,
      transactionReady: detailReadiness.transactionReady,
      saleState: detailReadiness.saleState,
    })
  }, [detailReadiness, selectedCruise])

  const activeQueueItems = queueTab === 'ACTIONABLE' ? classified.actionable : classified.coordination
  const activePhaseList = useMemo(() => {
    const base = phaseTab === 'UPCOMING'
      ? phaseBuckets.upcoming
      : phaseTab === 'IN_PROGRESS'
        ? phaseBuckets.inProgress
        : phaseBuckets.completed
    const kw = boardSearch.trim().toLowerCase()
    if (!kw) return base
    return base.filter(
      c =>
        c.code.toLowerCase().includes(kw)
        || c.title.toLowerCase().includes(kw)
        || c.shipName.toLowerCase().includes(kw)
        || c.shipCode.toLowerCase().includes(kw),
    )
  }, [boardSearch, phaseBuckets.completed, phaseBuckets.inProgress, phaseBuckets.upcoming, phaseTab])

  const advancedFilterCount = [statusFilter, saleControlFilter, blockerFilter].filter(Boolean).length
  const hasOpsFilters = Boolean(shipId || advancedFilterCount > 0)

  const rangeLabel = windowSpec.spanDays === 1
    ? formatYmdShort(windowSpec.anchorYmd)
    : `${formatYmdShort(windowSpec.daysYmd[0])} – ${formatYmdShort(windowSpec.daysYmd[windowSpec.daysYmd.length - 1])}`

  const metricDrawerList = useMemo(() => {
    switch (metricDrawer) {
      case 'IN_PROGRESS':
        return { title: 'Chuyến đang vận hành', list: cruisesList.filter(c => c.status === 'IN_PROGRESS') }
      case 'APPROVAL':
        return { title: 'Hồ sơ kế hoạch chờ phê duyệt', list: cruisesList.filter(c => c.status === 'PENDING_APPROVAL') }
      case 'OPEN_SALE':
        return { title: 'Chuyến đã bật bán trong phạm vi lọc', list: cruisesList.filter(c => c.saleControl === 'OPEN') }
      case 'OPEN_SALE_NOT_READY':
        return { title: 'Chuyến trong giờ bán chưa nhận đặt chỗ', list: cruisesList.filter(needsSaleReview) }
      default:
        return null
    }
  }, [cruisesList, metricDrawer])

  const urgentLead = classified.actionable[0] ?? null
  const topUrgentWeather = weatherSummary && weatherSummary.items.length > 0 ? (weatherSummary.items[0] ?? null) : null
  const weatherIsTopPriority = Boolean(topUrgentWeather && (topUrgentWeather.priority === 'CRITICAL' || topUrgentWeather.priority === 'HIGH'))

  return (
    <div className={styles.dashboardRoot}>
      <DashboardHeader
        title="Tổng quan vận hành"
        subtitle={
          <>
            <strong>{selectedShipLabel}</strong> · Cửa sổ {rangeLabel} ({spanDays === 1 ? '1 ngày' : '7 ngày'} giờ VN)
          </>
        }
        meta={data?.meta ?? null}
        staleNotice={staleNotice}
        loading={loading}
        onReload={() => setReloadTick(t => t + 1)}
        primaryAction={
          <Button type="button" tone="primary" autoWidth onClick={() => navigate('/ops/cruises')}>
            <span>Phê duyệt &amp; mở bán</span>
            <Icon name="chevronRight" size={16} />
          </Button>
        }
      />

      {/* Unified 1-row Control Bar: Window navigation + Ship + Collapsible Advanced Filters */}
      <section className={styles.compactFilterBar} aria-label="Điều khiển thời gian và bộ lọc vận hành">
        <div className={styles.compactFilterPrimary}>
          <div className={styles.compactFilterGroup}>
            <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setAnchorYmd(todayVnYmd(nowMs))}>
              Hôm nay
            </Button>
            <div className={styles.segmentedGroup} role="group" aria-label="Điều hướng thời gian lịch">
              <button type="button" className={styles.segmentedBtn} aria-label="Kỳ trước" onClick={() => setAnchorYmd(prev => addDaysYmd(prev, -spanDays))}>
                <Icon name="chevronLeft" size={15} />
              </button>
              <button type="button" className={styles.segmentedBtn} aria-label="Kỳ sau" onClick={() => setAnchorYmd(prev => addDaysYmd(prev, spanDays))}>
                <Icon name="chevronRight" size={15} />
              </button>
            </div>
            <div className={styles.segmentedGroup} role="group" aria-label="Chế độ cửa sổ thời gian">
              <button
                type="button"
                className={`${styles.segmentedBtn} ${spanDays === 1 ? styles.segmentedBtnActive : ''}`.trim()}
                aria-pressed={spanDays === 1}
                onClick={() => setSpanDays(1)}
              >
                Ngày
              </button>
              <button
                type="button"
                className={`${styles.segmentedBtn} ${spanDays === 7 ? styles.segmentedBtnActive : ''}`.trim()}
                aria-pressed={spanDays === 7}
                onClick={() => setSpanDays(7)}
              >
                Tuần
              </button>
            </div>
            <span className={styles.chartUnit}>{rangeLabel}</span>
          </div>

          <div className={styles.compactFilterGroup}>
            <label htmlFor="ops-ship-filter" className={styles.srOnly}>Lọc theo tàu</label>
            <select
              id="ops-ship-filter"
              className={styles.compactSelect}
              value={shipId}
              onChange={e => setShipId(e.target.value)}
            >
              <option value="">Tất cả tàu</option>
              {knownShips.map(s => (
                <option key={s.shipId} value={s.shipId}>
                  {s.shipName} ({s.shipCode})
                </option>
              ))}
            </select>

            <button
              type="button"
              className={`${styles.filterToggleBtn} ${advancedOpen || advancedFilterCount > 0 ? styles.filterToggleBtnActive : ''}`.trim()}
              aria-expanded={advancedOpen}
              onClick={() => setAdvancedOpen(v => !v)}
            >
              <span>Lọc nâng cao</span>
              {advancedFilterCount > 0 && <span className={styles.filterCountBadge}>{advancedFilterCount}</span>}
              <Icon name={advancedOpen ? 'chevronUp' : 'chevronDown'} size={14} />
            </button>
          </div>
        </div>

        {advancedOpen && (
          <div className={styles.advancedFilterPanel}>
            <div className={styles.filterGrid3}>
              <div className={styles.filterField}>
                <label htmlFor="ops-status-filter" className={styles.filterLabel}>Trạng thái chuyến</label>
                <select
                  id="ops-status-filter"
                  className={styles.filterControlCompact}
                  value={statusFilter}
                  onChange={e => setStatusFilter(e.target.value)}
                >
                  <option value="">Tất cả trạng thái</option>
                  <option value="DRAFT">Bản nháp</option>
                  <option value="PENDING_APPROVAL">Chờ phê duyệt</option>
                  <option value="APPROVED">Đã phê duyệt</option>
                  <option value="IN_PROGRESS">Đang vận hành</option>
                  <option value="COMPLETED">Đã hoàn thành</option>
                  <option value="CANCELLED">Đã hủy</option>
                </select>
              </div>

              <div className={styles.filterField}>
                <label htmlFor="ops-sale-filter" className={styles.filterLabel}>Điều khiển mở bán</label>
                <select
                  id="ops-sale-filter"
                  className={styles.filterControlCompact}
                  value={saleControlFilter}
                  onChange={e => setSaleControlFilter(e.target.value)}
                >
                  <option value="">Tất cả trạng thái bán</option>
                  <option value="NOT_OPEN">Chưa bật bán</option>
                  <option value="OPEN">Đã bật bán</option>
                  <option value="SUSPENDED">Tạm dừng bán</option>
                  <option value="CLOSED">Đã đóng bán</option>
                </select>
              </div>

              <div className={styles.filterField}>
                <label htmlFor="ops-blocker-filter" className={styles.filterLabel}>Nhóm vướng mắc</label>
                <select
                  id="ops-blocker-filter"
                  className={styles.filterControlCompact}
                  value={blockerFilter}
                  onChange={e => setBlockerFilter(e.target.value)}
                >
                  <option value="">Tất cả</option>
                  <option value="ASSIGNMENT">Thiếu phân công</option>
                  <option value="PRICING">Thiếu giá phòng</option>
                  <option value="TEAMS">Thiếu đội nhân sự</option>
                  <option value="ITINERARY">Thiếu hải trình</option>
                  <option value="INSPECTION">Chưa đạt kiểm tra tàu</option>
                </select>
              </div>
            </div>
          </div>
        )}

        {hasOpsFilters && (
          <div className={styles.filterActiveRow}>
            <div className={styles.filterChipList}>
              {shipId && (
                <button type="button" className={styles.filterChip} onClick={() => setShipId('')}>
                  <span>Tàu: {selectedShipLabel}</span>
                  <span aria-hidden="true">×</span>
                </button>
              )}
              {statusFilter && (
                <button type="button" className={styles.filterChip} onClick={() => setStatusFilter('')}>
                  <span>Trạng thái: {formatCruiseStatusLabel(statusFilter)}</span>
                  <span aria-hidden="true">×</span>
                </button>
              )}
              {saleControlFilter && (
                <button type="button" className={styles.filterChip} onClick={() => setSaleControlFilter('')}>
                  <span>Bán vé: {formatSaleControlLabel(saleControlFilter)}</span>
                  <span aria-hidden="true">×</span>
                </button>
              )}
              {blockerFilter && (
                <button type="button" className={styles.filterChip} onClick={() => setBlockerFilter('')}>
                  <span>Vướng mắc: {formatBlockerCategoryLabel(blockerFilter)}</span>
                  <span aria-hidden="true">×</span>
                </button>
              )}
            </div>
            <Button
              type="button"
              tone="secondary"
              size="compact"
              autoWidth
              onClick={() => {
                setShipId('')
                setStatusFilter('')
                setSaleControlFilter('')
                setBlockerFilter('')
              }}
            >
              Bỏ lọc
            </Button>
          </div>
        )}
      </section>

      {error && !data && (
        <Notice tone="error" title="Chưa thể tải tổng quan vận hành">
          <p style={{ margin: '0 0 10px' }}>{error}</p>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
            Thử lại
          </Button>
        </Notice>
      )}

      {loading && !data ? (
        <Loading label="Đang tải dữ liệu vận hành theo cửa sổ lịch…" />
      ) : data && (
        <>
          {/* Compact 1-row urgent alert strip prioritizing severe weather > blocked sale / approvals > advisory weather */}
          {weatherIsTopPriority && topUrgentWeather ? (
            <PriorityAlertStrip
              tone="error"
              title={`Cảnh báo thời tiết mức ${topUrgentWeather.priorityLabel.toLowerCase()}: ${topUrgentWeather.hazardLabel} · ${topUrgentWeather.cruiseCode}`}
              description={`${topUrgentWeather.reason || topUrgentWeather.cruiseTitle}${weatherOpenTotal !== null && weatherOpenTotal > 1 ? ` · Tổng ${weatherOpenTotal} cảnh báo thời tiết đang mở` : ''}`}
              primaryLabel="Mở giám sát thời tiết"
              onPrimary={() => navigate('/ops/weather')}
              secondaryAction={urgentLead ? (
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  onClick={() => setSelectedCruise(urgentLead.cruise)}
                >
                  Xem {urgentLead.cruise.code}
                </Button>
              ) : undefined}
            />
          ) : urgentLead ? (
            <PriorityAlertStrip
              tone={urgentLead.tone === 'error' ? 'error' : 'warning'}
              title={urgentLead.title}
              description={`${urgentLead.summary.replace(/[.\s]+$/, '')} · Khởi hành ${formatVnShortDateTime(urgentLead.cruise.departureAt)}${classified.actionable.length > 1 ? ` · Còn ${classified.actionable.length - 1} việc ưu tiên khác` : ''}`}
              primaryLabel="Kiểm tra ngay"
              onPrimary={() => setSelectedCruise(urgentLead.cruise)}
              secondaryAction={
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  disabled={Boolean(staleNotice)}
                  onClick={() => handleOpenStudio(urgentLead.cruise.cruiseId)}
                >
                  Mở hồ sơ chuyến
                </Button>
              }
            />
          ) : topUrgentWeather ? (
            <PriorityAlertStrip
              tone="warning"
              title={`Có ${weatherOpenTotal} cảnh báo thời tiết cần rà soát · ${topUrgentWeather.cruiseCode}`}
              description={`${topUrgentWeather.hazardLabel}: ${topUrgentWeather.reason || topUrgentWeather.cruiseTitle}`}
              primaryLabel="Mở giám sát thời tiết"
              onPrimary={() => navigate('/ops/weather')}
            />
          ) : null}

          <KpiTileStrip entries={kpiEntries} layout="row4" ariaLabel="Chỉ số vận hành trong phạm vi lọc" />

          {/* Balanced 65/35 Command Split: Fleet Schedule/Table (view toggle) + Actionable Queue */}
          <div className={styles.commandSplitGrid}>
            <section className={styles.card} aria-label="Lịch khai thác và danh sách chuyến trong cửa sổ">
              <div className={styles.cardHeader}>
                <div className={styles.cardTitleGroup}>
                  <h2 className={styles.cardTitle}>
                    {mainViewMode === 'CALENDAR' ? 'Lịch đội tàu' : 'Danh sách chuyến trong cửa sổ'}
                  </h2>
                  <p className={styles.cardSubtitle}>
                    {data.cruises.length} chuyến · {rangeLabel} (giờ Việt Nam)
                  </p>
                </div>
                <ViewToggle<OpsMainViewMode>
                  ariaLabel="Chế độ xem lịch hoặc bảng chuyến"
                  activeId={mainViewMode}
                  onChange={setMainViewMode}
                  items={[
                    { id: 'CALENDAR', label: 'Lịch đội tàu' },
                    { id: 'TABLE', label: `Bảng (${data.cruises.length})` },
                  ]}
                />
              </div>

              {mainViewMode === 'CALENDAR' ? (
                <FleetCalendarPanel
                  embedded
                  hideToolbarNavigation
                  windowSpec={windowSpec}
                  cruises={data.cruises}
                  overlapConfirmed={overlapConfirmed}
                  nowMs={nowMs}
                  onPrev={() => setAnchorYmd(prev => addDaysYmd(prev, -spanDays))}
                  onNext={() => setAnchorYmd(prev => addDaysYmd(prev, spanDays))}
                  onToday={() => setAnchorYmd(todayVnYmd(nowMs))}
                  onSpanChange={nextSpan => setSpanDays(nextSpan)}
                  onSelectCruise={cruise => setSelectedCruise(cruise)}
                  footerExtra={
                    statusBreakdown.length > 0 ? (
                      <div className={styles.inlineStatusStrip} aria-label="Lọc nhanh theo trạng thái chuyến">
                        <span className={styles.inlineStatusLabel}>Trạng thái:</span>
                        {statusBreakdown.map(seg => {
                          const isActive = statusFilter === seg.status
                          return (
                            <button
                              key={seg.status}
                              type="button"
                              className={`${styles.legendPillBtn} ${isActive ? styles.legendPillBtnActive : ''}`.trim()}
                              aria-pressed={isActive}
                              onClick={() => {
                                setStatusFilter(prev => (prev === seg.status ? '' : seg.status))
                                setBoardPage(0)
                              }}
                            >
                              <span
                                className={styles.legendDotSmall}
                                style={{ background: STATUS_DOT_COLOR[seg.status] ?? 'var(--border)' }}
                                aria-hidden="true"
                              />
                              <span>{formatCruiseStatusLabel(seg.status)}</span>
                              <strong>{seg.count}</strong>
                            </button>
                          )
                        })}
                      </div>
                    ) : null
                  }
                />
              ) : (
                <>
                  <DashboardTabs<OpsPhaseTab>
                    flush
                    ariaLabel="Nhóm trạng thái chuyến"
                    activeId={phaseTab}
                    onChange={next => { setPhaseTab(next); setBoardPage(0) }}
                    items={[
                      { id: 'UPCOMING', label: 'Chuẩn bị & sắp đi', count: phaseBuckets.upcoming.length },
                      { id: 'IN_PROGRESS', label: 'Đang vận hành', count: phaseBuckets.inProgress.length },
                      { id: 'COMPLETED', label: 'Hoàn thành / hủy', count: phaseBuckets.completed.length },
                    ]}
                  />

                  <div className={styles.filterInlineBar}>
                    <div className={styles.filterField} style={{ maxWidth: 320 }}>
                      <label htmlFor="ops-board-search" className={styles.filterLabel}>Tìm trong bảng</label>
                      <input
                        id="ops-board-search"
                        type="search"
                        className={styles.filterControlCompact}
                        placeholder="Mã chuyến, hải trình, tàu…"
                        value={boardSearch}
                        onChange={e => { setBoardSearch(e.target.value); setBoardPage(0) }}
                      />
                    </div>
                    <div className={styles.filterFieldCompact} style={{ flex: '0 0 148px' }}>
                      <label htmlFor="ops-board-size" className={styles.filterLabel}>Hiển thị</label>
                      <select
                        id="ops-board-size"
                        className={styles.filterControlCompact}
                        value={boardPageSize}
                        onChange={e => { setBoardPageSize(Number(e.target.value)); setBoardPage(0) }}
                      >
                        {[8, 15, 30].map(n => <option key={n} value={n}>{n} dòng/trang</option>)}
                      </select>
                    </div>
                    {boardSearch && (
                      <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => { setBoardSearch(''); setBoardPage(0) }}>
                        Xóa từ khóa
                      </Button>
                    )}
                  </div>

                  {activePhaseList.length === 0 ? (
                    <div className={styles.cardBody}>
                      <Empty title="Không có chuyến trong nhóm trạng thái này">
                        Thử đổi cửa sổ ngày hoặc bỏ bộ lọc tàu để mở rộng phạm vi tìm kiếm.
                      </Empty>
                    </div>
                  ) : (() => {
                    const totalPages = Math.max(1, Math.ceil(activePhaseList.length / boardPageSize))
                    const safePage = Math.min(boardPage, totalPages - 1)
                    const pagedList = activePhaseList.slice(safePage * boardPageSize, (safePage + 1) * boardPageSize)
                    return (
                      <>
                        <DataTable
                          label="Danh sách chuyến vận hành"
                          compact
                          stickyLastColumn
                          headers={['Chuyến & tàu', 'Thời gian (VN)', 'Trạng thái', 'Mở bán & đặt chỗ', 'Phụ trách & kiểm tra', '']}
                        >
                          {pagedList.map(c => (
                            <tr key={c.cruiseId}>
                              <td>
                                <div className={styles.tableCellStack}>
                                  <button type="button" className={styles.inlineLinkBtn} onClick={() => setSelectedCruise(c)}>
                                    <span>{c.code}</span>
                                    <Icon name="chevronRight" size={14} />
                                  </button>
                                  <span className={styles.tableCellSub}>{c.shipName} · {c.title}</span>
                                </div>
                              </td>
                              <td>
                                <div className={styles.tableCellStack}>
                                  <span>Đi: {formatVnShortDateTime(c.departureAt)}</span>
                                  <span className={styles.tableCellSub}>Về: {formatVnShortDateTime(c.returnAt)}</span>
                                </div>
                              </td>
                              <td>
                                <Badge label={formatCruiseStatusLabel(c.status)} tone={cruiseStatusTone(c.status)} />
                              </td>
                              <td>
                                <div className={styles.tableCellStack}>
                                  <span>{formatSaleControlLabel(c.saleControl)}</span>
                                  <span className={styles.tableCellSub}>
                                    {c.saleControl === 'OPEN' && c.saleState === 'OPEN'
                                      ? (c.transactionReady ? 'Đang nhận đặt chỗ' : 'Chưa nhận được đặt chỗ')
                                      : formatSaleStateLabel(c.saleState)}
                                  </span>
                                </div>
                              </td>
                              <td>
                                <div className={styles.tableCellStack}>
                                  <span>{c.planningOwnerName ? `Kế hoạch: ${c.planningOwnerName}` : 'Chưa ghi nhận'}</span>
                                  <span className={styles.tableCellSub}>
                                    {formatInspectionStatusLabel(c.inspectionStatus)}
                                    {c.openOfflineReviews > 0 ? ` · ${c.openOfflineReviews} ngoại tuyến` : ''}
                                  </span>
                                </div>
                              </td>
                              <td>
                                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setSelectedCruise(c)}>
                                  Chi tiết
                                </Button>
                              </td>
                            </tr>
                          ))}
                        </DataTable>
                        <PaginationControls
                          page={safePage}
                          size={boardPageSize}
                          totalElements={activePhaseList.length}
                          loading={false}
                          onPageChange={setBoardPage}
                        />
                      </>
                    )
                  })()}
                </>
              )}
            </section>

            {/* Right Column (35%): Compact Prioritized Queue */}
            <section className={`${styles.card} ${styles.masterRailCard}`} aria-label="Danh sách công việc vận hành">
              <div className={styles.cardHeader}>
                <div className={styles.cardTitleGroup}>
                  <h2 className={styles.cardTitle}>Việc trong phạm vi</h2>
                  <p className={styles.cardSubtitle}>Tách việc có quyền xử lý với mục phối hợp</p>
                </div>
              </div>
              <DashboardTabs<OpsQueueTab>
                flush
                ariaLabel="Phân nhóm công việc vận hành"
                activeId={queueTab}
                onChange={next => { setQueueTab(next); setQueueExpanded(false) }}
                items={[
                  { id: 'ACTIONABLE', label: 'Cần xử lý', count: classified.actionable.length },
                  ...(ports.loadOpsWeatherAlertsSummary
                    ? [{ id: 'WEATHER' as const, label: 'Thời tiết', count: weatherOpenTotal ?? undefined }]
                    : []),
                  { id: 'COORDINATION', label: 'Phối hợp', count: classified.coordination.length },
                ]}
              />
              {queueTab === 'WEATHER' ? (
                weatherError ? (
                  <Notice tone="warning" title="Không thể tải cảnh báo thời tiết">
                    <div className={styles.listExpandFooter}>
                      <span>{weatherError}</span>
                      <button type="button" className={styles.chartToggleBtn} onClick={() => setReloadTick(t => t + 1)}>
                        Thử tải lại
                      </button>
                    </div>
                  </Notice>
                ) : weatherSummary && weatherSummary.items.length > 0 ? (
                  <>
                    {weatherSummary.isPartial && weatherSummary.partialReason && (
                      <Notice tone="warning" title="Dữ liệu cảnh báo thời tiết chưa đầy đủ">
                        {weatherSummary.partialReason}
                      </Notice>
                    )}
                    <div className={`${styles.rowList} ${styles.queueScrollBody}`}>
                      {weatherSummary.items.slice(0, 7).map(alert => (
                        <ActionRow
                          key={alert.id}
                          compact
                          truncate
                          eyebrow={`${alert.cruiseCode} · ${alert.priorityLabel}`}
                          eyebrowTone={alert.priority === 'CRITICAL' || alert.priority === 'HIGH' ? 'error' : 'warning'}
                          title={alert.hazardLabel}
                          subtitle={alert.reason || alert.cruiseTitle}
                          badgeLabel={alert.statusLabel}
                          badgeTone={alert.priority === 'CRITICAL' || alert.priority === 'HIGH' ? 'error' : 'warning'}
                          onClick={() => navigate('/ops/weather')}
                        />
                      ))}
                    </div>
                    <div className={styles.listExpandFooter}>
                      <span className={styles.cardSubtitle}>
                        {weatherSummary.isPartial
                          ? `${weatherLoadedCount} cảnh báo trong nhóm đã tải (dữ liệu thiếu một phần)`
                          : `${weatherOpenTotal ?? 0} cảnh báo thời tiết đang mở`}
                      </span>
                      <button
                        type="button"
                        className={styles.chartToggleBtn}
                        onClick={() => navigate('/ops/weather')}
                      >
                        Mở giám sát thời tiết
                      </button>
                    </div>
                  </>
                ) : (
                  <div className={styles.cardBody}>
                    <p className={styles.cardSubtitle}>
                      Hiện không có cảnh báo thời tiết nào đang mở hoặc cần rà soát lại.
                    </p>
                  </div>
                )
              ) : activeQueueItems.length === 0 ? (
                <div className={styles.cardBody}>
                  <p className={styles.cardSubtitle}>
                    {queueTab === 'ACTIONABLE'
                      ? 'Không còn hồ sơ chờ duyệt hoặc lỗi bật bán trong cửa sổ lịch đang chọn.'
                      : 'Không có mục theo dõi phối hợp nào trong phạm vi lọc.'}
                  </p>
                  {queueTab === 'ACTIONABLE' && (
                    <Button
                      type="button"
                      tone="secondary"
                      size="compact"
                      autoWidth
                      onClick={() => navigate('/ops/cruises')}
                    >
                      Xem toàn bộ hàng đợi duyệt (mọi kỳ)
                    </Button>
                  )}
                </div>
              ) : (
                <>
                  <div className={`${styles.rowList} ${styles.queueScrollBody}`}>
                    {(queueExpanded ? activeQueueItems : activeQueueItems.slice(0, 7)).map(item => (
                      <ActionRow
                        key={`${item.kind}-${item.cruise.cruiseId}`}
                        compact
                        truncate
                        eyebrow={`${item.cruise.code} · ${formatVnShortDateTime(item.cruise.departureAt)}`}
                        eyebrowTone={item.tone === 'error' ? 'error' : item.tone === 'warning' ? 'warning' : 'info'}
                        title={item.title}
                        subtitle={item.summary}
                        badgeLabel={item.scope === 'ACTIONABLE' ? 'Xử lý' : 'Theo dõi'}
                        badgeTone={item.tone}
                        onClick={() => setSelectedCruise(item.cruise)}
                      />
                    ))}
                  </div>
                  {activeQueueItems.length > 7 && (
                    <div className={styles.listExpandFooter}>
                      <span className={styles.cardSubtitle}>
                        {queueExpanded ? activeQueueItems.length : 7} / {activeQueueItems.length} mục
                      </span>
                      <button
                        type="button"
                        className={styles.chartToggleBtn}
                        onClick={() => setQueueExpanded(v => !v)}
                      >
                        {queueExpanded ? 'Thu gọn' : `Xem thêm ${activeQueueItems.length - 7}`}
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>
          </div>
        </>
      )}

      {metricDrawerList && (
        <Modal
          variant="drawer"
          protectChanges={false}
          title={metricDrawerList.title}
          description={`Phạm vi: ${selectedShipLabel} · ${formatYmdDisplay(anchorYmd)} (${spanDays} ngày)`}
          onClose={() => setMetricDrawer(null)}
          footer={
            <Button type="button" tone="secondary" autoWidth onClick={() => setMetricDrawer(null)}>
              Đóng
            </Button>
          }
        >
          {metricDrawerList.list.length === 0 ? (
            <Empty title="Không có chuyến phù hợp trong chỉ số này">
              {metricDrawer === 'APPROVAL' ? (
                <>
                  <p style={{ margin: '0 0 10px' }}>
                    Không có hồ sơ chờ phê duyệt nào nằm trong cửa sổ lịch hiện tại. Các hồ sơ khởi hành ở tuần hoặc tháng sau có thể xem đầy đủ tại trang Phê duyệt &amp; mở bán.
                  </p>
                  <Button
                    type="button"
                    tone="secondary"
                    size="compact"
                    autoWidth
                    onClick={() => {
                      setMetricDrawer(null)
                      navigate('/ops/cruises')
                    }}
                  >
                    Mở toàn bộ hàng đợi phê duyệt
                  </Button>
                </>
              ) : (
                'Chưa ghi nhận bản ghi nào thuộc nhóm này trong phạm vi đang lọc.'
              )}
            </Empty>
          ) : (
            <div className={styles.rowList}>
              {metricDrawerList.list.map(c => (
                <ActionRow
                  key={c.cruiseId}
                  eyebrow={`${c.shipName} · ${formatVnShortDateTime(c.departureAt)}`}
                  title={`${c.code} · ${c.title}`}
                  subtitle={
                    needsSaleReview(c)
                      ? `Đã bật bán nhưng chưa nhận đặt chỗ: ${formatTransactionNotReadyReason(c.transactionNotReadyReason)}`
                      : `${formatCruiseStatusLabel(c.status)} · ${formatSaleStateLabel(c.saleState)}`
                  }
                  badgeLabel={c.saleControl === 'OPEN' && c.saleState === 'OPEN' ? (c.transactionReady ? 'Nhận đặt chỗ' : 'Chưa đặt được') : formatCruiseStatusLabel(c.status)}
                  badgeTone={needsSaleReview(c) ? 'error' : cruiseStatusTone(c.status)}
                  onClick={() => {
                    setMetricDrawer(null)
                    setSelectedCruise(c)
                  }}
                />
              ))}
            </div>
          )}
        </Modal>
      )}

      {selectedCruise && (
        <Modal
          variant="drawer"
          wide
          protectChanges={false}
          title={`${selectedCruise.code} · ${selectedCruise.title}`}
          description={`${selectedCruise.shipName} (${selectedCruise.shipCode}) · ${formatCruiseStatusLabel(selectedCruise.status)}`}
          onClose={() => setSelectedCruise(null)}
          footer={
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10, width: '100%' }}>
              <Button type="button" tone="secondary" autoWidth onClick={() => setSelectedCruise(null)}>
                Về tổng quan
              </Button>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {selectedCruise.openOfflineReviews > 0 && (
                  <Button
                    type="button"
                    tone="secondary"
                    autoWidth
                    onClick={() => {
                      const cid = selectedCruise.cruiseId
                      setSelectedCruise(null)
                      navigate(`/ops/cruises/${cid}?section=review`)
                    }}
                  >
                    {`Rà soát bản ghi ngoại tuyến (${selectedCruise.openOfflineReviews})`}
                  </Button>
                )}
                {selectedCruise.status === 'IN_PROGRESS' && (
                  <Button
                    type="button"
                    tone="secondary"
                    autoWidth
                    onClick={() => {
                      const cid = selectedCruise.cruiseId
                      setSelectedCruise(null)
                      navigate('/ops/port-operations', { state: { selectedCruiseId: cid } })
                    }}
                  >
                    Nhật ký cập/rời cảng
                  </Button>
                )}
                <Button
                  type="button"
                  tone="primary"
                  autoWidth
                  disabled={Boolean(staleNotice)}
                  onClick={() => handleOpenStudio(selectedCruise.cruiseId)}
                >
                  Mở hồ sơ chuyến
                </Button>
              </div>
            </div>
          }
        >
          <div className={styles.drawerBody}>
            {detailLoading && <Loading label="Đang tải dữ liệu chi tiết và kiểm tra sẵn sàng…" />}

            {detailError && (
              <Notice tone="error" title="Chưa thể tải chi tiết đối chiếu">
                <p style={{ margin: '0 0 8px' }}>{detailError}</p>
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setDetailReloadTick(t => t + 1)}>
                  Tải lại chi tiết
                </Button>
              </Notice>
            )}

            {discrepancy?.hasDiscrepancy && (
              <Notice tone="warning" title="Cần kiểm tra lại — phát hiện chênh lệch với kiểm tra chi tiết">
                <p style={{ margin: '0 0 6px' }}>{discrepancy.summaryMessage}</p>
                <ul style={{ margin: '0 0 10px', paddingLeft: 18 }}>
                  {discrepancy.details.map((line, i) => <li key={i}>{line}</li>)}
                </ul>
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  onClick={() => {
                    setReloadTick(t => t + 1)
                    setDetailReloadTick(t => t + 1)
                  }}
                >
                  Tải lại cả tổng quan và chi tiết
                </Button>
              </Notice>
            )}

            {(detailData?.cruise?.status ?? selectedCruise.status) === 'APPROVED' && selectedCruise.saleControl === 'OPEN' && (detailData?.readiness?.saleState ?? selectedCruise.saleState) === 'OPEN' && !(detailData?.readiness?.transactionReady ?? selectedCruise.transactionReady) && (
              <Notice tone="error" title="Đã bật bán nhưng khách chưa thể đặt chỗ">
                {formatTransactionNotReadyReason(selectedCruise.transactionNotReadyReason)}
              </Notice>
            )}

            <h3 className={styles.drawerSectionTitle}>Thông tin chuyến và trạng thái bán</h3>
            <FactList
              items={[
                { term: 'Khởi hành (giờ VN)', value: formatVnDateTime(detailData?.cruise?.departureAt ?? selectedCruise.departureAt) },
                { term: 'Trở về (giờ VN)', value: formatVnDateTime(detailData?.cruise?.returnAt ?? selectedCruise.returnAt) },
                { term: 'Trạng thái kế hoạch', value: formatCruiseStatusLabel(detailData?.cruise?.status ?? selectedCruise.status) },
                { term: 'Điều khiển mở bán', value: formatSaleControlLabel(detailData?.cruise?.saleControl ?? selectedCruise.saleControl) },
                { term: 'Trạng thái khung bán', value: formatSaleStateLabel(detailData?.readiness?.saleState ?? selectedCruise.saleState) },
                {
                  term: 'Điều kiện mở bán (chi tiết)',
                  value: detailError && !detailData?.readiness ? 'Chưa đối chiếu được' : detailData?.readiness
                    ? (detailData.readiness.sellable ? 'Đạt điều kiện mở bán' : 'Chưa đạt điều kiện mở bán')
                    : (selectedCruise.sellable ? 'Sàng lọc tổng quan: Đạt (đang đối chiếu)' : 'Sàng lọc tổng quan: Chưa đạt'),
                },
                {
                  term: 'Khả năng nhận giao dịch đặt chỗ',
                  value: detailError && !detailData?.readiness ? 'Chưa đối chiếu được' : detailData?.readiness
                    ? (detailData.readiness.transactionReady ? 'Sẵn sàng nhận đặt chỗ' : 'Chưa thể nhận đặt chỗ')
                    : (selectedCruise.transactionReady ? 'Sàng lọc tổng quan: Sẵn sàng' : 'Chưa sẵn sàng'),
                },
                { term: 'Kiểm tra tàu', value: formatInspectionStatusLabel(selectedCruise.inspectionStatus) },
                { term: 'Bản ghi ngoại tuyến cần rà soát', value: String(selectedCruise.openOfflineReviews) },
              ]}
            />

            <h3 className={styles.drawerSectionTitle}>Tài khoản phụ trách (tên đăng nhập tham chiếu)</h3>
            <FactList
              items={[
                { term: 'Quản lý chuyến du thuyền', value: selectedCruise.planningOwnerName ?? 'Chưa ghi nhận' },
                { term: 'Quản lý hoạt động & dịch vụ', value: selectedCruise.asmName ?? (selectedCruise.hasAsm ? 'Đã phân công' : 'Chưa phân công') },
                { term: 'Quản lý nhân sự chuyến', value: selectedCruise.staffManagerName ?? (selectedCruise.hasStaffManager ? 'Đã phân công' : 'Chưa phân công') },
              ]}
            />

            {selectedCruise.blockerCategories.length > 0 && (
              <>
                <h3 className={styles.drawerSectionTitle}>Nhóm hạng mục cần hoàn thiện</h3>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {selectedCruise.blockerCategories.map(cat => (
                    <Badge key={cat} label={formatBlockerCategoryLabel(cat)} tone="warning" />
                  ))}
                </div>
              </>
            )}

            {detailData?.departureReadiness && (
              <>
                <h3 className={styles.drawerSectionTitle}>Điều kiện khởi hành</h3>
                <FactList
                  items={[
                    { term: 'Sẵn sàng khởi hành', value: detailData.departureReadiness.departureReady ? 'Đạt điều kiện' : 'Chưa đạt điều kiện' },
                    { term: 'Kiểm tra tàu (chi tiết)', value: formatInspectionStatusLabel(detailData.departureReadiness.inspectionStatus ?? selectedCruise.inspectionStatus) },
                    { term: 'Số vướng mắc khởi hành', value: `${detailData.departureReadiness.blockers.length} mục` },
                  ]}
                />
                {detailData.departureReadiness.blockers.length > 0 && (
                  <Notice tone="warning" title="Hạng mục chặn khởi hành">
                    <ul style={{ margin: 0, paddingLeft: 18 }}>
                      {detailData.departureReadiness.blockers.map((b, i) => (
                        <li key={i}>{b.message}</li>
                      ))}
                    </ul>
                  </Notice>
                )}
              </>
            )}

            {detailData?.timeline && (() => {
              const activeWarnings = detailData.timeline.affectedActivities.filter(isActiveActivityImpactWarning)
              return (
                <>
                  <h3 className={styles.drawerSectionTitle}>Nhật trình vận hành thực tế (Kế hoạch · Dự kiến · Thực tế)</h3>
                  {activeWarnings.length > 0 && (
                    <Notice tone="warning" title={`Có ${activeWarnings.length} cảnh báo ảnh hưởng hoạt động`}>
                      {activeWarnings.map(w => `${w.offeringName}: ${w.impactReason}`).join(' · ')}
                    </Notice>
                  )}
                  <div className={styles.timelineList} style={{ padding: '4px 0' }}>
                    {detailData.timeline.stops.map(stop => {
                      const effectiveArrival = stop.actualArrivalAt ?? stop.estimatedArrivalAt ?? stop.plannedArrivalAt
                      const delay = stop.actualDelayMinutes ?? stop.estimatedDelayMinutes
                      return (
                        <div key={stop.stopId} className={styles.timelineStop}>
                          <div className={styles.timelineTime}>
                            {formatVnShortDateTime(effectiveArrival)}
                          </div>
                          <div
                            className={`${styles.timelineDot} ${stop.actualArrivalAt ? styles.timelineDotDone : delay && delay > 0 ? styles.timelineDotWarn : ''}`.trim()}
                          />
                          <div className={styles.timelineContent}>
                            <strong>{stop.portName ?? stop.portCode}</strong>
                            <span className={styles.tableCellSub}>
                              Kế hoạch: {formatVnShortDateTime(stop.plannedArrivalAt)} – {formatVnShortDateTime(stop.plannedDepartureAt)}
                            </span>
                            {(stop.estimatedArrivalAt || stop.estimatedDepartureAt) && (
                              <span className={styles.tableCellSub}>
                                Dự kiến: {formatVnShortDateTime(stop.estimatedArrivalAt)} – {formatVnShortDateTime(stop.estimatedDepartureAt)}
                              </span>
                            )}
                            {(stop.actualArrivalAt || stop.actualDepartureAt) && (
                              <span className={styles.tableCellSub}>
                                Thực tế: đến {formatVnShortDateTime(stop.actualArrivalAt)}
                                {stop.actualDepartureAt ? ` · rời ${formatVnShortDateTime(stop.actualDepartureAt)}` : ''}
                              </span>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </>
              )
            })()}

            <Notice tone="info" title="Quy trình phê duyệt và mở bán">
              Mọi thao tác phê duyệt, trả lại hồ sơ hoặc mở/tạm dừng/đóng bán được thực hiện đầy đủ trong hồ sơ chuyến để đảm bảo đúng kiểm soát phiên bản, lý do trả lại và nguyên tắc người gửi khác người duyệt.
            </Notice>
          </div>
        </Modal>
      )}
    </div>
  )
}
