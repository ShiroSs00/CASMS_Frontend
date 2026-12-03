type Access = {
  canDo: (permission: string) => boolean
  has?: (permission: string) => boolean
  roles?: readonly string[]
}
type RegistrationPhaseCapability = { canManageLifecycle?: boolean; cruiseStatus?: string | null }

const OPERATIONAL_REGISTRATION_ROLES = ['ADMIN', 'OPERATIONS_MANAGER', 'ONBOARD_STAFF', 'BOOKING_AGENT'] as const

/** Match ActivityController at BE 15a113a, including its shared registration endpoints. */
export function registrationAccess(access: Access, kind: 'activities' | 'excursions', capability?: RegistrationPhaseCapability) {
  if (capability?.canManageLifecycle === false || capability?.cruiseStatus === 'DRAFT') {
    return { read: false, create: false, manage: false, attend: false, readParticipation: false }
  }
  const roles = access.roles ?? []
  const crmPlanningOnly = roles.includes('CRUISE_MANAGER')
    && !roles.some(role => (OPERATIONAL_REGISTRATION_ROLES as readonly string[]).includes(role))
    && !roles.includes('ACTIVITY_SERVICE_MANAGER')
  if (crmPlanningOnly) {
    return { read: false, create: false, manage: false, attend: false, readParticipation: false }
  }
  const isAsmOnly = roles.includes('ACTIVITY_SERVICE_MANAGER')
    && !roles.some(role => (OPERATIONAL_REGISTRATION_ROLES as readonly string[]).includes(role))
  const canReadBookings = access.has ? access.has('BOOKING_READ') : true
  const read = access.canDo('ACTIVITY_ATTENDANCE') || access.canDo('ACTIVITY_REGISTRATION')
  return {
    read,
    create: canReadBookings && access.canDo(kind === 'activities' ? 'ACTIVITY_REGISTRATION' : 'EXCURSION_BOOKING'),
    manage: access.canDo('ACTIVITY_REGISTRATION'),
    attend: isAsmOnly ? false : access.canDo('ACTIVITY_ATTENDANCE'),
    readParticipation: read && access.canDo('ACTIVITY_ATTENDANCE'),
  }
}
