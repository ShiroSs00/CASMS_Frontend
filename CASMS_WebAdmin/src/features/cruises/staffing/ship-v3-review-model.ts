import { ApiError } from '@/shared/api'
import {
  assignmentOptionHardBlockers,
  hasAuthoritativeTerminalMetadata,
  placementKey,
  resolveAuthoritativeTerminal,
  resolveServicePosRequirement,
} from './ship-review'
import {
  staffingApi,
  staffingError,
  type AssignmentOption,
  type Placement,
  type ReviewDetails,
  type StaffingRequest,
  type Terminal,
} from './staffing-api'

export type ShipV3Action = 'SHIP_CHECKED' | 'SHIP_RETURN_FINANCE' | 'SHIP_RETURN_ASM'
export type PlanReadback = { before: StaffingRequest; label: string; match: (details: ReviewDetails) => boolean }
export type ShipV3ReconcileOutcome = 'APPLIED' | 'STILL_ORIGINAL' | 'CONFLICT' | 'STAGE_CHANGED' | 'UNVERIFIED'

export function verifyReviewScope(value: ReviewDetails, request: StaffingRequest) {
  const current = value.request
  if (current.cruiseId !== request.cruiseId || current.id !== request.id || current.workflowVersion !== 'V3' ||
      !Array.isArray(current.activeAreaIds) || !current.activeAreaIds.every(id => typeof id === 'string' && !!id) ||
      new Set(current.activeAreaIds).size !== current.activeAreaIds.length ||
      !Array.isArray(value.areas) || value.areas.some(area => !area?.areaId || typeof area.name !== 'string' ||
        !Array.isArray(area.terminals) || !Array.isArray(area.eligibleTerminals)) ||
      !Array.isArray(value.terminalOptions) || !Array.isArray(value.activities) || current.revision < request.revision) {
    throw new ApiError('Chưa xác minh được dữ liệu phương án của chuyến.', 502)
  }
  return value
}

export async function readV3Review(request: StaffingRequest, signal?: AbortSignal) {
  return verifyReviewScope(await staffingApi.reviewDetails(request.id, signal), request)
}

export function sameAreas(details: ReviewDetails, ids: readonly string[]) {
  const actual = details.request.activeAreaIds
  return actual?.length === ids.length && ids.every(id => actual.includes(id))
}

export function placedPos(details: ReviewDetails, areaId: string, terminalId: string) {
  return details.request.activeAreaIds?.includes(areaId) === true &&
    details.areas.find(area => area.areaId === areaId)?.terminals.some(terminal => terminal.terminalId === terminalId) === true
}

export function movedPos(
  details: ReviewDetails,
  before: StaffingRequest,
  targetAreaId: string,
  terminalId: string,
  previousAreaId: string | null,
) {
  if (details.request.id !== before.id || details.request.cruiseId !== before.cruiseId) return false
  if (!placedPos(details, targetAreaId, terminalId)) return false
  if (previousAreaId && previousAreaId !== targetAreaId) {
    const oldArea = details.areas.find(area => area.areaId === previousAreaId)
    if (oldArea?.terminals.some(terminal => terminal.terminalId === terminalId)) return false
  }
  const physical = resolveAuthoritativeTerminal(details, terminalId)
  if (!hasAuthoritativeTerminalMetadata(physical)) return false
  return physical.areaId === targetAreaId && physical.enabled !== false
}

export function detachedPos(
  details: ReviewDetails,
  before: StaffingRequest,
  areaId: string,
  terminalId: string,
) {
  if (details.request.id !== before.id || details.request.cruiseId !== before.cruiseId) return false
  const area = details.areas.find(item => item.areaId === areaId)
  if (!area) return false
  if (area.terminals.some(terminal => terminal.terminalId === terminalId)) return false
  const physical = resolveAuthoritativeTerminal(details, terminalId)
  if (!hasAuthoritativeTerminalMetadata(physical)) return false
  return (physical.areaId === null || physical.areaId === undefined) && physical.placementStatus !== 'ASSIGNED'
}

export type EnrichedTerminalOption = {
  terminalId: string
  name: string
  code: string | null
  enabled: boolean | null
  physicalAreaId: string | null | undefined
  physicalAreaName: string | null
  physicalDeckName: string | null
  placementStatus: string | null
  category: 'CURRENT_AREA' | 'UNASSIGNED' | 'OTHER_AREA' | 'DISABLED'
  selectable: boolean
  label: string
}

export function classifySelectableAreaTerminals(
  details: ReviewDetails,
  area: ReviewDetails['areas'][number],
): EnrichedTerminalOption[] {
  const attachedIds = new Set(area.terminals.map(t => t.terminalId))
  return area.eligibleTerminals.map(partial => {
    const full: Terminal | null = resolveAuthoritativeTerminal(details, partial.terminalId)
    const code = full?.code ?? partial.code ?? null
    const enabled = full?.enabled ?? partial.enabled ?? null
    const physicalAreaId = full ? (full.areaId ?? null) : undefined
    const physicalAreaName = full?.areaName ?? null
    const physicalDeckName = full?.deckName ?? null
    const placementStatus = full?.placementStatus ?? null
    const baseName = code ? `${partial.name} (${code})` : partial.name

    if (enabled === false) {
      return {
        terminalId: partial.terminalId,
        name: partial.name,
        code,
        enabled: false,
        physicalAreaId,
        physicalAreaName,
        physicalDeckName,
        placementStatus,
        category: 'DISABLED',
        selectable: false,
        label: `${baseName} · Đang tắt`,
      }
    }
    if (attachedIds.has(partial.terminalId) || physicalAreaId === area.areaId) {
      return {
        terminalId: partial.terminalId,
        name: partial.name,
        code,
        enabled,
        physicalAreaId,
        physicalAreaName,
        physicalDeckName,
        placementStatus,
        category: 'CURRENT_AREA',
        selectable: true,
        label: `${baseName} · Đang gắn tại khu vực này`,
      }
    }
    if (physicalAreaId && physicalAreaId !== area.areaId) {
      const loc = [physicalAreaName ?? 'khu vực khác', physicalDeckName].filter(Boolean).join(' – ')
      return {
        terminalId: partial.terminalId,
        name: partial.name,
        code,
        enabled,
        physicalAreaId,
        physicalAreaName,
        physicalDeckName,
        placementStatus,
        category: 'OTHER_AREA',
        selectable: true,
        label: `${baseName} · Đang ở ${loc} (Cần xác nhận di chuyển)`,
      }
    }
    return {
      terminalId: partial.terminalId,
      name: partial.name,
      code,
      enabled,
      physicalAreaId,
      physicalAreaName,
      physicalDeckName,
      placementStatus,
      category: 'UNASSIGNED',
      selectable: true,
      label: `${baseName} · Chưa gắn khu vực`,
    }
  })
}

export function placedService(
  details: ReviewDetails,
  serviceId: string,
  target: Placement,
  supplyAssignmentId?: string | null,
) {
  const service = details.plannedServices.find(item => item.serviceId === serviceId)
  if (!service) return false
  if (supplyAssignmentId) {
    const assignment = service.supplyAssignments?.find(a => a.supplyAssignmentId === supplyAssignmentId)
    if (!assignment) return false
    return assignment.effectiveAreaId === target.areaId
      && assignment.effectiveTerminalId === target.terminalId
      && assignment.placementValid
  }
  const pair = placementKey(target)
  if (target.terminalId === null) {
    if (details.request.hrBeforeShip !== true) return false
    if (resolveServicePosRequirement(details.request, service) === 'REQUIRED') return false
    const areaIsActive = details.request.activeAreaIds?.includes(target.areaId) === true
    const areaIsEligible = service.eligibleAreaIds.length === 0 || service.eligibleAreaIds.includes(target.areaId)
    return areaIsActive
      && areaIsEligible
      && service.placements.some(item => placementKey(item) === pair)
  }
  return placedPos(details, target.areaId, target.terminalId)
    && service.placements.some(item => placementKey(item) === pair)
    && (service.eligiblePlacements === undefined || service.eligiblePlacements.some(item => placementKey(item) === pair))
}

export function nextPlacementOption(details: ReviewDetails, serviceId: string, key: string) {
  return details.plannedServices.find(service => service.serviceId === serviceId)?.assignmentOptions?.find(option => placementKey(option) === key)
}

export function usablePlacement(details: ReviewDetails, option: AssignmentOption) {
  const area = details.areas.find(row => row.areaId === option.areaId)
  if (!area || assignmentOptionHardBlockers(option).length > 0) return false
  if (option.terminalId === null) {
    return details.request.hrBeforeShip === true
      && (option.availableActions.includes('OPEN_AREA') || (option.availableActions.includes('ASSIGN_SERVICE') && option.assignable))
  }
  return option.availableActions.length === 1 &&
    (option.availableActions.includes('OPEN_AREA')
      || option.availableActions.includes('ASSIGN_AREA_POS') && area.eligibleTerminals.some(pos => pos.terminalId === option.terminalId)
      || option.availableActions.includes('ASSIGN_SERVICE') && option.assignable)
}

export type DeckAreaGroup = {
  deckId: string
  deckName: string
  areas: { areaId: string; areaName: string; active: boolean }[]
}

export function groupPlacementAreasByDeck(
  details: ReviewDetails,
  service: ReviewDetails['plannedServices'][number],
): DeckAreaGroup[] {
  const activeSet = new Set(details.request.activeAreaIds ?? [])
  const deckByArea = new Map<string, { deckId: string; deckName: string; areaName: string }>()
  for (const opt of service.assignmentOptions ?? []) {
    if (!deckByArea.has(opt.areaId)) {
      deckByArea.set(opt.areaId, { deckId: opt.deckId, deckName: opt.deckName, areaName: opt.areaName })
    }
  }
  const groups = new Map<string, DeckAreaGroup>()
  const addArea = (areaId: string, areaName: string) => {
    const meta = deckByArea.get(areaId)
    const deckId = meta?.deckId ?? '__UNGROUPED__'
    const deckName = meta?.deckName ?? 'Khu vực phục vụ trên tàu'
    const existing = groups.get(deckId) ?? { deckId, deckName, areas: [] }
    if (!existing.areas.some(a => a.areaId === areaId)) {
      existing.areas.push({ areaId, areaName: meta?.areaName ?? areaName, active: activeSet.has(areaId) })
    }
    groups.set(deckId, existing)
  }

  for (const area of details.areas) {
    if (service.eligibleAreaIds.length === 0 || service.eligibleAreaIds.includes(area.areaId) || deckByArea.has(area.areaId)) {
      addArea(area.areaId, area.name)
    }
  }
  return [...groups.values()]
}

export function expectedStatusForShipV3Action(action: ShipV3Action): string {
  if (action === 'SHIP_CHECKED') return 'SHIP_REVIEWED'
  if (action === 'SHIP_RETURN_ASM') return 'PENDING_ASM'
  return 'PENDING_FINANCE'
}

export function matchesV3Transition(value: StaffingRequest, before: StaffingRequest, action: ShipV3Action) {
  return value.id === before.id && value.cruiseId === before.cruiseId && value.workflowVersion === 'V3' &&
    value.revision === before.revision + 1 && value.status === expectedStatusForShipV3Action(action)
}

/**
 * Reconciles an uncertain V3 Ship Manager transition (SHIP_CHECKED / SHIP_RETURN_FINANCE / SHIP_RETURN_ASM).
 * Never releases write lock on STILL_ORIGINAL or UNVERIFIED.
 */
export function reconcileV3TransitionOutcome(
  before: StaffingRequest,
  latest: StaffingRequest | null | undefined,
  action: ShipV3Action,
): ShipV3ReconcileOutcome {
  if (!latest || latest.workflowVersion !== 'V3' || latest.cruiseId !== before.cruiseId || latest.id !== before.id || latest.revision < before.revision) {
    return 'UNVERIFIED'
  }
  if (matchesV3Transition(latest, before, action)) return 'APPLIED'
  if (latest.revision === before.revision && latest.status === before.status) return 'STILL_ORIGINAL'
  if (latest.status !== 'PENDING_SHIP_REVIEW') return 'STAGE_CHANGED'
  return 'CONFLICT'
}

/**
 * Reconciles an uncertain V3 Ship Manager plan/area/POS/placement mutation.
 * Never releases write lock on STILL_ORIGINAL or CONFLICT while still in PENDING_SHIP_REVIEW.
 */
export function reconcileV3PlanOutcome(
  checkpoint: PlanReadback,
  latest: ReviewDetails | null | undefined,
): ShipV3ReconcileOutcome {
  if (!latest || latest.request.id !== checkpoint.before.id || latest.request.cruiseId !== checkpoint.before.cruiseId) {
    return 'UNVERIFIED'
  }
  if (latest.request.revision > checkpoint.before.revision && checkpoint.match(latest)) return 'APPLIED'
  if (latest.request.status !== 'PENDING_SHIP_REVIEW') return 'STAGE_CHANGED'
  if (latest.request.revision === checkpoint.before.revision) return 'STILL_ORIGINAL'
  return 'CONFLICT'
}

export function shipV3Error(cause: unknown) {
  if (cause instanceof ApiError) {
    const messages: Record<string, string> = {
      INSURANCE_PROGRAM_STALE: 'Chương trình đã thay đổi. Trả Tài chính để xác nhận lại bảo hiểm.',
      STAFFING_SHIP_PLAN_INCOMPLETE: 'Máy chủ chưa xác nhận phương án sẵn sàng. Kiểm tra kỹ thuật, khu vực hoạt động và bố trí dịch vụ.',
      STAFFING_SHIP_PLAN_NEEDS_NOT_EDITABLE: 'Phương án tàu V3 chỉ nhận danh sách khu vực phục vụ.',
      STAFFING_READ_FORBIDDEN: 'Phương án hiện không thuộc phạm vi được đọc. Tải lại hàng chờ để kiểm tra.',
      STAFFING_SHIP_SCOPE_FORBIDDEN: 'Bạn không được phân công làm Quản lý tàu cho chuyến này.',
      STAFFING_AREA_OUT_OF_SCOPE: 'Có khu vực nằm ngoài mô hình hiện hành. Tải lại danh sách khu vực đủ điều kiện.',
      STAFFING_V3_TRANSITION_UNAVAILABLE: 'Quy trình V3 không hỗ trợ thao tác này.',
      STAFFING_RETURN_REASON_REQUIRED: 'Vui lòng nhập lý do trả hồ sơ để bộ phận liên quan biết nội dung cần rà soát.',
      STAFFING_AREA_POS_REQUIRED: 'Dịch vụ hoặc khu vực này bắt buộc phải gắn máy POS hợp lệ trước khi lưu bố trí.',
      STAFFING_SERVICE_PLACEMENT_OUT_OF_SCOPE: 'Dịch vụ không còn thuộc phạm vi chương trình trên tàu hoặc đã ngừng hoạt động. Tải lại phương án để kiểm tra.',
      STALE_REVISION: 'Phương án đã được cập nhật ở phiên bản mới hơn. Tải lại để đối chiếu trước khi lưu.',
      POS_MOVE_CONFIRMATION_REQUIRED: 'Máy POS đang được gắn ở khu vực khác. Cần xác nhận di chuyển máy POS trước khi lưu.',
      POS_MOVE_STALE: 'Vị trí hiện tại của máy POS đã thay đổi. Tải lại phương án và xác nhận lại trước khi di chuyển.',
      POS_MOVE_CRUISE_CONFLICT: 'Máy POS đang được sử dụng cho chuyến khác hoặc phương án đã duyệt nên chưa thể di chuyển.',
      POS_TERMINAL_DISABLED: 'Máy POS đang bị tắt trong hồ sơ tàu và không thể sử dụng cho khu vực này.',
    }
    return messages[cause.code ?? ''] ?? staffingError(cause)
  }
  return staffingError(cause)
}
