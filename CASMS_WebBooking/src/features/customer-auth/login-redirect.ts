const DEFAULT_CUSTOMER_NEXT_PATH = '/my-bookings'

const ALLOWED_MY_BOOKING_DETAIL =
  /^\/my-bookings\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const SENSITIVE_QUERY_KEYS = new Set([
  'token',
  'access_token',
  'accesstoken',
  'password',
  'temp_password',
  'temppassword',
  'activationtoken',
  'activation_token',
  'guesttoken',
  'guest_token',
  'x-guest-token',
  'email',
  'phone',
  'phonenumber',
  'phone_number',
  'secret',
])

/**
 * Validates and normalizes the `next` login redirect parameter against an
 * explicit allowlist of same-origin customer booking routes.
 * Rejects protocol-relative URLs, backslashes, encoded separators, external
 * schemes, login/activation redirect loops, unsupported routes, and sensitive
 * query parameters.
 */
function hasControlOrBackslash(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code < 0x20 || code === 0x7f || code === 0x5c) return true
  }
  return false
}

export function safeNextPath(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return DEFAULT_CUSTOMER_NEXT_PATH
  const trimmed = raw.trim()
  if (!trimmed || trimmed !== raw) return DEFAULT_CUSTOMER_NEXT_PATH
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return DEFAULT_CUSTOMER_NEXT_PATH
  if (hasControlOrBackslash(trimmed)) return DEFAULT_CUSTOMER_NEXT_PATH
  if (/%2f|%5c|%00|%0a|%0d/i.test(trimmed)) return DEFAULT_CUSTOMER_NEXT_PATH
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return DEFAULT_CUSTOMER_NEXT_PATH

  let parsed: URL
  try {
    parsed = new URL(trimmed, 'https://ocevie.invalid')
  } catch {
    return DEFAULT_CUSTOMER_NEXT_PATH
  }

  if (parsed.origin !== 'https://ocevie.invalid') return DEFAULT_CUSTOMER_NEXT_PATH
  if (parsed.username || parsed.password || parsed.hash) return DEFAULT_CUSTOMER_NEXT_PATH

  const pathname = parsed.pathname
  if (
    pathname === '/login'
    || pathname.startsWith('/login/')
    || pathname === '/activate'
    || pathname.startsWith('/activate/')
    || pathname === '/activate-passenger'
    || pathname.startsWith('/activate-passenger/')
    || pathname === '/activate-booking-account'
    || pathname.startsWith('/activate-booking-account/')
  ) {
    return DEFAULT_CUSTOMER_NEXT_PATH
  }

  for (const key of parsed.searchParams.keys()) {
    if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
      return DEFAULT_CUSTOMER_NEXT_PATH
    }
  }

  if (pathname === '/my-bookings') {
    return '/my-bookings'
  }
  if (ALLOWED_MY_BOOKING_DETAIL.test(pathname)) {
    return pathname
  }

  return DEFAULT_CUSTOMER_NEXT_PATH
}

/**
 * Sanitizes an optional booking reference shown as UX context on the login
 * screen. Booking reference is never used for authorization.
 */
export function safeLoginReference(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return ''
  const cleaned = raw.trim()
  if (!cleaned || cleaned.length > 64 || !/^[A-Za-z0-9_-]+$/.test(cleaned)) return ''
  return cleaned
}
