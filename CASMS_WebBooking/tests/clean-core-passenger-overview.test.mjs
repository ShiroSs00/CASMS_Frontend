import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CleanCoreApiError } from '../src/shared/api/clean-core-errors.ts'
import { clearCleanCoreSession, setCleanCoreAccessToken } from '../src/shared/api/clean-core-session.ts'
import { getPassengerHome } from '../src/features/booking/api/clean-core-passenger-api.ts'
import {
  buildPassengerEntitlementSummary,
  passengerBenefitState,
  extractScheduledEntitlementHighlights,
  formatPassengerCount,
  resolveJourneyStopPhase,
  resolvePassengerOverviewFocus,
  selectRelevantTripStop,
} from '../src/features/booking/lib/passenger-overview.ts'

const BK_1 = '11111111-1111-4111-8111-111111111111'
const CR_1 = '22222222-2222-4222-8222-222222222222'
const ENT_1 = '33333333-3333-4333-8333-333333333333'
const OFF_1 = '44444444-4444-4444-8444-444444444444'
const WIN_1 = '55555555-5555-4555-8555-555555555555'

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

const sampleCard = {
  bookingId: BK_1,
  bookingCode: 'BK-261-01',
  cruiseId: CR_1,
  cruiseCode: 'OV-261',
  cruiseTitle: 'Hạ Long – Cát Bà',
  cruiseStatus: 'IN_PROGRESS',
  departureAt: '2026-12-26T02:00:00Z',
  returnAt: '2026-12-28T04:00:00Z',
  shipName: 'Hải Vân',
  modelVersionId: null,
  isParticipant: true,
  isBooker: false,
  myCabinCode: '206',
  activeEntitlementCount: 2,
  qrEligible: true,
  managedCompanionCount: 1,
}

test('PAX-OV-01: getPassengerHome preserves missing counts as null (never coerces to 0) and validates booleans strictly', async () => {
  setCleanCoreAccessToken('pax-ov-tok')
  try {
    const partial = await getPassengerHome({
      fetchImpl: async () =>
        jsonResponse({
          profile: null,
          currentTrip: { ...sampleCard, activeEntitlementCount: null, managedCompanionCount: undefined },
          currentTripConflict: false,
          nearestUpcomingTrip: null,
          upcomingTripCount: 0,
          completedTripCount: null,
          pendingClaimCount: undefined,
          managedCompanionCount: 1,
          totalActiveEntitlementCount: null,
          qrEligibleTripCount: 1,
          bookerOnlyBookingCount: 0,
        }),
    })
    assert.equal(partial.upcomingTripCount, 0)
    assert.equal(partial.completedTripCount, null)
    assert.equal(partial.pendingClaimCount, null)
    assert.equal(partial.totalActiveEntitlementCount, null)
    assert.equal(partial.currentTrip?.activeEntitlementCount, null)
    assert.equal(partial.currentTrip?.managedCompanionCount, null)
    assert.equal(formatPassengerCount(0, 'chuyến'), '0 chuyến')
    assert.equal(formatPassengerCount(null, 'chuyến'), 'Chưa có dữ liệu')

    // Missing boolean currentTripConflict fails closed instead of silently becoming false
    await assert.rejects(
      () => getPassengerHome({
        fetchImpl: async () => jsonResponse({ currentTrip: null, nearestUpcomingTrip: null }),
      }),
      err => err instanceof CleanCoreApiError && err.code === 'INVALID_HOME_TRIP_CONFLICT',
    )
  } finally {
    clearCleanCoreSession()
  }
})

test('PAX-OV-02: resolvePassengerOverviewFocus strictly orders CONFLICT > CURRENT > UPCOMING > BOOKER_ONLY > HISTORY > EMPTY', () => {
  const base = {
    profile: null,
    currentTrip: null,
    currentTripConflict: false,
    nearestUpcomingTrip: null,
    upcomingTripCount: 0,
    completedTripCount: 0,
    pendingClaimCount: 0,
    managedCompanionCount: 0,
    totalActiveEntitlementCount: 0,
    qrEligibleTripCount: 0,
    bookerOnlyBookingCount: 0,
  }

  // Conflict ALWAYS wins even if currentTrip or nearestUpcomingTrip is present
  assert.equal(
    resolvePassengerOverviewFocus({ ...base, currentTripConflict: true, currentTrip: sampleCard, nearestUpcomingTrip: sampleCard }),
    'CONFLICT',
  )
  assert.equal(resolvePassengerOverviewFocus({ ...base, currentTrip: sampleCard }), 'CURRENT')
  assert.equal(resolvePassengerOverviewFocus({ ...base, nearestUpcomingTrip: sampleCard }), 'UPCOMING')
  assert.equal(resolvePassengerOverviewFocus({ ...base, bookerOnlyBookingCount: 2 }), 'BOOKER_ONLY')
  assert.equal(resolvePassengerOverviewFocus({ ...base, completedTripCount: 1 }), 'HISTORY')
  assert.equal(resolvePassengerOverviewFocus(base), 'EMPTY')
})

test('PAX-OV-03: selectRelevantTripStop and extractScheduledEntitlementHighlights use real itinerary & meeting points', () => {
  const detail = {
    bookingId: BK_1,
    bookingCode: 'BK-261-01',
    cruiseId: CR_1,
    cruiseCode: 'OV-261',
    cruiseTitle: 'Hạ Long – Cát Bà',
    cruiseStatus: 'IN_PROGRESS',
    departureAt: '2026-12-26T02:00:00Z',
    returnAt: '2026-12-28T04:00:00Z',
    actualStartAt: '2026-12-26T02:05:00Z',
    actualCompletionAt: null,
    durationDays: 3,
    scopeCountry: 'VN',
    shipSummary: null,
    isBooker: false,
    isParticipant: true,
    myBookingPassengerId: BK_1,
    myFullName: 'Hoài An',
    myPassengerStatus: 'CONFIRMED',
    myCheckinStatus: 'CHECKED_IN',
    myCabinCode: '206',
    myCabinTypeName: 'Deluxe',
    myDeckCode: 'D2',
    packageName: 'Khám phá',
    qrMetadata: { qrIssuanceEligible: true, activeCredentialStatus: null, activeCredentialExpiresAt: null, allowedActions: ['ISSUE_QR'] },
    itinerary: [
      {
        seq: 1,
        portCode: 'CB',
        portName: 'Cát Bà',
        countryCode: 'VN',
        plannedArrivalAt: '2026-12-27T01:30:00Z',
        plannedDepartureAt: '2026-12-27T09:00:00Z',
        earliestDisembarkAt: '2026-12-27T02:00:00Z',
        allAboardDeadlineAt: '2026-12-27T08:30:00Z',
        actualStatus: 'ARRIVED',
        actualArrivedAt: '2026-12-27T02:05:00Z',
        actualDepartedAt: null,
        estimatedArrivalAt: null,
        estimatedDepartureAt: null,
        effectiveArrivalAt: '2026-12-27T02:05:00Z',
        effectiveDepartureAt: '2026-12-27T09:00:00Z',
        timingStatus: 'DELAYED',
        delayMinutes: 35,
        publicSafeMessage: null,
        estimateUpdatedAt: null,
      },
    ],
    entitlements: [
      {
        entitlementId: ENT_1,
        cruiseOfferingId: OFF_1,
        benefitCategory: 'ACTIVITY',
        offeringName: 'Chèo kayak',
        description: null,
        entitlementSource: 'PACKAGE',
        status: 'ACTIVE',
        validFrom: null,
        validTo: null,
        locationSummary: 'Quầy hoạt động',
        deckCode: 'D1',
        modelAreaId: null,
        usageConditions: null,
        entitlementState: 'AVAILABLE',
        currentlyScheduled: true,
        scheduledWindows: [
          { windowId: WIN_1, seq: 1, cruisePortId: null, startsAt: '2026-12-27T06:00:00Z', endsAt: '2026-12-27T07:00:00Z', capacity: 16 },
        ],
      },
    ],
    menus: [],
    regulations: [],
    travelCompanions: [],
    managedCompanions: [],
    usageHistory: null,
    shipMapAvailable: true,
    assetAvailability: 'AVAILABLE',
    cacheMetadata: null,
  }

  const nowMs = Date.parse('2026-12-27T04:00:00Z')
  const stop = selectRelevantTripStop(detail, nowMs)
  assert.equal(stop?.stop.portName, 'Cát Bà')
  assert.equal(stop?.allAboardDeadlineAt, '2026-12-27T08:30:00Z')

  const benefits = extractScheduledEntitlementHighlights(detail, nowMs)
  assert.equal(benefits.length, 1)
  assert.equal(benefits[0].meetingPoint, 'Quầy hoạt động · Boong 1')
  assert.equal(benefits[0].nextWindowStart, '2026-12-27T06:00:00Z')
})

test('PAX-OV-04: resolveJourneyStopPhase and buildPassengerEntitlementSummary reflect real itinerary & entitlement states', () => {
  const nowMs = Date.parse('2026-12-27T04:00:00Z')
  assert.equal(
    resolveJourneyStopPhase({ actualStatus: 'DEPARTED', actualDepartedAt: '2026-12-26T08:00:00Z', actualArrivedAt: '2026-12-26T03:00:00Z', effectiveArrivalAt: null, plannedArrivalAt: null, effectiveDepartureAt: null, plannedDepartureAt: null }, nowMs),
    'DEPARTED',
  )
  assert.equal(
    resolveJourneyStopPhase({ actualStatus: 'ARRIVED', actualDepartedAt: null, actualArrivedAt: '2026-12-27T02:05:00Z', effectiveArrivalAt: null, plannedArrivalAt: null, effectiveDepartureAt: null, plannedDepartureAt: null }, nowMs),
    'ARRIVED',
  )
  assert.equal(
    resolveJourneyStopPhase({ actualStatus: null, actualDepartedAt: null, actualArrivedAt: null, effectiveArrivalAt: '2026-12-28T01:00:00Z', plannedArrivalAt: null, effectiveDepartureAt: '2026-12-28T04:00:00Z', plannedDepartureAt: null }, nowMs),
    'UPCOMING',
  )

  const summary = buildPassengerEntitlementSummary({
    entitlements: [
      { entitlementId: '1', cruiseOfferingId: 'o1', benefitCategory: 'DINING', offeringName: 'Ăn tối', status: 'ACTIVE', entitlementState: 'USED', currentlyScheduled: false, scheduledWindows: [] },
      { entitlementId: '2', cruiseOfferingId: 'o2', benefitCategory: 'ACTIVITY', offeringName: 'Kayak', status: 'ACTIVE', entitlementState: 'AVAILABLE', currentlyScheduled: true, scheduledWindows: [] },
      { entitlementId: '3', cruiseOfferingId: 'o3', benefitCategory: 'SERVICE', offeringName: 'Spa', status: 'ACTIVE', entitlementState: 'AVAILABLE', currentlyScheduled: false, scheduledWindows: [] },
    ],
  })
  assert.equal(summary.totalCount, 3)
  assert.equal(summary.usedCount, 1)
  assert.equal(summary.scheduledNowCount, 1)
  assert.equal(summary.availableCount, 1)
  assert.equal(summary.otherCount, 0)
  assert.equal(summary.byCategory.length, 3)
})

test('PAX-R1: a schedule is not proof of arrival or departure', () => {
  const now = Date.parse('2026-12-28T03:00:00Z')
  const stop = { seq: 1, actualStatus: 'NOT_RECORDED', plannedArrivalAt: '2026-12-28T01:00:00Z',
    allAboardDeadlineAt: '2026-12-28T01:45:00Z', plannedDepartureAt: '2026-12-28T02:00:00Z' }
  assert.equal(resolveJourneyStopPhase(stop, now), 'AWAITING')
  assert.equal(selectRelevantTripStop({ itinerary: [stop, { ...stop, seq: 2 }] }, now), null)
  const arrived = { ...stop, actualStatus: 'RECORDED', actualArrivedAt: stop.plannedArrivalAt }
  assert.equal(resolveJourneyStopPhase(arrived, now), 'ARRIVED')
  assert.equal(selectRelevantTripStop({ itinerary: [arrived] }, now)?.allAboardDeadlineAt, null)
  const departed = { ...arrived, plannedDepartureAt: '2026-12-28T05:00:00Z', actualDepartedAt: stop.plannedDepartureAt }
  assert.equal(selectRelevantTripStop({ itinerary: [departed] }, now), null)
})

test('PAX-R1: HAS_ENTITLEMENT preserves status and separates service window from right validity', () => {
  const now = Date.parse('2026-12-28T03:00:00Z')
  const win = { startsAt: '2026-12-28T02:30:00Z', endsAt: '2026-12-28T03:30:00Z' }
  const item = { entitlementState: 'HAS_ENTITLEMENT', status: 'ACTIVE', currentlyScheduled: true,
    validFrom: '2026-12-27T00:00:00Z', validTo: '2026-12-29T00:00:00Z', scheduledWindows: [win] }
  const detail = { entitlements: [item] }
  assert.equal(buildPassengerEntitlementSummary(detail, now).scheduledNowCount, 1)
  assert.equal(passengerBenefitState(item, Date.parse(win.startsAt)), 'scheduled')
  assert.equal(passengerBenefitState(item, Date.parse(win.endsAt)), 'available')
  assert.equal(extractScheduledEntitlementHighlights(detail, Date.parse(win.endsAt)).length, 0)
  assert.equal(passengerBenefitState(item, Date.parse(item.validTo)), 'expired')
  assert.equal(buildPassengerEntitlementSummary(detail, Date.parse(item.validTo)).expiredCount, 1)
  assert.equal(buildPassengerEntitlementSummary(detail, Date.parse(item.validFrom) - 1).futureCount, 1)
  assert.equal(passengerBenefitState({ ...item, status: 'REVOKED' }, now), 'expired')
  assert.equal(passengerBenefitState({ ...item, status: 'UNKNOWN' }, now), 'unknown')
})

test('PAX-REDESIGN-20270102: Passenger /my-trips uses unified upcoming boarding pass, separated directory header, tabbed active details & collapsible entitlements', () => {
  const dir = dirname(fileURLToPath(import.meta.url))
  const myTripsSrc = readFileSync(resolve(dir, '../src/features/booking/pages/CleanCoreMyTripsPage.tsx'), 'utf8')
  const chartsSrc = readFileSync(resolve(dir, '../src/features/booking/components/PassengerOverviewCharts.tsx'), 'utf8')
  assert.match(myTripsSrc, /activeTripDetailTab/)
  assert.match(myTripsSrc, /overviewStyles\.phasePillStrip/)
  assert.match(myTripsSrc, /overviewStyles\.upcomingPassCard/)
  assert.match(myTripsSrc, /overviewStyles\.tripsDirectorySection/)
  assert.doesNotMatch(myTripsSrc, /overviewStyles\.statsStrip/)
  assert.match(chartsSrc, /initialLimit = 5/)
})

