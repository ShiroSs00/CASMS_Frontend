import { useMemo } from 'react'
import { RouterProvider } from 'react-router/dom'
import { CleanCoreCustomerAuthProvider } from '@/features/customer-auth/clean-core'
import { CleanCoreBookingSessionProvider } from '@/features/booking/clean-core'
import { createCleanCoreBookingRouter } from './clean-core-router'

export function AppProviders() {
  const cleanCoreRouter = useMemo(() => createCleanCoreBookingRouter(), [])
  return (
    <CleanCoreCustomerAuthProvider>
      <CleanCoreBookingSessionProvider>
        <RouterProvider router={cleanCoreRouter} />
      </CleanCoreBookingSessionProvider>
    </CleanCoreCustomerAuthProvider>
  )
}
