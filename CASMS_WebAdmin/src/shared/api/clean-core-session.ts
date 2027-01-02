/**
 * Clean Core token & session generation isolation (CC-FE-01C / 01E + FE-ADM-01).
 * - Token lives in JS module memory and is mirrored ONLY to tab-scoped `sessionStorage`
 *   so hard reloads / direct URL visits in the same tab rehydrate cleanly via GET /api/auth/me.
 * - NEVER writes to `localStorage`, cookies, or URLs.
 * - Every login attempt, account switch, 401 unauthorized, or logout increments sessionGeneration,
 *   aborts in-flight requests, and clears `sessionStorage`.
 * - Stale 401 responses from an older generation are ignored and never log out a newer session.
 */

const SESSION_TOKEN_STORAGE_KEY = 'ocevie.admin.cc.token.v1'

let cleanCoreToken: string | null = null
let sessionGeneration = 0
let serverClockOffsetMs = 0
let hasServerClockSync = false
const activeControllers = new Set<AbortController>()
const unauthorizedListeners = new Set<() => void>()
const cleanupHooks = new Set<() => void>()

function getSafeSessionStorage(): Storage | null {
  try {
    const storage = globalThis.sessionStorage
    if (
      storage
      && typeof storage.getItem === 'function'
      && typeof storage.setItem === 'function'
      && typeof storage.removeItem === 'function'
    ) {
      return storage
    }
    return null
  } catch {
    return null
  }
}

function persistTabSessionToken(token: string | null): void {
  const storage = getSafeSessionStorage()
  if (!storage) return
  try {
    if (token) {
      storage.setItem(SESSION_TOKEN_STORAGE_KEY, token)
    } else {
      storage.removeItem(SESSION_TOKEN_STORAGE_KEY)
    }
  } catch {
    // Ignore storage restrictions (e.g. private browsing / quota errors)
  }
}

export function readPersistedCleanCoreAccessToken(nowMs: number = getCleanCoreServerNowMs()): string | null {
  const storage = getSafeSessionStorage()
  if (!storage) return null
  try {
    const raw = storage.getItem(SESSION_TOKEN_STORAGE_KEY)
    const token = typeof raw === 'string' ? raw.trim() : ''
    if (!token) return null
    const expMs = decodeJwtExpMs(token)
    if (expMs !== null && expMs <= nowMs) {
      storage.removeItem(SESSION_TOKEN_STORAGE_KEY)
      return null
    }
    return token
  } catch {
    return null
  }
}

export function hasRestorableCleanCoreSessionToken(): boolean {
  return Boolean(cleanCoreToken || readPersistedCleanCoreAccessToken())
}

export function recordCleanCoreServerDate(dateHeader: string | null | undefined, nowMs: number = Date.now()): void {
  if (!dateHeader) return
  const parsed = Date.parse(dateHeader)
  if (!Number.isFinite(parsed)) return
  serverClockOffsetMs = parsed - nowMs
  hasServerClockSync = true
}

export function getCleanCoreServerNowMs(nowMs: number = Date.now()): number {
  return hasServerClockSync ? nowMs + serverClockOffsetMs : nowMs
}

export function getCleanCoreAccessToken(): string | null {
  return cleanCoreToken
}

export function getCleanCoreSessionGeneration(): number {
  return sessionGeneration
}

export function beginCleanCoreAuthAttempt(): number {
  sessionGeneration += 1
  cleanCoreToken = null
  persistTabSessionToken(null)
  abortAllCleanCoreRequests()
  cleanupHooks.forEach(fn => {
    try { fn() } catch { /* ignore cleanup errors */ }
  })
  return sessionGeneration
}

/**
 * Starts a reload-restore attempt without wiping `sessionStorage` up-front,
 * so dev StrictMode unmount/remount aborts do not drop the stored token before `/auth/me` settles.
 */
export function beginCleanCoreSessionRestore(): number {
  sessionGeneration += 1
  cleanCoreToken = null
  abortAllCleanCoreRequests()
  return sessionGeneration
}

export function setCleanCoreAccessToken(token: string | null, expectedGeneration?: number): number {
  if (expectedGeneration !== undefined && expectedGeneration !== sessionGeneration) {
    return sessionGeneration
  }
  if (token === null) {
    return clearCleanCoreSession()
  }
  if (expectedGeneration === undefined) {
    sessionGeneration += 1
    abortAllCleanCoreRequests()
  }
  cleanCoreToken = token
  persistTabSessionToken(token)
  return sessionGeneration
}

export function clearCleanCoreSession(): number {
  sessionGeneration += 1
  cleanCoreToken = null
  persistTabSessionToken(null)
  abortAllCleanCoreRequests()
  cleanupHooks.forEach(fn => {
    try { fn() } catch { /* ignore cleanup errors */ }
  })
  return sessionGeneration
}

export function trackCleanCoreController(controller: AbortController): () => void {
  activeControllers.add(controller)
  return () => { activeControllers.delete(controller) }
}

function abortAllCleanCoreRequests(): void {
  activeControllers.forEach(controller => controller.abort())
  activeControllers.clear()
}

export function notifyCleanCoreUnauthorized(requestGeneration: number): void {
  if (requestGeneration !== sessionGeneration || cleanCoreToken === null) {
    return
  }
  clearCleanCoreSession()
  unauthorizedListeners.forEach(listener => {
    try { listener() } catch { /* isolate listener failures */ }
  })
}

export function subscribeCleanCoreUnauthorized(listener: () => void): () => void {
  unauthorizedListeners.add(listener)
  return () => { unauthorizedListeners.delete(listener) }
}

export function registerCleanCoreCleanupHook(hook: () => void): () => void {
  cleanupHooks.add(hook)
  return () => { cleanupHooks.delete(hook) }
}

/**
 * Decodes JWT `exp` claim (epoch ms) strictly for UX countdown / session-expiry hint.
 * NEVER treated as signature verification or authorization authority (BE is always authoritative).
 */
export function decodeJwtExpMs(token: string): number | null {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
    const binary = atob(padded)
    const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0))
    const json = new TextDecoder().decode(bytes)
    const payload: unknown = JSON.parse(json)
    if (typeof payload === 'object' && payload !== null && 'exp' in payload) {
      const exp = (payload as { exp?: unknown }).exp
      if (typeof exp === 'number' && Number.isFinite(exp) && exp > 0) {
        return exp * 1000
      }
    }
    return null
  } catch {
    return null
  }
}
