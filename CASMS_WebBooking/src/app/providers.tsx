import { useMemo } from 'react'
import { RouterProvider } from 'react-router/dom'
import { CleanCoreCustomerAuthProvider } from '@/features/customer-auth/clean-core'
import { createCleanCoreBookingRouter } from './clean-core-router'

export function AppProviders() {
  const cleanCoreRouter = useMemo(() => createCleanCoreBookingRouter(), [])
  return (
    <CleanCoreCustomerAuthProvider>
      <RouterProvider router={cleanCoreRouter} />
    </CleanCoreCustomerAuthProvider>
  )
}
