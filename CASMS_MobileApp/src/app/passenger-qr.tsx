import { VerifiedPassengerGuard } from '@/features/auth/VerifiedPassengerGuard';
import { PassengerQrWorkspace } from '@/features/passenger-clean-core/PassengerQrWorkspace';

export default function PassengerQrRoute() {
  return (
    <VerifiedPassengerGuard>
      <PassengerQrWorkspace />
    </VerifiedPassengerGuard>
  );
}
