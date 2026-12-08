import type { CruiseStaffAssignment } from '../api/cruise-staff-api'
import type { ActivitySupplyReadback } from '../api/cruise-menu-api'
import type { ServiceSupplySelection } from './service-supply'

export type InternalGuidanceStaffCategory = 'ELIGIBLE' | 'INELIGIBLE' | 'UNVERIFIED'

export type InternalGuidanceSourceState = 'INTERNAL' | 'EXTERNAL' | 'NONE' | 'CONFLICT' | 'UNVERIFIED'

export type CanonicalActivitySource = 'UNCONFIGURED' | 'INTERNAL' | 'EXTERNAL' | 'CONFLICT' | 'UNVERIFIED'

export type GuidanceMutationState = 'IDLE' | 'CONFIRMING' | 'SUBMITTING' | 'RECONCILING' | 'OUTCOME_UNKNOWN'

export type GuidanceReconcileOutcome = 'APPLIED' | 'STILL_ORIGINAL' | 'CONFLICT' | 'UNVERIFIED'

export type GuidanceMutationIntent =
  | {
      kind: 'internal'
      actorId: string
      cruiseId: string
      activityId: string
      previousSource: CanonicalActivitySource
      requestedSource: 'INTERNAL'
      responsibleUserId: string
      responsibleUserLabel: string
      previousAssignmentId: string | null
      revision: number | undefined
    }
  | {
      kind: 'external'
      actorId: string
      cruiseId: string
      activityId: string
      previousSource: CanonicalActivitySource
      requestedSource: 'EXTERNAL'
      offeringId: string
      supplierId: string
      supplierName: string
      quantity: number
      allowPlanningEstimate: boolean
      previousAssignmentId: string | null
      revision: number | undefined
    }

export function guidanceIntentScopeKey(actorId: string | null | undefined, cruiseId: string, activityId: string): string {
  return `${actorId ?? 'anon'}:${cruiseId}:${activityId}`
}

export const staffGuidanceBlockerLabels: Readonly<Record<string, string>> = {
  STAFF_ASSIGNMENT_INACTIVE: 'Nhân viên không còn được phân công hoạt động trên chuyến.',
  USER_INACTIVE: 'Tài khoản nhân viên không còn hoạt động.',
  ADMIN_NOT_ELIGIBLE: 'Tài khoản quản trị không phù hợp để phụ trách hướng dẫn.',
  ROLE_NOT_ELIGIBLE_FOR_GUIDANCE: 'Vị trí được phân công không phù hợp với công việc hướng dẫn.',
}

export const activitySupplyBlockerLabels: Readonly<Record<string, string>> = {
  V3_INTERNAL_GUIDANCE_NOT_ALLOWED: 'Hoạt động danh mục này không cho phép cấu hình hướng dẫn nội bộ.',
  V3_INTERNAL_GUIDANCE_CONFLICT: 'Hoạt động đang có cả hướng dẫn nội bộ và nguồn cung bên ngoài — cần xử lý xung đột.',
  V3_INTERNAL_GUIDANCE_STAFF_INVALID: 'Nhân viên phụ trách hướng dẫn nội bộ hiện không còn đủ điều kiện trên chuyến.',
  V3_INTERNAL_GUIDANCE_PRICE_NOT_ZERO: 'Hoạt động hướng dẫn nội bộ cần giữ mức giá hoạt động bằng 0 đ.',
  V3_PROGRAM_SUPPLY_REQUIRED: 'Hoạt động chưa có nguồn cung hoặc hướng dẫn nội bộ hợp lệ.',
  V3_INTERNAL_GUIDANCE_STAFF_REQUIRED: 'Nhân viên phụ trách hướng dẫn nội bộ phải là nhân sự công ty đủ điều kiện đã được phân công trên chuyến.',
  CRUISE_SUPPLY_SCOPE_FORBIDDEN: 'Bạn không còn quyền điều chỉnh nguồn cung hoặc hướng dẫn cho chuyến này.',
}

export function formatInternalGuidanceBlocker(code: string | null | undefined): string {
  if (!code) return 'Chưa xác minh được điều kiện phụ trách hướng dẫn của nhân sự này.'
  return staffGuidanceBlockerLabels[code] ?? 'Nhân sự hiện chưa đáp ứng điều kiện phụ trách hướng dẫn trên chuyến.'
}

export function formatActivitySupplyBlocker(code: string | null | undefined): string {
  if (!code) return 'Chưa xác minh được điều kiện nguồn cung của hoạt động.'
  return activitySupplyBlockerLabels[code] ?? 'Cấu hình nguồn cung của hoạt động hiện chưa đáp ứng điều kiện hệ thống.'
}

/**
 * Classifies assigned cruise staff strictly from authoritative Backend eligibility fields.
 * Fails closed (UNVERIFIED) when eligibility is missing/malformed or contradicts status/blocker.
 */
export function classifyInternalGuidanceStaff(
  staff: Pick<CruiseStaffAssignment, 'status' | 'eligibleForInternalGuidance' | 'internalGuidanceBlocker'>,
): InternalGuidanceStaffCategory {
  if (staff.eligibleForInternalGuidance === false) return 'INELIGIBLE'
  if (staff.eligibleForInternalGuidance === true) {
    if (staff.status !== 'ACTIVE' || Boolean(staff.internalGuidanceBlocker)) {
      return 'UNVERIFIED'
    }
    return 'ELIGIBLE'
  }
  return 'UNVERIFIED'
}

export function isInternalGuidanceStaffEligible(
  staff: Pick<CruiseStaffAssignment, 'status' | 'eligibleForInternalGuidance' | 'internalGuidanceBlocker'>,
): boolean {
  return classifyInternalGuidanceStaff(staff) === 'ELIGIBLE'
}

export function resolveInternalGuidanceState(
  readback: ActivitySupplyReadback | null | undefined,
): InternalGuidanceSourceState {
  if (!readback) return 'UNVERIFIED'
  if (readback.internalGuidanceSource && readback.assignmentId !== null) return 'CONFLICT'
  if (readback.internalGuidanceSource) return 'INTERNAL'
  if (readback.assignmentId !== null) return 'EXTERNAL'
  return 'NONE'
}

/**
 * Cross-checks ActivitySupplyReadback against current activity supply assignments.
 * Never reports INTERNAL or EXTERNAL if readback and supply list disagree.
 */
export function resolveCanonicalActivitySource(
  readback: ActivitySupplyReadback | null | undefined,
  supplyRows: readonly ServiceSupplySelection[] | null | undefined,
): CanonicalActivitySource {
  if (!readback || !supplyRows) return 'UNVERIFIED'
  const activeExternal = supplyRows.filter(row => row.status !== 'CANCELLED')
  if (activeExternal.length > 1) return 'CONFLICT'
  const hasExternal = activeExternal.length === 1 || readback.assignmentId !== null
  if (readback.internalGuidanceSource && hasExternal) return 'CONFLICT'
  if (readback.internalGuidanceSource) return 'INTERNAL'
  if (activeExternal.length === 1 && readback.assignmentId !== null) {
    return activeExternal[0].assignmentId === readback.assignmentId ? 'EXTERNAL' : 'CONFLICT'
  }
  if (activeExternal.length === 0 && readback.assignmentId === null) return 'UNCONFIGURED'
  return 'CONFLICT'
}

export function guidanceSuccessTitle(intent: GuidanceMutationIntent): string {
  if (intent.kind === 'internal') {
    if (intent.previousSource === 'EXTERNAL') return 'Đã chuyển sang hướng dẫn nội bộ'
    if (intent.previousSource === 'INTERNAL') return 'Đã cập nhật nhân viên phụ trách'
    return 'Đã cấu hình hướng dẫn nội bộ'
  }
  if (intent.previousSource === 'INTERNAL') return 'Đã chuyển sang nhà cung cấp bên ngoài'
  return 'Đã lưu lựa chọn nhà cung cấp bên ngoài'
}

export function internalGuidanceSourceLabel(state: InternalGuidanceSourceState | CanonicalActivitySource): string {
  switch (state) {
    case 'INTERNAL':
      return 'Hướng dẫn nội bộ'
    case 'EXTERNAL':
      return 'Nhà cung cấp bên ngoài'
    case 'NONE':
    case 'UNCONFIGURED':
      return 'Chưa chọn phương thức hướng dẫn'
    case 'CONFLICT':
      return 'Đang xung đột giữa hướng dẫn nội bộ và nhà cung cấp bên ngoài'
    default:
      return 'Chưa xác minh được phương thức hướng dẫn'
  }
}

/**
 * Returns true ONLY when the selected employee is already the active responsible employee
 * AND the current configuration is completely valid (eligible=true, no blocker, price=0 VND, no conflict).
 * Does NOT block repairing an invalid configuration with the same employee (T13, T14).
 */
export function isInternalGuidanceNoOp(
  readback: ActivitySupplyReadback | null | undefined,
  responsibleUserId: string,
): boolean {
  if (!readback || !responsibleUserId) return false
  return readback.internalGuidanceSource === true
    && readback.responsibleUserId === responsibleUserId
    && readback.assignmentId === null
    && readback.eligible === true
    && readback.eligibilityBlocker === null
    && readback.salePrice !== null
    && Number(readback.salePrice) === 0
    && readback.currencyCode === 'VND'
}

/**
 * Determines whether ASM can submit PUT /internal-guidance.
 * Deliberately does NOT require readback.eligible === true so an unassigned activity
 * (eligible=false, eligibilityBlocker=V3_PROGRAM_SUPPLY_REQUIRED) can be configured initially.
 */
export function canConfigureInternalGuidance(params: {
  writable: boolean
  readbackFresh: boolean
  readback: ActivitySupplyReadback | null | undefined
  staffFresh: boolean
  selectedStaff: CruiseStaffAssignment | null | undefined
}): boolean {
  const { writable, readbackFresh, readback, staffFresh, selectedStaff } = params
  return Boolean(
    writable
    && readbackFresh
    && readback
    && readback.internalGuidanceAllowed === true
    && readback.canEdit === true
    && staffFresh
    && selectedStaff
    && isInternalGuidanceStaffEligible(selectedStaff),
  )
}

/**
 * Reconciles an immutable guidance/source-switch intent against fresh canonical readback + supply list.
 * Never reports APPLIED if internal and external sources conflict or if identities/quantity do not match.
 * For external transitions, does NOT require salePrice > 0 because catalog price restoration is conditional.
 */
export function reconcileActivityMutation(
  intent: GuidanceMutationIntent,
  readback: ActivitySupplyReadback | null | undefined,
  supplyRows: readonly ServiceSupplySelection[] | null | undefined,
): GuidanceReconcileOutcome {
  if (!readback || !supplyRows || readback.activityId !== intent.activityId) {
    return 'UNVERIFIED'
  }
  const active = supplyRows.filter(row => row.status !== 'CANCELLED')
  const source = resolveCanonicalActivitySource(readback, supplyRows)
  if (source === 'CONFLICT' || source === 'UNVERIFIED') return 'CONFLICT'

  if (intent.kind === 'internal') {
    const applied = source === 'INTERNAL'
      && readback.internalGuidanceSource === true
      && readback.responsibleUserId === intent.responsibleUserId
      && readback.assignmentId === null
      && active.length === 0
      && readback.salePrice !== null
      && Number(readback.salePrice) === 0
      && readback.currencyCode === 'VND'
    if (applied) return 'APPLIED'

    const unchanged = source === intent.previousSource
      && (intent.previousAssignmentId === null
        ? active.length === 0
        : active.length === 1 && active[0].assignmentId === intent.previousAssignmentId)
    return unchanged ? 'STILL_ORIGINAL' : 'CONFLICT'
  }

  // intent.kind === 'external'
  const single = active.length === 1 ? active[0] : null
  const applied = source === 'EXTERNAL'
    && readback.internalGuidanceSource === false
    && readback.responsibleUserId === null
    && single !== null
    && readback.assignmentId === single.assignmentId
    && single.activityId === intent.activityId
    && single.offeringId === intent.offeringId
    && single.supplierId === intent.supplierId
    && Number(single.quantity) === intent.quantity
    && ['DRAFT', 'CONFIRMED'].includes(single.status)
  if (applied) return 'APPLIED'

  const unchanged = source === intent.previousSource
    && (intent.previousSource === 'INTERNAL'
      ? readback.internalGuidanceSource === true && active.length === 0
      : intent.previousAssignmentId === null
        ? active.length === 0
        : single?.assignmentId === intent.previousAssignmentId)
  return unchanged ? 'STILL_ORIGINAL' : 'CONFLICT'
}
