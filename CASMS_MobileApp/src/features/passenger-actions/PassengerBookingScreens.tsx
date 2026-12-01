import { Redirect } from 'expo-router';

/** Retired multi-booking list route: safely redirects to Single Voyage Home. */
export function PassengerBookingsScreen() {
  return <Redirect href="/home" />;
}

/** Retired multi-booking detail route: safely redirects to Single Voyage Home without querying arbitrary booking IDs. */
export function PassengerBookingDetailScreen() {
  return <Redirect href="/home" />;
}
