/**
 * Pure passenger overview priority & highlight helpers for WebBooking /my-trips.
 * Zero React/DOM imports for direct Node testability.
 */

import type {
  PassengerHomeView,
  PersonalTripDetailView,
  TripEntitlementDetail,
  TripStopSchedule,
} from '../api/clean-core-passenger-api.ts'

export type PassengerOverviewFocus =
  | 'CONFLICT'
  | 'CURRENT'
  | 'UPCOMING'
  | 'BOOKER_ONLY'
  | 'HISTORY'
  | 'EMPTY'

/**
 * Strictly prioritizes:
 * 1. currentTripConflict (must ask passenger to pick exact active trip — never auto-select!)
 * 2. currentTrip
 * 3. nearestUpcomingTrip
 * 4. bookerOnly / history / empty
 */
export function resolvePassengerOverviewFocus(home: PassengerHomeView): PassengerOverviewFocus {
  if (home.currentTripConflict) return 'CONFLICT'
  if (home.currentTrip) return 'CURRENT'
  if (home.nearestUpcomingTrip) return 'UPCOMING'
  if ((home.bookerOnlyBookingCount ?? 0) > 0 && (home.upcomingTripCount ?? 0) === 0 && (home.completedTripCount ?? 0) === 0) {
    return 'BOOKER_ONLY'
  }
  if ((home.completedTripCount ?? 0) > 0) return 'HISTORY'
  return 'EMPTY'
}

/**
 * Preserves null/missing distinction vs real 0 (never turns missing into 0).
 */
export function formatPassengerCount(value: number | null | undefined, unit: string): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return 'Chưa có dữ liệu'
  }
  return `${value} ${unit}`
}

export type ActiveStopHighlight = {
  stop: TripStopSchedule
  arrivalAt: string | null
  departureAt: string | null
  allAboardDeadlineAt: string | null
}

/**
 * Picks the most relevant port stop from real PersonalTripDetailView itinerary data.
 * Never fabricates disembark/return counts or partner pickup confirmations.
 */
export function selectRelevantTripStop(
  detail: PersonalTripDetailView,
  nowMs: number = Date.now(),
): ActiveStopHighlight | null {
  if (!detail.itinerary.length) return null
  const ordered = [...detail.itinerary].sort((a, b) => a.seq - b.seq)
  const upcomingOrActive = ordered.find(s => {
    const dep = Date.parse(s.effectiveDepartureAt ?? s.plannedDepartureAt ?? '')
    return Number.isFinite(dep) && dep >= nowMs
  })
  const chosen = upcomingOrActive ?? ordered[0]
  return {
    stop: chosen,
    arrivalAt: chosen.effectiveArrivalAt ?? chosen.plannedArrivalAt,
    departureAt: chosen.effectiveDepartureAt ?? chosen.plannedDepartureAt,
    allAboardDeadlineAt: chosen.allAboardDeadlineAt,
  }
}

export type ScheduledEntitlementHighlight = {
  entitlement: TripEntitlementDetail
  nextWindowStart: string | null
  nextWindowEnd: string | null
  meetingPoint: string | null
}

export function extractScheduledEntitlementHighlights(
  detail: PersonalTripDetailView,
  nowMs: number = Date.now(),
): readonly ScheduledEntitlementHighlight[] {
  const out: ScheduledEntitlementHighlight[] = []
  for (const ent of detail.entitlements) {
    const sortedWindows = [...ent.scheduledWindows].sort(
      (a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt),
    )
    const nextWin = sortedWindows.find(w => Date.parse(w.endsAt) >= nowMs) ?? sortedWindows[0] ?? null
    const meetingParts = [ent.locationSummary, ent.deckCode ? `Tầng ${ent.deckCode}` : null].filter(Boolean)
    out.push({
      entitlement: ent,
      nextWindowStart: nextWin?.startsAt ?? null,
      nextWindowEnd: nextWin?.endsAt ?? null,
      meetingPoint: meetingParts.length > 0 ? meetingParts.join(' · ') : null,
    })
  }
  return out.slice(0, 4)
}

export type JourneyStopPhase = 'DEPARTED' | 'ARRIVED' | 'UPCOMING'

export function resolveJourneyStopPhase(stop: TripStopSchedule, nowMs: number = Date.now()): JourneyStopPhase {
  const raw = stop.actualStatus?.toUpperCase() ?? ''
  if (raw === 'DEPARTED' || stop.actualDepartedAt) return 'DEPARTED'
  if (raw === 'ARRIVED' || raw === 'AT_PORT' || stop.actualArrivedAt) return 'ARRIVED'
  const depMs = Date.parse(stop.effectiveDepartureAt ?? stop.plannedDepartureAt ?? '')
  if (Number.isFinite(depMs) && depMs < nowMs) return 'DEPARTED'
  const arrMs = Date.parse(stop.effectiveArrivalAt ?? stop.plannedArrivalAt ?? '')
  if (Number.isFinite(arrMs) && arrMs <= nowMs) return 'ARRIVED'
  return 'UPCOMING'
}

export type PassengerEntitlementProgressSummary = {
  totalCount: number
  usedCount: number
  scheduledNowCount: number
  availableCount: number
  otherCount: number
  byCategory: ReadonlyArray<{ category: string; count: number }>
}

/**
 * Summarizes real passenger entitlements from PersonalTripDetailView without fabricating
 * per-unit quota ratios when backend does not provide a max/used unit denominator.
 */
export function buildPassengerEntitlementSummary(
  detail: PersonalTripDetailView,
): PassengerEntitlementProgressSummary {
  let usedCount = 0
  let scheduledNowCount = 0
  let availableCount = 0
  let otherCount = 0
  const catMap = new Map<string, number>()

  for (const ent of detail.entitlements) {
    const state = (ent.entitlementState ?? ent.status ?? '').toUpperCase()
    if (state === 'USED' || state === 'CONSUMED' || state === 'REDEEMED' || state === 'COMPLETED') {
      usedCount += 1
    } else if (ent.currentlyScheduled && (state === 'AVAILABLE' || state === 'ACTIVE' || !state)) {
      scheduledNowCount += 1
    } else if (state === 'AVAILABLE' || state === 'ACTIVE') {
      availableCount += 1
    } else {
      otherCount += 1
    }
    const cat = ent.benefitCategory || 'OTHER'
    catMap.set(cat, (catMap.get(cat) ?? 0) + 1)
  }

  const byCategory = [...catMap.entries()]
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count)

  return {
    totalCount: detail.entitlements.length,
    usedCount,
    scheduledNowCount,
    availableCount,
    otherCount,
    byCategory,
  }
}
