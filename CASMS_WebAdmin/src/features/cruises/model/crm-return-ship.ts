import type { StaffingRequest } from '../staffing/staffing-api'

export type CrmReturnShipIntent = {
  requestId: string
  cruiseId: string
  expectedRevision: number
  comment: string
}

export const PERMITTED_CRM_RETURN_SHIP_STATUSES = new Set(['SHIP_REVIEWED', 'PLANNER_CONFIRMED'])
export const LOCKED_CRUISE_PLAN_STATUSES = new Set(['SUBMITTED', 'APPROVED'])

export function canCrmReturnShip(params: {
  request: StaffingRequest | null
  cruiseId: string
  verified: boolean
  canDispatch: boolean
  planStatus?: string | null
}): boolean {
  const { request, cruiseId, verified, canDispatch, planStatus } = params
  if (!verified || !canDispatch || !request) return false
  if (request.cruiseId !== cruiseId) return false
  if (request.workflowVersion !== 'V3') return false
  if (!PERMITTED_CRM_RETURN_SHIP_STATUSES.has(request.status)) return false
  if (planStatus && LOCKED_CRUISE_PLAN_STATUSES.has(planStatus)) return false
  return true
}

export function validateCrmReturnShipResult(
  saved: StaffingRequest,
  intent: CrmReturnShipIntent,
): { ok: true } | { ok: false; reason: string } {
  if (saved.id !== intent.requestId || saved.cruiseId !== intent.cruiseId) {
    return { ok: false, reason: 'Phản hồi máy chủ không khớp mã yêu cầu hoặc chuyến khởi hành đã gửi.' }
  }
  if (saved.workflowVersion !== 'V3') {
    return { ok: false, reason: 'Phản hồi máy chủ không thuộc quy trình chuẩn bị V3.' }
  }
  if (saved.status !== 'PENDING_SHIP_REVIEW') {
    return { ok: false, reason: 'Trạng thái phản hồi chưa chuyển về bước Quản lý tàu rà soát.' }
  }
  if (!Number.isSafeInteger(saved.revision) || saved.revision <= intent.expectedRevision) {
    return { ok: false, reason: 'Phiên bản yêu cầu sau khi trả về chưa được cập nhật đúng trên máy chủ.' }
  }
  return { ok: true }
}
