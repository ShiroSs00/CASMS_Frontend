import { PosDeviceWorkspace } from '@/features/pos-clean-core/PosDeviceWorkspace';

/**
 * Clean Core POS Device Mode route (/pos-device).
 * Uses independent device-credential authentication (X-Pos-Device-Token), never a human POS role.
 */
export default function PosDeviceRoute() {
  return <PosDeviceWorkspace />;
}
