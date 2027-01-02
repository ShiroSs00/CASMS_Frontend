import { createBrowserRouter, redirect } from 'react-router'
import {
  CleanCoreCustomerActivatePage,
  CleanCoreCustomerForgotPasswordPage,
  CleanCoreCustomerLoginPage,
  CleanCoreCustomerNotAvailablePage,
  CleanCoreCustomerProfilePage,
  CleanCoreCustomerRegisterPage,
  CleanCoreCustomerResetPasswordPage,
} from '@/features/customer-auth/clean-core'
import {
  CleanCoreBookingDetailRoute,
  CleanCoreCheckoutRoute,
  CleanCoreCruiseDetailRoute,
  CleanCoreCruisesCatalogRoute,
  CleanCoreDiscoveryHomeRoute,
  CleanCoreMyBookingsRoute,
  CleanCoreMyTripsRoute,
  CleanCorePersonalTripRoute,
} from './CleanCoreRouteWrappers'
import { CleanCoreBookingLayout } from './layouts/CleanCoreBookingLayout'
import { RouteErrorPage } from './RouteErrorPage'
import { RouteLoading } from './RouteLoading'

/**
 * Isolated Clean Core router for WebBooking (P04-01 through P04-07).
 */
export function createCleanCoreBookingRouter() {
  return createBrowserRouter([
    {
      ErrorBoundary: RouteErrorPage,
      HydrateFallback: RouteLoading,
      children: [
        {
          Component: CleanCoreBookingLayout,
          children: [
            { path: '/', Component: CleanCoreDiscoveryHomeRoute },
            { path: '/cruises', Component: CleanCoreCruisesCatalogRoute },
            { path: '/cruises/:cruiseId', Component: CleanCoreCruiseDetailRoute },
            { path: '/cruises/:cruiseId/checkout', Component: CleanCoreCheckoutRoute },
            { path: '/my-bookings', Component: CleanCoreMyBookingsRoute },
            { path: '/my-bookings/:bookingId', Component: CleanCoreBookingDetailRoute },
            { path: '/my-trips', Component: CleanCoreMyTripsRoute },
            { path: '/my-trips/:bookingId', Component: CleanCorePersonalTripRoute },
            { path: '/check-in', loader: () => redirect('/my-trips') },
            { path: '/lookup', loader: () => redirect('/my-bookings') },
            { path: '/me', loader: () => redirect('/my-trips') },
            { path: '/profile', Component: CleanCoreCustomerProfilePage },
            { path: '*', Component: CleanCoreCustomerNotAvailablePage },
          ],
        },
        { path: '/login', Component: CleanCoreCustomerLoginPage },
        { path: '/register', Component: CleanCoreCustomerRegisterPage },
        { path: '/activate', Component: CleanCoreCustomerActivatePage },
        {
          path: '/activate-passenger',
          loader: ({ request }) => {
            const url = new URL(request.url)
            const hash = typeof window !== 'undefined' ? window.location.hash : ''
            return redirect(`/activate${url.search}${hash}`)
          },
        },
        { path: '/activate-booking-account', Component: CleanCoreCustomerActivatePage },
        { path: '/forgot-password', Component: CleanCoreCustomerForgotPasswordPage },
        { path: '/reset-password', Component: CleanCoreCustomerResetPasswordPage },
      ],
    },
  ])
}
