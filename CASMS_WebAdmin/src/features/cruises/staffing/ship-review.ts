import { ApiError } from '@/shared/api'
import type {
  AssignmentOption,
  AssignmentOptionBlocker,
  Placement,
  PlacementBlocker,
  ReviewDetails,
  StaffingAction,
  StaffingRequest,
  Terminal,
} from './staffing-api'

export const placementGuidance: Record<PlacementBlocker, string> = {
  SERVICE_INACTIVE: 'Quản lý hoạt động và dịch vụ cần kiểm tra trạng thái hoạt động của dịch vụ.',
  SHIP_MODEL_REQUIRED: 'Cần hoàn tất và kích hoạt mô hình 3D sẵn sàng cho tàu trước khi phân công khu vực.',
  DECK_SERVICE_REQUIRED: 'Quản lý tàu có thể mở khu vực phục vụ và chọn máy POS hợp lệ để phân công dịch vụ lên boong tương ứng.',
  AREA_SERVICE_REQUIRED: 'Quản lý tàu có thể chọn khu vực phục vụ và máy POS hợp lệ; nếu dịch vụ bị tắt tại khu vực, cần kiểm tra lại cấu hình vật lý của tàu.',
  SERVICE_AREA_POS_REQUIRED: 'Quản lý tàu cần gắn máy POS đang bật và đủ quyền dịch vụ cho khu vực phục vụ.',
  SERVICE_POS_PERMISSION_REQUIRED: 'Kiểm tra quyền dịch vụ của máy POS hoặc chính sách vận hành của dịch vụ trước khi phân công.',
  ACTIVE_AREA_POS_SELECTION_REQUIRED: 'Quản lý tàu cần mở khu vực và gắn máy POS phù hợp cho chuyến này trước khi lưu phân công dịch vụ.',
}

export const assignmentOptionBlockerCopy: Record<AssignmentOptionBlocker, string> = {
  ACTIVITY_AREA_CONFLICT: 'Khu vực này đang dùng cho hoạt động, không thể bố trí dịch vụ phục vụ.',
  SERVICE_POS_PERMISSION_REQUIRED: 'Máy POS hoặc chính sách dịch vụ chưa có quyền phục vụ dịch vụ tại khu vực này.',
  POS_AREA_LINK_DISABLED: 'Liên kết giữa máy POS và khu vực này đang bị tắt trong hồ sơ tàu.',
  AREA_SERVICE_DISABLED: 'Dịch vụ này đang bị tắt tại khu vực này trong hồ sơ tàu.',
  AREA_NOT_ACTIVE: 'Khu vực chưa được mở trong phương án tàu của chuyến này (sẽ mở khi lưu).',
  AREA_POS_NOT_SELECTED: 'Khu vực chưa gắn máy POS này cho chuyến (sẽ gắn POS trước khi lưu phân công dịch vụ).',
}

const SOFT_OPTION_BLOCKERS = new Set<AssignmentOptionBlocker>(['AREA_NOT_ACTIVE', 'AREA_POS_NOT_SELECTED'])

export function assignmentOptionHardBlockers(option: AssignmentOption): AssignmentOptionBlocker[] {
  return option.blockers.filter(blocker => !SOFT_OPTION_BLOCKERS.has(blocker))
}

export function serviceAssignmentOptions(
  _details: ReviewDetails,
  service: ReviewDetails['plannedServices'][number],
): AssignmentOption[] {
  return service.assignmentOptions ?? []
}

export const AREA_ONLY_TERMINAL_KEY = '__NO_POS__'

export type ServicePosRequirement = 'REQUIRED' | 'OPTIONAL' | 'UNKNOWN'

export type ServicePlacementStatus =
  | 'UNPLACED'
  | 'PLACED_AREA_ONLY'
  | 'PLACED_AREA_AND_POS'
  | 'NEEDS_POS'
  | 'NEEDS_REVIEW'

export const servicePlacementStatusLabel: Record<ServicePlacementStatus, string> = {
  UNPLACED: 'Chưa bố trí',
  PLACED_AREA_ONLY: 'Đã bố trí khu vực',
  PLACED_AREA_AND_POS: 'Đã bố trí khu vực và POS',
  NEEDS_POS: 'Cần bổ sung máy POS',
  NEEDS_REVIEW: 'Cần kiểm tra lại vị trí',
}

export function resolveServicePosRequirement(
  request: Pick<StaffingRequest, 'hrBeforeShip'>,
  service: Pick<ReviewDetails['plannedServices'][number], 'canBuyOnboard' | 'requiresPos'>,
): ServicePosRequirement {
  if (!request.hrBeforeShip) return 'REQUIRED'
  if (typeof service.requiresPos === 'boolean') return service.requiresPos ? 'REQUIRED' : 'OPTIONAL'
  if (typeof service.canBuyOnboard === 'boolean') return service.canBuyOnboard ? 'REQUIRED' : 'OPTIONAL'
  return 'UNKNOWN'
}

export type PosMoveRequirement =
  | { kind: 'NO_MOVE'; terminal: Terminal }
  | {
    kind: 'MOVE_REQUIRED'
    terminal: Terminal
    sourceAreaId: string
    sourceAreaName: string
    sourceDeckName: string | null
    targetAreaId: string
    targetAreaName: string
    targetDeckName: string | null
    affectedServices: { serviceId: string; name: string }[]
  }
  | { kind: 'UNVERIFIED'; terminal: null }

export function resolveAuthoritativeTerminal(details: ReviewDetails, terminalId: string): Terminal | null {
  return details.terminalOptions.find(item => item.terminalId === terminalId) ?? null
}

export function hasAuthoritativeTerminalMetadata(terminal: Terminal | null): terminal is Terminal {
  if (!terminal) return false
  return terminal.placementStatus === 'ASSIGNED'
    || terminal.placementStatus === 'UNASSIGNED'
    || terminal.areaId !== undefined
}

export function resolveAreaDisplay(
  details: ReviewDetails,
  areaId: string,
): { areaName: string; deckName: string | null } {
  const area = details.areas.find(item => item.areaId === areaId)
  const termMatch = details.terminalOptions.find(item => item.areaId === areaId && item.areaName)
  let optionDeck: string | null = null
  let optionArea: string | null = null
  for (const svc of details.plannedServices) {
    const opt = svc.assignmentOptions?.find(item => item.areaId === areaId)
    if (opt) {
      optionDeck = opt.deckName
      optionArea = opt.areaName
      break
    }
  }
  return {
    areaName: area?.name ?? termMatch?.areaName ?? optionArea ?? 'Khu vực phục vụ',
    deckName: termMatch?.deckName ?? optionDeck ?? null,
  }
}

export function affectedServicesForAreaPos(
  details: ReviewDetails,
  areaId: string,
  terminalId: string,
): { serviceId: string; name: string }[] {
  return details.plannedServices
    .filter(svc => svc.placements.some(pair => pair.areaId === areaId && pair.terminalId === terminalId))
    .map(svc => ({ serviceId: svc.serviceId, name: svc.name }))
}

export function detectPosMoveRequirement(
  details: ReviewDetails,
  terminalId: string,
  targetAreaId: string,
): PosMoveRequirement {
  const terminal = resolveAuthoritativeTerminal(details, terminalId)
  if (!hasAuthoritativeTerminalMetadata(terminal)) {
    return { kind: 'UNVERIFIED', terminal: null }
  }
  const sourceAreaId = terminal.areaId ?? null
  if (!sourceAreaId || sourceAreaId === targetAreaId) {
    return { kind: 'NO_MOVE', terminal }
  }
  const sourceDisplay = resolveAreaDisplay(details, sourceAreaId)
  const targetDisplay = resolveAreaDisplay(details, targetAreaId)
  return {
    kind: 'MOVE_REQUIRED',
    terminal,
    sourceAreaId,
    sourceAreaName: terminal.areaName ?? sourceDisplay.areaName,
    sourceDeckName: terminal.deckName ?? sourceDisplay.deckName,
    targetAreaId,
    targetAreaName: targetDisplay.areaName,
    targetDeckName: targetDisplay.deckName,
    affectedServices: affectedServicesForAreaPos(details, sourceAreaId, terminalId),
  }
}

export function extractMoveRequiredCurrentAreaId(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.code !== 'POS_MOVE_CONFIRMATION_REQUIRED') return null
  const details = error.details
  if (!details || typeof details !== 'object') return null
  const candidate = (details as { currentAreaId?: unknown }).currentAreaId
  return typeof candidate === 'string' && candidate.trim().length > 0 ? candidate.trim() : null
}

export function shipReviewReady(details: ReviewDetails) {
  return details.request.workflowVersion !== 'V2' || details.shipPlanReady === true
}

export function placementKey(placement: Placement) {
  return `${placement.areaId}:${placement.terminalId ?? AREA_ONLY_TERMINAL_KEY}`
}

export function servicePlacementChoices(details: ReviewDetails, service: ReviewDetails['plannedServices'][number]) {
  const usesShipPlan = details.request.workflowVersion === 'V2' || details.request.workflowVersion === 'V3'
  const posRequirement = resolveServicePosRequirement(details.request, service)
  const selectedIds = details.request.activeAreaIds ?? []
  const areaOnlyChoices: Placement[] = usesShipPlan && details.request.hrBeforeShip === true && posRequirement === 'OPTIONAL'
    ? details.areas
      .filter(area => selectedIds.includes(area.areaId)
        && (service.eligibleAreaIds.length === 0 || service.eligibleAreaIds.includes(area.areaId)))
      .map(area => ({ areaId: area.areaId, terminalId: null }))
    : []

  if (usesShipPlan) {
    const assignableFromOptions = (service.assignmentOptions ?? [])
      .filter(option => option.assignable)
      .map(option => ({ areaId: option.areaId, terminalId: option.terminalId }))
    const combined = [...(service.eligiblePlacements ?? []), ...assignableFromOptions, ...areaOnlyChoices]
    const seen = new Set<string>()
    return combined.filter(item => {
      const key = placementKey(item)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }
  return details.areas.flatMap(area => service.eligibleAreaIds.includes(area.areaId)
    ? area.terminals.slice(0, 1).map(terminal => ({ areaId: area.areaId, terminalId: terminal.terminalId }))
    : [])
}

export function findVerifiedServicePlacement(
  details: ReviewDetails,
  service: ReviewDetails['plannedServices'][number],
): {
  placement: Placement
  deckName: string | null
  areaName: string
  terminalName: string | null
} | null {
  const usesShipPlan = details.request.workflowVersion === 'V2' || details.request.workflowVersion === 'V3'
  const posRequirement = resolveServicePosRequirement(details.request, service)
  const candidates = servicePlacementChoices(details, service)
  const selectedIds = details.request.activeAreaIds ?? []
  const activeAreas = usesShipPlan
    ? details.areas.filter(area => selectedIds.includes(area.areaId))
    : details.areas
  const matched = service.placements.find(item => {
    if (item.terminalId === null) {
      if (!usesShipPlan || details.request.hrBeforeShip !== true || posRequirement === 'REQUIRED') return false
      const areaIsActive = activeAreas.some(area => area.areaId === item.areaId)
      const areaIsEligible = service.eligibleAreaIds.length === 0 || service.eligibleAreaIds.includes(item.areaId)
      return areaIsActive && areaIsEligible
    }
    return usesShipPlan
      ? candidates.some(candidate => placementKey(candidate) === placementKey(item))
      : activeAreas.some(area => area.areaId === item.areaId)
  })
  if (!matched) return null
  const option = (service.assignmentOptions ?? []).find(
    o => o.areaId === matched.areaId && o.terminalId === matched.terminalId,
  ) ?? (matched.terminalId === null
    ? (service.assignmentOptions ?? []).find(o => o.areaId === matched.areaId)
    : undefined)
  const area = details.areas.find(a => a.areaId === matched.areaId)
  if (matched.terminalId === null) {
    return {
      placement: matched,
      deckName: option?.deckName ?? null,
      areaName: option?.areaName ?? area?.name ?? 'Khu vực phục vụ',
      terminalName: null,
    }
  }
  const terminal = area?.terminals.find(t => t.terminalId === matched.terminalId)
    ?? area?.eligibleTerminals.find(t => t.terminalId === matched.terminalId)
    ?? details.terminalOptions.find(t => t.terminalId === matched.terminalId)
  return {
    placement: matched,
    deckName: option?.deckName ?? null,
    areaName: option?.areaName ?? area?.name ?? 'Khu vực phục vụ',
    terminalName: option?.terminalName ?? terminal?.name ?? 'Máy POS',
  }
}

export function deriveServicePlacementStatus(
  details: ReviewDetails,
  service: ReviewDetails['plannedServices'][number],
): ServicePlacementStatus {
  if (service.placements.length === 0) return 'UNPLACED'
  const posRequirement = resolveServicePosRequirement(details.request, service)
  const verified = findVerifiedServicePlacement(details, service)
  if (verified) {
    if (verified.placement.terminalId !== null) return 'PLACED_AREA_AND_POS'
    return posRequirement === 'REQUIRED' ? 'NEEDS_POS' : 'PLACED_AREA_ONLY'
  }
  if (service.placements.some(pair => pair.terminalId === null) && posRequirement === 'REQUIRED') {
    return 'NEEDS_POS'
  }
  return 'NEEDS_REVIEW'
}

export function resetImpactCopy(request: StaffingRequest, action: 'save' | StaffingAction) {
  const impact = request.planResetImpact
  if (request.workflowVersion !== 'V2' || !impact) return ''
  const replacesNeeds = action === 'save' && impact.needsToReplaceOnSave > 0
  const clearsAssignments = impact.assignmentsToClear > 0
    && ['save', 'SHIP_RETURN_ASM', 'HR_RETURN_SHIP', 'CRM_RETURN_SHIP'].includes(action)
  return [
    replacesNeeds ? `Phương án mới sẽ thay thế ${impact.needsToReplaceOnSave} nhu cầu nhân sự hiện tại.` : '',
    clearsAssignments ? `Thao tác sẽ gỡ ${impact.assignmentsToClear} phân công theo nhu cầu.` : '',
  ].filter(Boolean).join(' ')
}

export function requiresReviewReload(code?: string) {
  return code === 'STAFFING_REVISION_CONFLICT'
    || code === 'STALE_REVISION'
    || code === 'STAFFING_SHIP_REVIEW_STALE'
    || code === 'STAFFING_SERVICE_POS_PERMISSION_REQUIRED'
    || code === 'STAFFING_POS_PLACEMENT_OUT_OF_SCOPE'
    || code === 'STAFFING_SERVICE_PLACEMENT_OUT_OF_SCOPE'
    || code === 'POS_MOVE_STALE'
}

export type ShipReviewSummary = {
  ready: boolean
  shipAssigned: boolean
  shipModelReady: boolean
  activeAreaCount: number
  posCoveredAreas: number
  reusablePosAreas: number
  missingPosAreas: number
  totalServices: number
  placedServices: number
  missingServices: number
  pendingProposals: number
  blockers: string[]
}

export function buildShipReviewSummary(details: ReviewDetails): ShipReviewSummary {
  const usesShipPlan = details.request.workflowVersion === 'V2' || details.request.workflowVersion === 'V3'
  const selectedIds = details.request.activeAreaIds ?? []
  const activeAreas = usesShipPlan
    ? details.areas.filter(area => selectedIds.includes(area.areaId))
    : details.areas
  const posCoveredAreas = activeAreas.filter(area => area.terminals.length > 0).length
  const reusablePosAreas = activeAreas.filter(area => area.eligibleTerminals.length > 0).length
  const missingPosAreas = details.request.hrBeforeShip === true
    ? 0
    : Math.max(0, activeAreas.length - posCoveredAreas)

  const totalServices = details.plannedServices.length
  const placedServices = details.plannedServices.filter(service => findVerifiedServicePlacement(details, service) !== null).length
  const missingServices = Math.max(0, totalServices - placedServices)
  const pendingProposals = details.plannedServices.filter(service => service.proposal?.status === 'PENDING').length

  const shipAssigned = Boolean(details.ship)
  const shipModelReady = Boolean(details.ship?.modelId)
  const ready = shipReviewReady(details)

  const blockers: string[] = []
  if (!shipAssigned) {
    blockers.push('nhờ Quản lý lịch trình gán tàu cho chuyến')
  } else if (!shipModelReady) {
    blockers.push('hoàn tất mô hình 3D sẵn sàng cho tàu')
  }
  if (missingPosAreas > 0) {
    blockers.push(`gắn máy POS hợp lệ cho ${missingPosAreas} khu vực mở còn thiếu`)
  }
  if (missingServices > 0) {
    blockers.push(`bố trí khu vực và POS cho ${missingServices} dịch vụ trên tàu còn thiếu`)
  }

  return {
    ready,
    shipAssigned,
    shipModelReady,
    activeAreaCount: activeAreas.length,
    posCoveredAreas,
    reusablePosAreas,
    missingPosAreas,
    totalServices,
    placedServices,
    missingServices,
    pendingProposals,
    blockers,
  }
}

export type PaginationSlice<T> = {
  page: number
  totalPages: number
  totalItems: number
  startIndex: number
  endIndex: number
  items: T[]
}

export function paginateSlice<T>(items: readonly T[], requestedPage: number, pageSize: number): PaginationSlice<T> {
  const safeSize = Math.max(1, pageSize)
  const totalItems = items.length
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize))
  const page = Math.min(Math.max(1, requestedPage), totalPages)
  const startIndex = (page - 1) * safeSize
  const slice = items.slice(startIndex, startIndex + safeSize)
  const endIndex = totalItems === 0 ? 0 : startIndex + slice.length
  return {
    page,
    totalPages,
    totalItems,
    startIndex: totalItems === 0 ? 0 : startIndex + 1,
    endIndex,
    items: slice,
  }
}
