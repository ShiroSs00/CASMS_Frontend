import type { PosActivity, PosContext } from './pos-contracts';
import { employeeRole } from './pos-access';

export type PosEmployeeGateState =
  | 'eligible'
  | 'owner-mismatch'
  | 'device-account'
  | 'passenger-account'
  | 'inactive'
  | 'unauthorized-role'
  | 'missing-pos-access';

export type PosCapabilities = {
  /** Session context is currently verified and terminal is enabled for mutations. */
  canMutate: boolean;
  /** Menu / visibility capabilities derived from live employee, terminal, and resource permissions. */
  canReadServices: boolean;
  canReadMenu: boolean;
  canReadRequests: boolean;
  canExecuteRequests: boolean;
  canAssignRequests: boolean;
  canReadActivities: boolean;
  canRegisterActivity: boolean;
  canRecordAttendance: boolean;
  canManageActivityLifecycle: boolean;
  canSellServices: boolean;
  canSellProducts: boolean;
  /** Backend statement endpoint currently requires at least one area service with SERVICE_SALE. */
  canReadStatements: boolean;
  canSellAny: boolean;
  /** Backend PassengerCardController requires POS_ACCESS + CHECKIN_BOARDING for preview/confirm/lookup. */
  canIssuePassengerCard: boolean;
  canLookupPassengerCard: boolean;
  /** Convenience flags for operational navigation shells. */
  hasServiceArea: boolean;
  hasAnyOperationalTask: boolean;
};

/**
 * Classify /auth/me verification outcome for EmployeeGate without leaking raw codes or conflating
 * device accounts, missing POS_ACCESS, inactive status, and wrong workspace roles.
 */
export function classifyPosEmployee(
  owner: string,
  me: { userId: string; status: string; roles: readonly string[]; effectivePermissions: readonly string[] },
): PosEmployeeGateState {
  if (me.userId !== owner) return 'owner-mismatch';
  if (me.roles.includes('POS')) return 'device-account';
  if (me.roles.includes('PASSENGER')) return 'passenger-account';
  if (me.status !== 'ACTIVE') return 'inactive';
  if (!employeeRole(me.roles)) return 'unauthorized-role';
  if (!me.effectivePermissions.includes('POS_ACCESS')) return 'missing-pos-access';
  return 'eligible';
}

function hasServicePermission(scope: PosContext, permission: string): boolean {
  return scope.services.some(service => service.permissions.includes(permission));
}

function hasActivityPermission(
  scope: PosContext,
  permission: string,
  activities?: readonly PosActivity[],
): boolean {
  if (activities && activities.length > 0) {
    return activities.some(entry => entry.permissions.includes(permission));
  }
  return scope.terminal.permissions.includes(permission);
}

/**
 * Centralized POS UI capability selector grounded in actual Backend controller contracts:
 * - Services & Requests & Sales: live resource-level intersection returned in PosContext.services.
 * - Activities: terminal & activity-level intersection returned in PosContext.terminal / PosActivity.
 * - Passenger Card (QR claim preview/confirm & NFC lookup): employee POS_ACCESS + CHECKIN_BOARDING.
 *
 * UI capabilities control visibility only; mutations MUST still enforce assertReady() and server checks.
 */
export function resolvePosCapabilities(input: {
  employeePermissions: readonly string[];
  scope: PosContext;
  verified: boolean;
  activities?: readonly PosActivity[];
}): PosCapabilities {
  const { employeePermissions, scope, verified, activities } = input;
  const hasPosAccess = employeePermissions.includes('POS_ACCESS');
  const terminalEnabled = scope.terminal.enabled;
  const canMutate = verified && terminalEnabled && hasPosAccess;

  const canReadServices = hasServicePermission(scope, 'SERVICE_READ');
  const canReadMenu =
    scope.terminal.permissions.includes('SERVICE_READ') ||
    scope.terminal.permissions.includes('SERVICE_SALE');
  const canReadRequests = hasServicePermission(scope, 'SERVICE_REQUEST_READ');
  const canExecuteRequests = hasServicePermission(scope, 'SERVICE_REQUEST_EXECUTE');
  const canAssignRequests = hasServicePermission(scope, 'SERVICE_REQUEST_ASSIGN');
  const canSellServices = hasServicePermission(scope, 'SERVICE_SALE');
  const canSellProducts = scope.terminal.permissions.includes('SERVICE_SALE');
  const canReadStatements = canSellServices;
  const canSellAny = canSellServices || canSellProducts;

  const canReadActivities = scope.terminal.permissions.includes('ACTIVITY_READ');
  const canRegisterActivity = canReadActivities && hasActivityPermission(scope, 'ACTIVITY_REGISTRATION', activities);
  const canRecordAttendance = canReadActivities && hasActivityPermission(scope, 'ACTIVITY_ATTENDANCE', activities);
  const canManageActivityLifecycle = canReadActivities && hasActivityPermission(scope, 'ACTIVITY_LIFECYCLE', activities);

  const hasCardStaffAuthority = hasPosAccess && employeePermissions.includes('CHECKIN_BOARDING');
  const canIssuePassengerCard = hasCardStaffAuthority;
  const canLookupPassengerCard = hasCardStaffAuthority;

  const hasServiceArea = canReadServices || canReadMenu || canSellAny;
  const hasAnyOperationalTask =
    canReadServices ||
    canReadMenu ||
    canReadRequests ||
    canReadActivities ||
    canSellAny ||
    canIssuePassengerCard ||
    canLookupPassengerCard;

  return {
    canMutate,
    canReadServices,
    canReadMenu,
    canReadRequests,
    canExecuteRequests,
    canAssignRequests,
    canReadActivities,
    canRegisterActivity,
    canRecordAttendance,
    canManageActivityLifecycle,
    canSellServices,
    canSellProducts,
    canReadStatements,
    canSellAny,
    canIssuePassengerCard,
    canLookupPassengerCard,
    hasServiceArea,
    hasAnyOperationalTask,
  };
}
