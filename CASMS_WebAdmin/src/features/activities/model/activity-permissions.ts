type Access = { canDo: (permission: string) => boolean }
type RegistrationPhaseCapability = { canManageLifecycle?: boolean; cruiseStatus?: string | null }
/** Match ActivityController at BE 15a113a, including its shared registration endpoints. */
export function registrationAccess(access: Access, kind: 'activities' | 'excursions', capability?: RegistrationPhaseCapability) {
  if (capability?.canManageLifecycle === false || capability?.cruiseStatus === 'DRAFT') {
    return { read: false, create: false, manage: false, attend: false }
  }
  return {
    read: access.canDo('ACTIVITY_ATTENDANCE') || access.canDo('ACTIVITY_REGISTRATION'),
    create: access.canDo(kind==='activities'?'ACTIVITY_REGISTRATION':'EXCURSION_BOOKING'),
    manage: access.canDo('ACTIVITY_REGISTRATION'),
    attend: access.canDo('ACTIVITY_ATTENDANCE'),
  }
}
