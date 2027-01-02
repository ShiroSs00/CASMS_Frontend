import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  Badge,
  Button,
  CleanCoreDateTimeInput,
  DataTable,
  Empty,
  Field,
  Modal,
  Notice,
  Panel,
  ReferencePicker,
  type ReferencePickerOption,
} from '@/shared/ui'
import { addMinutesToVnDatetimeLocal } from '@/shared/lib/smart-data-entry'
import { formatDeckLabelVi } from '@/shared/lib/clean-core-labels'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { isIncompleteOrInvalidDateSentinel } from '@/shared/lib/clean-core-date-input'
import {
  COVERAGE_MODE_LABELS,
  TEAM_ROLE_LABELS,
  addCruiseOfferingWithRevision,
  assignCruiseManager,
  createOfferingWindow,
  createShoreConfirmation,
  createWeatherReview,
  deleteCruiseOffering,
  deleteCruiseTeam,
  deleteOfferingWindow,
  formatDurationVi,
  formatFeasibilityIssueVi,
  formatLocalDateVi,
  formatSlackVi,
  formatVnDateTime,
  formatVndAmount,
  formatWeatherAvailabilityLabel,
  formatWeatherProviderSourceVi,
  listShoreConfirmationCandidates,
  listStopEligibleActivities,
  patchCruiseOffering,
  patchOfferingWindow,
  previewOfferingWindow,
  refreshWeatherReferences,
  pendingCruiseTeams,
  type TeamSelection,
  resolveAuthoritativeCruiseRevision,
  revokeShoreConfirmation,
  type CoverageMode,
  type CruiseDetail,
  type CruiseItineraryView,
  type CruiseManagerView,
  type CruiseOfferingView,
  type EligibleActivitiesResponse,
  type EligibleActivityItem,
  type OfferingWindowPreviewResponse,
  type OfferingWindowView,
  type ShoreConfirmationCandidateView,
  type ShoreTripConfirmationView,
  type TeamRole,
  type WeatherReferenceView,
  type WeatherReviewView,
  formatWeatherDecisionVi,
} from './planning-api'
import {
  canAssignCruiseRoleForStatus,
  computeNextOfferingWindowSeq,
  evaluateOnboardRateCoverageForCruise,
  formatCrewTeamPlanningBlockerVi,
  resolveDefaultWindowStopId,
  resolveDiscoveryDefaultHeadcount,
  resolveInitialTourWindowCapacity,
  resolveShoreConfirmationOfferingName,
} from './planning-integrity'
import { toIctDateTimeLocal, toIctOffsetTimestamp } from './draft-leg-preview-helpers'
import { sanitizeWeatherTextVi } from './weather-monitoring-api'
import styles from './PlanningWorkspace.module.css'

function formatWeatherWarningVi(raw: string | null | undefined): string | null {
  if (!raw?.trim()) return null
  const withVnDates = raw.replace(
    /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?\b/g,
    match => {
      const formatted = formatVnDateTime(match)
      return formatted && formatted !== '—' ? formatted : match
    },
  )
  return sanitizeWeatherTextVi(withVnDates) || withVnDates
}

export type PlanningCandidatePickerRenderer = (props: {
  selectedId: string | null
  currentAssignedUserId?: string | null
  onSelect: (candidate: { id: string; username: string }) => void
  onSelectionInvalidated?: () => void
}) => ReactNode

export type OpsManagerPickerRenderer = (props: {
  targetRole: 'CRUISE_MANAGER' | 'STAFF_MANAGER'
  selectedId: string | null
  currentAssignedUserId?: string | null
  onSelect: (candidate: { id: string; username: string; role: string }) => void
  onSelectionInvalidated?: () => void
}) => ReactNode

export type EligibleCrewTeamOption = {
  id: string
  contractId: string
  code: string
  name: string
  teamType: TeamRole
  headcount: number
  pricePerDayVnd: number | null
  eligible?: boolean | null
  planningEligible?: boolean | null
  planningBlockerReason?: string | null
}

function formatDeckCodeLabelVi(deckCode: string | null | undefined): string | null {
  return formatDeckLabelVi(null, deckCode)
}

function isoToVnDateYmd(iso: string | null | undefined, subtractMicrosecond = false): string {
  if (!iso) return ''
  const rawMs = Date.parse(iso)
  if (!Number.isFinite(rawMs)) return ''
  const d = new Date(subtractMicrosecond ? rawMs - 1 : rawMs)
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d)
}

export type ShoreOfferingCandidateOption = {
  offeringId: string
  code: string
  name: string
  supplierName: string
  durationMinutes: number | null
  capacity: number | null
  status: string
}

export type OnboardOfferingRateOption = {
  rateId: string
  contractId: string
  contractCode: string
  priceVnd: number
  commissionRate: number
  effectiveFrom: string
  effectiveTo: string
  contractValidFrom: string
  contractValidTo: string
}

export type OnboardOfferingMenuOption = {
  menuId: string
  name: string
  status: string
  effectiveFrom: string
  effectiveTo: string
}

export type OnboardOfferingCandidateOption = {
  placementId: string
  offeringId: string
  offeringCode: string
  offeringName: string
  sourceKind: 'COMMERCIAL' | 'SHIP_INCLUDED'
  shipId: string
  shipAreaId: string | null
  shipAreaName: string | null
  shipAreaStatus?: string | null
  shipAreaUnknown?: boolean
  shipAreaLoadError?: string | null
  deckCode: string | null
  supplierId: string | null
  supplierName: string | null
  operatingConditions: string | null
  operationallyEligible: boolean
  rates: readonly OnboardOfferingRateOption[]
  menus: readonly OnboardOfferingMenuOption[]
  menusLoadError?: string | null
}

const WEATHER_METRIC_LABELS_VI: Readonly<Record<string, string>> = {
  temperature_2m: 'Nhiệt độ',
  temperature: 'Nhiệt độ',
  wind_speed_10m: 'Gió',
  wind_speed: 'Gió',
  windSpeed: 'Gió',
  wind_gusts_10m: 'Gió giật',
  wave_height: 'Sóng',
  waveHeight: 'Sóng',
  precipitation: 'Lượng mưa',
  precipitation_probability: 'Khả năng mưa',
  visibility: 'Tầm nhìn',
}

function formatWeatherValuesVi(
  values: Record<string, unknown>,
  units: Record<string, string>,
): string | null {
  const parts: string[] = []
  for (const [key, val] of Object.entries(values)) {
    const label = WEATHER_METRIC_LABELS_VI[key]
    if (!label) continue
    if (typeof val !== 'number' && typeof val !== 'string') continue
    if (typeof val === 'number' && !Number.isFinite(val)) continue
    const unit = units[key] ? ` ${units[key]}` : ''
    parts.push(`${label}: ${val}${unit}`)
  }
  return parts.length > 0 ? parts.join(' · ') : null
}

export function StudioResourcesTab({
  mode,
  actorMode = 'cm',
  initialStopId,
  cruise,
  itinerary,
  ports = [],
  assignments,
  offerings,
  windows,
  shoreConfirmations = [],
  shoreOfferingCandidates = [],
  onboardOfferingCandidates = [],
  weatherRefs,
  weatherReviews,
  weatherError,
  crewTeamOptions,
  canEditTeamsAndAssign,
  canEditCommercial,
  programError,
  assignmentsError,
  crewTeamsError,
  shoreConfirmationsError,
  shoreCandidatesError,
  onboardCandidatesError,
  onReloadSection,
  renderAsmPicker,
  renderOpsManagerPicker,
  onMutated,
  onSaveTeams,
}: {
  mode: 'resources' | 'program'
  actorMode?: 'cm' | 'asm' | 'ops'
  initialStopId?: string | null
  cruise: CruiseDetail
  itinerary: CruiseItineraryView | null
  ports?: readonly { id: string; code: string; name: string }[]
  assignments: readonly CruiseManagerView[]
  offerings: readonly CruiseOfferingView[]
  windows: readonly OfferingWindowView[]
  shoreConfirmations?: readonly ShoreTripConfirmationView[]
  shoreOfferingCandidates?: readonly ShoreOfferingCandidateOption[]
  onboardOfferingCandidates?: readonly OnboardOfferingCandidateOption[]
  weatherRefs: readonly WeatherReferenceView[]
  weatherReviews: readonly WeatherReviewView[]
  weatherError?: string | null
  crewTeamOptions: readonly EligibleCrewTeamOption[]
  canEditTeamsAndAssign: boolean
  canEditCommercial: boolean
  programError?: string | null
  assignmentsError?: string | null
  crewTeamsError?: string | null
  shoreConfirmationsError?: string | null
  shoreCandidatesError?: string | null
  onboardCandidatesError?: string | null
  onReloadSection?: () => void
  renderAsmPicker?: PlanningCandidatePickerRenderer
  renderOpsManagerPicker?: OpsManagerPickerRenderer
  onMutated: (feedback: string) => Promise<void>
  onSaveTeams: (teams: TeamSelection[]) => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [conflictWindowIds, setConflictWindowIds] = useState<readonly string[]>([])

  const portNameById = new Map(ports.map(p => [p.id, p.name]))
  const portNameByCode = new Map(ports.map(p => [p.code.trim().toUpperCase(), p.name]))
  const formatStopPortName = (stop: { portId?: string | null; portCode: string }): string => {
    const byId = stop.portId ? portNameById.get(stop.portId) : undefined
    const byCode = portNameByCode.get(stop.portCode.trim().toUpperCase())
    const name = byId ?? byCode
    return name ? `${name} (${stop.portCode})` : stop.portCode
  }

  // ASM & OPS manager assignments (scoped by cruise.id without setState in useEffect)
  const [asmSelection, setAsmSelection] = useState<{ cruiseId: string; id: string; username: string } | null>(null)
  const [opsAssignRole, setOpsAssignRole] = useState<'CRUISE_MANAGER' | 'STAFF_MANAGER'>('CRUISE_MANAGER')
  const [opsSelection, setOpsSelection] = useState<{ cruiseId: string; id: string; username: string; role: string } | null>(null)
  const [confirmAssignState, setConfirmAssignState] = useState<{
    cruiseId: string
    assignmentType: 'ACTIVITY_SERVICE_MANAGER' | 'CRUISE_MANAGER' | 'STAFF_MANAGER'
    candidate: { id: string; username: string }
    openedRev: number
  } | null>(null)
  const [assignSyncPending, setAssignSyncPending] = useState<{ cruiseId: string; message: string } | null>(null)
  const [retryingAssignSync, setRetryingAssignSync] = useState(false)
  const [assignFeedback, setAssignFeedback] = useState<{ cruiseId: string; message: string } | null>(null)
  const [recentAssignedState, setRecentAssignedState] = useState<{
    cruiseId: string
    byType: Partial<Record<string, CruiseManagerView>>
  } | null>(null)
  const assignLockRef = useRef(false)

  const selectedAsm = asmSelection?.cruiseId === cruise.id ? asmSelection : null
  const selectedOpsCandidate = opsSelection?.cruiseId === cruise.id ? opsSelection : null
  const confirmAssign = confirmAssignState?.cruiseId === cruise.id ? confirmAssignState : null
  const activeAssignSyncPending = assignSyncPending?.cruiseId === cruise.id ? assignSyncPending : null
  const activeAssignFeedback = assignFeedback?.cruiseId === cruise.id ? assignFeedback.message : null
  const recentAssignedByType = recentAssignedState?.cruiseId === cruise.id ? recentAssignedState.byType : null

  const clearAsmSelection = useCallback(() => {
    setAsmSelection(null)
    setConfirmAssignState(prev => (prev?.assignmentType === 'ACTIVITY_SERVICE_MANAGER' ? null : prev))
  }, [])

  const clearOpsSelection = useCallback(() => {
    setOpsSelection(null)
    setConfirmAssignState(prev =>
      prev && (prev.assignmentType === 'CRUISE_MANAGER' || prev.assignmentType === 'STAFF_MANAGER') ? null : prev,
    )
  }, [])

  // Crew team assignment (keep synced when cruise.teams reloads without synchronous effect setState)
  const serverShipCrewId = cruise.teams.find(t => t.teamRole === 'SHIP_CREW')?.supplierTeamId ?? ''
  const serverHousekeepingId = cruise.teams.find(t => t.teamRole === 'HOUSEKEEPING_CREW')?.supplierTeamId ?? ''
  const shipCrewBaseKey = `${cruise.id}|${serverShipCrewId}`
  const housekeepingBaseKey = `${cruise.id}|${serverHousekeepingId}`
  const [shipCrewDraft, setShipCrewDraft] = useState<{ baseKey: string; value: string } | null>(null)
  const [housekeepingDraft, setHousekeepingDraft] = useState<{ baseKey: string; value: string } | null>(null)
  const shipCrewTeamId = shipCrewDraft?.baseKey === shipCrewBaseKey ? shipCrewDraft.value : serverShipCrewId
  const housekeepingTeamId = housekeepingDraft?.baseKey === housekeepingBaseKey ? housekeepingDraft.value : serverHousekeepingId
  const setShipCrewTeamId = (value: string) => setShipCrewDraft({ baseKey: shipCrewBaseKey, value })
  const setHousekeepingTeamId = (value: string) => setHousekeepingDraft({ baseKey: housekeepingBaseKey, value })

  // Shore Tour Discovery (GET /cruises/{id}/stops/{stopId}/eligible-activities)
  // UXF-01 + Sub-prompt D: Strict stop context, pre-selected from Itinerary jump, AbortController + seq guard
  const stops = itinerary?.stops ?? []
  const [discoveryStopId, setDiscoveryStopId] = useState(initialStopId || stops[0]?.id || '')
  const activeDiscoveryStopId = stops.some(s => s.id === discoveryStopId) ? discoveryStopId : (stops[0]?.id ?? '')
  const [proposedStartLocal, setProposedStartLocal] = useState('')
  const [requestedHeadcount, setRequestedHeadcount] = useState(() => resolveDiscoveryDefaultHeadcount(cruise))
  const [discoveryResult, setDiscoveryResult] = useState<EligibleActivitiesResponse | null>(null)
  const [discoveryContextKey, setDiscoveryContextKey] = useState<string>('')
  const [discovering, setDiscovering] = useState(false)
  const discoverySeqRef = useRef(0)
  const discoveryAbortRef = useRef<AbortController | null>(null)
  const discoveryDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Integrated contextual tour add + window schedule modal (with partial-save recovery)
  const [scheduleTourTarget, setScheduleTourTarget] = useState<EligibleActivityItem | null>(null)
  const [tourWinStart, setTourWinStart] = useState('')
  const [tourWinEnd, setTourWinEnd] = useState('')
  const [tourWinCap, setTourWinCap] = useState('')
  const [partialSavedOffering, setPartialSavedOffering] = useState<CruiseOfferingView | null>(null)
  const [partialSavedRevision, setPartialSavedRevision] = useState<number | null>(null)
  const [tourModalError, setTourModalError] = useState<string | null>(null)
  const [showDiscovery, setShowDiscovery] = useState(Boolean(initialStopId))

  // 02C: Trip-specific shore confirmation modal state (assigned ASM + BE stop candidates)
  const [confirmModalOpen, setConfirmModalOpen] = useState(false)
  const [confStopId, setConfStopId] = useState('')
  const [confOfferingId, setConfOfferingId] = useState('')
  const [confStartsLocal, setConfStartsLocal] = useState('')
  const [confEndsLocal, setConfEndsLocal] = useState('')
  const [confCapacity, setConfCapacity] = useState('')
  const [confSourceRef, setConfSourceRef] = useState('')
  const [confError, setConfError] = useState<string | null>(null)
  const [candidatesReloadTick, setCandidatesReloadTick] = useState(0)
  const candidatesReqKey = confirmModalOpen && confStopId ? `${cruise.id}|${confStopId}|${candidatesReloadTick}` : ''
  const [candidatesState, setCandidatesState] = useState<{
    key: string
    items: readonly ShoreConfirmationCandidateView[]
    error: string | null
  }>({
    key: '',
    items: [],
    error: null,
  })
  const [candidatesSettledKey, setCandidatesSettledKey] = useState('')
  const stopShoreCandidates = candidatesReqKey && candidatesState.key === candidatesReqKey ? candidatesState.items : []
  const stopShoreCandidatesError = candidatesReqKey && candidatesState.key === candidatesReqKey ? candidatesState.error : null
  const stopShoreCandidatesLoading = Boolean(candidatesReqKey) && candidatesSettledKey !== candidatesReqKey

  useEffect(() => {
    if (!candidatesReqKey) return
    const controller = new AbortController()
    listShoreConfirmationCandidates({ cruiseId: cruise.id, stopId: confStopId, signal: controller.signal })
      .then(items => {
        if (!controller.signal.aborted) {
          setCandidatesState({ key: candidatesReqKey, items, error: null })
          setCandidatesSettledKey(candidatesReqKey)
        }
      })
      .catch(err => {
        if (!controller.signal.aborted) {
          const message = err instanceof CleanCoreApiError
            ? err.message
            : 'Không thể tải danh sách hoạt động trên bờ tương thích tại điểm dừng.'
          setCandidatesState({ key: candidatesReqKey, items: [], error: message })
          setCandidatesSettledKey(candidatesReqKey)
        }
      })
    return () => controller.abort()
  }, [candidatesReqKey, confStopId, cruise.id])

  // FE-PLAN-01: Add ONBOARD commercial / SHIP_INCLUDED offering modal + Reassign placement & Edit rate/menu modals
  const [addOnboardOpen, setAddOnboardOpen] = useState(false)
  const [onboardKindFilter, setOnboardKindFilter] = useState<'ALL' | 'COMMERCIAL' | 'SHIP_INCLUDED'>('ALL')
  const [selectedOnboardPlacementId, setSelectedOnboardPlacementId] = useState('')
  const [onboardRateId, setOnboardRateId] = useState('')
  const [onboardMenuId, setOnboardMenuId] = useState('')
  const [onboardCoverageMode, setOnboardCoverageMode] = useState<CoverageMode>('FULL_VOYAGE')
  const [onboardModalError, setOnboardModalError] = useState<string | null>(null)
  const [reassignPlacementTarget, setReassignPlacementTarget] = useState<CruiseOfferingView | null>(null)
  const [reassignPlacementId, setReassignPlacementId] = useState('')
  const [reassignPlacementError, setReassignPlacementError] = useState<string | null>(null)
  const [editOfferingTarget, setEditOfferingTarget] = useState<CruiseOfferingView | null>(null)
  const [editOfferingRateId, setEditOfferingRateId] = useState('')
  const [editOfferingMenuId, setEditOfferingMenuId] = useState('')
  const [editOfferingError, setEditOfferingError] = useState<string | null>(null)

  // Window modal error state (in-modal feedback instead of only top banner)
  const [winModalError, setWinModalError] = useState<string | null>(null)

  const currentDiscoveryKey = `${cruise.id}|${activeDiscoveryStopId}|${proposedStartLocal}|${requestedHeadcount}`
  const isDiscoveryCurrent =
    Boolean(discoveryResult)
    && discoveryResult?.cruiseId === cruise.id
    && discoveryResult?.stopId === activeDiscoveryStopId
    && discoveryContextKey === currentDiscoveryKey

  // Auto-run discovery when jumped contextually from an Itinerary Stop
  useEffect(() => {
    if (mode !== 'program' || !initialStopId || !stops.some(s => s.id === initialStopId)) return
    const controller = new AbortController()
    discoveryAbortRef.current?.abort()
    discoveryAbortRef.current = controller
    const seq = ++discoverySeqRef.current
    const defaultHeadcountStr = resolveDiscoveryDefaultHeadcount(cruise)
    const defaultHeadcountNum = defaultHeadcountStr ? Number(defaultHeadcountStr) : undefined
    const requestKey = `${cruise.id}|${initialStopId}||${defaultHeadcountStr}`
    listStopEligibleActivities({
      cruiseId: cruise.id,
      stopId: initialStopId,
      requestedHeadcount: defaultHeadcountNum,
      signal: controller.signal,
    })
      .then(res => {
        if (controller.signal.aborted || seq !== discoverySeqRef.current) return
        if (res.cruiseId === cruise.id && res.stopId === initialStopId) {
          setShowDiscovery(true)
          setDiscoveryResult(res)
          setDiscoveryContextKey(requestKey)
        }
      })
      .catch(() => {
        // Non-blocking; user can retry explicitly
      })
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, initialStopId, cruise.id])

  useEffect(() => {
    return () => {
      discoveryAbortRef.current?.abort()
      if (discoveryDebounceRef.current !== null) {
        clearTimeout(discoveryDebounceRef.current)
        discoveryDebounceRef.current = null
      }
    }
  }, [])

  function invalidateDiscovery() {
    if (discoveryDebounceRef.current !== null) {
      clearTimeout(discoveryDebounceRef.current)
      discoveryDebounceRef.current = null
    }
    discoveryAbortRef.current?.abort()
    discoverySeqRef.current += 1
    setDiscoveryResult(null)
    setDiscoveryContextKey('')
    setDiscovering(false)
  }

  // Window modal (supports both create & edit)
  const [windowModalOffering, setWindowModalOffering] = useState<CruiseOfferingView | null>(null)
  const [editingWindow, setEditingWindow] = useState<OfferingWindowView | null>(null)
  const [winStopId, setWinStopId] = useState('')
  const [winStartsLocal, setWinStartsLocal] = useState('')
  const [winEndsLocal, setWinEndsLocal] = useState('')
  const [winCapacity, setWinCapacity] = useState(() => resolveDiscoveryDefaultHeadcount(cruise))
  const [winPreview, setWinPreview] = useState<OfferingWindowPreviewResponse | null>(null)

  // Weather review & detail modals
  const [openWeatherReview, setOpenWeatherReview] = useState(false)
  const [openWeatherDetailModal, setOpenWeatherDetailModal] = useState(false)
  const [wxRefId, setWxRefId] = useState('')
  const [wxImpact, setWxImpact] = useState('')
  const [wxDecision, setWxDecision] = useState('MONITOR')
  const [wxReason, setWxReason] = useState('')
  const [weatherModalError, setWeatherModalError] = useState<string | null>(null)

  // R2-P0: Unified confirmation modal for irreversible/destructive program & resource actions
  const [confirmDestructive, setConfirmDestructive] = useState<
    | { kind: 'team'; teamRole: TeamRole }
    | { kind: 'shore-confirmation'; confirmation: ShoreTripConfirmationView; offeringName: string }
    | { kind: 'offering'; offering: CruiseOfferingView }
    | { kind: 'window'; windowItem: OfferingWindowView; offeringName: string }
    | null
  >(null)

  const shipCrewOptions = crewTeamOptions.filter(t => t.teamType === 'SHIP_CREW')
  const housekeepingOptions = crewTeamOptions.filter(t => t.teamType === 'HOUSEKEEPING_CREW')
  const crewTeamById = new Map(crewTeamOptions.map(t => [t.id, t]))
  const windowInferredShoreOfferingIds = windows
    .filter(w => Boolean(w.cruisePortId))
    .map(w => offerings.find(o => o.id === w.cruiseOfferingId)?.offeringId)
    .filter((id): id is string => Boolean(id))
  const shoreOfferingIds = new Set<string>([
    ...shoreOfferingCandidates.map(c => c.offeringId),
    ...shoreConfirmations.map(sc => sc.offeringId),
    ...windowInferredShoreOfferingIds,
    ...(discoveryResult?.activities.map(a => a.offeringId) ?? []),
  ])
  const onboardOfferingIds = new Set<string>(onboardOfferingCandidates.map(c => c.offeringId))

  async function executeConfirmedAssignment() {
    if (!confirmAssign || assignLockRef.current || busy || activeAssignSyncPending) return
    const { assignmentType, candidate, openedRev } = confirmAssign
    if (!candidate.id?.trim() || openedRev !== cruise.revision) {
      setError('Hồ sơ hoặc lựa chọn nhân viên đã thay đổi. Vui lòng chọn lại nhân viên hợp lệ.')
      setConfirmAssignState(null)
      return
    }
    const allowedForActor = canAssignCruiseRoleForStatus(actorMode, assignmentType, cruise.status)
    if (!allowedForActor) {
      setError('Vai trò phân công không hợp lệ với quyền hoặc trạng thái hiện tại của chuyến.')
      setConfirmAssignState(null)
      return
    }
    assignLockRef.current = true
    setBusy(true)
    setError(null)
    try {
      const savedAssignment = await assignCruiseManager({
        cruiseId: cruise.id,
        managerUserId: candidate.id,
        assignmentType,
        revision: cruise.revision,
      })
      const savedWithUsername: CruiseManagerView = {
        ...savedAssignment,
        managerUsername: savedAssignment.managerUsername || candidate.username,
      }
      const roleLabel =
        assignmentType === 'ACTIVITY_SERVICE_MANAGER'
          ? 'Quản lý hoạt động và dịch vụ'
          : assignmentType === 'CRUISE_MANAGER'
            ? 'Quản lý chuyến du thuyền'
            : 'Quản lý nhân sự chuyến'
      setRecentAssignedState(prev => ({
        cruiseId: cruise.id,
        byType: {
          ...(prev?.cruiseId === cruise.id ? prev.byType : {}),
          [assignmentType]: savedWithUsername,
        },
      }))
      setConfirmAssignState(null)
      setAsmSelection(null)
      setOpsSelection(null)
      const successMsg = `Đã phân công ${roleLabel} (${candidate.username}) cho chuyến ${cruise.code}.`
      setAssignFeedback({ cruiseId: cruise.id, message: successMsg })
      try {
        await onMutated(successMsg)
        setAssignSyncPending(null)
      } catch {
        setAssignSyncPending({
          cruiseId: cruise.id,
          message: `Đã gửi lệnh phân công ${roleLabel} (${candidate.username}), nhưng chưa tải lại được danh sách phân công mới nhất. Bấm "Thử lại đồng bộ" (chỉ đọc lại, không gửi lại lệnh phân công).`,
        })
      }
    } catch (err) {
      setConfirmAssignState(null)
      if (err instanceof CleanCoreApiError && err.status === 409) {
        setError(err.message || 'Phát sinh xung đột phân công hoặc tài khoản đã ngừng hoạt động. Hệ thống đang tải lại hồ sơ.')
        onReloadSection?.()
      } else {
        setError(err instanceof CleanCoreApiError ? err.message : 'Không thể phân công nhân sự phụ trách.')
      }
    } finally {
      assignLockRef.current = false
      setBusy(false)
    }
  }

  const selectedTeams: TeamSelection[] = []
  const sc = shipCrewOptions.find(t => t.id === shipCrewTeamId)
  const hk = housekeepingOptions.find(t => t.id === housekeepingTeamId)
  if (sc) selectedTeams.push({ teamRole: 'SHIP_CREW', supplierTeamId: sc.id, contractId: sc.contractId })
  if (hk) selectedTeams.push({ teamRole: 'HOUSEKEEPING_CREW', supplierTeamId: hk.id, contractId: hk.contractId })
  const pending = pendingCruiseTeams(selectedTeams, cruise.teams)
  const pendingHasIneligibleTeam = pending.some(p => {
    const opt = crewTeamOptions.find(t => t.id === p.supplierTeamId)
    return opt?.planningEligible === false
  })
  const assignedIneligibleTeams = cruise.teams
    .map(ct => crewTeamOptions.find(o => o.id === ct.supplierTeamId))
    .filter((o): o is EligibleCrewTeamOption => Boolean(o && o.planningEligible === false))
  const assignedMissingTeams =
    canEditTeamsAndAssign && !crewTeamsError
      ? cruise.teams.filter(ct => !crewTeamById.has(ct.supplierTeamId))
      : []

  async function handleSaveTeams(e: FormEvent) {
    e.preventDefault()
    if (busy || !canEditTeamsAndAssign || pending.length === 0) return
    if (pendingHasIneligibleTeam) {
      setError('Đội ngũ thuê ngoài bạn chọn chưa đáp ứng điều kiện hợp đồng cho khung ngày chuyến. Vui lòng chọn đội khác.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onSaveTeams(pending)
    } finally {
      setBusy(false)
    }
  }

  async function runDiscovery(targetStopId: string, headcountOverride?: string) {
    if (!targetStopId) return
    const effectiveHeadcount = headcountOverride !== undefined ? headcountOverride : requestedHeadcount
    if (proposedStartLocal && (isIncompleteOrInvalidDateSentinel(proposedStartLocal) || !toIctOffsetTimestamp(proposedStartLocal))) {
      setError('Giờ khởi hành tour dự kiến không hợp lệ theo giờ Việt Nam (dd/MM/yyyy HH:mm).')
      return
    }
    discoveryAbortRef.current?.abort()
    const controller = new AbortController()
    discoveryAbortRef.current = controller
    const seq = ++discoverySeqRef.current
    const requestKey = `${cruise.id}|${targetStopId}|${proposedStartLocal}|${effectiveHeadcount}`

    setDiscovering(true)
    setDiscoveryResult(null)
    setDiscoveryContextKey('')
    setError(null)
    try {
      const res = await listStopEligibleActivities({
        cruiseId: cruise.id,
        stopId: targetStopId,
        proposedStartAt: proposedStartLocal ? (toIctOffsetTimestamp(proposedStartLocal) ?? undefined) : undefined,
        requestedHeadcount: effectiveHeadcount ? Number(effectiveHeadcount) : undefined,
        signal: controller.signal,
      })
      if (controller.signal.aborted || seq !== discoverySeqRef.current) return
      if (res.cruiseId !== cruise.id || res.stopId !== targetStopId) {
        setError('Phản hồi tra cứu không khớp với điểm dừng đang chọn. Vui lòng thử lại.')
        return
      }
      setDiscoveryResult(res)
      setDiscoveryContextKey(requestKey)
    } catch (err) {
      if (controller.signal.aborted || seq !== discoverySeqRef.current) return
      if (err instanceof CleanCoreApiError && err.kind === 'abort') return
      setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tra cứu hoạt động bờ phù hợp cho điểm dừng.')
    } finally {
      if (seq === discoverySeqRef.current) setDiscovering(false)
    }
  }

  async function handleDiscoverShoreActivities(e: FormEvent) {
    e.preventDefault()
    await runDiscovery(activeDiscoveryStopId)
  }

  function openScheduleTourModal(item: EligibleActivityItem) {
    if (!isDiscoveryCurrent || !item.placementId || !item.candidateRateId) return
    setScheduleTourTarget(item)
    setPartialSavedOffering(null)
    setPartialSavedRevision(null)
    setTourModalError(null)
    const startIso = item.feasibleIntervalStart ?? item.earliestStartAt
    const durMin = item.requiredTourMinutes ?? 120
    const endIso = startIso
      ? new Date(new Date(startIso).getTime() + durMin * 60_000).toISOString()
      : item.feasibleIntervalEnd
    setTourWinStart(toIctDateTimeLocal(startIso))
    setTourWinEnd(toIctDateTimeLocal(endIso))
    setTourWinCap(resolveInitialTourWindowCapacity(item.confirmedCapacity, requestedHeadcount))
  }

  async function handleConfirmTourAndWindow(e: FormEvent) {
    e.preventDefault()
    if (busy || !scheduleTourTarget) return
    // FE-PLAN-03: Validate ALL window inputs BEFORE Step 1 so we never create an orphaned cruise_offering on invalid dates/capacity!
    if (!tourWinStart || !tourWinEnd || isIncompleteOrInvalidDateSentinel(tourWinStart) || isIncompleteOrInvalidDateSentinel(tourWinEnd)) {
      setTourModalError('Vui lòng nhập đầy đủ giờ bắt đầu và giờ kết thúc hợp lệ theo giờ Việt Nam.')
      return
    }
    const startsIso = toIctOffsetTimestamp(tourWinStart)
    const endsIso = toIctOffsetTimestamp(tourWinEnd)
    if (!startsIso || !endsIso) {
      setTourModalError('Mốc thời gian bắt đầu hoặc kết thúc khung phục vụ không hợp lệ.')
      return
    }
    if (Date.parse(endsIso) <= Date.parse(startsIso)) {
      setTourModalError('Giờ kết thúc khung phục vụ phải sau giờ bắt đầu.')
      return
    }
    const trimmedCap = tourWinCap.trim()
    const parsedCap = /^\d+$/.test(trimmedCap) ? Number(trimmedCap) : Number.NaN
    if (!Number.isSafeInteger(parsedCap) || parsedCap < 1) {
      setTourModalError('Sức chứa khung phục vụ phải là số nguyên dương (>= 1).')
      return
    }
    if (scheduleTourTarget.confirmedCapacity !== null && parsedCap > scheduleTourTarget.confirmedCapacity) {
      setTourModalError(`Sức chứa khung phục vụ (${parsedCap}) vượt quá mức đối tác đã xác nhận (${scheduleTourTarget.confirmedCapacity} khách).`)
      return
    }
    setBusy(true)
    setTourModalError(null)
    let savedOffering = partialSavedOffering
    let authoritativeRev = partialSavedRevision ?? cruise.revision
    try {
      if (!savedOffering) {
        if (!scheduleTourTarget.placementId || !scheduleTourTarget.candidateRateId) return
        const created = await addCruiseOfferingWithRevision({
          cruiseId: cruise.id,
          offeringId: scheduleTourTarget.offeringId,
          placementId: scheduleTourTarget.placementId,
          rateId: scheduleTourTarget.candidateRateId,
          coverageMode: 'SCHEDULED_WINDOWS',
          revision: authoritativeRev,
        })
        savedOffering = created.offering
        setPartialSavedOffering(savedOffering)
        // Batch 01A/01B: Never guess revision (+1); read canonical X-Cruise-Revision/ETag or canonical GET readback
        authoritativeRev = await resolveAuthoritativeCruiseRevision({
          cruiseId: cruise.id,
          headerRevision: created.cruiseRevision,
        })
        setPartialSavedRevision(authoritativeRev)
      } else {
        // On retry, resolve latest authoritative revision before creating window (never duplicate offering)
        authoritativeRev = await resolveAuthoritativeCruiseRevision({
          cruiseId: cruise.id,
          headerRevision: partialSavedRevision,
        })
        setPartialSavedRevision(authoritativeRev)
      }
      await createOfferingWindow({
        cruiseId: cruise.id,
        cruiseOfferingId: savedOffering.id,
        cruisePortId: activeDiscoveryStopId || null,
        seq: computeNextOfferingWindowSeq(windows, savedOffering.id),
        startsAt: startsIso,
        endsAt: endsIso,
        capacity: parsedCap,
        revision: authoritativeRev,
      })
      const name = scheduleTourTarget.offeringName
      setScheduleTourTarget(null)
      setPartialSavedOffering(null)
      setPartialSavedRevision(null)
      await onMutated(`Đã thêm "${name}" và lưu khung giờ phục vụ vào chương trình chuyến.`)
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.kind === 'timeout') {
        setTourModalError('Hết thời gian chờ phản hồi từ máy chủ — kết quả lưu có thể đã được ghi nhận. Hệ thống đang tải lại dữ liệu chính thức để bạn kiểm tra trước khi thử lại.')
        await onMutated('Đã tải lại dữ liệu chương trình sau khi hết thời gian chờ.')
      } else if (err instanceof CleanCoreApiError && (err.status === 409 || err.status === 428)) {
        const msg = err.message
        setPartialSavedRevision(null)
        if (savedOffering) {
          setTourModalError(`Dịch vụ "${scheduleTourTarget.offeringName}" đã được tạo nháp nhưng hồ sơ chuyến vừa có thay đổi phiên bản (${msg}). Hệ thống đã tải lại phiên bản mới nhất — vui lòng kiểm tra trước khi thử lưu khung giờ hoặc gỡ bản nháp.`)
        } else {
          setTourModalError(`${msg} Hệ thống đã tải lại phiên bản mới nhất — vui lòng kiểm tra thay đổi trước khi thao tác lại.`)
        }
        await onMutated('Đã tải lại hồ sơ chuyến phiên bản mới nhất.')
      } else {
        const msg = err instanceof CleanCoreApiError ? err.message : 'Không thể lưu khung phục vụ cho hoạt động.'
        if (savedOffering) {
          setTourModalError(`Dịch vụ "${scheduleTourTarget.offeringName}" đã được tạo nháp nhưng lưu khung giờ thất bại: ${msg}. Hãy điều chỉnh khung giờ rồi thử lưu khung giờ hoặc gỡ dịch vụ nháp này.`)
          await onMutated('Đã đồng bộ dịch vụ nháp chưa có khung giờ.')
        } else {
          setTourModalError(msg)
        }
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleDiscardPartialTour() {
    if (busy || !partialSavedOffering) return
    setBusy(true)
    setTourModalError(null)
    try {
      // Batch 01A/01B: Resolve canonical revision from server (never cruise.revision + 1)
      const rev = await resolveAuthoritativeCruiseRevision({
        cruiseId: cruise.id,
        headerRevision: partialSavedRevision,
      })
      await deleteCruiseOffering({
        cruiseId: cruise.id,
        cruiseOfferingId: partialSavedOffering.id,
        revision: rev,
      })
      setPartialSavedOffering(null)
      setPartialSavedRevision(null)
      setScheduleTourTarget(null)
      await onMutated('Đã gỡ dịch vụ nháp chưa có khung giờ.')
    } catch (err) {
      setTourModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể gỡ dịch vụ nháp.')
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteTeam(teamRole: TeamRole) {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await deleteCruiseTeam({ cruiseId: cruise.id, teamRole, revision: cruise.revision })
      // FE-PLAN-06: Sync team picker state immediately after removing team so stale selection isn't left behind
      if (teamRole === 'SHIP_CREW') setShipCrewTeamId('')
      if (teamRole === 'HOUSEKEEPING_CREW') setHousekeepingTeamId('')
      await onMutated(`Đã gỡ ${TEAM_ROLE_LABELS[teamRole]} khỏi hồ sơ chuyến và cập nhật lại chi phí, dự toán.`)
    } catch (err) {
      setError(err instanceof CleanCoreApiError ? err.message : 'Không thể gỡ đội ngũ thuê ngoài.')
    } finally {
      setBusy(false)
    }
  }

  async function handleCreateShoreConfirmation(e: FormEvent) {
    e.preventDefault()
    if (busy || !confStopId || !confOfferingId || !confStartsLocal || !confEndsLocal) {
      setConfError('Vui lòng chọn điểm dừng, hoạt động và khung giờ xác nhận.')
      return
    }
    const targetStop = stops.find(s => s.id === confStopId) ?? null
    if (targetStop && (!targetStop.earliestDisembarkAt || !targetStop.allAboardDeadlineAt)) {
      setConfError('Điểm dừng này chưa cấu hình đầy đủ giờ xuống bờ và hạn trở lại tàu.')
      return
    }
    if (isIncompleteOrInvalidDateSentinel(confStartsLocal) || isIncompleteOrInvalidDateSentinel(confEndsLocal)) {
      setConfError('Mốc thời gian bắt đầu hoặc kết thúc xác nhận không hợp lệ theo giờ Việt Nam.')
      return
    }
    const startsIso = toIctOffsetTimestamp(confStartsLocal)
    const endsIso = toIctOffsetTimestamp(confEndsLocal)
    if (!startsIso || !endsIso) {
      setConfError('Mốc thời gian bắt đầu hoặc kết thúc xác nhận không hợp lệ.')
      return
    }
    if (Date.parse(endsIso) <= Date.parse(startsIso)) {
      setConfError('Giờ kết thúc xác nhận phải sau giờ bắt đầu.')
      return
    }
    const trimmedCap = confCapacity.trim()
    const cap = /^\d+$/.test(trimmedCap) ? Number(trimmedCap) : Number.NaN
    if (!Number.isSafeInteger(cap) || cap < 1) {
      setConfError('Sức chứa xác nhận phải là số nguyên dương.')
      return
    }
    const candidateCapLimit =
      stopShoreCandidates.find(c => c.offeringId === confOfferingId)?.capacity
      ?? shoreOfferingCandidates.find(c => c.offeringId === confOfferingId)?.capacity
      ?? null
    if (candidateCapLimit !== null && cap > candidateCapLimit) {
      setConfError(`Sức chứa xác nhận (${cap}) vượt quá mức khai báo của hoạt động (${candidateCapLimit} khách).`)
      return
    }
    const trimmedRef = confSourceRef.trim()
    if (!trimmedRef) {
      setConfError('Vui lòng nhập nguồn xác nhận (email / văn bản).')
      return
    }
    if (trimmedRef.length > 500) {
      setConfError('Nguồn xác nhận không được vượt quá 500 ký tự.')
      return
    }
    setBusy(true)
    setConfError(null)
    try {
      await createShoreConfirmation({
        cruiseId: cruise.id,
        body: {
          cruisePortId: confStopId,
          offeringId: confOfferingId,
          confirmedStartsAt: startsIso,
          confirmedEndsAt: endsIso,
          confirmedCapacity: cap,
          sourceReference: trimmedRef,
        },
      })
      setConfirmModalOpen(false)
      invalidateDiscovery()
      await onMutated('Đã ghi nhận xác nhận cung ứng trên bờ cho chuyến. Kết quả tra cứu khả thi đã được làm mới.')
    } catch (err) {
      setConfError(err instanceof CleanCoreApiError ? err.message : 'Không thể tạo xác nhận cung ứng trên bờ.')
    } finally {
      setBusy(false)
    }
  }

  async function handleAddOnboardOffering(e: FormEvent) {
    e.preventDefault()
    if (busy || !canEditCommercial) return
    const candidate = onboardOfferingCandidates.find(c => c.placementId === selectedOnboardPlacementId)
    if (!candidate) {
      setOnboardModalError('Vui lòng chọn dịch vụ hoặc hoạt động đã bố trí trên tàu.')
      return
    }
    if (offerings.some(o => o.offeringId === candidate.offeringId)) {
      setOnboardModalError(`"${candidate.offeringName}" đã có trong chương trình chuyến.`)
      return
    }
    if (candidate.sourceKind === 'COMMERCIAL') {
      const selectedRate = candidate.rates.find(r => r.rateId === onboardRateId)
      if (!selectedRate) {
        setOnboardModalError('Vui lòng chọn biểu giá đã phê duyệt cho dịch vụ thương mại.')
        return
      }
      const depDateVn = isoToVnDateYmd(cruise.departureAt)
      const retDateVn = isoToVnDateYmd(cruise.returnAt, true)
      if (depDateVn && retDateVn) {
        const cov = evaluateOnboardRateCoverageForCruise({
          effectiveFrom: selectedRate.effectiveFrom,
          effectiveTo: selectedRate.effectiveTo,
          contractValidFrom: selectedRate.contractValidFrom,
          contractValidTo: selectedRate.contractValidTo,
          cruiseDepartureDateVn: depDateVn,
          cruiseReturnDateVn: retDateVn,
          coverageMode: onboardCoverageMode,
        })
        if (!cov.compatible) {
          setOnboardModalError(cov.reason ?? 'Biểu giá chưa tương thích với thời gian chuyến.')
          return
        }
      }
    }
    setBusy(true)
    setOnboardModalError(null)
    try {
      await addCruiseOfferingWithRevision({
        cruiseId: cruise.id,
        offeringId: candidate.offeringId,
        placementId: candidate.placementId,
        rateId: candidate.sourceKind === 'COMMERCIAL' ? onboardRateId : null,
        menuId: candidate.sourceKind === 'COMMERCIAL' && onboardMenuId ? onboardMenuId : null,
        coverageMode: onboardCoverageMode,
        revision: cruise.revision,
      })
      setAddOnboardOpen(false)
      await onMutated(
        candidate.sourceKind === 'SHIP_INCLUDED'
          ? `Đã thêm hoạt động chung "${candidate.offeringName}" vào chương trình chuyến.`
          : `Đã thêm dịch vụ trên tàu "${candidate.offeringName}" vào chương trình chuyến.`,
      )
    } catch (err) {
      setOnboardModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể thêm dịch vụ/hoạt động trên tàu.')
    } finally {
      setBusy(false)
    }
  }

  async function handleReassignPlacement(e: FormEvent) {
    e.preventDefault()
    if (busy || !canEditCommercial || !reassignPlacementTarget) return
    if (!reassignPlacementId) {
      setReassignPlacementError('Vui lòng chọn vị trí bố trí hợp lệ trên tàu hiện tại.')
      return
    }
    setBusy(true)
    setReassignPlacementError(null)
    try {
      await patchCruiseOffering({
        cruiseId: cruise.id,
        cruiseOfferingId: reassignPlacementTarget.id,
        placementId: reassignPlacementId,
        revision: cruise.revision,
      })
      const offName = reassignPlacementTarget.offeringName
      setReassignPlacementTarget(null)
      setReassignPlacementId('')
      await onMutated(`Đã gắn lại vị trí trên tàu cho "${offName}".`)
    } catch (err) {
      setReassignPlacementError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật vị trí bố trí trên tàu.')
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveOfferingRateMenu(e: FormEvent) {
    e.preventDefault()
    if (busy || !canEditCommercial || !editOfferingTarget) return
    const cand = onboardOfferingCandidates.find(c => c.placementId === editOfferingTarget.placementId) ?? null
    if (!cand || cand.sourceKind !== 'COMMERCIAL') {
      setEditOfferingError('Không tìm thấy thông tin biểu giá khả dụng cho dịch vụ này.')
      return
    }
    const selectedRate = cand.rates.find(r => r.rateId === editOfferingRateId) ?? null
    if (!selectedRate) {
      setEditOfferingError('Vui lòng chọn biểu giá thương mại đã phê duyệt.')
      return
    }
    const depDateVn = isoToVnDateYmd(cruise.departureAt)
    const retDateVn = isoToVnDateYmd(cruise.returnAt, true)
    if (depDateVn && retDateVn) {
      const cov = evaluateOnboardRateCoverageForCruise({
        effectiveFrom: selectedRate.effectiveFrom,
        effectiveTo: selectedRate.effectiveTo,
        contractValidFrom: selectedRate.contractValidFrom,
        contractValidTo: selectedRate.contractValidTo,
        cruiseDepartureDateVn: depDateVn,
        cruiseReturnDateVn: retDateVn,
        coverageMode: editOfferingTarget.coverageMode,
      })
      if (!cov.compatible) {
        setEditOfferingError(cov.reason ?? 'Biểu giá không tương thích với chế độ bao phủ hiện tại.')
        return
      }
    }
    setBusy(true)
    setEditOfferingError(null)
    setConflictWindowIds([])
    const menuChanged = editOfferingMenuId !== (editOfferingTarget.menuId ?? '')
    const clearingMenu = menuChanged && !editOfferingMenuId && Boolean(editOfferingTarget.menuId)
    try {
      await patchCruiseOffering({
        cruiseId: cruise.id,
        cruiseOfferingId: editOfferingTarget.id,
        rateId: selectedRate.rateId,
        ...(clearingMenu
          ? { menuId: null, clearMenu: true }
          : menuChanged && editOfferingMenuId
            ? { menuId: editOfferingMenuId }
            : {}),
        revision: cruise.revision,
      })
      const offName = editOfferingTarget.offeringName
      setEditOfferingTarget(null)
      setEditOfferingRateId('')
      setEditOfferingMenuId('')
      await onMutated(`Đã cập nhật biểu giá và thực đơn cho "${offName}". Giá các gói dịch vụ liên quan đã được hệ thống tính lại tự động.`)
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.code === 'OFFERING_UPDATE_WINDOW_CONFLICT') {
        const ids = (err.blockers ?? []).map(b => b.entityId).filter((id): id is string => Boolean(id))
        setConflictWindowIds(ids)
        setEditOfferingError('Không thể đổi biểu giá vì có khung phục vụ hiện tại nằm ngoài thời hạn hiệu lực của biểu giá mới.')
      } else {
        setEditOfferingError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật biểu giá hoặc thực đơn.')
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleRevokeShoreConfirmation(confId: string) {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await revokeShoreConfirmation({ cruiseId: cruise.id, confirmationId: confId })
      invalidateDiscovery()
      await onMutated('Đã thu hồi xác nhận cung ứng trên bờ (lịch sử được bảo toàn). Kết quả tra cứu khả thi cần được kiểm tra lại.')
    } catch (err) {
      setError(err instanceof CleanCoreApiError ? err.message : 'Không thể thu hồi xác nhận cung ứng.')
    } finally {
      setBusy(false)
    }
  }

  async function handleToggleCoverageMode(off: CruiseOfferingView, nextMode: CoverageMode) {
    if (busy) return
    setBusy(true)
    setError(null)
    setConflictWindowIds([])
    try {
      await patchCruiseOffering({
        cruiseId: cruise.id,
        cruiseOfferingId: off.id,
        coverageMode: nextMode,
        revision: cruise.revision,
      })
      await onMutated(`Đã chuyển chế độ bao phủ của "${off.offeringName}" sang ${COVERAGE_MODE_LABELS[nextMode]}.`)
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.code === 'OFFERING_UPDATE_WINDOW_CONFLICT') {
        const ids = (err.blockers ?? []).map(b => b.entityId).filter((id): id is string => Boolean(id))
        setConflictWindowIds(ids)
        setError('Không thể đổi đơn giá hoặc chế độ bao phủ vì có khung phục vụ hiện tại bị xung đột. Vui lòng chỉnh sửa hoặc gỡ các khung được đánh dấu trước khi thử lại.')
      } else {
        setError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật dịch vụ chương trình.')
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteOffering(off: CruiseOfferingView) {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await deleteCruiseOffering({ cruiseId: cruise.id, cruiseOfferingId: off.id, revision: cruise.revision })
      await onMutated(`Đã gỡ "${off.offeringName}" khỏi chương trình chuyến.`)
    } catch (err) {
      setError(err instanceof CleanCoreApiError ? err.message : 'Không thể gỡ dịch vụ khỏi chương trình (kiểm tra xem dịch vụ còn nằm trong gói hoặc khung phục vụ không).')
    } finally {
      setBusy(false)
    }
  }

  async function handlePreviewWindow() {
    if (!windowModalOffering || busy) return
    if (shoreOfferingIds.has(windowModalOffering.offeringId) && !winStopId) {
      setWinModalError('Hoạt động trên bờ bắt buộc gắn với một điểm dừng trên hải trình.')
      return
    }
    if (!winStartsLocal || !winEndsLocal || isIncompleteOrInvalidDateSentinel(winStartsLocal) || isIncompleteOrInvalidDateSentinel(winEndsLocal)) {
      setWinModalError('Vui lòng nhập đầy đủ giờ bắt đầu và giờ kết thúc hợp lệ theo giờ Việt Nam.')
      return
    }
    const startsIso = toIctOffsetTimestamp(winStartsLocal)
    const endsIso = toIctOffsetTimestamp(winEndsLocal)
    if (!startsIso || !endsIso) {
      setWinModalError('Mốc thời gian bắt đầu hoặc kết thúc khung phục vụ không hợp lệ.')
      return
    }
    if (Date.parse(endsIso) <= Date.parse(startsIso)) {
      setWinModalError('Giờ kết thúc khung phục vụ phải sau giờ bắt đầu.')
      return
    }
    const trimmedCap = winCapacity.trim()
    const parsedCap = /^\d+$/.test(trimmedCap) ? Number(trimmedCap) : Number.NaN
    if (!Number.isSafeInteger(parsedCap) || parsedCap <= 0) {
      setWinModalError('Sức chứa khung phục vụ phải là số nguyên dương (>= 1).')
      return
    }
    setBusy(true)
    setWinModalError(null)
    setError(null)
    try {
      const res = await previewOfferingWindow({
        cruiseId: cruise.id,
        cruiseOfferingId: windowModalOffering.id,
        cruisePortId: winStopId || null,
        startsAt: startsIso,
        endsAt: endsIso,
        capacity: parsedCap,
        excludeWindowId: editingWindow?.id ?? null,
      })
      setWinPreview(res)
    } catch (err) {
      setWinModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể kiểm tra khả thi khung phục vụ.')
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveWindow(e: FormEvent) {
    e.preventDefault()
    if (!windowModalOffering || busy) return
    if (shoreOfferingIds.has(windowModalOffering.offeringId) && !winStopId) {
      setWinModalError('Hoạt động trên bờ bắt buộc gắn với một điểm dừng trên hải trình.')
      return
    }
    if (!winStartsLocal || !winEndsLocal || isIncompleteOrInvalidDateSentinel(winStartsLocal) || isIncompleteOrInvalidDateSentinel(winEndsLocal)) {
      setWinModalError('Vui lòng nhập đầy đủ giờ bắt đầu và giờ kết thúc hợp lệ theo giờ Việt Nam.')
      return
    }
    const startsIso = toIctOffsetTimestamp(winStartsLocal)
    const endsIso = toIctOffsetTimestamp(winEndsLocal)
    if (!startsIso || !endsIso) {
      setWinModalError('Vui lòng nhập đầy đủ giờ bắt đầu và giờ kết thúc hợp lệ theo giờ Việt Nam.')
      return
    }
    if (Date.parse(endsIso) <= Date.parse(startsIso)) {
      setWinModalError('Giờ kết thúc khung phục vụ phải sau giờ bắt đầu.')
      return
    }
    const trimmedCap = winCapacity.trim()
    const parsedCap = /^\d+$/.test(trimmedCap) ? Number(trimmedCap) : Number.NaN
    if (!Number.isSafeInteger(parsedCap) || parsedCap <= 0) {
      setWinModalError('Sức chứa khung phục vụ phải là số nguyên dương (>= 1).')
      return
    }
    setBusy(true)
    setWinModalError(null)
    setError(null)
    try {
      if (editingWindow) {
        const clearingPort = Boolean(editingWindow.cruisePortId) && !winStopId
        await patchOfferingWindow({
          cruiseId: cruise.id,
          windowId: editingWindow.id,
          cruisePortId: winStopId || null,
          ...(clearingPort ? { clearCruisePort: true } : {}),
          startsAt: startsIso,
          endsAt: endsIso,
          capacity: parsedCap,
          revision: cruise.revision,
        })
      } else {
        // FE-PLAN-02: Always use max(existing seq) + 1 so deleting an earlier window never causes 409 UNIQUE(cruise_offering_id, seq) collision!
        const nextSeq = computeNextOfferingWindowSeq(windows, windowModalOffering.id)
        await createOfferingWindow({
          cruiseId: cruise.id,
          cruiseOfferingId: windowModalOffering.id,
          cruisePortId: winStopId || null,
          seq: nextSeq,
          startsAt: startsIso,
          endsAt: endsIso,
          capacity: parsedCap,
          revision: cruise.revision,
        })
      }
      const label = editingWindow ? 'Đã cập nhật khung phục vụ' : 'Đã lưu khung phục vụ'
      const offName = windowModalOffering.offeringName
      setWindowModalOffering(null)
      setEditingWindow(null)
      setWinPreview(null)
      setWinModalError(null)
      await onMutated(`${label} cho "${offName}".`)
    } catch (err) {
      setWinModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể lưu khung phục vụ.')
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteWindow(win: OfferingWindowView) {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await deleteOfferingWindow({ cruiseId: cruise.id, windowId: win.id, revision: cruise.revision })
      setConflictWindowIds(prev => prev.filter(id => id !== win.id))
      await onMutated('Đã gỡ khung phục vụ.')
    } catch (err) {
      setError(err instanceof CleanCoreApiError ? err.message : 'Không thể gỡ khung phục vụ.')
    } finally {
      setBusy(false)
    }
  }

  async function handleRefreshWeather() {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await refreshWeatherReferences({ cruiseId: cruise.id })
      await onMutated('Đã làm mới dữ liệu tham chiếu thời tiết cho các điểm dừng và chặng di chuyển.')
    } catch (err) {
      setError(err instanceof CleanCoreApiError ? err.message : 'Không thể làm mới dữ liệu thời tiết.')
    } finally {
      setBusy(false)
    }
  }

  async function handleCreateWeatherReview(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (!wxImpact.trim() || !wxReason.trim()) {
      setWeatherModalError('Vui lòng nhập nhận định ảnh hưởng và lý do quyết định đánh giá thời tiết.')
      return
    }
    setBusy(true)
    setError(null)
    setWeatherModalError(null)
    try {
      await createWeatherReview({
        cruiseId: cruise.id,
        weatherReferenceId: wxRefId || null,
        observedImpact: wxImpact,
        decision: wxDecision,
        reason: wxReason,
        revision: cruise.revision,
      })
      setOpenWeatherReview(false)
      setWeatherModalError(null)
      await onMutated('Đã ghi nhận đánh giá thời tiết theo thẩm quyền.')
    } catch (err) {
      setWeatherModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể lưu đánh giá thời tiết.')
    } finally {
      setBusy(false)
    }
  }

  const resolveActiveAssignment = (type: 'CRUISE_MANAGER' | 'ACTIVITY_SERVICE_MANAGER' | 'STAFF_MANAGER'): CruiseManagerView | null => {
    const serverMatch = assignments.find(a => a.active && a.assignmentType === type) ?? null
    const recentMatch = recentAssignedByType?.[type] ?? null
    if (serverMatch && recentMatch && serverMatch.managerUserId === recentMatch.managerUserId) {
      return {
        ...serverMatch,
        managerUsername: serverMatch.managerUsername || recentMatch.managerUsername,
      }
    }
    return serverMatch ?? recentMatch
  }

  const activeAsmAssignment = resolveActiveAssignment('ACTIVITY_SERVICE_MANAGER')

  return (
    <div className={styles.stack}>
      {error && <Notice tone="error" title="Thao tác chưa hoàn tất">{error}</Notice>}
      {mode === 'resources' && assignmentsError && (
        <Notice tone="error" title="Không thể tải danh sách phân công phụ trách">
          <div className={styles.cardHeaderRow}>
            <span>{assignmentsError}</span>
            {onReloadSection && (
              <Button type="button" tone="secondary" size="compact" autoWidth onClick={onReloadSection}>
                Thử tải lại
              </Button>
            )}
          </div>
        </Notice>
      )}
      {mode === 'resources' && crewTeamsError && (
        <Notice tone="error" title="Không thể tải danh sách đội nhân sự">
          <div className={styles.cardHeaderRow}>
            <span>{crewTeamsError}</span>
            {onReloadSection && (
              <Button type="button" tone="secondary" size="compact" autoWidth onClick={onReloadSection}>
                Thử tải lại
              </Button>
            )}
          </div>
        </Notice>
      )}
      {mode === 'program' && shoreConfirmationsError && (
        <Notice tone="error" title="Không thể tải xác nhận cung ứng trên bờ">
          <div className={styles.cardHeaderRow}>
            <span>{shoreConfirmationsError}</span>
            {onReloadSection && (
              <Button type="button" tone="secondary" size="compact" autoWidth onClick={onReloadSection}>
                Thử tải lại
              </Button>
            )}
          </div>
        </Notice>
      )}
      {mode === 'program' && shoreCandidatesError && (
        <Notice tone="error" title="Không thể tải danh mục hoạt động trên bờ">
          <div className={styles.cardHeaderRow}>
            <span>{shoreCandidatesError}</span>
            {onReloadSection && (
              <Button type="button" tone="secondary" size="compact" autoWidth onClick={onReloadSection}>
                Thử tải lại
              </Button>
            )}
          </div>
        </Notice>
      )}
      {mode === 'program' && onboardCandidatesError && (
        <Notice tone="error" title="Không thể tải danh mục dịch vụ & hoạt động trên tàu">
          <div className={styles.cardHeaderRow}>
            <span>{onboardCandidatesError}</span>
            {onReloadSection && (
              <Button type="button" tone="secondary" size="compact" autoWidth onClick={onReloadSection}>
                Thử tải lại
              </Button>
            )}
          </div>
        </Notice>
      )}

      {/* PL-08: Assignment & Rental Teams (Resources workspace only) */}
      {mode === 'resources' && (() => {
        const activeCmAssignment = resolveActiveAssignment('CRUISE_MANAGER')
        const activeStaffAssignment = resolveActiveAssignment('STAFF_MANAGER')
        const canCmAssignAsm = canAssignCruiseRoleForStatus(actorMode, 'ACTIVITY_SERVICE_MANAGER', cruise.status)
        const canOpsAssignCm = canAssignCruiseRoleForStatus(actorMode, 'CRUISE_MANAGER', cruise.status)
        const canOpsAssignStaff = canAssignCruiseRoleForStatus(actorMode, 'STAFF_MANAGER', cruise.status)
        const effectiveOpsRole: 'CRUISE_MANAGER' | 'STAFF_MANAGER' =
          opsAssignRole === 'CRUISE_MANAGER' && !canOpsAssignCm ? 'STAFF_MANAGER' : opsAssignRole
        const currentOpsAssignee =
          effectiveOpsRole === 'CRUISE_MANAGER' ? activeCmAssignment : activeStaffAssignment
        const assignedTeamCount = cruise.teams.length
        const isPostDraftEditableStaffOnly =
          cruise.status !== 'DRAFT' && cruise.status !== 'CANCELLED' && cruise.status !== 'COMPLETED'

        return (
      <>
      <div className={styles.readinessCard} aria-label="Tóm tắt nhanh nhóm nguồn lực">
        <div className={styles.cardHeaderRow}>
          <div className={styles.actionRow} style={{ flexWrap: 'wrap', gap: 8 }}>
            <a href="#res-assignments" className={styles.metaText} style={{ fontWeight: 600, textDecoration: 'none' }}>
              1. Phụ trách ({[activeCmAssignment, activeAsmAssignment, activeStaffAssignment].filter(Boolean).length}/3)
            </a>
            <span className={styles.metaText}>·</span>
            <a href="#res-crew-teams" className={styles.metaText} style={{ fontWeight: 600, textDecoration: 'none' }}>
              2. Đội ngũ thuê ngoài ({assignedTeamCount}/2)
            </a>
            <span className={styles.metaText}>·</span>
            <a href="#res-weather" className={styles.metaText} style={{ fontWeight: 600, textDecoration: 'none' }}>
              3. Thời tiết ({weatherRefs.length} điểm · {weatherReviews.length} đánh giá)
            </a>
          </div>
          <Badge
            label={assignedTeamCount >= 2 && Boolean(activeAsmAssignment) ? 'Cơ bản đầy đủ' : 'Cần bổ sung nguồn lực'}
            tone={assignedTeamCount >= 2 && Boolean(activeAsmAssignment) ? 'success' : 'warning'}
          />
        </div>
      </div>

      <div id="res-assignments">
      <Panel title="Phân công phụ trách chuyến" subtitle="Hiển thị rõ nhân sự đang giữ từng vai trò quản lý trên chuyến du thuyền.">
        <div className={styles.stack}>
          <div className={styles.kpiGrid} aria-label="Nhân sự đang quản lý chuyến">
            {[
              {
                roleKey: 'CRUISE_MANAGER',
                label: 'Quản lý chuyến du thuyền',
                assignment: activeCmAssignment,
                emptyTone: 'warning' as const,
                emptyNote: 'Chưa có người phụ trách chuyến',
              },
              {
                roleKey: 'ACTIVITY_SERVICE_MANAGER',
                label: 'Quản lý hoạt động & dịch vụ',
                assignment: activeAsmAssignment,
                emptyTone: 'warning' as const,
                emptyNote: 'Cần phân công trước khi duyệt kế hoạch',
              },
              {
                roleKey: 'STAFF_MANAGER',
                label: 'Quản lý nhân sự chuyến',
                assignment: activeStaffAssignment,
                emptyTone: 'neutral' as const,
                emptyNote: 'Phân công trước khi tàu khởi hành',
              },
            ].map(slot => (
              <div key={slot.roleKey} className={styles.kpiCard}>
                <div className={styles.cardHeaderRow}>
                  <span className={styles.kpiLabel}>{slot.label}</span>
                  <Badge
                    label={slot.assignment ? 'Đang phụ trách' : 'Chưa phân công'}
                    tone={slot.assignment ? 'success' : slot.emptyTone}
                  />
                </div>
                <span className={styles.kpiValue}>
                  {slot.assignment ? (slot.assignment.managerUsername || 'Đã phân công nhân sự') : '—'}
                </span>
                <span className={styles.metaText}>
                  {slot.assignment
                    ? `Phân công lúc ${formatVnDateTime(slot.assignment.assignedAt)}`
                    : slot.emptyNote}
                </span>
              </div>
            ))}
          </div>

          {activeAssignFeedback && (
            <Notice tone="success" title="Đã cập nhật nhân sự phụ trách">
              {activeAssignFeedback}
            </Notice>
          )}

          {isPostDraftEditableStaffOnly && (actorMode === 'cm' || actorMode === 'ops') && (
            <p className={styles.metaText} style={{ margin: 0 }}>
              Chuyến không còn ở trạng thái Bản nháp nên không thể đổi Quản lý chuyến hoặc Quản lý hoạt động & dịch vụ. Quản lý vận hành vẫn có thể phân công hoặc cập nhật Quản lý nhân sự chuyến.
            </p>
          )}

          {activeAssignSyncPending && (
            <Notice tone="warning" title="Đã ghi nhận phân công nhưng chưa đồng bộ danh sách">
              <div>{activeAssignSyncPending.message}</div>
              <div style={{ marginTop: 8 }}>
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  busy={retryingAssignSync}
                  onClick={async () => {
                    if (retryingAssignSync) return
                    setRetryingAssignSync(true)
                    try {
                      await onMutated('Đã đồng bộ lại danh sách phân công từ máy chủ.')
                      setAssignSyncPending(null)
                    } catch {
                      // Keep pending lock until GET succeeds
                    } finally {
                      setRetryingAssignSync(false)
                    }
                  }}
                >
                  Thử lại đồng bộ
                </Button>
              </div>
            </Notice>
          )}

          {canCmAssignAsm && renderAsmPicker && (
            <div className={styles.stack}>
              {renderAsmPicker({
                selectedId: selectedAsm?.id ?? null,
                currentAssignedUserId: activeAsmAssignment?.managerUserId ?? null,
                onSelect: c => {
                  setAssignFeedback(null)
                  setAsmSelection({ cruiseId: cruise.id, ...c })
                },
                onSelectionInvalidated: clearAsmSelection,
              })}
              <div className={styles.availabilityBanner}>
                <div className={styles.stack} style={{ gap: 2 }}>
                  {selectedAsm ? (
                    <>
                      <strong>Đang chọn: {selectedAsm.username} — Quản lý hoạt động & dịch vụ</strong>
                      <span className={styles.metaText}>
                        Chưa lưu thay đổi. Bấm xác nhận bên cạnh để giao phụ trách cho nhân sự này.
                      </span>
                    </>
                  ) : (
                    <span className={styles.metaText}>
                      Chọn một nhân sự ở bảng trên, sau đó bấm nút xác nhận để lưu phân công.
                    </span>
                  )}
                </div>
                <div className={styles.actionRow}>
                  {selectedAsm && (
                    <Button type="button" tone="text" size="compact" autoWidth onClick={clearAsmSelection}>
                      Bỏ chọn
                    </Button>
                  )}
                  <Button
                    type="button"
                    tone="primary"
                    size="compact"
                    autoWidth
                    disabled={!selectedAsm || busy || Boolean(activeAssignSyncPending)}
                    onClick={() => {
                      if (selectedAsm && !activeAssignSyncPending) {
                        setConfirmAssignState({
                          cruiseId: cruise.id,
                          assignmentType: 'ACTIVITY_SERVICE_MANAGER',
                          candidate: selectedAsm,
                          openedRev: cruise.revision,
                        })
                      }
                    }}
                  >
                    {selectedAsm
                      ? `Phân công ${selectedAsm.username}`
                      : 'Phân công Quản lý hoạt động & dịch vụ'}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {actorMode === 'ops' && renderOpsManagerPicker && (canOpsAssignCm || canOpsAssignStaff) && (
            <div className={styles.readinessCard}>
              <div className={styles.stack} style={{ gap: 10 }}>
                <div className={styles.cardHeaderRow}>
                  <strong>Bàn giao & phân công quản lý chuyến (Quản lý vận hành)</strong>
                  <div className={styles.actionRow}>
                    {canOpsAssignCm && (
                      <Button
                        type="button"
                        tone={effectiveOpsRole === 'CRUISE_MANAGER' ? 'primary' : 'secondary'}
                        size="compact"
                        autoWidth
                        disabled={Boolean(activeAssignSyncPending)}
                        onClick={() => { setOpsAssignRole('CRUISE_MANAGER'); clearOpsSelection(); setAssignFeedback(null) }}
                      >
                        Quản lý chuyến
                      </Button>
                    )}
                    {canOpsAssignStaff && (
                      <Button
                        type="button"
                        tone={effectiveOpsRole === 'STAFF_MANAGER' ? 'primary' : 'secondary'}
                        size="compact"
                        autoWidth
                        disabled={Boolean(activeAssignSyncPending)}
                        onClick={() => { setOpsAssignRole('STAFF_MANAGER'); clearOpsSelection(); setAssignFeedback(null) }}
                      >
                        Quản lý nhân sự chuyến
                      </Button>
                    )}
                  </div>
                </div>
                {renderOpsManagerPicker({
                  targetRole: effectiveOpsRole,
                  selectedId: selectedOpsCandidate?.id ?? null,
                  currentAssignedUserId: currentOpsAssignee?.managerUserId ?? null,
                  onSelect: c => {
                    setAssignFeedback(null)
                    if (c.role === effectiveOpsRole) setOpsSelection({ cruiseId: cruise.id, ...c })
                  },
                  onSelectionInvalidated: clearOpsSelection,
                })}
                <div className={styles.availabilityBanner}>
                  <div className={styles.stack} style={{ gap: 2 }}>
                    {selectedOpsCandidate && selectedOpsCandidate.role === effectiveOpsRole ? (
                      <>
                        <strong>
                          Đang chọn: {selectedOpsCandidate.username} —{' '}
                          {effectiveOpsRole === 'CRUISE_MANAGER' ? 'Quản lý chuyến du thuyền' : 'Quản lý nhân sự chuyến'}
                        </strong>
                        <span className={styles.metaText}>
                          Chưa lưu thay đổi. Bấm xác nhận bên cạnh để cập nhật người phụ trách chuyến.
                        </span>
                      </>
                    ) : (
                      <span className={styles.metaText}>
                        {currentOpsAssignee?.managerUsername
                          ? `Hiện đang phụ trách: ${currentOpsAssignee.managerUsername}. Chọn nhân sự khác trong danh sách để bàn giao.`
                          : 'Chọn một nhân sự trong danh sách trên, sau đó bấm nút xác nhận để lưu phân công.'}
                      </span>
                    )}
                  </div>
                  <div className={styles.actionRow}>
                    {selectedOpsCandidate && (
                      <Button type="button" tone="text" size="compact" autoWidth onClick={clearOpsSelection}>
                        Bỏ chọn
                      </Button>
                    )}
                    <Button
                      type="button"
                      tone="primary"
                      size="compact"
                      autoWidth
                      disabled={!selectedOpsCandidate || selectedOpsCandidate.role !== effectiveOpsRole || busy || Boolean(activeAssignSyncPending)}
                      onClick={() => {
                        if (selectedOpsCandidate && selectedOpsCandidate.role === effectiveOpsRole && !activeAssignSyncPending) {
                          setConfirmAssignState({
                            cruiseId: cruise.id,
                            assignmentType: effectiveOpsRole,
                            candidate: { id: selectedOpsCandidate.id, username: selectedOpsCandidate.username },
                            openedRev: cruise.revision,
                          })
                        }
                      }}
                    >
                      {selectedOpsCandidate && selectedOpsCandidate.role === effectiveOpsRole
                        ? (effectiveOpsRole === 'CRUISE_MANAGER'
                            ? `Xác nhận bàn giao (${selectedOpsCandidate.username})`
                            : `Xác nhận phân công (${selectedOpsCandidate.username})`)
                        : (effectiveOpsRole === 'CRUISE_MANAGER'
                            ? 'Xác nhận bàn giao Quản lý chuyến'
                            : 'Xác nhận phân công Quản lý nhân sự')}
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {confirmAssign && (() => {
            const existing = assignments.find(a => a.assignmentType === confirmAssign.assignmentType && a.active) ?? null
            const roleLabel =
              confirmAssign.assignmentType === 'ACTIVITY_SERVICE_MANAGER'
                ? 'Quản lý hoạt động và dịch vụ'
                : confirmAssign.assignmentType === 'CRUISE_MANAGER'
                  ? 'Quản lý chuyến du thuyền'
                  : 'Quản lý nhân sự chuyến'
            const stale = confirmAssign.openedRev !== cruise.revision
            return (
              <Modal
                title={`Xác nhận phân công ${roleLabel}`}
                onClose={() => { if (!busy) setConfirmAssignState(null) }}
                busy={busy}
                footer={
                  <div className={styles.modalFooter}>
                    <Button type="button" tone="secondary" autoWidth disabled={busy} onClick={() => setConfirmAssignState(null)}>
                      Hủy
                    </Button>
                    <Button type="button" tone="primary" autoWidth busy={busy} disabled={stale} onClick={() => void executeConfirmedAssignment()}>
                      Xác nhận phân công
                    </Button>
                  </div>
                }
              >
                <div className={styles.stack} style={{ gap: 8 }}>
                  <p style={{ margin: 0 }}>
                    Chuyến: <strong>{cruise.title}</strong> ({cruise.code}) · Phiên bản #{cruise.revision}
                  </p>
                  <p style={{ margin: 0 }}>
                    Vai trò: <strong>{roleLabel}</strong>
                  </p>
                  <p style={{ margin: 0 }}>
                    Người nhận phân công: <strong>{confirmAssign.candidate.username}</strong>
                  </p>
                  <p className={styles.metaText} style={{ margin: 0 }}>
                    {existing
                      ? 'Chuyến hiện đã có người phụ trách vai trò này. Khi xác nhận, phân công trước đó sẽ tự động kết thúc và quyền chỉnh sửa của người cũ sẽ được cập nhật.'
                      : 'Chuyến chưa có người phụ trách vai trò này. Xác nhận sẽ kích hoạt phân công mới.'}
                  </p>
                  {stale && (
                    <Notice tone="error" title="Hồ sơ đã thay đổi phiên bản">
                      Vui lòng đóng hộp thoại và kiểm tra lại hồ sơ chuyến trước khi phân công.
                    </Notice>
                  )}
                </div>
              </Modal>
            )
          })()}
        </div>
      </Panel>
      </div>

      <div id="res-crew-teams">
      <Panel
        title={`Đội ngũ thuê ngoài (${cruise.teams.length}/2 vai trò)`}
        subtitle="Đội thuyền viên vận hành và đội buồng phòng cần bao phủ toàn bộ thời gian chuyến."
      >
        <div className={styles.stack}>
          {cruise.teams.length > 0 && (
            <DataTable
              label="Đội ngũ thuê ngoài đã gán"
              headers={['Vai trò đội ngũ', 'Số nhân sự', 'Số ngày tính công', 'Đơn giá / ngày', 'Tổng chi phí', '']}
              numericColumns={[1, 2, 3, 4]}
            >
              {cruise.teams.map(t => {
                const matchedTeam = crewTeamById.get(t.supplierTeamId) ?? null
                return (
                <tr key={t.id}>
                  <td className={styles.nowrap}>
                    <strong>{TEAM_ROLE_LABELS[t.teamRole]}</strong>
                    {matchedTeam && (
                      <div className={styles.metaText}>{matchedTeam.name} ({matchedTeam.code})</div>
                    )}
                  </td>
                  <td className={styles.numericCell}>{t.headcountInfo} người</td>
                  <td className={styles.numericCell}>{t.billableDays} ngày</td>
                  <td className={styles.numericCell}>{formatVndAmount(t.dayRateVnd)}</td>
                  <td className={styles.numericCell}><strong>{formatVndAmount(t.totalCostVnd)}</strong></td>
                  <td className={styles.nowrap}>
                    {canEditTeamsAndAssign && (
                      <Button
                        type="button"
                        tone="danger"
                        size="compact"
                        autoWidth
                        disabled={busy}
                        onClick={() => setConfirmDestructive({ kind: 'team', teamRole: t.teamRole })}
                      >
                        Gỡ đội
                      </Button>
                    )}
                  </td>
                </tr>
                )
              })}
            </DataTable>
          )}

          {assignedMissingTeams.length > 0 && (
            <Notice tone="warning" title="Đội thuê ngoài đang gán không còn trong danh sách khả dụng">
              Một hoặc nhiều đội đã gán ({assignedMissingTeams.map(t => TEAM_ROLE_LABELS[t.teamRole]).join(', ')}) đã ngừng áp dụng hoặc đối tác đã ngừng hoạt động. Vui lòng chọn đội thay thế hoặc gỡ đội trước khi gửi duyệt.
            </Notice>
          )}

          {assignedIneligibleTeams.length > 0 && (
            <Notice tone="warning" title="Đội ngũ thuê ngoài đang gán không còn bao phủ khung ngày chuyến">
              <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                {assignedIneligibleTeams.map(t => (
                  <li key={t.id}>
                    <strong>{t.name}</strong> ({TEAM_ROLE_LABELS[t.teamType]}): {formatCrewTeamPlanningBlockerVi(t.planningBlockerReason)}
                  </li>
                ))}
              </ul>
            </Notice>
          )}

          {canEditTeamsAndAssign && (
            <form className={styles.formStack} onSubmit={handleSaveTeams} noValidate>
              <div className={styles.formGrid}>
                <Field htmlFor="team-ship" label="Đội thuyền viên vận hành (bao phủ suốt chuyến)">
                  <select id="team-ship" disabled={busy} value={shipCrewTeamId} onChange={e => setShipCrewTeamId(e.target.value)}>
                    <option value="">— Chọn đội thuyền viên —</option>
                    {serverShipCrewId && !shipCrewOptions.some(t => t.id === serverShipCrewId) && (
                      <option value={serverShipCrewId} disabled>
                        Đội hiện đang gán (không còn khả dụng — hãy chọn đội thay thế)
                      </option>
                    )}
                    {shipCrewOptions.map(t => {
                      const ineligible = t.planningEligible === false
                      return (
                        <option key={t.id} value={t.id} disabled={ineligible && t.id !== serverShipCrewId}>
                          {t.name} ({t.headcount} người · {t.pricePerDayVnd === null ? 'Chưa công bố giá' : `${formatVndAmount(t.pricePerDayVnd)}/ngày`}
                          {ineligible ? ` · Chưa đủ điều kiện: ${formatCrewTeamPlanningBlockerVi(t.planningBlockerReason)}` : ''})
                        </option>
                      )
                    })}
                  </select>
                </Field>
                <Field htmlFor="team-hk" label="Đội buồng phòng & phục vụ (bao phủ suốt chuyến)">
                  <select id="team-hk" disabled={busy} value={housekeepingTeamId} onChange={e => setHousekeepingTeamId(e.target.value)}>
                    <option value="">— Chọn đội buồng phòng —</option>
                    {serverHousekeepingId && !housekeepingOptions.some(t => t.id === serverHousekeepingId) && (
                      <option value={serverHousekeepingId} disabled>
                        Đội hiện đang gán (không còn khả dụng — hãy chọn đội thay thế)
                      </option>
                    )}
                    {housekeepingOptions.map(t => {
                      const ineligible = t.planningEligible === false
                      return (
                        <option key={t.id} value={t.id} disabled={ineligible && t.id !== serverHousekeepingId}>
                          {t.name} ({t.headcount} người · {t.pricePerDayVnd === null ? 'Chưa công bố giá' : `${formatVndAmount(t.pricePerDayVnd)}/ngày`}
                          {ineligible ? ` · Chưa đủ điều kiện: ${formatCrewTeamPlanningBlockerVi(t.planningBlockerReason)}` : ''})
                        </option>
                      )
                    })}
                  </select>
                </Field>
              </div>
              {((shipCrewTeamId === '' && Boolean(serverShipCrewId)) || (housekeepingTeamId === '' && Boolean(serverHousekeepingId))) && (
                <p className={styles.metaText} style={{ margin: 0 }}>
                  Để gỡ đội đang gán khỏi chuyến, hãy bấm nút <strong>Gỡ đội</strong> ở bảng phía trên.
                </p>
              )}
              <div className={styles.actionRow}>
                <Button type="submit" tone="primary" size="compact" autoWidth busy={busy} disabled={!pending.length || pendingHasIneligibleTeam}>
                  Lưu đội ngũ thuê ngoài
                </Button>
                {pending.length === 1 && !pendingHasIneligibleTeam && <span role="status">Chưa lưu lựa chọn cho {TEAM_ROLE_LABELS[pending[0].teamRole]}.</span>}
              </div>
            </form>
          )}
        </div>
      </Panel>
      </div>
      </>
        )
      })()}

      {/* TASK 02 & TASK 03: Program-first Activity Workspace */}
      {mode === 'program' && programError && (
        <Notice tone="error" title="Không tải được dữ liệu chương trình">
          <div className={styles.cardHeaderRow}>
            <span>{programError}</span>
            {onReloadSection && (
              <Button type="button" tone="secondary" size="compact" autoWidth onClick={onReloadSection}>
                Tải lại
              </Button>
            )}
          </div>
        </Notice>
      )}
      {mode === 'program' && !programError && (() => {
        return (
      <Panel
        title={`Chương trình đã bố trí (${offerings.length} dịch vụ · ${windows.length} khung giờ)`}
        actions={
          canEditCommercial ? (
            <div className={styles.actionRow}>
              {stops.length > 0 && (
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  onClick={() => setShowDiscovery(v => !v)}
                >
                  {showDiscovery ? 'Thu gọn tra cứu bờ' : 'Thêm hoạt động trên bờ'}
                </Button>
              )}
              <Button
                type="button"
                tone="primary"
                size="compact"
                autoWidth
                onClick={() => {
                  setOnboardKindFilter('ALL')
                  setSelectedOnboardPlacementId('')
                  setOnboardRateId('')
                  setOnboardMenuId('')
                  setOnboardCoverageMode('FULL_VOYAGE')
                  setOnboardModalError(null)
                  setAddOnboardOpen(true)
                }}
              >
                Thêm dịch vụ trên tàu
              </Button>
            </div>
          ) : undefined
        }
      >
        {offerings.length === 0 ? (
          <Empty title="Chưa có dịch vụ hoặc hoạt động nào trong chương trình chuyến" />
        ) : (
          <div className={styles.stack}>
            {windows.length > 0 && (
              <div className={styles.stack} style={{ gap: 8 }}>
                <strong>Lịch khung giờ hoạt động theo thời gian & điểm dừng</strong>
                {[...windows]
                  .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
                  .map(w => {
                    const parent = offerings.find(o => o.id === w.cruiseOfferingId)
                    const stop = stops.find(s => s.id === w.cruisePortId)
                    const isConflicting = conflictWindowIds.includes(w.id)
                    return (
                      <div key={w.id} className={styles.readinessCard}>
                        <div className={styles.cardHeaderRow}>
                          <div>
                            <strong>{parent?.offeringName ?? 'Dịch vụ chương trình'}</strong>{' '}
                            {stop && <span className={styles.metaText}>· Điểm dừng #{stop.seq} — {formatStopPortName(stop)}</span>}
                          </div>
                          <div className={styles.actionRow}>
                            <Badge
                              label={parent?.sourceKind === 'SHIP_INCLUDED' ? 'Hoạt động tàu' : 'Dịch vụ thương mại'}
                              tone={parent?.sourceKind === 'SHIP_INCLUDED' ? 'neutral' : 'success'}
                            />
                            {isConflicting ? <Badge label="Xung đột đơn giá / chế độ" tone="error" /> : <Badge label="Đã lưu" tone="success" />}
                          </div>
                        </div>
                        <div className={styles.cardHeaderRow}>
                          <span className={styles.metaText}>
                            Thời gian: <strong>{formatVnDateTime(w.startsAt)} → {formatVnDateTime(w.endsAt)}</strong> · Sức chứa: <strong>{w.capacity} khách</strong>
                          </span>
                          {canEditCommercial && parent && !parent.frozen && (
                            <div className={styles.actionRow}>
                              <Button
                                type="button"
                                tone="secondary"
                                size="compact"
                                autoWidth
                                disabled={busy}
                                onClick={() => {
                                  setWindowModalOffering(parent)
                                  setEditingWindow(w)
                                  setWinStopId(w.cruisePortId ?? '')
                                  setWinStartsLocal(toIctDateTimeLocal(w.startsAt))
                                  setWinEndsLocal(toIctDateTimeLocal(w.endsAt))
                                  setWinCapacity(String(w.capacity))
                                  setWinPreview(null)
                                  setWinModalError(null)
                                }}
                              >
                                Sửa khung giờ
                              </Button>
                              <Button
                                type="button"
                                tone="danger"
                                size="compact"
                                autoWidth
                                disabled={busy}
                                onClick={() => setConfirmDestructive({
                                  kind: 'window',
                                  windowItem: w,
                                  offeringName: parent?.offeringName ?? 'Dịch vụ chương trình',
                                })}
                              >
                                Xóa khung giờ
                              </Button>
                            </div>
                          )}
                        </div>
                      </div>
                    )
                  })}
              </div>
            )}

            <div className={styles.stack} style={{ gap: 8 }}>
              <strong>Danh mục dịch vụ trong chương trình ({offerings.length})</strong>
              <DataTable
                label="Dịch vụ và hoạt động trong chuyến"
                headers={['Dịch vụ / Hoạt động', 'Nguồn', 'Chế độ bao phủ', 'Đơn giá / khách', 'Khung phục vụ', '']}
                numericColumns={[3]}
                compact
              >
                {offerings.map(off => {
                  const offWindows = windows.filter(w => w.cruiseOfferingId === off.id)
                  const needsWindow = off.coverageMode === 'SCHEDULED_WINDOWS' && offWindows.length === 0
                  const matchedPlacement = off.placementId
                    ? onboardOfferingCandidates.find(c => c.placementId === off.placementId) ?? null
                    : null
                  const linkedMenuName = off.menuId
                    ? matchedPlacement?.menus.find(m => m.menuId === off.menuId)?.name ?? 'Thực đơn riêng'
                    : null
                  const missingOnboardPlacement = !off.placementId && !shoreOfferingIds.has(off.offeringId)
                  const matchingShipPlacements = onboardOfferingCandidates.filter(c => c.offeringId === off.offeringId)
                  const canEditRateMenu = Boolean(
                    canEditCommercial
                    && !off.frozen
                    && off.sourceKind === 'COMMERCIAL'
                    && matchedPlacement
                    && (matchedPlacement.rates.length > 0 || matchedPlacement.menus.length > 0),
                  )
                  return (
                    <tr key={off.id}>
                      <td>
                        <strong>{off.offeringName}</strong>
                        {matchedPlacement?.shipAreaName && (
                          <div className={styles.metaText}>
                            {matchedPlacement.shipAreaName}
                            {(() => {
                              const deckLabel = formatDeckCodeLabelVi(matchedPlacement.deckCode)
                              return deckLabel ? ` · ${deckLabel}` : ''
                            })()}
                          </div>
                        )}
                        {linkedMenuName && (
                          <div className={styles.metaText}>Thực đơn: {linkedMenuName}</div>
                        )}
                        {missingOnboardPlacement && (
                          <div style={{ marginTop: 4 }}>
                            <Badge label="Chưa gắn vị trí trên tàu" tone="warning" />
                          </div>
                        )}
                      </td>
                      <td>
                        <Badge
                          label={off.sourceKind === 'SHIP_INCLUDED' ? 'Hoạt động tàu' : 'Dịch vụ thương mại'}
                          tone={off.sourceKind === 'SHIP_INCLUDED' ? 'neutral' : 'success'}
                        />
                      </td>
                      <td>
                        {canEditCommercial && !off.frozen && !shoreOfferingIds.has(off.offeringId) ? (
                          <select
                            aria-label={`Chế độ bao phủ ${off.offeringName}`}
                            value={off.coverageMode}
                            disabled={busy}
                            style={{ maxWidth: 155 }}
                            onChange={e => void handleToggleCoverageMode(off, e.target.value as CoverageMode)}
                          >
                            <option value="FULL_VOYAGE">Suốt chuyến</option>
                            <option value="SCHEDULED_WINDOWS">Theo khung phục vụ</option>
                          </select>
                        ) : (
                          COVERAGE_MODE_LABELS[off.coverageMode]
                        )}
                      </td>
                      <td className={styles.numericCell}>
                        {off.sourceKind === 'SHIP_INCLUDED' ? (
                          'Bao gồm theo tàu'
                        ) : (
                          <>
                            <div><strong>{formatVndAmount(off.pricePerPassengerVnd)}</strong></div>
                            <div className={styles.metaText}>Hoa hồng {(off.commissionRate * 100).toFixed(1)}%</div>
                          </>
                        )}
                      </td>
                      <td className={styles.nowrap}>
                        {needsWindow ? (
                          <Badge label="Cần thêm khung phục vụ" tone="warning" />
                        ) : (
                          `${offWindows.length} khung`
                        )}
                      </td>
                      <td>
                        {canEditCommercial && !off.frozen && (
                          <div className={styles.actionRow}>
                            {canEditRateMenu && (
                              <Button
                                type="button"
                                tone="secondary"
                                size="compact"
                                autoWidth
                                onClick={() => {
                                  setEditOfferingTarget(off)
                                  setEditOfferingRateId(off.rateId ?? matchedPlacement?.rates[0]?.rateId ?? '')
                                  setEditOfferingMenuId(off.menuId ?? '')
                                  setEditOfferingError(null)
                                }}
                              >
                                Đổi giá / thực đơn
                              </Button>
                            )}
                            {missingOnboardPlacement && (
                              <Button
                                type="button"
                                tone="secondary"
                                size="compact"
                                autoWidth
                                onClick={() => {
                                  setReassignPlacementTarget(off)
                                  setReassignPlacementId(matchingShipPlacements[0]?.placementId ?? '')
                                  setReassignPlacementError(null)
                                }}
                              >
                                Gắn vị trí tàu
                              </Button>
                            )}
                            <Button
                              type="button"
                              tone="secondary"
                              size="compact"
                              autoWidth
                              onClick={() => {
                                setWindowModalOffering(off)
                                setEditingWindow(null)
                                setWinStopId(
                                  resolveDefaultWindowStopId({
                                    offering: off,
                                    stops,
                                    existingWindows: windows,
                                    shoreOfferingIds,
                                    onboardOfferingIds,
                                  }),
                                )
                                setWinStartsLocal('')
                                setWinEndsLocal('')
                                setWinCapacity(resolveDiscoveryDefaultHeadcount(cruise))
                                setWinPreview(null)
                                setWinModalError(null)
                              }}
                            >
                              Thêm khung giờ
                            </Button>
                            <Button
                              type="button"
                              tone="danger"
                              size="compact"
                              autoWidth
                              disabled={busy}
                              onClick={() => setConfirmDestructive({ kind: 'offering', offering: off })}
                            >
                              Gỡ dịch vụ
                            </Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </DataTable>
            </div>
          </div>
        )}
      </Panel>
        )
      })()}

      {/* TASK 01 & TASK 03: Contextual Tour Discovery (opens on demand or via ?stopId= deep-link; card layout with zero hidden CTAs) */}
      {mode === 'program' && canEditCommercial && stops.length > 0 && showDiscovery && (
        <Panel title="Tra cứu hoạt động trên bờ khả thi theo điểm dừng">
          <div className={styles.stack}>
            <form className={styles.formGrid} onSubmit={handleDiscoverShoreActivities} noValidate>
              <Field htmlFor="disc-stop" label="Điểm dừng trên hải trình *">
                <select
                  id="disc-stop"
                  value={activeDiscoveryStopId}
                  onChange={e => {
                    setDiscoveryStopId(e.target.value)
                    invalidateDiscovery()
                  }}
                >
                  {stops.map(s => (
                    <option key={s.id} value={s.id}>
                      Điểm dừng #{s.seq} · {formatStopPortName(s)} ({formatVnDateTime(s.arrivalAt)} → {formatVnDateTime(s.departureAt)})
                    </option>
                  ))}
                </select>
              </Field>
              <Field htmlFor="disc-start" label="Giờ khởi hành tour dự kiến (tùy chọn)">
                <CleanCoreDateTimeInput
                  id="disc-start"
                  emitSentinels
                  value={proposedStartLocal}
                  onChangeLocal={next => {
                    setProposedStartLocal(next)
                    invalidateDiscovery()
                  }}
                />
              </Field>
              <Field htmlFor="disc-pax" label="Số khách dự kiến">
                <input
                  id="disc-pax"
                  type="number"
                  min={1}
                  value={requestedHeadcount}
                  onChange={e => {
                    const nextVal = e.target.value
                    setRequestedHeadcount(nextVal)
                    invalidateDiscovery()
                    const parsed = Number(nextVal)
                    if (Number.isInteger(parsed) && parsed >= 1 && activeDiscoveryStopId) {
                      const stopIdSnapshot = activeDiscoveryStopId
                      discoveryDebounceRef.current = setTimeout(() => {
                        discoveryDebounceRef.current = null
                        void runDiscovery(stopIdSnapshot, nextVal)
                      }, 300)
                    }
                  }}
                />
              </Field>
              <div style={{ alignSelf: 'end' }}>
                <Button type="submit" tone="secondary" autoWidth busy={discovering}>
                  {discovering ? 'Đang tra cứu…' : 'Tra cứu lại'}
                </Button>
              </div>
            </form>

            {isDiscoveryCurrent && discoveryResult && (
              <div className={styles.stack}>
                <p className={styles.metaText} style={{ margin: 0 }}>
                  Điểm dừng đang tra cứu: <strong>{(() => {
                    const matched = stops.find(s => s.id === discoveryResult.stopId)
                    return matched ? `#${matched.seq} ${formatStopPortName(matched)}` : '—'
                  })()}</strong> ·{' '}
                  Số khách đang kiểm tra: <strong>{requestedHeadcount} khách</strong> ·{' '}
                  Khung xuống bờ → hạn trở lại tàu: {formatVnDateTime(discoveryResult.earliestDisembarkAt)} → {formatVnDateTime(discoveryResult.allAboardDeadlineAt)} ·{' '}
                  Thời gian khả dụng trên bờ: <strong>{formatDurationVi(discoveryResult.shoreAvailableMinutes)}</strong>
                </p>
                {discoveryResult.activities.length === 0 ? (
                  <Empty title="Không tìm thấy hoạt động trên bờ nào tại cảng dừng này" />
                ) : (
                  <div className={styles.stack} style={{ gap: 10 }}>
                    {discoveryResult.activities.map(act => {
                      const existingOff = offerings.find(o => o.offeringId === act.offeringId)
                      const hasCapacityBlocker = act.issues.some(i => i.code === 'CAPACITY_EXCEEDED')
                      return (
                        <div key={act.offeringId} className={styles.readinessCard}>
                          <div className={styles.cardHeaderRow}>
                            <div>
                              <strong>{act.offeringName}</strong>{' '}
                              <span className={styles.metaText}>({act.offeringCode})</span>
                            </div>
                            <div className={styles.actionRow}>
                              {existingOff && <Badge label="Đã có trong chương trình" tone="neutral" />}
                              <Badge
                                label={act.status === 'FEASIBLE' ? 'Phù hợp' : act.status === 'BLOCKED' ? 'Không phù hợp' : 'Thiếu dữ liệu'}
                                tone={act.status === 'FEASIBLE' ? 'success' : act.status === 'BLOCKED' ? 'error' : 'warning'}
                              />
                            </div>
                          </div>
                          <div className={styles.metaText}>
                            Thời lượng cần: <strong>{formatDurationVi(act.requiredTourMinutes)}</strong> ·{' '}
                            Sức chứa xác nhận: <strong>{act.confirmedCapacity !== null ? `${act.confirmedCapacity} khách` : '—'}</strong> ·{' '}
                            Khung khả thi:{' '}
                            <strong>
                              {act.feasibleIntervalStart && act.feasibleIntervalEnd
                                ? `${formatVnDateTime(act.feasibleIntervalStart)} → ${formatVnDateTime(act.feasibleIntervalEnd)}`
                                : '—'}
                            </strong>
                          </div>
                          <div className={styles.cardHeaderRow}>
                            <span className={styles.metaText}>
                              {act.issues.length > 0
                                ? act.issues.map(i => formatFeasibilityIssueVi(i)).join('; ')
                                : act.slackMinutes !== null
                                  ? `${formatSlackVi(act.slackMinutes)} trước hạn trở lại tàu`
                                  : 'Đạt điều kiện khung giờ, sức chứa và hợp đồng'}
                            </span>
                            <div className={styles.actionRow}>
                              {act.status === 'BLOCKED' && hasCapacityBlocker && act.confirmedCapacity !== null && (
                                <Button
                                  type="button"
                                  tone="secondary"
                                  size="compact"
                                  autoWidth
                                  disabled={discovering}
                                  onClick={() => {
                                    const nextCap = String(act.confirmedCapacity)
                                    setRequestedHeadcount(nextCap)
                                    void runDiscovery(activeDiscoveryStopId, nextCap)
                                  }}
                                >
                                  Sử dụng {act.confirmedCapacity} khách
                                </Button>
                              )}
                              {act.status === 'FEASIBLE' && act.placementId && act.candidateRateId && (
                                existingOff ? (
                                  <Button
                                    type="button"
                                    tone="secondary"
                                    size="compact"
                                    autoWidth
                                    disabled={busy || !isDiscoveryCurrent}
                                    onClick={() => {
                                      const startIso = act.feasibleIntervalStart ?? act.earliestStartAt
                                      const durMin = act.requiredTourMinutes ?? 120
                                      const endIso = startIso
                                        ? new Date(new Date(startIso).getTime() + durMin * 60_000).toISOString()
                                        : act.feasibleIntervalEnd
                                      setWindowModalOffering(existingOff)
                                      setEditingWindow(null)
                                      setWinStopId(activeDiscoveryStopId)
                                      setWinStartsLocal(toIctDateTimeLocal(startIso))
                                      setWinEndsLocal(toIctDateTimeLocal(endIso))
                                      setWinCapacity(resolveInitialTourWindowCapacity(act.confirmedCapacity, requestedHeadcount))
                                      setWinPreview(null)
                                      setWinModalError(null)
                                    }}
                                  >
                                    Thêm khung giờ
                                  </Button>
                                ) : (
                                  <Button
                                    type="button"
                                    tone="primary"
                                    size="compact"
                                    autoWidth
                                    disabled={busy || !isDiscoveryCurrent}
                                    onClick={() => openScheduleTourModal(act)}
                                  >
                                    Bố trí hoạt động
                                  </Button>
                                )
                              )}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </Panel>
      )}

      {/* PL-10: Weather Reference & Human Review (Resources workspace only) */}
      {mode === 'resources' && (() => {
        const availableWxCount = weatherRefs.filter(w => w.availabilityStatus === 'AVAILABLE').length
        const staleWxCount = weatherRefs.filter(w => w.availabilityStatus === 'STALE').length
        const missingWxCount = weatherRefs.length - availableWxCount - staleWxCount
        const latestFetchedAt = weatherRefs
          .map(w => w.fetchedAt)
          .filter((v): v is string => Boolean(v))
          .sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null
        const warningHighlight = weatherRefs.find(w => Boolean(w.sourceWarning))?.sourceWarning ?? null

        return (
      <div id="res-weather">
      <Panel
        title={`Tham chiếu thời tiết & đánh giá (${weatherRefs.length} điểm tham chiếu · ${weatherReviews.length} đánh giá)`}
        actions={
          <div className={styles.actionRow}>
            {weatherRefs.length > 0 && (
              <Button
                type="button"
                tone="secondary"
                size="compact"
                autoWidth
                onClick={() => setOpenWeatherDetailModal(true)}
              >
                Xem dữ liệu chi tiết ({weatherRefs.length})
              </Button>
            )}
            {cruise.status !== 'COMPLETED' && cruise.status !== 'CANCELLED' && (
              <>
                <Button type="button" tone="secondary" size="compact" autoWidth disabled={busy} onClick={() => void handleRefreshWeather()}>
                  Làm mới thời tiết
                </Button>
                <Button
                  type="button"
                  tone="primary"
                  size="compact"
                  autoWidth
                  onClick={() => {
                    setWxRefId(weatherRefs[0]?.id ?? '')
                    setWxImpact('')
                    setWxDecision('MONITOR')
                    setWxReason('')
                    setWeatherModalError(null)
                    setOpenWeatherReview(true)
                  }}
                >
                  Ghi nhận đánh giá thời tiết
                </Button>
              </>
            )}
          </div>
        }
      >
        <div className={styles.stack}>
          <p className={styles.metaText} style={{ margin: 0 }}>
            Dữ liệu thời tiết chỉ mang tính tham chiếu hỗ trợ Quản lý vận hành rà soát. Thiếu dữ liệu hoặc khu vực chưa xác định tuyệt đối không có nghĩa là &ldquo;An toàn&rdquo; và không tự động hủy chuyến hay thay đổi giờ lịch trình.
          </p>
          {weatherError && (
            <Notice tone="error" title="Lỗi tải dữ liệu thời tiết">
              {weatherError}
            </Notice>
          )}
          {!weatherError && weatherRefs.length === 0 ? (
            <Empty title="Chưa có dữ liệu thời tiết tham chiếu" />
          ) : weatherRefs.length > 0 ? (
            <div className={styles.availabilityBanner}>
              <div className={styles.stack} style={{ gap: 6 }}>
                <div className={styles.actionRow} style={{ flexWrap: 'wrap', gap: 8 }}>
                  <strong>Tóm tắt dữ liệu dự báo ({weatherRefs.length} điểm dừng)</strong>
                  {availableWxCount > 0 && <Badge label={`${availableWxCount} điểm có dữ liệu`} tone="success" />}
                  {staleWxCount > 0 && <Badge label={`${staleWxCount} điểm dữ liệu cũ`} tone="warning" />}
                  {missingWxCount > 0 && <Badge label={`${missingWxCount} điểm chưa có dự báo`} tone="neutral" />}
                </div>
                <span className={styles.metaText}>
                  {latestFetchedAt ? `Cập nhật gần nhất: ${formatVnDateTime(latestFetchedAt)}` : 'Chưa có mốc cập nhật gần nhất'}
                  {warningHighlight ? ` · Lưu ý: ${warningHighlight}` : ''}
                </span>
              </div>
              <Button
                type="button"
                tone="secondary"
                size="compact"
                autoWidth
                onClick={() => setOpenWeatherDetailModal(true)}
              >
                Xem chi tiết từng điểm dừng
              </Button>
            </div>
          ) : null}
          {weatherReviews.length > 0 && (
            <DataTable label="Lịch sử nhận xét & đánh giá thời tiết" headers={['Thời điểm', 'Ảnh hưởng ghi nhận', 'Quyết định', 'Lý do', 'Trạng thái rà soát']}>
              {weatherReviews.map(rev => (
                <tr key={rev.id}>
                  <td className={styles.nowrap}>{formatVnDateTime(rev.reviewedAt)}</td>
                  <td>{rev.observedImpact}</td>
                  <td className={styles.nowrap}><strong>{formatWeatherDecisionVi(rev.decision)}</strong></td>
                  <td>{rev.reason}</td>
                  <td className={styles.nowrap}>
                    <Badge
                      label={rev.reviewStatus === 'REVIEWED' || rev.reviewStatus === 'VALID' ? 'Còn hiệu lực' : 'Cần xem xét lại'}
                      tone={rev.reviewStatus === 'REVIEWED' || rev.reviewStatus === 'VALID' ? 'success' : 'warning'}
                    />
                  </td>
                </tr>
              ))}
            </DataTable>
          )}
        </div>
      </Panel>

      {openWeatherDetailModal && (
        <Modal
          title={`Dữ liệu thời tiết chi tiết — ${cruise.code} (${weatherRefs.length} điểm dừng)`}
          description="Thông tin dự báo hàng hải tham chiếu theo từng điểm dừng trong hải trình."
          large
          protectChanges={false}
          onClose={() => setOpenWeatherDetailModal(false)}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth onClick={() => setOpenWeatherDetailModal(false)}>
                Đóng
              </Button>
            </div>
          }
        >
          <DataTable
            label="Tham chiếu thời tiết"
            headers={['Điểm dừng / Phạm vi', 'Nguồn', 'Khung ảnh hưởng / Cập nhật', 'Trạng thái dữ liệu', 'Cảnh báo nguồn']}
            compact
          >
            {weatherRefs.map(wx => {
              const avail = formatWeatherAvailabilityLabel(wx.availabilityStatus)
              const stopMatch = wx.cruisePortId ? stops.find(s => s.id === wx.cruisePortId) : null
              const cleanWarning = formatWeatherWarningVi(wx.sourceWarning)
              return (
                <tr key={wx.id}>
                  <td style={{ minWidth: 190 }}>
                    <strong>{wx.locationLabel || 'Chưa xác định khu vực'}</strong>
                    {stopMatch && (
                      <div className={styles.metaText}>Điểm dừng #{stopMatch.seq} · {formatStopPortName(stopMatch)}</div>
                    )}
                  </td>
                  <td style={{ minWidth: 150 }}>{formatWeatherProviderSourceVi(wx.providerSource)}</td>
                  <td className={styles.nowrap} style={{ minWidth: 185 }}>
                    <div>Dự báo: {formatVnDateTime(wx.forecastValidAt)}</div>
                    {wx.fetchedAt && <div className={styles.metaText}>Cập nhật: {formatVnDateTime(wx.fetchedAt)}</div>}
                  </td>
                  <td className={styles.nowrap} style={{ minWidth: 140 }}>
                    <Badge label={avail.label} tone={avail.tone} />
                  </td>
                  <td style={{ minWidth: 230 }}>
                    {(() => {
                      const metrics = formatWeatherValuesVi(wx.values, wx.units)
                      return (
                        <>
                          {metrics && <div>{metrics}</div>}
                          {cleanWarning ? (
                            <div className={styles.metaText}>{cleanWarning}</div>
                          ) : !metrics ? '—' : null}
                        </>
                      )
                    })()}
                  </td>
                </tr>
              )
            })}
          </DataTable>
        </Modal>
      )}
      </div>
        )
      })()}

      {/* Integrated Contextual Tour + Window Modal (Sub-prompt D with partial-failure recovery) */}
      {scheduleTourTarget && (
        <Modal
          title={`Bố trí khung giờ — ${scheduleTourTarget.offeringName}`}
          onClose={() => { if (!busy) { setScheduleTourTarget(null); setPartialSavedOffering(null) } }}
          busy={busy}
          dirty={Boolean(partialSavedOffering || tourWinStart || tourWinEnd || tourWinCap)}
          footer={
            <div className={styles.modalFooter}>
              {partialSavedOffering ? (
                <Button type="button" tone="danger" autoWidth disabled={busy} onClick={() => void handleDiscardPartialTour()}>
                  Gỡ dịch vụ nháp
                </Button>
              ) : (
                <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => setScheduleTourTarget(null)}>
                  Hủy
                </Button>
              )}
              <Button type="submit" form="cc-tour-schedule-form" tone="primary" autoWidth busy={busy}>
                {partialSavedOffering ? 'Thử lưu khung giờ' : 'Lưu hoạt động'}
              </Button>
            </div>
          }
        >
          <form id="cc-tour-schedule-form" className={styles.formStack} onSubmit={handleConfirmTourAndWindow} noValidate>
            {tourModalError && <Notice tone="error" title="Chưa hoàn tất lưu khung giờ">{tourModalError}</Notice>}
            <p className={styles.metaText} style={{ margin: 0 }}>
              Khung khả thi liên tục do hệ thống xác nhận:{' '}
              <strong>{formatVnDateTime(scheduleTourTarget.feasibleIntervalStart)} → {formatVnDateTime(scheduleTourTarget.feasibleIntervalEnd)}</strong> ·{' '}
              Thời lượng tour: <strong>{formatDurationVi(scheduleTourTarget.requiredTourMinutes)}</strong>
            </p>
            <div className={styles.formGrid}>
              <Field htmlFor="tour-win-start" label="Bắt đầu phục vụ *">
                <CleanCoreDateTimeInput
                  id="tour-win-start"
                  emitSentinels
                  value={tourWinStart}
                  onChangeLocal={nextStart => {
                    setTourWinStart(nextStart)
                    if (nextStart && !isIncompleteOrInvalidDateSentinel(nextStart) && scheduleTourTarget.requiredTourMinutes) {
                      const suggestedEnd = addMinutesToVnDatetimeLocal(nextStart, scheduleTourTarget.requiredTourMinutes)
                      if (suggestedEnd) setTourWinEnd(suggestedEnd)
                    }
                  }}
                />
              </Field>
              <Field htmlFor="tour-win-end" label="Kết thúc phục vụ *" hint="Gợi ý tự động theo thời lượng hoạt động — bạn có thể điều chỉnh.">
                <CleanCoreDateTimeInput id="tour-win-end" emitSentinels value={tourWinEnd} onChangeLocal={setTourWinEnd} />
              </Field>
            </div>
            <Field htmlFor="tour-win-cap" label="Sức chứa khung phục vụ (khách) *" hint={`Tối đa đối tác xác nhận: ${scheduleTourTarget.confirmedCapacity ?? '—'} khách.`}>
              <input id="tour-win-cap" type="number" min={1} value={tourWinCap} onChange={e => setTourWinCap(e.target.value)} />
            </Field>
          </form>
        </Modal>
      )}

      {/* Add / Edit Offering Window Modal */}
      {windowModalOffering && (() => {
        const isOnshoreModalOffering = shoreOfferingIds.has(windowModalOffering.offeringId)
        const windowModalDirty = editingWindow
          ? (
            winStopId !== (editingWindow.cruisePortId ?? '')
            || winStartsLocal !== toIctDateTimeLocal(editingWindow.startsAt)
            || winEndsLocal !== toIctDateTimeLocal(editingWindow.endsAt)
            || winCapacity !== String(editingWindow.capacity)
          )
          : Boolean(winStartsLocal || winEndsLocal || winPreview)
        return (
        <Modal
          title={`${editingWindow ? 'Chỉnh sửa khung phục vụ' : 'Thêm khung phục vụ'} — ${windowModalOffering.offeringName}`}
          onClose={() => { if (!busy) { setWindowModalOffering(null); setEditingWindow(null) } }}
          busy={busy}
          dirty={windowModalDirty}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => { setWindowModalOffering(null); setEditingWindow(null) }}>Hủy</Button>
              <Button type="button" tone="secondary" autoWidth disabled={busy} onClick={() => void handlePreviewWindow()}>Kiểm tra khả thi</Button>
              <Button type="submit" form="cc-win-form" tone="primary" autoWidth busy={busy}>
                Lưu khung giờ
              </Button>
            </div>
          }
        >
          <form id="cc-win-form" className={styles.formStack} onSubmit={handleSaveWindow} noValidate>
            {winModalError && <Notice tone="error" title="Chưa thể lưu khung phục vụ">{winModalError}</Notice>}
            <Field
              htmlFor="win-stop"
              label={isOnshoreModalOffering ? 'Điểm dừng trên hải trình *' : 'Điểm dừng gắn liền (nếu là hoạt động bờ)'}
              hint={isOnshoreModalOffering ? 'Hoạt động trên bờ bắt buộc gắn với một điểm dừng.' : undefined}
            >
              <select
                id="win-stop"
                value={winStopId}
                onChange={e => { setWinStopId(e.target.value); setWinPreview(null); setWinModalError(null) }}
              >
                <option value="">
                  {isOnshoreModalOffering ? '— Chọn điểm dừng * —' : '— Hoạt động trên tàu / không gắn điểm dừng —'}
                </option>
                {stops.map(s => (
                  <option key={s.id} value={s.id} disabled={!s.shoreAccessApplicable}>
                    #{s.seq} {formatStopPortName(s)}{!s.shoreAccessApplicable ? ' (không hỗ trợ lên bờ)' : ''}
                  </option>
                ))}
              </select>
            </Field>
            <div className={styles.formGrid}>
              <Field htmlFor="win-start" label="Bắt đầu *">
                <CleanCoreDateTimeInput
                  id="win-start"
                  emitSentinels
                  value={winStartsLocal}
                  onChangeLocal={v => { setWinStartsLocal(v); setWinPreview(null); setWinModalError(null) }}
                />
              </Field>
              <Field htmlFor="win-end" label="Kết thúc *">
                <CleanCoreDateTimeInput
                  id="win-end"
                  emitSentinels
                  value={winEndsLocal}
                  onChangeLocal={v => { setWinEndsLocal(v); setWinPreview(null); setWinModalError(null) }}
                />
              </Field>
            </div>
            <Field htmlFor="win-cap" label="Sức chứa khung phục vụ (khách) *">
              <input
                id="win-cap"
                type="number"
                min={1}
                value={winCapacity}
                onChange={e => { setWinCapacity(e.target.value); setWinPreview(null); setWinModalError(null) }}
              />
            </Field>
            {winPreview && (
              <Notice tone={winPreview.status === 'FEASIBLE' ? 'success' : 'warning'} title={`Kết quả kiểm tra: ${winPreview.status === 'FEASIBLE' ? 'Khả thi' : 'Cần điều chỉnh'}`}>
                {winPreview.issues.length === 0
                  ? 'Khung thời gian phù hợp với lịch dừng cảng, sức chứa và hiệu lực đơn giá.'
                  : winPreview.issues.map(i => formatFeasibilityIssueVi(i)).join('; ')}
              </Notice>
            )}
          </form>
        </Modal>
        )
      })()}

      {/* 02C: Trip-specific Shore Confirmations (Program workspace; ASM write per BE V37) */}
      {mode === 'program' && (
        <Panel
          title={`Xác nhận cung ứng trên bờ cho chuyến này (${shoreConfirmations.length})`}
          actions={
            actorMode === 'asm' && cruise.status === 'DRAFT' && stops.length > 0 ? (
              <Button
                type="button"
                tone="secondary"
                size="compact"
                autoWidth
                onClick={() => {
                  const defaultStop =
                    stops.find(s => s.id === activeDiscoveryStopId && (s.shoreAvailableMinutes ?? 0) >= 60)
                    ?? stops.find(s => s.shoreAccessApplicable && (s.shoreAvailableMinutes ?? 0) >= 60)
                    ?? stops.find(s => s.shoreAccessApplicable)
                    ?? stops[0]
                  setConfStopId(defaultStop?.id ?? '')
                  setConfOfferingId('')
                  setConfStartsLocal('')
                  setConfEndsLocal('')
                  setConfCapacity('')
                  setConfSourceRef('')
                  setConfError(null)
                  setConfirmModalOpen(true)
                }}
              >
                Ghi nhận xác nhận cung ứng
              </Button>
            ) : undefined
          }
        >
          <div className={styles.stack}>
            <p className={styles.metaText} style={{ margin: 0 }}>
              Phân biệt: <strong>Điều kiện cung ứng chung</strong> (do đối tác khai báo) → <strong>Xác nhận cung ứng riêng cho chuyến này</strong> (bên dưới) → <strong>Khung hoạt động đã bố trí</strong> → <strong>Quyền lợi gói nghỉ dưỡng</strong>.
            </p>
            {shoreConfirmations.length === 0 ? (
              <Empty title="Chưa có xác nhận cung ứng trên bờ riêng cho chuyến này" />
            ) : (
              <DataTable
                label="Danh sách xác nhận cung ứng trên bờ"
                headers={['Điểm dừng', 'Hoạt động', 'Khung giờ xác nhận', 'Sức chứa', 'Nguồn xác nhận', 'Trạng thái', '']}
                numericColumns={[3]}
                compact
                stickyLastColumn
              >
                {shoreConfirmations.map(sc => {
                  const stop = stops.find(s => s.id === sc.cruisePortId)
                  const offeringDisplayName = resolveShoreConfirmationOfferingName(
                    sc.offeringId,
                    offerings,
                    shoreOfferingCandidates,
                    discoveryResult?.activities,
                  )
                  return (
                    <tr key={sc.id}>
                      <td className={styles.nowrap}>
                        {stop ? `#${stop.seq} ${formatStopPortName(stop)}` : 'Điểm dừng thuộc chuyến'}
                      </td>
                      <td className={styles.nowrap}>
                        <strong>{offeringDisplayName}</strong>
                      </td>
                      <td className={styles.nowrap}>
                        {formatVnDateTime(sc.confirmedStartsAt)} → {formatVnDateTime(sc.confirmedEndsAt)}
                      </td>
                      <td className={styles.numericCell}>{sc.confirmedCapacity} khách</td>
                      <td><span className={styles.metaText}>{sc.sourceReference ?? '—'}</span></td>
                      <td className={styles.nowrap}>
                        <Badge
                          label={sc.status === 'CONFIRMED' || sc.status === 'ACTIVE' ? 'Đã xác nhận' : 'Đã thu hồi'}
                          tone={sc.status === 'CONFIRMED' || sc.status === 'ACTIVE' ? 'success' : 'neutral'}
                        />
                      </td>
                      <td className={styles.nowrap}>
                        {actorMode === 'asm' && cruise.status === 'DRAFT' && (sc.status === 'CONFIRMED' || sc.status === 'ACTIVE') && sc.canRevoke !== false ? (
                          <Button
                            type="button"
                            tone="danger"
                            size="compact"
                            autoWidth
                            disabled={busy}
                            onClick={() => setConfirmDestructive({
                              kind: 'shore-confirmation',
                              confirmation: sc,
                              offeringName: offeringDisplayName,
                            })}
                          >
                            Thu hồi
                          </Button>
                        ) : actorMode === 'asm' && sc.canRevoke === false && sc.revokeBlocker === 'REVOKE_BLOCKED_BY_OFFERING_WINDOW' ? (
                          <span className={styles.metaText}>Đang gắn khung phục vụ</span>
                        ) : null}
                      </td>
                    </tr>
                  )
                })}
              </DataTable>
            )}
          </div>
        </Panel>
      )}

      {/* Weather Review Modal */}
      {openWeatherReview && (
        <Modal
          title="Ghi nhận đánh giá thời tiết"
          onClose={() => { if (!busy) { setOpenWeatherReview(false); setWeatherModalError(null) } }}
          busy={busy}
          dirty={Boolean(wxImpact.trim() || wxReason.trim() || wxDecision !== 'MONITOR')}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => { setOpenWeatherReview(false); setWeatherModalError(null) }}>Hủy</Button>
              <Button type="submit" form="cc-wx-review-form" tone="primary" autoWidth busy={busy}>Lưu đánh giá</Button>
            </div>
          }
        >
          <form id="cc-wx-review-form" className={styles.formStack} onSubmit={handleCreateWeatherReview} noValidate>
            {weatherModalError && (
              <Notice tone="error" title="Không thể lưu đánh giá thời tiết">
                {weatherModalError}
              </Notice>
            )}
            <Field htmlFor="wx-ref" label="Điểm tham chiếu thời tiết">
              <select id="wx-ref" value={wxRefId} onChange={e => setWxRefId(e.target.value)}>
                <option value="">— Đánh giá chung toàn chuyến —</option>
                {weatherRefs.map(wx => <option key={wx.id} value={wx.id}>{wx.locationLabel} ({formatVnDateTime(wx.forecastValidAt)})</option>)}
              </select>
            </Field>
            <Field htmlFor="wx-impact" label="Ảnh hưởng quan sát được *" hint={`${wxImpact.length} / 1.000 ký tự`}>
              <input
                id="wx-impact"
                type="text"
                maxLength={1000}
                value={wxImpact}
                onChange={e => { setWxImpact(e.target.value); if (weatherModalError) setWeatherModalError(null) }}
              />
            </Field>
            <Field htmlFor="wx-dec" label="Quyết định xử lý *">
              <select id="wx-dec" value={wxDecision} onChange={e => setWxDecision(e.target.value)}>
                <option value="MONITOR">Tiếp tục theo dõi</option>
                <option value="PROCEED">Giữ kế hoạch hiện tại</option>
                <option value="ADJUST_SCHEDULE">Đề xuất điều chỉnh lịch</option>
              </select>
            </Field>
            <Field htmlFor="wx-reason" label="Lý do & căn cứ *" hint={`${wxReason.length} / 1.000 ký tự`}>
              <input
                id="wx-reason"
                type="text"
                maxLength={1000}
                value={wxReason}
                onChange={e => { setWxReason(e.target.value); if (weatherModalError) setWeatherModalError(null) }}
              />
            </Field>
          </form>
        </Modal>
      )}

      {/* R2-P0: Unified confirmation modal for destructive program/resource actions */}
      {confirmDestructive && (
        <Modal
          title={
            confirmDestructive.kind === 'team'
              ? 'Xác nhận gỡ đội ngũ thuê ngoài'
              : confirmDestructive.kind === 'shore-confirmation'
                ? 'Xác nhận thu hồi xác nhận cung ứng trên bờ'
                : confirmDestructive.kind === 'offering'
                  ? 'Xác nhận gỡ dịch vụ khỏi chương trình'
                  : 'Xác nhận xóa khung giờ phục vụ'
          }
          onClose={() => { if (!busy) setConfirmDestructive(null) }}
          busy={busy}
          protectChanges={false}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={busy} onClick={() => setConfirmDestructive(null)}>
                Hủy
              </Button>
              <Button
                type="button"
                tone="danger"
                autoWidth
                busy={busy}
                onClick={async () => {
                  const target = confirmDestructive
                  setConfirmDestructive(null)
                  if (target.kind === 'team') await handleDeleteTeam(target.teamRole)
                  else if (target.kind === 'shore-confirmation') await handleRevokeShoreConfirmation(target.confirmation.id)
                  else if (target.kind === 'offering') await handleDeleteOffering(target.offering)
                  else await handleDeleteWindow(target.windowItem)
                }}
              >
                {confirmDestructive.kind === 'shore-confirmation' ? 'Xác nhận thu hồi' : 'Xác nhận xóa'}
              </Button>
            </div>
          }
        >
          <p style={{ margin: 0 }}>
            {confirmDestructive.kind === 'team' && (
              <>Gỡ <strong>{TEAM_ROLE_LABELS[confirmDestructive.teamRole]}</strong> khỏi chuyến <strong>{cruise.code}</strong>? Dự toán chi phí đội ngũ và trạng thái sẵn sàng sẽ tự động cập nhật lại.</>
            )}
            {confirmDestructive.kind === 'shore-confirmation' && (
              <>Thu hồi xác nhận cung ứng cho <strong>{confirmDestructive.offeringName}</strong> ({formatVnDateTime(confirmDestructive.confirmation.confirmedStartsAt)} → {formatVnDateTime(confirmDestructive.confirmation.confirmedEndsAt)})? Thao tác này không thể hoàn tác và kết quả tra cứu khả thi trên bờ cần được kiểm tra lại.</>
            )}
            {confirmDestructive.kind === 'offering' && (
              <>Gỡ <strong>{confirmDestructive.offering.offeringName}</strong> khỏi chương trình chuyến <strong>{cruise.code}</strong>? Nếu dịch vụ đang nằm trong gói nghỉ dưỡng hoặc có khung phục vụ, bạn cần gỡ liên kết trước.</>
            )}
            {confirmDestructive.kind === 'window' && (
              <>Xóa khung phục vụ của <strong>{confirmDestructive.offeringName}</strong> ({formatVnDateTime(confirmDestructive.windowItem.startsAt)} → {formatVnDateTime(confirmDestructive.windowItem.endsAt)})?</>
            )}
          </p>
        </Modal>
      )}

      {/* 02C & SC-FE01B: Create Trip-specific Shore Confirmation Modal (ReferencePicker — zero manual Offering UUID!) */}
      {confirmModalOpen && (() => {
        const selectedStop = stops.find(s => s.id === confStopId) ?? null
        const stopShoreMin = selectedStop?.shoreAvailableMinutes ?? null
        const activeConfOfferingIdsAtStop = new Set(
          shoreConfirmations
            .filter(sc => sc.cruisePortId === confStopId && (sc.status === 'CONFIRMED' || sc.status === 'ACTIVE'))
            .map(sc => sc.offeringId),
        )
        const durationByOfferingId = new Map<string, number>()
        const mergedMap = new Map<string, ReferencePickerOption>()
        // GĐ4-R2-P0-06: Strictly use BE stop-filtered candidates (/stops/{stopId}/shore-confirmation-candidates);
        // never fall back to global cross-port shoreOfferingCandidates (which triggers BE 422/409).
        if (!stopShoreCandidatesError) {
          for (const c of stopShoreCandidates) {
            if (c.durationMinutes != null) durationByOfferingId.set(c.offeringId, c.durationMinutes)
            const exceedsStopWindow = stopShoreMin !== null && c.durationMinutes != null && c.durationMinutes > stopShoreMin
            const hasExistingConf = activeConfOfferingIdsAtStop.has(c.offeringId) || c.existingConfirmations.some(x => x.status === 'CONFIRMED' || x.status === 'ACTIVE')
            mergedMap.set(c.offeringId, {
              id: c.offeringId,
              name: c.offeringName,
              code: c.offeringCode,
              meta: `${c.supplierName}${c.durationMinutes ? ` · ${formatDurationVi(c.durationMinutes)}` : ''}${c.capacity ? ` · Tối đa ${c.capacity} khách` : ''}${c.confirmationRequired ? ' · Yêu cầu xác nhận riêng' : ''}${hasExistingConf ? ' · Đã có xác nhận tại điểm dừng này' : ''}`,
              badgeLabel: exceedsStopWindow
                ? 'Vượt thời gian dừng'
                : hasExistingConf
                  ? 'Đã có xác nhận'
                  : c.confirmationRequired
                    ? 'Cần xác nhận'
                    : 'Hoạt động bờ tại cảng',
              badgeTone: exceedsStopWindow ? 'warning' : hasExistingConf ? 'success' : c.confirmationRequired ? 'warning' : 'neutral',
            })
          }
        }
        // Only merge discovery activities when discovery result matches the currently selected confirmation stop!
        const discoveryMatchesConfStop = Boolean(!stopShoreCandidatesError && discoveryResult && discoveryResult.cruiseId === cruise.id && discoveryResult.stopId === confStopId)
        if (discoveryMatchesConfStop && discoveryResult) {
          for (const a of discoveryResult.activities) {
            if (a.requiredTourMinutes != null && !durationByOfferingId.has(a.offeringId)) {
              durationByOfferingId.set(a.offeringId, a.requiredTourMinutes)
            }
            if (!mergedMap.has(a.offeringId)) {
              const exceedsStopWindow = stopShoreMin !== null && a.requiredTourMinutes != null && a.requiredTourMinutes > stopShoreMin
              mergedMap.set(a.offeringId, {
                id: a.offeringId,
                name: a.offeringName,
                code: a.offeringCode,
                meta: `${a.requiredTourMinutes ? formatDurationVi(a.requiredTourMinutes) : 'Chưa rõ thời lượng'}${a.confirmedCapacity !== null ? ` · Xác nhận ${a.confirmedCapacity} khách` : ''}`,
                badgeLabel: exceedsStopWindow
                  ? 'Vượt thời gian dừng'
                  : a.status === 'FEASIBLE'
                    ? 'Khả thi tại điểm này'
                    : 'Chưa xác nhận / cần kiểm tra',
                badgeTone: exceedsStopWindow ? 'warning' : a.status === 'FEASIBLE' ? 'success' : 'neutral',
              })
            }
          }
        }
        const shorePickerOptions = Array.from(mergedMap.values())
        const selectedDurationMin = confOfferingId ? (durationByOfferingId.get(confOfferingId) ?? null) : null
        const durationExceedsStop = Boolean(
          selectedStop && stopShoreMin !== null && selectedDurationMin !== null && selectedDurationMin > stopShoreMin,
        )
        const selectedStopInapplicable = Boolean(selectedStop && !selectedStop.shoreAccessApplicable)
        const existingConfirmationsForPair = shoreConfirmations.filter(
          sc =>
            sc.cruisePortId === confStopId
            && sc.offeringId === confOfferingId
            && (sc.status === 'CONFIRMED' || sc.status === 'ACTIVE'),
        )
        const confHasInvalidDate =
          isIncompleteOrInvalidDateSentinel(confStartsLocal)
          || isIncompleteOrInvalidDateSentinel(confEndsLocal)
        const confStartIso = !confHasInvalidDate && confStartsLocal ? toIctOffsetTimestamp(confStartsLocal) : null
        const confEndIso = !confHasInvalidDate && confEndsLocal ? toIctOffsetTimestamp(confEndsLocal) : null
        const confStartMs = confStartIso ? Date.parse(confStartIso) : Number.NaN
        const confEndMs = confEndIso ? Date.parse(confEndIso) : Number.NaN
        const confTimeInverted =
          !Number.isNaN(confStartMs)
          && !Number.isNaN(confEndMs)
          && confEndMs <= confStartMs
        const overlapsExistingConfirmation =
          !Number.isNaN(confStartMs)
          && !Number.isNaN(confEndMs)
          && confEndMs > confStartMs
          && existingConfirmationsForPair.some(sc => {
            const s = Date.parse(sc.confirmedStartsAt)
            const e = Date.parse(sc.confirmedEndsAt)
            return !Number.isNaN(s) && !Number.isNaN(e) && confStartMs < e && confEndMs > s
          })
        const selectedStopMissingWindow = Boolean(
          selectedStop
          && selectedStop.shoreAccessApplicable
          && (!selectedStop.earliestDisembarkAt || !selectedStop.allAboardDeadlineAt),
        )
        const selectedCandidateCapLimit =
          stopShoreCandidates.find(c => c.offeringId === confOfferingId)?.capacity
          ?? shoreOfferingCandidates.find(c => c.offeringId === confOfferingId)?.capacity
          ?? null
        const confCapExceedsOffering = Boolean(
          selectedCandidateCapLimit !== null
          && /^\d+$/.test(confCapacity.trim())
          && Number(confCapacity.trim()) > selectedCandidateCapLimit,
        )
        const outsideStopWindow = Boolean(
          selectedStop
            && !Number.isNaN(confStartMs)
            && !Number.isNaN(confEndMs)
            && ((selectedStop.earliestDisembarkAt && confStartMs < Date.parse(selectedStop.earliestDisembarkAt))
              || (selectedStop.allAboardDeadlineAt && confEndMs > Date.parse(selectedStop.allAboardDeadlineAt))),
        )
        const confDirty = Boolean(confOfferingId || confStartsLocal || confEndsLocal || confCapacity || confSourceRef.trim())

        return (
        <Modal
          title="Ghi nhận xác nhận cung ứng trên bờ cho chuyến"
          onClose={() => { if (!busy) setConfirmModalOpen(false) }}
          busy={busy}
          dirty={confDirty}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => setConfirmModalOpen(false)}>Hủy</Button>
              <Button
                type="submit"
                form="cc-shore-conf-form"
                tone="primary"
                autoWidth
                busy={busy}
                disabled={
                  Boolean(stopShoreCandidatesError)
                  || shorePickerOptions.length === 0
                  || !confOfferingId
                  || !confStartsLocal
                  || !confEndsLocal
                  || confHasInvalidDate
                  || confTimeInverted
                  || !confCapacity
                  || confCapExceedsOffering
                  || !confSourceRef.trim()
                  || durationExceedsStop
                  || selectedStopInapplicable
                  || selectedStopMissingWindow
                  || overlapsExistingConfirmation
                  || outsideStopWindow
                }
              >
                Lưu xác nhận
              </Button>
            </div>
          }
        >
          <form id="cc-shore-conf-form" className={styles.formStack} onSubmit={handleCreateShoreConfirmation} noValidate>
            {confError && <Notice tone="error" title="Không thể ghi nhận xác nhận">{confError}</Notice>}
            <Field htmlFor="conf-stop" label="Điểm dừng trên hải trình *">
              <select
                id="conf-stop"
                value={confStopId}
                onChange={e => {
                  setConfStopId(e.target.value)
                  setConfOfferingId('')
                  setConfStartsLocal('')
                  setConfEndsLocal('')
                  setConfError(null)
                }}
              >
                {stops.map(s => (
                  <option key={s.id} value={s.id}>
                    #{s.seq} {formatStopPortName(s)} ({formatDurationVi(s.shoreAvailableMinutes)} lên bờ)
                  </option>
                ))}
              </select>
            </Field>
            {selectedStop && (
              <p className={styles.metaText} style={{ margin: 0 }}>
                Điểm dừng đang chọn: <strong>#{selectedStop.seq} {formatStopPortName(selectedStop)}</strong> · Khung xuống bờ → hạn trở lại tàu:{' '}
                <strong>{formatVnDateTime(selectedStop.earliestDisembarkAt)} → {formatVnDateTime(selectedStop.allAboardDeadlineAt)}</strong> ({formatDurationVi(selectedStop.shoreAvailableMinutes)}).
                {' '}Vui lòng nhập chính xác khung giờ do đối tác xác nhận bên trong khoảng này (không tự lấy toàn bộ thời gian tàu đậu).
              </p>
            )}
            {selectedStopInapplicable && (
              <Notice tone="error" title="Điểm dừng không hỗ trợ lên bờ">
                Điểm dừng này không mở hoạt động lên bờ nên không thể ghi nhận xác nhận cung ứng trên bờ.
              </Notice>
            )}
            {selectedStopMissingWindow && (
              <Notice tone="error" title="Điểm dừng chưa cấu hình cửa sổ xuống bờ">
                Điểm dừng này chưa có đủ mốc giờ xuống bờ sớm nhất và hạn trở lại tàu. Hãy cập nhật thời gian điểm dừng ở mục Hải trình trước khi ghi nhận xác nhận cung ứng.
              </Notice>
            )}
            {stopShoreCandidatesError && (
              <Notice tone="error" title="Không tải được danh sách hoạt động trên bờ tại điểm dừng">
                <div className={styles.cardHeaderRow}>
                  <span>{stopShoreCandidatesError}</span>
                  <Button
                    type="button"
                    tone="secondary"
                    size="compact"
                    autoWidth
                    onClick={() => setCandidatesReloadTick(v => v + 1)}
                  >
                    Thử lại
                  </Button>
                </div>
              </Notice>
            )}
            {stopShoreCandidatesLoading ? (
              <p className={styles.metaText}>Đang tải danh sách hoạt động trên bờ tương thích tại điểm dừng…</p>
            ) : stopShoreCandidatesError ? null : shorePickerOptions.length === 0 ? (
              <Notice tone="warning" title="Điểm dừng này chưa có hoạt động trên bờ tương thích">
                Hiện chưa có hoạt động trên bờ đã phê duyệt biểu giá và gắn địa điểm tại cảng của điểm dừng này. Hãy kiểm tra phần Địa điểm tổ chức bờ hoặc hợp đồng đối tác.
              </Notice>
            ) : (
              <ReferencePicker
                label="Chọn hoạt động trên bờ *"
                searchPlaceholder="Tìm theo tên hoạt động, mã hoặc nhà cung cấp…"
                changeLabel="Đổi hoạt động"
                options={shorePickerOptions}
                value={confOfferingId}
                onChange={nextOffId => {
                  setConfOfferingId(nextOffId)
                  setConfError(null)
                  const stopCand = stopShoreCandidates.find(c => c.offeringId === nextOffId)
                  const catalogCand = shoreOfferingCandidates.find(c => c.offeringId === nextOffId)
                  const resolvedCap = stopCand?.capacity ?? catalogCand?.capacity ?? null
                  if (resolvedCap) setConfCapacity(String(resolvedCap))
                }}
              />
            )}
            {existingConfirmationsForPair.length > 0 && (
              <Notice tone={overlapsExistingConfirmation ? 'error' : 'warning'} title={`Đã có ${existingConfirmationsForPair.length} xác nhận đang hiệu lực tại điểm dừng này`}>
                {existingConfirmationsForPair.map(sc => `${formatVnDateTime(sc.confirmedStartsAt)} → ${formatVnDateTime(sc.confirmedEndsAt)} (${sc.confirmedCapacity} khách)`).join('; ')}.
                {overlapsExistingConfirmation
                  ? ' Khung giờ bạn nhập đang trùng/giao nhau với xác nhận hiện có. Hãy thu hồi xác nhận cũ trước khi tạo xác nhận thay thế.'
                  : ' Nếu cần điều chỉnh mốc giờ, bạn có thể thu hồi xác nhận cũ rồi tạo lại xác nhận mới.'}
              </Notice>
            )}
            {outsideStopWindow && (
              <Notice tone="error" title="Khung giờ xác nhận nằm ngoài thời gian lên bờ của điểm dừng">
                Thời gian đối tác xác nhận phải nằm trong khoảng xuống bờ và hạn trở lại tàu của điểm dừng đang chọn.
              </Notice>
            )}
            {durationExceedsStop && selectedStop && (
              <Notice tone="error" title="Thời lượng hoạt động vượt quá thời gian lên bờ tại điểm dừng">
                Hoạt động đã chọn cần <strong>{formatDurationVi(selectedDurationMin)}</strong> nhưng điểm dừng{' '}
                <strong>#{selectedStop.seq} {formatStopPortName(selectedStop)}</strong> chỉ có{' '}
                <strong>{formatDurationVi(stopShoreMin)}</strong> lên bờ. Hãy chọn điểm dừng khác hoặc hoạt động phù hợp hơn.
              </Notice>
            )}
            {confCapExceedsOffering && selectedCandidateCapLimit !== null && (
              <Notice tone="error" title="Sức chứa vượt giới hạn hoạt động">
                Sức chứa xác nhận vượt quá sức chứa khai báo của hoạt động (tối đa <strong>{selectedCandidateCapLimit} khách</strong>).
              </Notice>
            )}
            {confHasInvalidDate && (
              <Notice tone="error" title="Thời gian xác nhận không hợp lệ">
                Vui lòng nhập đầy đủ ngày và giờ hợp lệ theo giờ Việt Nam (dd/MM/yyyy HH:mm).
              </Notice>
            )}
            {confTimeInverted && (
              <Notice tone="error" title="Khung giờ xác nhận bị đảo ngược">
                Giờ kết thúc phục vụ xác nhận phải sau giờ bắt đầu.
              </Notice>
            )}
            {selectedStop?.earliestDisembarkAt && selectedStop?.allAboardDeadlineAt && (
              <div className={styles.actionRow}>
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  disabled={busy}
                  onClick={() => {
                    setConfStartsLocal(toIctDateTimeLocal(selectedStop.earliestDisembarkAt))
                    setConfEndsLocal(toIctDateTimeLocal(selectedStop.allAboardDeadlineAt))
                    setConfError(null)
                  }}
                >
                  Điền theo cửa sổ xuống bờ
                </Button>
              </div>
            )}
            <div className={styles.formGrid}>
              <Field htmlFor="conf-start" label="Bắt đầu phục vụ xác nhận *">
                <CleanCoreDateTimeInput id="conf-start" emitSentinels value={confStartsLocal} onChangeLocal={setConfStartsLocal} />
              </Field>
              <Field htmlFor="conf-end" label="Kết thúc phục vụ xác nhận *">
                <CleanCoreDateTimeInput id="conf-end" emitSentinels value={confEndsLocal} onChangeLocal={setConfEndsLocal} />
              </Field>
            </div>
            <div className={styles.formGrid}>
              <Field
                htmlFor="conf-cap"
                label="Sức chứa xác nhận (khách) *"
                hint={selectedCandidateCapLimit !== null ? `Tối đa ${selectedCandidateCapLimit} khách theo khai báo hoạt động.` : undefined}
              >
                <input id="conf-cap" type="number" min={1} max={selectedCandidateCapLimit ?? undefined} value={confCapacity} onChange={e => setConfCapacity(e.target.value)} />
              </Field>
              <Field htmlFor="conf-ref" label="Nguồn xác nhận (email / văn bản) *" hint={`${confSourceRef.length} / 500 ký tự`}>
                <input id="conf-ref" type="text" maxLength={500} value={confSourceRef} onChange={e => setConfSourceRef(e.target.value)} placeholder="VD: EMAIL-CONF-01" />
              </Field>
            </div>
          </form>
        </Modal>
        )
      })()}

      {/* FE-PLAN-01: Add ONBOARD commercial service / SHIP_INCLUDED activity to cruise program */}
      {addOnboardOpen && (() => {
        const addedOfferingIds = new Set(offerings.map(o => o.offeringId))
        const filteredCandidates = onboardOfferingCandidates.filter(c =>
          onboardKindFilter === 'ALL' ? true : c.sourceKind === onboardKindFilter,
        )
        const pickerOptions: ReferencePickerOption[] = filteredCandidates.map(c => {
          const alreadyAdded = addedOfferingIds.has(c.offeringId)
          const areaUnknown = Boolean(c.shipAreaUnknown || (c.shipAreaId && !c.shipAreaStatus))
          const areaNotReady = !c.operationallyEligible || areaUnknown || Boolean(c.shipAreaStatus && c.shipAreaStatus !== 'ACTIVE')
          const areaMeta = c.shipAreaName
            ? `${c.shipAreaName}${c.deckCode ? ` (${formatDeckCodeLabelVi(c.deckCode)})` : ''}`
            : c.shipAreaLoadError
              ? 'Không xác minh được khu vực tàu'
              : 'Vị trí trên tàu'
          const sourceMeta = c.sourceKind === 'SHIP_INCLUDED'
            ? 'Bao gồm theo tàu'
            : c.supplierName
              ? `${c.supplierName} · ${c.rates.length} biểu giá đã duyệt`
              : `${c.rates.length} biểu giá đã duyệt`
          return {
            id: c.placementId,
            name: c.offeringName,
            code: c.offeringCode,
            meta: `${areaMeta} · ${sourceMeta}`,
            badgeLabel: alreadyAdded
              ? 'Đã có trong chuyến'
              : areaUnknown
                ? 'Chưa rõ trạng thái khu vực'
                : areaNotReady
                  ? 'Khu vực chưa sẵn sàng'
                  : c.sourceKind === 'SHIP_INCLUDED'
                    ? 'Hoạt động tàu'
                    : c.rates.length > 0
                      ? 'Dịch vụ thương mại'
                      : 'Chưa có biểu giá duyệt',
            badgeTone: alreadyAdded
              ? 'neutral'
              : areaNotReady
                ? 'warning'
                : c.sourceKind === 'SHIP_INCLUDED'
                  ? 'neutral'
                  : c.rates.length > 0
                    ? 'success'
                    : 'warning',
          }
        })
        const selectedCandidate = onboardOfferingCandidates.find(c => c.placementId === selectedOnboardPlacementId) ?? null
        const selectedAreaUnknown = Boolean(
          selectedCandidate && (selectedCandidate.shipAreaUnknown || (selectedCandidate.shipAreaId && !selectedCandidate.shipAreaStatus)),
        )
        const selectedAreaNotReady = Boolean(
          selectedCandidate && (!selectedCandidate.operationallyEligible || selectedAreaUnknown || (selectedCandidate.shipAreaStatus && selectedCandidate.shipAreaStatus !== 'ACTIVE')),
        )
        const alreadyInCruise = Boolean(selectedCandidate && addedOfferingIds.has(selectedCandidate.offeringId))
        const depDateVn = isoToVnDateYmd(cruise.departureAt)
        const retDateVn = isoToVnDateYmd(cruise.returnAt, true)
        const selectedMenu = selectedCandidate?.menus.find(m => m.menuId === onboardMenuId) ?? null
        const menuOutsideVoyage = Boolean(
          selectedMenu && depDateVn && retDateVn && (selectedMenu.effectiveFrom > depDateVn || selectedMenu.effectiveTo < retDateVn),
        )
        const selectedRate = selectedCandidate?.rates.find(r => r.rateId === onboardRateId) ?? null
        const rateCoverage =
          selectedCandidate?.sourceKind === 'COMMERCIAL' && selectedRate && depDateVn && retDateVn
            ? evaluateOnboardRateCoverageForCruise({
                effectiveFrom: selectedRate.effectiveFrom,
                effectiveTo: selectedRate.effectiveTo,
                contractValidFrom: selectedRate.contractValidFrom,
                contractValidTo: selectedRate.contractValidTo,
                cruiseDepartureDateVn: depDateVn,
                cruiseReturnDateVn: retDateVn,
                coverageMode: onboardCoverageMode,
              })
            : null
        const canSubmitOnboard = Boolean(
          selectedCandidate
          && !alreadyInCruise
          && (selectedCandidate.sourceKind === 'SHIP_INCLUDED' || (Boolean(selectedRate) && (!rateCoverage || rateCoverage.compatible))),
        )
        return (
          <Modal
            title="Thêm dịch vụ / hoạt động trên tàu"
            description="Chọn dịch vụ thương mại hoặc hoạt động chung đã được bố trí khu vực trên tàu của chuyến."
            onClose={() => { if (!busy) setAddOnboardOpen(false) }}
            busy={busy}
            dirty={Boolean(selectedOnboardPlacementId || onboardRateId || onboardMenuId)}
            large
            footer={
              <div className={styles.modalFooter}>
                <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => setAddOnboardOpen(false)}>Hủy</Button>
                <Button type="submit" form="cc-add-onboard-form" tone="primary" autoWidth busy={busy} disabled={!canSubmitOnboard}>
                  Thêm vào chương trình
                </Button>
              </div>
            }
          >
            <form id="cc-add-onboard-form" className={styles.formStack} onSubmit={handleAddOnboardOffering} noValidate>
              {onboardModalError && <Notice tone="error" title="Không thể thêm dịch vụ trên tàu">{onboardModalError}</Notice>}
              <Field htmlFor="onboard-kind-filter" label="Phân loại nguồn cung ứng">
                <select
                  id="onboard-kind-filter"
                  value={onboardKindFilter}
                  disabled={busy}
                  onChange={e => {
                    setOnboardKindFilter(e.target.value as 'ALL' | 'COMMERCIAL' | 'SHIP_INCLUDED')
                    setSelectedOnboardPlacementId('')
                    setOnboardRateId('')
                    setOnboardMenuId('')
                    setOnboardModalError(null)
                  }}
                >
                  <option value="ALL">Tất cả ({onboardOfferingCandidates.length})</option>
                  <option value="COMMERCIAL">Dịch vụ thương mại trên tàu ({onboardOfferingCandidates.filter(c => c.sourceKind === 'COMMERCIAL').length})</option>
                  <option value="SHIP_INCLUDED">Hoạt động chung theo tàu ({onboardOfferingCandidates.filter(c => c.sourceKind === 'SHIP_INCLUDED').length})</option>
                </select>
              </Field>
              {pickerOptions.length === 0 ? (
                <Notice tone="warning" title="Chưa có vị trí dịch vụ trên tàu khả dụng">
                  Tàu hiện tại chưa có dịch vụ thương mại hoặc hoạt động chung nào được bố trí khu vực hoạt động. Vui lòng thiết lập bố trí trên tàu ở mục Bố trí khu vực trước.
                </Notice>
              ) : (
                <ReferencePicker
                  label="Chọn dịch vụ / hoạt động đã bố trí trên tàu *"
                  searchPlaceholder="Tìm theo tên dịch vụ, mã, khu vực tàu hoặc đối tác…"
                  changeLabel="Đổi dịch vụ"
                  options={pickerOptions}
                  value={selectedOnboardPlacementId}
                  onChange={nextPlacementId => {
                    setSelectedOnboardPlacementId(nextPlacementId)
                    setOnboardModalError(null)
                    const nextCand = onboardOfferingCandidates.find(c => c.placementId === nextPlacementId)
                    if (nextCand && nextCand.sourceKind === 'COMMERCIAL') {
                      const fullVoyageRate = depDateVn && retDateVn
                        ? nextCand.rates.find(r =>
                            evaluateOnboardRateCoverageForCruise({
                              effectiveFrom: r.effectiveFrom,
                              effectiveTo: r.effectiveTo,
                              contractValidFrom: r.contractValidFrom,
                              contractValidTo: r.contractValidTo,
                              cruiseDepartureDateVn: depDateVn,
                              cruiseReturnDateVn: retDateVn,
                              coverageMode: 'FULL_VOYAGE',
                            }).compatible,
                          )
                        : null
                      const bestRate = fullVoyageRate ?? nextCand.rates[0] ?? null
                      setOnboardRateId(bestRate?.rateId ?? '')
                      setOnboardCoverageMode(fullVoyageRate ? 'FULL_VOYAGE' : 'SCHEDULED_WINDOWS')
                      setOnboardMenuId('')
                    } else {
                      setOnboardRateId('')
                      setOnboardMenuId('')
                      setOnboardCoverageMode('FULL_VOYAGE')
                    }
                  }}
                />
              )}

              {selectedCandidate && alreadyInCruise && (
                <Notice tone="warning" title="Dịch vụ đã tồn tại trong chương trình">
                  <strong>{selectedCandidate.offeringName}</strong> đã được thêm vào chuyến này. Hãy chọn dịch vụ khác hoặc chỉnh sửa trực tiếp trong danh sách.
                </Notice>
              )}

              {selectedCandidate && !alreadyInCruise && (
                <>
                  {selectedAreaNotReady && (
                    <Notice tone="warning" title="Khu vực bố trí trên tàu hiện chưa sẵn sàng vận hành">
                      Khu vực bố trí của dịch vụ này đang tạm ngưng hoặc chưa đạt điều kiện vận hành; việc thêm khung giờ phục vụ sau đó có thể bị chặn cho đến khi khu vực được kích hoạt lại.
                    </Notice>
                  )}
                  {selectedCandidate.operatingConditions && (
                    <p className={styles.metaText} style={{ margin: 0 }}>
                      Điều kiện vận hành tại khu vực: {selectedCandidate.operatingConditions}
                    </p>
                  )}
                  <Field htmlFor="onboard-coverage" label="Chế độ bao phủ *">
                    <select
                      id="onboard-coverage"
                      value={onboardCoverageMode}
                      disabled={busy}
                      onChange={e => { setOnboardCoverageMode(e.target.value as CoverageMode); setOnboardModalError(null) }}
                    >
                      <option value="FULL_VOYAGE">Suốt chuyến (phục vụ xuyên suốt lịch trình)</option>
                      <option value="SCHEDULED_WINDOWS">Theo khung phục vụ (bố trí theo từng khung giờ)</option>
                    </select>
                  </Field>

                  {selectedCandidate.sourceKind === 'COMMERCIAL' && (
                    <>
                      {selectedCandidate.rates.length === 0 ? (
                        <Notice tone="error" title="Chưa có biểu giá đã phê duyệt">
                          Dịch vụ <strong>{selectedCandidate.offeringName}</strong> chưa có biểu giá đã phê duyệt thuộc hợp đồng đang hiệu lực để gắn vào chuyến.
                        </Notice>
                      ) : (
                        <Field htmlFor="onboard-rate" label="Biểu giá thương mại đã duyệt *">
                          <select
                            id="onboard-rate"
                            value={onboardRateId}
                            disabled={busy}
                            onChange={e => { setOnboardRateId(e.target.value); setOnboardModalError(null) }}
                          >
                            <option value="">— Chọn biểu giá —</option>
                            {selectedCandidate.rates.map(r => (
                              <option key={r.rateId} value={r.rateId}>
                                {formatVndAmount(r.priceVnd)}/khách · Hoa hồng {(r.commissionRate * 100).toFixed(1)}% · HĐ {r.contractCode} ({formatLocalDateVi(r.effectiveFrom)} → {formatLocalDateVi(r.effectiveTo)})
                              </option>
                            ))}
                          </select>
                        </Field>
                      )}
                      {rateCoverage && !rateCoverage.compatible && (
                        <Notice tone="warning" title="Biểu giá chưa khớp chế độ bao phủ">
                          {rateCoverage.reason}
                        </Notice>
                      )}
                      {selectedCandidate.shipAreaLoadError && (
                        <Notice tone="error" title="Không thể xác minh trạng thái khu vực trên tàu">
                          {selectedCandidate.shipAreaLoadError} Không thể coi vị trí này là sẵn sàng cho đến khi tải lại danh sách khu vực tàu thành công.
                        </Notice>
                      )}
                      {selectedCandidate.menusLoadError && (
                        <Notice tone="warning" title="Không thể tải thực đơn tùy chọn của đối tác">
                          {selectedCandidate.menusLoadError} Bạn có thể thử tải lại trang để chọn thực đơn hoặc tiếp tục thêm dịch vụ mà không gắn thực đơn riêng.
                        </Notice>
                      )}
                      {selectedCandidate.menus.length > 0 && (
                        <Field htmlFor="onboard-menu" label="Thực đơn áp dụng (tùy chọn)">
                          <select
                            id="onboard-menu"
                            value={onboardMenuId}
                            disabled={busy}
                            onChange={e => setOnboardMenuId(e.target.value)}
                          >
                            <option value="">— Không gắn thực đơn riêng —</option>
                            {selectedCandidate.menus.map(m => (
                              <option key={m.menuId} value={m.menuId}>
                                {m.name} ({formatLocalDateVi(m.effectiveFrom)} → {formatLocalDateVi(m.effectiveTo)})
                              </option>
                            ))}
                          </select>
                        </Field>
                      )}
                      {menuOutsideVoyage && (
                        <Notice tone="warning" title="Thực đơn chưa bao phủ trọn khung ngày chuyến">
                          Kỳ hiệu lực của thực đơn đã chọn không bao phủ trọn khoảng ngày khởi hành → trở về của chuyến nên hệ thống sẽ từ chối khi lưu. Vui lòng chọn thực đơn phù hợp hoặc bỏ chọn thực đơn.
                        </Notice>
                      )}
                    </>
                  )}
                </>
              )}
            </form>
          </Modal>
        )
      })()}

      {/* GĐ4-P1-02: Edit commercial offering rate & menu modal */}
      {editOfferingTarget && (() => {
        const matchedCand = onboardOfferingCandidates.find(c => c.placementId === editOfferingTarget.placementId) ?? null
        const depDateVn = isoToVnDateYmd(cruise.departureAt)
        const retDateVn = isoToVnDateYmd(cruise.returnAt, true)
        const pickedRate = matchedCand?.rates.find(r => r.rateId === editOfferingRateId) ?? null
        const rateCov =
          pickedRate && depDateVn && retDateVn
            ? evaluateOnboardRateCoverageForCruise({
                effectiveFrom: pickedRate.effectiveFrom,
                effectiveTo: pickedRate.effectiveTo,
                contractValidFrom: pickedRate.contractValidFrom,
                contractValidTo: pickedRate.contractValidTo,
                cruiseDepartureDateVn: depDateVn,
                cruiseReturnDateVn: retDateVn,
                coverageMode: editOfferingTarget.coverageMode,
              })
            : null
        const editOfferingDirty =
          editOfferingRateId !== (editOfferingTarget.rateId ?? '')
          || editOfferingMenuId !== (editOfferingTarget.menuId ?? '')
        const pickedEditMenu = matchedCand?.menus.find(m => m.menuId === editOfferingMenuId) ?? null
        const editMenuOutsideVoyage = Boolean(
          pickedEditMenu && depDateVn && retDateVn && (pickedEditMenu.effectiveFrom > depDateVn || pickedEditMenu.effectiveTo < retDateVn),
        )
        const hasExistingMenu = Boolean(editOfferingTarget.menuId)
        return (
          <Modal
            title={`Đổi biểu giá & thực đơn — ${editOfferingTarget.offeringName}`}
            description="Thay đổi biểu giá sẽ tự động cập nhật lại đơn giá, hoa hồng và phần trả đối tác của các gói nghỉ dưỡng liên quan."
            onClose={() => { if (!busy) setEditOfferingTarget(null) }}
            busy={busy}
            dirty={editOfferingDirty}
            footer={
              <div className={styles.modalFooter}>
                <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => setEditOfferingTarget(null)}>Hủy</Button>
                <Button
                  type="submit"
                  form="cc-edit-offering-rate-form"
                  tone="primary"
                  autoWidth
                  busy={busy}
                  disabled={!pickedRate || Boolean(rateCov && !rateCov.compatible)}
                >
                  Lưu thay đổi
                </Button>
              </div>
            }
          >
            <form id="cc-edit-offering-rate-form" className={styles.formStack} onSubmit={handleSaveOfferingRateMenu} noValidate>
              {editOfferingError && <Notice tone="error" title="Không thể cập nhật dịch vụ">{editOfferingError}</Notice>}
              <p className={styles.metaText} style={{ margin: 0 }}>
                Chế độ bao phủ hiện tại: <strong>{COVERAGE_MODE_LABELS[editOfferingTarget.coverageMode]}</strong>
              </p>
              <Field htmlFor="edit-offering-rate" label="Biểu giá thương mại đã duyệt *">
                <select
                  id="edit-offering-rate"
                  value={editOfferingRateId}
                  disabled={busy}
                  onChange={e => { setEditOfferingRateId(e.target.value); setEditOfferingError(null) }}
                >
                  <option value="">— Chọn biểu giá —</option>
                  {(matchedCand?.rates ?? []).map(r => (
                    <option key={r.rateId} value={r.rateId}>
                      {formatVndAmount(r.priceVnd)}/khách · Hoa hồng {(r.commissionRate * 100).toFixed(1)}% · HĐ {r.contractCode} ({formatLocalDateVi(r.effectiveFrom)} → {formatLocalDateVi(r.effectiveTo)})
                    </option>
                  ))}
                </select>
              </Field>
              {rateCov && !rateCov.compatible && (
                <Notice tone="warning" title="Biểu giá chưa khớp chế độ bao phủ">
                  {rateCov.reason}
                </Notice>
              )}
              {((matchedCand?.menus.length ?? 0) > 0 || hasExistingMenu) && (
                <Field
                  htmlFor="edit-offering-menu"
                  label="Thực đơn áp dụng (tùy chọn)"
                  hint={hasExistingMenu ? 'Chọn "Không gắn thực đơn riêng" để gỡ thực đơn hiện tại khỏi dịch vụ trên chuyến.' : 'Thực đơn áp dụng phải đang hoạt động và bao phủ toàn bộ khoảng ngày của chuyến.'}
                >
                  <select
                    id="edit-offering-menu"
                    value={editOfferingMenuId}
                    disabled={busy}
                    onChange={e => setEditOfferingMenuId(e.target.value)}
                  >
                    <option value="">
                      — Không gắn thực đơn riêng —
                    </option>
                    {(matchedCand?.menus ?? []).map(m => (
                      <option key={m.menuId} value={m.menuId}>
                        {m.name} ({formatLocalDateVi(m.effectiveFrom)} → {formatLocalDateVi(m.effectiveTo)})
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              {editMenuOutsideVoyage && (
                <Notice tone="warning" title="Thực đơn chưa bao phủ trọn khung ngày chuyến">
                  Kỳ hiệu lực của thực đơn đã chọn không bao phủ trọn khoảng ngày khởi hành → trở về của chuyến nên hệ thống sẽ từ chối khi lưu.
                </Notice>
              )}
            </form>
          </Modal>
        )
      })()}

      {/* FE-PLAN-01: Reassign onboard placement modal (e.g. after ship replacement cleared placementId) */}
      {reassignPlacementTarget && (() => {
        const matchingPlacements = onboardOfferingCandidates.filter(c => c.offeringId === reassignPlacementTarget.offeringId)
        return (
          <Modal
            title={`Gắn lại vị trí trên tàu — ${reassignPlacementTarget.offeringName}`}
            description="Sau khi thay tàu hoặc thay đổi khu vực, cần chọn vị trí bố trí hợp lệ thuộc tàu hiện tại trước khi gửi phê duyệt."
            onClose={() => { if (!busy) setReassignPlacementTarget(null) }}
            busy={busy}
            dirty={Boolean(reassignPlacementId && reassignPlacementId !== (reassignPlacementTarget.placementId ?? ''))}
            footer={
              <div className={styles.modalFooter}>
                <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => setReassignPlacementTarget(null)}>Hủy</Button>
                <Button
                  type="submit"
                  form="cc-reassign-placement-form"
                  tone="primary"
                  autoWidth
                  busy={busy}
                  disabled={matchingPlacements.length === 0 || !reassignPlacementId}
                >
                  Lưu vị trí tàu
                </Button>
              </div>
            }
          >
            <form id="cc-reassign-placement-form" className={styles.formStack} onSubmit={handleReassignPlacement} noValidate>
              {reassignPlacementError && <Notice tone="error" title="Không thể cập nhật vị trí">{reassignPlacementError}</Notice>}
              {matchingPlacements.length === 0 ? (
                <Notice tone="warning" title="Tàu hiện tại chưa có vị trí bố trí cho dịch vụ này">
                  Dịch vụ <strong>{reassignPlacementTarget.offeringName}</strong> chưa được bố trí khu vực trên tàu hiện tại. Hãy bố trí khu vực trên tàu mới hoặc gỡ dịch vụ khỏi chương trình chuyến.
                </Notice>
              ) : (
                <Field htmlFor="reassign-placement-select" label="Chọn vị trí bố trí trên tàu hiện tại *">
                  <select
                    id="reassign-placement-select"
                    value={reassignPlacementId}
                    disabled={busy}
                    onChange={e => setReassignPlacementId(e.target.value)}
                  >
                    <option value="">— Chọn khu vực bố trí —</option>
                    {matchingPlacements.map(p => (
                      <option key={p.placementId} value={p.placementId}>
                        {p.shipAreaName ?? 'Khu vực trên tàu'}{p.deckCode ? ` · ${formatDeckCodeLabelVi(p.deckCode)}` : ''} ({p.offeringCode})
                      </option>
                    ))}
                  </select>
                </Field>
              )}
            </form>
          </Modal>
        )
      })()}
    </div>
  )
}
