import test from 'node:test'
import assert from 'node:assert/strict'

import { clearCleanCoreSession, setCleanCoreAccessToken } from '../src/shared/api/clean-core-session.ts'
import { validateCleanCoreRelativePath } from '../src/shared/api/clean-core-client.ts'
import {
  buildDraftLegsPreviewPayload,
  commitItineraryMutation,
  createRouteLeg,
  createWeatherReview,
  decodeCruiseItinerary,
  formatFeasibilityIssueVi,
  formatWeatherAvailabilityLabel,
  getCruiseDepartureReadiness,
  isFeasibilitySuccessStatus,
  isRouteLegEffectiveOnDate,
  previewDraftLegs,
  previewInsertStop,
} from '../src/features/planning-clean-core/planning-api.ts'
import {
  buildOperationalEstimatePayload,
  buildTimingIncidentPayload,
  commitOperationalEstimate,
  getOperationalTimeline,
  patchTimingIncident,
  previewOperationalEstimate,
  recordActualStopEvent,
  reportTimingIncident,
} from '../src/features/planning-clean-core/trip-operations-api.ts'
import {
  buildDraftPreviewKey,
  canApplyRecommendedArrival,
  deduplicateFeasibilityIssues,
  extractContiguousPreviewStops,
  formatIctArrivalReference,
  formatStrictKnots,
  formatStrictMinutes,
  isEligiblePlanningPort,
  toIctDateTimeLocal,
  toIctOffsetTimestamp,
} from '../src/features/planning-clean-core/draft-leg-preview-helpers.ts'
import {
  createShip,
  patchShip,
  patchShipPlanningSpeed,
  validateShipSpeedInput,
} from '../src/features/fleet-clean-core/fleet-api.ts'

const SHIP_ID = '11111111-1111-4111-8111-111111111111'
const PORT_A = '22222222-2222-4222-8222-222222222222'
const PORT_B = '33333333-3333-4333-8333-333333333333'
const CRUISE_ID = '44444444-4444-4444-8444-444444444444'
const ROUTE_VER_1 = '55555555-5555-4555-8555-555555555555'

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: {
      ...(status === 204 ? {} : { 'content-type': 'application/json' }),
      ...extraHeaders,
    },
  })
}

function seedSession() {
  clearCleanCoreSession()
  setCleanCoreAccessToken('test-jwt-sc-fe-r1')
}

test('FE-01 / T01: allowlist admits /itinerary/legs/preview and /ships/{uuid}/planning-speed, rejects invalid paths', () => {
  assert.equal(validateCleanCoreRelativePath('/itinerary/legs/preview'), '/itinerary/legs/preview')
  assert.equal(
    validateCleanCoreRelativePath(`/ships/${SHIP_ID}/planning-speed`),
    `/ships/${SHIP_ID}/planning-speed`,
  )

  const invalidPaths = [
    '/ships/not-a-uuid/planning-speed',
    `/ships/${SHIP_ID}/planning-speed/extra`,
    '/itinerary/legs/preview/extra',
    '/route-legs/estimate',
    'https://evil.example/itinerary/legs/preview',
    '/api/itinerary/legs/preview',
    '/itinerary/../itinerary/legs/preview',
    `/ships/${SHIP_ID}/planning-speed?foo=bar`,
  ]
  for (const bad of invalidPaths) {
    assert.throws(() => validateCleanCoreRelativePath(bad), `Expected reject for ${bad}`)
  }
})

test('FE-01B / T04-T06: previewDraftLegs serializes clean payload, distinguishes null vs 0, and decodes V43.1 fields', async () => {
  seedSession()
  let capturedUrl = ''
  let capturedMethod = ''
  let capturedBody = null

  const res = await previewDraftLegs({
    request: {
      shipId: SHIP_ID,
      stops: [
        { seq: 1, portId: PORT_A, arrivalAt: '2026-12-20T07:00:00+07:00', departureAt: '2026-12-20T08:00:00+07:00' },
        { seq: 2, portId: PORT_B, arrivalAt: null, departureAt: null },
      ],
      legs: [
        { seq: 1, fromStopSeq: 1, toStopSeq: 2, routeLegVersionId: ROUTE_VER_1 },
        { seq: 2, fromStopSeq: 1, toStopSeq: 2, routeLegVersionId: ROUTE_VER_1 },
        { seq: 3, fromStopSeq: 1, toStopSeq: 3, routeLegVersionId: ROUTE_VER_1 },
      ],
    },
    fetchImpl: async (url, init) => {
      capturedUrl = String(url)
      capturedMethod = init.method
      capturedBody = JSON.parse(String(init.body))
      return jsonResponse({
        shipId: SHIP_ID,
        cruiseId: null,
        overallStatus: 'UNKNOWN',
        legs: [
          {
            seq: 1,
            fromStopSeq: 1,
            toStopSeq: 2,
            fromPortId: PORT_A,
            fromPortCode: 'HALONG',
            toPortId: PORT_B,
            toPortCode: 'DANANG',
            routeLegVersionId: ROUTE_VER_1,
            plannedDepartureAt: '2026-12-20T08:00:00+07:00',
            plannedArrivalAt: null,
            confirmedTravelMinutes: 220,
            minimumTravelMinutes: 240,
            recommendedTravelMinutes: 330,
            mandatoryBufferMinutes: 0,
            optionalReserveMinutes: 30,
            earliestArrivalAt: '2026-12-20T12:00:00+07:00',
            recommendedArrivalAt: '2026-12-20T13:30:00+07:00',
            confirmedDistanceNauticalMiles: 60,
            vesselMaxSpeedKnots: 15,
            vesselCruisingSpeedKnots: 12,
            cruisingSpeedSource: 'OPS_LOG',
            requiredAverageSpeedKnots: null,
            allocatedSailingMinutes: null,
            slackMinutes: null,
            status: 'UNKNOWN',
            issues: [
              { code: 'ARRIVAL_TIME_NOT_SELECTED', severity: 'INFO', field: 'stops[1].arrivalAt', message: 'Arrival not selected' },
            ],
          },
        ],
        issues: [],
      })
    },
  })

  assert.equal(capturedMethod, 'POST')
  assert.ok(capturedUrl.endsWith('/api/itinerary/legs/preview'))
  assert.equal('cruiseId' in capturedBody, false)
  assert.equal(capturedBody.stops.length, 2)
  assert.equal(capturedBody.stops[1].arrivalAt, null)
  assert.equal(capturedBody.legs.length, 1)
  assert.equal(res.overallStatus, 'UNKNOWN')
  assert.equal(isFeasibilitySuccessStatus('UNKNOWN'), false, 'UNKNOWN is never FEASIBLE/success')
  assert.equal(res.legs[0].minimumTravelMinutes, 240)
  assert.equal(res.legs[0].mandatoryBufferMinutes, 0)
  assert.equal(res.legs[0].allocatedSailingMinutes, null)
  assert.equal(res.legs[0].slackMinutes, null)
  assert.equal(res.legs[0].requiredAverageSpeedKnots, null)

  const persisted = decodeCruiseItinerary({
    cruiseId: CRUISE_ID,
    revision: 4,
    overallStatus: 'FEASIBLE',
    stops: [],
    legs: [
      {
        id: ROUTE_VER_1,
        seq: 1,
        fromStopId: PORT_A,
        toStopId: PORT_B,
        fromPortId: PORT_A,
        fromPortCode: 'HALONG',
        toPortId: PORT_B,
        toPortCode: 'DANANG',
        confirmedDurationMinutesSnapshot: 220,
        minimumTravelMinutes: 240,
        mandatoryBufferMinutes: 0,
        optionalReserveMinutes: 30,
        plannedDepartureAt: '2026-12-20T08:00:00+07:00',
        plannedArrivalAt: '2026-12-20T13:30:00+07:00',
        allocatedSailingMinutes: 330,
        slackMinutes: 0,
        status: 'FEASIBLE',
        issues: [],
      },
    ],
    issues: [],
  })
  assert.equal(persisted.legs[0].confirmedDurationMinutesSnapshot, 220)
  assert.equal(persisted.legs[0].minimumTravelMinutes, 240)
  assert.equal(persisted.legs[0].slackMinutes, 0)

  assert.doesNotMatch(
    formatFeasibilityIssueVi({ code: 'UNMAPPED_CODE', severity: 'ERROR', message: '{"stack":"java.lang.NullPointerException"}', entityId: null }),
    /NullPointerException|\{/,
  )
  assert.throws(() => buildDraftLegsPreviewPayload({
    shipId: SHIP_ID,
    stops: [
      { seq: 1, portId: PORT_A, arrivalAt: null, departureAt: null },
      { seq: 2, portId: PORT_B, arrivalAt: null, departureAt: null },
    ],
  }))
})

test('FE-02 / T02: ship speed validation, create/patch omit unchanged fields, and OPS planning-speed PATCH', async () => {
  seedSession()
  const MODEL_VER_ID = '66666666-6666-4666-8666-666666666666'

  assert.equal(validateShipSpeedInput({ maxSpeedRaw: '0', maxSpeedSource: 'VR' }).valid, false)
  assert.equal(validateShipSpeedInput({ maxSpeedRaw: '60.01', maxSpeedSource: 'VR' }).valid, false)
  assert.equal(validateShipSpeedInput({ maxSpeedRaw: '15.123', maxSpeedSource: 'VR' }).valid, false)
  assert.equal(validateShipSpeedInput({ maxSpeedRaw: '15.50', maxSpeedSource: 'VR' }).valid, true)
  assert.equal(validateShipSpeedInput({ maxSpeedRaw: '15', maxSpeedSource: '' }).valid, false)
  assert.equal(
    validateShipSpeedInput({ maxSpeedRaw: '15', maxSpeedSource: 'VR-2026', cruisingSpeedRaw: '16', cruisingSpeedSource: 'OPS' }).valid,
    false,
  )

  let createBody = null
  const created = await createShip({
    code: 'OV-SP01',
    name: 'OceVie Speed',
    modelVersionId: MODEL_VER_ID,
    registrationNumber: 'VN-9999',
    registrationCountry: 'vn',
    operatingCapacity: 80,
    maxSpeedKnots: 15,
    maxSpeedSource: 'VR-2026',
    cruisingSpeedKnots: 12,
    cruisingSpeedSource: 'OPS_LOG',
    fetchImpl: async (_url, init) => {
      createBody = JSON.parse(String(init.body))
      return jsonResponse({
        id: SHIP_ID, code: 'OV-SP01', name: 'OceVie Speed', modelVersionId: MODEL_VER_ID,
        registrationNumber: 'VN-9999', registrationCountry: 'VN', operatingCapacity: 80,
        status: 'ACTIVE', revision: 1, maxSpeedKnots: 15, maxSpeedSource: 'VR-2026',
        cruisingSpeedKnots: 12, cruisingSpeedSource: 'OPS_LOG',
      }, 201)
    },
  })
  assert.equal(createBody.maxSpeedKnots, 15)
  assert.equal(created.cruisingSpeedKnots, 12)

  let patchBody = null
  await patchShip({
    shipId: SHIP_ID, name: 'OceVie Speed Renamed', operatingCapacity: 80, status: 'ACTIVE', revision: 1,
    fetchImpl: async (_url, init) => {
      patchBody = JSON.parse(String(init.body))
      return jsonResponse({
        id: SHIP_ID, code: 'OV-SP01', name: 'OceVie Speed Renamed', modelVersionId: MODEL_VER_ID,
        registrationNumber: 'VN-9999', registrationCountry: 'VN', operatingCapacity: 80,
        status: 'ACTIVE', revision: 2, maxSpeedKnots: 15, maxSpeedSource: 'VR-2026',
        cruisingSpeedKnots: 12, cruisingSpeedSource: 'OPS_LOG',
      })
    },
  })
  assert.equal('maxSpeedKnots' in patchBody, false)
  assert.equal('cruisingSpeedKnots' in patchBody, false)

  let opsBody = null
  await patchShipPlanningSpeed({
    shipId: SHIP_ID, revision: 2, cruisingSpeedKnots: 12.5, cruisingSpeedSource: 'OPS_CALIBRATION', reason: 'Seasonal',
    fetchImpl: async (_url, init) => {
      opsBody = JSON.parse(String(init.body))
      return jsonResponse({
        id: SHIP_ID, code: 'OV-SP01', name: 'OceVie Speed Renamed', modelVersionId: MODEL_VER_ID,
        registrationNumber: 'VN-9999', registrationCountry: 'VN', operatingCapacity: 80,
        status: 'ACTIVE', revision: 3, maxSpeedKnots: 15, maxSpeedSource: 'VR-2026',
        cruisingSpeedKnots: 12.5, cruisingSpeedSource: 'OPS_CALIBRATION',
      })
    },
  })
  assert.deepEqual(Object.keys(opsBody).sort(), ['cruisingSpeedKnots', 'cruisingSpeedSource', 'reason', 'revision'])
})

test('FE-03 / R1.1-01 / T03: createRouteLeg enforces mandatory effectiveFrom/effectiveTo/confirmedAt/sourceReference/confirmedByExternal for BOTH DRAFT & CONFIRMED', async () => {
  seedSession()
  const base = {
    originPortId: PORT_A,
    destinationPortId: PORT_B,
    confirmedTravelMinutes: 220,
    planningBufferMinutes: 0,
    bufferClassification: 'OPTIONAL',
    optionalReserveMinutes: 15,
    distanceNauticalMiles: 60,
    effectiveFrom: '2026-12-01',
    effectiveTo: '2026-12-31',
    status: 'CONFIRMED',
    sourceReference: 'Hải đồ 04/2026',
    confirmedByExternal: 'Cảng vụ Hàng hải',
    confirmedAt: '2026-12-01T08:00:00+07:00',
  }

  // Negative tests: missing mandatory fields MUST be rejected before request
  assert.throws(() => createRouteLeg({ ...base, confirmedAt: '' }), err => err.code === 'ROUTE_LEG_CONFIRMED_AT_REQUIRED')
  assert.throws(() => createRouteLeg({ ...base, status: 'DRAFT', confirmedAt: '' }), err => err.code === 'ROUTE_LEG_CONFIRMED_AT_REQUIRED')
  assert.throws(() => createRouteLeg({ ...base, effectiveFrom: '' }), err => err.code === 'ROUTE_LEG_EFFECTIVE_DATES_REQUIRED')
  assert.throws(() => createRouteLeg({ ...base, effectiveTo: '' }), err => err.code === 'ROUTE_LEG_EFFECTIVE_DATES_REQUIRED')
  assert.throws(() => createRouteLeg({ ...base, effectiveFrom: '2026-12-31', effectiveTo: '2026-12-01' }), err => err.code === 'ROUTE_LEG_EFFECTIVE_DATES_INVALID')
  assert.throws(() => createRouteLeg({ ...base, sourceReference: '' }), err => err.code === 'ROUTE_LEG_SOURCE_REFERENCE_REQUIRED')
  assert.throws(() => createRouteLeg({ ...base, confirmedByExternal: '' }), err => err.code === 'ROUTE_LEG_CONFIRMED_BY_REQUIRED')

  // Strict BE-like fixture rejects missing mandatory fields with 400
  let confirmedPayload = null
  const confirmed = await createRouteLeg({
    ...base,
    fetchImpl: async (_url, init) => {
      confirmedPayload = JSON.parse(String(init.body))
      if (!confirmedPayload.effectiveFrom || !confirmedPayload.effectiveTo || !confirmedPayload.confirmedAt || !confirmedPayload.sourceReference || !confirmedPayload.confirmedByExternal) {
        return jsonResponse({ status: 400, code: 'VALIDATION_ERROR' }, 400)
      }
      return jsonResponse({
        id: ROUTE_VER_1, originPortId: PORT_A, originPortCode: 'HALONG', destinationPortId: PORT_B, destinationPortCode: 'DANANG',
        version: 1, confirmedTravelMinutes: 220, planningBufferMinutes: 0, bufferClassification: 'OPTIONAL',
        optionalReserveMinutes: 15, requiredSailingMinutes: 220, distanceNauticalMiles: 60,
        effectiveFrom: '2026-12-01', effectiveTo: '2026-12-31', status: 'CONFIRMED',
        sourceReference: 'Hải đồ 04/2026', confirmedByExternal: 'Cảng vụ Hàng hải', confirmedAt: '2026-12-01T08:00:00+07:00', revision: 1,
      }, 201)
    },
  })

  assert.equal(confirmedPayload.status, 'CONFIRMED')
  assert.equal(confirmedPayload.planningBufferMinutes, 0)
  assert.equal(confirmedPayload.confirmedAt, '2026-12-01T08:00:00+07:00')
  assert.equal(isRouteLegEffectiveOnDate(confirmed, '2026-12-20'), true)
  assert.equal(isRouteLegEffectiveOnDate(confirmed, '2027-01-05'), false)

  let draftPayload = null
  await createRouteLeg({
    ...base,
    status: 'DRAFT',
    bufferClassification: 'MANDATORY',
    fetchImpl: async (_url, init) => {
      draftPayload = JSON.parse(String(init.body))
      return jsonResponse({
        id: ROUTE_VER_1, originPortId: PORT_A, originPortCode: 'HALONG', destinationPortId: PORT_B, destinationPortCode: 'DANANG',
        version: 1, confirmedTravelMinutes: 220, planningBufferMinutes: 0, bufferClassification: 'MANDATORY',
        optionalReserveMinutes: 15, requiredSailingMinutes: 220, distanceNauticalMiles: 60,
        effectiveFrom: '2026-12-01', effectiveTo: '2026-12-31', status: 'DRAFT',
        sourceReference: 'Hải đồ 04/2026', confirmedByExternal: 'Cảng vụ Hàng hải', confirmedAt: '2026-12-01T08:00:00+07:00', revision: 1,
      }, 201)
    },
  })
  assert.equal(draftPayload.status, 'DRAFT')
  assert.equal(draftPayload.confirmedAt, '2026-12-01T08:00:00+07:00')
})

test('FE-04 & FE-05 / T04-T09: Vietnamese dd/MM/yyyy HH:mm format, cross-day ICT, contiguous stops, insert-stop & 409 commit', async () => {
  seedSession()
  assert.equal(toIctOffsetTimestamp('2026-12-20T08:00'), '2026-12-20T08:00:00+07:00')
  assert.equal(toIctDateTimeLocal('2026-12-21T01:30:00+07:00'), '2026-12-21T01:30')
  assert.equal(formatIctArrivalReference('2026-12-20T12:00:00+07:00', '2026-12-20T08:00:00+07:00'), '20/12/2026 12:00')
  assert.equal(formatIctArrivalReference('2026-12-21T01:30:00+07:00', '2026-12-20T22:00:00+07:00'), '21/12/2026 01:30 (qua ngày)')

  assert.equal(formatStrictMinutes(null), '—')
  assert.equal(formatStrictMinutes(0), '0 phút')
  assert.equal(formatStrictKnots(null), '—')
  assert.equal(formatStrictKnots(0), '0 kn')

  const stops = extractContiguousPreviewStops([
    { seq: 1, portId: PORT_A, arrivalLocal: '', departureLocal: '2026-12-20T08:00' },
    { seq: 2, portId: '', arrivalLocal: '', departureLocal: '' },
    { seq: 3, portId: PORT_B, arrivalLocal: '2026-12-20T14:00', departureLocal: '' },
  ])
  assert.equal(stops.length, 0)

  const validPrefix = extractContiguousPreviewStops([
    { seq: 1, portId: PORT_A, arrivalLocal: '', departureLocal: '2026-12-20T08:00' },
    { seq: 2, portId: PORT_B, arrivalLocal: '', departureLocal: '' },
  ])
  assert.equal(validPrefix.length, 2)
  assert.notEqual(
    buildDraftPreviewKey({ shipId: SHIP_ID, stops: validPrefix }),
    buildDraftPreviewKey({ shipId: CRUISE_ID, stops: validPrefix }),
  )

  const legUnconfigured = {
    seq: 1, fromStopSeq: 1, toStopSeq: 2, fromPortId: PORT_A, fromPortCode: 'A', toPortId: PORT_B, toPortCode: 'B',
    routeLegVersionId: ROUTE_VER_1, plannedDepartureAt: '2026-12-20T08:00:00+07:00', plannedArrivalAt: null,
    confirmedTravelMinutes: 220, planningBufferMinutes: 30, requiredSailingMinutes: 250,
    minimumTravelMinutes: 240, recommendedTravelMinutes: null, mandatoryBufferMinutes: 0, optionalReserveMinutes: 30,
    planningEarliestArrivalAt: null, earliestArrivalAt: '2026-12-20T12:00:00+07:00', recommendedArrivalAt: null,
    confirmedDistanceNauticalMiles: 60, vesselMaxSpeedKnots: 15, vesselCruisingSpeedKnots: null, cruisingSpeedSource: null,
    requiredAverageSpeedKnots: null, allocatedSailingMinutes: null, slackMinutes: null,
    status: 'WARNING', issues: [{ code: 'SHIP_CRUISING_SPEED_UNCONFIGURED', severity: 'WARNING', message: 'No Vref', entityId: null }],
  }
  assert.equal(canApplyRecommendedArrival(legUnconfigured, false, false), false)
  assert.equal(deduplicateFeasibilityIssues([
    { code: 'LEG_TIME_INSUFFICIENT', severity: 'ERROR', message: 'a', entityId: null },
    { code: 'LEG_TIME_INSUFFICIENT', severity: 'ERROR', message: 'b', entityId: null },
  ]).length, 1)
  assert.equal(isEligiblePlanningPort({ status: 'ACTIVE', pointKind: 'PORT' }), true)
  assert.equal(isEligiblePlanningPort({ status: 'INACTIVE', pointKind: 'PORT' }), false)

  const ins = await previewInsertStop({
    cruiseId: CRUISE_ID, revision: 3, afterStopId: PORT_A, beforeStopId: PORT_B, candidatePortId: ROUTE_VER_1, requestedStayMinutes: 20,
    fetchImpl: async () => jsonResponse({
      cruiseId: CRUISE_ID, revision: 3, afterStopId: PORT_A, beforeStopId: PORT_B, candidatePortId: ROUTE_VER_1,
      options: [
        { mode: 'KEEP_DOWNSTREAM_SCHEDULE', feasible: false, candidateEarliestArrivalAt: '2026-12-20T12:00:00+07:00', candidateLatestDepartureAt: '2026-12-20T12:00:00+07:00', maxStayMinutes: 0, requestedStayMinutes: 20, remainingSlackMinutes: -20, downstreamShiftMinutes: 0, shiftedCruiseReturnAt: null, issues: [{ code: 'LEG_TIME_INSUFFICIENT', severity: 'ERROR', message: 'No slack' }] },
        { mode: 'SHIFT_DOWNSTREAM_SCHEDULE', feasible: false, candidateEarliestArrivalAt: null, candidateLatestDepartureAt: null, maxStayMinutes: null, requestedStayMinutes: 20, remainingSlackMinutes: null, downstreamShiftMinutes: 20, shiftedCruiseReturnAt: '2026-12-22T18:20:00+07:00', issues: [{ code: 'ROUTE_EXPIRED_AFTER_SHIFT', severity: 'ERROR', message: 'Expired' }] },
      ],
    }),
  })
  assert.match(formatFeasibilityIssueVi(ins.options[1].issues[0]), /hết hiệu lực khi dời lịch/)

  await assert.rejects(
    () => commitItineraryMutation({
      cruiseId: CRUISE_ID,
      body: { revision: 2, newDepartureAt: '2026-12-20T08:00:00+07:00', newReturnAt: '2026-12-22T18:00:00+07:00', stops: [], legs: [] },
      fetchImpl: async () => jsonResponse({ status: 409, code: 'REVISION_CONFLICT' }, 409),
    }),
    err => err.status === 409,
  )
})

test('FE-06 & FE-07 / T10, T11, T13: departure-readiness & weather availability Vietnamese copy', async () => {
  seedSession()
  const dep = await getCruiseDepartureReadiness({
    cruiseId: CRUISE_ID,
    fetchImpl: async () => jsonResponse({
      cruiseId: CRUISE_ID, departureReady: false, inspectionStatus: 'PENDING',
      blockers: [{ code: 'T3_INSPECTION_NOT_READY', message: 'Pending', entityId: SHIP_ID }], issues: [],
    }),
  })
  assert.equal(dep.departureReady, false)
  assert.match(formatFeasibilityIssueVi({ code: 'T3_INSPECTION_NOT_READY', severity: 'ERROR', message: '', entityId: null }), /Đã sẵn sàng/)
  assert.doesNotMatch(formatWeatherAvailabilityLabel('UNAVAILABLE').label, /an toàn/i)

  let reviewHeaders = null
  await createWeatherReview({
    cruiseId: CRUISE_ID, observedImpact: 'Sóng cấp 4', decision: 'MONITOR', reason: 'Theo dõi sát', revision: 7,
    fetchImpl: async (_url, init) => {
      reviewHeaders = init.headers
      return jsonResponse({ id: ROUTE_VER_1 }, 201)
    },
  })
  assert.equal(reviewHeaders['If-Match'], '"7"')
})

test('FE-08 / R1.1-02 / T12: TimingIncidentCreateRequest uses exact BE fields (delayKnown + reportedDelayMinutes, never estimatedDelayMinutes) & estimate uses delayDeltaMinutes', async () => {
  seedSession()
  const STOP_1 = PORT_A
  const EVENT_1 = ROUTE_VER_1
  const INC_1 = '99999999-9999-4999-8999-999999999999'

  assert.equal(validateCleanCoreRelativePath(`/cruises/${CRUISE_ID}/timing-incidents/${INC_1}`), `/cruises/${CRUISE_ID}/timing-incidents/${INC_1}`)

  // Negative check: delayKnown=true without reportedDelayMinutes rejected
  assert.throws(() => buildTimingIncidentPayload({
    cruisePortId: STOP_1, category: 'WEATHER', delayKnown: true, reportedDelayMinutes: null,
    internalNote: 'Sương mù', occurredAt: '2026-12-20T07:10:00+07:00', clientRequestId: 'req-bad-1',
  }))

  // Unknown delay -> delayKnown=false, reportedDelayMinutes=null, NO estimatedDelayMinutes
  let incBody = null
  await reportTimingIncident({
    cruiseId: CRUISE_ID,
    cruisePortId: STOP_1,
    cruiseLegId: null,
    category: 'WEATHER',
    delayKnown: false,
    reportedDelayMinutes: null,
    publicSafeSummary: 'Dự kiến chậm cập cảng do sương mù',
    internalNote: 'Nội bộ thuyền trưởng',
    occurredAt: '2026-12-20T07:10:00+07:00',
    clientRequestId: 'req-inc-1',
    fetchImpl: async (_url, init) => {
      incBody = JSON.parse(String(init.body))
      // Strict BE check: reject wrong legacy field
      if ('estimatedDelayMinutes' in incBody || typeof incBody.delayKnown !== 'boolean') {
        return jsonResponse({ status: 400, code: 'INVALID_TIMING_INCIDENT_PAYLOAD' }, 400)
      }
      return jsonResponse({ id: INC_1 }, 201)
    },
  })
  assert.deepEqual(Object.keys(incBody).sort(), [
    'category',
    'clientRequestId',
    'cruiseLegId',
    'cruisePortId',
    'delayKnown',
    'internalNote',
    'occurredAt',
    'publicSafeSummary',
    'reportedDelayMinutes',
  ])
  assert.equal(incBody.delayKnown, false)
  assert.equal(incBody.reportedDelayMinutes, null)
  assert.equal('estimatedDelayMinutes' in incBody, false)

  // Patch incident when delay becomes known
  let patchIncBody = null
  await patchTimingIncident({
    cruiseId: CRUISE_ID, incidentId: INC_1, delayKnown: true, reportedDelayMinutes: 25,
    fetchImpl: async (_url, init) => {
      assert.equal(init.method, 'PATCH')
      patchIncBody = JSON.parse(String(init.body))
      return jsonResponse({ id: INC_1, delayKnown: true, reportedDelayMinutes: 25 })
    },
  })
  assert.equal(patchIncBody.delayKnown, true)
  assert.equal(patchIncBody.reportedDelayMinutes, 25)

  // Estimate payload uses delayDeltaMinutes (NOT reportedDelayMinutes / NOT deltaMinutes / NEVER shiftActivities)
  const deltaPayload = buildOperationalEstimatePayload({
    baseRevision: 5,
    stopId: STOP_1,
    clientRequestId: 'req-est-1',
    mode: 'DELTA',
    delayDeltaMinutes: 30,
    estimatedArrivalAt: '2026-12-20T12:30:00+07:00',
  })
  assert.equal(deltaPayload.delayDeltaMinutes, 30)
  assert.equal('deltaMinutes' in deltaPayload, false)
  assert.equal('reportedDelayMinutes' in deltaPayload, false)
  assert.equal('estimatedArrivalAt' in deltaPayload, false)
  assert.equal('shiftActivities' in deltaPayload, false)

  const preview = await previewOperationalEstimate({
    cruiseId: CRUISE_ID,
    input: { baseRevision: 5, stopId: STOP_1, mode: 'DELTA', delayDeltaMinutes: 30 },
    fetchImpl: async () => jsonResponse({
      cruiseId: CRUISE_ID, targetStopId: STOP_1, feasible: true, projectedStops: [{ stopId: STOP_1 }],
      projectedActivityImpacts: [{ offeringName: 'Kayak', impactReason: 'Cập cảng trễ 30 phút' }], downstreamConflicts: [],
    }),
  })
  assert.equal(preview.affectedActivities.length, 1)

  const seenReqIds = []
  for (let i = 0; i < 2; i += 1) {
    await commitOperationalEstimate({
      cruiseId: CRUISE_ID,
      input: { baseRevision: 5, stopId: STOP_1, clientRequestId: 'req-est-1', mode: 'DELTA', delayDeltaMinutes: 30 },
      fetchImpl: async (_url, init) => {
        seenReqIds.push(init.headers['Idempotency-Key'])
        return jsonResponse({ cruiseId: CRUISE_ID, cruiseStatus: 'IN_PROGRESS', revision: 6, stops: [], incidents: [], actualEvents: [], affectedActivities: [] })
      },
    })
  }
  assert.deepEqual(seenReqIds, ['req-est-1', 'req-est-1'])

  // Timeline distinguishes actualDelayMinutes vs estimatedDelayMinutes
  const tl = await getOperationalTimeline({
    cruiseId: CRUISE_ID,
    fetchImpl: async () => jsonResponse({
      cruiseId: CRUISE_ID, cruiseStatus: 'IN_PROGRESS', revision: 6,
      stops: [{
        stopId: STOP_1, seq: 1, portId: PORT_A, portCode: 'HALONG',
        plannedArrivalAt: '2026-12-20T07:00:00+07:00', plannedDepartureAt: '2026-12-20T08:00:00+07:00',
        estimatedArrivalAt: '2026-12-20T07:30:00+07:00', estimatedDepartureAt: '2026-12-20T08:30:00+07:00',
        actualArrivalAt: '2026-12-20T07:25:00+07:00', actualDepartureAt: null,
        estimatedDelayMinutes: 30, actualDelayMinutes: 25,
      }],
      incidents: [], actualEvents: [], affectedActivities: [],
    }),
  })
  assert.equal(tl.stops[0].actualDelayMinutes, 25)
  assert.equal(tl.stops[0].estimatedDelayMinutes, 30)

  let corrBody = null
  await recordActualStopEvent({
    cruiseId: CRUISE_ID, stopId: STOP_1, clientEventId: 'evt-2', eventType: 'ARRIVAL',
    occurredAt: '2026-12-20T07:35:00+07:00', supersedesEventId: EVENT_1, correctionReason: 'Nhập nhầm phút cập cảng',
    fetchImpl: async (_url, init) => {
      corrBody = JSON.parse(String(init.body))
      return jsonResponse({ id: '77777777-7777-4777-8777-777777777777' }, 201)
    },
  })
  assert.equal(corrBody.supersedesEventId, EVENT_1)
  assert.equal(corrBody.correctionReason, 'Nhập nhầm phút cập cảng')
})
