import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  clearCleanCoreSession,
  getCleanCoreServerNowMs,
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
  // Uses server-calibrated clock and clamps to 32-bit signed int max to avoid immediate timer overflow.
  useEffect(() => {
    if (!session?.expiresAtMs) return
    const MAX_TIMEOUT_MS = 2_147_483_647
    let timer: number | undefined
    const schedule = () => {
      const remaining = session.expiresAtMs! - getCleanCoreServerNowMs()
      if (remaining <= 0) {
        clearCleanCoreSession()
        setSession(null)
        setStatus('expired')
        return
      }
      if (remaining > MAX_TIMEOUT_MS) {
        timer = window.setTimeout(schedule, MAX_TIMEOUT_MS)
        return
      }
      timer = window.setTimeout(() => {
        clearCleanCoreSession()
        setSession(null)
        setStatus('expired')
      }, remaining)
    }
    schedule()
    return () => {
      if (timer !== undefined) window.clearTimeout(timer)
    }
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
