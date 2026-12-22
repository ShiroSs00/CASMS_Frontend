import { VerifiedPassengerGuard } from '@/features/auth/VerifiedPassengerGuard';
import { CleanCoreTripPickerScreen } from '@/features/passenger-clean-core/PassengerCleanCoreScreens';
export default function SelectVoyageRoute() {
  return <VerifiedPassengerGuard><CleanCoreTripPickerScreen /></VerifiedPassengerGuard>;
}
