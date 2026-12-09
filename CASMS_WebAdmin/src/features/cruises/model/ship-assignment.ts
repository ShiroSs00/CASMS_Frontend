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
