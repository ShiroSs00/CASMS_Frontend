import type { CruiseDetailView } from './cruise-view'

/** Keep reference labels while supplementary reads run; never carry capabilities forward. */
export function pendingDetail(incoming: CruiseDetailView, previous: CruiseDetailView | null) {
  if (!previous || previous.cruise.cruiseId !== incoming.cruise.cruiseId) return incoming
  return {
    ...incoming,
    ship: incoming.ship ?? (previous.ship?.shipId === incoming.cruise.shipId ? previous.ship : null),
    itinerary: incoming.itinerary ?? (previous.cruise.sourceVersionId === incoming.cruise.sourceVersionId ? previous.itinerary : null),
  }
}

export function unverifiedDetail(data: CruiseDetailView): CruiseDetailView {
  const blocked = { allowed: false, reason: 'Tải lại thành công để xác nhận điều kiện hiện tại.' }
  return {
    ...data,
    readiness: { ...data.readiness, state: 'UNKNOWN', stale: true, checks: data.readiness.checks.map(check => ({ ...check, state: 'UNKNOWN', reason: blocked.reason })) },
    assignmentCapabilities: { assign: blocked, change: blocked, unassign: blocked },
    shipAssignmentContext: null,
    shipCompatibility: null,
  }
}
