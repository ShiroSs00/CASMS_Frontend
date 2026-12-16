import { useMemo } from 'react'
import { RouterProvider } from 'react-router/dom'
import { BookingModelIntegration } from '@/features/booking'
import { CleanCoreCustomerAuthProvider, CustomerAuthProvider } from '@/features/customer-auth'
import { isCleanCoreMode } from '@/shared/api/clean-core-env'
import { createCleanCoreBookingRouter } from './clean-core-router'
import { BookingShipModelRenderer } from './CustomerShipPages'
import { router } from './router'

function CleanCoreBookingProviders() {
  const cleanCoreRouter = useMemo(() => createCleanCoreBookingRouter(), [])
  return (
    <CleanCoreCustomerAuthProvider>
      <RouterProvider router={cleanCoreRouter} />
    </CleanCoreCustomerAuthProvider>
  )
}

export function AppProviders() {
  if (isCleanCoreMode()) {
    return <CleanCoreBookingProviders />
  }
  return (
    <CustomerAuthProvider>
      <BookingModelIntegration.Provider value={BookingShipModelRenderer}>
        <RouterProvider router={router} />
      </BookingModelIntegration.Provider>
    </CustomerAuthProvider>
  )
}
