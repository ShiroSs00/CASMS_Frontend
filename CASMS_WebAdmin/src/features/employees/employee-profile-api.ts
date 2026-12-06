import { ApiError, apiRequest } from '@/shared/api'

export type EmployeeProfileOption = {
  readonly role: string
  readonly department: string
  readonly position: string
}

export type ProfileOptionsAccess = {
  readonly status?: string
  readonly roles?: readonly string[]
  readonly permissions?: readonly string[]
}

/**
 * Matches BE EmployeeAccountController#profileOptions:
 * @PreAuthorize("hasAnyRole('ADMIN','HR_MANAGER') and hasAnyAuthority('USER_READ','USER_CREATE')")
 */
export function canAccessEmployeeProfileOptions(access: ProfileOptionsAccess): boolean {
  if (access.status && access.status !== 'ready') return false
  const roles = access.roles ?? []
  const permissions = access.permissions ?? []
  const hasRole = roles.includes('ADMIN') || roles.includes('HR_MANAGER')
  const hasPermission = permissions.includes('USER_READ') || permissions.includes('USER_CREATE')
  return hasRole && hasPermission
}

export function decodeEmployeeProfileOptions(value: unknown): EmployeeProfileOption[] {
  if (!Array.isArray(value)) {
    throw new ApiError(
      'Danh mục bộ phận và chức vụ trả về không đúng định dạng.',
      502,
      'EMPLOYEE_PROFILE_OPTIONS_INVALID',
    )
  }
  const decoded: EmployeeProfileOption[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new ApiError(
        'Danh mục bộ phận và chức vụ chứa bản ghi không hợp lệ.',
        502,
        'EMPLOYEE_PROFILE_OPTIONS_INVALID',
      )
    }
    const record = item as Record<string, unknown>
    if (
      typeof record.role !== 'string' || !record.role.trim() ||
      typeof record.department !== 'string' || !record.department.trim() ||
      typeof record.position !== 'string' || !record.position.trim()
    ) {
      throw new ApiError(
        'Danh mục bộ phận và chức vụ thiếu thông tin vai trò, bộ phận hoặc chức vụ.',
        502,
        'EMPLOYEE_PROFILE_OPTIONS_INVALID',
      )
    }
    decoded.push({
      role: record.role,
      department: record.department,
      position: record.position,
    })
  }
  return decoded
}

export function employeeProfileOptionsQueryKey(
  userId: string | null | undefined,
  canLoad: boolean,
): string {
  return `employee-profile-options:${userId ?? 'anonymous'}:${canLoad}`
}

export async function getEmployeeProfileOptions(
  signal?: AbortSignal,
): Promise<EmployeeProfileOption[]> {
  const raw = await apiRequest<unknown>('/employees/profile-options', { signal })
  return decodeEmployeeProfileOptions(raw)
}
