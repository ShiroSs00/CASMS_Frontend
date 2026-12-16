import { createBrowserRouter } from 'react-router'
import {
  CleanCoreCustomerActivatePage,
  CleanCoreCustomerHomePage,
  CleanCoreCustomerLoginPage,
  CleanCoreCustomerMyBookingsPlaceholder,
  CleanCoreCustomerNotAvailablePage,
  CleanCoreCustomerRegisterPage,
} from '@/features/customer-auth'
import { RouteErrorPage } from './RouteErrorPage'
import { RouteLoading } from './RouteLoading'

/**
 * Isolated Clean Core router for WebBooking (CC-FE-01E).
 * Mounts ONLY verified passenger auth/entry routes + safe placeholder.
 * Zero legacy booking/payment/3D routes mounted; zero legacy API calls.
 */
export function createCleanCoreBookingRouter() {
  return createBrowserRouter([
    {
      ErrorBoundary: RouteErrorPage,
      HydrateFallback: RouteLoading,
      children: [
        { path: '/', Component: CleanCoreCustomerHomePage },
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
