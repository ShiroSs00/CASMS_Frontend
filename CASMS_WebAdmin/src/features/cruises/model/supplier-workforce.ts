import { ApiError } from '@/shared/api'
import { validateV3ManagerSelection, type V3ManagerDraft, type V3ManagerValidation } from './crm-v3-workflow'

export type WorkforceDuty = 'CAPTAIN' | 'SHIP_CREW' | 'HOUSEKEEPING'

export type WorkforcePersonOption = {
  userId: string
  fullName: string
}

export type WorkforceCompanyStaffOption = {
  userId: string
  fullName: string
  allowedRoles: string[]
}

export type WorkforceMemberOption = {
  memberId: string
  memberCode: string
  fullName: string
  positionCode: string
  credentialValidUntil: string | null
  selectable: boolean
  blockers: string[]
}

export type WorkforceOfferingOption = {
  offeringId: string
  supplierId: string
  supplierName: string
  duty: WorkforceDuty
  unitCost: number | string | null
  currency: string
  unit: string
  maxQuantity: number | null
  members: WorkforceMemberOption[]
}

export type WorkforceOptions = {
  managers: {
    finance: WorkforcePersonOption[]
    ship: WorkforcePersonOption[]
    operations: WorkforcePersonOption[]
  }
  companyStaff: WorkforceCompanyStaffOption[]
  offerings: WorkforceOfferingOption[]
}

export type WorkforceAssignmentDetail = {
  assignmentId: string
  offeringId: string
  supplierId: string
  duty: WorkforceDuty | null
  memberIds: string[]
  status: string
}

export type WorkforceAssignedManagers = {
  financeOfficerId: string | null
  shipManagerId: string | null
  operationsManagerId: string | null
}

export type WorkforceAssignedCompanyStaff = {
  userId: string
  roleInCruise: string
}

export type WorkforceSummary = {
  assignments: WorkforceAssignmentDetail[]
  managers: WorkforceAssignedManagers
  companyStaff: WorkforceAssignedCompanyStaff[]
  blockers: string[]
}

export type WorkforceAssignmentResult = {
  assignmentId: string
  offeringId: string
  duty: WorkforceDuty
  memberIds: string[]
}

export const WORKFORCE_DUTIES: readonly WorkforceDuty[] = ['CAPTAIN', 'SHIP_CREW', 'HOUSEKEEPING']

export const WORKFORCE_DUTY_LABELS: Record<WorkforceDuty, string> = {
  CAPTAIN: 'Thuyền trưởng',
  SHIP_CREW: 'Thủy thủ đoàn',
  HOUSEKEEPING: 'Nhân viên buồng phòng',
}

export const POSITION_CODE_LABELS: Record<string, string> = {
  CAPTAIN: 'Thuyền trưởng',
  DECK_OFFICER: 'Sĩ quan boong',
  DECK_HAND: 'Thủy thủ boong',
  CHIEF_ENGINEER: 'Máy trưởng',
  ENGINEER: 'Kỹ sư máy',
  HOUSEKEEPING: 'Nhân viên buồng phòng',
  HOUSEKEEPER: 'Nhân viên buồng phòng',
  STEWARD: 'Phục vụ buồng phòng',
  CHEF: 'Đầu bếp',
  COOK: 'Nhân viên bếp',
  SAFETY_OFFICER: 'Sĩ quan an toàn',
  SECURITY: 'Nhân viên an ninh',
  SHIP_CREW: 'Thủy thủ đoàn',
}

export const WORKFORCE_UNIT_LABELS: Record<string, string> = {
  DAY: 'ngày',
  TRIP: 'chuyến',
  CRUISE: 'chuyến',
  HOUR: 'giờ',
  SHIFT: 'ca',
  PERSON: 'người',
  PERSON_DAY: 'người/ngày',
  PACKAGE: 'gói',
}

export function formatWorkforcePosition(positionCode: string | null | undefined): string {
  if (!positionCode?.trim()) return 'Chưa xác định'
  const key = positionCode.trim().toUpperCase()
  return POSITION_CODE_LABELS[key] ?? positionCode.trim()
}

export function formatWorkforceUnit(unit: string | null | undefined): string {
  if (!unit?.trim()) return ''
  const key = unit.trim().toUpperCase()
  return WORKFORCE_UNIT_LABELS[key] ?? unit.trim()
}

export const COMPANY_STAFF_ROLE_LABELS: Record<string, string> = {
  ONBOARD_STAFF: 'Nhân viên phục vụ trên tàu',
  TOUR_GUIDE: 'Hướng dẫn viên du lịch',
  PORT_COORDINATOR: 'Điều phối viên cảng',
  BOOKING_AGENT: 'Nhân viên đặt chỗ',
  ACTIVITY_SERVICE_MANAGER: 'Quản lý dịch vụ & hoạt động',
  FINANCE_OFFICER: 'Phụ trách tài chính',
  SHIP_MANAGER: 'Quản lý tàu',
  OPERATIONS_MANAGER: 'Quản lý vận hành',
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_MEMBERS_PER_REQUEST = 200

const invalid = (message = 'Dữ liệu nhân lực từ máy chủ không đúng định dạng.') => new ApiError(message, 502)

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim())
}

function asObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid()
  return value as Record<string, unknown>
}

function asRequiredUuid(row: Record<string, unknown>, key: string): string {
  const val = row[key]
  if (!isUuid(val)) throw invalid()
  return val.trim()
}

function asOptionalUuid(row: Record<string, unknown>, key: string): string | null {
  const val = row[key]
  if (val == null) return null
  if (!isUuid(val)) throw invalid()
  return val.trim()
}

function asRequiredString(row: Record<string, unknown>, key: string): string {
  const val = row[key]
  if (typeof val !== 'string' || !val.trim()) throw invalid()
  return val.trim()
}

function asDuty(value: unknown): WorkforceDuty {
  if (value === 'CAPTAIN' || value === 'SHIP_CREW' || value === 'HOUSEKEEPING') return value
  throw invalid()
}

function asOptionalDuty(value: unknown): WorkforceDuty | null {
  if (value == null) return null
  return asDuty(value)
}

function asUnitCost(value: unknown): number | string | null {
  if (value == null) return null
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) throw invalid()
    return value
  }
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!/^\d+(?:\.\d+)?$/.test(trimmed)) throw invalid()
    return trimmed
  }
  throw invalid()
}

function decodePersonOption(value: unknown): WorkforcePersonOption {
  const row = asObject(value)
  return {
    userId: asRequiredUuid(row, 'userId'),
    fullName: asRequiredString(row, 'fullName'),
  }
}

export function decodeWorkforceOptions(value: unknown): WorkforceOptions {
  const root = asObject(value)
  const managersRaw = asObject(root.managers)
  if (!Array.isArray(managersRaw.finance) || !Array.isArray(managersRaw.ship) || !Array.isArray(managersRaw.operations)) {
    throw invalid()
  }
  if (!Array.isArray(root.companyStaff) || !Array.isArray(root.offerings)) {
    throw invalid()
  }

  const companyStaff: WorkforceCompanyStaffOption[] = root.companyStaff.map(item => {
    const row = asObject(item)
    if (!Array.isArray(row.allowedRoles) || !row.allowedRoles.every(r => typeof r === 'string' && r.trim().length > 0)) {
      throw invalid()
    }
    return {
      userId: asRequiredUuid(row, 'userId'),
      fullName: asRequiredString(row, 'fullName'),
      allowedRoles: row.allowedRoles.map(r => (r as string).trim()),
    }
  })

  const offerings: WorkforceOfferingOption[] = root.offerings.map(item => {
    const row = asObject(item)
    if (!Array.isArray(row.members)) throw invalid()
    const maxQty = row.maxQuantity == null
      ? null
      : (typeof row.maxQuantity === 'number' && Number.isSafeInteger(row.maxQuantity) && row.maxQuantity >= 1 ? row.maxQuantity : (() => { throw invalid() })())
    const members: WorkforceMemberOption[] = row.members.map(m => {
      const mRow = asObject(m)
      if (typeof mRow.selectable !== 'boolean') throw invalid()
      if (!Array.isArray(mRow.blockers) || !mRow.blockers.every(b => typeof b === 'string')) throw invalid()
      const cred = mRow.credentialValidUntil
      if (cred != null && (typeof cred !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(cred.trim()))) throw invalid()
      // Explicitly omit credentialReference even if ever present in payload
      return {
        memberId: asRequiredUuid(mRow, 'memberId'),
        memberCode: asRequiredString(mRow, 'memberCode'),
        fullName: asRequiredString(mRow, 'fullName'),
        positionCode: asRequiredString(mRow, 'positionCode'),
        credentialValidUntil: cred ? cred.trim() : null,
        selectable: mRow.selectable,
        blockers: [...(mRow.blockers as string[])],
      }
    })
    return {
      offeringId: asRequiredUuid(row, 'offeringId'),
      supplierId: asRequiredUuid(row, 'supplierId'),
      supplierName: asRequiredString(row, 'supplierName'),
      duty: asDuty(row.duty),
      unitCost: asUnitCost(row.unitCost),
      currency: asRequiredString(row, 'currency'),
      unit: asRequiredString(row, 'unit'),
      maxQuantity: maxQty,
      members,
    }
  })

  return {
    managers: {
      finance: managersRaw.finance.map(decodePersonOption),
      ship: managersRaw.ship.map(decodePersonOption),
      operations: managersRaw.operations.map(decodePersonOption),
    },
    companyStaff,
    offerings,
  }
}

export function decodeWorkforceSummary(value: unknown): WorkforceSummary {
  const root = asObject(value)
  if (!Array.isArray(root.assignments) || !Array.isArray(root.companyStaff) || !Array.isArray(root.blockers)) {
    throw invalid()
  }
  const managersRaw = asObject(root.managers)
  if (!root.blockers.every(b => typeof b === 'string' && b.trim().length > 0)) {
    throw invalid()
  }

  const assignments: WorkforceAssignmentDetail[] = root.assignments.map(item => {
    const row = asObject(item)
    if (!Array.isArray(row.memberIds) || !row.memberIds.every(isUuid)) throw invalid()
    return {
      assignmentId: asRequiredUuid(row, 'assignmentId'),
      offeringId: asRequiredUuid(row, 'offeringId'),
      supplierId: asRequiredUuid(row, 'supplierId'),
      duty: asOptionalDuty(row.duty),
      memberIds: (row.memberIds as string[]).map(id => id.trim()),
      status: asRequiredString(row, 'status'),
    }
  })

  const companyStaff: WorkforceAssignedCompanyStaff[] = root.companyStaff.map(item => {
    const row = asObject(item)
    return {
      userId: asRequiredUuid(row, 'userId'),
      roleInCruise: asRequiredString(row, 'roleInCruise'),
    }
  })

  return {
    assignments,
    managers: {
      financeOfficerId: asOptionalUuid(managersRaw, 'financeOfficerId'),
      shipManagerId: asOptionalUuid(managersRaw, 'shipManagerId'),
      operationsManagerId: asOptionalUuid(managersRaw, 'operationsManagerId'),
    },
    companyStaff,
    blockers: (root.blockers as string[]).map(b => b.trim()),
  }
}

export function decodeWorkforceAssignment(value: unknown): WorkforceAssignmentResult {
  const row = asObject(value)
  if (!Array.isArray(row.memberIds) || !row.memberIds.every(isUuid)) throw invalid()
  return {
    assignmentId: asRequiredUuid(row, 'assignmentId'),
    offeringId: asRequiredUuid(row, 'offeringId'),
    duty: asDuty(row.duty),
    memberIds: (row.memberIds as string[]).map(id => id.trim()),
  }
}

export function validateManagerSelection(draft: Partial<V3ManagerDraft> | null | undefined): V3ManagerValidation {
  const base = validateV3ManagerSelection(draft)
  if (!base.valid) return base
  const ids = [draft!.financeOfficerId!, draft!.shipManagerId!, draft!.operationsManagerId!]
  if (!ids.every(isUuid)) {
    return { valid: false, code: 'STAFFING_ASSIGNED_MANAGER_REQUIRED', reason: 'Mã người phụ trách không hợp lệ.' }
  }
  return { valid: true }
}

export function validateWorkforceSelection(params: {
  offering: WorkforceOfferingOption | null | undefined
  duty: WorkforceDuty
  selectedMemberIds: readonly string[]
  existingActiveAssignments: readonly WorkforceAssignmentDetail[]
}): { valid: boolean; reason?: string } {
  const { offering, duty, selectedMemberIds, existingActiveAssignments } = params
  if (!offering) return { valid: false, reason: 'Chọn nhà cung cấp và gói nhân lực trước khi xác nhận.' }
  if (offering.duty !== duty) return { valid: false, reason: 'Gói cung ứng không khớp nhóm nhân lực đang chọn.' }
  if (selectedMemberIds.length === 0) return { valid: false, reason: 'Chọn ít nhất một thành viên hợp lệ.' }
  if (selectedMemberIds.length > MAX_MEMBERS_PER_REQUEST) {
    return { valid: false, reason: `Chỉ được gửi tối đa ${MAX_MEMBERS_PER_REQUEST} thành viên trong một lần phân công.` }
  }
  if (new Set(selectedMemberIds).size !== selectedMemberIds.length) {
    return { valid: false, reason: 'Không được chọn trùng thành viên trong cùng yêu cầu.' }
  }
  if (duty === 'CAPTAIN') {
    if (selectedMemberIds.length !== 1) {
      return { valid: false, reason: 'Chuyến chỉ được bố trí đúng một thuyền trưởng.' }
    }
    const hasActiveCaptain = existingActiveAssignments.some(
      a => a.status !== 'CANCELLED' && a.duty === 'CAPTAIN' && a.memberIds.length > 0,
    )
    if (hasActiveCaptain) {
      return { valid: false, reason: 'Chuyến đã có thuyền trưởng đang phân công. Hãy hủy phân công nháp hiện tại trước khi chọn thuyền trưởng khác.' }
    }
  }
  if (offering.maxQuantity != null && selectedMemberIds.length > offering.maxQuantity) {
    return { valid: false, reason: `Gói cung ứng này cho phép tối đa ${offering.maxQuantity} thành viên trong một phân công.` }
  }
  const memberMap = new Map(offering.members.map(m => [m.memberId, m]))
  for (const id of selectedMemberIds) {
    const member = memberMap.get(id)
    if (!member) return { valid: false, reason: 'Thành viên được chọn không thuộc gói cung ứng này.' }
    if (!member.selectable) {
      const reason = member.blockers.length ? describeWorkforceBlocker(member.blockers[0]) : 'Thành viên hiện không đủ điều kiện phân công.'
      return { valid: false, reason }
    }
  }
  return { valid: true }
}

export function validateCompanyStaffSelection(params: {
  candidate: WorkforceCompanyStaffOption | null | undefined
  roleInCruise: string
  existingCompanyStaff: readonly WorkforceAssignedCompanyStaff[]
}): { valid: boolean; reason?: string } {
  const { candidate, roleInCruise, existingCompanyStaff } = params
  if (!candidate) return { valid: false, reason: 'Chọn nhân viên nội bộ.' }
  const role = roleInCruise.trim()
  if (!role || !candidate.allowedRoles.includes(role)) {
    return { valid: false, reason: 'Vai trò trong chuyến phải thuộc danh sách vai trò cho phép của nhân viên.' }
  }
  if (existingCompanyStaff.some(item => item.userId === candidate.userId)) {
    return { valid: false, reason: 'Nhân viên này đã được thêm vào chuyến.' }
  }
  return { valid: true }
}

export type GroupedWorkforceAssignments = {
  activeByDuty: Record<WorkforceDuty, WorkforceAssignmentDetail[]>
  activeUnclassified: WorkforceAssignmentDetail[]
  cancelled: WorkforceAssignmentDetail[]
}

export function groupWorkforceAssignments(summary: WorkforceSummary | null | undefined): GroupedWorkforceAssignments {
  const activeByDuty: Record<WorkforceDuty, WorkforceAssignmentDetail[]> = {
    CAPTAIN: [],
    SHIP_CREW: [],
    HOUSEKEEPING: [],
  }
  const activeUnclassified: WorkforceAssignmentDetail[] = []
  const cancelled: WorkforceAssignmentDetail[] = []

  for (const item of summary?.assignments ?? []) {
    if (item.status === 'CANCELLED') {
      cancelled.push(item)
      continue
    }
    if (item.duty && Object.hasOwn(activeByDuty, item.duty)) {
      activeByDuty[item.duty].push(item)
    } else {
      activeUnclassified.push(item)
    }
  }
  return { activeByDuty, activeUnclassified, cancelled }
}

export type WorkforceReadiness = {
  summaryVerified: boolean
  workforceReady: boolean
  inconsistent: boolean
  consistencyIssues: string[]
  managersAssignedCount: number
  externalGroupsSatisfiedCount: number
  externalHeadcount: number
  companyStaffCount: number
  blockers: string[]
}

export type WorkforceBlockerTarget = 'managers' | WorkforceDuty

export function resolveBlockerTarget(code: string): WorkforceBlockerTarget | null {
  switch (code) {
    case 'V3_FINANCE_OFFICER_REQUIRED':
    case 'V3_SHIP_MANAGER_REQUIRED':
    case 'V3_OPERATIONS_MANAGER_REQUIRED':
      return 'managers'
    case 'V3_CAPTAIN_REQUIRED':
      return 'CAPTAIN'
    case 'V3_SHIP_CREW_REQUIRED':
      return 'SHIP_CREW'
    case 'V3_HOUSEKEEPING_REQUIRED':
      return 'HOUSEKEEPING'
    default:
      return null
  }
}

export function resolveWorkforceReadiness(params: {
  summary: WorkforceSummary | null
  loading: boolean
  refreshing: boolean
  error: Error | null
  stale: boolean
  mutationPending: boolean
  mutationUncertain: boolean
}): WorkforceReadiness {
  const { summary, loading, refreshing, error, stale, mutationPending, mutationUncertain } = params
  const summaryVerified = Boolean(summary) && !loading && !refreshing && !error && !stale
  const managerIds = summary
    ? [summary.managers.financeOfficerId, summary.managers.shipManagerId, summary.managers.operationsManagerId].filter((id): id is string => Boolean(id))
    : []
  const distinctManagerCount = new Set(managerIds).size
  const grouped = groupWorkforceAssignments(summary)

  const activeCaptainIds = new Set(grouped.activeByDuty.CAPTAIN.flatMap(a => a.memberIds))
  const activeCrewIds = new Set(grouped.activeByDuty.SHIP_CREW.flatMap(a => a.memberIds))
  const activeHousekeepingIds = new Set(grouped.activeByDuty.HOUSEKEEPING.flatMap(a => a.memberIds))

  const externalGroupsSatisfiedCount = summary
    ? (['CAPTAIN', 'SHIP_CREW', 'HOUSEKEEPING'] as const).filter(duty => {
        const blockerCode = duty === 'CAPTAIN' ? 'V3_CAPTAIN_REQUIRED'
          : duty === 'SHIP_CREW' ? 'V3_SHIP_CREW_REQUIRED' : 'V3_HOUSEKEEPING_REQUIRED'
        const satisfied = duty === 'CAPTAIN'
          ? activeCaptainIds.size === 1
          : duty === 'SHIP_CREW'
            ? activeCrewIds.size >= 1
            : activeHousekeepingIds.size >= 1
        return satisfied && !summary.blockers.includes(blockerCode)
      }).length
    : 0

  const activeExternalMemberIds = new Set<string>()
  for (const duty of WORKFORCE_DUTIES) {
    for (const assignment of grouped.activeByDuty[duty]) {
      for (const id of assignment.memberIds) activeExternalMemberIds.add(id)
    }
  }
  for (const assignment of grouped.activeUnclassified) {
    for (const id of assignment.memberIds) activeExternalMemberIds.add(id)
  }

  const blockers = summary?.blockers ?? []
  const consistencyIssues: string[] = []
  if (summaryVerified && blockers.length === 0) {
    if (managerIds.length !== 3 || distinctManagerCount !== 3) {
      consistencyIssues.push('MANAGERS_INCONSISTENT')
    }
    if (activeCaptainIds.size !== 1) {
      consistencyIssues.push('CAPTAIN_COUNT_INCONSISTENT')
    }
    if (activeCrewIds.size < 1) {
      consistencyIssues.push('SHIP_CREW_MISSING')
    }
    if (activeHousekeepingIds.size < 1) {
      consistencyIssues.push('HOUSEKEEPING_MISSING')
    }
  }
  const inconsistent = consistencyIssues.length > 0
  const workforceReady = summaryVerified
    && blockers.length === 0
    && !inconsistent
    && !mutationPending
    && !mutationUncertain

  return {
    summaryVerified,
    workforceReady,
    inconsistent,
    consistencyIssues,
    managersAssignedCount: distinctManagerCount,
    externalGroupsSatisfiedCount,
    externalHeadcount: activeExternalMemberIds.size,
    companyStaffCount: summary?.companyStaff.length ?? 0,
    blockers,
  }
}

const BLOCKER_COPY: Record<string, string> = {
  V3_FINANCE_OFFICER_REQUIRED: 'Chưa bố trí người phụ trách Tài chính.',
  V3_SHIP_MANAGER_REQUIRED: 'Chưa bố trí Quản lý tàu.',
  V3_OPERATIONS_MANAGER_REQUIRED: 'Chưa bố trí Quản lý vận hành.',
  V3_CAPTAIN_REQUIRED: 'Chuyến cần được bố trí đúng một thuyền trưởng.',
  V3_SHIP_CREW_REQUIRED: 'Bổ sung thủy thủ đoàn.',
  V3_HOUSEKEEPING_REQUIRED: 'Bổ sung nhân viên buồng phòng.',
  MEMBER_INACTIVE: 'Nhân sự đã ngừng hoạt động.',
  CREDENTIAL_INVALID_OR_EXPIRED: 'Chứng chỉ không hợp lệ hoặc đã hết hạn.',
  SCHEDULE_OVERLAP: 'Nhân viên đã có lịch làm việc trùng với chuyến này.',
}

export function describeWorkforceBlocker(code: string): string {
  return BLOCKER_COPY[code] ?? 'Điều kiện nhân lực chưa đạt theo xác minh máy chủ. Vui lòng tải lại và kiểm tra.'
}

const MUTATION_ERROR_COPY: Record<string, string> = {
  STAFFING_ASSIGNED_MANAGER_REQUIRED: 'Cần chọn đủ 3 người phụ trách khác nhau cho Tài chính, Quản lý tàu và Quản lý vận hành.',
  CRUISE_WORKFORCE_INCOMPLETE: 'Chưa đủ đội nhân lực thuê ngoài (thuyền trưởng, thủy thủ đoàn, buồng phòng) trước khi bàn giao.',
  CRUISE_WORKFORCE_CAPTAIN_COUNT: 'Một chuyến chỉ được bố trí đúng một thuyền trưởng.',
  CRUISE_WORKFORCE_MEMBER_INVALID: 'Thành viên không thuộc nhà cung cấp/chức danh hợp lệ hoặc chứng chỉ đã hết hạn.',
  CRUISE_WORKFORCE_OVERLAP: 'Nhân lực vừa được phân công cho lịch khác. Vui lòng cập nhật danh sách.',
  CRUISE_WORKFORCE_OFFERING_INVALID: 'Gói cung ứng nhân lực không còn hợp lệ hoặc vượt quá số lượng tối đa.',
  CRUISE_WORKFORCE_SCOPE_FORBIDDEN: 'Chỉ người phụ trách chuyến đang chuẩn bị mới được chỉnh sửa nhân lực.',
}

export function describeWorkforceMutationError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code && MUTATION_ERROR_COPY[error.code]) return MUTATION_ERROR_COPY[error.code]
    if (error.status === 403) return 'Bạn không có quyền hoặc chuyến hiện đã khóa chỉnh sửa nhân lực.'
    if (error.status === 404) return 'Phân công hoặc chuyến khởi hành không còn tồn tại.'
    if (error.status === 409) return 'Dữ liệu nhân lực vừa thay đổi hoặc xung đột lịch. Hệ thống sẽ tải lại trạng thái mới nhất.'
    if (error.status === 422 && error.message.trim()) return error.message
    if (error.status === 400) return 'Dữ liệu gửi lên chưa hợp lệ. Vui lòng kiểm tra lại các trường đã chọn.'
    if (error.status >= 500) return 'Hệ thống gặp sự cố khi lưu nhân lực. Vui lòng tải lại để đối chiếu trước khi thử lại.'
  }
  if (error instanceof Error && error.message.trim()) return error.message
  return 'Chưa hoàn tất cập nhật nhân lực. Vui lòng tải lại để đối chiếu.'
}

export function formatWorkforceDate(iso: string | null | undefined): string {
  if (!iso) return 'Không áp dụng'
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim())
  if (!match) return 'Chưa xác định'
  return `${match[3]}/${match[2]}/${match[1]}`
}

export function formatWorkforceUnitCost(unitCost: number | string | null, currency: string, unit: string): string {
  if (unitCost == null) return 'Chưa cung cấp đơn giá'
  const numeric = typeof unitCost === 'number' ? unitCost : Number(unitCost)
  if (!Number.isFinite(numeric)) return 'Chưa xác minh đơn giá'
  const normalized = currency.trim().toUpperCase()
  const formatted = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: normalized === 'VND' ? 0 : 2 }).format(numeric)
  const unitLabel = formatWorkforceUnit(unit)
  const currencyDisplay = normalized === 'VND' ? '₫' : normalized
  return unitLabel ? `${formatted} ${currencyDisplay}/${unitLabel}` : `${formatted} ${currencyDisplay}`
}
