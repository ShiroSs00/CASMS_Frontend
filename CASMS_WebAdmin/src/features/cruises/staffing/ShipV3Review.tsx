import { useCallback, useId, useRef, useState } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, ButtonLink, Field, Loading, Modal, Notice, Panel, useUnsavedFormGuard } from '@/shared/ui'
import { PreparationEvidence } from '../components/PreparationEvidence'
import {
  AREA_ONLY_TERMINAL_KEY,
  affectedServicesForAreaPos,
  assignmentOptionBlockerCopy,
  assignmentOptionHardBlockers,
  deriveServicePlacementStatus,
  detectPosMoveRequirement,
  extractMoveRequiredCurrentAreaId,
  findVerifiedServicePlacement,
  placementGuidance,
  placementKey,
  resolveAreaDisplay,
  resolveAuthoritativeTerminal,
  resolveServicePosRequirement,
  servicePlacementStatusLabel,
  type ServicePlacementStatus,
} from './ship-review'
import {
  staffingApi,
  staffingShipStatusLabels,
  staffingStatusLabel,
  type PosMoveConfirmation,
  type ReviewDetails,
  type StaffingRequest,
  type SupplyAssignmentPlacement,
  type SupplyFulfillmentMode,
} from './staffing-api'
import {
  classifySelectableAreaTerminals,
  groupPlacementAreasByDeck,
  matchesV3Transition,
  nextPlacementOption,
  placedPos,
  readV3Review,
  reconcileV3PlanOutcome,
  reconcileV3TransitionOutcome,
  sameAreas,
  shipV3Error,
  usablePlacement,
  verifyReviewScope,
  type ShipV3Action,
} from './ship-v3-review-model'
import {
  buildBeforeSnapshotFromPending,
  clearShipV3Pending,
  loadShipV3Pending,
  matchesShipV3PendingTarget,
  persistShipV3Pending,
  type ShipV3PendingIntent,
  type ShipV3PlanTarget,
} from './ship-v3-pending'
import { PosMoveConfirmDialog, type PosActionDialogModel } from './PosMoveConfirmDialog'
import styles from './ShipV3Review.module.css'

type AreaDraft = { ids: string[]; revision: number }
type PlacementDraft = { serviceId: string; areaId: string; terminalId: string; supplyAssignmentId?: string; revision: number }

function placementStatusTone(status: ServicePlacementStatus): 'success' | 'warning' | 'error' {
  if (status === 'PLACED_AREA_AND_POS' || status === 'PLACED_AREA_ONLY') return 'success'
  if (status === 'NEEDS_REVIEW') return 'error'
  return 'warning'
}

const fulfillmentModeLabels: Record<SupplyFulfillmentMode, string> = {
  SERVICE_ONLY: 'Dịch vụ thuần',
  MENU_ONLY: 'Thực đơn',
  HYBRID: 'Kết hợp dịch vụ & thực đơn',
}

const assignmentBlockerLabels: Record<string, string> = {
  ASSIGNMENT_AREA_REQUIRED: 'Chưa chọn khu vực phục vụ cho phân công này',
  ASSIGNMENT_POS_REQUIRED: 'Cần gắn máy POS cho phân công này',
  ASSIGNMENT_PLACEMENT_NOT_ELIGIBLE: 'Khu vực hoặc máy POS hiện chưa đủ điều kiện phục vụ',
}

function posRequirementCopy(req: 'REQUIRED' | 'OPTIONAL' | 'UNKNOWN') {
  if (req === 'OPTIONAL') return 'Không bắt buộc máy POS'
  if (req === 'REQUIRED') return 'Bắt buộc máy POS'
  return 'Chưa xác minh yêu cầu máy POS'
}
type Recovery =
  | { kind: 'persisted'; intent: ShipV3PendingIntent; finish?: () => void }
  | { kind: 'corrupt'; reason: string }
type Step = (
  before: StaffingRequest,
  label: string,
  target: ShipV3PlanTarget,
  write: () => Promise<ReviewDetails>,
  final?: boolean,
) => Promise<ReviewDetails>

function createOperationId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `op-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

function initialRecoveryState(
  actorId: string | null | undefined,
  cruiseId: string,
  requestId: string,
): Recovery | null {
  const loaded = loadShipV3Pending(actorId, cruiseId, requestId)
  if (loaded.status === 'FOUND') return { kind: 'persisted', intent: loaded.intent }
  if (loaded.status === 'CORRUPT') return { kind: 'corrupt', reason: loaded.reason }
  return null
}

export function ShipV3Review({ request, assigned, requestFresh, refreshKey = 0, initialServiceId, onLocations, onReload, onPlacementChanged }: {
  request: StaffingRequest
  assigned: boolean
  requestFresh: boolean
  refreshKey?: number
  initialServiceId?: string
  onLocations: () => void
  onReload: () => void
  onPlacementChanged?: () => void
}) {
  const access = useSessionAccess()
  const id = useId()
  const lock = useRef(false)
  const [areas, setAreas] = useState<AreaDraft | null>(null)
  const [posDraft, setPosDraft] = useState<Record<string, string>>({})
  const [placement, setPlacement] = useState<PlacementDraft | null>(
    initialServiceId ? { serviceId: initialServiceId, areaId: '', terminalId: '', revision: request.revision } : null,
  )
  const [posDialog, setPosDialog] = useState<PosActionDialogModel | null>(null)
  const [posDialogError, setPosDialogError] = useState('')
  const [decision, setDecision] = useState<{ action: ShipV3Action; revision: number } | null>(null)
  const action = decision?.action
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [stageNotice, setStageNotice] = useState('')
  const [insuranceStale, setInsuranceStale] = useState(false)
  const [recovery, setRecovery] = useState<Recovery | null>(() =>
    initialRecoveryState(access.userId, request.cruiseId, request.id),
  )
  const [observed, setObserved] = useState<StaffingRequest | null>(null)
  const [scopeRejected, setScopeRejected] = useState(false)
  const roleAllowed = access.has('CRUISE_PREPARATION_READ') && access.roles.includes('SHIP_MANAGER')
  const readDetails = roleAllowed && request.workflowVersion === 'V3' && request.status !== 'PENDING_FINANCE'
  const queryKey = `ship-v3:${access.userId ?? 'anon'}:${request.cruiseId}:${request.id}`
  const review = useReadQuery(`${queryKey}:${refreshKey}:${readDetails}`, useCallback(signal =>
    readDetails ? readV3Review(request, signal) : Promise.resolve(null), [readDetails, request]), queryKey)
  const details = review.data
  const current = details?.request
  const resourceHealthQuery = useReadQuery(
    `ship-v3-health:${access.userId ?? 'anon'}:${request.cruiseId}:${request.id}:${current?.revision ?? request.revision}:${refreshKey}:${readDetails}`,
    useCallback(
      signal => (readDetails ? staffingApi.resourceHealth(request.id, request.cruiseId, signal) : Promise.resolve(null)),
      [readDetails, request.id, request.cruiseId],
    ),
  )
  const status = observed && observed.revision >= (current?.revision ?? request.revision)
    ? observed.status : current?.status ?? request.status
  const mayWrite = assigned && roleAllowed && requestFresh && !scopeRejected && !review.stale &&
    status === 'PENDING_SHIP_REVIEW' && current?.status === 'PENDING_SHIP_REVIEW'
  const canWrite = mayWrite && !busy && !recovery
  const guard = useUnsavedFormGuard(Boolean(areas || Object.values(posDraft).some(Boolean) || placement?.areaId || reason.trim()), busy)
  const activeIds = current?.activeAreaIds ?? []
  const selectedAreaIds = areas?.ids ?? activeIds
  const unavailableAreaCount = selectedAreaIds.filter(id => !details?.areas.some(area => area.areaId === id)).length
  const service = details?.plannedServices.find(item => item.serviceId === placement?.serviceId)
  const servicePosReq = details && service ? resolveServicePosRequirement(details.request, service) : 'REQUIRED'
  const isAreaOnlyIntent = Boolean(
    placement
    && placement.areaId
    && placement.terminalId === AREA_ONLY_TERMINAL_KEY
    && servicePosReq === 'OPTIONAL'
    && details?.request.hrBeforeShip === true,
  )
  const option = !isAreaOnlyIntent && placement?.areaId && placement.terminalId
    ? service?.assignmentOptions?.find(item => item.areaId === placement.areaId && item.terminalId === placement.terminalId)
    : undefined
  const placementRevisionStale = Boolean(placement && details && placement.revision !== details.request.revision)
  const serviceAssignments = service?.supplyAssignments ?? []
  const requiresExplicitAssignment = serviceAssignments.length > 1
  const canSavePlacement = Boolean(
    canWrite
    && details
    && service
    && placement
    && !placementRevisionStale
    && (!requiresExplicitAssignment || Boolean(placement.supplyAssignmentId))
    && placement.areaId
    && (
      (isAreaOnlyIntent && details.areas.some(area => area.areaId === placement.areaId))
      || (option && usablePlacement(details, option))
    ),
  )
  const ready = details?.shipPlanReady === true && !review.stale
  const canCheck = canWrite && ready && !insuranceStale
  const decisionFresh = decision?.revision === current?.revision

  function openPlacementEditor(
    item: ReviewDetails['plannedServices'][number],
    targetAssignment?: SupplyAssignmentPlacement,
  ) {
    if (!details) return
    const assignments = item.supplyAssignments ?? []
    const chosen = targetAssignment ?? (assignments.length === 1 ? assignments[0] : undefined)
    const verified = findVerifiedServicePlacement(details, item)
    const req = resolveServicePosRequirement(details.request, item)
    const initialAreaId = chosen?.effectiveAreaId ?? verified?.placement.areaId ?? ''
    const initialTerminalId = chosen
      ? (chosen.effectiveTerminalId ?? (req === 'OPTIONAL' ? AREA_ONLY_TERMINAL_KEY : ''))
      : verified
        ? (verified.placement.terminalId ?? AREA_ONLY_TERMINAL_KEY)
        : (req === 'OPTIONAL' ? AREA_ONLY_TERMINAL_KEY : '')
    setError('')
    setPlacement({
      serviceId: item.serviceId,
      areaId: initialAreaId,
      terminalId: initialTerminalId,
      supplyAssignmentId: chosen?.supplyAssignmentId,
      revision: details.request.revision,
    })
  }

  function openDecision(next: ShipV3Action) {
    if (current) setDecision({ action: next, revision: current.revision })
  }

  function reportError(cause: unknown) {
    setError(shipV3Error(cause))
    if (cause instanceof ApiError && cause.code === 'INSURANCE_PROGRAM_STALE') setInsuranceStale(true)
    if (cause instanceof ApiError && (cause.status === 401 || cause.status === 403)) {
      setScopeRejected(true)
      onReload()
    } else review.retry()
  }

  function refreshReview() {
    setScopeRejected(false)
    setInsuranceStale(false)
    review.retry()
    resourceHealthQuery.retry()
    onReload()
  }

  async function reconcileUnexpectedMoveRequired(
    cause: unknown,
    context: { areaId: string; terminalId: string; serviceId?: string; serviceName?: string },
  ): Promise<boolean> {
    const conflictAreaId = extractMoveRequiredCurrentAreaId(cause)
    if (!conflictAreaId || !current) return false
    try {
      const latest = await readV3Review(current)
      review.retry()
      const physical = resolveAuthoritativeTerminal(latest, context.terminalId)
      const sourceAreaId = physical?.areaId ?? conflictAreaId
      const sourceDisplay = resolveAreaDisplay(latest, sourceAreaId)
      const targetDisplay = resolveAreaDisplay(latest, context.areaId)
      setPosDialogError('')
      setPosDialog({
        kind: 'move',
        terminalId: context.terminalId,
        terminalName: physical?.name ?? 'Máy POS',
        terminalCode: physical?.code ?? null,
        sourceAreaId,
        sourceAreaName: physical?.areaName ?? sourceDisplay.areaName,
        sourceDeckName: physical?.deckName ?? sourceDisplay.deckName,
        targetAreaId: context.areaId,
        targetAreaName: targetDisplay.areaName,
        targetDeckName: targetDisplay.deckName,
        affectedServices: affectedServicesForAreaPos(latest, sourceAreaId, context.terminalId),
        serviceId: context.serviceId,
        serviceName: context.serviceName,
        revision: latest.request.revision,
        fromServerConflict: true,
      })
      setError('Máy POS đang ở khu vực khác. Hệ thống đã tải lại vị trí hiện tại — vui lòng xác nhận di chuyển nếu bạn muốn tiếp tục.')
      return true
    } catch {
      return false
    }
  }

  async function runPlan(
    work: (start: ReviewDetails, step: Step) => Promise<ReviewDetails>,
    afterSaved: () => void,
    options?: {
      moveContext?: { areaId: string; terminalId: string; serviceId?: string; serviceName?: string }
      onError?: (cause: unknown) => void
    },
  ) {
    if (!canWrite || !details || lock.current) return
    const actorId = access.userId
    if (!actorId) {
      setError('Không xác định được phiên đăng nhập hiện tại. Vui lòng đăng nhập lại trước khi lưu.')
      return
    }
    lock.current = true
    setBusy(true); setError(''); setMessage(''); setPosDialogError('')
    const operationId = createOperationId()
    const completed: string[] = []
    const progress: { lastIntent?: ShipV3PendingIntent; final?: boolean } = {}
    let storagePersisted = false
    const step: Step = async (before, label, target, write, final = true) => {
      if (before.status !== 'PENDING_SHIP_REVIEW') throw new ApiError('Yêu cầu đã chuyển bước. Tải lại phương án.', 409)
      const checkpoint: ShipV3PendingIntent = {
        operationId,
        actorId,
        cruiseId: before.cruiseId,
        requestId: before.id,
        workflowVersion: 'V3',
        expectedRevision: before.revision,
        beforeStatus: before.status,
        completedSteps: [...completed],
        unresolvedLabel: label,
        acknowledged: false,
        createdAt: new Date().toISOString(),
        kind: 'plan',
        target,
      }
      const persisted = persistShipV3Pending(checkpoint, { allowUpdateSameOperation: storagePersisted })
      if (!persisted.ok) {
        throw new ApiError(persisted.reason, 409)
      }
      storagePersisted = true
      progress.lastIntent = checkpoint
      progress.final = final
      const result = verifyReviewScope(await write(), before)
      if (
        result.request.revision !== before.revision + 1
        || result.request.status !== before.status
        || !matchesShipV3PendingTarget(result, before, target)
      ) {
        throw new ApiError('Chưa đối chiếu được kết quả do máy chủ trả về.', 502)
      }
      completed.push(label)
      checkpoint.acknowledged = true
      checkpoint.completedSteps = [...completed]
      persistShipV3Pending(checkpoint, { allowUpdateSameOperation: true })
      return result
    }
    try {
      const result = await work(details, step)
      const latest = await readV3Review(result.request)
      const last = progress.lastIntent
      if (
        !last
        || last.kind !== 'plan'
        || latest.request.revision < result.request.revision
        || latest.request.status !== result.request.status
        || !matchesShipV3PendingTarget(latest, result.request, last.target)
      ) {
        throw new ApiError('Phương án đã thay đổi trong lúc đọc lại. Đối chiếu trước khi tiếp tục.', 502)
      }
      clearShipV3Pending(actorId, details.request.cruiseId, details.request.id)
      setMessage(completed.join(' · '))
      afterSaved()
      review.retry()
      resourceHealthQuery.retry()
    } catch (cause) {
      const last = progress.lastIntent
      const shouldKeepRecovery = Boolean(
        last
        && (
          mutationOutcomeUnknown(cause)
          || completed.length > 0
          || (cause instanceof ApiError && cause.status === 502)
        ),
      )
      if (last && shouldKeepRecovery) {
        const savedRecovery: ShipV3PendingIntent = {
          ...last,
          completedSteps: [...completed],
        }
        persistShipV3Pending(savedRecovery, { allowUpdateSameOperation: true })
        setRecovery({ kind: 'persisted', intent: savedRecovery, finish: progress.final ? afterSaved : undefined })
      } else if (storagePersisted) {
        clearShipV3Pending(actorId, details.request.cruiseId, details.request.id)
      }
      if (completed.length) {
        setMessage(`Đã hoàn tất: ${completed.join(' · ')}. Bước tiếp theo chưa thành công — không tự động chạy lại các bước đã hoàn tất.`)
        onPlacementChanged?.()
      }
      if (options?.moveContext && cause instanceof ApiError && cause.code === 'POS_MOVE_CONFIRMATION_REQUIRED') {
        const opened = await reconcileUnexpectedMoveRequired(cause, options.moveContext)
        if (opened) return
      }
      if (cause instanceof ApiError && cause.code === 'POS_MOVE_STALE') {
        setPosDialog(null)
      }
      if (cause instanceof ApiError && cause.code === 'POS_MOVE_CRUISE_CONFLICT') {
        setPosDialog(null)
      }
      options?.onError?.(cause)
      reportError(cause)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  function requestAreaPosAssign(area: ReviewDetails['areas'][number], terminalId: string) {
    if (!details || !canWrite || !terminalId) return
    const moveReq = detectPosMoveRequirement(details, terminalId, area.areaId)
    if (moveReq.kind === 'MOVE_REQUIRED') {
      setPosDialogError('')
      setPosDialog({
        kind: 'move',
        terminalId,
        terminalName: moveReq.terminal.name,
        terminalCode: moveReq.terminal.code ?? null,
        sourceAreaId: moveReq.sourceAreaId,
        sourceAreaName: moveReq.sourceAreaName,
        sourceDeckName: moveReq.sourceDeckName,
        targetAreaId: area.areaId,
        targetAreaName: moveReq.targetAreaName,
        targetDeckName: moveReq.targetDeckName,
        affectedServices: moveReq.affectedServices,
        revision: details.request.revision,
      })
      return
    }
    void runPlan(
      (start, step) => step(
        start.request,
        `Đã bố trí máy POS cho ${area.name}`,
        { op: 'ASSIGN_POS', areaId: area.areaId, terminalId },
        () => staffingApi.placePos(start.request, area.areaId, terminalId),
      ),
      () => {
        setPosDraft(previous => ({ ...previous, [area.areaId]: '' }))
        onPlacementChanged?.()
      },
      { moveContext: { areaId: area.areaId, terminalId } },
    )
  }

  function openDetachPosDialog(area: ReviewDetails['areas'][number], terminalId: string, terminalName: string) {
    if (!details || !canWrite) return
    const physical = resolveAuthoritativeTerminal(details, terminalId)
    const display = resolveAreaDisplay(details, area.areaId)
    setPosDialogError('')
    setPosDialog({
      kind: 'detach',
      terminalId,
      terminalName: physical?.name ?? terminalName,
      terminalCode: physical?.code ?? null,
      areaId: area.areaId,
      areaName: area.name,
      deckName: physical?.deckName ?? display.deckName,
      affectedServices: affectedServicesForAreaPos(details, area.areaId, terminalId),
      revision: details.request.revision,
    })
  }

  function executeServicePlacementWithPos(
    serviceItem: ReviewDetails['plannedServices'][number],
    targetAreaId: string,
    targetTerminalId: string,
    move?: PosMoveConfirmation,
    supplyAssignmentId?: string,
  ) {
    if (!details) return
    const serviceId = serviceItem.serviceId
    const targetKey = placementKey({ areaId: targetAreaId, terminalId: targetTerminalId })
    void runPlan(async (initial, step) => {
      let working = initial
      const readOption = () => {
        const next = nextPlacementOption(working, serviceId, targetKey)
        if (!next || !usablePlacement(working, next) || next.terminalId === null) {
          throw new ApiError('Vị trí này không còn đủ điều kiện. Kiểm tra lại các lựa chọn.', 409)
        }
        return next
      }
      let next = readOption()
      const targetAreaName = next.areaName
      const targetTerminalName = next.terminalName ?? 'máy POS'
      if (next.availableActions.includes('OPEN_AREA')) {
        const ids = [...new Set([...(working.request.activeAreaIds ?? []), targetAreaId])]
        working = await step(working.request, `Đã mở ${targetAreaName}`, { op: 'SAVE_AREAS', activeAreaIds: ids },
          () => staffingApi.saveShipPlan(working.request, ids, []), false)
        next = readOption()
      }
      if (next.availableActions.includes('ASSIGN_AREA_POS')) {
        const previousAreaId = move?.expectedCurrentAreaId ?? null
        working = await step(
          working.request,
          move ? `Đã di chuyển ${targetTerminalName} sang ${targetAreaName}` : `Đã gắn ${targetTerminalName}`,
          move
            ? { op: 'MOVE_POS', areaId: targetAreaId, terminalId: targetTerminalId, previousAreaId }
            : { op: 'ASSIGN_POS', areaId: targetAreaId, terminalId: targetTerminalId },
          () => staffingApi.placePos(working.request, targetAreaId, targetTerminalId, move),
          false,
        )
        next = readOption()
      }
      if (!next.availableActions.includes('ASSIGN_SERVICE')) {
        throw new ApiError('Máy chủ chưa cho phép bố trí dịch vụ tại vị trí đã chọn.', 409)
      }
      return step(
        working.request,
        `Đã bố trí ${serviceItem.name}`,
        { op: 'PLACE_SERVICE', serviceId, areaId: targetAreaId, terminalId: targetTerminalId, supplyAssignmentId: supplyAssignmentId ?? null },
        () => staffingApi.placeService(working.request, serviceId, targetAreaId, targetTerminalId, undefined, supplyAssignmentId),
      )
    }, () => {
      setPosDialog(null)
      setPlacement(null)
      onPlacementChanged?.()
    }, {
      moveContext: {
        areaId: targetAreaId,
        terminalId: targetTerminalId,
        serviceId,
        serviceName: serviceItem.name,
      },
    })
  }

  function confirmPosDialog() {
    if (!details || !posDialog || !canWrite) return
    if (posDialog.revision !== details.request.revision) {
      setPosDialogError('Phiên bản phương án đã thay đổi. Đóng hộp thoại và tải lại trước khi xác nhận.')
      return
    }
    if (posDialog.kind === 'detach') {
      const currentAffected = affectedServicesForAreaPos(details, posDialog.areaId, posDialog.terminalId)
        .map(s => s.serviceId).sort().join(',')
      const dialogAffected = posDialog.affectedServices.map(s => s.serviceId).sort().join(',')
      if (currentAffected !== dialogAffected) {
        setPosDialogError('Danh sách dịch vụ chịu ảnh hưởng đã thay đổi. Đóng hộp thoại và mở lại để xác nhận.')
        return
      }
      const { areaId, areaName, terminalId, terminalName } = posDialog
      void runPlan(
        (start, step) => step(
          start.request,
          `Đã tháo ${terminalName} khỏi ${areaName}`,
          { op: 'DETACH_POS', areaId, terminalId },
          () => staffingApi.detachPos(start.request, areaId, terminalId),
        ),
        () => {
          setPosDialog(null)
          onPlacementChanged?.()
        },
        { onError: cause => setPosDialogError(shipV3Error(cause)) },
      )
      return
    }
    const latestPhysical = resolveAuthoritativeTerminal(details, posDialog.terminalId)
    const latestSourceAreaId = latestPhysical?.areaId ?? null
    const currentAffected = affectedServicesForAreaPos(details, posDialog.sourceAreaId, posDialog.terminalId)
      .map(s => s.serviceId).sort().join(',')
    const dialogAffected = posDialog.affectedServices.map(s => s.serviceId).sort().join(',')
    if (latestSourceAreaId !== posDialog.sourceAreaId || currentAffected !== dialogAffected) {
      setPosDialogError('Vị trí nguồn của máy POS hoặc dịch vụ chịu ảnh hưởng đã thay đổi. Vui lòng đóng hộp thoại và xác nhận lại.')
      return
    }
    const move: PosMoveConfirmation = {
      confirmMove: true,
      expectedCurrentAreaId: posDialog.sourceAreaId,
    }
    if (posDialog.serviceId) {
      const targetService = details.plannedServices.find(item => item.serviceId === posDialog.serviceId)
      if (!targetService) {
        setPosDialogError('Không tìm thấy dịch vụ cần bố trí trong phiên bản hiện hành.')
        return
      }
      executeServicePlacementWithPos(
        targetService,
        posDialog.targetAreaId,
        posDialog.terminalId,
        move,
        posDialog.supplyAssignmentId ?? placement?.supplyAssignmentId,
      )
      return
    }
    const { targetAreaId, targetAreaName, terminalId, terminalName, sourceAreaId } = posDialog
    void runPlan(
      (start, step) => step(
        start.request,
        `Đã di chuyển ${terminalName} sang ${targetAreaName}`,
        { op: 'MOVE_POS', areaId: targetAreaId, terminalId, previousAreaId: sourceAreaId },
        () => staffingApi.placePos(start.request, targetAreaId, terminalId, move),
      ),
      () => {
        setPosDialog(null)
        setPosDraft(previous => ({ ...previous, [targetAreaId]: '' }))
        onPlacementChanged?.()
      },
      { onError: cause => setPosDialogError(shipV3Error(cause)) },
    )
  }

  function savePlacement() {
    if (!details || !service || !placement || !canSavePlacement) return
    const serviceId = service.serviceId
    const areaId = placement.areaId
    if (isAreaOnlyIntent) {
      const areaMeta = details.areas.find(row => row.areaId === areaId)
      const areaName = areaMeta?.name ?? 'khu vực đã chọn'
      void runPlan(async (initial, step) => {
        let working = initial
        const activeNow = working.request.activeAreaIds ?? []
        if (!activeNow.includes(areaId)) {
          const ids = [...new Set([...activeNow, areaId])]
          working = await step(working.request, `Đã mở ${areaName}`, { op: 'SAVE_AREAS', activeAreaIds: ids },
            () => staffingApi.saveShipPlan(working.request, ids, []), false)
        }
        return step(
          working.request,
          `Đã bố trí ${service.name} tại ${areaName} (không sử dụng máy POS)`,
          { op: 'PLACE_SERVICE', serviceId, areaId, terminalId: null, supplyAssignmentId: placement.supplyAssignmentId ?? null },
          () => staffingApi.placeService(working.request, serviceId, areaId, null, undefined, placement.supplyAssignmentId),
        )
      }, () => { setPlacement(null); onPlacementChanged?.() })
      return
    }
    if (!option || !usablePlacement(details, option) || option.terminalId === null) return
    const moveReq = detectPosMoveRequirement(details, option.terminalId, option.areaId)
    if (moveReq.kind === 'MOVE_REQUIRED') {
      setPosDialogError('')
      setPosDialog({
        kind: 'move',
        terminalId: option.terminalId,
        terminalName: moveReq.terminal.name,
        terminalCode: moveReq.terminal.code ?? null,
        sourceAreaId: moveReq.sourceAreaId,
        sourceAreaName: moveReq.sourceAreaName,
        sourceDeckName: moveReq.sourceDeckName,
        targetAreaId: option.areaId,
        targetAreaName: moveReq.targetAreaName,
        targetDeckName: moveReq.targetDeckName,
        affectedServices: moveReq.affectedServices,
        serviceId: service.serviceId,
        serviceName: service.name,
        supplyAssignmentId: placement.supplyAssignmentId,
        revision: details.request.revision,
      })
      return
    }
    executeServicePlacementWithPos(service, option.areaId, option.terminalId, undefined, placement.supplyAssignmentId)
  }

  async function transition() {
    if (!current || !action || !canWrite || !decisionFresh || lock.current ||
        (action === 'SHIP_CHECKED' ? !canCheck : !reason.trim())) return
    const actorId = access.userId
    if (!actorId) {
      setError('Không xác định được phiên đăng nhập hiện tại. Vui lòng đăng nhập lại trước khi chuyển bước.')
      return
    }
    const isReturnAction = action === 'SHIP_RETURN_FINANCE' || action === 'SHIP_RETURN_ASM'
    const actionLabel =
      action === 'SHIP_CHECKED'
        ? 'Xác nhận phương án vận hành tàu'
        : action === 'SHIP_RETURN_ASM'
          ? 'Trả ASM rà soát chương trình'
          : 'Trả Tài chính rà soát bảo hiểm'
    const pendingIntent: ShipV3PendingIntent = {
      operationId: createOperationId(),
      actorId,
      cruiseId: current.cruiseId,
      requestId: current.id,
      workflowVersion: 'V3',
      expectedRevision: current.revision,
      beforeStatus: current.status,
      completedSteps: [],
      unresolvedLabel: actionLabel,
      acknowledged: false,
      createdAt: new Date().toISOString(),
      kind: 'transition',
      action,
      reason: isReturnAction ? reason.trim() : undefined,
    }
    const persisted = persistShipV3Pending(pendingIntent)
    if (!persisted.ok) {
      setError(persisted.reason)
      return
    }
    lock.current = true
    setBusy(true); setError(''); setMessage(''); setStageNotice('')
    try {
      const result = await staffingApi.transition(current, action, isReturnAction ? reason.trim() : undefined)
      if (!matchesV3Transition(result, current, action)) throw new ApiError('Phản hồi chuyển bước chưa khớp yêu cầu.', 502)
      pendingIntent.acknowledged = true
      persistShipV3Pending(pendingIntent, { allowUpdateSameOperation: true })
      const actual = await staffingApi.detail(current.id)
      if (!matchesV3Transition(actual, current, action)) throw new ApiError('Chưa xác minh được trạng thái mới của yêu cầu.', 502)
      clearShipV3Pending(actorId, current.cruiseId, current.id)
      setObserved(actual)
      setDecision(null); setReason(''); setInsuranceStale(false)
      setMessage(
        action === 'SHIP_CHECKED'
          ? 'Đã xác nhận phương án tàu. Chờ Quản lý lịch trình (CRM) hoàn thiện hồ sơ.'
          : action === 'SHIP_RETURN_ASM'
            ? 'Đã trả phương án để Quản lý hoạt động và dịch vụ (ASM) rà soát chương trình.'
            : 'Đã trả phương án để Tài chính rà soát bảo hiểm.',
      )
      onReload()
    } catch (cause) {
      if (pendingIntent.acknowledged || mutationOutcomeUnknown(cause) || (cause instanceof ApiError && cause.status === 502)) {
        persistShipV3Pending(pendingIntent, { allowUpdateSameOperation: true })
        setRecovery({ kind: 'persisted', intent: pendingIntent })
        setDecision(null)
        setError('Chưa đọc lại được trạng thái sau khi gửi. Đối chiếu yêu cầu hoặc tải lại hàng chờ trước khi tiếp tục.')
        onReload()
      } else {
        clearShipV3Pending(actorId, current.cruiseId, current.id)
        if (cause instanceof ApiError && cause.code === 'INSURANCE_PROGRAM_STALE') setDecision(null)
        reportError(cause)
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function reconcile() {
    if (!recovery || lock.current || !roleAllowed) return
    const actorId = access.userId
    lock.current = true
    setBusy(true); setError('')
    try {
      if (recovery.kind === 'corrupt') {
        const latest = await staffingApi.detail(request.id)
        setObserved(latest)
        clearShipV3Pending(actorId, request.cruiseId, request.id)
        setRecovery(null)
        setStageNotice(`Đã tải lại trạng thái hiện hành từ máy chủ (${staffingStatusLabel(latest)}). Kiểm tra kỹ dữ liệu trước khi thực hiện thao tác mới.`)
        review.retry()
        resourceHealthQuery.retry()
        onReload()
        return
      }
      const { intent } = recovery
      const beforeSnapshot = buildBeforeSnapshotFromPending(intent)
      if (intent.kind === 'plan') {
        const latest = await readV3Review(beforeSnapshot)
        const outcome = reconcileV3PlanOutcome(
          {
            before: beforeSnapshot,
            label: intent.unresolvedLabel,
            match: value => matchesShipV3PendingTarget(value, beforeSnapshot, intent.target),
          },
          latest,
        )
        review.retry()
        resourceHealthQuery.retry()
        if (outcome === 'APPLIED') {
          clearShipV3Pending(actorId, intent.cruiseId, intent.requestId)
          setMessage(`Dữ liệu hiện hành đã ghi nhận kết quả: ${intent.unresolvedLabel}.`)
          setStageNotice('')
          recovery.finish?.()
          setRecovery(null)
        } else if (outcome === 'STAGE_CHANGED') {
          clearShipV3Pending(actorId, intent.cruiseId, intent.requestId)
          setObserved(latest.request)
          setMessage('')
          setStageNotice(`Hồ sơ trên máy chủ đã chuyển sang bước khác (${staffingStatusLabel(latest.request)}). Thao tác trước đó chưa được xác nhận đã áp dụng — vui lòng kiểm tra lại dữ liệu hiện hành.`)
          setRecovery(null)
          onReload()
        } else if (outcome === 'STILL_ORIGINAL') {
          setError('Dữ liệu máy chủ hiện vẫn ở phiên bản cũ nhưng chưa chứng minh yêu cầu trước đã kết thúc hoàn toàn. Hệ thống tiếp tục giữ khóa thao tác để tránh gửi trùng — bấm "Đối chiếu với máy chủ" lại sau vài giây.')
        } else {
          setError('Phương án trên máy chủ đã thay đổi khác dự kiến. Hệ thống giữ khóa thao tác — vui lòng kiểm tra lại dữ liệu hiện hành và đối chiếu lại.')
        }
      } else {
        const latest = await staffingApi.detail(intent.requestId)
        const outcome = reconcileV3TransitionOutcome(beforeSnapshot, latest, intent.action)
        if (outcome === 'UNVERIFIED') {
          throw new ApiError('Chưa xác minh được yêu cầu hiện hành.', 502)
        }
        setObserved(latest)
        onReload()
        if (outcome === 'APPLIED') {
          clearShipV3Pending(actorId, intent.cruiseId, intent.requestId)
          setMessage(
            intent.action === 'SHIP_CHECKED'
              ? 'Đã xác nhận phương án tàu. Chờ Quản lý lịch trình (CRM) hoàn thiện hồ sơ.'
              : intent.action === 'SHIP_RETURN_ASM'
                ? 'Đã trả phương án để Quản lý hoạt động và dịch vụ (ASM) rà soát chương trình.'
                : 'Đã trả phương án để Tài chính rà soát bảo hiểm.',
          )
          setStageNotice('')
          setReason('')
          setRecovery(null)
        } else if (outcome === 'STAGE_CHANGED') {
          clearShipV3Pending(actorId, intent.cruiseId, intent.requestId)
          setMessage('')
          setStageNotice(`Hồ sơ trên máy chủ đã chuyển sang bước khác (${staffingStatusLabel(latest)}). Thao tác trước đó chưa được xác nhận đã áp dụng — vui lòng kiểm tra lại trạng thái hiện hành.`)
          setRecovery(null)
        } else if (outcome === 'STILL_ORIGINAL') {
          setError('Dữ liệu máy chủ hiện vẫn ở trạng thái cũ nhưng chưa chứng minh thao tác chuyển bước trước đã kết thúc hoàn toàn. Hệ thống tiếp tục giữ khóa để tránh gửi trùng — bấm "Đối chiếu với máy chủ" lại sau vài giây.')
        } else {
          setError(`Phiên bản yêu cầu trên máy chủ đã thay đổi khác dự kiến (${staffingStatusLabel(latest)}). Hệ thống giữ khóa — hãy đối chiếu lại hoặc tải lại hàng chờ.`)
        }
      }
    } catch (cause) {
      setError(cause instanceof ApiError && [403, 404].includes(cause.status)
        ? 'Máy chủ hiện không cho đọc yêu cầu này (có thể hồ sơ đã bàn giao khỏi phạm vi Quản lý tàu). Không tự gửi lại thao tác — hãy tải lại hàng chờ để kiểm tra.'
        : shipV3Error(cause))
      onReload()
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return <section aria-label="Phương án vận hành tàu V3" className={styles.stack}>
    {guard.prompt}
    {message && <Notice title="Kết quả đối chiếu" tone="success" role="status">{message}</Notice>}
    {stageNotice && <Notice title="Trạng thái quy trình đã thay đổi" tone="info" role="status">{stageNotice}</Notice>}
    {error && !recovery && <Notice title="Cần kiểm tra phương án" tone="warning" role="alert">{error}</Notice>}
    {recovery && <Notice title="Chưa xác minh xong thao tác" tone="warning" role="alert">
      {recovery.kind === 'corrupt' ? (
        <p>{recovery.reason}</p>
      ) : (
        <>
          <p>
            Đang khóa ghi để tránh gửi trùng cho thao tác: <strong>{recovery.intent.unresolvedLabel}</strong>.
          </p>
          {recovery.intent.completedSteps.length > 0 && (
            <p>Các bước trước đó đã xác nhận: {recovery.intent.completedSteps.join(' · ')}.</p>
          )}
        </>
      )}
      {error && <p>{error}</p>}
      <Button tone="secondary" size="compact" autoWidth onClick={() => void reconcile()} disabled={busy || !roleAllowed}>Đối chiếu với máy chủ</Button>
    </Notice>}
    {(review.loading || review.refreshing) && readDetails && <Loading label="Đang đọc phương án vận hành tàu…" />}
    {review.error && !recovery && <Notice title="Chưa đọc được phương án vận hành tàu" tone="warning">
      <p>{shipV3Error(review.error)}</p><Button tone="secondary" size="compact" autoWidth onClick={refreshReview}>Tải lại phương án</Button>
    </Notice>}
    {status === 'PENDING_ASM' && !message && <Notice title="Chờ ASM rà soát chương trình" tone="info">Phương án hiện ở chế độ chỉ đọc cho đến khi Quản lý hoạt động và dịch vụ hoàn tất cập nhật.</Notice>}
    {status === 'PENDING_FINANCE' && !message && <Notice title="Chờ Tài chính rà soát bảo hiểm" tone="info">Phương án hiện ở chế độ chỉ đọc.</Notice>}
    {status === 'PENDING_SHIP_REVIEW' && current?.returnReason?.trim() && (
      <Notice title="Lý do trả hồ sơ gần nhất" tone="info">{current.returnReason.trim()}</Notice>
    )}
    {status === 'SHIP_REVIEWED' && !message && <Notice title="Đã xác nhận phương án tàu" tone="success">Chờ Quản lý lịch trình (CRM) hoàn thiện hồ sơ.</Notice>}
    {status === 'PLANNER_CONFIRMED' && <Notice title="Đang chờ Quản lý vận hành xét duyệt" tone="info">Quản lý lịch trình đã trình hồ sơ chuyến.</Notice>}
    {status === 'OPS_APPROVED' && <Notice title="Hồ sơ chuyến đã được duyệt" tone="info">Theo dõi trạng thái sẵn sàng và mở bán trong hồ sơ chuyến.</Notice>}
    {details && <div className={styles.stack}>
      <Panel title="Tàu và mô hình đang áp dụng">
        <dl className={styles.facts}>
          <div><dt>Tàu</dt><dd>{details.ship?.name ?? 'Chưa xác định tàu'}</dd></div>
          <div><dt>Tình trạng tàu</dt><dd>{details.ship ? staffingShipStatusLabels[details.ship.status] ?? 'Chưa xác định tình trạng' : 'Chưa có dữ liệu'}</dd></div>
          <div><dt>Mô hình 3D</dt><dd>{details.ship?.modelId ? 'Đã có mô hình áp dụng' : 'Chưa xác định mô hình áp dụng'}</dd></div>
        </dl>
        {details.ship?.modelId && <ButtonLink tone="secondary" size="compact" autoWidth
          to={`/ship-management/ship-models?ship=${encodeURIComponent(details.ship.shipId)}`}>Mở mô hình của tàu</ButtonLink>}
      </Panel>

      {status === 'PENDING_SHIP_REVIEW' && <PreparationEvidence cruiseId={request.cruiseId}
        sectionCode="TECHNICAL_NAUTICAL" refreshKey={refreshKey} onChanged={review.retry} />}

      <Panel title="Khu vực phục vụ">
        <fieldset disabled={!canWrite} className={styles.fields}>
          <legend>Chọn các khu vực sử dụng cho chuyến</legend>
          {details.areas.length === 0 && <p>Máy chủ chưa trả khu vực phục vụ đủ điều kiện.</p>}
          {details.areas.map(area => {
            const selected = selectedAreaIds.includes(area.areaId)
            return <label key={area.areaId} className={styles.areaChoice}>
              <input type="checkbox" checked={selected} onChange={event => {
                setAreas({ ids: event.target.checked ? [...new Set([...selectedAreaIds, area.areaId])] : selectedAreaIds.filter(value => value !== area.areaId),
                  revision: areas?.revision ?? details.request.revision })
              }} />
              <span>{area.name}</span>
            </label>
          })}
        </fieldset>
        {unavailableAreaCount > 0 && <Notice title={`Có ${unavailableAreaCount} khu vực ngoài mô hình hiện hành`} tone="warning">
          <Button tone="secondary" size="compact" autoWidth disabled={!canWrite}
            onClick={() => setAreas({ ids: selectedAreaIds.filter(id => details.areas.some(area => area.areaId === id)),
              revision: areas?.revision ?? details.request.revision })}>Bỏ khu vực không còn hợp lệ</Button>
        </Notice>}
        {areas && (() => {
          const removedAreas = details.areas.filter(area => activeIds.includes(area.areaId) && !areas.ids.includes(area.areaId))
          if (removedAreas.length === 0) return null
          const removedIds = new Set(removedAreas.map(area => area.areaId))
          const impactedTerminals = removedAreas.flatMap(area => area.terminals.map(t => `${t.name} (${area.name})`))
          const impactedServices = details.plannedServices
            .filter(svc => svc.placements.some(p => removedIds.has(p.areaId)))
            .map(svc => svc.name)
          return (
            <Notice title="Kiểm tra ảnh hưởng khi bỏ khu vực đang mở" tone="warning">
              <p>
                Bạn đang bỏ chọn {removedAreas.length} khu vực: <strong>{removedAreas.map(a => a.name).join(', ')}</strong>.
                Thao tác này chỉ cập nhật danh sách khu vực phục vụ của chuyến, không xóa khu vực hoặc máy POS gốc trên tàu.
              </p>
              {impactedTerminals.length > 0 && (
                <p>Máy POS đang gắn tại khu vực bị bỏ chọn: {impactedTerminals.join(', ')}.</p>
              )}
              {impactedServices.length > 0 && (
                <p>Dịch vụ đang bố trí tại khu vực bị bỏ chọn (cần kiểm tra lại sau khi lưu): {impactedServices.join(', ')}.</p>
              )}
            </Notice>
          )
        })()}
        {areas && <div className={styles.actions}>
          {areas.revision !== details.request.revision && <p role="status">Phương án đã đổi phiên bản. Đối chiếu lựa chọn trước khi lưu.</p>}
          <Button tone="secondary" size="compact" autoWidth disabled={busy} onClick={() => setAreas(null)}>Bỏ lựa chọn chưa lưu</Button>
          {areas.revision !== details.request.revision
            ? <Button tone="secondary" size="compact" autoWidth disabled={!canWrite} onClick={() => setAreas({ ...areas, revision: details.request.revision })}>Dùng phiên bản hiện hành</Button>
            : <Button size="compact" autoWidth disabled={!canWrite || sameAreas(details, areas.ids) || areas.ids.some(id => !details.areas.some(area => area.areaId === id))}
              onClick={() => void runPlan((start, step) => step(start.request, 'Đã lưu các khu vực phục vụ', { op: 'SAVE_AREAS', activeAreaIds: areas.ids },
                () => staffingApi.saveShipPlan(start.request, areas.ids, [])), () => setAreas(null))}>Lưu khu vực</Button>}
        </div>}
        {details.areas.filter(area => activeIds.includes(area.areaId)).map(area => {
          const selected = posDraft[area.areaId] ?? ''
          const posId = `${id}-pos-${area.areaId}`
          const classified = classifySelectableAreaTerminals(details, area)
          const unassignedOptions = classified.filter(item => item.category === 'UNASSIGNED')
          const otherAreaOptions = classified.filter(item => item.category === 'OTHER_AREA')
          const currentAreaOptions = classified.filter(item => item.category === 'CURRENT_AREA')
          const disabledOptions = classified.filter(item => item.category === 'DISABLED')
          const selectedMeta = classified.find(item => item.terminalId === selected)
          const willMove = selectedMeta?.category === 'OTHER_AREA'

          return <div className={styles.record} key={area.areaId} data-area-pos-id={area.areaId}>
            <div className={styles.serviceHeader}>
              <strong>{area.name}</strong>
              <Badge
                label={area.terminals.length > 0 ? `Đã gắn ${area.terminals.length} máy POS` : 'Chưa gắn máy POS'}
                tone={area.terminals.length > 0 ? 'success' : 'neutral'}
              />
            </div>

            {area.terminals.length > 0 && (
              <ul className={styles.attachedPosList}>
                {area.terminals.map(terminal => {
                  const full = resolveAuthoritativeTerminal(details, terminal.terminalId)
                  const code = full?.code ?? terminal.code ?? null
                  const deck = full?.deckName ?? null
                  return (
                    <li key={terminal.terminalId} className={styles.attachedPosItem}>
                      <span>
                        <strong>{code ? `${terminal.name} (${code})` : terminal.name}</strong>
                        {deck ? ` · ${deck}` : ''}
                      </span>
                      {mayWrite && (
                        <Button
                          tone="secondary"
                          size="compact"
                          autoWidth
                          disabled={!canWrite}
                          onClick={() => openDetachPosDialog(area, terminal.terminalId, terminal.name)}
                        >
                          Tháo máy POS
                        </Button>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}

            {area.eligibleTerminals.length === 0 && <p>Chưa có máy POS hợp lệ cho khu vực này.</p>}
            {mayWrite && area.eligibleTerminals.length > 0 && <div className={styles.actions}>
              <Field label="Máy POS đủ điều kiện" htmlFor={posId}>
                <select
                  id={posId}
                  value={selected}
                  disabled={!canWrite}
                  onChange={event => setPosDraft({ ...posDraft, [area.areaId]: event.target.value })}
                >
                  <option value="">Chọn máy POS</option>
                  {unassignedOptions.length > 0 && (
                    <optgroup label="Chưa gắn khu vực (Sẵn sàng)">
                      {unassignedOptions.map(item => (
                        <option key={item.terminalId} value={item.terminalId}>{item.label}</option>
                      ))}
                    </optgroup>
                  )}
                  {otherAreaOptions.length > 0 && (
                    <optgroup label="Đang ở khu vực khác (Cần xác nhận di chuyển)">
                      {otherAreaOptions.map(item => (
                        <option key={item.terminalId} value={item.terminalId}>{item.label}</option>
                      ))}
                    </optgroup>
                  )}
                  {currentAreaOptions.length > 0 && (
                    <optgroup label="Đang gắn tại khu vực này">
                      {currentAreaOptions.map(item => (
                        <option key={item.terminalId} value={item.terminalId}>{item.label}</option>
                      ))}
                    </optgroup>
                  )}
                  {disabledOptions.length > 0 && (
                    <optgroup label="Đang tắt / Không khả dụng">
                      {disabledOptions.map(item => (
                        <option key={item.terminalId} value={item.terminalId} disabled>{item.label}</option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </Field>
              <Button
                tone={willMove ? 'primary' : 'secondary'}
                size="compact"
                autoWidth
                disabled={!canWrite || !selectedMeta?.selectable || placedPos(details, area.areaId, selected)}
                onClick={() => requestAreaPosAssign(area, selected)}
              >
                {willMove ? 'Di chuyển máy POS' : 'Bố trí máy POS'}
              </Button>
            </div>}
          </div>
        })}
      </Panel>

      <Panel title="Bố trí dịch vụ">
        <Button tone="secondary" size="compact" autoWidth disabled={busy} onClick={onLocations}>Xem đề nghị bố trí từ ASM</Button>
        {details.plannedServices.length === 0 && <p>Chưa có dịch vụ cần bố trí trong phương án.</p>}
        {details.plannedServices.map(item => {
          const itemStatus = deriveServicePlacementStatus(details, item)
          const itemPosReq = resolveServicePosRequirement(details.request, item)
          const verified = findVerifiedServicePlacement(details, item)
          const isEditing = placement?.serviceId === item.serviceId
          const areaGroups = isEditing ? groupPlacementAreasByDeck(details, item) : []
          const areaPosOptions = isEditing && placement.areaId
            ? (item.assignmentOptions ?? []).filter(row => row.areaId === placement.areaId && row.terminalId !== null)
            : []
          const selectedAreaName = isEditing && placement.areaId
            ? details.areas.find(row => row.areaId === placement.areaId)?.name ?? 'Khu vực đã chọn'
            : ''
          const selectedAreaInactive = Boolean(isEditing && placement.areaId && !activeIds.includes(placement.areaId))

          return <div className={styles.record} key={item.serviceId} data-service-id={item.serviceId}>
            <div className={styles.serviceHeader}>
              <strong>{item.name}</strong>
              <div className={styles.badges}>
                <Badge label={servicePlacementStatusLabel[itemStatus]} tone={placementStatusTone(itemStatus)} />
                <Badge label={posRequirementCopy(itemPosReq)} tone={itemPosReq === 'OPTIONAL' ? 'info' : 'neutral'} />
              </div>
            </div>
            <dl className={styles.serviceFacts}>
              <div>
                <dt>Đề xuất từ ASM</dt>
                <dd>{item.proposal ? `${item.proposal.deckName}${item.proposal.note ? ` · ${item.proposal.note}` : ''}` : 'Chưa có đề xuất boong'}</dd>
              </div>
              <div>
                <dt>Vị trí thực tế</dt>
                <dd>
                  {item.placements.length === 0 ? 'Chưa bố trí' : (
                    <ul className={styles.placementList}>
                      {item.placements.map(pair => {
                        const area = details.areas.find(row => row.areaId === pair.areaId)
                        if (pair.terminalId === null) {
                          const areaLabel = area?.name ?? 'Khu vực chưa xác minh'
                          const suffix = itemPosReq === 'REQUIRED'
                            ? ' · Cần bổ sung máy POS'
                            : verified?.placement.areaId === pair.areaId && verified.placement.terminalId === null
                              ? ' · Không sử dụng máy POS'
                              : ' · Cần kiểm tra lại vị trí'
                          return <li key={placementKey(pair)}>{areaLabel}{suffix}</li>
                        }
                        const pos = area?.terminals.find(row => row.terminalId === pair.terminalId)
                          ?? details.terminalOptions.find(row => row.terminalId === pair.terminalId)
                        const isPairVerified = verified && placementKey(verified.placement) === placementKey(pair)
                        return <li key={placementKey(pair)}>
                          {area?.name ?? 'Khu vực chưa xác minh'} · {pos?.name ?? 'Máy POS chưa xác minh'}
                          {!isPairVerified ? ' · Cần kiểm tra lại vị trí' : ''}
                        </li>
                      })}
                    </ul>
                  )}
                </dd>
              </div>
            </dl>
            {(item.supplyAssignments?.length ?? 0) > 0 && (
              <div className={styles.serviceFacts}>
                <div>
                  <dt>Phân công nhà cung cấp ({item.supplyAssignments!.length})</dt>
                  <dd>
                    <ul className={styles.placementList}>
                      {item.supplyAssignments!.map(sa => {
                        const effArea = details.areas.find(a => a.areaId === sa.effectiveAreaId)
                        const effPos = effArea?.terminals.find(t => t.terminalId === sa.effectiveTerminalId)
                          ?? details.terminalOptions.find(t => t.terminalId === sa.effectiveTerminalId)
                        const inheritedLabel = sa.inheritedStationId
                          ? (sa.areaId ? 'Đã ghi đè trạm cố định' : 'Kế thừa trạm cố định')
                          : null
                        return (
                          <li key={sa.supplyAssignmentId}>
                            <strong>{sa.supplierName}</strong> · {fulfillmentModeLabels[sa.fulfillmentMode]}
                            {' · '}
                            {effArea ? effArea.name : 'Chưa bố trí khu vực'}
                            {effPos ? ` · ${effPos.name}` : sa.effectiveTerminalId ? ' · POS đã gắn' : ''}
                            {inheritedLabel ? ` · ${inheritedLabel}` : ''}
                            {' '}
                            <Badge
                              label={sa.placementValid ? 'Hợp lệ' : 'Chưa hoàn tất'}
                              tone={sa.placementValid ? 'success' : 'warning'}
                            />
                            {sa.blockers.length > 0 && (
                              <span>
                                {' · '}
                                {sa.blockers.map(code => assignmentBlockerLabels[code] ?? code).join(', ')}
                              </span>
                            )}
                            {canWrite && (
                              <>
                                {' '}
                                <Button
                                  size="compact"
                                  tone="text"
                                  autoWidth
                                  onClick={() => openPlacementEditor(item, sa)}
                                >
                                  Bố trí phân công này
                                </Button>
                              </>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  </dd>
                </div>
              </div>
            )}
            {item.placementBlocker && (
              <Notice title="Điều kiện bố trí cần xử lý" tone="warning">
                {placementGuidance[item.placementBlocker] ?? 'Máy chủ chưa xác nhận điều kiện bố trí.'}
              </Notice>
            )}
            {isEditing ? <div className={styles.editor}>
              {itemPosReq === 'UNKNOWN' && (
                <Notice title="Chưa xác minh yêu cầu máy POS từ máy chủ" tone="warning">
                  Máy chủ chưa trả thông tin yêu cầu máy POS cho dịch vụ này. Hệ thống không tự bỏ qua máy POS; hãy chọn máy POS đủ điều kiện hoặc báo kỹ thuật kiểm tra dữ liệu dịch vụ.
                </Notice>
              )}
              <div className={styles.editorFields}>
                {(item.supplyAssignments?.length ?? 0) > 0 && (
                  <Field
                    htmlFor={`${id}-supply-${item.serviceId}`}
                    label={(item.supplyAssignments?.length ?? 0) > 1 ? 'Phân công nguồn cung *' : 'Phân công nguồn cung'}
                    hint={(item.supplyAssignments?.length ?? 0) > 1
                      ? 'Dịch vụ có nhiều nhà cung cấp. Chọn đích danh từng phân công để gắn khu vực và máy POS riêng biệt.'
                      : 'Khu vực và máy POS sẽ gắn trực tiếp vào phân công nguồn cung của dịch vụ này.'}
                  >
                    <select
                      id={`${id}-supply-${item.serviceId}`}
                      value={placement.supplyAssignmentId ?? ''}
                      disabled={!canWrite}
                      onChange={event => {
                        const nextId = event.target.value || undefined
                        const matched = item.supplyAssignments?.find(a => a.supplyAssignmentId === nextId)
                        setPlacement({
                          ...placement,
                          supplyAssignmentId: nextId,
                          areaId: matched?.effectiveAreaId ?? placement.areaId,
                          terminalId: matched?.effectiveTerminalId ?? placement.terminalId,
                        })
                      }}
                    >
                      {(item.supplyAssignments?.length ?? 0) > 1 && (
                        <option value="">Chọn phân công nhà cung cấp…</option>
                      )}
                      {(item.supplyAssignments ?? []).map(row => (
                        <option key={row.supplyAssignmentId} value={row.supplyAssignmentId}>
                          {row.supplierName} · {fulfillmentModeLabels[row.fulfillmentMode]}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}
                <Field
                  htmlFor={`${id}-area-${item.serviceId}`}
                  label="Khu vực phục vụ *"
                  hint={areaGroups.length > 0 ? 'Khu vực chưa mở sẽ được mở trong phương án tàu khi lưu.' : 'Chưa có khu vực phục vụ đủ điều kiện trên tàu.'}
                >
                  <select
                    id={`${id}-area-${item.serviceId}`}
                    value={placement.areaId}
                    disabled={!canWrite || areaGroups.length === 0}
                    onChange={event => {
                      const nextAreaId = event.target.value
                      setPlacement({
                        ...placement,
                        areaId: nextAreaId,
                        terminalId: itemPosReq === 'OPTIONAL' ? AREA_ONLY_TERMINAL_KEY : '',
                      })
                    }}
                  >
                    <option value="">Chọn khu vực phục vụ</option>
                    {areaGroups.map(group => (
                      <optgroup key={group.deckId} label={group.deckName}>
                        {group.areas.map(area => (
                          <option key={area.areaId} value={area.areaId}>
                            {area.areaName}{area.active ? ' (Đã mở)' : ' (Sẽ mở khi lưu)'}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </Field>

                <Field
                  htmlFor={`${id}-pos-${item.serviceId}`}
                  label={itemPosReq === 'OPTIONAL' ? 'Máy POS (không bắt buộc)' : 'Máy POS *'}
                  hint={itemPosReq === 'OPTIONAL'
                    ? 'Dịch vụ này không bắt buộc máy POS. Có thể chọn "Không sử dụng máy POS" hoặc gắn thêm máy POS nếu cần.'
                    : 'Dịch vụ này yêu cầu máy POS đang bật và có quyền phục vụ tại khu vực đã chọn.'}
                >
                  <select
                    id={`${id}-pos-${item.serviceId}`}
                    value={placement.terminalId}
                    disabled={!canWrite || !placement.areaId}
                    onChange={event => setPlacement({ ...placement, terminalId: event.target.value })}
                  >
                    {itemPosReq === 'OPTIONAL'
                      ? <option value={AREA_ONLY_TERMINAL_KEY}>Không sử dụng máy POS</option>
                      : <option value="">Chọn máy POS</option>}
                    {areaPosOptions.map(row => {
                      const hardBlocked = assignmentOptionHardBlockers(row).length > 0
                      const usable = usablePlacement(details, row)
                      const suffix = hardBlocked
                        ? ' (Không khả dụng)'
                        : row.assignable
                          ? ' (Sẵn sàng)'
                          : usable
                            ? ' (Sẽ gắn khi lưu)'
                            : ' (Chưa đủ điều kiện)'
                      return (
                        <option key={placementKey(row)} value={row.terminalId ?? ''} disabled={!usable}>
                          {row.terminalName}{suffix}
                        </option>
                      )
                    })}
                  </select>
                </Field>
              </div>

              {placement.areaId && itemPosReq !== 'OPTIONAL' && !areaPosOptions.some(row => usablePlacement(details, row)) && (
                <p role="status">
                  {item.configuredPlacements?.length
                    ? 'Các máy POS đã cấu hình tại khu vực này hiện chưa đủ điều kiện bố trí cho chuyến.'
                    : 'Chưa có máy POS đủ điều kiện tại khu vực đã chọn theo cấu hình hiện hành.'}
                </p>
              )}

              {isAreaOnlyIntent && (
                <Notice title="Xác nhận bố trí theo khu vực (không dùng POS)" tone="info">
                  {selectedAreaInactive
                    ? `Hệ thống sẽ mở khu vực “${selectedAreaName}” rồi lưu bố trí dịch vụ “${item.name}” không kèm máy POS.`
                    : `Hệ thống sẽ lưu bố trí dịch vụ “${item.name}” tại khu vực “${selectedAreaName}” không kèm máy POS.`}
                </Notice>
              )}

              {option && option.blockers.length > 0 && (
                <ul>{option.blockers.map(blocker => (
                  <li key={blocker}>{assignmentOptionBlockerCopy[blocker] ?? 'Cần đối chiếu vị trí với máy chủ.'}</li>
                ))}</ul>
              )}

              {placementRevisionStale && (
                <Notice title="Phiên bản phương án đã thay đổi" tone="warning">
                  <p>Bản nháp bố trí của bạn vẫn được giữ. Đối chiếu phiên bản mới nhất trước khi lưu lại.</p>
                  <Button
                    tone="secondary"
                    size="compact"
                    autoWidth
                    disabled={!canWrite}
                    onClick={() => setPlacement({ ...placement, revision: details.request.revision })}
                  >
                    Dùng phiên bản hiện hành
                  </Button>
                </Notice>
              )}

              <div className={styles.actions}>
                <Button size="compact" autoWidth busy={busy} disabled={!canSavePlacement} onClick={savePlacement}>
                  Lưu bố trí
                </Button>
                <Button tone="secondary" size="compact" autoWidth disabled={busy} onClick={() => setPlacement(null)}>
                  Hủy
                </Button>
              </div>
            </div> : mayWrite && <Button tone="secondary" size="compact" autoWidth disabled={!canWrite || !!placement}
              onClick={() => openPlacementEditor(item)}>Bố trí dịch vụ</Button>}
          </div>
        })}
      </Panel>

      <Panel
        title="Tình trạng tài nguyên dùng chung"
        subtitle="Bằng chứng rà soát chỉ đọc — không tự động chặn xác nhận phương án tàu hoặc phê duyệt."
      >
        {resourceHealthQuery.loading && <Loading label="Đang đọc tình trạng tài nguyên dùng chung…" />}
        {resourceHealthQuery.error && (
          <Notice title="Chưa đọc được tình trạng tài nguyên dùng chung" tone="warning">
            <p>{shipV3Error(resourceHealthQuery.error)}</p>
            <Button tone="secondary" size="compact" autoWidth onClick={resourceHealthQuery.retry}>
              Tải lại tình trạng tài nguyên
            </Button>
          </Notice>
        )}
        {resourceHealthQuery.data && !resourceHealthQuery.loading && !resourceHealthQuery.error && (
          <>
            {resourceHealthQuery.data.sharedPhysicalResources.length === 0
              && resourceHealthQuery.data.historicalStaffConflicts.length === 0 ? (
              <p>Chưa ghi nhận khu vực, máy POS dùng chung hoặc nhân sự gắn nhiều dịch vụ trong phương án hiện hành.</p>
            ) : (
              <div className={styles.stack}>
                {resourceHealthQuery.data.sharedPhysicalResources.length > 0 && (
                  <div>
                    <h3>Khu vực và máy POS dùng chung ({resourceHealthQuery.data.sharedPhysicalResources.length})</h3>
                    <ul className={styles.placementList}>
                      {resourceHealthQuery.data.sharedPhysicalResources.map(res => {
                        const serviceNames = res.serviceIds.map(
                          sid => details.plannedServices.find(s => s.serviceId === sid)?.name ?? `Dịch vụ (${sid.slice(0, 8)})`,
                        )
                        const terminalNames = res.terminalIds.map(
                          tid => details.terminalOptions.find(t => t.terminalId === tid)?.name ?? `POS (${tid.slice(0, 8)})`,
                        )
                        return (
                          <li key={res.physicalResourceId}>
                            <strong>{res.areaName}</strong> · {serviceNames.length} dịch vụ ({serviceNames.join(', ')})
                            {terminalNames.length > 0 ? ` · POS dùng chung: ${terminalNames.join(', ')}` : ''}
                            {` · Nhóm sức chứa vật lý: ${res.capacityPoolCount}`}
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                )}
                {resourceHealthQuery.data.historicalStaffConflicts.length > 0 && (
                  <div>
                    <h3>Nhân sự xuất hiện ở nhiều dịch vụ ({resourceHealthQuery.data.historicalStaffConflicts.length})</h3>
                    <p>
                      Lưu ý: Dữ liệu này chỉ ghi nhận nhân sự có mặt trong nhiều dịch vụ, không chứng minh trùng khung giờ vận hành đồng thời.
                    </p>
                    <ul className={styles.placementList}>
                      {resourceHealthQuery.data.historicalStaffConflicts.map(conflict => {
                        const serviceNames = conflict.serviceIds.map(
                          sid => details.plannedServices.find(s => s.serviceId === sid)?.name ?? `Dịch vụ (${sid.slice(0, 8)})`,
                        )
                        return (
                          <li key={conflict.userId}>
                            Nhân sự <code>{conflict.userId.slice(0, 8)}</code> · {serviceNames.join(', ')}
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </Panel>

      <Panel title="Kiểm tra và xác nhận">
        <h3>Hoạt động và tour đã chuẩn bị</h3>
        {details.activities.length ? <ul>{details.activities.map(item => <li key={`${item.kind}:${item.activityId}`}>{item.name}</li>)}</ul>
          : <p>Chưa có hoạt động hoặc tour trong phương án.</p>}
        {details.activities.some(item => item.kind === 'ONBOARD') &&
          <p>Chi tiết khu vực của từng hoạt động chưa có trong dữ liệu đọc. Khi cần điều chỉnh, phối hợp với Quản lý hoạt động và dịch vụ.</p>}
        {insuranceStale ? (
          <Notice title="Bảo hiểm cơ sở cần Tài chính xác nhận lại" tone="warning">
            Chương trình chuyến đã thay đổi so với lần xác nhận bảo hiểm trước. Hãy trả hồ sơ về Tài chính để cập nhật bảo hiểm cơ sở trước khi xác nhận phương án tàu.
          </Notice>
        ) : (
          <p role="status">
            Bảo hiểm cơ sở được máy chủ kiểm tra hiệu lực theo chương trình hiện hành khi xác nhận phương án tàu (chi tiết hợp đồng bảo hiểm thuộc phạm vi xem của Tài chính / CRM / OPS).
          </p>
        )}
        <div className={styles.actions}>
          <Badge label={review.stale || details.shipPlanReady == null ? 'Chưa xác minh mức sẵn sàng' : ready ? 'Phương án sẵn sàng xác nhận' : 'Còn điều kiện vận hành cần xử lý'}
            tone={ready ? 'success' : 'warning'} />
        </div>
        {mayWrite && <div className={styles.actions}>
          <Button autoWidth disabled={!canCheck || !!areas || !!placement?.areaId || Object.values(posDraft).some(Boolean)}
            onClick={() => openDecision('SHIP_CHECKED')}>Xác nhận phương án tàu</Button>
          {details.canReturnToAsm === true && (
            <Button autoWidth tone="secondary" disabled={!canWrite} onClick={() => openDecision('SHIP_RETURN_ASM')}>Trả ASM</Button>
          )}
          <Button autoWidth tone="secondary" disabled={!canWrite} onClick={() => openDecision('SHIP_RETURN_FINANCE')}>Trả Tài chính</Button>
        </div>}
        {status === 'PENDING_SHIP_REVIEW' && !mayWrite && <p role="status">Cần xác minh phân công và phiên bản hiện hành trước khi chỉnh phương án.</p>}
      </Panel>
    </div>}
      {posDialog && details && (
        <PosMoveConfirmDialog
          dialog={posDialog}
          currentRevision={details.request.revision}
          busy={busy}
          error={posDialogError}
          onCancel={() => {
            setPosDialog(null)
            setPosDialogError('')
          }}
          onConfirm={confirmPosDialog}
        />
      )}
      {action && <Modal
        title={
          action === 'SHIP_CHECKED'
            ? 'Xác nhận phương án vận hành tàu'
            : action === 'SHIP_RETURN_ASM'
              ? 'Trả ASM rà soát chương trình'
              : 'Trả Tài chính rà soát bảo hiểm'
        }
        onClose={() => setDecision(null)}
        busy={busy}
        dirty={(action === 'SHIP_RETURN_FINANCE' || action === 'SHIP_RETURN_ASM') && !!reason.trim()}
        footer={<>
          <Button tone="secondary" disabled={busy} onClick={() => setDecision(null)} data-overlay-dismiss>Quay lại</Button>
          <Button busy={busy} disabled={!canWrite || !decisionFresh || (action === 'SHIP_CHECKED' ? !canCheck : !reason.trim())}
            onClick={() => void transition()}>Xác nhận</Button>
        </>}>
        {action === 'SHIP_CHECKED' ? (
          <p>Máy chủ sẽ kiểm tra lại phương án tàu và hiệu lực bảo hiểm cơ sở. Sau khi xác nhận, Quản lý lịch trình tiếp tục hoàn thiện hồ sơ.</p>
        ) : action === 'SHIP_RETURN_ASM' ? (
          <>
            <p><strong>Bộ phận tiếp nhận:</strong> Quản lý hoạt động và dịch vụ (ASM)</p>
            <p>Hồ sơ sẽ quay lại bước chuẩn bị chương trình để ASM rà soát dịch vụ, hoạt động và nguồn cung trước khi trình lại.</p>
            <Field label="Lý do trả ASM *" htmlFor={`${id}-return-reason`}>
              <textarea id={`${id}-return-reason`} value={reason} disabled={busy} required onChange={event => setReason(event.target.value)} />
            </Field>
          </>
        ) : (
          <>
            <p><strong>Bộ phận tiếp nhận:</strong> Tài chính</p>
            <p>Yêu cầu quay lại bước rà soát bảo hiểm. Các khu vực, POS và vị trí dịch vụ đã lưu vẫn được giữ.</p>
            <Field label="Lý do trả Tài chính *" htmlFor={`${id}-return-reason`}>
              <textarea id={`${id}-return-reason`} value={reason} disabled={busy} required onChange={event => setReason(event.target.value)} />
            </Field>
          </>
        )}
        {!decisionFresh && <Notice title="Phiên bản phương án đã thay đổi" tone="warning">Quay lại kiểm tra phương án mới trước khi xác nhận.</Notice>}
        {error && <Notice title="Chưa hoàn tất chuyển bước" tone="warning">{error}</Notice>}
      </Modal>}
  </section>
}
