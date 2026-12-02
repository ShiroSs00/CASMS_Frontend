export const MISSING_EMPLOYEE_PROFILE_FALLBACK = 'Chưa cập nhật hồ sơ nhân viên'

export type EmployeeIdentityRef = {
  userId?: string
  fullName?: string | null
  username?: string | null
}

/**
 * OQ-13 (RESOLVED BY RULE): Employee.full_name is the primary display identity.
 * Never fabricate a real name from username, email prefix, or generated text.
 */
export function displayEmployeeName(person: EmployeeIdentityRef | null | undefined): string {
  const real = person?.fullName?.trim()
  if (real) return real
  return MISSING_EMPLOYEE_PROFILE_FALLBACK
}

export function displayEmployeeIdentityWithSecondary(person: EmployeeIdentityRef | null | undefined): {
  primary: string
  secondary: string | null
  hasProfileName: boolean
} {
  const real = person?.fullName?.trim()
  const username = person?.username?.trim() || null
  if (real) {
    return {
      primary: real,
      secondary: username && username !== real ? `@${username}` : null,
      hasProfileName: true,
    }
  }
  return {
    primary: MISSING_EMPLOYEE_PROFILE_FALLBACK,
    secondary: username ? `Tài khoản: ${username}` : null,
    hasProfileName: false,
  }
}

export type LeadershipMember = {
  userId: string
  fullName?: string | null
  username?: string | null
  role: string
}

export type OperationalLeadershipSummary = {
  operationsManagers: LeadershipMember[]
  captains: LeadershipMember[]
  hasOperationsManager: boolean
  hasCaptain: boolean
}

/**
 * OQ-05 (RESOLVED) + G05: OPERATIONS_MANAGER is strictly separate from CAPTAIN.
 * Assigning CAPTAIN never satisfies the G05 Operational Manager requirement.
 */
export function summarizeOperationalLeadership(
  staff: readonly LeadershipMember[],
): OperationalLeadershipSummary {
  const operationsManagers = staff.filter(member => member.role === 'OPERATIONS_MANAGER')
  const captains = staff.filter(member => member.role === 'CAPTAIN')
  return {
    operationsManagers,
    captains,
    hasOperationsManager: operationsManagers.length > 0,
    hasCaptain: captains.length > 0,
  }
}
