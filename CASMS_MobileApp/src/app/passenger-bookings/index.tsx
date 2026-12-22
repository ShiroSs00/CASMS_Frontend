import { VerifiedPassengerGuard } from '@/features/auth/VerifiedPassengerGuard';
import { CleanCoreBookingsListScreen } from '@/features/passenger-clean-core/PassengerCleanCoreScreens';
export default function PassengerBookingsRoute() {
  return <VerifiedPassengerGuard><CleanCoreBookingsListScreen /></VerifiedPassengerGuard>;
}
