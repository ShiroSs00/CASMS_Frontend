import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import {
  Badge,
  Button,
  Empty,
  Field,
  Loading,
  Modal,
  Notice,
  PageHeader,
  Panel,
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  CRUISE_STATUS_LABELS,
  SALE_STATE_LABELS,
  formatCountryLabel,
  formatVnDateTime,
  getCruiseDepartureReadiness,
  getCruiseDetail,
  getCruiseItinerary,
  getCruiseReadiness,
  listCruiseAssignments,
  listCruiseCosts,
  listCruiseOfferings,
  listCruisePackages,
  listCruiseRegulations,
  listCruiseReviewHistory,
  listCruiseWindows,
  listRouteLegs,
  listShoreConfirmations,
  listWeatherReferences,
  listWeatherReviews,
  patchCruiseDraft,
  previewShipReplacement,
  reconcileCruiseCabins,
  replaceCruiseShip,
  type CabinReconcileResult,
  type CruiseCostView,
  type CruiseDetail,
  type CruiseItineraryView,
  type CruiseManagerView,
  type CruiseOfferingView,
  type CruiseReadiness,
  type CruiseRegulationView,
  type CruiseReviewEventView,
  type DepartureReadinessView,
  type OfferingWindowView,
  type RouteLegView,
  type ServicePackageView,
  type ShipReplacementPreview,
  type ShoreTripConfirmationView,
  type WeatherReferenceView,
  type WeatherReviewView,
} from './planning-api'
import type { PlanningPortOption } from './RouteLegsPage'
import { StudioItineraryTab } from './StudioItineraryTab'
import {
  StudioResourcesTab,
  type EligibleCrewTeamOption,
  type OpsManagerPickerRenderer,
  type PlanningCandidatePickerRenderer,
  type ShoreOfferingCandidateOption,
} from './StudioResourcesTab'
import { StudioCommercialTab } from './StudioCommercialTab'
import { StudioReviewTab, type StudioSectionKey, type StudioSyncPendingState } from './StudioReviewTab'
import styles from './PlanningWorkspace.module.css'

export type StudioContextualNavDescriptor = {
  backTo: string
  backLabel: string
  title: string
  subtitle?: string
  activeKey: string
  groups: readonly {
    title: string
    items: readonly { key: string; label: string; badge?: string }[]
  }[]
  onSelect: (key: string) => void
}

const VALID_SECTIONS: readonly StudioSectionKey[] = [
  'overview',
  'ship-time',
  'itinerary',
  'resources',
  'program',
  'packages',
  'pricing-economics',
  'review',
]

function parseSection(raw: string | null, fallback: StudioSectionKey): StudioSectionKey {
  if (raw && (VALID_SECTIONS as readonly string[]).includes(raw)) {
    return raw as StudioSectionKey
  }
  return fallback
}

function isoToDatetimeLocalVn(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d)
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`
}

function settledErrorMessage(reason: unknown, fallback: string): string | null {
  if (reason instanceof CleanCoreApiError && reason.kind === 'abort') return null
  if (reason instanceof CleanCoreApiError) return reason.message
  return fallback
}

export function CruiseStudioPage({
  actorMode,
  actorUserId = null,
  loadPorts,
  loadShips,
  loadCrewTeamOptions,
  loadShoreOfferingCandidates,
  renderAsmPicker,
  renderOpsManagerPicker,
  onContextualNavChange,
}: {
  actorMode: 'cm' | 'asm' | 'ops'
  actorUserId?: string | null
  loadPorts: (signal?: AbortSignal) => Promise<readonly PlanningPortOption[]>
  loadShips?: (signal?: AbortSignal) => Promise<readonly { id: string; code: string; name: string }[]>
  loadCrewTeamOptions?: (signal?: AbortSignal) => Promise<readonly EligibleCrewTeamOption[]>
  loadShoreOfferingCandidates?: (signal?: AbortSignal) => Promise<readonly ShoreOfferingCandidateOption[]>
  renderAsmPicker?: PlanningCandidatePickerRenderer
  renderOpsManagerPicker?: OpsManagerPickerRenderer
  onContextualNavChange?: (nav: StudioContextualNavDescriptor | null) => void
}) {
  const { cruiseId } = useParams<{ cruiseId: string }>()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const basePath = actorMode === 'cm' ? '/cm/cruises' : actorMode === 'asm' ? '/asm/cruises' : '/ops/cruises'
  const listLabel =
    actorMode === 'cm'
      ? 'Chuyến du thuyền'
      : actorMode === 'asm'
        ? 'Chuyến được phân công'
        : 'Phê duyệt kế hoạch'

  const defaultSection: StudioSectionKey = actorMode === 'ops' ? 'review' : actorMode === 'asm' ? 'program' : 'itinerary'
  const section = parseSection(searchParams.get('section'), defaultSection)
  const programStopId = searchParams.get('stopId')

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [syncPending, setSyncPending] = useState<StudioSyncPendingState | null>(null)
  const [retryingSync, setRetryingSync] = useState(false)
  const [settledContextKey, setSettledContextKey] = useState<string>('')
  const loadSeqRef = useRef(0)
  const studioAbortRef = useRef<AbortController | null>(null)
  const actorKey = `${actorMode}:${actorUserId ?? ''}`
  const expectedContextKey = `${cruiseId ?? ''}|${actorKey}`
  const activeSyncPending =
    syncPending && syncPending.cruiseId === cruiseId && syncPending.actorKey === actorKey
      ? syncPending
      : null

  const [cruiseState, setCruise] = useState<CruiseDetail | null>(null)
  const [itinerary, setItinerary] = useState<CruiseItineraryView | null>(null)
  const [assignments, setAssignments] = useState<readonly CruiseManagerView[]>([])
  const [offerings, setOfferings] = useState<readonly CruiseOfferingView[]>([])
  const [windows, setWindows] = useState<readonly OfferingWindowView[]>([])
  const [packages, setPackages] = useState<readonly ServicePackageView[]>([])
  const [costs, setCosts] = useState<readonly CruiseCostView[]>([])
  const [readiness, setReadiness] = useState<CruiseReadiness | null>(null)
  const [departureReadiness, setDepartureReadiness] = useState<DepartureReadinessView | null>(null)
  const [reviewHistory, setReviewHistory] = useState<readonly CruiseReviewEventView[]>([])
  const [weatherRefs, setWeatherRefs] = useState<readonly WeatherReferenceView[]>([])
  const [weatherReviews, setWeatherReviews] = useState<readonly WeatherReviewView[]>([])
  const [weatherError, setWeatherError] = useState<string | null>(null)
  const [ports, setPorts] = useState<readonly PlanningPortOption[]>([])
  const [ships, setShips] = useState<readonly { id: string; code: string; name: string }[]>([])
  const [routeLegs, setRouteLegs] = useState<readonly RouteLegView[]>([])
  const [crewTeamOptions, setCrewTeamOptions] = useState<readonly EligibleCrewTeamOption[]>([])
  const [shoreOfferingCandidates, setShoreOfferingCandidates] = useState<readonly ShoreOfferingCandidateOption[]>([])
  const [shoreConfirmations, setShoreConfirmations] = useState<readonly ShoreTripConfirmationView[]>([])
  const [regulations, setRegulations] = useState<readonly CruiseRegulationView[]>([])

  // Batch 01C: Section-scoped error states (never mask API failures as empty / 0 blockers)
  const [sectionErrors, setSectionErrors] = useState<{
    itinerary: string | null
    program: string | null
    readiness: string | null
    regulations: string | null
  }>({ itinerary: null, program: null, readiness: null, regulations: null })

  // Batch 02E: Draft cruise editing modal
  const [draftEditOpen, setDraftEditOpen] = useState(false)
  const [draftTitle, setDraftTitle] = useState('')
  const [draftScopeCountry, setDraftScopeCountry] = useState('VN')
  const [draftMaxPax, setDraftMaxPax] = useState('')
  const [draftSaleOpen, setDraftSaleOpen] = useState('')
  const [draftSaleClose, setDraftSaleClose] = useState('')
  const [draftBusy, setDraftBusy] = useState(false)
  const [draftError, setDraftError] = useState<string | null>(null)

  // Batch 02F: Ship replacement & cabin reconciliation state
  const [replaceOpen, setReplaceOpen] = useState(false)
  const [candidateShipId, setCandidateShipId] = useState('')
  const [replacePreview, setReplacePreview] = useState<ShipReplacementPreview | null>(null)
  const [replacePreviewRevision, setReplacePreviewRevision] = useState<number | null>(null)
  const [confirmInvalidate, setConfirmInvalidate] = useState(false)
  const [replaceBusy, setReplaceBusy] = useState(false)
  const [replaceError, setReplaceError] = useState<string | null>(null)
  const [reconcileResult, setReconcileResult] = useState<CabinReconcileResult | null>(null)
  const [reconcileBusy, setReconcileBusy] = useState(false)

  function selectSection(next: StudioSectionKey, stopId?: string) {
    const nextParams = new URLSearchParams(searchParams)
    nextParams.set('section', next)
    if (stopId) nextParams.set('stopId', stopId)
    else if (next !== 'program') nextParams.delete('stopId')
    setSearchParams(nextParams)
  }

  const reloadStudio = useCallback(async (opts?: { successMessage?: string; throwOnFailure?: boolean }): Promise<CruiseDetail | null> => {
    if (!cruiseId) return null
    studioAbortRef.current?.abort()
    const controller = new AbortController()
    studioAbortRef.current = controller
    const signal = controller.signal
    const seq = ++loadSeqRef.current
    const reqContextKey = `${cruiseId}|${actorKey}`
    try {
      const detail = await getCruiseDetail({ cruiseId, signal })
      if (signal.aborted || seq !== loadSeqRef.current) return null
      const settled = await Promise.allSettled([
        getCruiseItinerary({ cruiseId, signal }),
        listCruiseAssignments({ cruiseId, signal }),
        listCruiseOfferings({ cruiseId, signal }),
        listCruiseWindows({ cruiseId, signal }),
        listCruisePackages({ cruiseId, signal }),
        listCruiseCosts({ cruiseId, signal }),
        getCruiseReadiness({ cruiseId, signal }),
        listCruiseReviewHistory({ cruiseId, signal }),
        listWeatherReferences({ cruiseId, signal }),
        listWeatherReviews({ cruiseId, signal }),
        loadPorts(signal),
        listRouteLegs({ status: 'CONFIRMED', signal }),
        loadCrewTeamOptions ? loadCrewTeamOptions(signal) : Promise.resolve([] as readonly EligibleCrewTeamOption[]),
        listShoreConfirmations({ cruiseId, signal }),
        listCruiseRegulations({ cruiseId, signal }),
        loadShips ? loadShips(signal) : Promise.resolve([] as readonly { id: string; code: string; name: string }[]),
        loadShoreOfferingCandidates
          ? loadShoreOfferingCandidates(signal)
          : Promise.resolve([] as readonly ShoreOfferingCandidateOption[]),
        getCruiseDepartureReadiness({ cruiseId, signal }).catch(() => null),
      ])
      if (signal.aborted || seq !== loadSeqRef.current) return null
      const [
        itinRes,
        asgnRes,
        offsRes,
        winsRes,
        pkgsRes,
        costsRes,
        readyRes,
        histRes,
        wxRefsRes,
        wxRevsRes,
        portsRes,
        legsRes,
        teamsRes,
        shoreConfRes,
        regsRes,
        shipsRes,
        shoreCandRes,
        depReadyRes,
      ] = settled

      setCruise(detail)
      setItinerary(itinRes.status === 'fulfilled' ? itinRes.value : null)
      setAssignments(asgnRes.status === 'fulfilled' ? asgnRes.value : [])
      setOfferings(offsRes.status === 'fulfilled' ? offsRes.value : [])
      setWindows(winsRes.status === 'fulfilled' ? winsRes.value : [])
      setPackages(pkgsRes.status === 'fulfilled' && pkgsRes.value.length > 0 ? pkgsRes.value : detail.packages)
      setCosts(costsRes.status === 'fulfilled' ? costsRes.value : [])
      setReadiness(readyRes.status === 'fulfilled' ? readyRes.value : null)
      setDepartureReadiness(depReadyRes.status === 'fulfilled' ? depReadyRes.value : null)
      setReviewHistory(histRes.status === 'fulfilled' ? histRes.value : [])
      setWeatherRefs(wxRefsRes.status === 'fulfilled' ? wxRefsRes.value : [])
      setWeatherReviews(wxRevsRes.status === 'fulfilled' ? wxRevsRes.value : [])
      setWeatherError(
        wxRefsRes.status === 'rejected'
          ? settledErrorMessage(wxRefsRes.reason, 'Không thể tải dữ liệu tham chiếu thời tiết.')
          : wxRevsRes.status === 'rejected'
            ? settledErrorMessage(wxRevsRes.reason, 'Không thể tải lịch sử đánh giá thời tiết.')
            : null,
      )
      setPorts(portsRes.status === 'fulfilled' ? portsRes.value : [])
      setRouteLegs(legsRes.status === 'fulfilled' ? legsRes.value : [])
      setCrewTeamOptions(teamsRes.status === 'fulfilled' ? teamsRes.value : [])
      setShoreConfirmations(shoreConfRes.status === 'fulfilled' ? shoreConfRes.value : [])
      setRegulations(regsRes.status === 'fulfilled' ? regsRes.value : [])
      setShips(shipsRes.status === 'fulfilled' ? shipsRes.value : [])
      setShoreOfferingCandidates(shoreCandRes.status === 'fulfilled' ? shoreCandRes.value : [])

      const progErr =
        offsRes.status === 'rejected'
          ? settledErrorMessage(offsRes.reason, 'Không thể tải danh sách dịch vụ & hoạt động.')
          : winsRes.status === 'rejected'
            ? settledErrorMessage(winsRes.reason, 'Không thể tải danh sách khung giờ phục vụ.')
            : null

      setSectionErrors({
        itinerary: itinRes.status === 'rejected' ? settledErrorMessage(itinRes.reason, 'Không thể tải dữ liệu hải trình.') : null,
        program: progErr,
        readiness: readyRes.status === 'rejected' ? settledErrorMessage(readyRes.reason, 'Không thể tải trạng thái rà soát kế hoạch.') : null,
        regulations: regsRes.status === 'rejected' ? settledErrorMessage(regsRes.reason, 'Không thể tải quy định áp dụng.') : null,
      })
      setSettledContextKey(reqContextKey)
      setSyncPending(prev => (prev && prev.cruiseId === cruiseId && prev.actorKey === actorKey ? null : prev))
      setError(null)
      if (opts?.successMessage !== undefined) {
        setFeedback(opts.successMessage)
      }
      setLoading(false)
      return detail
    } catch (err) {
      if (signal.aborted || seq !== loadSeqRef.current) return null
      if (err instanceof CleanCoreApiError && err.kind === 'abort') return null
      if (err instanceof CleanCoreApiError && err.status === 403) {
        setCruise(null)
        setItinerary(null)
        setAssignments([])
        setReadiness(null)
        setDepartureReadiness(null)
        setFeedback(null)
        setSyncPending(null)
        setSettledContextKey(reqContextKey)
      }
      setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải hồ sơ kế hoạch chuyến du thuyền.')
      setLoading(false)
      if (opts?.throwOnFailure) throw err
      return null
    }
  }, [cruiseId, actorKey, loadPorts, loadShips, loadCrewTeamOptions, loadShoreOfferingCandidates])

  useEffect(() => {
    if (!cruiseId) return
    let cancelled = false
    queueMicrotask(() => {
      if (!cancelled) void reloadStudio()
    })
    return () => {
      cancelled = true
      studioAbortRef.current?.abort()
    }
  }, [cruiseId, reloadStudio])

  // Sub-prompt A: Register 8-section contextual sidebar inside single CleanCoreShell sidebar
  useEffect(() => {
    if (!onContextualNavChange) return
    if (!cruiseState) {
      onContextualNavChange(null)
      return
    }
    const stopCount = itinerary?.stops.length ?? cruiseState.ports.length
    const blockerCount = readiness?.blockers.length ?? 0
    onContextualNavChange({
      backTo: basePath,
      backLabel: listLabel,
      title: cruiseState.title,
      subtitle: `${cruiseState.code} · ${CRUISE_STATUS_LABELS[cruiseState.status]}`,
      activeKey: section,
      groups: [
        {
          title: 'Hồ sơ chuyến',
          items: [
            { key: 'overview', label: 'Tổng quan' },
            { key: 'ship-time', label: 'Tàu và thời gian' },
            { key: 'itinerary', label: 'Hải trình', badge: String(stopCount) },
          ],
        },
        {
          title: 'Nguồn lực & sản phẩm',
          items: [
            { key: 'resources', label: 'Nguồn lực', badge: String(cruiseState.teams.length) },
            { key: 'program', label: 'Chương trình', badge: String(offerings.length) },
            { key: 'packages', label: 'Gói nghỉ dưỡng', badge: String(packages.length) },
            { key: 'pricing-economics', label: 'Giá và dự toán' },
          ],
        },
        {
          title: 'Phê duyệt',
          items: [
            { key: 'review', label: 'Rà soát kế hoạch', badge: blockerCount > 0 ? String(blockerCount) : undefined },
          ],
        },
      ],
      onSelect: key => {
        const next = parseSection(key, defaultSection)
        const nextParams = new URLSearchParams(searchParams)
        nextParams.set('section', next)
        if (next !== 'program') nextParams.delete('stopId')
        setSearchParams(nextParams)
      },
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cruiseState, itinerary?.stops.length, offerings.length, packages.length, readiness?.blockers.length, section, basePath, listLabel, onContextualNavChange])

  useEffect(() => {
    return () => {
      onContextualNavChange?.(null)
    }
  }, [onContextualNavChange])

  async function handleMutated(message: string) {
    setFeedback(null)
    await reloadStudio({ successMessage: message, throwOnFailure: true })
  }

  const handleMarkSyncPending = useCallback((kind: 'write-unverified' | 'timeout-unknown', message: string) => {
    if (!cruiseId) return
    setFeedback(null)
    setError(null)
    setSyncPending({ cruiseId, actorKey, kind, message })
  }, [cruiseId, actorKey])

  const handleRetrySync = useCallback(async () => {
    if (retryingSync) return
    setRetryingSync(true)
    try {
      await reloadStudio({ successMessage: 'Đã đồng bộ lại dữ liệu mới nhất từ máy chủ.' })
    } finally {
      setRetryingSync(false)
    }
  }, [retryingSync, reloadStudio])

  const cruise =
    cruiseState && cruiseState.id === cruiseId && settledContextKey === expectedContextKey ? cruiseState : null

  if ((loading || settledContextKey !== expectedContextKey) && !cruise) {
    return (
      <div className={styles.stack}>
        <PageHeader title="Không gian lập kế hoạch chuyến" breadcrumbItems={[{ label: listLabel, to: basePath }]} />
        <Panel><Loading label="Đang tải hồ sơ chuyến du thuyền…" /></Panel>
      </div>
    )
  }

  if (!cruise) {
    return (
      <div className={styles.stack}>
        <PageHeader title="Không tìm thấy chuyến du thuyền" breadcrumbItems={[{ label: listLabel, to: basePath }]} />
        {error && <Notice tone="error" title="Không thể mở hồ sơ">{error}</Notice>}
        <Panel>
          <Empty title="Hồ sơ chuyến không tồn tại hoặc nằm ngoài phạm vi phân công">
            <div style={{ marginTop: 12 }}>
              <Button type="button" tone="secondary" autoWidth onClick={() => navigate(basePath)}>
                Quay lại danh sách
              </Button>
            </div>
          </Empty>
        </Panel>
      </div>
    )
  }

  const activeCruise = cruise
  const previewIsCurrent =
    Boolean(replacePreview)
    && replacePreview?.candidateShipId === candidateShipId
    && replacePreviewRevision === cruise.revision
  const needsInvalidateConfirm =
    previewIsCurrent
    && Boolean(replacePreview)
    && ((replacePreview?.invalidatedOfferingIds.length ?? 0) > 0 || (replacePreview?.invalidatedWindowIds.length ?? 0) > 0)
  const canConfirmReplace =
    previewIsCurrent
    && Boolean(replacePreview)
    && Boolean(replacePreview?.shipAvailable)
    && (replacePreview?.blockers.length ?? 0) === 0
    && (!needsInvalidateConfirm || confirmInvalidate)
  const isDraft = activeCruise.status === 'DRAFT'
  const syncLocked = Boolean(activeSyncPending)
  const canEditItineraryAndTeams = actorMode === 'cm' && isDraft && !syncLocked
  const canEditCommercial = (actorMode === 'cm' || actorMode === 'asm') && isDraft && !syncLocked

  const sectionLabels: Record<StudioSectionKey, string> = {
    overview: 'Tổng quan chuyến du thuyền',
    'ship-time': 'Tàu và thời gian khai thác',
    itinerary: 'Hải trình & điểm dừng',
    resources: 'Nguồn lực & thời tiết',
    program: 'Chương trình dịch vụ & hoạt động',
    packages: 'Gói nghỉ dưỡng',
    'pricing-economics': 'Bảng giá & dự toán hiệu quả',
    review: 'Rà soát & phê duyệt kế hoạch',
  }

  return (
    <div className={styles.stack}>
      <PageHeader
        title={sectionLabels[section]}
        breadcrumbItems={[
          { label: `Quay lại ${listLabel}`, to: basePath },
        ]}
        meta={
          <div className={styles.actionRow}>
            {activeSyncPending ? (
              <Badge label="Đang chờ đồng bộ" tone="warning" />
            ) : (
              <>
                <Badge
                  label={CRUISE_STATUS_LABELS[activeCruise.status]}
                  tone={activeCruise.status === 'APPROVED' ? 'success' : activeCruise.status === 'PENDING_APPROVAL' ? 'warning' : 'neutral'}
                />
                <Badge label={SALE_STATE_LABELS[activeCruise.saleState]} tone={activeCruise.saleState === 'OPEN' ? 'success' : 'neutral'} />
              </>
            )}
          </div>
        }
      />

      {/* Compact Studio Meta Bar (full cruise identity inside page content, revision as subtle metadata) */}
      <div className={styles.studioMetaBar}>
        <div className={styles.studioMetaGroup}>
          <span><strong>Chuyến:</strong> {activeCruise.code} · {activeCruise.title}</span>
          <span><strong>Khởi hành:</strong> {formatVnDateTime(activeCruise.departureAt)} → {formatVnDateTime(activeCruise.returnAt)}</span>
          <span><strong>Sức chứa khai thác:</strong> {activeCruise.effectiveMaxPassengers || activeCruise.maxPassengers} khách</span>
          {readiness ? (
            <span>
              <strong>Rà soát:</strong>{' '}
              {readiness.blockers.length === 0 ? 'Không còn điểm chặn' : `${readiness.blockers.length} điểm chặn`}
            </span>
          ) : sectionErrors.readiness ? (
            <span><strong>Rà soát:</strong> Chưa tải được</span>
          ) : null}
        </div>
        <span className={styles.studioMetaRevision}>Bản đồng bộ #{activeCruise.revision}</span>
      </div>

      {activeSyncPending && (
        <Notice
          tone="warning"
          title={
            activeSyncPending.kind === 'timeout-unknown'
              ? 'Chưa xác nhận được kết quả từ máy chủ'
              : 'Đã ghi nhận lệnh nhưng chưa đồng bộ lại hồ sơ'
          }
        >
          <div>{activeSyncPending.message}</div>
          <div style={{ marginTop: 8 }}>
            <Button
              type="button"
              tone="secondary"
              size="compact"
              autoWidth
              busy={retryingSync}
              onClick={() => void handleRetrySync()}
            >
              Thử lại đồng bộ
            </Button>
          </div>
        </Notice>
      )}

      {!activeSyncPending && activeCruise.latestReviewEvent?.decision === 'REJECTED' && activeCruise.latestReviewEvent.reason && activeCruise.status === 'DRAFT' && section !== 'review' && (
        <Notice tone="warning" title="Kế hoạch vừa được Quản lý vận hành trả lại để chỉnh sửa">
          Lý do: {activeCruise.latestReviewEvent.reason}
        </Notice>
      )}

      {!activeSyncPending && feedback && <Notice tone="success" title="Đã cập nhật">{feedback}</Notice>}
      {!activeSyncPending && error && <Notice tone="error" title="Có lỗi xảy ra">{error}</Notice>}

      {section === 'overview' && (
        <Panel title="Tổng quan hồ sơ chuyến du thuyền">
          <div className={styles.stack}>
            <div className={styles.kpiGrid}>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Hải trình</span>
                <span className={styles.kpiValue}>{itinerary?.stops.length ?? cruise.ports.length} điểm dừng</span>
                <Button type="button" tone="text" size="compact" autoWidth onClick={() => selectSection('itinerary')}>Mở hải trình →</Button>
              </div>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Chương trình dịch vụ</span>
                <span className={styles.kpiValue}>{offerings.length} dịch vụ · {windows.length} khung giờ</span>
                <Button type="button" tone="text" size="compact" autoWidth onClick={() => selectSection('program')}>Mở chương trình →</Button>
              </div>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Gói nghỉ dưỡng</span>
                <span className={styles.kpiValue}>{packages.length} gói</span>
                <Button type="button" tone="text" size="compact" autoWidth onClick={() => selectSection('packages')}>Mở gói nghỉ dưỡng →</Button>
              </div>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Rà soát & phê duyệt</span>
                <span className={styles.kpiValue}>
                  {readiness
                    ? (readiness.blockers.length === 0 ? 'Đạt điều kiện' : `${readiness.blockers.length} điểm chặn`)
                    : sectionErrors.readiness
                      ? 'Chưa tải được'
                      : 'Đang kiểm tra…'}
                </span>
                <Button type="button" tone="text" size="compact" autoWidth onClick={() => selectSection('review')}>Mở rà soát →</Button>
              </div>
            </div>
            {regulations.length > 0 && (
              <div className={styles.stack} style={{ gap: 6 }}>
                <strong>Quy định áp dụng cho chuyến ({regulations.length})</strong>
                {regulations.map(reg => (
                  <div key={reg.regulationId} className={styles.readinessCard}>
                    <div className={styles.cardHeaderRow}>
                      <strong>{reg.title}</strong>
                      <Badge label={`${reg.code} · v${reg.version}`} tone="neutral" />
                    </div>
                    <p className={styles.metaText} style={{ margin: '4px 0 0' }}>{reg.body}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Panel>
      )}

      {section === 'ship-time' && (
        <Panel
          title="Tàu vận hành & thông tin bản nháp"
          actions={
            canEditItineraryAndTeams ? (
              <div className={styles.actionRow}>
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  onClick={() => {
                    setDraftTitle(cruise.title)
                    setDraftScopeCountry(cruise.scopeCountry || 'VN')
                    setDraftMaxPax(String(cruise.maxPassengers))
                    setDraftSaleOpen(isoToDatetimeLocalVn(cruise.saleOpenAt))
                    setDraftSaleClose(isoToDatetimeLocalVn(cruise.saleCloseAt))
                    setDraftError(null)
                    setDraftEditOpen(true)
                  }}
                >
                  Chỉnh sửa bản nháp
                </Button>
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  onClick={() => {
                    const otherShip = ships.find(s => s.id !== cruise.shipId)
                    setCandidateShipId(otherShip?.id ?? '')
                    setReplacePreview(null)
                    setReplacePreviewRevision(null)
                    setConfirmInvalidate(false)
                    setReplaceError(null)
                    setReplaceOpen(true)
                  }}
                >
                  Thay tàu
                </Button>
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  busy={reconcileBusy}
                  onClick={async () => {
                    if (reconcileBusy) return
                    setReconcileBusy(true)
                    setError(null)
                    try {
                      const { result } = await reconcileCruiseCabins({ cruiseId: cruise.id, revision: cruise.revision })
                      setFeedback(null)
                      setReconcileResult(result)
                      await reloadStudio()
                    } catch (err) {
                      setError(err instanceof CleanCoreApiError ? err.message : 'Không thể đối soát quỹ phòng của chuyến.')
                    } finally {
                      setReconcileBusy(false)
                    }
                  }}
                >
                  Đối soát quỹ phòng
                </Button>
              </div>
            ) : undefined
          }
        >
          <div className={styles.stack}>
            {reconcileResult && (
              <div className={styles.readinessCard} role="status" aria-live="polite">
                <div className={styles.cardHeaderRow}>
                  <strong>Kết quả đối soát quỹ phòng mới nhất</strong>
                  <Badge label="Đã đồng bộ" tone="success" />
                </div>
                <div className={styles.kpiGrid} style={{ marginTop: 8 }}>
                  <div className={styles.kpiCard}>
                    <span className={styles.kpiLabel}>Số phòng trước → sau</span>
                    <span className={styles.kpiValue}>
                      {reconcileResult.beforeCabinCount} → {reconcileResult.afterCabinCount} phòng
                    </span>
                    <span className={styles.metaText}>
                      Thêm {reconcileResult.addedCount} · Gỡ {reconcileResult.removedCount}
                    </span>
                  </div>
                  <div className={styles.kpiCard}>
                    <span className={styles.kpiLabel}>Sức chứa khả dụng của phòng</span>
                    <span className={styles.kpiValue}>{reconcileResult.usableCabinCapacity} khách</span>
                    <span className={styles.metaText}>Tổng sức chứa các phòng đang khả dụng</span>
                  </div>
                  <div className={styles.kpiCard}>
                    <span className={styles.kpiLabel}>Trần khai thác hiệu lực</span>
                    <span className={styles.kpiValue}>{reconcileResult.effectiveMaxPassengers} khách</span>
                    <span className={styles.metaText}>Giới hạn khách do Quản lý chuyến đặt: {cruise.maxPassengers} khách</span>
                  </div>
                </div>
              </div>
            )}
            <div className={styles.kpiGrid}>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Mã & tên chuyến</span>
                <span className={styles.kpiValue}>{cruise.code} · {cruise.title}</span>
              </div>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Thời gian mở → đóng bán</span>
                <span className={styles.kpiValue}>
                  {formatVnDateTime(cruise.saleOpenAt)} → {formatVnDateTime(cruise.saleCloseAt)}
                </span>
              </div>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Phạm vi quốc gia</span>
                <span className={styles.kpiValue}>{formatCountryLabel(cruise.scopeCountry)}</span>
              </div>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Trạng thái bản chụp duyệt</span>
                <span className={styles.kpiValue}>{cruise.approvedAt ? `Đã khóa lúc ${formatVnDateTime(cruise.approvedAt)}` : 'Chưa phê duyệt'}</span>
              </div>
            </div>
            <p className={styles.metaText} style={{ margin: 0 }}>
              Chỉnh sửa bản nháp chỉ áp dụng cho tiêu đề, phạm vi, sức chứa tối đa và khung giờ mở bán khi hồ sơ ở trạng thái Bản nháp. Đổi tàu sử dụng quy trình Thay tàu có xem trước ảnh hưởng; đối soát quỹ phòng chỉ chạy khi người dùng chủ động yêu cầu.
            </p>
          </div>
        </Panel>
      )}

      {section === 'itinerary' && (
        <StudioItineraryTab
          cruise={cruise}
          itinerary={itinerary}
          windows={windows}
          ports={ports}
          routeLegs={routeLegs}
          canEdit={canEditItineraryAndTeams}
          canPlanActivities={canEditCommercial}
          onPlanStopActivities={stopId => selectSection('program', stopId)}
          onMutated={handleMutated}
        />
      )}

      {(section === 'resources' || section === 'program') && (
        <StudioResourcesTab
          mode={section}
          actorMode={actorMode}
          initialStopId={programStopId}
          cruise={cruise}
          itinerary={itinerary}
          assignments={assignments}
          offerings={offerings}
          windows={windows}
          shoreConfirmations={shoreConfirmations}
          weatherRefs={weatherRefs}
          weatherReviews={weatherReviews}
          weatherError={weatherError}
          crewTeamOptions={crewTeamOptions}
          shoreOfferingCandidates={shoreOfferingCandidates}
          canEditTeamsAndAssign={canEditItineraryAndTeams}
          canEditCommercial={canEditCommercial}
          programError={sectionErrors.program}
          onReloadSection={() => { void reloadStudio() }}
          renderAsmPicker={renderAsmPicker}
          renderOpsManagerPicker={renderOpsManagerPicker}
          onMutated={handleMutated}
        />
      )}

      {(section === 'packages' || section === 'pricing-economics') && (
        <StudioCommercialTab
          mode={section}
          cruise={activeCruise}
          offerings={offerings}
          packages={packages}
          costs={costs}
          canEditPackages={canEditCommercial}
          canEditPricingAndCosts={canEditItineraryAndTeams}
          onReloadDetail={() => reloadStudio()}
          onMutated={handleMutated}
        />
      )}

      {section === 'review' && (
        <StudioReviewTab
          cruise={activeCruise}
          readiness={readiness}
          readinessError={sectionErrors.readiness}
          departureReadiness={departureReadiness}
          regulations={regulations}
          regulationsError={sectionErrors.regulations}
          reviewHistory={reviewHistory}
          actorMode={actorMode}
          actorUserId={actorUserId}
          syncPending={activeSyncPending}
          retryingSync={retryingSync}
          onMarkSyncPending={handleMarkSyncPending}
          onRetrySync={handleRetrySync}
          onReload={() => { void reloadStudio() }}
          onNavigateSection={next => selectSection(next)}
          onMutated={handleMutated}
        />
      )}

      {/* Batch 02E: Draft Cruise Editing Modal (PATCH /api/cruises/{id} with mandatory If-Match) */}
      {draftEditOpen && (
        <Modal
          title="Chỉnh sửa thông tin bản nháp chuyến"
          onClose={() => { if (!draftBusy) setDraftEditOpen(false) }}
          busy={draftBusy}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={draftBusy} onClick={() => setDraftEditOpen(false)}>Hủy</Button>
              <Button type="submit" form="cc-draft-edit-form" tone="primary" autoWidth busy={draftBusy}>Lưu thay đổi</Button>
            </div>
          }
        >
          <form
            id="cc-draft-edit-form"
            className={styles.formStack}
            noValidate
            onSubmit={async (e: FormEvent) => {
              e.preventDefault()
              if (draftBusy) return
              if (!draftTitle.trim()) {
                setDraftError('Vui lòng nhập tên chuyến du thuyền.')
                return
              }
              const maxPaxNum = Number(draftMaxPax)
              if (!Number.isInteger(maxPaxNum) || maxPaxNum < 1) {
                setDraftError('Sức chứa tối đa phải là số nguyên dương.')
                return
              }
              setDraftBusy(true)
              setDraftError(null)
              try {
                await patchCruiseDraft({
                  cruiseId: cruise.id,
                  revision: cruise.revision,
                  body: {
                    title: draftTitle.trim(),
                    scopeCountry: draftScopeCountry,
                    maxPassengers: maxPaxNum,
                    ...(draftSaleOpen ? { saleOpenAt: new Date(draftSaleOpen).toISOString() } : {}),
                    ...(draftSaleClose ? { saleCloseAt: new Date(draftSaleClose).toISOString() } : {}),
                  },
                })
                setDraftEditOpen(false)
                await handleMutated('Đã cập nhật thông tin bản nháp chuyến.')
              } catch (err) {
                setDraftError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật thông tin bản nháp.')
              } finally {
                setDraftBusy(false)
              }
            }}
          >
            {draftError && <Notice tone="error" title="Không thể lưu thay đổi">{draftError}</Notice>}
            <div className={styles.readinessCard}>
              <strong>1. Thông tin chuyến</strong>
              <div className={styles.formStack} style={{ marginTop: 8 }}>
                <Field htmlFor="draft-title" label="Tên chuyến du thuyền *">
                  <input id="draft-title" type="text" value={draftTitle} onChange={e => setDraftTitle(e.target.value)} />
                </Field>
                <Field htmlFor="draft-country" label="Phạm vi quốc gia">
                  <select id="draft-country" value={draftScopeCountry} onChange={e => setDraftScopeCountry(e.target.value)}>
                    <option value="VN">Việt Nam</option>
                  </select>
                </Field>
              </div>
            </div>
            <div className={styles.readinessCard}>
              <strong>2. Giới hạn khai thác</strong>
              <div className={styles.formStack} style={{ marginTop: 8 }}>
                <Field
                  htmlFor="draft-maxpax"
                  label="Số khách tối đa dự kiến khai thác *"
                  hint={`Sức chứa khả dụng hiệu lực hiện tại: ${cruise.effectiveMaxPassengers || cruise.maxPassengers} khách. Giới hạn thương mại bạn chọn sẽ được hệ thống đối chiếu với sức chứa tàu và quỹ phòng thực tế.`}
                >
                  <input id="draft-maxpax" type="number" min={1} value={draftMaxPax} onChange={e => setDraftMaxPax(e.target.value)} />
                </Field>
              </div>
            </div>
            <div className={styles.readinessCard}>
              <strong>3. Thời gian mở và đóng bán dự kiến</strong>
              <div className={styles.formGrid} style={{ marginTop: 8 }}>
                <Field htmlFor="draft-sale-open" label="Mở bán từ">
                  <input id="draft-sale-open" type="datetime-local" value={draftSaleOpen} onChange={e => setDraftSaleOpen(e.target.value)} />
                </Field>
                <Field htmlFor="draft-sale-close" label="Đóng bán lúc">
                  <input id="draft-sale-close" type="datetime-local" value={draftSaleClose} onChange={e => setDraftSaleClose(e.target.value)} />
                </Field>
              </div>
            </div>
          </form>
        </Modal>
      )}

      {/* Batch 02F: Ship Replacement Preview & Commit Modal */}
      {replaceOpen && (
          <Modal
            title="Thay tàu vận hành cho chuyến bản nháp"
            onClose={() => { if (!replaceBusy) setReplaceOpen(false) }}
            busy={replaceBusy}
            large
            footer={
              <div className={styles.modalFooter}>
                <Button type="button" tone="secondary" autoWidth disabled={replaceBusy} onClick={() => setReplaceOpen(false)}>Hủy</Button>
                <Button
                  type="button"
                  tone="secondary"
                  autoWidth
                  busy={replaceBusy}
                  disabled={!candidateShipId}
                  onClick={async () => {
                    if (replaceBusy || !candidateShipId) return
                    setReplaceBusy(true)
                    setReplaceError(null)
                    try {
                      const prev = await previewShipReplacement({
                        cruiseId: cruise.id,
                        candidateShipId,
                      })
                      setReplacePreview(prev)
                      setReplacePreviewRevision(cruise.revision)
                      setConfirmInvalidate(false)
                    } catch (err) {
                      setReplaceError(err instanceof CleanCoreApiError ? err.message : 'Không thể xem trước ảnh hưởng thay tàu.')
                    } finally {
                      setReplaceBusy(false)
                    }
                  }}
                >
                  Xem ảnh hưởng
                </Button>
                <Button
                  type="button"
                  tone="primary"
                  autoWidth
                  busy={replaceBusy}
                  disabled={!canConfirmReplace}
                  onClick={async () => {
                    if (replaceBusy || !canConfirmReplace) return
                    setReplaceBusy(true)
                    setReplaceError(null)
                    try {
                      await replaceCruiseShip({
                        cruiseId: cruise.id,
                        candidateShipId,
                        confirmInvalidateResources: needsInvalidateConfirm ? confirmInvalidate : undefined,
                        revision: cruise.revision,
                      })
                      setReplaceOpen(false)
                      setReplacePreview(null)
                      await handleMutated('Đã thay tàu vận hành và tải lại toàn bộ dữ liệu hải trình, quỹ phòng, chương trình và dự toán.')
                    } catch (err) {
                      setReplaceError(err instanceof CleanCoreApiError ? err.message : 'Không thể thay tàu vận hành.')
                    } finally {
                      setReplaceBusy(false)
                    }
                  }}
                >
                  Xác nhận thay tàu
                </Button>
              </div>
            }
          >
            <div className={styles.stack}>
              {replaceError && <Notice tone="error" title="Không thể thực hiện thay tàu">{replaceError}</Notice>}
              <Field htmlFor="replace-ship-select" label="Chọn tàu thay thế *">
                <select
                  id="replace-ship-select"
                  value={candidateShipId}
                  onChange={e => {
                    setCandidateShipId(e.target.value)
                    setReplacePreview(null)
                    setReplacePreviewRevision(null)
                    setConfirmInvalidate(false)
                  }}
                >
                  <option value="">— Chọn tàu thay thế —</option>
                  {ships.filter(s => s.id !== cruise.shipId).map(s => (
                    <option key={s.id} value={s.id}>{s.name} ({s.code})</option>
                  ))}
                </select>
              </Field>

              {previewIsCurrent && replacePreview && (() => {
                const currentShipInfo = ships.find(s => s.id === cruise.shipId)
                const candidateShipInfo = ships.find(s => s.id === replacePreview.candidateShipId)
                const offeringNameById = new Map(offerings.map(o => [o.id, o.offeringName || 'Dịch vụ gắn tàu cũ']))
                const windowLabelById = new Map(
                  windows.map(w => {
                    const parent = offerings.find(o => o.id === w.cruiseOfferingId)
                    const label = `${parent?.offeringName || 'Dịch vụ'} (${formatVnDateTime(w.startsAt)})`
                    return [w.id, label]
                  }),
                )
                const cabinTypeNameById = new Map(cruise.cabinTypes.map(ct => [ct.cabinTypeId, ct.cabinTypeName || ct.cabinTypeCode]))
                const portNameById = new Map(ports.map(p => [p.id, p.name]))
                const legLabelById = new Map(
                  (itinerary?.legs ?? []).map(leg => {
                    const fromName = portNameById.get(leg.fromPortId) ?? leg.fromPortCode
                    const toName = portNameById.get(leg.toPortId) ?? leg.toPortCode
                    return [leg.id, `${fromName} → ${toName}`]
                  }),
                )
                const isFeasible = replacePreview.shipAvailable && replacePreview.blockers.length === 0
                const hasImpact =
                  replacePreview.invalidatedOfferingIds.length > 0
                  || replacePreview.invalidatedWindowIds.length > 0
                  || replacePreview.affectedCabinTypeIds.length > 0
                  || replacePreview.incompatibleLegIds.length > 0
                const decisionBadge = !isFeasible
                  ? { label: 'Không thể thay tàu', tone: 'error' as const }
                  : hasImpact
                    ? { label: 'Có thể thay tàu nhưng cần xử lý nguồn lực', tone: 'warning' as const }
                    : { label: 'Có thể thay tàu', tone: 'success' as const }

                return (
                  <div className={styles.stack}>
                    {/* A. So sánh tàu */}
                    <div className={styles.readinessCard}>
                      <div className={styles.cardHeaderRow}>
                        <strong>A. So sánh tàu hiện tại và tàu thay thế</strong>
                        <Badge label={decisionBadge.label} tone={decisionBadge.tone} />
                      </div>
                      <div className={styles.kpiGrid} style={{ marginTop: 8 }}>
                        <div className={styles.kpiCard}>
                          <span className={styles.kpiLabel}>Tàu hiện tại</span>
                          <span className={styles.kpiValue}>
                            {currentShipInfo?.name ?? replacePreview.previousShipCode}
                          </span>
                          <span className={styles.metaText}>
                            {replacePreview.previousShipCode} · Trần hiện tại: {cruise.effectiveMaxPassengers || cruise.maxPassengers} khách
                          </span>
                        </div>
                        <div className={styles.kpiCard}>
                          <span className={styles.kpiLabel}>Tàu thay thế</span>
                          <span className={styles.kpiValue}>
                            {candidateShipInfo?.name ?? replacePreview.candidateShipCode}
                          </span>
                          <span className={styles.metaText}>
                            {replacePreview.candidateShipCode} · {replacePreview.availableCabinCount} phòng · Sức chứa khả dụng {replacePreview.usableCabinCapacity} · Trần {replacePreview.capacityUpperBound} khách
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* B. Ảnh hưởng lên hồ sơ chuyến */}
                    <div className={styles.readinessCard}>
                      <strong>B. Ảnh hưởng lên hồ sơ chuyến</strong>
                      {!hasImpact ? (
                        <p className={styles.metaText} style={{ margin: '6px 0 0' }}>
                          Không có dịch vụ, khung giờ, hạng phòng hay chặng hải trình nào bị ảnh hưởng.
                        </p>
                      ) : (
                        <div className={styles.stack} style={{ gap: 8, marginTop: 8 }}>
                          {replacePreview.invalidatedOfferingIds.length > 0 && (
                            <div>
                              <span className={styles.metaText}>
                                <strong>Dịch vụ bị vô hiệu hóa ({replacePreview.invalidatedOfferingIds.length}):</strong>{' '}
                                {replacePreview.invalidatedOfferingIds.map(id => offeringNameById.get(id) ?? 'Dịch vụ gắn tàu cũ').join(', ')}
                              </span>
                            </div>
                          )}
                          {replacePreview.invalidatedWindowIds.length > 0 && (
                            <div>
                              <span className={styles.metaText}>
                                <strong>Khung giờ bị vô hiệu hóa ({replacePreview.invalidatedWindowIds.length}):</strong>{' '}
                                {replacePreview.invalidatedWindowIds.map(id => windowLabelById.get(id) ?? 'Khung giờ gắn tàu cũ').join(', ')}
                              </span>
                            </div>
                          )}
                          {replacePreview.affectedCabinTypeIds.length > 0 && (
                            <div>
                              <span className={styles.metaText}>
                                <strong>Hạng phòng cần đối soát lại ({replacePreview.affectedCabinTypeIds.length}):</strong>{' '}
                                {replacePreview.affectedCabinTypeIds.map(id => cabinTypeNameById.get(id) ?? 'Hạng phòng').join(', ')}
                              </span>
                            </div>
                          )}
                          {replacePreview.incompatibleLegIds.length > 0 && (
                            <div>
                              <span className={styles.metaText}>
                                <strong>Chặng không tương thích ({replacePreview.incompatibleLegIds.length}):</strong>{' '}
                                {replacePreview.incompatibleLegIds.map(id => legLabelById.get(id) ?? 'Chặng hải trình').join(', ')}
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* C. Quyết định & xác nhận */}
                    <div className={styles.readinessCard}>
                      <strong>C. Quyết định thay tàu</strong>
                      <div className={styles.stack} style={{ gap: 8, marginTop: 8 }}>
                        {replacePreview.blockers.length > 0 && (
                          <Notice tone="error" title="Điểm chặn thay tàu">
                            <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                              {replacePreview.blockers.map((b, i) => <li key={i}>{b}</li>)}
                            </ul>
                          </Notice>
                        )}

                        {replacePreview.requiredActions.length > 0 && (
                          <div>
                            <span className={styles.metaText}><strong>Hành động cần thực hiện sau khi thay tàu:</strong></span>
                            <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                              {replacePreview.requiredActions.map((a, i) => <li key={i} className={styles.metaText}>{a}</li>)}
                            </ul>
                          </div>
                        )}

                        {needsInvalidateConfirm && (
                          <label className={styles.readinessCard} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={confirmInvalidate}
                              onChange={e => setConfirmInvalidate(e.target.checked)}
                            />
                            <span>
                              Tôi xác nhận chấp nhận vô hiệu hóa <strong>{replacePreview.invalidatedOfferingIds.length}</strong> dịch vụ và <strong>{replacePreview.invalidatedWindowIds.length}</strong> khung giờ không còn tương thích trên tàu mới.
                            </span>
                          </label>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })()}
            </div>
          </Modal>
      )}
    </div>
  )
}
