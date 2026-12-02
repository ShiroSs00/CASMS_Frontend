export type CrewEmployeeGateState =
  | 'eligible'
  | 'owner-mismatch'
  | 'device-account'
  | 'passenger-account'
  | 'inactive'
  | 'unauthorized-role'
  | 'no-crew-permission';

export type CrewCapabilities = {
  canReadTourGroups: boolean;
  canReadTourPassengers: boolean;
  canRecordTourAttendance: boolean;
  canReadExcursions: boolean;
  canReadActivities: boolean;
  canReadActivityRegistrations: boolean;
  canReadActivityParticipations: boolean;
  canRecordActivityAttendance: boolean;
  canOpenPos: boolean;
  hasAnyCrewCapability: boolean;
};

export function isCrewRole(roles: readonly string[]) {
  return !roles.includes('POS') && !roles.includes('PASSENGER') && roles.includes('ONBOARD_STAFF');
}

export function resolveCrewCapabilities(effectivePermissions: readonly string[]): CrewCapabilities {
  const has = (p: string) => effectivePermissions.includes(p);
  const canReadTourGroups = has('TOUR_GROUP_READ');
  const canReadTourPassengers = has('TOUR_GROUP_PASSENGER_READ');
  const canRecordTourAttendance = has('TOUR_GROUP_PASSENGER_ATTENDANCE');
  const canReadExcursions = has('EXCURSION_READ');
  // Exact ActivityController @PreAuthorize contracts:
  const canReadActivities = has('ACTIVITY_READ');
  const canReadActivityRegistrations = has('ACTIVITY_ATTENDANCE') || has('ACTIVITY_REGISTRATION');
  const canReadActivityParticipations = has('ACTIVITY_ATTENDANCE');
  const canRecordActivityAttendance = has('ACTIVITY_ATTENDANCE');
  const canOpenPos = has('POS_ACCESS');
  const hasAnyCrewCapability =
    canReadTourGroups ||
    canReadTourPassengers ||
    canRecordTourAttendance ||
    canReadExcursions ||
    canReadActivities ||
    canReadActivityRegistrations ||
    canReadActivityParticipations ||
    canRecordActivityAttendance ||
    canOpenPos;

  return {
    canReadTourGroups,
    canReadTourPassengers,
    canRecordTourAttendance,
    canReadExcursions,
    canReadActivities,
    canReadActivityRegistrations,
    canReadActivityParticipations,
    canRecordActivityAttendance,
    canOpenPos,
    hasAnyCrewCapability,
  };
}

export function classifyCrewEmployee(
  owner: string,
  me: { userId: string; status: string; roles: readonly string[]; effectivePermissions: readonly string[] },
): CrewEmployeeGateState {
  if (me.userId !== owner) return 'owner-mismatch';
  if (me.roles.includes('POS')) return 'device-account';
  if (me.roles.includes('PASSENGER')) return 'passenger-account';
  if (me.status !== 'ACTIVE') return 'inactive';
  if (!isCrewRole(me.roles)) return 'unauthorized-role';
  if (!resolveCrewCapabilities(me.effectivePermissions).hasAnyCrewCapability) return 'no-crew-permission';
  return 'eligible';
}

export function crewDestination(user: { roles: readonly string[] } | undefined): '/crew' | null {
  return user && isCrewRole(user.roles) ? '/crew' : null;
}
