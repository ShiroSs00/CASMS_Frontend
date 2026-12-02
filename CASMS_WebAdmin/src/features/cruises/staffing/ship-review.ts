import type { Placement, PlacementBlocker, ReviewDetails, StaffingAction, StaffingRequest } from './staffing-api'

export const placementGuidance: Record<PlacementBlocker, string> = {
  SERVICE_INACTIVE: 'Quản lý hoạt động và dịch vụ cần kiểm tra trạng thái hoạt động của dịch vụ.',
  SHIP_MODEL_REQUIRED: 'Quản trị hệ thống cần nhập và kích hoạt mô hình 3D cho tàu trước khi lập phương án khu vực.',
  DECK_SERVICE_REQUIRED: 'Quản lý tàu hoặc Quản trị hệ thống cần gán dịch vụ cho boong phù hợp trong hồ sơ tàu.',
  AREA_SERVICE_REQUIRED: 'Quản trị hệ thống cần gắn dịch vụ vào khu vực phục vụ trong mô hình 3D của tàu.',
  SERVICE_AREA_POS_REQUIRED: 'Quản trị hệ thống cần đăng ký và liên kết máy POS đang hoạt động cho khu vực phục vụ.',
  SERVICE_POS_PERMISSION_REQUIRED: 'Quản lý hoạt động và dịch vụ cần kiểm tra thao tác cho phép của dịch vụ; Quản trị hệ thống đối chiếu giới hạn khu vực và POS.',
  ACTIVE_AREA_POS_SELECTION_REQUIRED: 'Quản lý tàu cần mở khu vực và chọn đúng máy POS đã cấu hình cho dịch vụ.',
}

export function shipReviewReady(details: ReviewDetails) {
  return details.request.workflowVersion !== 'V2' || details.shipPlanReady === true
}

export function placementKey(placement: Placement) {
  return `${placement.areaId}:${placement.terminalId}`
}

export function servicePlacementChoices(details: ReviewDetails, service: ReviewDetails['plannedServices'][number]) {
  if (details.request.workflowVersion === 'V2') return service.eligiblePlacements ?? []
  return details.areas.flatMap(area => service.eligibleAreaIds.includes(area.areaId)
    ? area.terminals.slice(0, 1).map(terminal => ({ areaId: area.areaId, terminalId: terminal.terminalId }))
    : [])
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
  return code === 'STAFFING_REVISION_CONFLICT' || code === 'STAFFING_SHIP_REVIEW_STALE'
    || code === 'STAFFING_SERVICE_POS_PERMISSION_REQUIRED' || code === 'STAFFING_POS_PLACEMENT_OUT_OF_SCOPE'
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
  const isV2 = details.request.workflowVersion === 'V2'
  const selectedIds = details.request.activeAreaIds ?? []
  const activeAreas = isV2
    ? details.areas.filter(area => selectedIds.includes(area.areaId))
    : details.areas
  const posCoveredAreas = activeAreas.filter(area => area.terminals.length > 0).length
  const reusablePosAreas = activeAreas.filter(area => area.eligibleTerminals.length > 0).length
  const missingPosAreas = Math.max(0, activeAreas.length - posCoveredAreas)

  const totalServices = details.plannedServices.length
  const placedServices = details.plannedServices.filter(service => {
    if (isV2) {
      const choices = servicePlacementChoices(details, service)
      return service.placements.some(placement =>
        choices.some(choice => placementKey(choice) === placementKey(placement)),
      )
    }
    return service.placements.some(placement =>
      activeAreas.some(area => area.areaId === placement.areaId),
    )
  }).length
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
