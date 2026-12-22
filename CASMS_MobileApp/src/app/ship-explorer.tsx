import { VerifiedPassengerGuard } from '@/features/auth/VerifiedPassengerGuard';
import { PassengerShipMapWorkspace } from '@/features/passenger-clean-core/PassengerShipMapWorkspace';

export default function ShipExplorerRoute() {
  return (
    <VerifiedPassengerGuard>
      <PassengerShipMapWorkspace />
    </VerifiedPassengerGuard>
  );
}
