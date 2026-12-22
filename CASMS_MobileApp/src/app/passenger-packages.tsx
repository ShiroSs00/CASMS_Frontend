import { VerifiedPassengerGuard } from '@/features/auth/VerifiedPassengerGuard';
import { CleanCorePackagesScreen } from '@/features/passenger-clean-core/PassengerServicesWorkspace';
export default function PassengerPackagesStandaloneRoute() {
  return (
    <VerifiedPassengerGuard>
      <CleanCorePackagesScreen />
    </VerifiedPassengerGuard>
  );
}
