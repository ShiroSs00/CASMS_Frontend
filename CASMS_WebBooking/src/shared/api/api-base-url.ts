const DEFAULT_API_BASE_URL = '/api'

export function resolveApiBaseUrl(isProduction: boolean, configured?: string | null): string {
  // Production WebBooking is pinned to same-origin /api so Vercel rewrites proxy all API calls
  // cleanly and stale/malformed Vercel env values (e.g. "- https://..." or localhost) can never override it.
  if (isProduction) {
    return DEFAULT_API_BASE_URL
  }

  const trimmed = (configured ?? '').trim()
  if (!trimmed) {
    return DEFAULT_API_BASE_URL
  }

  if (/^[-*•]\s/.test(trimmed)) {
    throw new Error(`Invalid VITE_API_BASE_URL: accidental list prefix detected ("${trimmed}").`)
  }

  if (trimmed.startsWith('//')) {
    throw new Error('Invalid VITE_API_BASE_URL: protocol-relative URLs are not allowed.')
  }

  if (/\s/.test(trimmed) || trimmed.includes('\\') || trimmed.includes('?') || trimmed.includes('#')) {
    throw new Error('Invalid VITE_API_BASE_URL: whitespace, backslashes, query strings, and fragments are not allowed.')
  }

  if (trimmed.startsWith('/')) {
    const normalized = trimmed.replace(/\/+$/, '')
    if (!normalized || normalized.includes('..')) {
      throw new Error(`Invalid VITE_API_BASE_URL: malformed relative path ("${trimmed}").`)
    }
    return normalized
  }

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error(`Invalid VITE_API_BASE_URL: expected "/api" or an absolute http(s) URL ("${trimmed}").`)
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Invalid VITE_API_BASE_URL: unsupported protocol "${parsed.protocol}".`)
  }

  if (parsed.username || parsed.password) {
    throw new Error('Invalid VITE_API_BASE_URL: embedded credentials are not allowed.')
  }

  if (parsed.search || parsed.hash) {
    throw new Error('Invalid VITE_API_BASE_URL: query strings and fragments are not allowed.')
  }

  const normalizedPath = parsed.pathname.replace(/\/+$/, '')
  return `${parsed.origin}${normalizedPath}`
}
