import { activeWorkspacePrefix } from '@/shared/routing'

export function safeBookingListReturn(value: string | null, currentPathname?: string): string {
  const fallback = `${activeWorkspacePrefix(currentPathname ?? window.location.pathname, 'booking-agent')}/bookings`
  if (!value || value.includes('\\')) return fallback
  try {
    const url = new URL(value, 'https://local.invalid')
    if (url.origin !== 'https://local.invalid') return fallback
    if (
      url.pathname === '/booking-agent/bookings'
      || url.pathname === '/finance/bookings'
      || url.pathname === '/checkin/bookings'
      || url.pathname === '/customer-service/bookings'
    ) {
      return url.pathname + url.search
    }
    if (url.pathname === '/admin/bookings') return fallback + url.search
    return fallback
  } catch {
    return fallback
  }
}

export const catalogReturn = safeBookingListReturn
