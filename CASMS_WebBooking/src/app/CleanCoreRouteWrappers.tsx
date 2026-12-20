import { lazy, Suspense } from 'react'
import { Loading } from '@/shared/ui'
import { useCleanCoreCustomerAuth } from '@/features/customer-auth/clean-core'
import {
  CleanCoreBookingDetailPage,
  CleanCoreCheckoutPage,
  CleanCoreCruiseDetailPage,
  CleanCoreMyBookingsPage,
  CleanCoreMyTripsPage,
  CleanCorePersonalTripPage,
  CleanCorePublicCruisesPage,
  fetchPersonalTripShipMapAsset,
} from '@/features/booking/clean-core'

const LazyShipMapCanvas = lazy(() =>
  import('@/features/ship-model-viewer/clean-core').then(m => ({
    default: m.CleanCoreShipMapCanvas,
  })),
)

export function CleanCoreDiscoveryHomeRoute() {
  const { status, session } = useCleanCoreCustomerAuth()
  return <CleanCorePublicCruisesPage isHome isAuthenticated={status === 'authenticated' && session !== null} />
}

export function CleanCoreCruisesCatalogRoute() {
  const { status, session } = useCleanCoreCustomerAuth()
  return <CleanCorePublicCruisesPage isAuthenticated={status === 'authenticated' && session !== null} />
}

export function CleanCoreCruiseDetailRoute() {
  const { status, session } = useCleanCoreCustomerAuth()
  return <CleanCoreCruiseDetailPage isAuthenticated={status === 'authenticated' && session !== null} />
}

export function CleanCoreCheckoutRoute() {
  const { status, session } = useCleanCoreCustomerAuth()
  return (
    <CleanCoreCheckoutPage
      isAuthenticated={status === 'authenticated' && session !== null}
      username={session?.identity.username ?? ''}
    />
  )
}

export function CleanCoreMyBookingsRoute() {
  const { status, session } = useCleanCoreCustomerAuth()
  return <CleanCoreMyBookingsPage isAuthenticated={status === 'authenticated' && session !== null} />
}

export function CleanCoreBookingDetailRoute() {
  const { status, session } = useCleanCoreCustomerAuth()
  return <CleanCoreBookingDetailPage isAuthenticated={status === 'authenticated' && session !== null} />
}

export function CleanCoreMyTripsRoute() {
  const { status, session } = useCleanCoreCustomerAuth()
  return <CleanCoreMyTripsPage isAuthenticated={status === 'authenticated' && session !== null} />
}

export function CleanCorePersonalTripRoute() {
  const { status, session } = useCleanCoreCustomerAuth()
  return (
    <CleanCorePersonalTripPage
      isAuthenticated={status === 'authenticated' && session !== null}
      username={session?.identity.username ?? ''}
      render3DShipMap={({ bookingId, modelVersionId, selectedNode, onPickNode }) => (
        <Suspense fallback={<Loading label="Đang khởi tạo khung xem 3D…" />}>
          <LazyShipMapCanvas
            cacheKey={`${bookingId}:${modelVersionId ?? 'default'}`}
            loadAsset={async signal => {
              const res = await fetchPersonalTripShipMapAsset({ bookingId, signal })
              return res.bytes
            }}
            selectedNode={selectedNode}
            onPickNode={onPickNode}
          />
        </Suspense>
      )}
    />
  )
}
