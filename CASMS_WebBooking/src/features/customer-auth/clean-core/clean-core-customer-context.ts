import { createContext, useContext } from 'react'
import type { CleanCoreCustomerSession } from './clean-core-customer-iam'

export type CleanCoreCustomerAuthStatus = 'restoring' | 'anonymous' | 'authenticated' | 'expired'

export type CleanCoreCustomerAuthValue = {
  status: CleanCoreCustomerAuthStatus
  session: CleanCoreCustomerSession | null
  login: (username: string, password: string) => Promise<CleanCoreCustomerSession>
  logout: () => void
}

export const CleanCoreCustomerAuthContext = createContext<CleanCoreCustomerAuthValue | null>(null)

export function useCleanCoreCustomerAuth(): CleanCoreCustomerAuthValue {
  const ctx = useContext(CleanCoreCustomerAuthContext)
  if (!ctx) throw new Error('useCleanCoreCustomerAuth must be used inside CleanCoreCustomerAuthProvider.')
  return ctx
}
