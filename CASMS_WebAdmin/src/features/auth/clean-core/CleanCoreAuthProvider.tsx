import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  clearCleanCoreSession,
  subscribeCleanCoreUnauthorized,
} from '@/shared/api/clean-core-session'
import {
  CleanCoreAuthContext,
  type CleanCoreAuthContextValue,
  type CleanCoreAuthStatus,
} from './clean-core-auth-context'
import {
  loginCleanCoreStaff,
  type CleanCoreStaffSession,
} from './clean-core-iam'

/**
 * Clean Core in-memory auth provider (CC-FE-01E).
 * - Never reads or writes localStorage/sessionStorage.
 * - Reload starts anonymous (user re-authenticates).
 * - No /auth/refresh or /auth/logout calls (Clean Core BE has no refresh/logout endpoints).
 */
export function CleanCoreAuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<CleanCoreAuthStatus>('anonymous')
  const [session, setSession] = useState<CleanCoreStaffSession | null>(null)

  useEffect(() => {
    return subscribeCleanCoreUnauthorized(() => {
      setSession(null)
      setStatus('expired')
    })
  }, [])

  // UX-only expiry notification timer derived from JWT `exp` claim (BE 401 remains authoritative).
  useEffect(() => {
    if (!session?.expiresAtMs) return
    const delay = Math.max(0, session.expiresAtMs - Date.now())
    const timer = window.setTimeout(() => {
      clearCleanCoreSession()
      setSession(null)
      setStatus('expired')
    }, delay)
    return () => window.clearTimeout(timer)
  }, [session])

  const login = useCallback(async (username: string, password: string) => {
    const nextSession = await loginCleanCoreStaff({ username, password })
    setSession(nextSession)
    setStatus('authenticated')
    return nextSession
  }, [])

  const logout = useCallback(() => {
    clearCleanCoreSession()
    setSession(null)
    setStatus('anonymous')
  }, [])

  const value = useMemo<CleanCoreAuthContextValue>(
    () => ({ status, session, login, logout }),
    [status, session, login, logout],
  )

  return <CleanCoreAuthContext.Provider value={value}>{children}</CleanCoreAuthContext.Provider>
}
