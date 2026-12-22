import { VerifiedPassengerGuard } from '@/features/auth/VerifiedPassengerGuard';
import { CleanCoreServicesWorkspace } from '@/features/passenger-clean-core/PassengerServicesWorkspace';
export default function PassengerServicesStandaloneRoute() {
  return (
    <VerifiedPassengerGuard>
      <CleanCoreServicesWorkspace initialFilter="SERVICE" title="Dịch vụ trên tàu" />
    </VerifiedPassengerGuard>
  );
}
