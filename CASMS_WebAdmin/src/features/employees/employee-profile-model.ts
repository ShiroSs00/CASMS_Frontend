import { ApiError } from '@/shared/api'
import type { EmployeeProfileOption } from './employee-profile-api'
import type { EmployeeView } from './employee-model'

export type EmployeeProfilePair = {
  readonly department: string | null
  readonly position: string | null
}

export type RoleChangeReconciliation = {
  readonly department: string
  readonly position: string
  readonly cleared: boolean
  readonly clearedFields: readonly ('department' | 'position')[]
}

export function getDepartmentsForRoles(
  options: readonly EmployeeProfileOption[],
  roles: readonly string[],
): string[] {
  if (!roles.length || !options.length) return []
  const roleSet = new Set(roles)
  const seen = new Set<string>()
  const result: string[] = []
  for (const option of options) {
    if (!roleSet.has(option.role)) continue
    if (!seen.has(option.department)) {
      seen.add(option.department)
      result.push(option.department)
    }
  }
  return result
}

export function getPositionsForDepartment(
  options: readonly EmployeeProfileOption[],
  roles: readonly string[],
  department: string | null | undefined,
): string[] {
  if (!roles.length || !options.length || !department) return []
  const roleSet = new Set(roles)
  const seen = new Set<string>()
  const result: string[] = []
  for (const option of options) {
    if (!roleSet.has(option.role)) continue
    if (option.department !== department) continue
    if (!seen.has(option.position)) {
      seen.add(option.position)
      result.push(option.position)
    }
  }
  return result
}

export function findMatchingProfileOption(
  options: readonly EmployeeProfileOption[],
  roles: readonly string[],
  department: string | null | undefined,
  position: string | null | undefined,
): EmployeeProfileOption | null {
  if (!roles.length || !options.length || !department || !position) return null
  const roleSet = new Set(roles)
  for (const option of options) {
    if (
      roleSet.has(option.role) &&
      option.department === department &&
      option.position === position
    ) {
      return option
    }
  }
  return null
}

function isBlank(value: string | null | undefined): boolean {
  return value == null || value.trim().length === 0
}

/**
 * BR-MF1-01..04:
 * - Both department and position blank/null -> valid (empty profile).
 * - Only one present -> invalid.
 * - Both present -> must match a single (role, department, position) tuple in BE catalog
 *   for at least one of the employee's roles (never cross-combining across tuples).
 */
export function isValidProfileSelection(
  options: readonly EmployeeProfileOption[],
  roles: readonly string[],
  department: string | null | undefined,
  position: string | null | undefined,
): boolean {
  const deptBlank = isBlank(department)
  const posBlank = isBlank(position)
  if (deptBlank && posBlank) return true
  if (deptBlank || posBlank) return false
  return findMatchingProfileOption(options, roles, department, position) !== null
}

export function isHistoricalProfileOutsideCatalog(
  options: readonly EmployeeProfileOption[],
  roles: readonly string[],
  profile: EmployeeProfilePair,
): boolean {
  if (isBlank(profile.department) && isBlank(profile.position)) return false
  return !isValidProfileSelection(options, roles, profile.department, profile.position)
}

export function reconcileProfileOnRoleChange(
  options: readonly EmployeeProfileOption[],
  nextRole: string,
  currentDepartment: string,
  currentPosition: string,
): RoleChangeReconciliation {
  if (!nextRole) {
    const clearedFields: ('department' | 'position')[] = []
    if (currentDepartment) clearedFields.push('department')
    if (currentPosition) clearedFields.push('position')
    return {
      department: '',
      position: '',
      cleared: clearedFields.length > 0,
      clearedFields,
    }
  }
  const roles = [nextRole]
  if (
    currentDepartment &&
    currentPosition &&
    findMatchingProfileOption(options, roles, currentDepartment, currentPosition)
  ) {
    return {
      department: currentDepartment,
      position: currentPosition,
      cleared: false,
      clearedFields: [],
    }
  }
  const allowedDepartments = getDepartmentsForRoles(options, roles)
  if (currentDepartment && allowedDepartments.includes(currentDepartment)) {
    const allowedPositions = getPositionsForDepartment(options, roles, currentDepartment)
    if (currentPosition && allowedPositions.includes(currentPosition)) {
      return {
        department: currentDepartment,
        position: currentPosition,
        cleared: false,
        clearedFields: [],
      }
    }
    return {
      department: currentDepartment,
      position: '',
      cleared: Boolean(currentPosition),
      clearedFields: currentPosition ? ['position'] : [],
    }
  }
  const clearedFields: ('department' | 'position')[] = []
  if (currentDepartment) clearedFields.push('department')
  if (currentPosition) clearedFields.push('position')
  return {
    department: '',
    position: '',
    cleared: clearedFields.length > 0,
    clearedFields,
  }
}

/**
 * BR-MF1-05..07:
 * When profileChanged is false, return the exact stored department & position
 * without trimming, case-folding, or converting empty string to null.
 * Backend compares before/after with Objects.equals to compute profileChanged.
 */
export function resolveEmployeeProfilePayload(
  originalProfile: EmployeeProfilePair,
  selectedProfile: EmployeeProfilePair,
  profileChanged: boolean,
): EmployeeProfilePair {
  if (!profileChanged) {
    return {
      department: originalProfile.department,
      position: originalProfile.position,
    }
  }
  const nextDepartment = selectedProfile.department === '' ? null : selectedProfile.department
  const nextPosition = selectedProfile.position === '' ? null : selectedProfile.position
  return {
    department: nextDepartment,
    position: nextPosition,
  }
}

export function validateAssignableRoleSelection(
  role: string,
  assignableRoles: readonly string[],
): string | undefined {
  if (!role) return 'Vui lòng chọn vai trò.'
  if (!assignableRoles.length || !assignableRoles.includes(role)) {
    return 'Vai trò đã chọn không thuộc danh sách vai trò được phép phân công.'
  }
  return undefined
}

export function validateProfilePairSelection(
  options: readonly EmployeeProfileOption[],
  roles: readonly string[],
  department: string | null | undefined,
  position: string | null | undefined,
): { department?: string; position?: string } {
  const deptBlank = isBlank(department)
  const posBlank = isBlank(position)
  if (deptBlank && posBlank) return {}
  if (deptBlank && !posBlank) {
    return { department: 'Vui lòng chọn bộ phận tương ứng với chức vụ đã chọn.' }
  }
  if (!deptBlank && posBlank) {
    return { position: 'Vui lòng chọn chức vụ thuộc bộ phận đã chọn.' }
  }
  if (!findMatchingProfileOption(options, roles, department, position)) {
    return {
      department: 'Bộ phận và chức vụ không tạo thành cặp hợp lệ cho vai trò này.',
      position: 'Vui lòng chọn lại bộ phận và chức vụ từ danh mục hiện hành.',
    }
  }
  return {}
}

export type EmployeeCreatePayload = {
  employeeCode: string
  fullName: string
  email: string
  phone: string | null
  gender: string | null
  dateOfBirth: string | null
  address: string | null
  department: string | null
  position: string | null
  role: string
}

export type EmployeeUpdatePayload = {
  fullName: string
  email: string
  phone: string | null
  gender: string | null
  dateOfBirth: string | null
  address: string | null
  department: string | null
  position: string | null
}

export function buildEmployeeCreateBody(input: {
  employeeCode: string
  fullName: string
  email: string
  phone: string
  gender: string
  dateOfBirth: string
  address: string
  department: string | null
  position: string | null
  role: string
}): EmployeeCreatePayload {
  return {
    employeeCode: input.employeeCode.trim(),
    fullName: input.fullName.trim(),
    email: input.email.trim(),
    phone: input.phone.trim() || null,
    gender: input.gender.trim() || null,
    dateOfBirth: input.dateOfBirth.trim() || null,
    address: input.address.trim() || null,
    department: input.department || null,
    position: input.position || null,
    role: input.role,
  }
}

export function buildEmployeeUpdateBody(input: {
  fullName: string
  email: string
  phone: string
  gender: string
  dateOfBirth: string
  address: string
  originalProfile: EmployeeProfilePair
  selectedProfile: EmployeeProfilePair
  profileChanged: boolean
}): EmployeeUpdatePayload {
  const profile = resolveEmployeeProfilePayload(
    input.originalProfile,
    input.selectedProfile,
    input.profileChanged,
  )
  return {
    fullName: input.fullName.trim(),
    email: input.email.trim(),
    phone: input.phone.trim() || null,
    gender: input.gender.trim() || null,
    dateOfBirth: input.dateOfBirth.trim() || null,
    address: input.address.trim() || null,
    department: profile.department,
    position: profile.position,
  }
}

export function verifyEmployeeMutationResponse(
  actual: unknown,
  expected: {
    employeeId?: string
    fullName: string
    email: string
    role?: string
    department: string | null
    position: string | null
  },
): EmployeeView {
  if (!actual || typeof actual !== 'object' || Array.isArray(actual)) {
    throw new ApiError('Hệ thống trả về dữ liệu hồ sơ nhân viên không hợp lệ.', 502)
  }
  const view = actual as Partial<EmployeeView>
  if (
    typeof view.employeeId !== 'string' ||
    typeof view.userId !== 'string' ||
    typeof view.employeeCode !== 'string' ||
    typeof view.fullName !== 'string' ||
    typeof view.email !== 'string' ||
    typeof view.status !== 'string' ||
    !Array.isArray(view.roles)
  ) {
    throw new ApiError('Hệ thống trả về thiếu thông tin bắt buộc của hồ sơ nhân viên.', 502)
  }
  if (expected.employeeId && view.employeeId !== expected.employeeId) {
    throw new ApiError('Mã hồ sơ nhân viên trả về không khớp yêu cầu cập nhật.', 502)
  }
  if (view.email.trim().toLowerCase() !== expected.email.trim().toLowerCase()) {
    throw new ApiError('Email nhân viên trả về chưa khớp với dữ liệu đã gửi.', 502)
  }
  if (expected.role && !view.roles.includes(expected.role)) {
    throw new ApiError('Vai trò nhân viên trả về không khớp với vai trò đã chọn.', 502)
  }
  const actualDept = view.department ?? null
  const actualPos = view.position ?? null
  if (actualDept !== expected.department || actualPos !== expected.position) {
    throw new ApiError('Thông tin bộ phận hoặc chức vụ đã lưu không khớp với dữ liệu đã gửi.', 502)
  }
  return view as EmployeeView
}
