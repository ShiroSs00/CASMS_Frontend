import { createBrowserRouter } from 'react-router'
import {
  CleanCoreCustomerActivatePage,
  CleanCoreCustomerHomePage,
  CleanCoreCustomerLoginPage,
  CleanCoreCustomerMyBookingsPlaceholder,
  CleanCoreCustomerNotAvailablePage,
  CleanCoreCustomerRegisterPage,
} from '@/features/customer-auth/clean-core'
import { CleanCorePublicCruisesPage } from '@/features/booking/clean-core'
import { RouteErrorPage } from './RouteErrorPage'
import { RouteLoading } from './RouteLoading'

/**
 * Isolated Clean Core router for WebBooking (CC-FE-01E + SC-FE-R1 FE-09).
 */
export function createCleanCoreBookingRouter() {
  return createBrowserRouter([
    {
      ErrorBoundary: RouteErrorPage,
      HydrateFallback: RouteLoading,
      children: [
        { path: '/', Component: CleanCoreCustomerHomePage },
        { path: '/cruises', Component: CleanCorePublicCruisesPage },
        { path: '/cruises/:cruiseId', Component: CleanCorePublicCruisesPage },
        { path: '/login', Component: CleanCoreCustomerLoginPage },
        { path: '/register', Component: CleanCoreCustomerRegisterPage },
        { path: '/activate', Component: CleanCoreCustomerActivatePage },
        { path: '/activate-booking-account', Component: CleanCoreCustomerActivatePage },
        { path: '/my-bookings', Component: CleanCoreCustomerMyBookingsPlaceholder },
        { path: '*', Component: CleanCoreCustomerNotAvailablePage },
      ],
    },
  ])
}
