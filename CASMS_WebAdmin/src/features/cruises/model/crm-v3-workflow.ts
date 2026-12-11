export const crmV3Stages = [
  ['PENDING_ASM', 'Quản lý dịch vụ chuẩn bị chương trình', 'Chờ Quản lý hoạt động và dịch vụ chuẩn bị'],
  ['PENDING_FINANCE', 'Tài chính xác nhận bảo hiểm', 'Chờ Tài chính xác nhận bảo hiểm'],
  ['PENDING_SHIP_REVIEW', 'Quản lý tàu kiểm tra phương án tàu', 'Chờ Quản lý tàu kiểm tra phương án'],
  ['SHIP_REVIEWED', 'Phân công nội bộ và hoàn thiện hồ sơ', 'Đã rà soát tàu · Phân công nội bộ và hoàn thiện hồ sơ'],
  ['PLANNER_CONFIRMED', 'Quản lý vận hành xét duyệt', 'Đã trình hồ sơ · Chờ Quản lý vận hành xét duyệt'],
] as const

export function crmV3StatusLabel(status: string) {
  return crmV3Stages.find(([value]) => value === status)?.[2] ?? ({
    OPS_APPROVED: 'Hồ sơ chuyến đã được phê duyệt',
    RETURNED: 'Yêu cầu chuẩn bị đã được trả lại',
    CANCELLED: 'Yêu cầu chuẩn bị đã bị hủy',
  } as Record<string, string>)[status] ?? 'Chưa xác minh trạng thái chuẩn bị'
}

export type V3ManagerRole = 'FINANCE_OFFICER' | 'SHIP_MANAGER' | 'OPERATIONS_MANAGER'

export type V3ManagerDraft = {
  financeOfficerId: string
  shipManagerId: string
  operationsManagerId: string
}

export type V3ManagerValidation = {
  valid: boolean
  code?: 'STAFFING_ASSIGNED_MANAGER_REQUIRED'
  reason?: string
}

export function validateV3ManagerSelection(draft: Partial<V3ManagerDraft> | null | undefined): V3ManagerValidation {
  const finance = draft?.financeOfficerId?.trim() ?? ''
  const ship = draft?.shipManagerId?.trim() ?? ''
  const ops = draft?.operationsManagerId?.trim() ?? ''
  if (!finance) {
    return { valid: false, code: 'STAFFING_ASSIGNED_MANAGER_REQUIRED', reason: 'Chưa chọn người phụ trách Tài chính.' }
  }
  if (!ship) {
    return { valid: false, code: 'STAFFING_ASSIGNED_MANAGER_REQUIRED', reason: 'Chưa chọn Quản lý tàu.' }
  }
  if (!ops) {
    return { valid: false, code: 'STAFFING_ASSIGNED_MANAGER_REQUIRED', reason: 'Chưa chọn Quản lý vận hành.' }
  }
  if (new Set([finance, ship, ops]).size !== 3) {
    return {
      valid: false,
      code: 'STAFFING_ASSIGNED_MANAGER_REQUIRED',
      reason: 'Ba vị trí Tài chính, Quản lý tàu và Quản lý vận hành phải do ba người khác nhau phụ trách.',
    }
  }
  return { valid: true }
}

export type V3DispatchEligibilityInput = {
  canDispatch: boolean
  sourceReady: boolean
  hasOperatingBudget: boolean
  hasOpenRequest: boolean
  cruiseStatusValid: boolean
  candidateSourceAvailable: boolean
  candidateSourceStale: boolean
  assignedManagersVerifiedByServer: boolean
  managers?: Partial<V3ManagerDraft> | null
  mutationPending: boolean
}

export function evaluateV3DispatchEligibility(input: V3DispatchEligibilityInput): {
  eligible: boolean
  reason?: string
} {
  if (!input.canDispatch) return { eligible: false, reason: 'Bạn không có quyền gửi yêu cầu chuẩn bị cho chuyến này.' }
  if (input.mutationPending) return { eligible: false, reason: 'Đang xử lý yêu cầu trước đó; cần đối chiếu trạng thái trước khi gửi lại.' }
  if (!input.sourceReady) return { eligible: false, reason: 'Chưa xác minh được dữ liệu chuẩn bị hiện hành của chuyến.' }
  if (!input.cruiseStatusValid) return { eligible: false, reason: 'Trạng thái chuyến hiện tại không cho phép khởi tạo yêu cầu chuẩn bị chuyến.' }
  if (!input.hasOperatingBudget) return { eligible: false, reason: 'Cần lưu ngân sách vận hành dự kiến trước khi gửi yêu cầu chuẩn bị.' }
  if (input.hasOpenRequest) return { eligible: false, reason: 'Chuyến đã có yêu cầu chuẩn bị đang hiệu lực.' }
  if (input.assignedManagersVerifiedByServer) return { eligible: true }
  if (!input.candidateSourceAvailable) {
    return { eligible: false, reason: 'Chưa có nguồn ứng viên hợp quyền từ máy chủ để chọn ba người phụ trách.' }
  }
  if (input.candidateSourceStale) {
    return { eligible: false, reason: 'Danh sách ứng viên đã cũ; vui lòng tải lại trước khi gửi.' }
  }
  const managerCheck = validateV3ManagerSelection(input.managers)
  if (!managerCheck.valid) return { eligible: false, reason: managerCheck.reason }
  return { eligible: true }
}

const activeCrmMutationLocks = new Set<string>()

export function crmMutationScopeKey(actorId: string | null | undefined, cruiseId: string): string {
  return `${actorId?.trim() || 'anonymous'}:${cruiseId.trim()}`
}

export function isCrmMutationLocked(actorId: string | null | undefined, cruiseId: string): boolean {
  return activeCrmMutationLocks.has(crmMutationScopeKey(actorId, cruiseId))
}

export function acquireCrmMutationLock(
  actorId: string | null | undefined,
  cruiseId: string,
): (() => void) | null {
  const key = crmMutationScopeKey(actorId, cruiseId)
  if (activeCrmMutationLocks.has(key)) return null
  activeCrmMutationLocks.add(key)
  let released = false
  return () => {
    if (released) return
    released = true
    activeCrmMutationLocks.delete(key)
  }
}
