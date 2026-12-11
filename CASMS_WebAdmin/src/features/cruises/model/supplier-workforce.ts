import {
  groupWorkforceRolesByDepartment,
  resolveRequirementLifecycle,
  WORKFORCE_ROLE_LABELS,
  workforceRoleLabel,
} from '@/shared/lib/workforce-roles'

export {
  groupWorkforceRolesByDepartment,
  resolveRequirementLifecycle,
  WORKFORCE_ROLE_LABELS,
}

export type WorkforceDuty = 'CAPTAIN' | 'SHIP_CREW' | 'HOUSEKEEPING'

export type PersonOption = {
  userId: string
  fullName: string
}

export type ManagersOptions = {
  finance: PersonOption[]
  ship: PersonOption[]
  operations: PersonOption[]
}

export type CompanyStaffOption = {
  userId: string
  fullName: string
  allowedRoles: string[]
}

export type MemberOption = {
  memberId: string
  memberCode: string | null
  fullName: string
  positionCode: string | null
  credentialType?: string | null
  credentialValidUntil: string | null
  selectable: boolean
  blockers: string[]
}

export type OfferingOption = {
  offeringId: string
  supplierId: string
  supplierName: string
  duty: WorkforceDuty
  unitCost: number | string | null
  currency: string | null
  unit: string | null
  maxQuantity: number | null
  members: MemberOption[]
}

export type TeamOption = {
  teamId: string
  teamCode: string
  teamName: string
  teamType: string
  revision: number
  supplierId: string
  supplierName: string
  offeringId: string | null
  pricingUnit: string | null
  unitCostVnd: number | string | null
  currency: string | null
  costComponent: string | null
  status: string
  plannedHeadcount: number
  actualRosterCount: number
  roleCounts: Record<string, number>
  minPassengers: number
  maxPassengers: number
  maxCabins: number | null
  minTripDays: number
  maxTripDays: number
  trafficScope: string | null
  billableDays: number
  billableQuantity: number
  estimatedTotalCostVnd: number | string | null
  members: MemberOption[]
  selectable: boolean
  blockers: string[]
  planningReady: boolean
  operationalReady: boolean
  dataOrigin: string
  planningBlockers: string[]
  operationalBlockers: string[]
}

export type ResolvedRequirement = {
  requirementId: string
  requirementCode: string
  revision: number
  businessVersion?: number | null
  predecessorId?: string | null
  shipId: string | null
  shipTypeId: string | null
  trafficScope: string | null
  maxServicePassengers: number
  minCrew: number
  minHousekeeping: number
  minimumRoleCounts: Record<string, number>
  credentialRequirements: Record<string, unknown>
  evidence: string | null
  planningReady: boolean
  operationalReady: boolean
  dataOrigin: string
}

export type WorkforceOptions = {
  managers: ManagersOptions
  companyStaff: CompanyStaffOption[]
  offerings: OfferingOption[]
  teams: TeamOption[]
  requirement: ResolvedRequirement | null
  requirementBlockers: string[]
}

export type AssignmentDetail = {
  assignmentId: string
  offeringId: string | null
  supplierId: string | null
  duty: WorkforceDuty | null
  memberIds: string[]
  status: string
  teamId: string | null
  teamCode: string | null
  teamName: string | null
  teamRevisionSnapshot: number | null
  headcountSnapshot: number | null
  billableDaysSnapshot: number | null
  pricingUnit: string | null
  quantity: number | null
  unitCostVnd: number | string | null
  totalCostVnd: number | string | null
  currency: string | null
}

export type AssignedManagers = {
  financeOfficerId: string | null
  shipManagerId: string | null
  operationsManagerId: string | null
}

export type AssignedCompanyStaff = {
  userId: string
  roleInCruise: string
}

export type WorkforceSummary = {
  assignments: AssignmentDetail[]
  managers: AssignedManagers
  companyStaff: AssignedCompanyStaff[]
  blockers: string[]
  requirement: ResolvedRequirement | null
  readinessStage?: 'PREPARATION' | 'OPERATIONAL' | null
  canEditManagers: boolean | null
  managerEditBlockers: string[]
}

/** The server's stage-selected blockers govern dispatch; option diagnostics are informational. */
export function workforceStageActionBlockers(summary: Pick<WorkforceSummary, 'blockers'> | null | undefined): string[] {
  return [...new Set(summary?.blockers ?? [])]
}

export const MANAGER_EDIT_BLOCKER_LABELS: Readonly<Record<string, string>> = {
  CRUISE_STAFFING_ALREADY_DISPATCHED:
    'Danh sách người phụ trách đã được xác nhận khi bàn giao chuẩn bị chuyến. Không thể thay đổi trực tiếp ở giai đoạn hiện tại.',
  PLAN_LOCKED: 'Hồ sơ chuyến đã bị khóa ở giai đoạn xét duyệt hoặc mở bán nên không thể đổi người phụ trách.',
  NOT_COORDINATOR: 'Chỉ Quản lý lịch trình phụ trách chuyến mới có quyền chỉnh sửa người phụ trách.',
  CRUISE_NOT_DRAFT: 'Chỉ có thể thay đổi người phụ trách khi chuyến khởi hành còn ở trạng thái chuẩn bị.',
}

export function formatManagerEditBlocker(code: string): string {
  const trimmed = code.trim()
  if (!trimmed) return 'Không thể thay đổi danh sách người phụ trách ở giai đoạn hiện tại.'
  if (MANAGER_EDIT_BLOCKER_LABELS[trimmed]) return MANAGER_EDIT_BLOCKER_LABELS[trimmed]
  if (/^[A-Z0-9_]+$/.test(trimmed)) return 'Không thể thay đổi danh sách người phụ trách theo trạng thái hiện tại của chuyến.'
  return trimmed
}

export type WorkforceAssignmentResult = {
  assignmentId: string
  offeringId: string | null
  duty: WorkforceDuty | null
  memberIds: string[]
  teamId: string | null
  teamRevision: number | null
  headcount: number | null
  billableDays: number | null
  pricingUnit: string | null
  billableQuantity: number | null
  unitCostVnd: number | string | null
  totalCostVnd: number | string | null
  currency: string | null
}

export type TeamSelectionInput = {
  teamId: string
  expectedTeamRevision: number
  allowPlanningEstimate?: boolean
}

export type WorkforceTeamCategory = 'OPERATIONAL' | 'PLANNING' | 'BLOCKED'

/**
 * Classifies a team strictly from server readiness flags.
 * Never treats missing readiness fields as true and never relies on status === 'ACTIVE' alone.
 */
export function classifyTeamOption(
  team: Pick<TeamOption, 'operationalReady' | 'planningReady'>,
): WorkforceTeamCategory {
  if (team.operationalReady === true) return 'OPERATIONAL'
  if (team.planningReady === true) return 'PLANNING'
  return 'BLOCKED'
}

export function isTeamSelectableInContext(
  team: Pick<TeamOption, 'operationalReady' | 'planningReady'>,
  allowPlanningContext: boolean,
): boolean {
  if (team.operationalReady === true) return true
  return allowPlanningContext && team.planningReady === true
}

/**
 * Sends allowPlanningEstimate=true ONLY for teams that are planning-eligible
 * and NOT operationally ready. Never applies indiscriminately to operational teams.
 */
export function shouldUsePlanningEstimate(
  team: Pick<TeamOption, 'operationalReady' | 'planningReady'>,
): boolean {
  return team.operationalReady !== true && team.planningReady === true
}

export type AssignmentProvenance = 'OPERATIONAL' | 'PLANNING_ESTIMATE' | 'UNVERIFIED'

/**
 * Resolves assignment provenance without fabricating fields missing from BE AssignmentDetail.
 * Requires matching BOTH teamId and teamRevisionSnapshot so a historical assignment is never
 * misclassified if the team's revision or readiness changed after selection.
 */
export function resolveAssignmentProvenance(
  assignment: Pick<AssignmentDetail, 'teamId' | 'teamRevisionSnapshot'>,
  teams: readonly TeamOption[],
): AssignmentProvenance {
  if (!assignment.teamId || assignment.teamRevisionSnapshot == null) return 'UNVERIFIED'
  const matched = teams.find(
    t => t.teamId === assignment.teamId && t.revision === assignment.teamRevisionSnapshot,
  )
  if (!matched) return 'UNVERIFIED'
  if (matched.operationalReady === true) return 'OPERATIONAL'
  if (matched.planningReady === true || matched.dataOrigin.toUpperCase() === 'ESTIMATE') {
    return 'PLANNING_ESTIMATE'
  }
  return 'UNVERIFIED'
}

export type IndividualSelectionInput = {
  offeringId: string
  duty: WorkforceDuty
  memberIds: string[]
}

export type ManagersSelectionInput = {
  financeOfficerId: string
  shipManagerId: string
  operationsManagerId: string
}

export type CompanyStaffSelectionInput = {
  userId: string
  roleInCruise: string
}

export const WORKFORCE_DUTY_LABELS: Record<WorkforceDuty, string> = {
  CAPTAIN: 'Thuyền trưởng',
  SHIP_CREW: 'Thuyền viên / Vận hành tàu',
  HOUSEKEEPING: 'Buồng phòng',
}

export const PRICING_UNIT_LABELS: Record<string, string> = {
  TEAM_TRIP: 'Theo đội / chuyến',
  TEAM_DAY: 'Theo đội / ngày',
  PERSON_TRIP: 'Theo người / chuyến',
  PERSON_DAY: 'Theo người / ngày',
  TRIP: 'Theo chuyến',
  DAY: 'Theo ngày',
  PERSON: 'Theo người',
}

export const TRAFFIC_SCOPE_LABELS: Record<string, string> = {
  DOMESTIC: 'Nội địa',
  INTERNATIONAL: 'Quốc tế',
  ALL: 'Tất cả phạm vi',
}

export function roleLabel(code: string | null | undefined): string {
  return workforceRoleLabel(code)
}

export function pricingUnitLabel(unit: string | null | undefined): string {
  if (!unit) return 'Chưa có đơn vị tính'
  const key = unit.trim().toUpperCase()
  return PRICING_UNIT_LABELS[key] ?? unit
}

export function trafficScopeLabel(scope: string | null | undefined): string {
  if (!scope) return 'Chưa xác định'
  const key = scope.trim().toUpperCase()
  return TRAFFIC_SCOPE_LABELS[key] ?? scope
}

export function parseDecimalAmount(value: number | string | null | undefined): number | null {
  if (value == null || value === '') return null
  const num = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(num) ? num : null
}

export function formatWorkforceMoney(value: number | string | null | undefined, currency?: string | null): string {
  const num = parseDecimalAmount(value)
  if (num === null) return 'Chưa có đơn giá'
  const code = (currency || 'VND').trim().toUpperCase()
  if (code === 'VND') return `${Math.round(num).toLocaleString('vi-VN')} ₫`
  return `${num.toLocaleString('vi-VN')} ${code}`
}

export function isHousekeepingTeam(team: Pick<TeamOption, 'teamType' | 'costComponent'>): boolean {
  const type = `${team.teamType ?? ''} ${team.costComponent ?? ''}`.toUpperCase()
  return type.includes('HOUSEKEEPING') || type.includes('CABIN')
}

export type BlockerDomainGroup = 'internal' | 'supplier' | 'other'

const INTERNAL_WORKFORCE_BLOCKERS = new Set([
  'V3_FINANCE_OFFICER_REQUIRED',
  'V3_SHIP_MANAGER_REQUIRED',
  'V3_OPERATIONS_MANAGER_REQUIRED',
])

const SUPPLIER_WORKFORCE_BLOCKERS = new Set([
  'V3_CAPTAIN_REQUIRED',
  'V3_SHIP_CREW_REQUIRED',
  'V3_HOUSEKEEPING_REQUIRED',
])

export function classifyWorkforceBlocker(raw: string): BlockerDomainGroup {
  const code = raw.trim()
  if (!code) return 'other'
  if (INTERNAL_WORKFORCE_BLOCKERS.has(code)) return 'internal'
  if (
    SUPPLIER_WORKFORCE_BLOCKERS.has(code)
    || code.startsWith('HOUSEKEEPING_CAPTAIN_FORBIDDEN')
    || code.startsWith('WORKFORCE_')
    || code.startsWith('TEAM_')
    || code.startsWith('MEMBER_')
    || code.startsWith('OFFERING_')
  ) {
    return 'supplier'
  }
  return 'other'
}

export function classifyProgramSupplyIssue(code: string): BlockerDomainGroup {
  const normalized = code.trim()
  if (normalized === 'V3_INTERNAL_GUIDANCE_INVALID' || normalized === 'V3_INTERNAL_GUIDANCE_CONFLICT') {
    return 'internal'
  }
  if (normalized === 'V3_PROGRAM_SUPPLY_REQUIRED' || normalized === 'V3_PROGRAM_PRICE_REQUIRED') {
    return 'supplier'
  }
  return 'other'
}

export function formatStructuredApprovalError(
  code: string | undefined,
  rawDetails: unknown,
): string | null {
  const details = rawDetails && typeof rawDetails === 'object' ? (rawDetails as Record<string, unknown>) : undefined
  if (code === 'CRUISE_WORKFORCE_INCOMPLETE' && Array.isArray(details?.blockers) && details.blockers.length > 0) {
    const internal: string[] = []
    const supplier: string[] = []
    const other: string[] = []
    for (const raw of details.blockers) {
      if (typeof raw !== 'string' || !raw.trim()) continue
      const group = classifyWorkforceBlocker(raw)
      const label = formatWorkforceBlocker(raw)
      if (group === 'internal') internal.push(label)
      else if (group === 'supplier') supplier.push(label)
      else other.push(label)
    }
    const parts: string[] = []
    if (internal.length) parts.push(`Nhân sự nội bộ: ${internal.join(' ')}`)
    if (supplier.length) parts.push(`Nhân lực nhà cung cấp: ${supplier.join(' ')}`)
    if (other.length) parts.push(`Điều kiện khác: ${other.join(' ')}`)
    if (parts.length) return `Chưa thể phê duyệt hoặc gửi hồ sơ. ${parts.join(' | ')}`
  }
  if (code === 'V3_PROGRAM_SUPPLY_INCOMPLETE' && Array.isArray(details?.issues) && details.issues.length > 0) {
    const internal: string[] = []
    const supplier: string[] = []
    const other: string[] = []
    for (const item of details.issues) {
      if (!item || typeof item !== 'object') continue
      const row = item as { code?: unknown; message?: unknown }
      const itemCode = typeof row.code === 'string' ? row.code : ''
      const text = typeof row.message === 'string' && row.message.trim()
        ? row.message.trim()
        : 'Hạng mục chương trình chưa đáp ứng điều kiện hoàn thành.'
      const group = classifyProgramSupplyIssue(itemCode)
      if (group === 'internal') internal.push(text)
      else if (group === 'supplier') supplier.push(text)
      else other.push(text)
    }
    const parts: string[] = []
    if (internal.length) parts.push(`Thực hiện nội bộ: ${Array.from(new Set(internal)).join(' ')}`)
    if (supplier.length) parts.push(`Nguồn cung và điều kiện thương mại: ${Array.from(new Set(supplier)).join(' ')}`)
    if (other.length) parts.push(`Hạng mục khác: ${Array.from(new Set(other)).join(' ')}`)
    if (parts.length) return `Chưa thể phê duyệt hoặc gửi hồ sơ. ${parts.join(' | ')}`
  }
  return null
}

export function formatWorkforceBlocker(raw: string): string {
  const code = raw.trim()
  if (!code) return 'Điều kiện sẵn sàng chưa đáp ứng.'

  const exact: Record<string, string> = {
    V3_FINANCE_OFFICER_REQUIRED: 'Chưa chỉ định Tài chính phụ trách chuyến.',
    V3_SHIP_MANAGER_REQUIRED: 'Chưa chỉ định Quản lý tàu phụ trách chuyến.',
    V3_OPERATIONS_MANAGER_REQUIRED: 'Chưa chỉ định Quản lý vận hành phụ trách chuyến.',
    V3_CAPTAIN_REQUIRED: 'Chưa có đúng 1 Thuyền trưởng hợp lệ cho chuyến.',
    V3_SHIP_CREW_REQUIRED: 'Chưa có thuyền viên vận hành tàu hợp lệ.',
    V3_HOUSEKEEPING_REQUIRED: 'Chưa có nhân sự buồng phòng hợp lệ.',
    WORKFORCE_REQUIREMENT_PROVENANCE_REQUIRED: 'Định biên chưa có bằng chứng xác nhận áp dụng. Quản lý vận hành cần đối chiếu và xác nhận bằng dữ liệu thật.',
  WORKFORCE_REQUIREMENT_MISSING: 'Chưa có định biên phù hợp với tàu hoặc loại tàu của chuyến.',
    WORKFORCE_REQUIREMENT_CAPACITY_INSUFFICIENT: 'Định biên không đáp ứng sức chứa tối đa được phép bán của chuyến.',
    WORKFORCE_REQUIREMENT_NOT_YET_EFFECTIVE: 'Định biên chưa đến ngày hiệu lực khi chuyến khởi hành.',
    WORKFORCE_REQUIREMENT_EXPIRED: 'Định biên đã hết hiệu lực trước ngày khởi hành.',
    WORKFORCE_REQUIREMENT_WINDOW_NOT_COVERED: 'Định biên không bao phủ toàn bộ thời gian chuyến.',
    WORKFORCE_REQUIREMENT_SCOPE_MISMATCH: 'Định biên chưa phù hợp phạm vi vận hành của chuyến.',
    WORKFORCE_REQUIREMENT_ESTIMATE_ONLY: 'Chỉ có định biên tham khảo. Cần thiết lập định biên vận hành hợp lệ.',
    WORKFORCE_REQUIREMENT_AMBIGUOUS: 'Có nhiều định biên phù hợp. Quản lý vận hành cần đối soát.',
    WORKFORCE_REQUIREMENT_SUCCESSOR_SOURCE_INVALID: 'Chỉ tạo phiên bản mới từ định biên đã xác nhận áp dụng.',
    WORKFORCE_REQUIREMENT_REVISION_STALE: 'Định biên đã thay đổi. Tải lại và đối chiếu trước khi lưu.',

    CRUISE_WORKFORCE_INCOMPLETE: 'Nhân lực thực tế chưa đáp ứng đủ điều kiện vận hành để gửi yêu cầu chuẩn bị chuyến.',
    CRUISE_WORKFORCE_CAPACITY_MISMATCH: 'Đội nhân lực không khớp sức chứa hành khách, số cabin hoặc phạm vi tàu của chuyến.',
    CRUISE_WORKFORCE_SCOPE_FORBIDDEN: 'Tài khoản không có quyền hoặc không thuộc phạm vi phụ trách chuyến này.',
    WORKFORCE_TEAM_REVISION_STALE: 'Phiên bản đội nhân lực đã thay đổi trên máy chủ; cần tải lại danh sách và chọn lại.',
    WORKFORCE_TEAM_ALREADY_SELECTED: 'Đội nhân lực này đã được chọn cho chuyến.',
    WORKFORCE_TEAM_NOT_ACTIVE: 'Đội nhân lực chưa ở trạng thái hoạt động thực tế.',
    WORKFORCE_OFFERING_QUOTA_EXCEEDED: 'Vượt hạn mức số lượng trong hợp đồng cung ứng nhân lực.',
    WORKFORCE_SCHEDULE_WINDOW_STALE: 'Lịch trình chuyến đã thay đổi so với bản chụp phân công nhân lực; cần cập nhật lại.',
    CRUISE_NOT_FOUND: 'Không tìm thấy chuyến khởi hành.',
    TEAM_NOT_ACTIVE: 'Đội nhân lực không ở trạng thái hoạt động.',
    TEAM_ALREADY_ASSIGNED: 'Đội này đã được gán cho chuyến.',
    TEAM_ROSTER_INCOMPLETE: 'Danh sách thành viên của đội chưa đủ theo kế hoạch.',
    ROSTER_INCOMPLETE: 'Danh sách thành viên của đội chưa đủ theo kế hoạch.',
    TEAM_ROSTER_EMPTY: 'Đội chưa có thành viên trong danh sách.',
    MEMBER_SCHEDULE_CONFLICT: 'Có thành viên trùng lịch với chuyến khác.',
    MEMBER_CREDENTIAL_EXPIRED: 'Có thành viên hết hạn chứng chỉ hành nghề trước khi kết thúc chuyến.',
    MEMBER_CREDENTIAL_MISSING: 'Có thành viên thiếu thông tin chứng chỉ bắt buộc.',
    OFFERING_CONTRACT_INACTIVE: 'Hợp đồng cung ứng của đội/gói không còn hiệu lực trong thời gian chuyến.',
    OFFERING_OR_CONTRACT_NOT_ACTIVE: 'Gói cung ứng hoặc hợp đồng của đội chưa ở trạng thái đang hiệu lực.',
    OFFERING_QUOTA_EXCEEDED: 'Vượt hạn mức số lượng trong hợp đồng cung ứng.',
    TEAM_STATUS_ESTIMATE: 'Đội đang ở trạng thái dự toán, chưa được kích hoạt vận hành thực tế. Cần Quản lý vận hành hoặc nhà cung cấp kích hoạt trước khi phân công vận hành.',
    TEAM_STATUS_ACTIVE: 'Đội đang ở trạng thái vận hành thực tế, không thuộc nhóm dự toán tham khảo.',
    SHIP_MISMATCH: 'Đội không áp dụng cho tàu của chuyến này.',
    SHIP_TYPE_MISMATCH: 'Đội không áp dụng cho loại tàu của chuyến này.',
    SCOPE_MISMATCH: 'Đội không áp dụng cho phạm vi hành trình của chuyến.',
    PASSENGER_CAPACITY_EXCEEDED: 'Số khách tối đa của chuyến vượt ngưỡng phục vụ của đội.',
    PASSENGER_CAPACITY_MISMATCH: 'Số khách của chuyến không khớp ngưỡng phục vụ của đội.',
    CABIN_CAPACITY_EXCEEDED: 'Số cabin của tàu vượt ngưỡng phục vụ của đội.',
    CABIN_CAPACITY_MISMATCH: 'Đội chưa đáp ứng sức chứa cabin yêu cầu của chuyến.',
    DAYS_OUT_OF_RANGE: 'Số ngày chuyến nằm ngoài phạm vi ngày áp dụng của đội.',
    ESTIMATE_NOT_OPERATIONAL: 'Đội hiện chỉ ở mức dự toán, chưa đủ điều kiện vận hành thực tế.',
    TEAM_ESTIMATE_ONLY: 'Đội hiện chỉ ở mức dự toán, chưa đủ điều kiện vận hành thực tế.',
  }
  if (exact[code]) return exact[code]

  const cabinRangeMatch = /^(?:WORKFORCE_TEAM_)?CABIN_CAPACITY_(?:MISMATCH|EXCEEDED):required=(\d+),(?:max|available)=(\d+)$/.exec(code)
  if (cabinRangeMatch) {
    return `Chuyến yêu cầu ${cabinRangeMatch[1]} cabin, trong khi đội hiện chỉ đáp ứng tối đa ${cabinRangeMatch[2]} cabin.`
  }
  const paxRangeMatch = /^(?:WORKFORCE_TEAM_)?PASSENGER_CAPACITY_(?:MISMATCH|EXCEEDED):required=(\d+),(?:max|available)=(\d+)$/.exec(code)
  if (paxRangeMatch) {
    return `Chuyến yêu cầu phục vụ ${paxRangeMatch[1]} khách, trong khi đội hiện chỉ đáp ứng tối đa ${paxRangeMatch[2]} khách.`
  }
  const tripDaysMatch = /^(?:WORKFORCE_TEAM_)?TRIP_DAYS_OUT_OF_RANGE:actual=(\d+),allowed=(\d+)\.\.(\d+)$/.exec(code)
  if (tripDaysMatch) {
    const [, actual, minDays, maxDays] = tripDaysMatch
    return minDays === maxDays
      ? `Chuyến kéo dài ${actual} ngày, trong khi đội chỉ áp dụng cho chuyến ${minDays} ngày.`
      : `Chuyến kéo dài ${actual} ngày, nằm ngoài phạm vi áp dụng của đội (${minDays}–${maxDays} ngày).`
  }

  const crewMatch = /^WORKFORCE_CREW_BELOW_REQUIREMENT:required=(\d+),actual=(\d+)$/.exec(code)
  if (crewMatch) {
    return `Thiếu thuyền viên so với định biên đã duyệt: cần tối thiểu ${crewMatch[1]}, hiện có ${crewMatch[2]}.`
  }
  const hkMatch = /^WORKFORCE_HOUSEKEEPING_BELOW_REQUIREMENT:required=(\d+),actual=(\d+)$/.exec(code)
  if (hkMatch) {
    return `Thiếu nhân sự buồng phòng so với định biên đã duyệt: cần tối thiểu ${hkMatch[1]}, hiện có ${hkMatch[2]}.`
  }
  const roleMatch = /^WORKFORCE_ROLE_SHORTAGE:([^:]+):required=(\d+),actual=(\d+)$/.exec(code)
  if (roleMatch) {
    return `Thiếu vị trí ${roleLabel(roleMatch[1])}: cần tối thiểu ${roleMatch[2]}, hiện có ${roleMatch[3]}.`
  }
  const credMatch = /^WORKFORCE_CREDENTIAL_SHORTAGE:([^:]+):required=(\d+),actual=(\d+)$/.exec(code)
  if (credMatch) {
    return `Thiếu chứng chỉ hợp lệ trong suốt hành trình cho vị trí ${roleLabel(credMatch[1])}: cần ${credMatch[2]}, hiện đạt ${credMatch[3]}.`
  }
  const credTypeMatch = /^WORKFORCE_CREDENTIAL_TYPE_MISMATCH:([^:]+):requiredType=([^,]+),required=(\d+),actual=(\d+)$/.exec(code)
  if (credTypeMatch) {
    return `Chứng chỉ vị trí ${roleLabel(credTypeMatch[1])} chưa khớp loại yêu cầu (${credTypeMatch[2]}): cần ${credTypeMatch[3]}, hiện đạt ${credTypeMatch[4]}.`
  }

  const teamPrefix: Array<[string, string]> = [
    ['WORKFORCE_TEAM_NOT_ACTIVE:', 'Đội chưa ở trạng thái hoạt động thực tế'],
    ['WORKFORCE_TEAM_REVISION_STALE:', 'Phiên bản đội đã thay đổi sau khi phân công; cần tải lại và chọn lại'],
    ['WORKFORCE_TEAM_REVISION_DRIFT:', 'Phiên bản đội đã thay đổi sau khi phân công; cần chọn lại'],
    ['WORKFORCE_TEAM_ROSTER_DRIFT:', 'Danh sách thành viên đội không còn khớp bản chụp phân công'],
    ['WORKFORCE_DATES_OR_COST_STALE:', 'Ngày tính phí hoặc chi phí đội đã thay đổi so với lịch chuyến'],
    ['WORKFORCE_TEAM_SCHEDULE_MISMATCH:', 'Thời gian phân công của đội không còn khớp lịch chuyến'],
    ['WORKFORCE_TEAM_SHIP_MISMATCH:', 'Đội không áp dụng cho tàu hiện tại'],
    ['WORKFORCE_TEAM_SHIP_TYPE_MISMATCH:', 'Đội không áp dụng cho loại tàu hiện tại'],
    ['WORKFORCE_TEAM_SCOPE_MISMATCH:', 'Đội không khớp phạm vi hành trình'],
    ['WORKFORCE_TEAM_PASSENGER_CAPACITY_EXCEEDED:', 'Đội vượt ngưỡng sức chứa hành khách'],
    ['WORKFORCE_TEAM_CABIN_CAPACITY_EXCEEDED:', 'Đội vượt ngưỡng số cabin'],
    ['WORKFORCE_TEAM_DAYS_OUT_OF_RANGE:', 'Đội không khớp số ngày hành trình'],
  ]
  for (const [prefix, label] of teamPrefix) {
    if (code.startsWith(prefix)) {
      return `${label} (${code.slice(prefix.length)}).`
    }
  }

  if (/^[A-Z0-9_:=.,-]+$/.test(code)) {
    return 'Điều kiện sẵn sàng chưa đáp ứng theo quy định từ máy chủ. Vui lòng liên hệ Quản lý vận hành để kiểm tra.'
  }
  return code
}

export function collectTeamBlockers(
  team: Pick<TeamOption, 'blockers' | 'operationalBlockers' | 'planningBlockers'> &
    Partial<Pick<TeamOption, 'dataOrigin' | 'status'>>,
  allowPlanningContext: boolean,
): string[] {
  const isEstimateTeam =
    (team.dataOrigin ?? '').trim().toUpperCase() === 'ESTIMATE'
    || (team.status ?? '').trim().toUpperCase() === 'ESTIMATE'

  let raw: string[]
  if (!allowPlanningContext) {
    raw = team.operationalBlockers?.length
      ? [...team.operationalBlockers]
      : [...(team.blockers ?? [])]
  } else if (isEstimateTeam) {
    raw = team.planningBlockers?.length
      ? [...team.planningBlockers]
      : [...(team.operationalBlockers ?? []), ...(team.blockers ?? [])]
  } else {
    raw = team.operationalBlockers?.length
      ? [...team.operationalBlockers]
      : [...(team.blockers ?? [])]
  }

  return [...new Set(raw.map(item => item.trim()).filter(code => Boolean(code) && code !== 'TEAM_STATUS_ACTIVE'))]
}

export type WorkforceTeamSummary = {
  totalCount: number
  assignedCount: number
  eligibleCount: number
  operationalEligibleCount: number
  planningEligibleCount: number
  blockedTeamCount: number
  distinctBlockerCount: number
  unavailableTeams: TeamOption[]
  topBlockers: Array<{ reason: string; count: number }>
}

export function summarizeWorkforceTeams(
  teams: readonly TeamOption[],
  assignedTeamIds: ReadonlySet<string>,
  allowPlanningContext: boolean,
): WorkforceTeamSummary {
  let assignedCount = 0
  let eligibleCount = 0
  let operationalEligibleCount = 0
  let planningEligibleCount = 0
  const unavailableTeams: TeamOption[] = []
  const reasonCounts = new Map<string, number>()

  for (const team of teams) {
    if (assignedTeamIds.has(team.teamId)) {
      assignedCount += 1
      continue
    }
    if (isTeamSelectableInContext(team, allowPlanningContext)) {
      eligibleCount += 1
      const category = classifyTeamOption(team)
      if (category === 'OPERATIONAL') operationalEligibleCount += 1
      else if (category === 'PLANNING') planningEligibleCount += 1
    } else {
      unavailableTeams.push(team)
      const blockers = collectTeamBlockers(team, allowPlanningContext)
      const formatted = blockers.length > 0
        ? [...new Set(blockers.map(formatWorkforceBlocker))]
        : ['Đội chưa đáp ứng điều kiện sẵn sàng trong bối cảnh hiện tại của chuyến.']
      for (const reason of formatted) {
        reasonCounts.set(reason, (reasonCounts.get(reason) ?? 0) + 1)
      }
    }
  }

  const topBlockers = [...reasonCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'vi'))
    .slice(0, 4)
    .map(([reason, count]) => ({ reason, count }))

  return {
    totalCount: teams.length,
    assignedCount,
    eligibleCount,
    operationalEligibleCount,
    planningEligibleCount,
    blockedTeamCount: unavailableTeams.length,
    distinctBlockerCount: reasonCounts.size,
    unavailableTeams,
    topBlockers,
  }
}
