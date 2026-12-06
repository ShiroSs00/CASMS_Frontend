export type UserLookup = { id: string; displayName?: string; username: string; status: string; roles?: string[]; capabilityLabel?: string }
export type EmployeeView = {
  employeeId: string
  userId: string
  employeeCode: string
  fullName: string
  email: string
  phone?: string | null
  gender?: string | null
  dateOfBirth?: string | null
  address?: string | null
  department?: string | null
  position?: string | null
  status: string
  roles: string[]
}

export type EmployeeProfileOption = { role: string; department: string; position: string }
export type EmployeeProfileInput = Pick<EmployeeView, 'fullName' | 'email' | 'phone' | 'gender' | 'dateOfBirth' | 'address' | 'department' | 'position'>

export function isInternalEmployee(employee: EmployeeView) {
  return !employee.roles.includes('ADMIN') && employee.roles.some(role => activeFilterRoles.some(internalRole => internalRole === role))
}

export function sameEmployeeFields(employee: EmployeeView, expected: EmployeeProfileInput) {
  return employee.fullName === expected.fullName
    && employee.email.toLowerCase() === expected.email.toLowerCase()
    && (employee.phone ?? null) === (expected.phone ?? null)
    && (employee.gender ?? null) === (expected.gender ?? null)
    && (employee.dateOfBirth ?? null) === (expected.dateOfBirth ?? null)
    && (employee.address ?? null) === (expected.address ?? null)
    && (employee.department ?? null) === (expected.department ?? null)
    && (employee.position ?? null) === (expected.position ?? null)
}

export function validEmployeeOrganization(options: EmployeeProfileOption[], department: string | null, position: string | null) {
  return (!department && !position) || options.some(option => option.department === department && option.position === position)
}

export { roleLabels } from '@/shared/i18n/role-labels'

export const activeFilterRoles = [
  'ADMIN',
  'CRUISE_MANAGER',
  'SHIP_MANAGER',
  'HR_MANAGER',
  'OPERATIONS_MANAGER',
  'ACTIVITY_SERVICE_MANAGER',
  'ONBOARD_STAFF',
  'BOOKING_AGENT',
  'FINANCE_OFFICER',
] as const

export const roleCodePrefixes: Record<string, string> = {
  ADMIN: 'ADM',
  CRUISE_MANAGER: 'CRM',
  SHIP_MANAGER: 'SHP',
  HR_MANAGER: 'HRM',
  OPERATIONS_MANAGER: 'OPS',
  ACTIVITY_SERVICE_MANAGER: 'ASM',
  ONBOARD_STAFF: 'OBS',
  BOOKING_AGENT: 'BKA',
  FINANCE_OFFICER: 'FIN',
}

export const CUSTOM_OPTION = '__CUSTOM__'

export const departmentPositions: Record<string, string[]> = {
  'Quản trị hệ thống': ['Quản trị viên hệ thống', 'Kỹ sư vận hành hệ thống'],
  'Điều hành & Vận hành': ['Quản lý vận hành', 'Điều phối viên vận hành'],
  'Quản lý lịch trình': ['Quản lý lịch trình', 'Chuyên viên lập lịch trình'],
  'Quản lý đội tàu': ['Quản lý tàu', 'Kỹ sư kỹ thuật tàu'],
  'Quản lý nhân sự': ['Quản lý nhân sự', 'Chuyên viên nhân sự'],
  'Hoạt động & Dịch vụ': ['Quản lý hoạt động & dịch vụ', 'Điều phối dịch vụ trên tàu'],
  'Dịch vụ trên tàu': ['Nhân viên trên tàu', 'Tổ trưởng phục vụ trên tàu'],
  'Kinh doanh & Đặt chỗ': ['Nhân viên đặt chỗ', 'Chuyên viên tư vấn hành trình'],
  'Tài chính & Kế toán': ['Nhân viên tài chính', 'Kế toán đối soát'],
}

export const hrDepartmentList = [
  'Dịch vụ trên tàu',
  'Quản lý đội tàu',
  'Hoạt động & Dịch vụ',
  'Kinh doanh & Đặt chỗ',
  'Tài chính & Kế toán',
] as const
export const departmentList = Object.keys(departmentPositions)
export const EMPLOYEE_CODE_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,49}$/

export const statusLabels: Record<string, { label: string; tone: 'success' | 'warning' | 'error' | 'neutral' }> = {
  ACTIVE: { label: 'Đang hoạt động', tone: 'success' },
  PENDING_ACTIVATION: { label: 'Chờ kích hoạt', tone: 'warning' },
  INACTIVE: { label: 'Đã vô hiệu hóa', tone: 'neutral' },
  LOCKED: { label: 'Đã khóa', tone: 'error' },
  DISABLED: { label: 'Đã vô hiệu hóa', tone: 'neutral' },
}

export const genderLabels: Record<string, string> = {
  MALE: 'Nam',
  FEMALE: 'Nữ',
  OTHER: 'Khác',
}

export function formatGender(value: string | null | undefined): string {
  if (!value?.trim()) return 'Chưa cập nhật'
  return genderLabels[value.trim()] ?? value.trim()
}

export function resolveAccountStatusBadge(
  employeeStatus: string | null,
  linkedAccountStatus: string | null | undefined,
): { label: string; tone: 'success' | 'warning' | 'error' | 'neutral' } {
  if (!linkedAccountStatus) {
    return { label: 'Chưa xác định', tone: 'neutral' }
  }
  if (employeeStatus === 'PENDING_ACTIVATION' && linkedAccountStatus === 'DISABLED') {
    return { label: 'Chưa kích hoạt', tone: 'warning' }
  }
  if (linkedAccountStatus === 'ACTIVE') {
    return { label: 'Đang hoạt động', tone: 'success' }
  }
  if (linkedAccountStatus === 'LOCKED') {
    return { label: 'Đã khóa', tone: 'error' }
  }
  if (linkedAccountStatus === 'DISABLED') {
    return { label: 'Đã vô hiệu hóa', tone: 'neutral' }
  }
  return { label: 'Chưa xác định', tone: 'neutral' }
}

/**
 * Presentation mapping combining independent Employee status & User account status
 * into a single scannable status column for HR list without hiding mismatches.
 */
export function resolveUnifiedEmployeeStatus(
  employeeStatus: string,
  linkedAccountStatus: string | null | undefined,
): { label: string; tone: 'success' | 'warning' | 'error' | 'neutral'; note: string | null } {
  if (!linkedAccountStatus) {
    const base = statusLabels[employeeStatus] ?? { label: employeeStatus, tone: 'neutral' as const }
    return { label: base.label, tone: base.tone, note: 'Tài khoản chưa xác định' }
  }
  if (employeeStatus === 'ACTIVE' && linkedAccountStatus === 'ACTIVE') {
    return { label: 'Đang hoạt động', tone: 'success', note: null }
  }
  if (employeeStatus === 'PENDING_ACTIVATION' && linkedAccountStatus === 'DISABLED') {
    return { label: 'Chờ kích hoạt', tone: 'warning', note: null }
  }
  if (employeeStatus === 'INACTIVE' && linkedAccountStatus === 'DISABLED') {
    return { label: 'Đã vô hiệu hóa', tone: 'neutral', note: null }
  }
  if (linkedAccountStatus === 'LOCKED') {
    return {
      label: 'Tài khoản đã khóa',
      tone: 'error',
      note: employeeStatus === 'INACTIVE' ? 'Hồ sơ đã vô hiệu hóa' : null,
    }
  }
  if (employeeStatus === 'ACTIVE' && linkedAccountStatus === 'DISABLED') {
    return { label: 'Tài khoản bị vô hiệu hóa', tone: 'warning', note: 'Hồ sơ đang hoạt động' }
  }
  if (employeeStatus === 'INACTIVE' && linkedAccountStatus === 'ACTIVE') {
    return { label: 'Đã vô hiệu hóa', tone: 'warning', note: 'Tài khoản vẫn đang mở' }
  }
  const empMeta = statusLabels[employeeStatus] ?? { label: employeeStatus, tone: 'neutral' as const }
  const accMeta = resolveAccountStatusBadge(employeeStatus, linkedAccountStatus)
  return { label: empMeta.label, tone: empMeta.tone, note: `Tài khoản: ${accMeta.label}` }
}

export function validateDateOfBirth(value: string): string | undefined {
  const trimmed = value.trim()
  if (!trimmed) return undefined
  const parsed = Date.parse(trimmed)
  if (!Number.isFinite(parsed)) return 'Ngày sinh chưa hợp lệ.'
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  if (parsed >= today.getTime()) return 'Ngày sinh phải trước ngày hiện tại.'
  return undefined
}

/** Format ISO date (yyyy-MM-dd) to dd/MM/yyyy without timezone shifting. */
export function formatIsoDateToVn(value: string | null | undefined): string {
  const trimmed = value?.trim()
  if (!trimmed) return 'Chưa cập nhật'
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed)
  if (match) return `${match[3]}/${match[2]}/${match[1]}`
  return trimmed
}

export function employeeInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean)
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toLocaleUpperCase('vi')
  }
  return fullName.trim().slice(0, 2).toLocaleUpperCase('vi') || 'NV'
}

export type UnifiedStaffRow =
  | {
      kind: 'employee'
      key: string
      primaryName: string
      secondaryLine: string
      roleCodes: string[]
      roleText: string
      orgText: string
      status: string
      employee: EmployeeView
    }
  | {
      kind: 'account'
      key: string
      primaryName: string
      secondaryLine: string
      roleCodes: string[]
      roleText: string
      orgText: string
      status: string
      user: UserLookup
    }

export function accountStatus(status: string) {
  return statusLabels[status] ?? { label: status, tone: 'neutral' as const }
}

export function validatePhone(value: string): string | undefined {
  const trimmed = value.trim()
  if (!trimmed) return undefined
  if (trimmed.length > 30) return 'Số điện thoại tối đa 30 ký tự.'
  return undefined
}

export function suggestEmployeeCode(roleCode: string, existing: EmployeeView[]): string {
  const prefix = `NV-${roleCodePrefixes[roleCode] ?? 'STAFF'}-`
  const used = new Set(existing.map(item => item.employeeCode.toUpperCase()))
  for (let i = 1; i <= 999; i++) {
    const candidate = `${prefix}${String(i).padStart(2, '0')}`
    if (!used.has(candidate)) return candidate
  }
  return `${prefix}${Date.now().toString().slice(-4)}`
}

export function resolveOrgSelectState(dept: string | null | undefined, pos: string | null | undefined) {
  const cleanDept = dept?.trim() ?? ''
  const cleanPos = pos?.trim() ?? ''
  const isKnownDept = Boolean(cleanDept && Object.hasOwn(departmentPositions, cleanDept))
  const deptSelect = !cleanDept ? '' : isKnownDept ? cleanDept : CUSTOM_OPTION
  const deptCustom = isKnownDept ? '' : cleanDept
  const knownPositions = isKnownDept ? departmentPositions[cleanDept] : []
  const isKnownPos = Boolean(cleanPos && knownPositions.includes(cleanPos))
  const posSelect = !cleanPos ? '' : isKnownPos ? cleanPos : CUSTOM_OPTION
  const posCustom = isKnownPos ? '' : cleanPos
  return { deptSelect, deptCustom, posSelect, posCustom }
}

export type EmployeeFieldErrors = {
  employeeCode?: string
  fullName?: string
  email?: string
  phone?: string
  gender?: string
  dateOfBirth?: string
  address?: string
  department?: string
  position?: string
  role?: string
}
