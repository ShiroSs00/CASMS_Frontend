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
import { formatDeckLabelVi, localizeVenueSummary } from './clean-core-format.ts'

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
  overdueAllAboardDeadlineAt: string | null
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
    const phase = resolveJourneyStopPhase(s, nowMs)
    if (phase === 'DEPARTED') return false
    if (phase === 'ARRIVED') return true
    const dep = Date.parse(s.effectiveDepartureAt ?? s.plannedDepartureAt ?? '')
    return Number.isFinite(dep) && dep > nowMs
  })
  const chosen = ordered.find(s => resolveJourneyStopPhase(s, nowMs) === 'ARRIVED') ?? upcomingOrActive
  if (!chosen) return null
  const chosenPhase = resolveJourneyStopPhase(chosen, nowMs)
  const allAboardMs = Date.parse(chosen.allAboardDeadlineAt ?? '')
  const hasFutureAllAboard = Number.isFinite(allAboardMs) && allAboardMs > nowMs
  const hasOverdueAllAboard =
    chosenPhase === 'ARRIVED'
    && !chosen.actualDepartedAt
    && Number.isFinite(allAboardMs)
    && allAboardMs <= nowMs
  return {
    stop: chosen,
    arrivalAt: chosen.actualArrivedAt ?? chosen.effectiveArrivalAt ?? chosen.plannedArrivalAt,
    departureAt: chosen.effectiveDepartureAt ?? chosen.plannedDepartureAt,
    allAboardDeadlineAt: hasFutureAllAboard ? chosen.allAboardDeadlineAt : null,
    overdueAllAboardDeadlineAt: hasOverdueAllAboard ? chosen.allAboardDeadlineAt : null,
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
    const state = passengerBenefitState(ent, nowMs)
    if (state !== 'available' && state !== 'scheduled' && state !== 'future') continue
    const sortedWindows = [...ent.scheduledWindows].sort(
      (a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt),
    )
    const nextWin = sortedWindows.find(w => {
      const start = Date.parse(w.startsAt)
      const end = Date.parse(w.endsAt)
      return end > nowMs && start < end && (!ent.validTo || start < Date.parse(ent.validTo))
        && (!ent.validFrom || end > Date.parse(ent.validFrom))
    })
    if (!nextWin) continue
    const localizedVenue = localizeVenueSummary(ent.locationSummary)
    const deckLabel = formatDeckLabelVi(null, ent.deckCode)
    const meetingParts: string[] = []
    if (localizedVenue) meetingParts.push(localizedVenue)
    if (deckLabel && (!localizedVenue || !localizedVenue.toLowerCase().includes(deckLabel.toLowerCase()))) {
      meetingParts.push(deckLabel)
    }
    out.push({
      entitlement: ent,
      nextWindowStart: nextWin?.startsAt ?? null,
      nextWindowEnd: nextWin?.endsAt ?? null,
      meetingPoint: meetingParts.length > 0 ? meetingParts.join(' · ') : null,
    })
  }
  return out.slice(0, 4)
}

export type JourneyStopPhase = 'DEPARTED' | 'ARRIVED' | 'UPCOMING' | 'AWAITING'

export function resolveJourneyStopPhase(stop: TripStopSchedule, nowMs: number = Date.now()): JourneyStopPhase {
  if (Number.isFinite(Date.parse(stop.actualDepartedAt ?? ''))) return 'DEPARTED'
  if (Number.isFinite(Date.parse(stop.actualArrivedAt ?? ''))) return 'ARRIVED'
  const arrival = Date.parse(stop.effectiveArrivalAt ?? stop.plannedArrivalAt ?? '')
  const departure = Date.parse(stop.effectiveDepartureAt ?? stop.plannedDepartureAt ?? '')
  if (arrival <= nowMs || departure <= nowMs) return 'AWAITING'
  return Number.isFinite(arrival) || Number.isFinite(departure) ? 'UPCOMING' : 'AWAITING'
}

export function isPassengerEntitlementRevoked(
  ent: Pick<TripEntitlementDetail, 'status' | 'entitlementState'>,
): boolean {
  return ent.status?.toUpperCase() === 'REVOKED' || ent.entitlementState?.toUpperCase() === 'REVOKED'
}

export function passengerBenefitState(ent: TripEntitlementDetail, nowMs: number) {
  const status = ent.status?.toUpperCase()
  const marker = ent.entitlementState?.toUpperCase()
  if (status === 'EXPIRED' || status === 'REVOKED' || marker === 'EXPIRED' || marker === 'REVOKED') return 'expired'
  if (status !== 'ACTIVE' && status !== 'AVAILABLE') return 'unknown'
  if (marker && !['HAS_ENTITLEMENT', 'AVAILABLE', 'ACTIVE', 'USED', 'CONSUMED', 'REDEEMED'].includes(marker)) return 'unknown'
  const from = ent.validFrom ? Date.parse(ent.validFrom) : -Infinity
  const to = ent.validTo ? Date.parse(ent.validTo) : Infinity
  if (!(from < to)) return 'unknown'
  if (marker === 'USED' || marker === 'CONSUMED' || marker === 'REDEEMED') return 'used'
  if (nowMs >= to) return 'expired'
  if (nowMs < from) return 'future'
  const active = ent.scheduledWindows.length
    ? ent.scheduledWindows.some(w => Date.parse(w.startsAt) <= nowMs && nowMs < Date.parse(w.endsAt))
    : ent.currentlyScheduled
  return active ? 'scheduled' : 'available'
}

export type PassengerEntitlementProgressSummary = {
  totalCount: number
  usedCount: number
  scheduledNowCount: number
  availableCount: number
  revokedCount: number
  expiredCount: number
  futureCount: number
  otherCount: number
  byCategory: ReadonlyArray<{ category: string; count: number }>
}

/**
 * Summarizes real passenger entitlements from PersonalTripDetailView without fabricating
 * per-unit quota ratios when backend does not provide a max/used unit denominator.
 */
export function buildPassengerEntitlementSummary(
  detail: PersonalTripDetailView,
  nowMs: number = Date.now(),
): PassengerEntitlementProgressSummary {
  let usedCount = 0
  let scheduledNowCount = 0
  let availableCount = 0
  let revokedCount = 0
  let expiredCount = 0
  let futureCount = 0
  let otherCount = 0
  const catMap = new Map<string, number>()

  for (const ent of detail.entitlements) {
    if (isPassengerEntitlementRevoked(ent)) {
      revokedCount += 1
    } else {
      const state = passengerBenefitState(ent, nowMs)
      if (state === 'used') usedCount += 1
      else if (state === 'scheduled') scheduledNowCount += 1
      else if (state === 'available') availableCount += 1
      else if (state === 'future') futureCount += 1
      else if (state === 'expired') expiredCount += 1
      else otherCount += 1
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
    revokedCount,
    expiredCount,
    futureCount,
    otherCount,
    byCategory,
  }
}
