import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  Badge,
  Button,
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
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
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
  formatSlackVi,
  formatVnDateTime,
  formatVndAmount,
  formatWeatherAvailabilityLabel,
  listStopEligibleActivities,
  patchCruiseOffering,
  patchOfferingWindow,
  previewOfferingWindow,
  refreshWeatherReferences,
  replaceCruiseTeams,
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
  type ShoreTripConfirmationView,
  type TeamRole,
  type WeatherReferenceView,
  type WeatherReviewView,
  formatWeatherDecisionVi,
} from './planning-api'
import { resolveDiscoveryDefaultHeadcount } from './planning-integrity'
import { toIctOffsetTimestamp } from './draft-leg-preview-helpers'
import styles from './PlanningWorkspace.module.css'

export type PlanningCandidatePickerRenderer = (props: {
  selectedId: string | null
  onSelect: (candidate: { id: string; username: string }) => void
  onSelectionInvalidated?: () => void
}) => ReactNode

export type OpsManagerPickerRenderer = (props: {
  targetRole: 'CRUISE_MANAGER' | 'STAFF_MANAGER'
  selectedId: string | null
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
}

function isoToVnDatetimeLocal(iso: string | null | undefined): string {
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
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`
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

export function StudioResourcesTab({
  mode,
  actorMode = 'cm',
  initialStopId,
  cruise,
  itinerary,
  assignments,
  offerings,
  windows,
  shoreConfirmations = [],
  shoreOfferingCandidates = [],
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
  onReloadSection,
  renderAsmPicker,
  renderOpsManagerPicker,
  onMutated,
}: {
  mode: 'resources' | 'program'
  actorMode?: 'cm' | 'asm' | 'ops'
  initialStopId?: string | null
  cruise: CruiseDetail
  itinerary: CruiseItineraryView | null
  assignments: readonly CruiseManagerView[]
  offerings: readonly CruiseOfferingView[]
  windows: readonly OfferingWindowView[]
  shoreConfirmations?: readonly ShoreTripConfirmationView[]
  shoreOfferingCandidates?: readonly ShoreOfferingCandidateOption[]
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
  onReloadSection?: () => void
  renderAsmPicker?: PlanningCandidatePickerRenderer
  renderOpsManagerPicker?: OpsManagerPickerRenderer
  onMutated: (feedback: string) => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [conflictWindowIds, setConflictWindowIds] = useState<readonly string[]>([])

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
  const assignLockRef = useRef(false)

  const selectedAsm = asmSelection?.cruiseId === cruise.id ? asmSelection : null
  const selectedOpsCandidate = opsSelection?.cruiseId === cruise.id ? opsSelection : null
  const confirmAssign = confirmAssignState?.cruiseId === cruise.id ? confirmAssignState : null
  const activeAssignSyncPending = assignSyncPending?.cruiseId === cruise.id ? assignSyncPending : null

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

  // Crew team assignment
  const [shipCrewTeamId, setShipCrewTeamId] = useState(
    cruise.teams.find(t => t.teamRole === 'SHIP_CREW')?.supplierTeamId ?? '',
  )
  const [housekeepingTeamId, setHousekeepingTeamId] = useState(
    cruise.teams.find(t => t.teamRole === 'HOUSEKEEPING_CREW')?.supplierTeamId ?? '',
  )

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

  // Integrated contextual tour add + window schedule modal (with partial-save recovery)
  const [scheduleTourTarget, setScheduleTourTarget] = useState<EligibleActivityItem | null>(null)
  const [tourWinStart, setTourWinStart] = useState('')
  const [tourWinEnd, setTourWinEnd] = useState('')
  const [tourWinCap, setTourWinCap] = useState('')
  const [partialSavedOffering, setPartialSavedOffering] = useState<CruiseOfferingView | null>(null)
  const [partialSavedRevision, setPartialSavedRevision] = useState<number | null>(null)
  const [tourModalError, setTourModalError] = useState<string | null>(null)
  const [showDiscovery, setShowDiscovery] = useState(Boolean(initialStopId))

  // 02C: Trip-specific shore confirmation modal state (assigned ASM)
  const [confirmModalOpen, setConfirmModalOpen] = useState(false)
  const [confStopId, setConfStopId] = useState('')
  const [confOfferingId, setConfOfferingId] = useState('')
  const [confStartsLocal, setConfStartsLocal] = useState('')
  const [confEndsLocal, setConfEndsLocal] = useState('')
  const [confCapacity, setConfCapacity] = useState('24')
  const [confSourceRef, setConfSourceRef] = useState('')
  const [confError, setConfError] = useState<string | null>(null)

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
    }
  }, [])

  function invalidateDiscovery() {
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

  // Weather review modal
  const [openWeatherReview, setOpenWeatherReview] = useState(false)
  const [wxRefId, setWxRefId] = useState('')
  const [wxImpact, setWxImpact] = useState('')
  const [wxDecision, setWxDecision] = useState('MONITOR')
  const [wxReason, setWxReason] = useState('')

  const shipCrewOptions = crewTeamOptions.filter(t => t.teamType === 'SHIP_CREW')
  const housekeepingOptions = crewTeamOptions.filter(t => t.teamType === 'HOUSEKEEPING_CREW')

  async function executeConfirmedAssignment() {
    if (!confirmAssign || assignLockRef.current || busy || activeAssignSyncPending) return
    const { assignmentType, candidate, openedRev } = confirmAssign
    if (!candidate.id?.trim() || openedRev !== cruise.revision) {
      setError('Hồ sơ hoặc lựa chọn nhân viên đã thay đổi. Vui lòng chọn lại nhân viên hợp lệ.')
      setConfirmAssignState(null)
      return
    }
    const allowedForActor =
      (actorMode === 'cm' && assignmentType === 'ACTIVITY_SERVICE_MANAGER' && canEditTeamsAndAssign)
      || (actorMode === 'ops' && assignmentType === 'CRUISE_MANAGER' && cruise.status === 'DRAFT')
      || (actorMode === 'ops' && assignmentType === 'STAFF_MANAGER' && cruise.status !== 'CANCELLED' && cruise.status !== 'COMPLETED')
    if (!allowedForActor) {
      setError('Vai trò phân công không hợp lệ với quyền hoặc trạng thái hiện tại của chuyến.')
      setConfirmAssignState(null)
      return
    }
    assignLockRef.current = true
    setBusy(true)
    setError(null)
    try {
      await assignCruiseManager({
        cruiseId: cruise.id,
        managerUserId: candidate.id,
        assignmentType,
        revision: cruise.revision,
      })
      const roleLabel =
        assignmentType === 'ACTIVITY_SERVICE_MANAGER'
          ? 'Quản lý hoạt động và dịch vụ'
          : assignmentType === 'CRUISE_MANAGER'
            ? 'Quản lý chuyến du thuyền'
            : 'Quản lý nhân sự chuyến'
      setConfirmAssignState(null)
      setAsmSelection(null)
      setOpsSelection(null)
      try {
        await onMutated(`Đã phân công ${roleLabel} (${candidate.username}) cho chuyến ${cruise.code}.`)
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

  async function handleSaveTeams(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const nextTeams: { teamRole: TeamRole; supplierTeamId: string; contractId: string }[] = []
    const sc = shipCrewOptions.find(t => t.id === shipCrewTeamId)
    const hk = housekeepingOptions.find(t => t.id === housekeepingTeamId)
    if (sc) nextTeams.push({ teamRole: 'SHIP_CREW', supplierTeamId: sc.id, contractId: sc.contractId })
    if (hk) nextTeams.push({ teamRole: 'HOUSEKEEPING_CREW', supplierTeamId: hk.id, contractId: hk.contractId })
    if (nextTeams.length === 0) {
      setError('Vui lòng chọn ít nhất một đội ngũ thuê ngoài hợp lệ.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await replaceCruiseTeams({ cruiseId: cruise.id, teams: nextTeams, revision: cruise.revision })
      await onMutated('Đã cập nhật đội ngũ thuê ngoài và đồng bộ chi phí quản lý chuyến.')
    } catch (err) {
      setError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật đội ngũ thuê ngoài.')
    } finally {
      setBusy(false)
    }
  }

  async function runDiscovery(targetStopId: string, headcountOverride?: string) {
    if (!targetStopId) return
    const effectiveHeadcount = headcountOverride !== undefined ? headcountOverride : requestedHeadcount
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
    setTourWinStart(isoToVnDatetimeLocal(startIso))
    setTourWinEnd(isoToVnDatetimeLocal(endIso))
    setTourWinCap(String(Math.min(item.confirmedCapacity ?? 24, Number(requestedHeadcount) || 24)))
  }

  async function handleConfirmTourAndWindow(e: FormEvent) {
    e.preventDefault()
    if (busy || !scheduleTourTarget || !tourWinStart || !tourWinEnd) return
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
        seq: 1,
        startsAt: toIctOffsetTimestamp(tourWinStart) ?? tourWinStart,
        endsAt: toIctOffsetTimestamp(tourWinEnd) ?? tourWinEnd,
        capacity: Number(tourWinCap) || 20,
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
    const cap = Number(confCapacity)
    if (!Number.isInteger(cap) || cap < 1) {
      setConfError('Sức chứa xác nhận phải là số nguyên dương.')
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
          confirmedStartsAt: toIctOffsetTimestamp(confStartsLocal) ?? confStartsLocal,
          confirmedEndsAt: toIctOffsetTimestamp(confEndsLocal) ?? confEndsLocal,
          confirmedCapacity: cap,
          sourceReference: confSourceRef.trim() || undefined,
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
    if (!windowModalOffering || !winStartsLocal || !winEndsLocal || busy) return
    setBusy(true)
    setError(null)
    try {
      const res = await previewOfferingWindow({
        cruiseId: cruise.id,
        cruiseOfferingId: windowModalOffering.id,
        cruisePortId: winStopId || null,
        startsAt: toIctOffsetTimestamp(winStartsLocal) ?? winStartsLocal,
        endsAt: toIctOffsetTimestamp(winEndsLocal) ?? winEndsLocal,
        capacity: Number(winCapacity) || 20,
      })
      setWinPreview(res)
    } catch (err) {
      setError(err instanceof CleanCoreApiError ? err.message : 'Không thể kiểm tra khả thi khung phục vụ.')
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveWindow(e: FormEvent) {
    e.preventDefault()
    if (!windowModalOffering || !winStartsLocal || !winEndsLocal || busy) return
    const startsIso = toIctOffsetTimestamp(winStartsLocal)
    const endsIso = toIctOffsetTimestamp(winEndsLocal)
    if (!startsIso || !endsIso) {
      setError('Vui lòng nhập đầy đủ giờ bắt đầu và giờ kết thúc hợp lệ theo giờ Việt Nam.')
      return
    }
    if (Date.parse(endsIso) <= Date.parse(startsIso)) {
      setError('Giờ kết thúc khung phục vụ phải sau giờ bắt đầu.')
      return
    }
    const parsedCap = Number(winCapacity)
    if (!winCapacity.trim() || !Number.isInteger(parsedCap) || parsedCap <= 0) {
      setError('Sức chứa khung phục vụ phải là số nguyên dương.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      if (editingWindow) {
        await patchOfferingWindow({
          cruiseId: cruise.id,
          windowId: editingWindow.id,
          cruisePortId: winStopId || null,
          startsAt: startsIso,
          endsAt: endsIso,
          capacity: parsedCap,
          revision: cruise.revision,
        })
      } else {
        const existingCount = windows.filter(w => w.cruiseOfferingId === windowModalOffering.id).length
        await createOfferingWindow({
          cruiseId: cruise.id,
          cruiseOfferingId: windowModalOffering.id,
          cruisePortId: winStopId || null,
          seq: existingCount + 1,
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
      await onMutated(`${label} cho "${offName}".`)
    } catch (err) {
      setError(err instanceof CleanCoreApiError ? err.message : 'Không thể lưu khung phục vụ.')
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
    if (busy || !wxImpact.trim() || !wxReason.trim()) {
      setError('Vui lòng nhập nhận định ảnh hưởng và lý do quyết định đánh giá thời tiết.')
      return
    }
    setBusy(true)
    setError(null)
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
      await onMutated('Đã ghi nhận đánh giá thời tiết theo thẩm quyền.')
    } catch (err) {
      setError(err instanceof CleanCoreApiError ? err.message : 'Không thể lưu đánh giá thời tiết.')
    } finally {
      setBusy(false)
    }
  }

  const activeAsmAssignment = assignments.find(a => a.active && a.assignmentType === 'ACTIVITY_SERVICE_MANAGER')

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

      {/* PL-08: Assignment & Rental Teams (Resources workspace only) */}
      {mode === 'resources' && (() => {
        const activeCmAssignment = assignments.find(a => a.assignmentType === 'CRUISE_MANAGER' && a.active) ?? null
        const activeStaffAssignment = assignments.find(a => a.assignmentType === 'STAFF_MANAGER' && a.active) ?? null
        const canOpsAssignCm = actorMode === 'ops' && cruise.status === 'DRAFT'
        const canOpsAssignStaff = actorMode === 'ops' && cruise.status !== 'CANCELLED' && cruise.status !== 'COMPLETED'
        const effectiveOpsRole: 'CRUISE_MANAGER' | 'STAFF_MANAGER' =
          opsAssignRole === 'CRUISE_MANAGER' && !canOpsAssignCm ? 'STAFF_MANAGER' : opsAssignRole
        const assignedTeamCount = cruise.teams.length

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
      <Panel title="Phân công phụ trách chuyến">
        <div className={styles.stack}>
          <div className={styles.actionRow} style={{ flexWrap: 'wrap', gap: 10 }}>
            <span>
              <strong>Quản lý chuyến: </strong>
              {activeCmAssignment ? <Badge label="Đã phân công" tone="success" /> : <Badge label="Chưa phân công" tone="warning" />}
            </span>
            <span>
              <strong>Quản lý hoạt động & dịch vụ: </strong>
              {activeAsmAssignment ? <Badge label="Đã phân công" tone="success" /> : <Badge label="Chưa phân công" tone="warning" />}
            </span>
            <span>
              <strong>Quản lý nhân sự chuyến: </strong>
              {activeStaffAssignment ? <Badge label="Đã phân công" tone="success" /> : <Badge label="Chưa phân công" tone="neutral" />}
            </span>
          </div>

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

          {canEditTeamsAndAssign && renderAsmPicker && (
            <div className={styles.stack}>
              {renderAsmPicker({
                selectedId: selectedAsm?.id ?? null,
                onSelect: c => setAsmSelection({ cruiseId: cruise.id, ...c }),
                onSelectionInvalidated: clearAsmSelection,
              })}
              <div className={styles.actionRow}>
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
                  Phân công Quản lý hoạt động & dịch vụ
                </Button>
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
                        onClick={() => { setOpsAssignRole('CRUISE_MANAGER'); clearOpsSelection() }}
                      >
                        Quản lý chuyến (Bản nháp)
                      </Button>
                    )}
                    {canOpsAssignStaff && (
                      <Button
                        type="button"
                        tone={effectiveOpsRole === 'STAFF_MANAGER' ? 'primary' : 'secondary'}
                        size="compact"
                        autoWidth
                        disabled={Boolean(activeAssignSyncPending)}
                        onClick={() => { setOpsAssignRole('STAFF_MANAGER'); clearOpsSelection() }}
                      >
                        Quản lý nhân sự chuyến
                      </Button>
                    )}
                  </div>
                </div>
                {renderOpsManagerPicker({
                  targetRole: effectiveOpsRole,
                  selectedId: selectedOpsCandidate?.id ?? null,
                  onSelect: c => {
                    if (c.role === effectiveOpsRole) setOpsSelection({ cruiseId: cruise.id, ...c })
                  },
                  onSelectionInvalidated: clearOpsSelection,
                })}
                <div className={styles.actionRow}>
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
                    {effectiveOpsRole === 'CRUISE_MANAGER' ? 'Xác nhận bàn giao Quản lý chuyến' : 'Xác nhận phân công Quản lý nhân sự'}
                  </Button>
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
              {cruise.teams.map(t => (
                <tr key={t.id}>
                  <td className={styles.nowrap}><strong>{TEAM_ROLE_LABELS[t.teamRole]}</strong></td>
                  <td className={styles.numericCell}>{t.headcountInfo} người</td>
                  <td className={styles.numericCell}>{t.billableDays} ngày</td>
                  <td className={styles.numericCell}>{formatVndAmount(t.dayRateVnd)}</td>
                  <td className={styles.numericCell}><strong>{formatVndAmount(t.totalCostVnd)}</strong></td>
                  <td className={styles.nowrap}>
                    {canEditTeamsAndAssign && (
                      <Button
                        type="button"
                        tone="text"
                        size="compact"
                        autoWidth
                        disabled={busy}
                        onClick={() => void handleDeleteTeam(t.teamRole)}
                      >
                        Gỡ đội
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </DataTable>
          )}

          {canEditTeamsAndAssign && (
            <form className={styles.formStack} onSubmit={handleSaveTeams} noValidate>
              <div className={styles.formGrid}>
                <Field htmlFor="team-ship" label="Đội thuyền viên vận hành (bao phủ suốt chuyến)">
                  <select id="team-ship" value={shipCrewTeamId} onChange={e => setShipCrewTeamId(e.target.value)}>
                    <option value="">— Chọn đội thuyền viên —</option>
                    {shipCrewOptions.map(t => (
                      <option key={t.id} value={t.id}>{t.name} ({t.headcount} người · {t.pricePerDayVnd === null ? 'Chưa công bố giá' : `${formatVndAmount(t.pricePerDayVnd)}/ngày`})</option>
                    ))}
                  </select>
                </Field>
                <Field htmlFor="team-hk" label="Đội buồng phòng & phục vụ (bao phủ suốt chuyến)">
                  <select id="team-hk" value={housekeepingTeamId} onChange={e => setHousekeepingTeamId(e.target.value)}>
                    <option value="">— Chọn đội buồng phòng —</option>
                    {housekeepingOptions.map(t => (
                      <option key={t.id} value={t.id}>{t.name} ({t.headcount} người · {t.pricePerDayVnd === null ? 'Chưa công bố giá' : `${formatVndAmount(t.pricePerDayVnd)}/ngày`})</option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className={styles.actionRow}>
                <Button type="submit" tone="primary" size="compact" autoWidth busy={busy}>Lưu đội ngũ thuê ngoài</Button>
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
      {mode === 'program' && !programError && (
      <Panel
        title={`Chương trình đã bố trí (${offerings.length} dịch vụ · ${windows.length} khung giờ)`}
        actions={
          canEditCommercial && stops.length > 0 ? (
            <Button
              type="button"
              tone={showDiscovery ? 'secondary' : 'primary'}
              size="compact"
              autoWidth
              onClick={() => setShowDiscovery(v => !v)}
            >
              {showDiscovery ? 'Thu gọn tra cứu' : 'Thêm hoạt động trên bờ'}
            </Button>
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
                            {stop && <span className={styles.metaText}>· Điểm dừng #{stop.seq} ({stop.portCode})</span>}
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
                                  setWinStartsLocal(isoToVnDatetimeLocal(w.startsAt))
                                  setWinEndsLocal(isoToVnDatetimeLocal(w.endsAt))
                                  setWinCapacity(String(w.capacity))
                                  setWinPreview(null)
                                }}
                              >
                                Sửa khung giờ
                              </Button>
                              <Button type="button" tone="text" size="compact" autoWidth disabled={busy} onClick={() => void handleDeleteWindow(w)}>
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
              >
                {offerings.map(off => {
                  const offWindows = windows.filter(w => w.cruiseOfferingId === off.id)
                  const needsWindow = off.coverageMode === 'SCHEDULED_WINDOWS' && offWindows.length === 0
                  return (
                    <tr key={off.id}>
                      <td className={styles.nowrap}><strong>{off.offeringName}</strong></td>
                      <td className={styles.nowrap}>
                        <Badge
                          label={off.sourceKind === 'SHIP_INCLUDED' ? 'Hoạt động tàu' : 'Dịch vụ thương mại'}
                          tone={off.sourceKind === 'SHIP_INCLUDED' ? 'neutral' : 'success'}
                        />
                      </td>
                      <td className={styles.nowrap}>
                        {canEditCommercial && !off.frozen && off.sourceKind === 'COMMERCIAL' ? (
                          <select
                            aria-label={`Chế độ bao phủ ${off.offeringName}`}
                            value={off.coverageMode}
                            disabled={busy}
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
                        {off.sourceKind === 'SHIP_INCLUDED' ? 'Bao gồm theo tàu' : formatVndAmount(off.pricePerPassengerVnd)}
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
                            <Button
                              type="button"
                              tone="secondary"
                              size="compact"
                              autoWidth
                              onClick={() => {
                                setWindowModalOffering(off)
                                setEditingWindow(null)
                                setWinStopId(stops[0]?.id ?? '')
                                setWinStartsLocal('')
                                setWinEndsLocal('')
                                setWinCapacity(String(cruise.effectiveMaxPassengers || cruise.maxPassengers || 20))
                                setWinPreview(null)
                              }}
                            >
                              Thêm khung giờ
                            </Button>
                            <Button type="button" tone="text" size="compact" autoWidth disabled={busy} onClick={() => void handleDeleteOffering(off)}>
                              Gỡ khỏi chương trình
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
      )}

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
                      Điểm dừng #{s.seq} · {s.portCode} ({formatVnDateTime(s.arrivalAt)} → {formatVnDateTime(s.departureAt)})
                    </option>
                  ))}
                </select>
              </Field>
              <Field htmlFor="disc-start" label="Giờ khởi hành tour dự kiến (tùy chọn)">
                <input
                  id="disc-start"
                  type="datetime-local"
                  value={proposedStartLocal}
                  onChange={e => {
                    setProposedStartLocal(e.target.value)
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
                      void runDiscovery(activeDiscoveryStopId, nextVal)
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
                  Điểm dừng đang tra cứu: <strong>#{stops.find(s => s.id === discoveryResult.stopId)?.seq ?? '—'} {stops.find(s => s.id === discoveryResult.stopId)?.portCode ?? ''}</strong> ·{' '}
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
                                ? act.issues.map(i => i.message).join('; ')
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
                                      setWinStartsLocal(isoToVnDatetimeLocal(startIso))
                                      setWinEndsLocal(isoToVnDatetimeLocal(endIso))
                                      setWinCapacity(String(Math.min(act.confirmedCapacity ?? 24, Number(requestedHeadcount) || 24)))
                                      setWinPreview(null)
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
      {mode === 'resources' && (
      <div id="res-weather">
      <Panel
        title={`Tham chiếu thời tiết & đánh giá (${weatherRefs.length} điểm tham chiếu · ${weatherReviews.length} đánh giá)`}
        actions={
          <div className={styles.actionRow}>
            <Button type="button" tone="secondary" size="compact" autoWidth disabled={busy} onClick={() => void handleRefreshWeather()}>
              Làm mới thời tiết
            </Button>
            {(canEditTeamsAndAssign || canEditCommercial || actorMode === 'ops') && (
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
                  setOpenWeatherReview(true)
                }}
              >
                Ghi nhận đánh giá thời tiết
              </Button>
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
            <DataTable
              label="Tham chiếu thời tiết"
              headers={['Điểm dừng / Phạm vi', 'Nguồn', 'Khung ảnh hưởng / Cập nhật', 'Trạng thái dữ liệu', 'Cảnh báo nguồn']}
            >
              {weatherRefs.map(wx => {
                const avail = formatWeatherAvailabilityLabel(wx.availabilityStatus)
                const stopMatch = wx.cruisePortId ? stops.find(s => s.id === wx.cruisePortId) : null
                return (
                  <tr key={wx.id}>
                    <td className={styles.nowrap}>
                      <strong>{wx.locationLabel || 'Chưa xác định khu vực'}</strong>
                      {stopMatch && (
                        <div className={styles.metaText}>Điểm dừng #{stopMatch.seq} ({stopMatch.portCode})</div>
                      )}
                    </td>
                    <td className={styles.nowrap}>{wx.providerSource || '—'}</td>
                    <td className={styles.nowrap}>
                      <div>Dự báo: {formatVnDateTime(wx.forecastValidAt)}</div>
                      {wx.fetchedAt && <div className={styles.metaText}>Cập nhật: {formatVnDateTime(wx.fetchedAt)}</div>}
                    </td>
                    <td className={styles.nowrap}>
                      <Badge label={avail.label} tone={avail.tone} />
                    </td>
                    <td>{wx.sourceWarning ?? '—'}</td>
                  </tr>
                )
              })}
            </DataTable>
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
      </div>
      )}

      {/* Integrated Contextual Tour + Window Modal (Sub-prompt D with partial-failure recovery) */}
      {scheduleTourTarget && (
        <Modal
          title={`Bố trí khung giờ — ${scheduleTourTarget.offeringName}`}
          onClose={() => { if (!busy) { setScheduleTourTarget(null); setPartialSavedOffering(null) } }}
          busy={busy}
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
                <input
                  id="tour-win-start"
                  type="datetime-local"
                  value={tourWinStart}
                  onChange={e => {
                    const nextStart = e.target.value
                    setTourWinStart(nextStart)
                    if (nextStart && scheduleTourTarget.requiredTourMinutes) {
                      const suggestedEnd = addMinutesToVnDatetimeLocal(nextStart, scheduleTourTarget.requiredTourMinutes)
                      if (suggestedEnd) setTourWinEnd(suggestedEnd)
                    }
                  }}
                />
              </Field>
              <Field htmlFor="tour-win-end" label="Kết thúc phục vụ *" hint="Gợi ý tự động theo thời lượng hoạt động — bạn có thể điều chỉnh.">
                <input id="tour-win-end" type="datetime-local" value={tourWinEnd} onChange={e => setTourWinEnd(e.target.value)} />
              </Field>
            </div>
            <Field htmlFor="tour-win-cap" label="Sức chứa khung phục vụ (khách) *" hint={`Tối đa đối tác xác nhận: ${scheduleTourTarget.confirmedCapacity ?? '—'} khách.`}>
              <input id="tour-win-cap" type="number" min={1} value={tourWinCap} onChange={e => setTourWinCap(e.target.value)} />
            </Field>
          </form>
        </Modal>
      )}

      {/* Add / Edit Offering Window Modal */}
      {windowModalOffering && (
        <Modal
          title={`${editingWindow ? 'Chỉnh sửa khung phục vụ' : 'Thêm khung phục vụ'} — ${windowModalOffering.offeringName}`}
          onClose={() => { if (!busy) { setWindowModalOffering(null); setEditingWindow(null) } }}
          busy={busy}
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
            <Field htmlFor="win-stop" label="Điểm dừng gắn liền (nếu là hoạt động bờ)">
              <select id="win-stop" value={winStopId} onChange={e => setWinStopId(e.target.value)}>
                <option value="">— Hoạt động trên tàu / không gắn điểm dừng —</option>
                {stops.map(s => <option key={s.id} value={s.id}>#{s.seq} {s.portCode}</option>)}
              </select>
            </Field>
            <div className={styles.formGrid}>
              <Field htmlFor="win-start" label="Bắt đầu *">
                <input id="win-start" type="datetime-local" value={winStartsLocal} onChange={e => setWinStartsLocal(e.target.value)} />
              </Field>
              <Field htmlFor="win-end" label="Kết thúc *">
                <input id="win-end" type="datetime-local" value={winEndsLocal} onChange={e => setWinEndsLocal(e.target.value)} />
              </Field>
            </div>
            <Field htmlFor="win-cap" label="Sức chứa khung phục vụ (khách) *">
              <input id="win-cap" type="number" min={1} value={winCapacity} onChange={e => setWinCapacity(e.target.value)} />
            </Field>
            {winPreview && (
              <Notice tone={winPreview.status === 'FEASIBLE' ? 'success' : 'warning'} title={`Kết quả kiểm tra: ${winPreview.status === 'FEASIBLE' ? 'Khả thi' : 'Cần điều chỉnh'}`}>
                {winPreview.issues.length === 0
                  ? 'Khung thời gian phù hợp với lịch dừng cảng, sức chứa và hiệu lực đơn giá.'
                  : winPreview.issues.map(i => i.message).join('; ')}
              </Notice>
            )}
          </form>
        </Modal>
      )}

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
              >
                {shoreConfirmations.map(sc => {
                  const stop = stops.find(s => s.id === sc.cruisePortId)
                  const off = offerings.find(o => o.offeringId === sc.offeringId)
                  return (
                    <tr key={sc.id}>
                      <td className={styles.nowrap}>
                        {stop ? `#${stop.seq} ${stop.portCode}` : 'Điểm dừng thuộc chuyến'}
                      </td>
                      <td className={styles.nowrap}>
                        <strong>{off?.offeringName ?? 'Hoạt động trên bờ'}</strong>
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
                        {actorMode === 'asm' && cruise.status === 'DRAFT' && (sc.status === 'CONFIRMED' || sc.status === 'ACTIVE') && (
                          <Button
                            type="button"
                            tone="text"
                            size="compact"
                            autoWidth
                            disabled={busy}
                            onClick={() => void handleRevokeShoreConfirmation(sc.id)}
                          >
                            Thu hồi
                          </Button>
                        )}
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
          onClose={() => { if (!busy) setOpenWeatherReview(false) }}
          busy={busy}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => setOpenWeatherReview(false)}>Hủy</Button>
              <Button type="submit" form="cc-wx-review-form" tone="primary" autoWidth busy={busy}>Lưu đánh giá</Button>
            </div>
          }
        >
          <form id="cc-wx-review-form" className={styles.formStack} onSubmit={handleCreateWeatherReview} noValidate>
            <Field htmlFor="wx-ref" label="Điểm tham chiếu thời tiết">
              <select id="wx-ref" value={wxRefId} onChange={e => setWxRefId(e.target.value)}>
                <option value="">— Đánh giá chung toàn chuyến —</option>
                {weatherRefs.map(wx => <option key={wx.id} value={wx.id}>{wx.locationLabel} ({formatVnDateTime(wx.forecastValidAt)})</option>)}
              </select>
            </Field>
            <Field htmlFor="wx-impact" label="Ảnh hưởng quan sát được *">
              <input id="wx-impact" type="text" value={wxImpact} onChange={e => setWxImpact(e.target.value)} />
            </Field>
            <Field htmlFor="wx-dec" label="Quyết định xử lý *">
              <select id="wx-dec" value={wxDecision} onChange={e => setWxDecision(e.target.value)}>
                <option value="MONITOR">Tiếp tục theo dõi</option>
                <option value="PROCEED">Giữ kế hoạch hiện tại</option>
                <option value="ADJUST_SCHEDULE">Đề xuất điều chỉnh lịch</option>
              </select>
            </Field>
            <Field htmlFor="wx-reason" label="Lý do & căn cứ *">
              <input id="wx-reason" type="text" value={wxReason} onChange={e => setWxReason(e.target.value)} />
            </Field>
          </form>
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
        for (const c of shoreOfferingCandidates) {
          if (c.durationMinutes != null) durationByOfferingId.set(c.offeringId, c.durationMinutes)
          const exceedsStopWindow = stopShoreMin !== null && c.durationMinutes != null && c.durationMinutes > stopShoreMin
          const hasExistingConf = activeConfOfferingIdsAtStop.has(c.offeringId)
          mergedMap.set(c.offeringId, {
            id: c.offeringId,
            name: c.name,
            code: c.code,
            meta: `${c.supplierName}${c.durationMinutes ? ` · ${formatDurationVi(c.durationMinutes)}` : ''}${c.capacity ? ` · Tối đa ${c.capacity} khách` : ''}${hasExistingConf ? ' · Đã có xác nhận tại điểm dừng này' : ''}`,
            badgeLabel: exceedsStopWindow
              ? 'Vượt thời gian dừng'
              : hasExistingConf
                ? 'Đã có xác nhận'
                : 'Hoạt động bờ',
            badgeTone: exceedsStopWindow ? 'warning' : hasExistingConf ? 'success' : 'neutral',
          })
        }
        // Only merge discovery activities when discovery result matches the currently selected confirmation stop!
        const discoveryMatchesConfStop = Boolean(discoveryResult && discoveryResult.cruiseId === cruise.id && discoveryResult.stopId === confStopId)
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
        const confStartMs = confStartsLocal ? Date.parse(`${confStartsLocal}:00+07:00`) : Number.NaN
        const confEndMs = confEndsLocal ? Date.parse(`${confEndsLocal}:00+07:00`) : Number.NaN
        const overlapsExistingConfirmation =
          !Number.isNaN(confStartMs)
          && !Number.isNaN(confEndMs)
          && confEndMs > confStartMs
          && existingConfirmationsForPair.some(sc => {
            const s = Date.parse(sc.confirmedStartsAt)
            const e = Date.parse(sc.confirmedEndsAt)
            return !Number.isNaN(s) && !Number.isNaN(e) && confStartMs < e && confEndMs > s
          })
        const outsideStopWindow = Boolean(
          selectedStop
            && !Number.isNaN(confStartMs)
            && !Number.isNaN(confEndMs)
            && ((selectedStop.earliestDisembarkAt && confStartMs < Date.parse(selectedStop.earliestDisembarkAt))
              || (selectedStop.allAboardDeadlineAt && confEndMs > Date.parse(selectedStop.allAboardDeadlineAt))),
        )

        return (
        <Modal
          title="Ghi nhận xác nhận cung ứng trên bờ cho chuyến"
          onClose={() => { if (!busy) setConfirmModalOpen(false) }}
          busy={busy}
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
                  shorePickerOptions.length === 0
                  || !confOfferingId
                  || !confStartsLocal
                  || !confEndsLocal
                  || !confCapacity
                  || !confSourceRef.trim()
                  || durationExceedsStop
                  || selectedStopInapplicable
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
                    #{s.seq} {s.portCode} ({formatDurationVi(s.shoreAvailableMinutes)} lên bờ)
                  </option>
                ))}
              </select>
            </Field>
            {selectedStop && (
              <p className={styles.metaText} style={{ margin: 0 }}>
                Điểm dừng đang chọn: <strong>#{selectedStop.seq} {selectedStop.portCode}</strong> · Khung xuống bờ → hạn trở lại tàu:{' '}
                <strong>{formatVnDateTime(selectedStop.earliestDisembarkAt)} → {formatVnDateTime(selectedStop.allAboardDeadlineAt)}</strong> ({formatDurationVi(selectedStop.shoreAvailableMinutes)}).
                {' '}Vui lòng nhập chính xác khung giờ do đối tác xác nhận bên trong khoảng này (không tự lấy toàn bộ thời gian tàu đậu).
              </p>
            )}
            {selectedStopInapplicable && (
              <Notice tone="error" title="Điểm dừng không hỗ trợ lên bờ">
                Điểm dừng này không mở hoạt động lên bờ nên không thể ghi nhận xác nhận cung ứng trên bờ.
              </Notice>
            )}
            {shorePickerOptions.length === 0 ? (
              <Notice tone="warning" title="Chưa có danh sách hoạt động trên bờ trong phạm vi đọc">
                Chưa có danh sách hoạt động trên bờ tương thích từ nhà cung cấp trước khi ghi nhận xác nhận cung ứng.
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
                  const cand = shoreOfferingCandidates.find(c => c.offeringId === nextOffId)
                  if (cand?.capacity) setConfCapacity(String(cand.capacity))
                }}
              />
            )}
            {existingConfirmationsForPair.length > 0 && (
              <Notice tone={overlapsExistingConfirmation ? 'error' : 'warning'} title={`Đã có ${existingConfirmationsForPair.length} xác nhận đang hiệu lực tại điểm dừng này`}>
                {existingConfirmationsForPair.map(sc => `${formatVnDateTime(sc.confirmedStartsAt)} → ${formatVnDateTime(sc.confirmedEndsAt)} (${sc.confirmedCapacity} khách)`).join('; ')}.
                {overlapsExistingConfirmation
                  ? ' Khung giờ bạn nhập đang trùng/giao nhau với xác nhận hiện có. Hãy thu hồi xác nhận cũ hoặc nhập khung giờ không trùng lặp.'
                  : ' Nếu cần cập nhật lại cùng khung giờ, hãy thu hồi xác nhận cũ trước khi tạo mới để tránh trùng lặp.'}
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
                <strong>#{selectedStop.seq} {selectedStop.portCode}</strong> chỉ có{' '}
                <strong>{formatDurationVi(stopShoreMin)}</strong> lên bờ. Hãy chọn điểm dừng khác hoặc hoạt động phù hợp hơn.
              </Notice>
            )}
            <div className={styles.formGrid}>
              <Field htmlFor="conf-start" label="Bắt đầu phục vụ xác nhận *">
                <input id="conf-start" type="datetime-local" value={confStartsLocal} onChange={e => setConfStartsLocal(e.target.value)} />
              </Field>
              <Field htmlFor="conf-end" label="Kết thúc phục vụ xác nhận *">
                <input id="conf-end" type="datetime-local" value={confEndsLocal} onChange={e => setConfEndsLocal(e.target.value)} />
              </Field>
            </div>
            <div className={styles.formGrid}>
              <Field htmlFor="conf-cap" label="Sức chứa xác nhận (khách) *">
                <input id="conf-cap" type="number" min={1} value={confCapacity} onChange={e => setConfCapacity(e.target.value)} />
              </Field>
              <Field htmlFor="conf-ref" label="Nguồn xác nhận (email / văn bản) *">
                <input id="conf-ref" type="text" value={confSourceRef} onChange={e => setConfSourceRef(e.target.value)} placeholder="VD: EMAIL-CONF-01" />
              </Field>
            </div>
          </form>
        </Modal>
        )
      })()}
    </div>
  )
}
