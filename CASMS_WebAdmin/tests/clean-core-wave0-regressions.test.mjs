import test from 'node:test'
import assert from 'node:assert/strict'

import {
  beginCleanCoreAuthAttempt,
  clearCleanCoreSession,
  decodeJwtExpMs,
  getCleanCoreAccessToken,
  getCleanCoreServerNowMs,
  recordCleanCoreServerDate,
  setCleanCoreAccessToken,
} from '../src/shared/api/clean-core-session.ts'
import { CleanCoreApiError, parseCleanCoreHttpError } from '../src/shared/api/clean-core-errors.ts'
import { canonicalRevision, validateCleanCoreRelativePath } from '../src/shared/api/clean-core-client.ts'
import {
  changeCleanCorePassword,
  decodeCleanCoreIdentity,
  peekCleanCoreActivationToken,
  safeCleanCoreStaffReturnTo,
  scrubCleanCoreActivationUrl,
  validateCleanCoreActivationInput,
} from '../src/features/auth/clean-core/clean-core-iam.ts'
import { decodeAdminUserSummary } from '../src/features/admin-users/admin-users-api.ts'
import {
  getSupplierOwnAnalytics,
  listCruiseOfflineReviews,
  decodeFinanceScopes,
} from '../src/features/dashboard-clean-core/dashboard-api.ts'
import {
  computeNiceCeiling,
  formatCompactVnd,
  formatDataCompleteness,
  formatFinanceDateBasisLabel,
  formatOfflineEventTypeLabel,
  formatOfflineReviewReasonLabel,
  formatPercent,
  formatReconciliationStatusLabel,
  formatSettlementStatusLabel,
  formatSupplierDateBasisLabel,
  formatVnd,
  formatVnTime,
} from '../src/features/dashboard-clean-core/dashboard-format.ts'
import { buildFinanceWaterfallSteps } from '../src/features/dashboard-clean-core/dashboard-logic.ts'
import {
  formatIctArrivalReference,
  toIctDateTimeLocal,
} from '../src/features/planning-clean-core/draft-leg-preview-helpers.ts'
import { mapReadinessIssueToAction } from '../src/features/planning-clean-core/planning-integrity.ts'
import {
  decodeSupplierContract,
  formatCatalogStatusLabel,
  formatContractStatusLabel,
  listSupplierShoreConfirmationCruises,
} from '../src/features/catalog-clean-core/catalog-api.ts'
import {
  cancelShipMaintenanceBlock,
  decodeManagerAssignment,
  decodeModelVersion,
  decodeShip,
  getPosDeviceOfferingScope,
  patchShipOfferingPlacement,
} from '../src/features/fleet-clean-core/fleet-api.ts'
import {
  decodeCruiseCost,
  formatVnDateTime,
  getCruiseDepartureReadiness,
  replaceCruiseTeams,
  pendingCruiseTeams,
  teamCostsMatch,
} from '../src/features/planning-clean-core/planning-api.ts'
import {
  buildOperationalEstimatePayload,
  decodeOperationalTimeline,
  normalizeActualEventType,
  getOperationalTimeline,
  listActualStopEvents,
  previewOperationalEstimate,
  recordActualStopEvent,
} from '../src/features/planning-clean-core/trip-operations-api.ts'

const CRUISE_ID = '11111111-1111-4111-8111-111111111111'
const SHIP_ID = '22222222-2222-4222-8222-222222222222'
const STOP_1 = '33333333-3333-4333-8333-333333333333'
const PORT_1 = '44444444-4444-4444-8444-444444444444'
const PLACEMENT_ID = '55555555-5555-4555-8555-555555555555'
const TEAM_1 = '66666666-6666-4666-8666-666666666666'
const TEAM_2 = '77777777-7777-4777-8777-777777777777'
const CONTRACT_1 = '88888888-8888-4888-8888-888888888888'
const SUPPLIER_1 = '99999999-9999-4999-8999-999999999999'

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
  setCleanCoreAccessToken('wave0-admin-token')
}

test('W0-01: replaceCruiseTeams sends single CruiseTeamInput per PUT and threads X-Cruise-Revision', async () => {
  seedSession()
  try {
    const calls = []
    const result = await replaceCruiseTeams({
      cruiseId: CRUISE_ID,
      revision: 4,
      teams: [
        { teamRole: 'SHIP_CREW', supplierTeamId: TEAM_1, contractId: CONTRACT_1 },
        { teamRole: 'HOUSEKEEPING_CREW', supplierTeamId: TEAM_2, contractId: CONTRACT_1 },
      ],
      fetchImpl: async (url, init) => {
        const body = JSON.parse(String(init.body))
        calls.push({ url, method: init.method, ifMatch: init.headers['If-Match'], body })
        const nextRev = calls.length === 1 ? 5 : 6
        return jsonResponse(
          {
            id: calls.length === 1 ? TEAM_1 : TEAM_2,
            teamRole: body.teamRole,
            supplierId: SUPPLIER_1,
            supplierTeamId: body.supplierTeamId,
            contractId: body.contractId,
            headcountInfo: 10,
            billableDays: 2,
            dayRateVnd: 5_000_000,
            totalCostVnd: 10_000_000,
            validFrom: '2026-01-01',
            validTo: '2026-12-31',
            frozen: false,
          },
          200,
          { 'X-Cruise-Revision': String(nextRev) },
        )
      },
    })

    assert.equal(calls.length, 2)
    assert.equal(calls[0].method, 'PUT')
    assert.equal(calls[0].ifMatch, '"4"')
    assert.deepEqual(calls[0].body, { teamRole: 'SHIP_CREW', supplierTeamId: TEAM_1, contractId: CONTRACT_1 })
    assert.equal('teams' in calls[0].body, false)

    assert.equal(calls[1].ifMatch, '"5"')
    assert.deepEqual(calls[1].body, { teamRole: 'HOUSEKEEPING_CREW', supplierTeamId: TEAM_2, contractId: CONTRACT_1 })

    assert.equal(result.teams.length, 2)
    assert.equal(result.cruiseRevision, 6)
  } finally {
    clearCleanCoreSession()
  }
})

test('W0-02: getCruiseDepartureReadiness decodes real BE ready, inspectionReady and string[] blockers', async () => {
  seedSession()
  try {
    const readyRes = await getCruiseDepartureReadiness({
      cruiseId: CRUISE_ID,
      fetchImpl: async () => jsonResponse({
        cruiseId: CRUISE_ID,
        status: 'APPROVED',
        ready: true,
        inspectionReady: true,
        confirmedPassengers: 24,
        checkedInPassengers: 20,
        pendingHoldsCount: 0,
        blockers: [],
        weatherAdvisory: null,
      }),
    })
    assert.equal(readyRes.departureReady, true)
    assert.equal(readyRes.inspectionStatus, 'READY')
    assert.deepEqual(readyRes.blockers, [])

    const blockedRes = await getCruiseDepartureReadiness({
      cruiseId: CRUISE_ID,
      fetchImpl: async () => jsonResponse({
        cruiseId: CRUISE_ID,
        status: 'APPROVED',
        ready: false,
        inspectionReady: false,
        confirmedPassengers: 10,
        checkedInPassengers: 0,
        pendingHoldsCount: 2,
        blockers: ['T3_INSPECTION_NOT_READY', 'PENDING_BOOKING_HOLDS'],
      }),
    })
    assert.equal(blockedRes.departureReady, false)
    assert.equal(blockedRes.inspectionStatus, 'PENDING')
    assert.equal(blockedRes.blockers.length, 2)
    assert.equal(blockedRes.blockers[0].code, 'T3_INSPECTION_NOT_READY')
    assert.ok(blockedRes.blockers[0].message.length > 0)
  } finally {
    clearCleanCoreSession()
  }
})

test('W0-03: TripOpsDtos strict alignment (preview vs commit payload, actualAt, ACTUAL_ARRIVAL, actual-itinerary)', async () => {
  seedSession()
  try {
    // Preview payload must NEVER send clientRequestId or confirmStopIds (BE @JsonIgnoreProperties(ignoreUnknown = false))
    const previewBody = buildOperationalEstimatePayload({
      baseRevision: 3,
      stopId: STOP_1,
      clientRequestId: 'should-not-be-sent-on-preview',
      mode: 'DELTA',
      delayDeltaMinutes: 20,
      publicNotice: 'Sương mù dày',
    }, false)
    assert.equal(previewBody.targetStopId, STOP_1)
    assert.equal(previewBody.publicSafeReason, 'Sương mù dày')
    assert.equal(previewBody.delayDeltaMinutes, 20)
    assert.equal('stopId' in previewBody, false)
    assert.equal('clientRequestId' in previewBody, false)
    assert.equal('confirmStopIds' in previewBody, false)

    // Commit payload includes clientRequestId and confirmStopIds
    const commitBody = buildOperationalEstimatePayload({
      baseRevision: 3,
      stopId: STOP_1,
      clientRequestId: 'req-commit-1',
      mode: 'DELTA',
      delayDeltaMinutes: 20,
      confirmStopIds: [STOP_1],
    }, true)
    assert.equal(commitBody.targetStopId, STOP_1)
    assert.equal(commitBody.clientRequestId, 'req-commit-1')
    assert.deepEqual(commitBody.confirmStopIds, [STOP_1])

    // Preview response decodes BE projectedStops, projectedActivityImpacts, downstreamConflicts, feasible, notice
    const prev = await previewOperationalEstimate({
      cruiseId: CRUISE_ID,
      input: { baseRevision: 3, stopId: STOP_1, mode: 'DELTA', delayDeltaMinutes: 45 },
      fetchImpl: async () => jsonResponse({
        feasible: false,
        notice: 'Xung đột khung giờ cập cảng kế tiếp',
        projectedStops: [{ cruisePortId: STOP_1, seq: 1, portCode: 'VNHLG', projectedDelayMinutes: 45 }],
        projectedActivityImpacts: [
          { offeringName: 'Chèo Kayak', impactStatus: 'ACTIVE', impactReason: 'Lệch khung giờ 45 phút' },
        ],
        downstreamConflicts: ['Điểm dừng kế tiếp bị đẩy quá giới hạn thủy triều'],
      }),
    })
    assert.equal(prev.feasible, false)
    assert.equal(prev.notice, 'Xung đột khung giờ cập cảng kế tiếp')
    assert.equal(prev.affectedActivities.length, 1)
    assert.equal(prev.warnings.length, 1)

    // recordActualStopEvent maps ARRIVAL -> ACTUAL_ARRIVAL and sends actualAt + operationalNote
    let sentEventBody = null
    await recordActualStopEvent({
      cruiseId: CRUISE_ID,
      stopId: STOP_1,
      clientEventId: 'evt-w0-1',
      eventType: 'ARRIVAL',
      occurredAt: '2026-12-20T08:15:00+07:00',
      internalNote: 'Tàu đã neo an toàn',
      fetchImpl: async (_url, init) => {
        sentEventBody = JSON.parse(String(init.body))
        return jsonResponse({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }, 201)
      },
    })
    assert.equal(sentEventBody.eventType, 'ACTUAL_ARRIVAL')
    assert.equal(sentEventBody.actualAt, '2026-12-20T08:15:00+07:00')
    assert.equal(sentEventBody.operationalNote, 'Tàu đã neo an toàn')
    assert.equal('occurredAt' in sentEventBody, false)
    assert.equal('note' in sentEventBody, false)

    // listActualStopEvents hits GET /api/cruises/{id}/actual-itinerary
    const events = await listActualStopEvents({
      cruiseId: CRUISE_ID,
      fetchImpl: async url => {
        assert.equal(url, `/api/cruises/${CRUISE_ID}/actual-itinerary`)
        return jsonResponse([
          {
            id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
            cruisePortId: STOP_1,
            eventType: 'ACTUAL_DISEMBARK',
            actualAt: '2026-12-20T08:30:00+07:00',
            operationalNote: 'Hành khách bắt đầu xuống bờ',
          },
        ])
      },
    })
    assert.equal(events.length, 1)
    assert.equal(events[0].eventType, 'ACTUAL_DISEMBARK')
    assert.equal(events[0].occurredAt, '2026-12-20T08:30:00+07:00')

    // getOperationalTimeline decodes stop.currentEstimate.estimateRevision & keeps missing cruiseStatus fail-closed ''
    const tl = await getOperationalTimeline({
      cruiseId: CRUISE_ID,
      fetchImpl: async () => jsonResponse({
        cruiseId: CRUISE_ID,
        activityImpactWarnings: [],
        stops: [{
          cruisePortId: STOP_1,
          seq: 1,
          portId: PORT_1,
          portCode: 'VNHLG',
          currentEstimate: {
            estimateRevision: 7,
            estimatedArrivalAt: '2026-12-20T08:30:00+07:00',
            estimatedDepartureAt: '2026-12-20T10:30:00+07:00',
            delayDeltaMinutes: 30,
          },
          actualDelayMinutes: 12,
        }],
      }),
    })
    assert.equal(tl.cruiseStatus, '')
    assert.equal(tl.stops[0].estimateRevision, 7)
    assert.equal(tl.stops[0].estimatedDelayMinutes, 30)
    assert.equal(tl.stops[0].actualDelayMinutes, 12)
  } finally {
    clearCleanCoreSession()
  }
})

test('W0-04: Supplier contract accepts EXPIRED status without 502 crash', () => {
  const contract = decodeSupplierContract({
    id: CONTRACT_1,
    supplier_id: SUPPLIER_1,
    code: 'HD-2025-001',
    status: 'EXPIRED',
    valid_from: '2025-01-01',
    valid_to: '2025-12-31',
    revision: 1,
  })
  assert.equal(contract.status, 'EXPIRED')
  assert.equal(formatContractStatusLabel(contract), 'Hết hiệu lực')
  assert.equal(formatCatalogStatusLabel('EXPIRED'), 'Hết hiệu lực')
})

test('W0-05: OPERATIONAL_BLOCKER is context-aware and V47/IAM error codes map to clean Vietnamese', () => {
  const iamErr = parseCleanCoreHttpError(
    409,
    JSON.stringify({ status: 409, code: 'OPERATIONAL_BLOCKER', error: 'Conflict' }),
    'application/json',
    'admin-users',
  )
  assert.match(iamErr.message, /bàn giao/i)

  const domainErr = parseCleanCoreHttpError(
    409,
    JSON.stringify({ status: 409, code: 'OPERATIONAL_BLOCKER', error: 'Conflict' }),
    'application/json',
    'default',
  )
  assert.doesNotMatch(domainErr.message, /bàn giao/i)
  assert.match(domainErr.message, /vận hành|ràng buộc/i)

  const v47Codes = [
    'PASSENGER_SELF_SERVICE_REQUIRED',
    'MAINTENANCE_OVERLAPS_COMMITTED_CRUISE',
    'CAPACITY_EXCEEDS_STANDARD_MODEL',
    'HISTORICAL_CABIN_IMMUTABLE',
    'CUTOVER_PLAN_HASH_MISMATCH',
  ]
  for (const code of v47Codes) {
    const err = parseCleanCoreHttpError(
      409,
      JSON.stringify({ status: 409, code }),
      'application/json',
      'default',
    )
    assert.equal(err.code, code)
    assert.equal(err.message.includes(code), false, `Message leaked raw code ${code}`)
    assert.notEqual(err.message, 'Dữ liệu đã thay đổi hoặc xảy ra xung đột. Vui lòng tải lại trước khi thử lại.')
  }
})

test('W0-06 & W0-07: patchShipOfferingPlacement clears operatingConditions with "" & decodeShip maps VerifiedAt timestamps', async () => {
  seedSession()
  try {
    let sentPatch = null
    await patchShipOfferingPlacement({
      shipId: SHIP_ID,
      placementId: PLACEMENT_ID,
      operatingConditions: null,
      revision: 2,
      fetchImpl: async (_url, init) => {
        sentPatch = JSON.parse(String(init.body))
        return jsonResponse({
          id: PLACEMENT_ID,
          offeringId: CONTRACT_1,
          shipId: SHIP_ID,
          shipAreaId: PORT_1,
          operatingConditions: null,
          status: 'ACTIVE',
          revision: 3,
          operationallyEligible: true,
        })
      },
    })
    assert.equal(sentPatch.operatingConditions, '')

    const ship = decodeShip({
      id: SHIP_ID,
      modelVersionId: PORT_1,
      code: 'OCV-99',
      name: 'OceVie Pearl',
      registrationNumber: 'VN-9901',
      registrationCountry: 'VN',
      operatingCapacity: 80,
      status: 'ACTIVE',
      revision: 2,
      maxSpeedKnots: 18,
      cruisingSpeedKnots: 14,
      maxSpeedVerifiedAt: '2026-12-01T01:00:00Z',
      cruisingSpeedVerifiedAt: '2026-12-05T02:00:00Z',
      cruisingSpeedUpdateReason: 'Hiệu chỉnh theo thử tải mùa đông',
    })
    assert.equal(ship.maxSpeedUpdatedAt, '2026-12-01T01:00:00Z')
    assert.equal(ship.cruisingSpeedUpdatedAt, '2026-12-05T02:00:00Z')
    assert.equal(ship.cruisingSpeedUpdateReason, 'Hiệu chỉnh theo thử tải mùa đông')
  } finally {
    clearCleanCoreSession()
  }
})

test('W0-08: StrictMode-safe activation token peek/scrub, >72-byte password guard, server clock & UTF-8 JWT exp', async () => {
  // StrictMode double peek does not wipe hash until explicit scrub
  let currentUrl = '/activate#token=ActToken_12345'
  const mockBrowser = {
    location: {
      get pathname() { return currentUrl.split(/[?#]/)[0] },
      get search() {
        const qIdx = currentUrl.indexOf('?')
        if (qIdx < 0) return ''
        const hIdx = currentUrl.indexOf('#', qIdx)
        return hIdx < 0 ? currentUrl.slice(qIdx) : currentUrl.slice(qIdx, hIdx)
      },
      get hash() {
        const hIdx = currentUrl.indexOf('#')
        return hIdx < 0 ? '' : currentUrl.slice(hIdx)
      },
    },
    history: {
      state: null,
      replaceState(_s, _t, next) { currentUrl = String(next) },
    },
  }
  assert.equal(peekCleanCoreActivationToken(mockBrowser), 'ActToken_12345')
  assert.equal(peekCleanCoreActivationToken(mockBrowser), 'ActToken_12345')
  scrubCleanCoreActivationUrl(mockBrowser)
  assert.equal(currentUrl, '/activate')
  assert.equal(peekCleanCoreActivationToken(mockBrowser), null)

  // >72 UTF-8 byte password rejected before fetch
  seedSession()
  try {
    let fetched = false
    await assert.rejects(
      () => changeCleanCorePassword({
        currentPassword: 'OldPassword123!',
        newPassword: 'ệ'.repeat(25), // 75 UTF-8 bytes
        fetchImpl: async () => { fetched = true; return new Response(null, { status: 204 }) },
      }),
      err => err instanceof CleanCoreApiError && err.status === 400,
    )
    assert.equal(fetched, false)
  } finally {
    clearCleanCoreSession()
  }

  // UTF-8 JWT payload decoding
  const payloadJson = JSON.stringify({ sub: 'u1', fullName: 'Nguyễn Văn Á', exp: 1_900_000_000 })
  const payloadB64Url = Buffer.from(payloadJson, 'utf8').toString('base64url')
  assert.equal(decodeJwtExpMs(`hdr.${payloadB64Url}.sig`), 1_900_000_000_000)

  // Server Date header calibration
  const futureDate = new Date(Date.now() + 120_000).toUTCString()
  recordCleanCoreServerDate(futureDate)
  const drift = getCleanCoreServerNowMs() - Date.now()
  assert.ok(drift >= 115_000 && drift <= 125_000)
  // Reset offset back to ~0
  recordCleanCoreServerDate(new Date().toUTCString())
})

test('W1-01: Wave 1 P1 regressions — session reset, UUID returnTo, offline reviews & h23 midnight, CM readiness', async () => {
  // beginCleanCoreAuthAttempt clears active token immediately
  clearCleanCoreSession()
  setCleanCoreAccessToken('old-token')
  assert.equal(getCleanCoreAccessToken(), 'old-token')
  beginCleanCoreAuthAttempt()
  assert.equal(getCleanCoreAccessToken(), null)

  // safeCleanCoreStaffReturnTo allows UUID detail subpaths & safe query strings while blocking disallowed roles
  assert.equal(
    safeCleanCoreStaffReturnTo(`/cm/cruises/${CRUISE_ID}?section=itinerary`, 'CRUISE_MANAGER'),
    `/cm/cruises/${CRUISE_ID}?section=itinerary`,
  )
  assert.equal(
    safeCleanCoreStaffReturnTo(`/ops/fleet/${SHIP_ID}`, 'OPERATIONS_MANAGER'),
    `/ops/fleet/${SHIP_ID}`,
  )
  assert.equal(
    safeCleanCoreStaffReturnTo(`/admin/users/${CRUISE_ID}`, 'OPERATIONS_MANAGER'),
    '/overview',
  )

  // All-whitespace password rejected
  const wsErrs = validateCleanCoreActivationInput('tok-123', '            ', '            ')
  assert.ok(wsErrs.password)

  // Midnight hour in VN uses 00:xx (hourCycle h23), NEVER 24:xx
  assert.equal(formatVnTime('2026-12-20T17:05:00Z'), '00:05')

  // Offline review status 'RESOLVED' maps to BE 'ALL'; CHECK_IN & all 14 BE reason codes map cleanly
  seedSession()
  try {
    let seenUrl = ''
    await listCruiseOfflineReviews({
      cruiseId: CRUISE_ID,
      status: 'RESOLVED',
      fetchImpl: async url => {
        seenUrl = String(url)
        return jsonResponse([])
      },
    })
    assert.match(seenUrl, /status=ALL/)
  } finally {
    clearCleanCoreSession()
  }

  assert.equal(formatOfflineEventTypeLabel('CHECK_IN'), 'Thủ tục lên tàu')
  for (const code of [
    'UPLOAD_OUTSIDE_GRACE_PERIOD',
    'FUTURE_OCCURRENCE_TIMESTAMP',
    'OCCURRENCE_BEFORE_CAPTURE_AUTHORIZATION',
    'OCCURRENCE_OUTSIDE_VOYAGE_WINDOW',
    'OCCURRENCE_BEFORE_VOYAGE_START',
    'OCCURRENCE_BEFORE_CHECKIN_WINDOW',
    'INVALID_PAYLOAD',
    'INVALID_CREDENTIAL_OR_QR',
    'NOT_ENTITLED_OR_FORBIDDEN',
    'RESOURCE_NOT_FOUND',
    'STATE_CONFLICT',
    'BUSINESS_RULE_VIOLATION',
    'DATA_INTEGRITY_CONFLICT',
    'VALIDATION_FAILED',
  ]) {
    assert.notEqual(formatOfflineReviewReasonLabel(code), 'Cần nhân sự phụ trách đối chiếu', `Unmapped reason ${code}`)
  }
  assert.equal(formatDataCompleteness('INCOMPLETE').isPartial, true)
  assert.equal(formatSettlementStatusLabel('READY_FOR_REVIEW'), 'Chờ rà soát quyết toán')
  assert.equal(formatReconciliationStatusLabel('REFUND_PENDING'), 'Chờ xử lý hoàn tiền')

  // CM on DRAFT cruise gets edit CTA (no false "only ASM" note) for PACKAGE and PROGRAM
  const cmPkg = mapReadinessIssueToAction('PACKAGE_CAPACITY', 'cm', 'DRAFT')
  assert.equal(cmPkg.coordinationNote, null)
  const cmProg = mapReadinessIssueToAction('ACTIVITY_AND_SERVICE', 'cm', 'DRAFT')
  assert.equal(cmProg.coordinationNote, null)
})

test('W2-01: Wave 2 OceVie, P01-P07 hygiene, chart math, -0 normalization, and h23 midnight', () => {
  // computeNiceCeiling never collapses < 1 to 0 or rounds down below rawMax
  assert.equal(computeNiceCeiling(0), 1)
  assert.equal(computeNiceCeiling(0.3), 0.3)
  assert.equal(computeNiceCeiling(1.15), 1.2)
  assert.equal(computeNiceCeiling(48), 50)
  assert.equal(computeNiceCeiling(84_000_000), 100_000_000)

  // Negative-zero normalization in dashboard formatters & finance waterfall
  assert.equal(formatVnd(-0), '0\u00A0₫')
  assert.equal(formatCompactVnd(-0), '0\u00A0₫')
  assert.equal(formatPercent(-0), '0%')
  const wf = buildFinanceWaterfallSteps({
    revenueByCruise: [{ cruiseId: CRUISE_ID }],
    completeCruiseCount: 1,
    incompleteCruiseCount: 0,
    roomRevenueVnd: 100_000_000,
    companyCommissionVnd: 10_000_000,
    companyRevenueVnd: 110_000_000,
    verifiedManagementCostVnd: 0,
    verifiedOperatingCostVnd: 20_000_000,
    realizedProfitVnd: 90_000_000,
    completedRealizedProfitSubtotalVnd: 90_000_000,
  })
  assert.equal(wf.eligible, true)
  const mgmtStep = wf.steps.find(s => s.id === 'mgmt-cost')
  assert.ok(mgmtStep)
  assert.equal(Object.is(mgmtStep.deltaVnd, -0), false)
  assert.equal(mgmtStep.deltaVnd, 0)

  // h23 midnight formatting in planning helpers (never 24:05)
  assert.equal(formatVnDateTime('2026-12-20T17:05:00Z'), '21/12/2026 00:05')
  assert.equal(toIctDateTimeLocal('2026-12-20T17:05:00Z'), '2026-12-21T00:05')
  assert.equal(formatIctArrivalReference('2026-12-20T17:05:00Z', null), '21/12/2026 00:05')

  // P01-P07 client error hygiene (no API / Clean Core / Endpoint / revision jargon; codes intact)
  assert.throws(
    () => validateCleanCoreRelativePath('https://evil.test/x'),
    err => err instanceof CleanCoreApiError
      && err.code === 'INVALID_CLEAN_CORE_PATH'
      && !/API|Clean Core|Endpoint/i.test(err.message),
  )
  assert.throws(
    () => validateCleanCoreRelativePath('/unregistered-path'),
    err => err instanceof CleanCoreApiError
      && err.code === 'UNAPPROVED_CLEAN_CORE_PATH'
      && !/API|Clean Core|Endpoint/i.test(err.message),
  )
  assert.throws(
    () => canonicalRevision(-1),
    err => err instanceof CleanCoreApiError
      && err.code === 'INVALID_REVISION'
      && !/revision/i.test(err.message),
  )
})

test('W2-BE146: WebAdmin sync with BE PR #146 (BE-04, BE-05, BE-15, BE-18, BE-19)', () => {
  // BE-05: Port creation country code error
  const portCountryErr = parseCleanCoreHttpError(
    400,
    JSON.stringify({ status: 400, error: 'Bad Request', code: 'INVALID_PORT_COUNTRY', field: 'countryCode' }),
    'application/json',
  )
  assert.equal(portCountryErr.code, 'INVALID_PORT_COUNTRY')
  assert.equal(portCountryErr.field, 'countryCode')
  assert.match(portCountryErr.message, /cảng/i)

  // BE-18: STANDARD_APPROVED profile immutability error
  const profileErr = parseCleanCoreHttpError(
    409,
    JSON.stringify({ status: 409, error: 'Conflict', code: 'STANDARD_APPROVED_PROFILE_IMMUTABLE', field: 'approvalStatus' }),
    'application/json',
  )
  assert.equal(profileErr.code, 'STANDARD_APPROVED_PROFILE_IMMUTABLE')
  assert.match(profileErr.message, /mẫu chuẩn đã duyệt/i)

  // BE-19: Maintenance overlap copy includes PENDING_APPROVAL cruises
  const maintErr = parseCleanCoreHttpError(
    409,
    JSON.stringify({ status: 409, error: 'Conflict', code: 'MAINTENANCE_OVERLAPS_COMMITTED_CRUISE' }),
    'application/json',
  )
  assert.match(maintErr.message, /chờ phê duyệt/i)

  // BE-04: 500 captures correlationId for diagnostics while keeping user message safe
  const err500 = parseCleanCoreHttpError(
    500,
    JSON.stringify({ status: 500, error: 'Internal Server Error', correlationId: 'corr-1234', message: 'RAW_INTERNAL_DETAIL' }),
    'application/json',
  )
  assert.equal(err500.correlationId, 'corr-1234')
  assert.doesNotMatch(err500.message, /RAW_INTERNAL_DETAIL|corr-1234/)

  // BE-15: ACTUAL_COMPLETION label reflects actual_return_at basis
  assert.match(formatFinanceDateBasisLabel('ACTUAL_COMPLETION'), /kết thúc thực tế/i)
})

test('FE-B: optional filter metadata never conflates scopes or trusts malformed filters', () => {
  const scope = { scope: 'BANK', effectiveDateBasis: 'PAYMENT_RECEIVED', appliedFilters: ['from', 'to'], ignoredFilters: ['status'] }
  assert.deepEqual(decodeFinanceScopes(undefined), {})
  assert.deepEqual(decodeFinanceScopes({
    matchedReceiptsVnd: scope, commissionBySupplier: { ...scope, ignoredFilters: ['to'] },
    settlementStatusCounts: { ...scope, ignoredFilters: 'status' },
  }), { matchedReceiptsVnd: scope })
})

test('FE-C: preview requires real feasibility, correct identifiers and complete impact feeds', async () => {
  seedSession()
  const input = { stopId: STOP_1, baseRevision: 3, mode: 'DELTA', delayDeltaMinutes: 30 }
  const valid = {
    cruiseId: CRUISE_ID, targetStopId: STOP_1, feasible: true, projectedStops: [{ stopId: STOP_1 }],
    projectedActivityImpacts: [], downstreamConflicts: [],
  }
  const run = delta => previewOperationalEstimate({ cruiseId: CRUISE_ID, input, fetchImpl: async () => jsonResponse({ ...valid, ...delta }) })
  try {
    for (const delta of [
      { feasible: undefined }, { feasible: 'false' }, { feasible: 1 }, { feasible: null },
      { cruiseId: SHIP_ID }, { targetStopId: PORT_1 }, { baseRevision: 9 },
      { projectedStops: [] }, { projectedActivityImpacts: null }, { downstreamConflicts: undefined },
      { downstreamConflicts: [{ message: 'Xung đột', severity: 'BLOCKER' }] },
    ]) await assert.rejects(run(delta), { code: 'INVALID_ESTIMATE_PREVIEW' })
    assert.equal((await run({ feasible: false })).feasible, false)
    assert.equal((await run({})).feasible, true)
  } finally {
    clearCleanCoreSession()
  }
})

test('FE-C: incomplete estimates stay readable without creating a writable revision or a fictional arrival', () => {
  const timeline = decodeOperationalTimeline({
    stops: [{ stopId: STOP_1, currentEstimate: { estimatedArrivalAt: '2026-12-28T09:00:00Z' } },
      { stopId: PORT_1, currentEstimate: null }],
    activityImpactWarnings: [],
  })
  assert.equal(timeline.stops[0].estimateRevision, null)
  assert.equal(timeline.stops[1].estimateRevision, 0)
  assert.throws(() => normalizeActualEventType('FUTURE_EVENT'), { code: 'INVALID_ACTUAL_EVENT_TYPE' })
  assert.throws(() => decodeOperationalTimeline({ stops: [], activityImpactWarnings: [], incidents: [{ category: 'NEW' }] }),
    { code: 'INVALID_INCIDENT_CATEGORY' })
})

test('FE-D: only unsaved team selections can be retried. Derived costs must match once per role', () => {
  const first = { teamRole: 'SHIP_CREW', supplierTeamId: TEAM_1, contractId: CONTRACT_1, totalCostVnd: 200 }
  const second = { teamRole: 'HOUSEKEEPING_CREW', supplierTeamId: TEAM_2, contractId: CONTRACT_1, totalCostVnd: 500 }
  assert.deepEqual(pendingCruiseTeams([first, second], [first]), [second])
  assert.deepEqual(pendingCruiseTeams([first, second], [first, second]), [])
  assert.deepEqual(pendingCruiseTeams([first], [{ ...first, contractId: TEAM_2 }]), [first])
  const cost = { costGroup: 'MANAGEMENT', derivedSource: 'TEAM:SHIP_CREW', estimatedVnd: 200 }
  assert.equal(teamCostsMatch([first], [cost]), true)
  assert.equal(teamCostsMatch([first], [cost, cost]), false)
  assert.equal(teamCostsMatch([first], [{ ...cost, estimatedVnd: 199 }]), false)
  assert.equal(teamCostsMatch([first, second], [cost]), false)
})

test('FE-D: a missing final revision triggers a canonical read, unrelated readbacks are rejected', async () => {
  seedSession()
  const team = { teamRole: 'SHIP_CREW', supplierTeamId: TEAM_1, contractId: CONTRACT_1 }
  const run = teams => replaceCruiseTeams({
    cruiseId: CRUISE_ID, teams: [team], revision: 10,
    fetchImpl: async (_url, init) => init.method === 'PUT' ? jsonResponse(team)
      : jsonResponse({ id: CRUISE_ID, status: 'DRAFT', revision: 12, teams }),
  })
  try {
    assert.equal((await run([team])).cruiseRevision, 12)
    await assert.rejects(run([]), { code: 'TEAM_READBACK_MISMATCH' })
    await assert.rejects(run(undefined), { code: 'INVALID_TEAM_READBACK' })
  } finally {
    clearCleanCoreSession()
  }
})

test('BE-147 Sync: BE-14, BE-15, BE-16, BE-18, BE-19, BE-20, BE-22 contract alignment', async () => {
  // BE-14: CruiseCostView decodes verificationStatus & revision (backward compatible when omitted)
  const costNew = decodeCruiseCost({
    id: STOP_1,
    costGroup: 'OPERATION',
    costType: 'FUEL',
    description: 'Nhiên liệu',
    estimatedVnd: 30_000_000,
    actualVnd: 29_500_000,
    derivedSource: 'MANUAL',
    verificationStatus: 'SUBMITTED',
    revision: 3,
  })
  assert.equal(costNew.verificationStatus, 'SUBMITTED')
  assert.equal(costNew.revision, 3)

  const costLegacy = decodeCruiseCost({
    id: STOP_1,
    costGroup: 'OPERATION',
    costType: 'FUEL',
    description: 'Nhiên liệu',
    estimatedVnd: 30_000_000,
    actualVnd: null,
    derivedSource: 'MANUAL',
  })
  assert.equal(costLegacy.verificationStatus, null)
  assert.equal(costLegacy.revision, null)

  // BE-15: decodeFinanceScopes supports all 5 canonical BE PR #147 keys & ALL_TIME label
  const be147Scopes = decodeFinanceScopes({
    revenueAndCruises: { scope: 'FILTERED_CRUISE_COHORT', effectiveDateBasis: 'ACTUAL_COMPLETION', appliedFilters: ['status'], ignoredFilters: [], note: 'Cohort' },
    cabinAndCommission: { scope: 'FILTERED_CRUISE_COHORT', effectiveDateBasis: 'ACTUAL_COMPLETION', appliedFilters: ['status'], ignoredFilters: [], note: 'Cohort' },
    matchedReceipts: { scope: 'FILTERED_CRUISE_COHORT', effectiveDateBasis: 'ACTUAL_COMPLETION', appliedFilters: ['status'], ignoredFilters: [] },
    reconciliations: { scope: 'SYSTEM_WIDE_BY_RECONCILIATION_CREATED_AT', effectiveDateBasis: 'RECONCILIATION_CREATED_AT', appliedFilters: ['from', 'to'], ignoredFilters: ['status'] },
    statusCounters: { scope: 'SYSTEM_WIDE_ALL_TIME', effectiveDateBasis: 'ALL_TIME', appliedFilters: [], ignoredFilters: ['status'] },
  })
  assert.deepEqual(Object.keys(be147Scopes).sort(), [
    'cabinAndCommission',
    'matchedReceipts',
    'reconciliations',
    'revenueAndCruises',
    'statusCounters',
  ])
  assert.equal(be147Scopes.matchedReceipts.ignoredFilters.length, 0)
  assert.equal(formatFinanceDateBasisLabel('ALL_TIME'), 'Toàn thời gian')
  assert.equal(formatFinanceDateBasisLabel('RECONCILIATION_CREATED_AT'), 'Theo ngày tạo hồ sơ đối soát')

  // BE-16: Supplier analytics dateBasis=USAGE_OCCURRED
  assert.match(formatSupplierDateBasisLabel('USAGE_OCCURRED'), /phát sinh sử dụng/i)
  seedSession()
  try {
    let seenUrl = ''
    await getSupplierOwnAnalytics({
      from: '2026-12-01',
      to: '2026-12-28',
      dateBasis: 'USAGE_OCCURRED',
      fetchImpl: async url => {
        seenUrl = String(url)
        return jsonResponse({
          meta: { dateBasis: 'USAGE_OCCURRED', from: '2026-12-01', to: '2026-12-28', timezone: 'Asia/Ho_Chi_Minh', currency: 'VND', asOf: '2026-12-28T10:00:00Z', dataCompleteness: 'COMPLETE', metricSemantics: null },
          supplierId: SUPPLIER_1,
          supplierName: 'NCC Demo',
          supplierKind: 'SERVICE_ACTIVITY',
          activeOfferings: 2,
          activeMenus: 1,
          activeProducts: 4,
          activeContracts: 1,
          expiringContracts: 0,
          upcomingCruises: 0,
          inProgressCruises: 1,
          completedCruises: 0,
          distinctEligiblePassengers: 10,
          distinctServedPassengers: 8,
          utilizationPercent: 80,
          validUsageEvents: 8,
          totalProductQuantity: 12,
          avgQuantityPerServedPassenger: 1.5,
          distinctAttendedPassengers: 5,
          onboardAttendanceEvents: 3,
          onshoreAttendanceEvents: 2,
          commercialGrossVnd: 1_000_000,
          commercialCommissionVnd: 100_000,
          commercialPayableVnd: 900_000,
          crewRentalPayableVnd: 0,
          totalPayableVnd: 900_000,
          settledPaidVnd: 0,
          outstandingPayableVnd: 900_000,
          productBreakdown: [],
          cruiseBreakdown: [],
        })
      },
    })
    assert.match(seenUrl, /dateBasis=USAGE_OCCURRED/)

    // BE-19: cancelShipMaintenanceBlock sends revision in body when provided
    let maintCancelBody = null
    await cancelShipMaintenanceBlock({
      shipId: SHIP_ID,
      blockId: STOP_1,
      revision: 4,
      fetchImpl: async (_url, init) => {
        maintCancelBody = JSON.parse(String(init.body))
        return jsonResponse({
          id: STOP_1,
          shipId: SHIP_ID,
          scopeType: 'SHIP',
          shipCabinId: null,
          shipAreaId: null,
          startsAt: '2027-01-01T00:00:00Z',
          endsAt: '2027-01-02T00:00:00Z',
          reason: 'Bảo dưỡng',
          status: 'CANCELLED',
          revision: 5,
          createdBy: null,
          createdAt: null,
          cancelledBy: null,
          cancelledAt: '2026-12-28T10:00:00Z',
        })
      },
    })
    assert.deepEqual(maintCancelBody, { revision: 4 })
  } finally {
    clearCleanCoreSession()
  }

  // BE-18: decodeModelVersion decodes standardEligibility
  const mv = decodeModelVersion({
    id: STOP_1,
    modelId: PORT_1,
    version: 2,
    manifestSha256: 'abc',
    manifest: {},
    binaryAssetAvailable: true,
    standardEligibility: 'STANDARD_APPROVED',
  })
  assert.equal(mv.standardEligibility, 'STANDARD_APPROVED')

  // BE-20 & BE-22: PORT_SCOPE_MISMATCH and SALE_CLOSE_AFTER_DEPARTURE error copy
  const scopeErr = parseCleanCoreHttpError(
    409,
    JSON.stringify({ status: 409, error: 'Conflict', code: 'PORT_SCOPE_MISMATCH', field: 'scopeCountry' }),
    'application/json',
  )
  assert.match(scopeErr.message, /phạm vi quốc gia/i)
  const saleErr = parseCleanCoreHttpError(
    422,
    JSON.stringify({ status: 422, error: 'Unprocessable Entity', code: 'SALE_CLOSE_AFTER_DEPARTURE' }),
    'application/json',
  )
  assert.match(saleErr.message, /đóng bán/i)
})

test('BE-R3 Sync: POS offering scope GET, fleetCapabilities, returnReason, managerUsername, includePortMatchedDrafts & error codes', async () => {
  // BE-R3-05, BE-R3-10, BE-R3-16 error code mappings
  const posInactiveErr = parseCleanCoreHttpError(
    409,
    JSON.stringify({ status: 409, error: 'Conflict', code: 'POS_DEVICE_NOT_ACTIVE' }),
    'application/json',
  )
  assert.equal(posInactiveErr.code, 'POS_DEVICE_NOT_ACTIVE')
  assert.match(posInactiveErr.message, /thiết bị POS/i)

  const cabinInUseErr = parseCleanCoreHttpError(
    409,
    JSON.stringify({ status: 409, error: 'Conflict', code: 'CABIN_TYPE_IN_USE' }),
    'application/json',
  )
  assert.equal(cabinInUseErr.code, 'CABIN_TYPE_IN_USE')
  assert.match(cabinInUseErr.message, /hạng phòng/i)

  // BE-R3-07: fleetCapabilities on /auth/me & /admin/users (backward-compatible when omitted)
  const meWithCaps = decodeCleanCoreIdentity({
    id: STOP_1,
    username: 'ops-01',
    role: 'OPERATIONS_MANAGER',
    supplierId: null,
    fleetCapabilities: ['FLEET_MODEL_CUTOVER', 'FLEET_MANAGE'],
  })
  assert.deepEqual(meWithCaps.fleetCapabilities, ['FLEET_MODEL_CUTOVER', 'FLEET_MANAGE'])
  const meLegacy = decodeCleanCoreIdentity({
    id: STOP_1,
    username: 'ops-01',
    role: 'OPERATIONS_MANAGER',
    supplierId: null,
  })
  assert.deepEqual(meLegacy.fleetCapabilities, [])

  const adminUser = decodeAdminUserSummary({
    id: STOP_1,
    username: 'sm-01',
    role: 'SHIP_MANAGER',
    status: 'ACTIVE',
    supplierId: null,
    supplierStatus: null,
    activeShipAssignmentCount: 1,
    activeCruiseAssignmentCount: 0,
    email: 'sm01@ocevie.vn',
    fleetCapabilities: ['SHIP_OPERATE'],
  })
  assert.deepEqual(adminUser.fleetCapabilities, ['SHIP_OPERATE'])

  // BE-R3-17: CruiseCostView returnReason & returnedAt
  const returnedCost = decodeCruiseCost({
    id: STOP_1,
    costGroup: 'OPERATION',
    costType: 'PORT_FEE',
    description: 'Phí cầu cảng',
    estimatedVnd: 15_000_000,
    actualVnd: 16_500_000,
    derivedSource: 'MANUAL',
    verificationStatus: 'RETURNED',
    revision: 2,
    returnReason: 'Thiếu biên lai cảng vụ',
    returnedAt: '2026-12-29T08:00:00Z',
  })
  assert.equal(returnedCost.returnReason, 'Thiếu biên lai cảng vụ')
  assert.equal(returnedCost.returnedAt, '2026-12-29T08:00:00Z')

  // BE-R3-18 / S2-04: managerUsername in ship manager history
  const histItem = decodeManagerAssignment({
    id: STOP_1,
    shipId: SHIP_ID,
    managerUserId: PORT_1,
    managerUsername: 'sm-02',
    assignedBy: TEAM_1,
    assignedAt: '2026-12-20T00:00:00Z',
    effectiveFrom: '2026-12-20T00:00:00Z',
    effectiveTo: null,
    assignmentStatus: 'ACTIVE',
    reason: 'Bàn giao phụ trách',
    endedBy: null,
  })
  assert.equal(histItem.managerUsername, 'sm-02')

  // BE-R3-05 GET POS offering scope & BE-R3-18 S3-07 includePortMatchedDrafts
  seedSession()
  try {
    let seenPosUrl = ''
    let seenPosMethod = ''
    const scope = await getPosDeviceOfferingScope({
      shipId: SHIP_ID,
      deviceId: STOP_1,
      fetchImpl: async (url, init) => {
        seenPosUrl = String(url)
        seenPosMethod = String(init?.method ?? 'GET')
        return jsonResponse({ deviceId: STOP_1, shipId: SHIP_ID, offeringIds: [TEAM_1, TEAM_2] })
      },
    })
    assert.equal(seenPosMethod, 'GET')
    assert.match(seenPosUrl, new RegExp(`/ships/${SHIP_ID}/pos-devices/${STOP_1}/offering-scope$`))
    assert.deepEqual(scope.offeringIds, [TEAM_1, TEAM_2])

    let seenShoreWithDrafts = ''
    await listSupplierShoreConfirmationCruises({
      includePortMatchedDrafts: true,
      fetchImpl: async url => {
        seenShoreWithDrafts = String(url)
        return jsonResponse({ items: [], total: 0, page: 0, size: 20 })
      },
    })
    assert.match(seenShoreWithDrafts, /includePortMatchedDrafts=true/)

    let seenShoreDefault = ''
    await listSupplierShoreConfirmationCruises({
      fetchImpl: async url => {
        seenShoreDefault = String(url)
        return jsonResponse({ items: [], total: 0, page: 0, size: 20 })
      },
    })
    assert.doesNotMatch(seenShoreDefault, /includePortMatchedDrafts/)
  } finally {
    clearCleanCoreSession()
  }
})
