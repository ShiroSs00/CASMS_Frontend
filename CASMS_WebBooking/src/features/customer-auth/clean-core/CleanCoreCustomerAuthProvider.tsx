import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  clearCleanCoreSession,
  getCleanCoreServerNowMs,
  subscribeCleanCoreUnauthorized,
} from '@/shared/api/clean-core-session'
import {
  CleanCoreCustomerAuthContext,
  type CleanCoreCustomerAuthStatus,
  type CleanCoreCustomerAuthValue,
} from './clean-core-customer-context'
import {
  loginCleanCorePassenger,
  type CleanCoreCustomerSession,
} from './clean-core-customer-iam'

/**
 * Clean Core in-memory customer auth provider (CC-FE-01E).
 * - Never reads or writes sessionStorage/localStorage.
 * - Reload starts anonymous; no /auth/refresh or /auth/logout calls.
 */
export function CleanCoreCustomerAuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<CleanCoreCustomerAuthStatus>('anonymous')
  const [session, setSession] = useState<CleanCoreCustomerSession | null>(null)

  useEffect(() => {
    return subscribeCleanCoreUnauthorized(() => {
      setSession(null)
      setStatus('expired')
    })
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
