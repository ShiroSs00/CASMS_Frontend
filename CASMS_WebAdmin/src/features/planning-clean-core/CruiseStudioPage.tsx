import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import {
  Badge,
  Button,
  CleanCoreDateTimeInput,
  Empty,
  Field,
  Loading,
  Modal,
  Notice,
  PageHeader,
  Panel,
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { isCleanCoreUuid, isIncompleteOrInvalidDateSentinel } from '@/shared/lib/clean-core-date-input'
import {
  CRUISE_STATUS_LABELS,
  READINESS_GROUP_LABELS,
  REVIEW_DECISION_LABELS,
  SALE_STATE_LABELS,
  formatCountryLabel,
  formatFeasibilityIssueVi,
  formatVnDateTime,
  getCruiseDepartureReadiness,
  getCruiseDetail,
  getCruiseItinerary,
  getCruiseReadiness,
  listCruiseAssignments,
  listCruiseCosts,
  listCruiseFinanceCostsForStudio,
  listCruiseOfferings,
  listCruisePackages,
  listCruiseRegulations,
  listCruiseReviewHistory,
  listCruiseWindows,
  listRouteLegs,
  listShoreConfirmations,
  listWeatherReferences,
  listWeatherReviews,
  mergeCruiseCostsWithVerification,
  patchCruiseDraft,
  assignCruiseTeamsBatch,
  previewShipReplacement,
  reconcileCruiseCabins,
  replaceCruiseShip,
  replaceCruiseTeams,
  pendingCruiseTeams,
  teamCostsMatch,
  TEAM_ROLE_LABELS,
  type TeamSelection,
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
import {
  getCruiseShipInspection,
  getCruiseSyncStatus,
  listCruiseOfflineReviewsForStudio,
  type CruiseOfflineReviewItem,
  type CruiseSyncStatusView,
  type ShipInspectionView,
} from './trip-operations-api'
import {
  cruiseStatusTone,
  deriveStudioReadinessPresentation,
  formatCruiseCapacitySummary,
  formatCruiseEffectiveCapacity,
  formatItineraryRouteSummary,
  formatVietnamDateTimeConfirmation,
  getActiveReturnedPlanEvent,
  mapReadinessCheckStatusVi,
  mapReadinessIssueToAction,
  matchesVietnameseSearch,
  returnUrlStorageKey,
  sanitizeInternalReturnPath,
  type ItineraryCommitSnapshot,
} from './planning-integrity'
import type { PlanningPortOption } from './RouteLegsPage'
import { toIctOffsetTimestamp } from './draft-leg-preview-helpers'
import { StudioItineraryTab } from './StudioItineraryTab'
import {
  StudioResourcesTab,
  type EligibleCrewTeamOption,
  type OnboardOfferingCandidateOption,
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

const OPS_REVIEW_STEPS: readonly {
  key: StudioSectionKey
  shortLabel: string
  summary: string
  checkGroups: readonly string[]
}[] = [
  { key: 'overview', shortLabel: 'Tổng quan', summary: 'Thông tin chính và bức tranh tổng thể hồ sơ chuyến', checkGroups: ['REGULATIONS', 'DEPARTURE_INSPECTION'] },
  { key: 'ship-time', shortLabel: 'Tàu & thời gian', summary: 'Tàu khai thác, sức chứa và cửa sổ mở bán', checkGroups: ['SHIP_AND_ASSIGNMENT'] },
  { key: 'itinerary', shortLabel: 'Hải trình', summary: 'Điểm dừng, thời gian dự kiến và chặng di chuyển', checkGroups: ['ROUTE_AND_ITINERARY', 'PORT_AND_SHORE_WINDOW'] },
  { key: 'resources', shortLabel: 'Nguồn lực', summary: 'Phân công nhân sự, đội thuê ngoài và tham chiếu thời tiết', checkGroups: ['RENTAL_TEAMS', 'WEATHER_REFERENCE'] },
  { key: 'program', shortLabel: 'Chương trình', summary: 'Dịch vụ trên tàu và hoạt động bờ theo điểm dừng', checkGroups: ['ACTIVITY_AND_SERVICE', 'SUPPLIER_CONTRACT_AND_RATE'] },
  { key: 'packages', shortLabel: 'Gói nghỉ dưỡng', summary: 'Cấu trúc gói dịch vụ và sức chứa phục vụ', checkGroups: ['PACKAGE_CAPACITY'] },
  { key: 'pricing-economics', shortLabel: 'Giá & dự toán', summary: 'Bảng giá phòng, chi phí và phương án tài chính', checkGroups: ['CABIN_AND_PRICING', 'COST_COMPLETENESS', 'PAYMENT_READINESS'] },
  { key: 'review', shortLabel: 'Phê duyệt', summary: 'Kiểm tra sẵn sàng và ra quyết định phê duyệt / mở bán', checkGroups: [] },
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
    hourCycle: 'h23',
  }).formatToParts(d)
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? ''
  const rawHour = get('hour')
  const safeHour = rawHour === '24' ? '00' : rawHour
  return `${get('year')}-${get('month')}-${get('day')}T${safeHour}:${get('minute')}`
}

function formatShipReplacementBlockerVi(raw: string): string {
  const code = raw.trim().toUpperCase()
  switch (code) {
    case 'CANDIDATE_SHIP_NOT_ACTIVE':
      return 'Tàu thay thế hiện không ở trạng thái đang khai thác.'
    case 'CANDIDATE_SHIP_SCHEDULE_CONFLICT':
      return 'Tàu thay thế bị trùng lịch với một chuyến du thuyền đã cam kết khác.'
    case 'CANDIDATE_SHIP_MAINTENANCE_CONFLICT':
      return 'Tàu thay thế có lịch bảo trì trùng khung thời gian chuyến.'
    case 'CANDIDATE_SHIP_NO_AVAILABLE_CABINS':
      return 'Tàu thay thế không có phòng khả dụng phù hợp.'
    case 'MAX_PASSENGERS_EXCEEDS_CANDIDATE_CAPACITY':
      return 'Số khách tối đa của chuyến vượt quá sức chứa khai thác của tàu thay thế.'
    case 'ROUTE_LEG_INCOMPATIBLE_WITH_CANDIDATE_SHIP':
      return 'Một hoặc nhiều chặng hải trình hiện tại không tương thích với tàu thay thế.'
    default:
      return raw.includes('_') && raw === code
        ? 'Tàu thay thế chưa đáp ứng điều kiện vận hành của chuyến. Vui lòng rà soát lịch tàu và sức chứa.'
        : raw
  }
}

function formatShipReplacementActionVi(raw: string): string {
  const upper = raw.trim().toUpperCase()
  if (upper === 'REDUCE_MAX_PASSENGERS' || upper.startsWith('REDUCE_MAX_PASSENGERS:')) {
    return 'Giảm số khách tối đa của bản nháp chuyến xuống bằng hoặc thấp hơn sức chứa tàu thay thế trong mục Chỉnh sửa bản nháp.'
  }
  if (upper === 'UPDATE_ITINERARY_LEGS' || upper.startsWith('UPDATE_ITINERARY_LEGS:')) {
    return 'Cập nhật lại các chặng hải trình tương thích với tàu thay thế sau khi chuyển đổi.'
  }
  const lower = raw.toLowerCase()
  if (lower.includes('maxpassengers') || lower.includes('capacity')) {
    const match = raw.match(/<=\s*(\d+)/)
    return match
      ? `Giảm số khách tối đa của bản nháp chuyến xuống tối đa ${match[1]} khách trong mục Chỉnh sửa bản nháp.`
      : 'Giảm số khách tối đa của bản nháp chuyến cho phù hợp với sức chứa của tàu mới.'
  }
  if (lower.includes('confirminvalidateresources')) {
    return 'Xác nhận dọn các bố trí dịch vụ trên tàu và giá phòng gắn với tàu cũ trước khi đổi tàu.'
  }
  if (lower.includes('route') || lower.includes('itinerary')) {
    return 'Rà soát và cập nhật lại các chặng hải trình cho phù hợp với tàu mới sau khi chuyển đổi.'
  }
  if (lower.includes('cabin') || lower.includes('price')) {
    return 'Thiết lập lại bảng giá phòng theo các hạng phòng của tàu mới.'
  }
  if (lower.includes('/api/') || lower.includes('patch ') || lower.includes('put ') || lower.includes('post ')) {
    return 'Rà soát và cập nhật lại thông số bản nháp chuyến cho tương thích với tàu thay thế.'
  }
  return raw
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
  loadOnboardOfferingCandidates,
  renderAsmPicker,
  renderOpsManagerPicker,
  onContextualNavChange,
}: {
  actorMode: 'cm' | 'asm' | 'ops'
  actorUserId?: string | null
  loadPorts: (signal?: AbortSignal) => Promise<readonly PlanningPortOption[]>
  loadShips?: (signal?: AbortSignal) => Promise<readonly { id: string; code: string; name: string; operatingCapacity?: number; status?: string }[]>
  loadCrewTeamOptions?: (
    params: { departureAt: string; returnAt: string },
    signal?: AbortSignal,
  ) => Promise<readonly EligibleCrewTeamOption[]>
  loadShoreOfferingCandidates?: (signal?: AbortSignal) => Promise<readonly ShoreOfferingCandidateOption[]>
  loadOnboardOfferingCandidates?: (
    params: { shipId: string; departureAt: string; returnAt: string },
    signal?: AbortSignal,
  ) => Promise<readonly OnboardOfferingCandidateOption[]>
  renderAsmPicker?: PlanningCandidatePickerRenderer
  renderOpsManagerPicker?: OpsManagerPickerRenderer
  onContextualNavChange?: (nav: StudioContextualNavDescriptor | null) => void
}) {
  const { cruiseId: rawCruiseId } = useParams<{ cruiseId: string }>()
  const invalidCruiseId = Boolean(rawCruiseId && !isCleanCoreUuid(rawCruiseId))
  const cruiseId = invalidCruiseId ? undefined : rawCruiseId
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const basePath = actorMode === 'cm' ? '/cm/cruises' : actorMode === 'asm' ? '/asm/cruises' : '/ops/cruises'
  const returnTo = (() => {
    const stateReturn = (location.state as { returnTo?: string } | null)?.returnTo
    if (stateReturn) return sanitizeInternalReturnPath(stateReturn, basePath)
    try {
      const stored = window.sessionStorage.getItem(returnUrlStorageKey(actorMode))
      return sanitizeInternalReturnPath(stored, basePath)
    } catch {
      return basePath
    }
  })()
  const listLabel =
    actorMode === 'cm'
      ? 'Chuyến du thuyền'
      : actorMode === 'asm'
        ? 'Chuyến được phân công'
        : 'Phê duyệt kế hoạch'

  const defaultSection: StudioSectionKey = actorMode === 'ops' ? 'overview' : actorMode === 'asm' ? 'program' : 'itinerary'
  const section = parseSection(searchParams.get('section') ?? searchParams.get('tab'), defaultSection)
  const programStopId = searchParams.get('stopId')

  // Item 9: Track sections reviewed by OPS during the current review session (starts on Overview)
  const [visitedByCruise, setVisitedByCruise] = useState<{
    cruiseId: string
    sections: readonly StudioSectionKey[]
  }>({ cruiseId: cruiseId ?? '', sections: [section] })
  const activeVisitedSections: readonly StudioSectionKey[] =
    visitedByCruise.cruiseId === (cruiseId ?? '')
      ? (visitedByCruise.sections.includes(section) ? visitedByCruise.sections : [...visitedByCruise.sections, section])
      : [section]
  const [showOverviewWarnings, setShowOverviewWarnings] = useState(false)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [syncPending, setSyncPending] = useState<StudioSyncPendingState | null>(null)
  const [retryingSync, setRetryingSync] = useState(false)
  const [itineraryUncertain, setItineraryUncertain] = useState<ItineraryCommitSnapshot | null>(null)
  const [settledContextKey, setSettledContextKey] = useState<string>('')
  const loadSeqRef = useRef(0)
  const studioAbortRef = useRef<AbortController | null>(null)
  const teamWrite = useRef<AbortController | null>(null)
  const teamCheck = useRef<{ key: string; requested: TeamSelection[]; reason: string | null } | null>(null)
  const actorKey = `${actorMode}:${actorUserId ?? ''}`
  const expectedContextKey = `${cruiseId ?? ''}|${actorKey}`
  const activeSyncPending =
    syncPending && syncPending.cruiseId === cruiseId && syncPending.actorKey === actorKey
      ? syncPending
      : null

  const [cruiseState, setCruise] = useState<CruiseDetail | null>(null)
  const [loadErrorKind, setLoadErrorKind] = useState<'forbidden' | 'not-found' | 'transient' | 'malformed' | null>(null)
  const [itinerary, setItinerary] = useState<CruiseItineraryView | null>(null)
  const [assignments, setAssignments] = useState<readonly CruiseManagerView[]>([])
  const [offerings, setOfferings] = useState<readonly CruiseOfferingView[]>([])
  const [windows, setWindows] = useState<readonly OfferingWindowView[]>([])
  const [packages, setPackages] = useState<readonly ServicePackageView[]>([])
  const [costs, setCosts] = useState<readonly CruiseCostView[]>([])
  const [readiness, setReadiness] = useState<CruiseReadiness | null>(null)
  const [departureReadiness, setDepartureReadiness] = useState<DepartureReadinessView | null>(null)
  const [shipInspection, setShipInspection] = useState<ShipInspectionView | null>(null)
  const [syncStatus, setSyncStatus] = useState<CruiseSyncStatusView | null>(null)
  const [offlineReviews, setOfflineReviews] = useState<readonly CruiseOfflineReviewItem[]>([])
  const [reviewHistory, setReviewHistory] = useState<readonly CruiseReviewEventView[]>([])
  const [weatherRefs, setWeatherRefs] = useState<readonly WeatherReferenceView[]>([])
  const [weatherReviews, setWeatherReviews] = useState<readonly WeatherReviewView[]>([])
  const [weatherError, setWeatherError] = useState<string | null>(null)
  const [ports, setPorts] = useState<readonly PlanningPortOption[]>([])
  const [ships, setShips] = useState<readonly { id: string; code: string; name: string; operatingCapacity?: number; status?: string }[]>([])
  const [routeLegs, setRouteLegs] = useState<readonly RouteLegView[]>([])
  const [crewTeamOptions, setCrewTeamOptions] = useState<readonly EligibleCrewTeamOption[]>([])
  const [shoreOfferingCandidates, setShoreOfferingCandidates] = useState<readonly ShoreOfferingCandidateOption[]>([])
  const [onboardOfferingCandidates, setOnboardOfferingCandidates] = useState<readonly OnboardOfferingCandidateOption[]>([])
  const [shoreConfirmations, setShoreConfirmations] = useState<readonly ShoreTripConfirmationView[]>([])
  const [regulations, setRegulations] = useState<readonly CruiseRegulationView[]>([])

  // Batch 01C + B05: Independent resource-scoped error states (never mask API failures as empty / 0)
  const [sectionErrors, setSectionErrors] = useState<{
    itinerary: string | null
    program: string | null
    readiness: string | null
    departureReadiness: string | null
    shipInspection: string | null
    syncStatus: string | null
    offlineReviews: string | null
    regulations: string | null
    costs: string | null
    packages: string | null
    reviewHistory: string | null
    assignments: string | null
    crewTeams: string | null
    ships: string | null
    shoreConfirmations: string | null
    shoreCandidates: string | null
    onboardCandidates: string | null
  }>({
    itinerary: null,
    program: null,
    readiness: null,
    departureReadiness: null,
    shipInspection: null,
    syncStatus: null,
    offlineReviews: null,
    regulations: null,
    costs: null,
    packages: null,
    reviewHistory: null,
    assignments: null,
    crewTeams: null,
    ships: null,
    shoreConfirmations: null,
    shoreCandidates: null,
    onboardCandidates: null,
  })
  const [sectionReloadTick, setSectionReloadTick] = useState(0)
  const [replaceShipSearch, setReplaceShipSearch] = useState('')
  const loadedDirectoriesRef = useRef<{
    contextKey: string
    ships: boolean
    crewTeamsWindowKey: string | null
    shoreCandidates: boolean
    onboardCandidatesShipId: string | null
    routeLegs: boolean
  }>({ contextKey: '', ships: false, crewTeamsWindowKey: null, shoreCandidates: false, onboardCandidatesShipId: null, routeLegs: false })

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
  const [replacePreviewBusy, setReplacePreviewBusy] = useState(false)
  const [replaceCommitBusy, setReplaceCommitBusy] = useState(false)
  const [replaceError, setReplaceError] = useState<string | null>(null)
  const replacePreviewAbortRef = useRef<AbortController | null>(null)
  const replacePreviewSeqRef = useRef(0)
  const [shipsLoaded, setShipsLoaded] = useState(false)
  const [reconcileResult, setReconcileResult] = useState<CabinReconcileResult | null>(null)
  const [reconcileBusy, setReconcileBusy] = useState(false)

  function selectSection(next: StudioSectionKey, stopId?: string) {
    setVisitedByCruise(prev => {
      const currentCruiseId = cruiseId ?? ''
      const base = prev.cruiseId === currentCruiseId ? prev.sections : [section]
      const merged = base.includes(next) ? base : [...base, next]
      return { cruiseId: currentCruiseId, sections: merged }
    })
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
    if (loadedDirectoriesRef.current.contextKey !== reqContextKey) {
      loadedDirectoriesRef.current = {
        contextKey: reqContextKey,
        ships: false,
        crewTeamsWindowKey: null,
        shoreCandidates: false,
        onboardCandidatesShipId: null,
        routeLegs: false,
      }
    }
    try {
      const check = teamCheck.current?.key === reqContextKey ? teamCheck.current : null
      const detail = await getCruiseDetail({ cruiseId, signal, verifyTeams: Boolean(check) })
      if (signal.aborted || seq !== loadSeqRef.current) return null
      if (!detail || detail.id !== cruiseId) {
        setCruise(null)
        setReadiness(null)
        setLoadErrorKind('malformed')
        setError('Phản hồi hồ sơ chuyến không khớp với mã chuyến đang mở. Vui lòng thử tải lại.')
        setSettledContextKey(reqContextKey)
        setLoading(false)
        return null
      }
      // B09: Core load fetches only shared workspace essentials; section-specific & supplier fan-out directories load lazily per active section.
      const settled = await Promise.allSettled([
        getCruiseItinerary({ cruiseId, signal }),
        listCruiseOfferings({ cruiseId, signal }),
        listCruiseWindows({ cruiseId, signal }),
        listCruisePackages({ cruiseId, signal }),
        getCruiseReadiness({ cruiseId, signal }),
        loadPorts(signal),
        listCruiseRegulations({ cruiseId, signal }),
      ])
      if (signal.aborted || seq !== loadSeqRef.current) return null
      const [
        itinRes,
        offsRes,
        winsRes,
        pkgsRes,
        readyRes,
        portsRes,
        regsRes,
      ] = settled

      if (check) {
        const currentCosts = await listCruiseCosts({ cruiseId, signal })
        if (signal.aborted || seq !== loadSeqRef.current) return null
        if (!teamCostsMatch(detail.teams, currentCosts)) {
          throw new CleanCoreApiError({ status: 502, kind: 'malformed', code: 'TEAM_COST_MISMATCH',
            message: 'Chi phí chưa khớp với đội đã phân công. Hãy tải lại trước khi lưu tiếp.' })
        }
        setCosts(currentCosts)
        teamCheck.current = null
      }
      setCruise(detail)
      setItinerary(itinRes.status === 'fulfilled' ? itinRes.value : null)
      setOfferings(offsRes.status === 'fulfilled' ? offsRes.value : [])
      setWindows(winsRes.status === 'fulfilled' ? winsRes.value : [])
      setPackages(pkgsRes.status === 'fulfilled' ? pkgsRes.value : [])
      setReadiness(readyRes.status === 'fulfilled' ? readyRes.value : null)
      setPorts(portsRes.status === 'fulfilled' ? portsRes.value : [])
      setRegulations(regsRes.status === 'fulfilled' ? regsRes.value : [])

      const progErr =
        offsRes.status === 'rejected'
          ? settledErrorMessage(offsRes.reason, 'Không thể tải danh sách dịch vụ & hoạt động.')
          : winsRes.status === 'rejected'
            ? settledErrorMessage(winsRes.reason, 'Không thể tải danh sách khung giờ phục vụ.')
            : null

      setSectionErrors(prev => ({
        ...prev,
        itinerary: itinRes.status === 'rejected' ? settledErrorMessage(itinRes.reason, 'Không thể tải dữ liệu hải trình.') : null,
        program: progErr,
        readiness: readyRes.status === 'rejected' ? settledErrorMessage(readyRes.reason, 'Chưa thể xác định điều kiện phê duyệt.') : null,
        regulations: regsRes.status === 'rejected' ? settledErrorMessage(regsRes.reason, 'Không thể tải quy định áp dụng.') : null,
        packages: pkgsRes.status === 'rejected' ? settledErrorMessage(pkgsRes.reason, 'Không thể tải danh sách gói dịch vụ.') : null,
      }))
      setSettledContextKey(reqContextKey)
      setSyncPending(prev => (prev && prev.cruiseId === cruiseId && prev.actorKey === actorKey ? null : prev))
      setError(null)
      setLoadErrorKind(null)
      if (check) {
        const missing = pendingCruiseTeams(check.requested, detail.teams)
        if (missing.length) {
          const saved = check.requested.filter(t => !missing.includes(t))
          const names = (teams: TeamSelection[]) => teams.map(t => TEAM_ROLE_LABELS[t.teamRole]).join(', ')
          setFeedback(null)
          setError([saved.length ? `Đã lưu ${names(saved)}.` : '', `Chưa lưu lựa chọn cho ${names(missing)}.`,
            check.reason, 'Đã tải lại dữ liệu. Kiểm tra lựa chọn rồi lưu đội còn thiếu.'].filter(Boolean).join(' '))
        } else {
          setFeedback('Đã đối chiếu đội thuê ngoài và chi phí quản lý với dữ liệu mới nhất.')
        }
      } else if (opts?.successMessage !== undefined) {
        setFeedback(opts.successMessage)
      }
      setLoading(false)
      setSectionReloadTick(t => t + 1)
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
        setLoadErrorKind('forbidden')
      } else if (err instanceof CleanCoreApiError && err.status === 404) {
        setCruise(null)
        setReadiness(null)
        setLoadErrorKind('not-found')
      } else {
        setLoadErrorKind('transient')
      }
      setSettledContextKey(reqContextKey)
      setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải hồ sơ kế hoạch chuyến du thuyền.')
      setLoading(false)
      if (opts?.throwOnFailure) throw err
      return null
    }
  }, [cruiseId, actorKey, loadPorts])

  // B09: Section-scoped lazy loader (avoids eager supplier/crew/shore/ships/costs/history fan-out on unrelated sections)
  useEffect(() => {
    if (!cruiseId || !cruiseState || cruiseState.id !== cruiseId || settledContextKey !== expectedContextKey) return
    const controller = new AbortController()
    const signal = controller.signal
    const reqContextKey = `${cruiseId}|${actorKey}`
    const dirCache = loadedDirectoriesRef.current

    if (section === 'itinerary' && !dirCache.routeLegs) {
      listRouteLegs({ status: 'CONFIRMED', signal })
        .then(legs => {
          if (signal.aborted) return
          setRouteLegs(legs)
          dirCache.routeLegs = true
        })
        .catch(() => {
          // non-blocking for read-only itinerary display
        })
    }

    if (section === 'ship-time' && loadShips && !dirCache.ships) {
      loadShips(signal)
        .then(shipList => {
          if (signal.aborted) return
          setShips(shipList)
          setShipsLoaded(true)
          dirCache.ships = true
          setSectionErrors(prev => ({ ...prev, ships: null }))
        })
        .catch(err => {
          if (signal.aborted) return
          setShips([])
          setShipsLoaded(true)
          setSectionErrors(prev => ({ ...prev, ships: settledErrorMessage(err, 'Không thể tải danh sách đội tàu.') }))
        })
    }

    if (section === 'resources') {
      const crewWindowKey = `${cruiseState.departureAt}|${cruiseState.returnAt}`
      const needsCrew =
        actorMode === 'cm'
        && cruiseState.status === 'DRAFT'
        && Boolean(loadCrewTeamOptions)
        && dirCache.crewTeamsWindowKey !== crewWindowKey
      Promise.allSettled([
        listCruiseAssignments({ cruiseId, signal }),
        listWeatherReferences({ cruiseId, signal }),
        listWeatherReviews({ cruiseId, signal }),
        needsCrew && loadCrewTeamOptions
          ? loadCrewTeamOptions({ departureAt: cruiseState.departureAt, returnAt: cruiseState.returnAt }, signal)
          : Promise.resolve(null),
      ]).then(([asgnRes, wxRefsRes, wxRevsRes, teamsRes]) => {
        if (signal.aborted) return
        setAssignments(asgnRes.status === 'fulfilled' ? asgnRes.value : [])
        setWeatherRefs(wxRefsRes.status === 'fulfilled' ? wxRefsRes.value : [])
        setWeatherReviews(wxRevsRes.status === 'fulfilled' ? wxRevsRes.value : [])
        setWeatherError(
          wxRefsRes.status === 'rejected'
            ? settledErrorMessage(wxRefsRes.reason, 'Không thể tải dữ liệu tham chiếu thời tiết.')
            : wxRevsRes.status === 'rejected'
              ? settledErrorMessage(wxRevsRes.reason, 'Không thể tải lịch sử đánh giá thời tiết.')
              : null,
        )
        if (needsCrew) {
          if (teamsRes.status === 'fulfilled' && teamsRes.value !== null) {
            setCrewTeamOptions(teamsRes.value)
            dirCache.crewTeamsWindowKey = crewWindowKey
            setSectionErrors(prev => ({ ...prev, crewTeams: null }))
          } else if (teamsRes.status === 'rejected') {
            setCrewTeamOptions([])
            setSectionErrors(prev => ({
              ...prev,
              crewTeams: settledErrorMessage(teamsRes.reason, 'Không thể tải danh sách đội nhân sự.'),
            }))
          }
        }
        setSectionErrors(prev => ({
          ...prev,
          assignments: asgnRes.status === 'rejected' ? settledErrorMessage(asgnRes.reason, 'Không thể tải danh sách phân công phụ trách.') : null,
        }))
      })
    }

    if (section === 'program') {
      const needsShoreCandidates =
        (actorMode === 'asm' || actorMode === 'cm')
        && Boolean(loadShoreOfferingCandidates)
        && !dirCache.shoreCandidates
      const needsOnboardCandidates =
        (actorMode === 'asm' || actorMode === 'cm')
        && cruiseState.status === 'DRAFT'
        && Boolean(loadOnboardOfferingCandidates)
        && dirCache.onboardCandidatesShipId !== cruiseState.shipId
      Promise.allSettled([
        listShoreConfirmations({ cruiseId, signal }),
        needsShoreCandidates && loadShoreOfferingCandidates ? loadShoreOfferingCandidates(signal) : Promise.resolve(null),
        needsOnboardCandidates && loadOnboardOfferingCandidates
          ? loadOnboardOfferingCandidates(
              { shipId: cruiseState.shipId, departureAt: cruiseState.departureAt, returnAt: cruiseState.returnAt },
              signal,
            )
          : Promise.resolve(null),
      ]).then(([shoreConfRes, shoreCandRes, onboardCandRes]) => {
        if (signal.aborted) return
        setShoreConfirmations(shoreConfRes.status === 'fulfilled' ? shoreConfRes.value : [])
        if (needsShoreCandidates) {
          if (shoreCandRes.status === 'fulfilled' && shoreCandRes.value !== null) {
            setShoreOfferingCandidates(shoreCandRes.value)
            dirCache.shoreCandidates = true
            setSectionErrors(prev => ({ ...prev, shoreCandidates: null }))
          } else if (shoreCandRes.status === 'rejected') {
            setShoreOfferingCandidates([])
            setSectionErrors(prev => ({
              ...prev,
              shoreCandidates: settledErrorMessage(shoreCandRes.reason, 'Không thể tải danh sách hoạt động trên bờ.'),
            }))
          }
        }
        if (needsOnboardCandidates) {
          if (onboardCandRes.status === 'fulfilled' && onboardCandRes.value !== null) {
            setOnboardOfferingCandidates(onboardCandRes.value)
            dirCache.onboardCandidatesShipId = cruiseState.shipId
            setSectionErrors(prev => ({ ...prev, onboardCandidates: null }))
          } else if (onboardCandRes.status === 'rejected') {
            setOnboardOfferingCandidates([])
            setSectionErrors(prev => ({
              ...prev,
              onboardCandidates: settledErrorMessage(onboardCandRes.reason, 'Không thể tải danh sách dịch vụ và hoạt động trên tàu.'),
            }))
          }
        }
        setSectionErrors(prev => ({
          ...prev,
          shoreConfirmations: shoreConfRes.status === 'rejected' ? settledErrorMessage(shoreConfRes.reason, 'Không thể tải danh sách xác nhận cung ứng trên bờ.') : null,
        }))
      })
    }

    if (section === 'pricing-economics') {
      const shouldLoadFinanceVerification =
        actorMode === 'ops'
        && (cruiseState.status === 'IN_PROGRESS' || cruiseState.status === 'COMPLETED')
      Promise.allSettled([
        listCruiseCosts({ cruiseId, signal }),
        shouldLoadFinanceVerification
          ? listCruiseFinanceCostsForStudio({ cruiseId, signal })
          : Promise.resolve(null),
      ]).then(([baseRes, verRes]) => {
        if (signal.aborted) return
        if (baseRes.status === 'fulfilled') {
          const merged =
            shouldLoadFinanceVerification && verRes.status === 'fulfilled' && verRes.value
              ? mergeCruiseCostsWithVerification(baseRes.value, verRes.value)
              : baseRes.value
          setCosts(merged)
          setSectionErrors(prev => ({
            ...prev,
            costs:
              shouldLoadFinanceVerification && verRes.status === 'rejected'
                ? settledErrorMessage(
                    verRes.reason,
                    'Chưa tải được trạng thái xác minh chi phí từ Bộ phận tài chính. Vui lòng thử tải lại trước khi nộp duyệt.',
                  )
                : null,
          }))
        } else {
          setCosts([])
          setSectionErrors(prev => ({
            ...prev,
            costs: settledErrorMessage(baseRes.reason, 'Không thể tải chi phí chuyến.'),
          }))
        }
      })
    }

    if (section === 'review') {
      const shouldLoadSync =
        actorMode === 'ops'
        && (cruiseState.status === 'IN_PROGRESS' || cruiseState.status === 'COMPLETED')
      const shouldLoadOfflineReviews =
        (actorMode === 'ops' || actorMode === 'asm')
        && (cruiseState.status === 'IN_PROGRESS' || cruiseState.status === 'COMPLETED')
      const shouldLoadReviewCosts =
        actorMode === 'ops'
        && (cruiseState.status === 'IN_PROGRESS' || cruiseState.status === 'COMPLETED')
      Promise.allSettled([
        listCruiseReviewHistory({ cruiseId, signal }),
        getCruiseDepartureReadiness({ cruiseId, signal }),
        getCruiseShipInspection({ cruiseId, signal }),
        shouldLoadSync ? getCruiseSyncStatus({ cruiseId, signal }) : Promise.resolve(null),
        shouldLoadOfflineReviews ? listCruiseOfflineReviewsForStudio({ cruiseId, status: 'NEEDS_REVIEW', signal }) : Promise.resolve(null),
        shouldLoadReviewCosts ? listCruiseCosts({ cruiseId, signal }) : Promise.resolve(null),
        shouldLoadReviewCosts ? listCruiseFinanceCostsForStudio({ cruiseId, signal }) : Promise.resolve(null),
      ]).then(([histRes, depRes, inspRes, syncRes, revRes, costsRes, finCostsRes]) => {
        if (signal.aborted) return
        setReviewHistory(histRes.status === 'fulfilled' ? histRes.value : [])
        setDepartureReadiness(depRes.status === 'fulfilled' ? depRes.value : null)
        setShipInspection(inspRes.status === 'fulfilled' ? inspRes.value : null)
        setSyncStatus(syncRes.status === 'fulfilled' ? syncRes.value : null)
        setOfflineReviews(revRes.status === 'fulfilled' && revRes.value ? revRes.value : [])
        if (shouldLoadReviewCosts && costsRes.status === 'fulfilled' && costsRes.value) {
          const merged =
            finCostsRes.status === 'fulfilled' && finCostsRes.value
              ? mergeCruiseCostsWithVerification(costsRes.value, finCostsRes.value)
              : costsRes.value
          setCosts(merged)
        }
        setSectionErrors(prev => ({
          ...prev,
          reviewHistory: histRes.status === 'rejected' ? settledErrorMessage(histRes.reason, 'Không thể tải lịch sử rà soát kế hoạch.') : null,
          departureReadiness: depRes.status === 'rejected' ? settledErrorMessage(depRes.reason, 'Không thể tải trạng thái điều kiện khởi hành.') : null,
          shipInspection: inspRes.status === 'rejected' ? settledErrorMessage(inspRes.reason, 'Không thể tải hồ sơ kiểm tra tàu trước khởi hành.') : null,
          syncStatus: shouldLoadSync && syncRes.status === 'rejected'
            ? settledErrorMessage(syncRes.reason, 'Không thể tải trạng thái đồng bộ dữ liệu sau chuyến.')
            : null,
          offlineReviews: shouldLoadOfflineReviews && revRes.status === 'rejected'
            ? settledErrorMessage(revRes.reason, 'Không thể tải danh sách bản ghi ngoại tuyến chờ rà soát.')
            : null,
          costs: shouldLoadReviewCosts
            ? (costsRes.status === 'rejected'
                ? settledErrorMessage(costsRes.reason, 'Không thể tải chi phí chuyến.')
                : finCostsRes.status === 'rejected'
                  ? settledErrorMessage(finCostsRes.reason, 'Chưa tải được trạng thái xác minh chi phí từ Bộ phận tài chính.')
                  : null)
            : prev.costs,
        }))
      })
    }

    if (reqContextKey !== dirCache.contextKey) {
      dirCache.contextKey = reqContextKey
    }
    return () => controller.abort()
  }, [
    cruiseId,
    cruiseState,
    settledContextKey,
    expectedContextKey,
    section,
    actorMode,
    actorKey,
    sectionReloadTick,
    loadShips,
    loadCrewTeamOptions,
    loadShoreOfferingCandidates,
    loadOnboardOfferingCandidates,
  ])

  useEffect(() => {
    if (!cruiseId) return
    let cancelled = false
    queueMicrotask(() => {
      if (!cancelled) void reloadStudio()
    })
    return () => {
      cancelled = true
      studioAbortRef.current?.abort()
      replacePreviewAbortRef.current?.abort()
      teamWrite.current?.abort()
      teamWrite.current = null
      teamCheck.current = null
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
    const navReadiness = deriveStudioReadinessPresentation({
      readiness,
      loading: !readiness && !sectionErrors.readiness,
      error: sectionErrors.readiness,
      cruiseStatus: cruiseState.status,
    })
    onContextualNavChange({
      backTo: returnTo,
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
            { key: 'itinerary', label: 'Hải trình', badge: sectionErrors.itinerary ? '!' : String(stopCount) },
          ],
        },
        {
          title: 'Nguồn lực & sản phẩm',
          items: [
            { key: 'resources', label: 'Nguồn lực', badge: String(cruiseState.teams.length) },
            { key: 'program', label: 'Chương trình', badge: sectionErrors.program ? '!' : String(offerings.length) },
            { key: 'packages', label: 'Gói nghỉ dưỡng', badge: sectionErrors.packages ? '!' : String(packages.length) },
            { key: 'pricing-economics', label: 'Giá và dự toán' },
          ],
        },
        {
          title: 'Phê duyệt',
          items: [
            { key: 'review', label: 'Rà soát kế hoạch', badge: navReadiness.sidebarBadge },
          ],
        },
      ],
      onSelect: key => {
        const next = parseSection(key, defaultSection)
        selectSection(next)
      },
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cruiseState, itinerary?.stops.length, offerings.length, packages.length, readiness, sectionErrors.itinerary, sectionErrors.program, sectionErrors.packages, sectionErrors.readiness, section, basePath, listLabel, onContextualNavChange])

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

  async function handleSaveTeams(requested: TeamSelection[]) {
    if (!cruiseId || !cruise || cruise.id !== cruiseId || teamWrite.current || activeSyncPending) return
    const controller = new AbortController()
    teamWrite.current = controller
    setFeedback(null)
    setError(null)
    let reason: string | null = null
    let isDefinitiveHttp = false
    try {
      // BE-G4-13 (PR #157–158): Use atomic PUT /cruises/{id}/teams/batch when assigning both roles together,
      // falling back to sequential replaceCruiseTeams only if an older server responds 404/405.
      if (requested.length > 1) {
        try {
          await assignCruiseTeamsBatch({ cruiseId, teams: requested, revision: cruise.revision, signal: controller.signal })
        } catch (batchErr) {
          if (batchErr instanceof CleanCoreApiError && (batchErr.status === 404 || batchErr.status === 405)) {
            await replaceCruiseTeams({ cruiseId, teams: requested, revision: cruise.revision, signal: controller.signal })
          } else {
            throw batchErr
          }
        }
      } else {
        await replaceCruiseTeams({ cruiseId, teams: requested, revision: cruise.revision, signal: controller.signal })
      }
    } catch (err) {
      if (controller.signal.aborted) return
      isDefinitiveHttp = err instanceof CleanCoreApiError && err.kind === 'http'
      reason = err instanceof CleanCoreApiError && err.status === 409
        ? 'Lựa chọn xung đột với dữ liệu hiện tại.'
        : isDefinitiveHttp && err instanceof CleanCoreApiError ? err.message : 'Chưa nhận được xác nhận lưu.'
    }
    if (controller.signal.aborted) return
    // A timeout can still mean a committed PUT. Recover from GETs, never replay the batch.
    teamCheck.current = { key: expectedContextKey, requested, reason }
    handleMarkSyncPending(
      reason && !isDefinitiveHttp ? 'timeout-unknown' : 'write-unverified',
      'Cần đối chiếu đội đã lưu và chi phí trước khi tiếp tục. Nếu chưa tải được, hãy thử lại đồng bộ.',
    )
    try {
      await reloadStudio()
    } finally {
      if (teamWrite.current === controller) teamWrite.current = null
    }
  }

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

  if (invalidCruiseId) {
    return (
      <div className={styles.stack}>
        <PageHeader title="Mã chuyến du thuyền không hợp lệ" breadcrumbItems={[{ label: listLabel, to: returnTo }]} />
        <Panel>
          <Empty title="Đường dẫn hồ sơ chuyến không hợp lệ">
            <p style={{ margin: '0 0 12px' }}>Mã chuyến du thuyền trên đường dẫn không đúng định dạng. Vui lòng chọn chuyến từ danh sách.</p>
            <Button type="button" tone="secondary" autoWidth onClick={() => navigate(returnTo)}>
              Quay lại danh sách
            </Button>
          </Empty>
        </Panel>
      </div>
    )
  }

  if ((loading || settledContextKey !== expectedContextKey) && !cruise) {
    return (
      <div className={styles.stack}>
        <PageHeader title="Không gian lập kế hoạch chuyến" breadcrumbItems={[{ label: listLabel, to: returnTo }]} />
        <Panel><Loading label="Đang tải hồ sơ chuyến du thuyền…" /></Panel>
      </div>
    )
  }

  if (!cruise) {
    const canRetryLoad = loadErrorKind === 'transient' || loadErrorKind === 'malformed'
    const pageTitle =
      loadErrorKind === 'forbidden'
        ? 'Không có quyền truy cập hồ sơ chuyến'
        : canRetryLoad
          ? 'Không thể tải hồ sơ chuyến du thuyền'
          : 'Không tìm thấy chuyến du thuyền'
    const emptyTitle =
      loadErrorKind === 'forbidden'
        ? 'Bạn không có quyền truy cập hoặc chuyến nằm ngoài phạm vi phân công'
        : canRetryLoad
          ? 'Chưa đọc được hồ sơ chuyến từ máy chủ'
          : 'Hồ sơ chuyến không tồn tại hoặc nằm ngoài phạm vi phân công'
    return (
      <div className={styles.stack}>
        <PageHeader title={pageTitle} breadcrumbItems={[{ label: listLabel, to: returnTo }]} />
        {error && (
          <Notice tone="error" title="Không thể mở hồ sơ">
            <div>{error}</div>
            {canRetryLoad && (
              <div style={{ marginTop: 8 }}>
                <Button
                  type="button"
                  tone="primary"
                  size="compact"
                  autoWidth
                  onClick={() => {
                    setLoading(true)
                    setError(null)
                    void reloadStudio()
                  }}
                >
                  Thử tải lại
                </Button>
              </div>
            )}
          </Notice>
        )}
        <Panel>
          <Empty title={emptyTitle}>
            <div className={styles.actionRow} style={{ marginTop: 12, justifyContent: 'center' }}>
              {canRetryLoad && (
                <Button
                  type="button"
                  tone="primary"
                  autoWidth
                  onClick={() => {
                    setLoading(true)
                    setError(null)
                    void reloadStudio()
                  }}
                >
                  Thử tải lại
                </Button>
              )}
              <Button type="button" tone="secondary" autoWidth onClick={() => navigate(returnTo)}>
                Quay lại danh sách
              </Button>
            </div>
          </Empty>
        </Panel>
      </div>
    )
  }

  const activeCruise = cruise
  const origDraftSaleOpenLocal = isoToDatetimeLocalVn(activeCruise.saleOpenAt)
  const origDraftSaleCloseLocal = isoToDatetimeLocalVn(activeCruise.saleCloseAt)
  const draftEditDirty =
    draftTitle.trim() !== activeCruise.title
    || draftScopeCountry !== (activeCruise.scopeCountry || 'VN')
    || draftMaxPax.trim() !== String(activeCruise.maxPassengers)
    || draftSaleOpen !== origDraftSaleOpenLocal
    || draftSaleClose !== origDraftSaleCloseLocal
  const assignedShipForDraft = ships.find(s => s.id === activeCruise.shipId) ?? null
  const cabinCapacitySumForDraft = activeCruise.cabinTypes.reduce(
    (sum, ct) => sum + ct.totalInventory * ct.maxOccupancy,
    0,
  )
  const capCandidatesForDraft = [
    assignedShipForDraft?.operatingCapacity && assignedShipForDraft.operatingCapacity > 0
      ? assignedShipForDraft.operatingCapacity
      : null,
    cabinCapacitySumForDraft > 0 ? cabinCapacitySumForDraft : null,
  ].filter((v): v is number => v !== null)
  const draftCapUpper = capCandidatesForDraft.length > 0 ? Math.min(...capCandidatesForDraft) : null
  const draftMaxPaxNumPreview = /^\d+$/.test(draftMaxPax.trim()) ? Number(draftMaxPax.trim()) : Number.NaN
  const draftMaxPaxInlineError =
    draftMaxPax.trim() && (!Number.isSafeInteger(draftMaxPaxNumPreview) || draftMaxPaxNumPreview < 1)
      ? 'Sức chứa tối đa phải là số nguyên dương (>= 1).'
      : draftCapUpper !== null && Number.isSafeInteger(draftMaxPaxNumPreview) && draftMaxPaxNumPreview > draftCapUpper
        ? `Số khách tối đa (${draftMaxPaxNumPreview}) vượt trần khả thi hiện tại (${draftCapUpper} khách).`
        : undefined
  const anyReplaceBusy = replacePreviewBusy || replaceCommitBusy
  const previewIsCurrent =
    Boolean(replacePreview)
    && replacePreview?.candidateShipId === candidateShipId
    && replacePreviewRevision === cruise.revision
  const needsInvalidateConfirm =
    previewIsCurrent
    && Boolean(replacePreview)
    && (
      (replacePreview?.invalidatedOfferingIds.length ?? 0) > 0
      || (replacePreview?.invalidatedWindowIds.length ?? 0) > 0
      || (replacePreview?.affectedCabinTypeIds.length ?? 0) > 0
    )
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
          { label: `Quay lại ${listLabel}`, to: returnTo },
        ]}
        meta={
          <div className={styles.actionRow}>
            {activeSyncPending ? (
              <Badge label="Đang chờ đồng bộ" tone="warning" />
            ) : (
              <>
                <Badge
                  label={CRUISE_STATUS_LABELS[activeCruise.status]}
                  tone={cruiseStatusTone(activeCruise.status)}
                />
                <Badge label={SALE_STATE_LABELS[activeCruise.saleState]} tone={activeCruise.saleState === 'OPEN' ? 'success' : 'neutral'} />
              </>
            )}
          </div>
        }
      />

      {/* Compact Studio Meta Bar (U311 + U401: unified readiness presentation) */}
      {(() => {
        const studioReadiness = deriveStudioReadinessPresentation({
          readiness,
          loading: !readiness && !sectionErrors.readiness,
          error: sectionErrors.readiness,
          cruiseStatus: activeCruise.status,
        })
        return (
          <div className={styles.studioMetaBar}>
            <div className={styles.studioMetaGroup}>
              <span><strong>Chuyến:</strong> {activeCruise.code} · {activeCruise.title}</span>
              <span><strong>Khởi hành:</strong> {formatVnDateTime(activeCruise.departureAt)} → {formatVnDateTime(activeCruise.returnAt)}</span>
              <span><strong>Sức chứa khai thác:</strong> {formatCruiseEffectiveCapacity(activeCruise)}</span>
              <span>
                <strong>Rà soát:</strong>{' '}
                {studioReadiness.shortLabel}
              </span>
            </div>
          </div>
        )
      })()}

      {/* Item 9: OPS Progressive Review Stepper (Overview → Section-by-Section → Final Approval) */}
      {actorMode === 'ops' && (
        <nav className={styles.reviewStepperBar} aria-label="Trình tự rà soát và phê duyệt kế hoạch">
          {OPS_REVIEW_STEPS.map((step, idx) => {
            const isCurrent = section === step.key
            const isVisited = activeVisitedSections.includes(step.key)
            return (
              <button
                key={step.key}
                type="button"
                aria-current={isCurrent ? 'step' : undefined}
                className={`${styles.reviewStepBtn} ${isCurrent ? styles.reviewStepBtnActive : isVisited ? styles.reviewStepBtnVisited : ''}`.trim()}
                onClick={() => selectSection(step.key)}
              >
                <span
                  className={`${styles.reviewStepNum} ${isCurrent ? styles.reviewStepNumActive : isVisited ? styles.reviewStepNumDone : ''}`.trim()}
                  aria-hidden="true"
                >
                  {isVisited && !isCurrent ? '✓' : idx + 1}
                </span>
                <span>{step.shortLabel}</span>
              </button>
            )
          })}
        </nav>
      )}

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

      {!activeSyncPending && (() => {
        const returnedEv = getActiveReturnedPlanEvent(activeCruise)
        if (!returnedEv || section === 'review') return null
        return (
          <Notice tone="warning" title="Kế hoạch cần chỉnh sửa trước khi gửi lại">
            <div className={styles.cardHeaderRow}>
              <span><strong>Lý do trả về:</strong> {returnedEv.reason}</span>
              <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => selectSection('review')}>
                Xem chi tiết rà soát →
              </Button>
            </div>
          </Notice>
        )
      })()}

      {!activeSyncPending && feedback && <Notice tone="success" title="Đã cập nhật">{feedback}</Notice>}
      {error && <Notice tone="error" title="Có lỗi xảy ra">{error}</Notice>}

      {section === 'overview' && (() => {
        const stopsList = itinerary?.stops ?? []
        const portByIdMap = new Map(ports.map(p => [p.id, p]))
        const routePresentation = formatItineraryRouteSummary(
          stopsList.length > 0 ? stopsList : cruise.ports,
          portByIdMap,
        )
        const readinessPresentation = deriveStudioReadinessPresentation({
          readiness,
          loading: !readiness && !sectionErrors.readiness,
          error: sectionErrors.readiness,
          cruiseStatus: cruise.status,
        })
        const blockerItems = readinessPresentation.blockers
        const warningItems = readinessPresentation.warnings
        const latestReview = cruise.latestReviewEvent

        return (
          <div className={styles.stack}>
            {/* Khu vực B — Thông tin chính của chuyến */}
            <Panel title="Thông tin chính của chuyến">
              <div className={styles.kpiGrid}>
                <div className={styles.kpiCard}>
                  <span className={styles.kpiLabel}>Lịch trình vận hành</span>
                  <span className={styles.kpiValue}>{formatVnDateTime(cruise.departureAt)}</span>
                  <span className={styles.metaText}>Trở về: {formatVnDateTime(cruise.returnAt)}</span>
                </div>
                <div className={styles.kpiCard}>
                  <span className={styles.kpiLabel}>Tuyến & điểm dừng</span>
                  {sectionErrors.itinerary ? (
                    <>
                      <span className={styles.kpiValue}>Chưa tải được hải trình</span>
                      <span className={styles.metaText}>{sectionErrors.itinerary}</span>
                      <Button type="button" tone="text" size="compact" autoWidth onClick={() => void reloadStudio()}>Thử tải lại</Button>
                    </>
                  ) : (
                    <>
                      <span className={styles.kpiValue}>{routePresentation.headline}</span>
                      {routePresentation.detail && (
                        <span className={styles.metaText}>{routePresentation.detail}</span>
                      )}
                      <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => selectSection('itinerary')}>Mở hải trình</Button>
                    </>
                  )}
                </div>
                <div className={styles.kpiCard}>
                  <span className={styles.kpiLabel}>Khả năng khai thác</span>
                  <span className={styles.kpiValue}>{formatCruiseCapacitySummary(cruise)}</span>
                  <span className={styles.metaText}>Quốc gia khai thác: {formatCountryLabel(cruise.scopeCountry)}</span>
                </div>
                <div className={styles.kpiCard}>
                  <span className={styles.kpiLabel}>Sản phẩm & dịch vụ</span>
                  {sectionErrors.program || sectionErrors.packages ? (
                    <>
                      <span className={styles.kpiValue}>Chưa tải được dữ liệu</span>
                      <span className={styles.metaText}>{sectionErrors.program ?? sectionErrors.packages}</span>
                      <Button type="button" tone="text" size="compact" autoWidth onClick={() => void reloadStudio()}>Thử tải lại</Button>
                    </>
                  ) : (
                    <>
                      <span className={styles.kpiValue}>{offerings.length} dịch vụ · {packages.length} gói</span>
                      <span className={styles.metaText}>{windows.length} khung giờ phục vụ</span>
                    </>
                  )}
                </div>
              </div>
            </Panel>

            {/* Item 9: OPS Guided Section-by-Section Review Map on Overview */}
            {actorMode === 'ops' && (
              <Panel
                title="Lộ trình rà soát từng phần trước khi phê duyệt"
                subtitle="Xem tổng quan hồ sơ, lần lượt kiểm tra từng hạng mục chi tiết bên dưới rồi chuyển sang bước cuối để Phê duyệt & mở bán."
                actions={
                  <div className={styles.actionRow}>
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => selectSection('review')}>
                      Đi tới Phê duyệt & mở bán
                    </Button>
                    <Button type="button" tone="primary" size="compact" autoWidth onClick={() => selectSection('ship-time')}>
                      Bắt đầu xem từng phần →
                    </Button>
                  </div>
                }
              >
                <div className={styles.kpiGrid3}>
                  {OPS_REVIEW_STEPS.filter(step => step.key !== 'overview' && step.key !== 'review').map((step, idx) => {
                    const stepChecks = readiness
                      ? readiness.checks.filter(c => step.checkGroups.includes(c.group))
                      : []
                    const blockers = stepChecks.reduce((sum, c) => sum + c.blockerCount, 0)
                    const warns = stepChecks.reduce((sum, c) => sum + c.warningCount, 0)
                    const visited = activeVisitedSections.includes(step.key)
                    const badgeLabel =
                      blockers > 0
                        ? `${blockers} điểm chặn`
                        : warns > 0
                          ? `${warns} lưu ý`
                          : visited
                            ? 'Đã xem ✓'
                            : stepChecks.length > 0
                              ? 'Đạt'
                              : 'Chưa xem'
                    const badgeTone: 'error' | 'warning' | 'success' | 'neutral' =
                      blockers > 0 ? 'error' : warns > 0 ? 'warning' : visited || stepChecks.length > 0 ? 'success' : 'neutral'
                    return (
                      <div key={step.key} className={styles.kpiCard}>
                        <div className={styles.cardHeaderRow}>
                          <span className={styles.kpiLabel}>Bước {idx + 2} · {step.shortLabel}</span>
                          <Badge label={badgeLabel} tone={badgeTone} />
                        </div>
                        <span className={styles.metaText}>{step.summary}</span>
                        <div style={{ marginTop: 4 }}>
                          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => selectSection(step.key)}>
                            {visited ? 'Xem lại phần này' : 'Xem phần này'} →
                          </Button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </Panel>
            )}

            {/* Khu vực C — Việc cần xử lý & Điều kiện hoàn thiện */}
            <Panel
              title="Việc cần xử lý & điều kiện hoàn thiện"
              actions={
                sectionErrors.readiness ? (
                  <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => void reloadStudio()}>
                    Thử tải lại điều kiện
                  </Button>
                ) : (
                  <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => selectSection('review')}>
                    Mở rà soát kế hoạch →
                  </Button>
                )
              }
            >
              <div className={styles.stack}>
                {sectionErrors.readiness ? (
                  <Notice tone="error" title="Chưa thể tải điều kiện phê duyệt">
                    <div>{sectionErrors.readiness}</div>
                    <div style={{ marginTop: 8 }}>
                      <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => void reloadStudio()}>
                        Thử tải lại
                      </Button>
                    </div>
                  </Notice>
                ) : !readiness ? (
                  <Loading label="Đang kiểm tra điều kiện hoàn thiện kế hoạch…" />
                ) : (
                  <>
                    {readinessPresentation.state === 'inconsistent' && (
                      <Notice tone="warning" title="Dữ liệu rà soát chưa nhất quán — cần kiểm tra trước khi gửi duyệt">
                        <div>Hệ thống ghi nhận trạng thái sẵn sàng nhưng vẫn còn {readinessPresentation.blockerCount} điểm chặn cần xác minh. Vui lòng tải lại trước khi gửi duyệt.</div>
                        <div style={{ marginTop: 8 }}>
                          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => void reloadStudio()}>
                            Tải lại dữ liệu rà soát
                          </Button>
                        </div>
                      </Notice>
                    )}

                    {cruise.status === 'CANCELLED' ? (
                      <Notice tone="warning" title="Chuyến du thuyền đã bị hủy">
                        <div className={styles.cardHeaderRow}>
                          <span>
                            Hồ sơ chuyến đã đóng băng ở trạng thái Đã hủy và chỉ còn chế độ lưu trữ/tra cứu; không thể gửi duyệt hoặc mở bán.
                          </span>
                          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => selectSection('review')}>
                            Xem lịch sử rà soát
                          </Button>
                        </div>
                      </Notice>
                    ) : cruise.status === 'COMPLETED' ? (
                      <Notice tone="info" title="Chuyến du thuyền đã hoàn thành">
                        <div className={styles.cardHeaderRow}>
                          <span>Hồ sơ kế hoạch đã kết thúc vòng đời vận hành và được lưu trữ đối chiếu.</span>
                          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => selectSection('review')}>
                            Xem lịch sử rà soát
                          </Button>
                        </div>
                      </Notice>
                    ) : blockerItems.length > 0 ? (
                      <div className={styles.stack} style={{ gap: 8 }}>
                        <strong>Điều kiện ngăn gửi duyệt / phê duyệt ({blockerItems.length})</strong>
                        {blockerItems.map((item, idx) => {
                          const target = mapReadinessIssueToAction(`${item.code} ${item.message}`, actorMode, cruise.status)
                          const messageText = formatFeasibilityIssueVi(item)
                          return (
                            <div key={`${item.code}-${item.entityId ?? idx}`} className={styles.readinessCard}>
                              <div className={styles.cardHeaderRow}>
                                <div className={styles.stack} style={{ gap: 2 }}>
                                  <div className={styles.actionRow}>
                                    <Badge label="Cần bổ sung" tone="error" />
                                    <strong>{target.groupLabel}</strong>
                                  </div>
                                  <span>{messageText}</span>
                                  {target.coordinationNote && (
                                    <span className={styles.metaText}>{target.coordinationNote}</span>
                                  )}
                                </div>
                                {target.canAct && (
                                  <Button
                                    type="button"
                                    tone="secondary"
                                    size="compact"
                                    autoWidth
                                    onClick={() => selectSection(target.section)}
                                  >
                                    {target.actionLabel}
                                  </Button>
                                )}
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    ) : readinessPresentation.state === 'needs-attention' ? (
                      <Notice tone="warning" title="Chưa đạt điều kiện gửi duyệt">
                        <div className={styles.cardHeaderRow}>
                          <span>
                            Hệ thống ghi nhận kế hoạch chưa đủ điều kiện hoàn thiện nhưng chưa trả chi tiết mục chặn. Vui lòng kiểm tra mục Rà soát kế hoạch hoặc tải lại.
                          </span>
                          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => selectSection('review')}>
                            Mở rà soát kế hoạch
                          </Button>
                        </div>
                      </Notice>
                    ) : (
                      <Notice tone="success" title="Không còn điểm chặn lập kế hoạch">
                        <div className={styles.cardHeaderRow}>
                          <span>
                            {cruise.status === 'DRAFT'
                              ? 'Các điều kiện bắt buộc đã được xác minh đạt yêu cầu. Bạn có thể chuyển sang bước rà soát và gửi phê duyệt.'
                              : cruise.status === 'PENDING_APPROVAL'
                                ? 'Hồ sơ đang chờ Quản lý vận hành rà soát và quyết định phê duyệt.'
                                : 'Hồ sơ đã hoàn tất phê duyệt theo quy trình.'}
                          </span>
                          <Button type="button" tone="primary" size="compact" autoWidth onClick={() => selectSection('review')}>
                            {actorMode === 'cm' && cruise.status === 'DRAFT'
                              ? 'Rà soát & gửi duyệt'
                              : actorMode === 'ops' && cruise.status === 'PENDING_APPROVAL'
                                ? 'Rà soát & phê duyệt'
                                : 'Xem rà soát kế hoạch'}
                          </Button>
                        </div>
                      </Notice>
                    )}

                    {warningItems.length > 0 && (
                      <div className={styles.stack} style={{ gap: 8 }}>
                        <div className={styles.alertToggleBar}>
                          <button
                            type="button"
                            className={`${styles.alertToggleBtn} ${styles.alertToggleBtnWarning} ${showOverviewWarnings ? styles.alertToggleBtnActive : ''}`.trim()}
                            aria-expanded={showOverviewWarnings}
                            onClick={() => setShowOverviewWarnings(prev => !prev)}
                          >
                            <span>Lưu ý tham khảo</span>
                            <span className={styles.alertToggleCount}>{warningItems.length}</span>
                            <span className={styles.alertToggleChevron} aria-hidden="true">{showOverviewWarnings ? '▴' : '▾'}</span>
                          </button>
                        </div>
                        {showOverviewWarnings && (
                          <Notice tone="warning" title={`Lưu ý tham khảo (${warningItems.length})`}>
                            <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                              {warningItems.map((w, idx) => (
                                <li key={`warn-${w.code}-${idx}`}>{formatFeasibilityIssueVi(w)}</li>
                              ))}
                            </ul>
                          </Notice>
                        )}
                      </div>
                    )}

                    {/* Khu vực D — Tình trạng chuẩn bị theo nhóm nghiệp vụ */}
                    {readiness.checks.length > 0 && (
                      <div className={styles.stack} style={{ gap: 6 }}>
                        <strong>Tình trạng chuẩn bị theo nhóm nghiệp vụ</strong>
                        <div className={styles.kpiGrid}>
                          {readiness.checks.map(chk => {
                            const st = mapReadinessCheckStatusVi(chk.status)
                            const target = mapReadinessIssueToAction(chk.group, actorMode, cruise.status)
                            const badgeTone = st.tone === 'danger' ? 'error' : st.tone
                            return (
                              <div key={chk.group} className={styles.kpiCard}>
                                <div className={styles.cardHeaderRow}>
                                  <span className={styles.kpiLabel}>{READINESS_GROUP_LABELS[chk.group] ?? target.groupLabel}</span>
                                  <Badge label={st.label} tone={badgeTone} />
                                </div>
                                <span className={styles.metaText}>
                                  {chk.blockerCount > 0 ? `${chk.blockerCount} điểm chặn` : '0 điểm chặn'}
                                  {chk.warningCount > 0 ? ` · ${chk.warningCount} lưu ý` : ''}
                                  {chk.unknownCount > 0 ? ` · ${chk.unknownCount} chưa xác định` : ''}
                                </span>
                                {target.canAct && (
                                  <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => selectSection(target.section)}>
                                    {target.actionLabel}
                                  </Button>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </Panel>

            {/* Khu vực E — Phê duyệt & Lịch sử phản hồi gần nhất */}
            {latestReview && (
              <Panel
                title="Phản hồi rà soát gần nhất"
                actions={
                  <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => selectSection('review')}>
                    Xem lịch sử
                  </Button>
                }
              >
                <div className={styles.readinessCard}>
                  <div className={styles.cardHeaderRow}>
                    <Badge
                      label={REVIEW_DECISION_LABELS[latestReview.decision] ?? 'Đã rà soát'}
                      tone={latestReview.decision === 'APPROVED' ? 'success' : latestReview.decision === 'SUBMITTED' ? 'neutral' : 'warning'}
                    />
                    <span className={styles.metaText}>{formatVnDateTime(latestReview.createdAt)}</span>
                  </div>
                  {latestReview.reason && (
                    <p style={{ margin: '8px 0 0', whiteSpace: 'pre-wrap' }}>{latestReview.reason}</p>
                  )}
                </div>
              </Panel>
            )}

            {sectionErrors.regulations && (
              <Notice tone="error" title="Không thể tải quy định áp dụng">
                <div className={styles.cardHeaderRow}>
                  <span>{sectionErrors.regulations}</span>
                  <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => void reloadStudio()}>
                    Thử tải lại
                  </Button>
                </div>
              </Notice>
            )}

            {regulations.length > 0 && (
              <Panel title={`Quy định áp dụng cho chuyến (${regulations.length})`}>
                <div className={styles.stack} style={{ gap: 6 }}>
                  {regulations.map(reg => (
                    <div key={reg.regulationId} className={styles.readinessCard}>
                      <div className={styles.cardHeaderRow}>
                        <strong>{reg.title}</strong>
                        <Badge label={`${reg.code} · Phiên bản ${reg.version}`} tone="neutral" />
                      </div>
                      <p className={styles.metaText} style={{ margin: '4px 0 0' }}>{reg.body}</p>
                    </div>
                  ))}
                </div>
              </Panel>
            )}
          </div>
        )
      })()}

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
                    setReplaceShipSearch('')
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
                <span className={styles.kpiLabel}>Tàu vận hành</span>
                {(() => {
                  const assignedShip = ships.find(s => s.id === cruise.shipId) ?? null
                  if (assignedShip) {
                    const stLabel =
                      assignedShip.status === 'MAINTENANCE'
                        ? ' · Đang bảo trì'
                        : assignedShip.status === 'INACTIVE'
                          ? ' · Tạm ngưng'
                          : assignedShip.status === 'DECOMMISSIONED'
                            ? ' · Ngừng khai thác'
                            : ''
                    return (
                      <>
                        <span className={styles.kpiValue}>{assignedShip.name} ({assignedShip.code})</span>
                        <span className={styles.metaText}>
                          {assignedShip.operatingCapacity ? `Khai thác tàu: ${assignedShip.operatingCapacity} khách` : 'Đã gán cho chuyến'}
                          {stLabel} · Hiệu lực chuyến: {formatCruiseCapacitySummary(cruise)}
                        </span>
                      </>
                    )
                  }
                  return (
                    <>
                      <span className={styles.kpiValue}>
                        {sectionErrors.ships
                          ? 'Chưa tải được thông tin tàu'
                          : shipsLoaded
                            ? 'Chưa tìm thấy thông tin tàu trong phạm vi hiện tại'
                            : 'Đang đối chiếu tàu vận hành'}
                      </span>
                      <span className={styles.metaText}>Hiệu lực chuyến: {formatCruiseCapacitySummary(cruise)}</span>
                    </>
                  )
                })()}
              </div>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Lịch trình khởi hành → trở về</span>
                <span className={styles.kpiValue}>
                  {formatVnDateTime(cruise.departureAt)} → {formatVnDateTime(cruise.returnAt)}
                </span>
                <span className={styles.metaText}>Mã chuyến: {cruise.code} · {cruise.title}</span>
              </div>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Thời gian mở → đóng bán</span>
                <span className={styles.kpiValue}>
                  {formatVnDateTime(cruise.saleOpenAt)} → {formatVnDateTime(cruise.saleCloseAt)}
                </span>
                <span className={styles.metaText}>Phạm vi: {formatCountryLabel(cruise.scopeCountry)}</span>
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
          key={cruise.id}
          cruise={cruise}
          itinerary={itinerary}
          itineraryError={sectionErrors.itinerary}
          actorKey={actorKey}
          uncertainSnapshot={
            itineraryUncertain
            && itineraryUncertain.cruiseId === cruise.id
            && itineraryUncertain.actorKey === actorKey
              ? itineraryUncertain
              : null
          }
          onSetUncertainSnapshot={setItineraryUncertain}
          onClearFeedback={() => setFeedback(null)}
          onReloadItinerary={async () => {
            const canonical = await getCruiseItinerary({ cruiseId: cruise.id })
            await reloadStudio({ throwOnFailure: true })
            return canonical
          }}
          windows={windows}
          offerings={offerings}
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
          key={cruise.id}
          mode={section}
          actorMode={actorMode}
          initialStopId={programStopId}
          cruise={cruise}
          itinerary={itinerary}
          ports={ports}
          assignments={assignments}
          offerings={offerings}
          windows={windows}
          shoreConfirmations={shoreConfirmations}
          weatherRefs={weatherRefs}
          weatherReviews={weatherReviews}
          weatherError={weatherError}
          crewTeamOptions={crewTeamOptions}
          shoreOfferingCandidates={shoreOfferingCandidates}
          onboardOfferingCandidates={onboardOfferingCandidates}
          canEditTeamsAndAssign={canEditItineraryAndTeams}
          canEditCommercial={canEditCommercial}
          programError={sectionErrors.program}
          assignmentsError={sectionErrors.assignments}
          crewTeamsError={sectionErrors.crewTeams}
          shoreConfirmationsError={sectionErrors.shoreConfirmations}
          shoreCandidatesError={sectionErrors.shoreCandidates}
          onboardCandidatesError={sectionErrors.onboardCandidates}
          onReloadSection={() => {
            loadedDirectoriesRef.current.crewTeamsWindowKey = null
            loadedDirectoriesRef.current.shoreCandidates = false
            loadedDirectoriesRef.current.onboardCandidatesShipId = null
            setSectionReloadTick(t => t + 1)
          }}
          renderAsmPicker={renderAsmPicker}
          renderOpsManagerPicker={renderOpsManagerPicker}
          onSaveTeams={handleSaveTeams}
          onMutated={handleMutated}
        />
      )}

      {(section === 'packages' || section === 'pricing-economics') && (
        <StudioCommercialTab
          key={cruise.id}
          mode={section}
          cruise={activeCruise}
          offerings={offerings}
          packages={packages}
          packagesError={sectionErrors.packages}
          costs={costs}
          costsError={sectionErrors.costs}
          canEditPackages={canEditCommercial}
          canEditPricingAndCosts={canEditItineraryAndTeams}
          canEditActualCosts={actorMode === 'ops' && (activeCruise.status === 'IN_PROGRESS' || activeCruise.status === 'COMPLETED')}
          onReloadDetail={() => reloadStudio()}
          onReloadSection={() => setSectionReloadTick(t => t + 1)}
          onMutated={handleMutated}
        />
      )}

      {section === 'review' && (
        <StudioReviewTab
          key={cruise.id}
          cruise={activeCruise}
          costs={costs}
          readiness={readiness}
          readinessError={sectionErrors.readiness}
          departureReadiness={departureReadiness}
          departureReadinessError={sectionErrors.departureReadiness}
          shipInspection={shipInspection}
          shipInspectionError={sectionErrors.shipInspection}
          syncStatus={syncStatus}
          syncStatusError={sectionErrors.syncStatus}
          offlineReviews={offlineReviews}
          offlineReviewsError={sectionErrors.offlineReviews}
          regulations={regulations}
          regulationsError={sectionErrors.regulations}
          reviewHistory={reviewHistory}
          reviewHistoryError={sectionErrors.reviewHistory}
          actorMode={actorMode}
          actorUserId={actorUserId}
          syncPending={activeSyncPending}
          retryingSync={retryingSync}
          onMarkSyncPending={handleMarkSyncPending}
          onRetrySync={handleRetrySync}
          onReload={() => { void reloadStudio() }}
          onNavigateSection={next => selectSection(next)}
          onMutated={handleMutated}
          visitedSections={actorMode === 'ops' ? activeVisitedSections : undefined}
        />
      )}

      {/* Item 9: OPS Sequential Footer Navigation Bar */}
      {actorMode === 'ops' && (() => {
        const currentIdx = OPS_REVIEW_STEPS.findIndex(s => s.key === section)
        if (currentIdx < 0) return null
        const prevStep = currentIdx > 0 ? OPS_REVIEW_STEPS[currentIdx - 1] : null
        const nextStep = currentIdx < OPS_REVIEW_STEPS.length - 1 ? OPS_REVIEW_STEPS[currentIdx + 1] : null
        const contentStepsCount = OPS_REVIEW_STEPS.length - 1
        const reviewedContentCount = OPS_REVIEW_STEPS.slice(0, contentStepsCount).filter(s => activeVisitedSections.includes(s.key)).length
        return (
          <div className={styles.reviewFlowFooter} aria-label="Điều hướng tuần tự các bước rà soát">
            <div>
              {prevStep ? (
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => selectSection(prevStep.key)}>
                  ← Quay lại: {prevStep.shortLabel}
                </Button>
              ) : (
                <span className={styles.metaText}>Bước đầu tiên · Tổng quan hồ sơ</span>
              )}
            </div>
            <span className={styles.metaText}>
              Bước <strong>{currentIdx + 1}/{OPS_REVIEW_STEPS.length}</strong> · Đã xem <strong>{reviewedContentCount}/{contentStepsCount}</strong> phần hồ sơ
            </span>
            <div>
              {nextStep ? (
                <Button
                  type="button"
                  tone="primary"
                  size="compact"
                  autoWidth
                  onClick={() => selectSection(nextStep.key)}
                >
                  {nextStep.key === 'review'
                    ? 'Hoàn tất xem → Phê duyệt & mở bán'
                    : `Tiếp theo: ${nextStep.shortLabel} →`}
                </Button>
              ) : (
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => selectSection('overview')}>
                  ← Quay lại Tổng quan
                </Button>
              )}
            </div>
          </div>
        )
      })()}

      {/* Batch 02E: Draft Cruise Editing Modal (PATCH /api/cruises/{id} with mandatory If-Match) */}
      {draftEditOpen && (
        <Modal
          title="Chỉnh sửa thông tin bản nháp chuyến"
          onClose={() => { if (!draftBusy) setDraftEditOpen(false) }}
          busy={draftBusy}
          dirty={draftEditDirty}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={draftBusy} onClick={() => setDraftEditOpen(false)}>Hủy</Button>
              <Button type="submit" form="cc-draft-edit-form" tone="primary" autoWidth busy={draftBusy} disabled={!draftEditDirty}>Lưu thay đổi</Button>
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
              const trimmedTitle = draftTitle.trim()
              if (!trimmedTitle || trimmedTitle.length > 200) {
                setDraftError('Vui lòng nhập tên chuyến du thuyền hợp lệ (tối đa 200 ký tự).')
                return
              }
              const maxPaxTrim = draftMaxPax.trim()
              const maxPaxNum = /^\d+$/.test(maxPaxTrim) ? Number(maxPaxTrim) : Number.NaN
              if (!Number.isSafeInteger(maxPaxNum) || maxPaxNum < 1) {
                setDraftError('Sức chứa tối đa phải là số nguyên dương.')
                return
              }
              if (draftCapUpper !== null && maxPaxNum > draftCapUpper) {
                setDraftError(`Số khách tối đa (${maxPaxNum}) vượt trần sức chứa khả thi hiện tại (${draftCapUpper} khách).`)
                return
              }
              if (!draftSaleOpen.trim() || !draftSaleClose.trim()) {
                setDraftError('Vui lòng nhập đầy đủ thời điểm mở bán và đóng bán dự kiến (không được để trống).')
                return
              }
              if (isIncompleteOrInvalidDateSentinel(draftSaleOpen) || isIncompleteOrInvalidDateSentinel(draftSaleClose)) {
                setDraftError('Mốc thời gian mở/đóng bán chưa đầy đủ hoặc không hợp lệ theo giờ Việt Nam (dd/MM/yyyy HH:mm).')
                return
              }
              const openIso = toIctOffsetTimestamp(draftSaleOpen)
              const closeIso = toIctOffsetTimestamp(draftSaleClose)
              if (!openIso || !closeIso) {
                setDraftError('Mốc thời gian mở/đóng bán không hợp lệ theo giờ Việt Nam.')
                return
              }
              if (Date.parse(closeIso) <= Date.parse(openIso)) {
                setDraftError('Thời điểm đóng bán phải sau thời điểm mở bán.')
                return
              }
              const depMs = Date.parse(cruise.departureAt)
              if (Number.isFinite(depMs) && Date.parse(closeIso) > depMs) {
                setDraftError('Thời điểm đóng bán phải trước hoặc bằng thời điểm khởi hành của chuyến.')
                return
              }
              setDraftBusy(true)
              setDraftError(null)
              try {
                await patchCruiseDraft({
                  cruiseId: cruise.id,
                  revision: cruise.revision,
                  body: {
                    title: trimmedTitle,
                    scopeCountry: draftScopeCountry,
                    maxPassengers: maxPaxNum,
                    saleOpenAt: openIso,
                    saleCloseAt: closeIso,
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
                <Field
                  htmlFor="draft-title"
                  label="Tên chuyến du thuyền *"
                  hint="Tối đa 200 ký tự."
                  error={draftTitle.trim().length > 200 ? 'Tên chuyến du thuyền không vượt quá 200 ký tự.' : undefined}
                >
                  <input id="draft-title" type="text" maxLength={200} disabled={draftBusy} value={draftTitle} onChange={e => setDraftTitle(e.target.value)} />
                </Field>
                <Field htmlFor="draft-country" label="Phạm vi quốc gia">
                  <select id="draft-country" disabled={draftBusy} value={draftScopeCountry} onChange={e => setDraftScopeCountry(e.target.value)}>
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
                  hint={`Sức chứa khả dụng hiệu lực hiện tại: ${formatCruiseCapacitySummary(cruise)}${draftCapUpper !== null ? ` · Trần tối đa: ${draftCapUpper} khách.` : '.'}`}
                  error={draftMaxPaxInlineError}
                >
                  <input
                    id="draft-maxpax"
                    type="number"
                    min={1}
                    max={draftCapUpper ?? undefined}
                    disabled={draftBusy}
                    value={draftMaxPax}
                    onChange={e => setDraftMaxPax(e.target.value)}
                  />
                </Field>
              </div>
            </div>
            <div className={styles.readinessCard}>
              <strong>3. Thời gian mở và đóng bán dự kiến</strong>
              <div className={styles.formGrid} style={{ marginTop: 8 }}>
                <Field
                  htmlFor="draft-sale-open"
                  label="Mở bán từ *"
                  error={
                    !draftSaleOpen.trim()
                      ? 'Vui lòng nhập thời điểm mở bán.'
                      : isIncompleteOrInvalidDateSentinel(draftSaleOpen)
                        ? 'Thời điểm mở bán chưa hợp lệ (dd/MM/yyyy HH:mm).'
                        : undefined
                  }
                  hint={formatVietnamDateTimeConfirmation(draftSaleOpen) ?? 'Giờ Việt Nam (24h).'}
                >
                  <CleanCoreDateTimeInput id="draft-sale-open" emitSentinels disabled={draftBusy} value={draftSaleOpen} onChangeLocal={setDraftSaleOpen} />
                </Field>
                <Field
                  htmlFor="draft-sale-close"
                  label="Đóng bán lúc *"
                  error={
                    !draftSaleClose.trim()
                      ? 'Vui lòng nhập thời điểm đóng bán.'
                      : isIncompleteOrInvalidDateSentinel(draftSaleClose)
                        ? 'Thời điểm đóng bán chưa hợp lệ (dd/MM/yyyy HH:mm).'
                        : undefined
                  }
                  hint={formatVietnamDateTimeConfirmation(draftSaleClose) ?? 'Phải sau mở bán và trước hoặc bằng khởi hành.'}
                >
                  <CleanCoreDateTimeInput id="draft-sale-close" emitSentinels disabled={draftBusy} value={draftSaleClose} onChangeLocal={setDraftSaleClose} />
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
            onClose={() => {
              if (!anyReplaceBusy) {
                replacePreviewAbortRef.current?.abort()
                replacePreviewSeqRef.current += 1
                setReplaceOpen(false)
              }
            }}
            busy={anyReplaceBusy}
            dirty={Boolean(replacePreview || confirmInvalidate)}
            large
            footer={
              <div className={styles.modalFooter}>
                <Button
                  type="button"
                  tone="secondary"
                  autoWidth
                  data-overlay-dismiss
                  disabled={anyReplaceBusy}
                  onClick={() => {
                    replacePreviewAbortRef.current?.abort()
                    replacePreviewSeqRef.current += 1
                    setReplaceOpen(false)
                  }}
                >
                  Hủy
                </Button>
                <Button
                  type="button"
                  tone="secondary"
                  autoWidth
                  busy={replacePreviewBusy}
                  disabled={!candidateShipId || replaceCommitBusy}
                  onClick={async () => {
                    if (anyReplaceBusy || !candidateShipId) return
                    replacePreviewAbortRef.current?.abort()
                    const controller = new AbortController()
                    replacePreviewAbortRef.current = controller
                    const seq = ++replacePreviewSeqRef.current
                    const reqShipId = candidateShipId
                    const reqRev = cruise.revision
                    setReplacePreviewBusy(true)
                    setReplaceError(null)
                    try {
                      const prev = await previewShipReplacement({
                        cruiseId: cruise.id,
                        candidateShipId: reqShipId,
                        signal: controller.signal,
                      })
                      if (controller.signal.aborted || seq !== replacePreviewSeqRef.current) return
                      setReplacePreview(prev)
                      setReplacePreviewRevision(reqRev)
                      setConfirmInvalidate(false)
                    } catch (err) {
                      if (controller.signal.aborted || seq !== replacePreviewSeqRef.current) return
                      if (err instanceof CleanCoreApiError && err.kind === 'abort') return
                      setReplaceError(err instanceof CleanCoreApiError ? err.message : 'Không thể xem trước ảnh hưởng thay tàu.')
                    } finally {
                      if (seq === replacePreviewSeqRef.current) setReplacePreviewBusy(false)
                    }
                  }}
                >
                  Xem ảnh hưởng
                </Button>
                <Button
                  type="button"
                  tone="primary"
                  autoWidth
                  busy={replaceCommitBusy}
                  disabled={!canConfirmReplace || replacePreviewBusy}
                  onClick={async () => {
                    if (anyReplaceBusy || !canConfirmReplace) return
                    setReplaceCommitBusy(true)
                    setReplaceError(null)
                    let replaced = false
                    try {
                      await replaceCruiseShip({
                        cruiseId: cruise.id,
                        candidateShipId,
                        confirmInvalidateResources: needsInvalidateConfirm ? confirmInvalidate : undefined,
                        revision: cruise.revision,
                      })
                      replaced = true
                      setReconcileResult(null)
                      setReplaceShipSearch('')
                      setReplaceOpen(false)
                      setReplacePreview(null)
                    } catch (err) {
                      if (err instanceof CleanCoreApiError && (err.kind === 'timeout' || err.kind === 'network')) {
                        setReplaceOpen(false)
                        handleMarkSyncPending(
                          'timeout-unknown',
                          'Chưa xác nhận được kết quả thay tàu do gián đoạn kết nối. Vui lòng bấm "Thử lại đồng bộ" để đối chiếu dữ liệu máy chủ trước khi thao tác lại.',
                        )
                      } else {
                        setReplaceError(err instanceof CleanCoreApiError ? err.message : 'Không thể thay tàu vận hành.')
                      }
                    } finally {
                      setReplaceCommitBusy(false)
                    }
                    if (replaced) {
                      try {
                        await handleMutated('Đã thay tàu vận hành và tải lại toàn bộ dữ liệu hải trình, quỹ phòng, chương trình và dự toán.')
                      } catch {
                        handleMarkSyncPending(
                          'write-unverified',
                          'Đã ghi nhận thay tàu vận hành nhưng chưa tải lại được toàn bộ dữ liệu mới. Vui lòng bấm "Thử lại đồng bộ".',
                        )
                      }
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
              {sectionErrors.ships && (
                <Notice tone="error" title="Không thể tải đầy đủ danh sách tàu thay thế">
                  <div>{sectionErrors.ships}</div>
                  <div style={{ marginTop: 8 }}>
                    <Button
                      type="button"
                      tone="secondary"
                      size="compact"
                      autoWidth
                      onClick={() => {
                        loadedDirectoriesRef.current.ships = false
                        setShipsLoaded(false)
                        setSectionReloadTick(t => t + 1)
                      }}
                    >
                      Thử tải lại đội tàu
                    </Button>
                  </div>
                </Notice>
              )}
              <Field
                htmlFor="replace-ship-search"
                label="Tìm tàu thay thế theo tên hoặc mã"
                hint={`Đã tải ${ships.filter(s => s.id !== cruise.shipId).length} tàu khác trong phạm vi`}
              >
                <input
                  id="replace-ship-search"
                  type="search"
                  placeholder="Nhập mã hoặc tên tàu…"
                  value={replaceShipSearch}
                  onChange={e => setReplaceShipSearch(e.target.value)}
                />
              </Field>
              <Field htmlFor="replace-ship-select" label="Chọn tàu thay thế *">
                <select
                  id="replace-ship-select"
                  value={candidateShipId}
                  onChange={e => {
                    replacePreviewAbortRef.current?.abort()
                    replacePreviewSeqRef.current += 1
                    setCandidateShipId(e.target.value)
                    setReplacePreview(null)
                    setReplacePreviewRevision(null)
                    setConfirmInvalidate(false)
                    setReplaceError(null)
                  }}
                >
                  <option value="">— Chọn tàu thay thế —</option>
                  {ships
                    .filter(s => s.id !== cruise.shipId)
                    .filter(s => {
                      const q = replaceShipSearch.trim()
                      if (!q) return true
                      return s.id === candidateShipId || matchesVietnameseSearch(s.name, q) || matchesVietnameseSearch(s.code, q)
                    })
                    .map(s => {
                      const statusNote =
                        !s.status || s.status === 'ACTIVE'
                          ? ''
                          : s.status === 'MAINTENANCE'
                            ? ' · Đang bảo trì'
                            : s.status === 'INACTIVE'
                              ? ' · Tạm ngưng'
                              : s.status === 'DECOMMISSIONED'
                                ? ' · Ngừng khai thác'
                                : ' · Không sẵn sàng'
                      const capNote = s.operatingCapacity ? ` · sức chứa ${s.operatingCapacity}` : ''
                      return (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.code}{capNote}{statusNote})
                        </option>
                      )
                    })}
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

                const currentCabinCount = cruise.cabinTypes.reduce((sum, ct) => sum + ct.totalInventory, 0)
                const cabinDelta = replacePreview.availableCabinCount - currentCabinCount
                const cabinDeltaLabel = cabinDelta === 0 ? 'không đổi' : cabinDelta > 0 ? `+${cabinDelta} phòng` : `${cabinDelta} phòng`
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
                            {replacePreview.previousShipCode} · {currentCabinCount} phòng · Trần hiện tại: {formatCruiseEffectiveCapacity(cruise)}
                          </span>
                        </div>
                        <div className={styles.kpiCard}>
                          <span className={styles.kpiLabel}>Tàu thay thế</span>
                          <span className={styles.kpiValue}>
                            {candidateShipInfo?.name ?? replacePreview.candidateShipCode}
                          </span>
                          <span className={styles.metaText}>
                            {replacePreview.candidateShipCode} · {replacePreview.availableCabinCount} phòng ({cabinDeltaLabel}) · Sức chứa khả dụng {replacePreview.usableCabinCapacity} khách · Trần {replacePreview.capacityUpperBound} khách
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
                                <strong>Dịch vụ bị gỡ liên kết vị trí trên tàu ({replacePreview.invalidatedOfferingIds.length}):</strong>{' '}
                                {replacePreview.invalidatedOfferingIds.map(id => offeringNameById.get(id) ?? 'Dịch vụ gắn tàu cũ').join(', ')}
                              </span>
                            </div>
                          )}
                          {replacePreview.invalidatedWindowIds.length > 0 && (
                            <div>
                              <span className={styles.metaText}>
                                <strong>Khung giờ phục vụ sẽ bị xóa vĩnh viễn ({replacePreview.invalidatedWindowIds.length}):</strong>{' '}
                                {replacePreview.invalidatedWindowIds.map(id => windowLabelById.get(id) ?? 'Khung giờ gắn tàu cũ').join(', ')}
                              </span>
                            </div>
                          )}
                          {replacePreview.affectedCabinTypeIds.length > 0 && (
                            <div>
                              <span className={styles.metaText}>
                                <strong>Hạng phòng sẽ bị xóa giá đã cấu hình ({replacePreview.affectedCabinTypeIds.length}):</strong>{' '}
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
                              {replacePreview.blockers.map((b, i) => (
                                <li key={i}>{formatShipReplacementBlockerVi(b)}</li>
                              ))}
                            </ul>
                          </Notice>
                        )}

                        {replacePreview.requiredActions.length > 0 && (
                          <div>
                            <span className={styles.metaText}><strong>Hành động cần thực hiện sau khi thay tàu:</strong></span>
                            <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                              {replacePreview.requiredActions.map((a, i) => (
                                <li key={i} className={styles.metaText}>{formatShipReplacementActionVi(a)}</li>
                              ))}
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
                              Tôi xác nhận chấp nhận: gỡ liên kết vị trí của <strong>{replacePreview.invalidatedOfferingIds.length}</strong> dịch vụ, xóa vĩnh viễn <strong>{replacePreview.invalidatedWindowIds.length}</strong> khung giờ phục vụ và xóa giá đã cấu hình của <strong>{replacePreview.affectedCabinTypeIds.length}</strong> hạng phòng không còn tương thích trên tàu mới.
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
