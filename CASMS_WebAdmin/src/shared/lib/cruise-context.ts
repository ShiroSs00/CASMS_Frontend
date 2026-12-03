import { routes, workspaceFromPathname, type StaffWorkspaceId } from '@/shared/routing'

export const validCruiseContextId = (value: string | null | undefined): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)

/** A remediation return is valid only for the exact entity opened from its issue. */
export function readinessContextReturn(
  params: URLSearchParams,
  targetType: string,
  targetId: string | undefined,
  currentPathname?: string,
) {
  if (!targetId || params.get('targetType') !== targetType || params.get('targetId') !== targetId) return null
  return cruiseContextReturn(params.get('returnTo'), params.get('cruiseId'), currentPathname)
}

function defaultCruiseFallback(id: string, currentPathname?: string): string {
  const ws: StaffWorkspaceId | null = currentPathname ? workspaceFromPathname(currentPathname) : null
  if (ws === 'asm') return currentPathname?.startsWith('/asm/programs') ? routes.asm.programs.detail(id) : routes.asm.preparation.program(id)
  if (ws === 'operations') return routes.operations.reviews.detail(id)
  if (ws === 'ship-management') return routes.shipManagement.preparation.detail(id)
  if (ws === 'cruise-management') return routes.cruiseManagement.cruises.detail(id, { section: 'program' })
  return routes.cruiseManagement.cruises.detail(id, { section: 'program' })
}

const VALID_CRUISE_SECTIONS = new Set([
  'overview',
  'schedule',
  'resources',
  'program',
  'sales',
  'checks',
  'fare-packages',
  'staff',
  'preparation',
  'guidance',
  'handoff',
  'changes',
])

/** Return only to the same Cruise. Route guards still enforce session permissions. */
export function cruiseContextReturn(
  value: string | null,
  id: string | null,
  currentPathname?: string,
): string | null {
  if (!validCruiseContextId(id)) return null
  const fallback = defaultCruiseFallback(id, currentPathname)
  if (!value || /[\\\r\n]/.test(value)) return fallback
  try {
    const url = new URL(value, 'https://ocvviet.local')
    if (url.origin !== 'https://ocvviet.local') return fallback
    const cleanPath = url.pathname.replace(/\/+$/, '')

    // 1. Canonical ASM Program Operations: /asm/programs/:cruiseId
    if (cleanPath === `/asm/programs/${id}` || cleanPath === '/admin/program-operations') {
      if (cleanPath === '/admin/program-operations' && url.searchParams.get('cruiseId') !== id) return fallback
      const query = new URLSearchParams()
      const tab = url.searchParams.get('tab')
      if (tab && ['schedule', 'activities', 'excursions'].includes(tab)) query.set('tab', tab)
      for (const key of ['itemQ', 'day', 'itemStatus']) {
        const val = url.searchParams.get(key)
        if (val) query.set(key, val)
      }
      return routes.asm.programs.detail(id, Object.fromEntries(query.entries()))
    }

    const resourceMatch = new RegExp(`^/asm/programs/${id}/(?:activities/[0-9a-f-]+|excursions/[0-9a-f-]+(?:/groups(?:/[0-9a-f-]+)?)?)$`, 'i').exec(cleanPath)
    if (resourceMatch) return url.pathname + url.search + url.hash

    // 2. Canonical ASM Preparation: /asm/preparation/:cruiseId(/program|/locations|/packages|/handoff)?
    const asmPrepMatch = new RegExp(`^/asm/preparation/${id}(?:/(program|locations|packages|handoff))?$`).exec(cleanPath)
    if (asmPrepMatch) {
      const sub = asmPrepMatch[1]
      const query = new URLSearchParams()
      const offerId = url.searchParams.get('offerId')
      if (validCruiseContextId(offerId)) query.set('offerId', offerId)
      const q = Object.fromEntries(query.entries())
      if (sub === 'program') return routes.asm.preparation.program(id, q)
      if (sub === 'locations') return routes.asm.preparation.locations(id, q)
      if (sub === 'packages') return routes.asm.preparation.packages(id, q)
      if (sub === 'handoff') return routes.asm.preparation.handoff(id, q)
      return routes.asm.preparation.detail(id, q)
    }

    // 3. Canonical Cruise Management / Operations / Ship Management / Legacy /admin/cruises/:id
    const isCruiseDetailPath =
      cleanPath === `/cruise-management/cruises/${id}`
      || cleanPath === `/operations/cruises/${id}`
      || cleanPath === `/operations/reviews/${id}`
      || cleanPath === `/ship-management/preparation/${id}`
      || cleanPath === `/admin/cruises/${id}`

    if (!isCruiseDetailPath) return fallback

    // Normalize legacy /admin/cruises/:id?work=program -> /asm/preparation/:id/...
    if (cleanPath === `/admin/cruises/${id}` && (url.searchParams.get('work') === 'program' || url.searchParams.get('asmTab'))) {
      const asmTab = url.searchParams.get('asmTab')
      const offerId = url.searchParams.get('offerId')
      const q = validCruiseContextId(offerId) ? { offerId } : undefined
      if (asmTab === 'packages') return routes.asm.preparation.packages(id, q)
      if (asmTab === 'locations') return routes.asm.preparation.locations(id, q)
      if (asmTab === 'handoff') return routes.asm.preparation.handoff(id, q)
      if (asmTab === 'program') return routes.asm.preparation.program(id, q)
      return routes.asm.preparation.detail(id, q)
    }

    const section = url.searchParams.get('section')
    const offerId = url.searchParams.get('offerId')
    const query = new URLSearchParams()
    if (validCruiseContextId(offerId)) query.set('offerId', offerId)
    if (section && VALID_CRUISE_SECTIONS.has(section)) query.set('section', section)
    if (url.searchParams.get('step') === 'review') query.set('step', 'review')

    const canonicalBase =
      cleanPath === `/admin/cruises/${id}`
        ? url.searchParams.get('step') === 'review'
          ? `/operations/reviews/${encodeURIComponent(id)}`
          : `/cruise-management/cruises/${encodeURIComponent(id)}`
        : cleanPath
    return canonicalBase + (query.size ? `?${query.toString()}` : '')
  } catch {
    return fallback
  }
}

/** UI context only; Backend permissions and resource ownership remain authoritative. */
export function operationalContext(params: URLSearchParams, currentPathname?: string) {
  const cruiseId = params.get('cruiseId')
  const stopId = params.get('cruiseStopId')
  return {
    cruiseId: validCruiseContextId(cruiseId) ? cruiseId : null,
    stopId: validCruiseContextId(stopId) ? stopId : null,
    returnTo: cruiseContextReturn(params.get('returnTo'), cruiseId, currentPathname),
  }
}

/** Accept only a local return within this verified cruise and excursion. */
export function programResourceReturn(value: string | null, cruiseId: string, excursionId: string): string | null {
  if (!value || /[\\\r\n]/.test(value) || !validCruiseContextId(cruiseId) || !validCruiseContextId(excursionId)) return null
  try {
    const url = new URL(value, 'https://ocevie.invalid')
    if (url.origin !== 'https://ocevie.invalid') return null
    const base = routes.asm.programs.excursion(cruiseId, excursionId)
    if (url.pathname !== base && url.pathname !== `${base}/groups` && !new RegExp(`^${base}/groups/[0-9a-f-]+$`, 'i').test(url.pathname)) return null
    return url.pathname + url.search + url.hash
  } catch { return null }
}
