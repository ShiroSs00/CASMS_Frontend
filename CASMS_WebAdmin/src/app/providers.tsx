import { useMemo } from 'react'
import { RouterProvider } from 'react-router/dom'
import { CleanCoreAuthProvider } from '@/features/auth/clean-core'
import { createCleanCoreAdminRouter } from './clean-core-router'

export function AppProviders() {
  const cleanCoreRouter = useMemo(() => createCleanCoreAdminRouter(), [])
  return (
    <CleanCoreAuthProvider>
      <RouterProvider router={cleanCoreRouter} />
    </CleanCoreAuthProvider>
  )
}
