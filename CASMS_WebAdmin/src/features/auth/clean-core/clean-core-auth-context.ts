import { createContext, useContext } from 'react'
import type { CleanCoreStaffSession } from './clean-core-iam'

export type CleanCoreAuthStatus = 'restoring' | 'anonymous' | 'authenticated' | 'expired'

export type CleanCoreAuthContextValue = {
  status: CleanCoreAuthStatus
  session: CleanCoreStaffSession | null
  login: (username: string, password: string) => Promise<CleanCoreStaffSession>
  logout: () => void
}

export const CleanCoreAuthContext = createContext<CleanCoreAuthContextValue | null>(null)

export function useCleanCoreAuth(): CleanCoreAuthContextValue {
  const ctx = useContext(CleanCoreAuthContext)
  if (!ctx) throw new Error('useCleanCoreAuth must be used inside CleanCoreAuthProvider.')
  return ctx
}
