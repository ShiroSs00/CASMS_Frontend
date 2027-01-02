import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  clearCleanCoreSession,
  getCleanCoreServerNowMs,
  hasRestorableCleanCoreSessionToken,
  subscribeCleanCoreUnauthorized,
} from '@/shared/api/clean-core-session'
import {
  CleanCoreCustomerAuthContext,
  type CleanCoreCustomerAuthStatus,
  type CleanCoreCustomerAuthValue,
} from './clean-core-customer-context'
import {
  loginCleanCorePassenger,
  restoreCleanCoreCustomerSession,
  type CleanCoreCustomerSession,
} from './clean-core-customer-iam'

/**
 * Clean Core customer auth provider (CC-FE-01E + FE-WB-02).
 * - Mirrors the access token strictly in tab-scoped `sessionStorage` (NEVER `localStorage`).
 * - On hard reload / direct URL load in the same tab, rehydrates via GET /api/auth/me
 *   before protected routes redirect to /login.
 * - No /auth/refresh or /auth/logout calls.
 */
export function CleanCoreCustomerAuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<CleanCoreCustomerAuthStatus>(() =>
    hasRestorableCleanCoreSessionToken() ? 'restoring' : 'anonymous',
  )
  const [session, setSession] = useState<CleanCoreCustomerSession | null>(null)

  useEffect(() => {
    return subscribeCleanCoreUnauthorized(() => {
      setSession(null)
      setStatus('expired')
    })
  }, [])

  useEffect(() => {
    if (!hasRestorableCleanCoreSessionToken()) return
    const controller = new AbortController()
    restoreCleanCoreCustomerSession({ signal: controller.signal })
      .then(restored => {
        if (controller.signal.aborted) return
        if (restored) {
          setSession(restored)
          setStatus('authenticated')
        } else {
          setSession(null)
          setStatus(prev => (prev === 'restoring' ? 'anonymous' : prev))
        }
      })
      .catch(() => {
        if (controller.signal.aborted) return
        setSession(null)
        setStatus(prev => (prev === 'restoring' ? 'anonymous' : prev))
      })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (!session?.expiresAtMs) return
    const MAX_TIMEOUT_MS = 2_147_483_647
    let timer = 0
    const schedule = () => {
      const remaining = session.expiresAtMs! - getCleanCoreServerNowMs()
      if (remaining <= 0) {
        clearCleanCoreSession()
        setSession(null)
        setStatus('expired')
        return
      }
      timer = window.setTimeout(schedule, Math.min(remaining, MAX_TIMEOUT_MS))
    }
    schedule()
    return () => window.clearTimeout(timer)
  }, [session])

  const login = useCallback(async (username: string, password: string) => {
    const nextSession = await loginCleanCorePassenger({ username, password })
    setSession(nextSession)
    setStatus('authenticated')
    return nextSession
  }, [])

  const logout = useCallback(() => {
    clearCleanCoreSession()
    setSession(null)
    setStatus('anonymous')
  }, [])

  const value = useMemo<CleanCoreCustomerAuthValue>(
    () => ({ status, session, login, logout }),
    [status, session, login, logout],
  )

  return <CleanCoreCustomerAuthContext.Provider value={value}>{children}</CleanCoreCustomerAuthContext.Provider>
}
