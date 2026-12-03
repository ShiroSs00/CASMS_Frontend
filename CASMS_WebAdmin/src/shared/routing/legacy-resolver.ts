import {
  canAccessCanonicalRoute,
  type StaffAccessContext,
} from './workspace-registry'
import { buildUrl, encodeSegment } from './routes'

function preserveSearch(search: string, excludeKeys: readonly string[] = []): string {
  if (!search) return ''
  const params = new URLSearchParams(search)
  for (const key of excludeKeys) params.delete(key)
  const qs = params.toString()
  return qs ? `?${qs}` : ''
}

function firstAuthorized(
  candidates: readonly string[],
  roles: readonly string[],
  access?: StaffAccessContext,
): string | null {
  for (const candidate of candidates) {
    try {
      const parsed = new URL(candidate, 'https://ocevie.invalid')
      if (canAccessCanonicalRoute(roles, parsed.pathname, access)) {
        return `${parsed.pathname}${parsed.search}${parsed.hash}`
      }
    } catch {
      continue
    }
  }
  return null
}

/**
 * Resolve a legacy `/admin/*` URL to the best authorized canonical workspace URL.
 * Returns null if no authorized canonical target exists (caller must fail closed / 403).
 * Never returns the same `/admin/*` URL to avoid redirect loops.
 */
export function resolveLegacyAdminPath(
  pathname: string,
  search: string,
  hash: string,
  roles: readonly string[],
  access?: StaffAccessContext,
): string | null {
  const currentRoles = access?.roles ?? roles
  if (!pathname.startsWith('/admin/') || !currentRoles.length || access?.status !== 'ready') {
    return null
  }
  const cleanPath = pathname.replace(/\/+$/, '')
  const cleanHash = hash ? (hash.startsWith('#') ? hash : `#${hash}`) : ''
  const params = new URLSearchParams(search)
  const rawSuffix = `${preserveSearch(search)}${cleanHash}`

  // 1. /admin/preparation-requests
  if (cleanPath === '/admin/preparation-requests') {
    return firstAuthorized(
      [`/asm/preparation${rawSuffix}`, `/ship-management/preparation${rawSuffix}`],
      currentRoles,
      access,
    )
  }

  // 2. /admin/program-operations (?cruiseId=...)
  if (cleanPath === '/admin/program-operations') {
    const cruiseId = params.get('cruiseId')?.trim()
    const target = cruiseId
      ? `/asm/programs/${encodeSegment(cruiseId)}${preserveSearch(search, ['cruiseId'])}${cleanHash}`
      : `/asm/programs${rawSuffix}`
    return firstAuthorized([target], currentRoles, access)
  }

  // 3. /admin/cruises/:cruiseId/regulations
  const cruiseRegMatch = /^\/admin\/cruises\/([^/]+)\/regulations$/.exec(cleanPath)
  if (cruiseRegMatch) {
    const cruiseId = cruiseRegMatch[1]
    return firstAuthorized(
      [
        `/cruise-management/cruises/${cruiseId}/regulations${rawSuffix}`,
        `/operations/cruises/${cruiseId}/regulations${rawSuffix}`,
      ],
      currentRoles,
      access,
    )
  }

  // 4. /admin/cruises/:cruiseId/edit
  const cruiseEditMatch = /^\/admin\/cruises\/([^/]+)\/edit$/.exec(cleanPath)
  if (cruiseEditMatch) {
    const cruiseId = cruiseEditMatch[1]
    return firstAuthorized(
      [`/cruise-management/cruises/${cruiseId}/edit${rawSuffix}`],
      currentRoles,
      access,
    )
  }

  // 5. /admin/cruises/new
  if (cleanPath === '/admin/cruises/new') {
    return firstAuthorized([`/cruise-management/cruises/new${rawSuffix}`], currentRoles, access)
  }

  // 6. /admin/cruises/:cruiseId (context-aware: work=program -> ASM, step=review -> OPS, etc.)
  const cruiseDetailMatch = /^\/admin\/cruises\/([^/]+)$/.exec(cleanPath)
  if (cruiseDetailMatch) {
    const cruiseId = cruiseDetailMatch[1]
    const work = params.get('work')
    const asmTab = params.get('asmTab')
    const step = params.get('step')
    const candidates: string[] = []

    if (work === 'program' || asmTab) {
      const asmQuery = preserveSearch(search, ['work', 'asmTab'])
      if (asmTab === 'packages') candidates.push(`/asm/preparation/${cruiseId}/packages${asmQuery}${cleanHash}`)
      else if (asmTab === 'locations') candidates.push(`/asm/preparation/${cruiseId}/locations${asmQuery}${cleanHash}`)
      else if (asmTab === 'handoff') candidates.push(`/asm/preparation/${cruiseId}/handoff${asmQuery}${cleanHash}`)
      else if (asmTab === 'program') candidates.push(`/asm/preparation/${cruiseId}/program${asmQuery}${cleanHash}`)
      else candidates.push(`/asm/preparation/${cruiseId}${asmQuery}${cleanHash}`)
    }

    if (step === 'review') {
      candidates.push(`/operations/reviews/${cruiseId}${rawSuffix}`)
    }

    candidates.push(
      `/cruise-management/cruises/${cruiseId}${rawSuffix}`,
      `/ship-management/preparation/${cruiseId}${rawSuffix}`,
      `/operations/cruises/${cruiseId}${rawSuffix}`,
      `/asm/preparation/${cruiseId}${rawSuffix}`,
    )

    return firstAuthorized(candidates, currentRoles, access)
  }

  // 7. /admin/cruises
  if (cleanPath === '/admin/cruises') {
    return firstAuthorized(
      [`/cruise-management/cruises${rawSuffix}`, `/operations/cruises${rawSuffix}`],
      currentRoles,
      access,
    )
  }

  // 8. /admin/trips/*
  if (cleanPath === '/admin/trips' || cleanPath.startsWith('/admin/trips/')) {
    const rest = cleanPath.slice('/admin/trips'.length)
    return firstAuthorized([`/cruise-management/trips${rest}${rawSuffix}`], currentRoles, access)
  }

  // 9. /admin/cruise-plan-reviews
  if (cleanPath === '/admin/cruise-plan-reviews') {
    return firstAuthorized([`/operations/reviews${rawSuffix}`], currentRoles, access)
  }

  // 10. /admin/staffing
  if (cleanPath === '/admin/staffing') {
    const nextParams = new URLSearchParams(search)
    if (nextParams.get('tab') === 'ship-manager') nextParams.delete('tab')
    const safeHash = cleanHash === '#ship-manager-assign' ? '' : cleanHash
    const qs = nextParams.toString()
    return firstAuthorized([`/hr/staffing${qs ? `?${qs}` : ''}${safeHash}`], currentRoles, access)
  }

  // 11. /admin/staffing-reviews
  if (cleanPath === '/admin/staffing-reviews') {
    return firstAuthorized(
      [
        `/ship-management/staffing-reviews${rawSuffix}`,
        `/operations/staffing-reviews${rawSuffix}`,
      ],
      currentRoles,
      access,
    )
  }

  // 12. /admin/service-locations
  if (cleanPath === '/admin/service-locations') {
    return firstAuthorized([`/ship-management/service-locations${rawSuffix}`], currentRoles, access)
  }

  // 13. /admin/system (HR non-admin -> /hr/employees)
  if (cleanPath === '/admin/system' && !currentRoles.includes('ADMIN')) {
    return firstAuthorized([`/hr/employees${rawSuffix}`], currentRoles, access)
  }

  // 14. /admin/ships/:shipId/regulations
  const shipRegMatch = /^\/admin\/ships\/([^/]+)\/regulations$/.exec(cleanPath)
  if (shipRegMatch) {
    const shipId = shipRegMatch[1]
    return firstAuthorized(
      [
        `/ship-management/ships/${shipId}/regulations${rawSuffix}`,
        `/operations/ships/${shipId}/regulations${rawSuffix}`,
      ],
      currentRoles,
      access,
    )
  }

  // 15. /admin/ships*, /admin/decks*, /admin/cabins*, /admin/ship-models, /admin/fleet-dashboard, /admin/ship-types/:typeId
  if (cleanPath === '/admin/ships/new') {
    return firstAuthorized([`/ship-management/ships/new${rawSuffix}`], currentRoles, access)
  }
  if ((cleanPath === '/admin/ships' || cleanPath.startsWith('/admin/ships/')) && !currentRoles.includes('ADMIN')) {
    const rest = cleanPath.slice('/admin/ships'.length)
    return firstAuthorized([`/ship-management/ships${rest}${rawSuffix}`], currentRoles, access)
  }
  if (cleanPath === '/admin/decks' || cleanPath.startsWith('/admin/decks/')) {
    const rest = cleanPath.slice('/admin/decks'.length)
    return firstAuthorized([`/ship-management/decks${rest}${rawSuffix}`], currentRoles, access)
  }
  if (cleanPath === '/admin/cabins' || cleanPath.startsWith('/admin/cabins/')) {
    const rest = cleanPath.slice('/admin/cabins'.length)
    return firstAuthorized([`/ship-management/cabins${rest}${rawSuffix}`], currentRoles, access)
  }
  if (cleanPath === '/admin/ship-models' && !currentRoles.includes('ADMIN')) {
    return firstAuthorized([`/ship-management/ship-models${rawSuffix}`], currentRoles, access)
  }
  if (cleanPath === '/admin/fleet-dashboard' && !currentRoles.includes('ADMIN')) {
    return firstAuthorized([`/ship-management/fleet-dashboard${rawSuffix}`], currentRoles, access)
  }
  const shipTypeDetailMatch = /^\/admin\/ship-types\/([^/]+)$/.exec(cleanPath)
  if (shipTypeDetailMatch && shipTypeDetailMatch[1] !== 'new' && !currentRoles.includes('ADMIN')) {
    return firstAuthorized(
      [`/ship-management/ship-types/${shipTypeDetailMatch[1]}${rawSuffix}`],
      currentRoles,
      access,
    )
  }

  // 16. /admin/bookings*
  if (cleanPath === '/admin/bookings' || cleanPath.startsWith('/admin/bookings/')) {
    const rest = cleanPath.slice('/admin/bookings'.length)
    return firstAuthorized(
      [
        `/booking-agent/bookings${rest}${rawSuffix}`,
        `/finance/bookings${rest}${rawSuffix}`,
        `/checkin/bookings${rest}${rawSuffix}`,
        `/customer-service/bookings${rest}${rawSuffix}`,
      ],
      currentRoles,
      access,
    )
  }

  // 17. /admin/staff/checkin & /admin/staff/finance
  if (cleanPath === '/admin/staff/checkin') {
    return firstAuthorized(
      [`/booking-agent/checkin${rawSuffix}`, `/checkin${rawSuffix}`],
      currentRoles,
      access,
    )
  }
  if (cleanPath === '/admin/staff/finance') {
    return firstAuthorized([`/finance/transactions${rawSuffix}`], currentRoles, access)
  }

  // 18. /admin/service-requests*
  if (cleanPath === '/admin/service-requests' || cleanPath.startsWith('/admin/service-requests/')) {
    const rest = cleanPath.slice('/admin/service-requests'.length)
    return firstAuthorized(
      [
        `/onboard-staff/service-requests${rest}${rawSuffix}`,
        `/customer-service/service-requests${rest}${rawSuffix}`,
      ],
      currentRoles,
      access,
    )
  }

  // 19. /admin/activities*
  if (cleanPath === '/admin/activities' || cleanPath.startsWith('/admin/activities/')) {
    const rest = cleanPath.slice('/admin/activities'.length)
    const cruiseId = params.get('cruiseId')?.trim()
    const actDetail = /^\/([^/]+)$/.exec(rest)
    const actEdit = /^\/([^/]+)\/edit$/.exec(rest)
    const candidates: string[] = []
    if (cruiseId && actDetail && actDetail[1] !== 'new') {
      candidates.push(`/asm/programs/${encodeSegment(cruiseId)}/activities/${actDetail[1]}${rawSuffix}`)
    }
    if (cruiseId && actEdit) {
      candidates.push(`/asm/programs/${encodeSegment(cruiseId)}/activities/${actEdit[1]}/edit${rawSuffix}`)
    }
    candidates.push(
      `/asm/catalog/activities${rest}${rawSuffix}`,
      `/onboard-staff/activities${rest}${rawSuffix}`,
    )
    return firstAuthorized(candidates, currentRoles, access)
  }

  // 20. /admin/shore-excursions*
  if (cleanPath === '/admin/shore-excursions' || cleanPath.startsWith('/admin/shore-excursions/')) {
    const rest = cleanPath.slice('/admin/shore-excursions'.length)
    const cruiseId = params.get('cruiseId')?.trim()
    const excDetail = /^\/([^/]+)$/.exec(rest)
    const excEdit = /^\/([^/]+)\/edit$/.exec(rest)
    const candidates: string[] = []
    if (cruiseId && excDetail && excDetail[1] !== 'new') {
      candidates.push(`/asm/programs/${encodeSegment(cruiseId)}/excursions/${excDetail[1]}${rawSuffix}`)
    }
    if (cruiseId && excEdit) {
      candidates.push(`/asm/programs/${encodeSegment(cruiseId)}/excursions/${excEdit[1]}/edit${rawSuffix}`)
    }
    candidates.push(
      `/asm/catalog/excursions${rest}${rawSuffix}`,
      `/onboard-staff/excursions${rest}${rawSuffix}`,
    )
    return firstAuthorized(candidates, currentRoles, access)
  }

  // 21. /admin/tour-groups*
  if (cleanPath === '/admin/tour-groups' || cleanPath.startsWith('/admin/tour-groups/')) {
    const rest = cleanPath.slice('/admin/tour-groups'.length)
    return firstAuthorized(
      [
        `/asm/catalog/tour-groups${rest}${rawSuffix}`,
        `/onboard-staff/tour-groups${rest}${rawSuffix}`,
      ],
      currentRoles,
      access,
    )
  }

  // 22. ASM catalog & suppliers
  if (cleanPath === '/admin/services' || cleanPath.startsWith('/admin/services/')) {
    const rest = cleanPath.slice('/admin/services'.length)
    return firstAuthorized([`/asm/catalog/services${rest}${rawSuffix}`], currentRoles, access)
  }
  if (cleanPath === '/admin/products' || cleanPath.startsWith('/admin/products/')) {
    const rest = cleanPath.slice('/admin/products'.length)
    return firstAuthorized([`/asm/catalog/products${rest}${rawSuffix}`], currentRoles, access)
  }
  if (cleanPath === '/admin/service-packages' || cleanPath.startsWith('/admin/service-packages/')) {
    const rest = cleanPath.slice('/admin/service-packages'.length)
    return firstAuthorized([`/asm/catalog/service-packages${rest}${rawSuffix}`], currentRoles, access)
  }
  if (cleanPath === '/admin/cruise-package-templates' || cleanPath === '/admin/fare-package-templates') {
    return firstAuthorized([`/asm/catalog/cruise-package-templates${rawSuffix}`], currentRoles, access)
  }
  if (cleanPath === '/admin/suppliers' || cleanPath.startsWith('/admin/suppliers/')) {
    const rest = cleanPath.slice('/admin/suppliers'.length)
    return firstAuthorized([`/asm/suppliers${rest}${rawSuffix}`], currentRoles, access)
  }
  if (cleanPath === '/admin/package-assignments') {
    return firstAuthorized([`/asm/package-assignments${rawSuffix}`], currentRoles, access)
  }
  if (cleanPath === '/admin/activity-registrations') {
    return firstAuthorized(
      [
        `/asm/activity-registrations${rawSuffix}`,
        `/onboard-staff/activity-registrations${rawSuffix}`,
      ],
      currentRoles,
      access,
    )
  }

  // 23. Operations & CRM shared/ops routes
  if (cleanPath === '/admin/issues' || cleanPath.startsWith('/admin/issues/')) {
    const rest = cleanPath.slice('/admin/issues'.length)
    return firstAuthorized(
      [`/operations/issues${rest}${rawSuffix}`, `/customer-service/issues${rest}${rawSuffix}`],
      currentRoles,
      access,
    )
  }
  if (cleanPath === '/admin/ports' || cleanPath.startsWith('/admin/ports/')) {
    const rest = cleanPath.slice('/admin/ports'.length)
    return firstAuthorized([`/operations/ports${rest}${rawSuffix}`], currentRoles, access)
  }
  if (cleanPath === '/admin/destinations' || cleanPath.startsWith('/admin/destinations/')) {
    const rest = cleanPath.slice('/admin/destinations'.length)
    return firstAuthorized([`/operations/destinations${rest}${rawSuffix}`], currentRoles, access)
  }
  if (cleanPath === '/admin/regulations' || cleanPath.startsWith('/admin/regulations/')) {
    const rest = cleanPath.slice('/admin/regulations'.length)
    return firstAuthorized([`/operations/regulations${rest}${rawSuffix}`], currentRoles, access)
  }
  if (cleanPath === '/admin/itinerary-history') {
    return firstAuthorized(
      [
        `/cruise-management/itinerary-history${rawSuffix}`,
        `/operations/itinerary-history${rawSuffix}`,
      ],
      currentRoles,
      access,
    )
  }
  if (cleanPath === '/admin/passenger-tracking') {
    return firstAuthorized(
      [
        `/operations/passenger-tracking${rawSuffix}`,
        `/checkin/passenger-tracking${rawSuffix}`,
      ],
      currentRoles,
      access,
    )
  }

  return null
}

export function buildLegacyRedirectUrl(target: string): string {
  return buildUrl(target)
}
