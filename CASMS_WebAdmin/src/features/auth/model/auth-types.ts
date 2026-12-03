import { isStaffWorkspacePath, ROLE_TO_WORKSPACE } from '@/shared/routing'

export const AUTH_ROLES = [
  'ADMIN', 'CRUISE_MANAGER', 'HR_MANAGER', 'SHIP_MANAGER', 'OPERATIONS_MANAGER', 'ACTIVITY_SERVICE_MANAGER', 'BOOKING_AGENT',
  'CHECKIN_STAFF', 'ONBOARD_STAFF', 'FINANCE_OFFICER', 'CUSTOMER_SERVICE', 'PASSENGER', 'POS',
] as const
export type Role = typeof AUTH_ROLES[number]
export type AuthUser = { id: string; username: string; email: string | null; roles: Role[] }
export type AuthSession = { accessToken: string; expiresAt: number; refreshAt: number; user: AuthUser }
export type AuthState = { status: 'loading' | 'anonymous' | 'authenticated' | 'expired'; session: AuthSession | null }

// Coarse navigation UX only. Backend remains the authority for every action.
export const isStaff = (user: AuthUser | null | undefined) =>
  Boolean(user?.roles.some((role) => Object.hasOwn(ROLE_TO_WORKSPACE, role)))
export const canSignIn = isStaff

export function safeStaffReturnTo(value: string | null): string | null {
  if (
    !value
    || !value.startsWith('/')
    || value.startsWith('//')
    || value.includes('\\')
    || [...value].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)
  ) {
    return null
  }
  try {
    const parsed = new URL(value, 'https://aurora.invalid')
    if (parsed.origin !== 'https://aurora.invalid' || !isStaffWorkspacePath(parsed.pathname)) return null
    if (parsed.pathname === '/login') return null
    // Guard against nested open redirects inside returnTo
    const nested = parsed.searchParams.get('returnTo')
    if (nested && (nested.includes('://') || nested.startsWith('//'))) return null
    return `${parsed.pathname}${parsed.search}${parsed.hash}`
  } catch {
    return null
  }
}

/** Backward-compatible alias for safeStaffReturnTo. */
export const safeAdminReturnTo = safeStaffReturnTo

// Only known local customer routes may be restored after authentication.
export function safeCustomerReturnTo(value: string | null): string | null {
  if (!value || value.includes('\\') || [...value].some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) return null
  try {
    const parsed = new URL(value, 'https://aurora.invalid')
    if (parsed.origin !== 'https://aurora.invalid' || !/^\/(?:cruises|booking|my-bookings)(?:\/|$)/.test(parsed.pathname)) return null
    return parsed.pathname + parsed.search + parsed.hash
  } catch { return null }
}
