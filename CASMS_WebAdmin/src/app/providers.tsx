import { useMemo } from 'react'
import { RouterProvider } from 'react-router/dom'
import { AuthProvider, CleanCoreAuthProvider } from '@/features/auth'
import { BookingModelIntegration } from '@/features/booking'
import { isCleanCoreMode } from '@/shared/api/clean-core-env'
import { BookingShipModelRenderer } from './BookingShipModel'
import { createCleanCoreAdminRouter } from './clean-core-router'
import { router } from './router'

function CleanCoreAppProviders() {
  const cleanCoreRouter = useMemo(() => createCleanCoreAdminRouter(), [])
  return (
    <CleanCoreAuthProvider>
      <RouterProvider router={cleanCoreRouter} />
    </CleanCoreAuthProvider>
  )
}

export function AppProviders() {
  if (isCleanCoreMode()) {
    return <CleanCoreAppProviders />
  }
  return (
    <AuthProvider>
      <BookingModelIntegration.Provider value={BookingShipModelRenderer}>
        <RouterProvider router={router} />
      </BookingModelIntegration.Provider>
    </AuthProvider>
  )
}
