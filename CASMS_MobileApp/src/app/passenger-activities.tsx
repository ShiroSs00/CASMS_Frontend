import { VerifiedPassengerGuard } from '@/features/auth/VerifiedPassengerGuard';
import { CleanCoreServicesWorkspace } from '@/features/passenger-clean-core/PassengerServicesWorkspace';
export default function PassengerActivitiesStandaloneRoute() {
  return (
    <VerifiedPassengerGuard>
      <CleanCoreServicesWorkspace initialFilter="ACTIVITY" title="Hoạt động" />
    </VerifiedPassengerGuard>
  );
}
