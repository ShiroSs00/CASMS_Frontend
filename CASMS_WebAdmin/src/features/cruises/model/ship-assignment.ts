import type { ShipRecord } from './cruise-record'

export type ShipAvailability = 'AVAILABLE' | 'UNAVAILABLE' | 'REQUIRES_IMPACT_CHECK' | 'UNKNOWN'

export type ShipCandidate = {
  ship: ShipRecord
  state: ShipAvailability
  reasons: string[]
  compatibility?:import('../api/dto').ShipCompatibilityDto|null
  impact?:import('../api/dto').ShipChangeImpactDto|null
}

export type AssignmentCapability = {
  allowed: boolean
  reason: string | null
}

export type AssignmentCapabilities = {
  assign: AssignmentCapability
  change: AssignmentCapability
  unassign: AssignmentCapability
}

export type ShipAssignmentContext = {
  cruiseId: string
  cruiseRevision: number
  hasBookings: boolean
  editablePlan: boolean
  shipId: string | null
  shipName: string | null
  shipCode: string | null
  assignmentStatus: 'ASSIGNED' | 'UNASSIGNED'
  allowedActions: AssignmentCapabilities
  requiresImpactWorkflow: boolean
  impactBlockers: string[]
  changeSafety: ShipAssignmentSafety
  unassignSafety: ShipAssignmentSafety
}

export type ActionableShipBlocker = {
  code: string
  target: string
  count: number
  reason: string
  recommendedAction: string
}

export type ShipAssignmentSafety = {
  cruiseId:string;currentShipId:string|null;requestedShipId:string|null;operation:'ASSIGN'|'CHANGE'|'UNASSIGN'
  assignmentChanged:boolean;canProceed:boolean;blockingCategories:string[];blockers:string[]
  dependencies:{category:string;count:number;blocking:boolean;clarificationRequired:boolean;reason:string}[]
  approvalImpact:{planStatus:string;readyRecorded:boolean;confirmedSignoffs:number;submittedSections:number;fingerprintWillChange:boolean;reason:string}
  actionableBlockers: ActionableShipBlocker[]
  postChangeReviewItems: string[]
}

export const POST_CHANGE_REVIEW_LABELS: Record<string, string> = {
  REVIEW_NEW_SHIP_CABINS: 'Rà soát cấu hình cabin và hạng phòng của tàu mới',
  REVIEW_CABIN_RATE_PROPOSALS: 'Cập nhật lại đề xuất giá cabin theo cấu hình tàu mới',
  REVIEW_SHIP_AREAS_AND_POS: 'Kiểm tra lại bố trí khu vực và điểm bán hàng (POS) trên tàu mới',
  REVIEW_WORKFORCE_REQUIREMENT: 'Đối chiếu lại định mức nhân sự và phân công phù hợp với tàu mới',
}

export function formatPostChangeReviewItem(code: string): string {
  return POST_CHANGE_REVIEW_LABELS[code] ?? code
}

export const SHIP_BLOCKER_TARGET_LABELS: Record<string, string> = {
  Booking: 'Đơn đặt chỗ',
  CruisePlanReview: 'Hồ sơ phê duyệt kế hoạch',
  Cruise: 'Trạng thái chuyến khởi hành',
  ShipAreaPlacement: 'Bố trí khu vực & POS trên tàu',
  CabinRateProposal: 'Đề xuất giá cabin',
  CruiseServiceSchedule: 'Lịch dịch vụ trên tàu',
  CruiseStaffing: 'Phân công nhân sự',
}

export function formatShipBlockerTarget(target: string): string {
  return SHIP_BLOCKER_TARGET_LABELS[target] ?? target
}

export type ShipChangePreviewIdentityInput = {
  cruiseId: string
  currentShipId: string | null
  newShipId: string
  canProceed: boolean
  blockers?: string[]
  warnings?: string[]
  capacitySufficient?: boolean | null
  affectedCabinAssignmentsCount?: number | null
  affectedOnboardActivitiesCount?: number | null
  shipAssignmentSafety: ShipAssignmentSafety
}

export function verifyShipChangePreviewIdentity(
  impact: ShipChangePreviewIdentityInput | null | undefined,
  expected: {
    cruiseId: string
    currentShipId: string
    requestedShipId: string
  },
): { ok: true } | { ok: false; reason: string } {
  if (!impact) {
    return { ok: false, reason: 'Chưa có kết quả kiểm tra đổi tàu từ máy chủ.' }
  }
  const safety = impact.shipAssignmentSafety
  if (impact.cruiseId !== expected.cruiseId || safety.cruiseId !== expected.cruiseId) {
    return { ok: false, reason: 'Phản hồi kiểm tra đổi tàu không khớp mã chuyến hiện tại. Vui lòng tải lại hồ sơ trước khi tiếp tục.' }
  }
  if (impact.currentShipId !== expected.currentShipId || safety.currentShipId !== expected.currentShipId) {
    return { ok: false, reason: 'Tàu hiện tại trong phản hồi kiểm tra không khớp hồ sơ chuyến đang mở. Vui lòng tải lại hồ sơ và kiểm tra lại.' }
  }
  if (impact.newShipId !== expected.requestedShipId || safety.requestedShipId !== expected.requestedShipId) {
    return { ok: false, reason: 'Tàu mục tiêu trong phản hồi kiểm tra không khớp lựa chọn hiện tại. Vui lòng kiểm tra lại.' }
  }
  if (safety.operation !== 'CHANGE' || !safety.assignmentChanged) {
    return { ok: false, reason: 'Phản hồi kiểm tra không xác nhận đúng thao tác đổi tàu. Vui lòng tải lại hồ sơ trước khi tiếp tục.' }
  }
  return { ok: true }
}

function previewImpactFingerprint(impact: ShipChangePreviewIdentityInput): string {
  const safety = impact.shipAssignmentSafety
  return JSON.stringify({
    canProceed: impact.canProceed && safety.canProceed,
    capacitySufficient: impact.capacitySufficient ?? null,
    affectedCabins: impact.affectedCabinAssignmentsCount ?? null,
    affectedActivities: impact.affectedOnboardActivitiesCount ?? null,
    blockers: [...(impact.blockers ?? []), ...safety.blockers],
    warnings: impact.warnings ?? [],
    actionableBlockers: safety.actionableBlockers,
    postChangeReviewItems: safety.postChangeReviewItems,
    approvalReason: safety.approvalImpact.reason,
  })
}

export function shipChangeImpactMateriallyChanged(
  previous: ShipChangePreviewIdentityInput | null | undefined,
  next: ShipChangePreviewIdentityInput,
): boolean {
  if (!previous) return true
  return previewImpactFingerprint(previous) !== previewImpactFingerprint(next)
}
