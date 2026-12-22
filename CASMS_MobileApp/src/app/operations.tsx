import { OperationsWorkspace } from '@/features/pos-clean-core/OperationsWorkspace';

/**
 * Clean Core Authorized Operations route (/operations).
 * Gated internally by verified Clean Core HumanRole capabilities (OPERATIONS_MANAGER,
 * ACTIVITY_SERVICE_MANAGER, STAFF_MANAGER, SHIP_MANAGER).
 */
export default function OperationsRoute() {
  return <OperationsWorkspace />;
}
