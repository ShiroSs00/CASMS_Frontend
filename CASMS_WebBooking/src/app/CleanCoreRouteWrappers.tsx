import { Component, lazy, Suspense, type ReactNode } from 'react'
import { useParams } from 'react-router'
import { Button, Loading, Notice } from '@/shared/ui'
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
  const { cruiseId } = useParams()
  return (
    <CleanCoreCruiseDetailPage
      key={`${session?.identity.id ?? 'anon'}:${cruiseId ?? ''}`}
      isAuthenticated={status === 'authenticated' && session !== null}
    />
  )
}

function SessionRestoringView() {
  return (
    <div style={{ maxWidth: 880, margin: '48px auto', padding: '0 16px' }}>
      <Loading label="Đang khôi phục phiên đăng nhập…" />
    </div>
  )
}

export function CleanCoreCheckoutRoute() {
  const { status, session } = useCleanCoreCustomerAuth()
  const { cruiseId } = useParams()
  if (status === 'restoring') return <SessionRestoringView />
  return (
    <CleanCoreCheckoutPage
      key={`${session?.identity.id ?? 'anon'}:${cruiseId ?? ''}`}
      isAuthenticated={status === 'authenticated' && session !== null}
      username={session?.identity.username ?? ''}
    />
  )
}

export function CleanCoreMyBookingsRoute() {
  const { status, session } = useCleanCoreCustomerAuth()
  if (status === 'restoring') return <SessionRestoringView />
  return (
    <CleanCoreMyBookingsPage
      key={session?.identity.id ?? 'anon'}
      isAuthenticated={status === 'authenticated' && session !== null}
    />
  )
}

export function CleanCoreBookingDetailRoute() {
  const { status, session } = useCleanCoreCustomerAuth()
  const { bookingId } = useParams()
  if (status === 'restoring') return <SessionRestoringView />
  return (
    <CleanCoreBookingDetailPage
      key={`${session?.identity.id ?? 'anon'}:${bookingId ?? ''}`}
      isAuthenticated={status === 'authenticated' && session !== null}
    />
  )
}

export function CleanCoreMyTripsRoute() {
  const { status, session } = useCleanCoreCustomerAuth()
  if (status === 'restoring') return <SessionRestoringView />
  return (
    <CleanCoreMyTripsPage
      key={session?.identity.id ?? 'anon'}
      isAuthenticated={status === 'authenticated' && session !== null}
    />
  )
}

class ShipMap3DErrorBoundary extends Component<
  { resetKey: string; children: ReactNode },
  { hasError: boolean; prevResetKey: string }
> {
  state = { hasError: false, prevResetKey: '' }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  static getDerivedStateFromProps(
    props: { resetKey: string },
    state: { hasError: boolean; prevResetKey: string },
  ) {
    if (props.resetKey !== state.prevResetKey) {
      return { hasError: false, prevResetKey: props.resetKey }
    }
    return null
  }

  render() {
    if (this.state.hasError) {
      return (
        <Notice tone="warning" title="Không thể khởi chạy khung xem 3D">
          <p style={{ margin: '0 0 8px' }}>
            Thiết bị hoặc trình duyệt hiện không tải được mô hình 3D. Bạn vẫn có thể xem đầy đủ danh sách boong, phòng và dịch vụ bên dưới.
          </p>
          <Button
            type="button"
            tone="secondary"
            size="compact"
            autoWidth
            onClick={() => this.setState({ hasError: false })}
          >
            Thử tải lại mô hình 3D
          </Button>
        </Notice>
      )
    }
    return this.props.children
  }
}

export function CleanCorePersonalTripRoute() {
  const { status, session } = useCleanCoreCustomerAuth()
  const { bookingId } = useParams()
  if (status === 'restoring') return <SessionRestoringView />
  return (
    <CleanCorePersonalTripPage
      key={`${session?.identity.id ?? 'anon'}:${bookingId ?? ''}`}
      isAuthenticated={status === 'authenticated' && session !== null}
      username={session?.identity.username ?? ''}
      render3DShipMap={({ bookingId, modelVersionId, selectedNode, onPickNode, onClose3D }) => (
        <ShipMap3DErrorBoundary resetKey={`${bookingId}:${modelVersionId ?? 'default'}`}>
          <Suspense fallback={<Loading label="Đang khởi tạo khung xem 3D…" />}>
            <LazyShipMapCanvas
              cacheKey={`${bookingId}:${modelVersionId ?? 'default'}`}
              loadAsset={async (signal, onProgress) => {
                const res = await fetchPersonalTripShipMapAsset({ bookingId, signal, onProgress })
                return res.bytes
              }}
              selectedNode={selectedNode}
              onPickNode={onPickNode}
              onClose3D={onClose3D}
            />
          </Suspense>
        </ShipMap3DErrorBoundary>
      )}
    />
  )
}
