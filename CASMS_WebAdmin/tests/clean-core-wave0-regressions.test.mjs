import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { copyTextToClipboard } from '../src/shared/lib/copy-to-clipboard.ts'
import {
  filterShipAreasForDisplay,
  formatMaintenanceBlockerStatusVi,
  formatPlacementAvailabilitySummaryVi,
  formatRegistrationCountryLabel,
  reconcilePosScopeSelection,
  sanitizeCutoverBlockerDetail,
  validatePlacementAvailabilityWindows,
  validatePortCoordinates,
} from '../src/features/fleet-clean-core/fleet-stage2-helpers.ts'
import {
  MAX_MENU_ITEMS,
  computeMaxVersionByKey,
  filterProposableOfferings,
  findInactiveSelectedMenuProducts,
  formatCatalogBlockerStatusVi,
  formatCatalogPlanningBlockerVi,
  formatTeamEligibilityVi,
  getContractApproveBlockers,
  getContractSubmitBlockers,
  getLatestVersionIdsByKey,
  getRateApproveBlockers,
  hasMatchingShoreStopAndOffering,
  hydrateShoreAvailabilityDrafts,
  isContractProposable,
  isOfferingAllowedByCapabilities,
  isTeamTypeAllowedByCapabilities,
  isValidCatalogCode,
  pickDefaultOfferingComboForCapabilities,
  serializeShoreAvailabilityDrafts,
  validateShoreConfirmationInput,
} from '../src/features/catalog-clean-core/catalog-stage3-helpers.ts'
import {
  listCrewTeams,
  replaceMenuItems,
  transitionMenu,
  validatePlanningWindow,
} from '../src/features/catalog-clean-core/catalog-api.ts'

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
import {
  formatDeckCodeOrFallback,
  formatDeckLabelVi,
  formatOfflineReviewReasonLabel as sharedOfflineReasonLabel,
  formatSyncOriginKindLabel,
} from '../src/shared/lib/clean-core-labels.ts'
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
  canEditOrFinalizeSettlement,
  canRecordSettlementPayment,
  formatReadinessIssueVi,
  formatSettlementLineDescriptionVi,
  formatSettlementStatusVi,
  isDefinitiveNonCreatedFinanceError,
  validateSettlementPaymentInput,
} from '../src/features/finance-clean-core/finance-ops-logic.ts'
import {
  formatIctArrivalReference,
  toIctDateTimeLocal,
} from '../src/features/planning-clean-core/draft-leg-preview-helpers.ts'
import {
  canAssignCruiseRoleForStatus,
  computeHalfUpCommissionVnd,
  cruiseStatusTone,
  deriveStudioReadinessPresentation,
  evaluateCreateCruiseEligibility,
  formatAffectedEntityDetailVi,
  formatCrewTeamPlanningBlockerVi,
  formatCruiseCostDescriptionVi,
  isValidPlanningCode,
  mapReadinessIssueToAction,
  validateActualCostSubmitInput,
  verifyCommittedItineraryMatchesSnapshot,
} from '../src/features/planning-clean-core/planning-integrity.ts'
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
  decodePort,
  decodeShip,
  getPosDeviceOfferingScope,
  patchShipOfferingPlacement,
} from '../src/features/fleet-clean-core/fleet-api.ts'
import {
  createCruiseTemplate,
  decodeCruiseCost,
  formatFeasibilityIssueVi,
  formatInstantVi24h,
  formatUnavailabilityReason,
  formatVnDateTime,
  getCruiseDepartureReadiness,
  mergeCruiseCostsWithVerification,
  replaceCruiseTeams,
  pendingCruiseTeams,
  teamCostsMatch,
} from '../src/features/planning-clean-core/planning-api.ts'
import { createWeatherBulletin } from '../src/features/planning-clean-core/weather-monitoring-api.ts'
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

test('Live E2E 2026-12-29 WebAdmin regressions: createCruiseTemplate sends array itinerarySnapshot, weather bulletin sends regionCode/sourceReference, decodePort preserves status', async () => {
  seedSession()
  try {
    // BUG-BE-01 / FE payload: itinerarySnapshot MUST be JSON array [] to satisfy DB check constraint
    let tplBody = null
    await createCruiseTemplate({
      code: 'qa-tpl-2912',
      name: 'Khung chuyến kiểm thử',
      durationDays: 3,
      fetchImpl: async (_url, init) => {
        tplBody = JSON.parse(String(init?.body))
        return jsonResponse({
          id: CRUISE_ID,
          code: 'QA-TPL-2912',
          name: 'Khung chuyến kiểm thử',
          durationDays: 3,
          status: 'ACTIVE',
          revision: 0,
        }, 201)
      },
    })
    assert.ok(Array.isArray(tplBody?.itinerarySnapshot), 'itinerarySnapshot must be an array')
    assert.deepEqual(tplBody.itinerarySnapshot, [])

    // BUG-FE-ADM-04 / BUG-BE-02: weather bulletin sends required sourceReference and regionCode
    let bulBody = null
    await createWeatherBulletin({
      externalEventId: 'QA-OPS-2912',
      issuer: 'Trung tâm Dự báo KTTV Quốc gia',
      sourceReference: 'Công văn 12/NCHMF',
      regionCode: 'VINH-BAC-BO',
      hazardType: 'STORM',
      officialSeverity: 'WARNING',
      affectedPortIds: [PORT_1],
      title: 'Cảnh báo bão số 1',
      summary: 'Gió giật mạnh tại khu vực vịnh.',
      issuedAt: '2026-12-29T08:00:00Z',
      effectiveFrom: '2026-12-29T09:00:00+07:00',
      expiresAt: '2026-12-30T09:00:00+07:00',
      fetchImpl: async (_url, init) => {
        bulBody = JSON.parse(String(init?.body))
        return jsonResponse({
          id: CRUISE_ID,
          externalEventId: 'QA-OPS-2912',
          bulletinVersion: 1,
          issuer: 'Trung tâm Dự báo KTTV Quốc gia',
          sourceReference: 'Công văn 12/NCHMF',
          ingestionMode: 'MANUAL_INGESTION',
          hazardType: 'STORM',
          officialSeverity: 'WARNING',
          regionCode: 'VINH-BAC-BO',
          affectedPortIds: [PORT_1],
          title: 'Cảnh báo bão số 1',
          summary: 'Gió giật mạnh tại khu vực vịnh.',
          effectiveFrom: '2026-12-29T02:00:00Z',
          expiresAt: '2026-12-30T02:00:00Z',
          receivedAt: '2026-12-29T08:00:00Z',
          status: 'ACTIVE',
          impactedCruiseAlertCount: 0,
        }, 201)
      },
    })
    assert.equal(bulBody?.regionCode, 'VINH-BAC-BO')
    assert.equal(bulBody?.sourceReference, 'Công văn 12/NCHMF')

    // BUG-FE-ADM-07: decodePort preserves optional status for RETIRED filtering
    const retiredPort = decodePort({
      id: PORT_1,
      code: 'QA_P29',
      name: 'Cảng Kiểm Thử',
      countryCode: 'VN',
      status: 'RETIRED',
    })
    assert.equal(retiredPort.status, 'RETIRED')
  } finally {
    clearCleanCoreSession()
  }
})

test('AUDIT-P0-FIN: Finance settlement lifecycle, readiness codes, payment validation & localization align strictly with BE', () => {
  // G6-01: READY_FOR_REVIEW & DRAFT allow finalize/adjust; ONLY FINALIZED with outstanding > 0 allows payment
  assert.equal(canEditOrFinalizeSettlement('READY_FOR_REVIEW'), true)
  assert.equal(canEditOrFinalizeSettlement('DRAFT'), true)
  assert.equal(canEditOrFinalizeSettlement('FINALIZED'), false)
  assert.equal(canEditOrFinalizeSettlement('PAID'), false)

  assert.equal(canRecordSettlementPayment({ status: 'READY_FOR_REVIEW', outstandingAmountVnd: 5_000_000 }), false)
  assert.equal(canRecordSettlementPayment({ status: 'DRAFT', outstandingAmountVnd: 5_000_000 }), false)
  assert.equal(canRecordSettlementPayment({ status: 'FINALIZED', outstandingAmountVnd: 5_000_000 }), true)
  assert.equal(canRecordSettlementPayment({ status: 'FINALIZED', outstandingAmountVnd: 0 }), false)
  assert.equal(canRecordSettlementPayment({ status: 'PAID', outstandingAmountVnd: 0 }), false)

  assert.equal(formatSettlementStatusVi('READY_FOR_REVIEW', 'UNPAID').label, 'Chờ rà soát & chốt')
  assert.equal(formatSettlementStatusVi('FINALIZED', 'PARTIALLY_PAID').label, 'Đã chốt · Trả một phần')
  assert.equal(formatSettlementStatusVi('FINALIZED', 'UNPAID').label, 'Đã chốt · Chờ chi trả')
  assert.equal(formatSettlementStatusVi('PAID', 'PAID').label, 'Đã thanh toán đủ')

  // G6-03: All 7 BE settlement readiness blocker codes translate cleanly into specific Vietnamese messages
  assert.match(formatReadinessIssueVi('MISSING_SYNC_STATE'), /đồng bộ dữ liệu ngoại tuyến/)
  assert.match(formatReadinessIssueVi('ZERO_SOURCES_NOT_CONFIRMED'), /không phát sinh nguồn đồng bộ/)
  assert.match(formatReadinessIssueVi('VOYAGE_SYNC_NOT_CLOSED:OPEN'), /chưa chốt đồng bộ/)
  assert.match(formatReadinessIssueVi('OPEN_OFFLINE_REVIEWS:4'), /4 bản ghi ngoại tuyến/)
  assert.match(formatReadinessIssueVi('OPEN_PAYMENT_RECONCILIATIONS:2'), /2 hồ sơ đối soát/)
  assert.match(formatReadinessIssueVi('UNVERIFIED_COSTS:3'), /3 khoản chi phí thực tế/)
  assert.match(formatReadinessIssueVi('MISSING_MANDATORY_COST:FUEL'), /Nhiên liệu vận hành/)

  // G6-02: Payment validation enforces required evidenceRef, non-future VN date, and <= outstanding amount
  const missingRef = validateSettlementPaymentInput({
    amountRaw: '5000000',
    paymentDate: '2026-12-30',
    evidenceRef: '   ',
    outstandingAmountVnd: 10_000_000,
    todayVnIso: '2026-12-30',
  })
  assert.equal(missingRef.ok, false)

  const futureDate = validateSettlementPaymentInput({
    amountRaw: '5000000',
    paymentDate: '2026-12-31',
    evidenceRef: 'UNC-01',
    outstandingAmountVnd: 10_000_000,
    todayVnIso: '2026-12-30',
  })
  assert.equal(futureDate.ok, false)

  const overpayment = validateSettlementPaymentInput({
    amountRaw: '12.000.000',
    paymentDate: '2026-12-30',
    evidenceRef: 'UNC-01',
    outstandingAmountVnd: 10_000_000,
    todayVnIso: '2026-12-30',
  })
  assert.equal(overpayment.ok, false)

  const validPay = validateSettlementPaymentInput({
    amountRaw: '10.000.000',
    paymentDate: '2026-12-30',
    evidenceRef: 'UNC-20261230-01',
    note: 'Thanh toán đủ',
    outstandingAmountVnd: 10_000_000,
    todayVnIso: '2026-12-30',
  })
  assert.equal(validPay.ok, true)
  if (validPay.ok) {
    assert.equal(validPay.amountVnd, 10_000_000)
    assert.equal(validPay.evidenceRef, 'UNC-20261230-01')
  }

  // Idempotency retry guard: preserve key on timeout/network/5xx, reset on 400/409
  assert.equal(isDefinitiveNonCreatedFinanceError(0, 'timeout'), false)
  assert.equal(isDefinitiveNonCreatedFinanceError(502, 'http'), false)
  assert.equal(isDefinitiveNonCreatedFinanceError(400, 'http'), true)
  assert.equal(isDefinitiveNonCreatedFinanceError(409, 'http'), true)

  // G6-04: Localize BE English settlement & cost line descriptions
  assert.equal(formatSettlementLineDescriptionVi('Crew rental: SHIP_CREW'), 'Thuê đội thuyền viên')
  assert.equal(formatSettlementLineDescriptionVi('Crew rental: HOUSEKEEPING_CREW'), 'Thuê đội buồng phòng')
  assert.equal(formatSettlementLineDescriptionVi('Adjustment: Giảm trừ trễ giờ'), 'Điều chỉnh: Giảm trừ trễ giờ')
})

test('AUDIT-R2: WebAdmin offline review reasons, OfflineSync error codes, and CruiseCostView evidenceRef decode', () => {
  // All 6 BE OfflineSyncService review reason codes resolve to explicit Vietnamese explanations (never generic fallback)
  const genericFallback = 'Cần nhân sự phụ trách đối chiếu'
  const reasonCodes = [
    'CREDENTIAL_INVALID_AT_OCCURRENCE',
    'HISTORICAL_PLACEMENT_CONFLICT',
    'OFFERING_NOT_IN_SNAPSHOT',
    'PASSENGER_NOT_IN_SNAPSHOT',
    'PRODUCT_NOT_IN_SNAPSHOT',
    'QR_REVOKED_BEFORE_OCCURRENCE',
  ]
  for (const code of reasonCodes) {
    const label = formatOfflineReviewReasonLabel(code)
    assert.notEqual(label, genericFallback, `${code} should have a dedicated Vietnamese explanation`)
    assert.doesNotMatch(label, /^[A-Z0-9_]+$/)
  }

  // All 5 BE OfflineSyncService closure/conflict error codes map cleanly in parseCleanCoreHttpError
  const syncErrorCodes = [
    ['FINALIZED_SETTLEMENT_EXISTS', /Đã chốt/],
    ['SYNC_ALREADY_CLOSED', /đã được đóng/],
    ['EXPECTED_SOURCES_EXIST', /thiết bị hoặc nguồn/],
    ['ZERO_SOURCES_NOT_CONFIRMED', /không phát sinh nguồn đồng bộ/],
    ['MISSING_SYNC_STATE', /trạng thái đồng bộ ngoại tuyến/],
  ]
  for (const [code, expectedPattern] of syncErrorCodes) {
    const err = parseCleanCoreHttpError(409, JSON.stringify({ code }), 'application/json')
    assert.match(err.message, expectedPattern)
  }

  // Optional evidenceRef decoded cleanly on CruiseCostView for OPS resubmission pre-fill
  const costWithEvidence = decodeCruiseCost({
    id: STOP_1,
    costGroup: 'OPERATION',
    costType: 'FUEL',
    description: 'Nhiên liệu vận hành',
    estimatedVnd: 20_000_000,
    actualVnd: 21_000_000,
    derivedSource: 'MANUAL',
    verificationStatus: 'RETURNED',
    revision: 3,
    returnReason: 'Cần bổ sung hóa đơn đỏ',
    evidenceRef: 'HD-FUEL-2026-01',
  })
  assert.equal(costWithEvidence.evidenceRef, 'HD-FUEL-2026-01')
})

test('AUDIT-R3: Centralized WebAdmin deck labels, sync origin labels, and shared offline review reason parity', () => {
  // Deck code normalization never leaks raw codes or duplicates "Boong"
  assert.equal(formatDeckLabelVi(null, 'D01_MAIN'), 'Boong chính (Tầng 1)')
  assert.equal(formatDeckLabelVi(null, 'D02_UPPER'), 'Boong trên (Tầng 2)')
  assert.equal(formatDeckLabelVi(null, 'D03_SUN'), 'Boong tắm nắng (Tầng 3)')
  assert.equal(formatDeckLabelVi(null, 'D04'), 'Boong 4')
  assert.equal(formatDeckLabelVi('Main Deck', 'D01_MAIN'), 'Boong chính')
  assert.equal(formatDeckCodeOrFallback('D02_UPPER'), 'Boong trên (Tầng 2)')
  assert.equal(formatDeckCodeOrFallback('Boong 5'), 'Boong 5')
  assert.equal(formatDeckCodeOrFallback(null), 'Chưa rõ boong')

  // Sync origin kind labels map to clean Vietnamese without leaking enums
  assert.equal(formatSyncOriginKindLabel('EXPECTED_SNAPSHOT'), 'Đã cấp bản chụp chuyến')
  assert.equal(formatSyncOriginKindLabel('DISCOVERED_UPLOAD'), 'Phát sinh khi tải lên')
  assert.equal(formatSyncOriginKindLabel('POS_APP'), 'Ứng dụng POS')
  assert.equal(formatSyncOriginKindLabel('STAFF_APP'), 'Ứng dụng nhân sự')

  // Dashboard and Studio share exact same single-source-of-truth offline review reason formatter
  assert.equal(sharedOfflineReasonLabel, formatOfflineReviewReasonLabel)
  assert.equal(
    sharedOfflineReasonLabel('QR_REVOKED_BEFORE_OCCURRENCE'),
    'Mã QR hành khách đã bị thu hồi trước thời điểm quét',
  )
})

test('AUDIT-R4: Finance sentinel date validation, clipboard fallback, and structural modal/enum/guard contracts', async () => {
  // R4-P0-06: Settlement payment rejects INVALID:/PARTIAL: sentinel dates emitted by CleanCoreDateInput
  const invalidSentinel = validateSettlementPaymentInput({
    amountRaw: '5000000',
    paymentDate: 'INVALID:31/02/2026',
    evidenceRef: 'UNC-001',
    outstandingAmountVnd: 10_000_000,
    todayVnIso: '2026-12-30',
  })
  assert.equal(invalidSentinel.ok, false)
  if (!invalidSentinel.ok) assert.match(invalidSentinel.error, /ngày thanh toán hợp lệ/i)

  // R4-P0-09: copyTextToClipboard gracefully returns false in headless Node without throwing
  assert.equal(await copyTextToClipboard('secret-token'), false)

  // R4-P0-01 / R4-P0-04 / R4-P0-07 / R4-P0-08: Guard key structural contracts across WebAdmin sources
  const readSrc = rel => readFileSync(resolve(process.cwd(), rel), 'utf8')

  const finSrc = readSrc('src/features/finance-clean-core/FinanceOperationsPage.tsx')
  assert.match(finSrc, /confirmFinalizeOpen/, 'Finance finalize must require confirmation modal')
  assert.match(finSrc, /useSearchParams/, 'Finance page must reactively read URL search params')
  assert.match(finSrc, /debouncedPayablesQuery/, 'Finance payables search must be debounced')
  assert.match(finSrc, /debouncedBankQuery/, 'Finance bank search must be debounced')
  assert.match(finSrc, /page:\s*payablesPageIdx,\s*size:\s*FIN_PAGE_SIZE/, 'Finance payables must use server-side pagination')

  const shipsSrc = readSrc('src/features/fleet-clean-core/ShipsWorkspacePage.tsx')
  assert.match(shipsSrc, /handleSaveAllInspectionDrafts/, 'T-3 inspection must support batch save')
  assert.match(shipsSrc, /pendingInspDiscard/, 'T-3 inspection must guard unsaved drafts on cruise/tab switch')
  assert.match(shipsSrc, /copyTextToClipboard/, 'POS credential modal must use fallback clipboard utility')

  const reviewSrc = readSrc('src/features/planning-clean-core/StudioReviewTab.tsx')
  assert.doesNotMatch(reviewSrc, /_LABELS\[[^\]]+\]\s*\?\?\s*(?:c\.group|chk\.group|syncStatus\.syncStatus)/)

  const portOpsSrc = readSrc('src/features/planning-clean-core/PortOperationsWorkspacePage.tsx')
  assert.match(portOpsSrc, /actualEventsError/, 'Port operations must not swallow actual-events fetch errors')
  assert.match(portOpsSrc, /'Đang mở'/, 'Port operations must distinguish OPEN from MONITORING incidents')

  const staffDashSrc = readSrc('src/features/dashboard-clean-core/StaffManagerOverviewView.tsx')
  assert.match(staffDashSrc, /protectChanges=\{Boolean\(resolveTarget\)\}/)

  const finDashSrc = readSrc('src/features/dashboard-clean-core/FinanceOverviewView.tsx')
  assert.match(finDashSrc, /protectChanges=\{Boolean\(resolveTarget\)\}/)
})

test('AUDIT-GD1: Stage 1 Foundation, Shell/Nav, Auth, Roles, Deep-links & Charts contracts', async () => {
  // GĐ1-P0-03: All mounted OPS, Finance, and Supplier routes allowed as safe returnTo targets
  assert.equal(safeCleanCoreStaffReturnTo('/ops/templates', 'OPERATIONS_MANAGER'), '/ops/templates')
  assert.equal(safeCleanCoreStaffReturnTo(`/ops/templates/${CRUISE_ID}`, 'OPERATIONS_MANAGER'), `/ops/templates/${CRUISE_ID}`)
  assert.equal(safeCleanCoreStaffReturnTo('/ops/governance', 'OPERATIONS_MANAGER'), '/ops/governance')
  assert.equal(safeCleanCoreStaffReturnTo('/ops/weather', 'OPERATIONS_MANAGER'), '/ops/weather')
  assert.equal(safeCleanCoreStaffReturnTo('/ops/port-operations', 'OPERATIONS_MANAGER'), '/ops/port-operations')
  assert.equal(safeCleanCoreStaffReturnTo('/finance/operations?tab=costs', 'FINANCE_OFFICER'), '/finance/operations?tab=costs')
  assert.equal(safeCleanCoreStaffReturnTo('/supplier/shore-confirmations', 'SUPPLIER'), '/supplier/shore-confirmations')

  // GĐ1-P0-05: changeCleanCorePassword rejects whitespace-only newPassword before network call
  seedSession()
  let fetched = false
  try {
    await assert.rejects(
      () => changeCleanCorePassword({
        currentPassword: 'CurrentPassword123!',
        newPassword: '            ',
        fetchImpl: async () => { fetched = true; return new Response(null, { status: 204 }) },
      }),
      err => err instanceof CleanCoreApiError && err.code === 'NEW_PASSWORD_BLANK',
    )
    assert.equal(fetched, false)
  } finally {
    clearCleanCoreSession()
  }

  const readSrc = rel => readFileSync(resolve(process.cwd(), rel), 'utf8')

  // GĐ1-P0-01: CM Dashboard quick-fix links use ?section= (never broken ?tab=) and Studio supports fallback
  const cmDashSrc = readSrc('src/features/dashboard-clean-core/CruiseManagerOverviewView.tsx')
  assert.doesNotMatch(cmDashSrc, /\?tab=(?:itinerary|pricing-economics|resources)/)
  assert.match(cmDashSrc, /\?section=itinerary/)
  assert.match(cmDashSrc, /\?section=pricing-economics/)
  assert.match(cmDashSrc, /\?section=resources/)

  const studioSrc = readSrc('src/features/planning-clean-core/CruiseStudioPage.tsx')
  assert.match(studioSrc, /searchParams\.get\('section'\)\s*\?\?\s*searchParams\.get\('tab'\)/)

  // GĐ1-P0-02 & GĐ1-P0-07: OPS offline review CTA targets ?section=review and loads full authorized ships
  const opsDashSrc = readSrc('src/features/dashboard-clean-core/OperationsOverviewView.tsx')
  assert.match(opsDashSrc, /\/ops\/cruises\/\$\{cid\}\?section=review/)
  assert.match(opsDashSrc, /ports\.loadAuthorizedShips/)

  // GĐ1-P0-04 & GĐ1-P1-05: CleanCoreShell preserves ?passwordChanged=1 redirect & keyboard menu navigation
  const shellSrc = readSrc('src/features/auth/clean-core/CleanCoreShell.tsx')
  assert.match(shellSrc, /passwordChangedRedirect/)
  assert.match(shellSrc, /ArrowDown/)

  // GĐ1-P0-06: Collapsed sidebar preserves vertical scroll (never overflow: visible)
  const shellCss = readSrc('src/shared/ui/admin-shell/AdminShell.module.css')
  assert.doesNotMatch(shellCss, /\.shell\[data-collapsed='true'\]\s+\.sidebarBody\s*\{[^}]*overflow:\s*visible/)

  // GĐ1-P1-07: /supplier and /supplier/workspace redirect to role-adaptive /overview (not /supplier/offerings)
  const routerSrc = readSrc('src/app/clean-core-router.tsx')
  assert.doesNotMatch(routerSrc, /path:\s*'\/supplier(?:\/workspace)?',\s*element:\s*<Navigate\s+to="\/supplier\/offerings"/)

  // GĐ1-P1-01: Finance chart does not truncate million decimals via Math.round and uses dark text on gold/sand
  const chartsSrc = readSrc('src/features/dashboard-clean-core/DashboardCharts.tsx')
  assert.doesNotMatch(chartsSrc, /Math\.round\(safe\s*\/\s*1_000_000\)/)
  assert.match(chartsSrc, /seg\.tone === 'gold' \|\| seg\.tone === 'sand'/)
})

test('AUDIT-GD2: Stage 2 Admin, Fleet/POS/Areas, Placements, Activities, Ports, RouteLegs, Templates & Governance', () => {
  // GĐ2-P0-02: reconcilePosScopeSelection deduplicates placements & strips stale area offering IDs
  const reconciled = reconcilePosScopeSelection(
    [
      { id: 'p1', offeringId: 'off-b1' },
      { id: 'p2', offeringId: 'off-b1' }, // duplicate placement of same offering
      { id: 'p3', offeringId: 'off-b2' },
    ],
    ['off-old-area-a', 'off-b1', 'off-b1', 'off-old-area-a2'],
  )
  assert.equal(reconciled.uniquePlacements.length, 2)
  assert.deepEqual(reconciled.validSelectedIds, ['off-b1'])
  assert.equal(reconciled.removedStaleCount, 2)

  // GĐ2-P0-03: filterShipAreasForDisplay finds Deck 4 areas even when Deck 4 is beyond page 1
  const fakeArea = (idx, deckCode, name) => ({
    id: `area-${idx}`,
    shipId: 'ship-1',
    modelVersionId: 'mv-1',
    modelAreaId: `ma-${idx}`,
    code: `A-${idx}`,
    deckCode,
    name,
    areaType: 'SERVICE',
    operatingCapacity: 40,
    status: 'ACTIVE',
    revision: 1,
  })
  const allAreas = [
    ...Array.from({ length: 50 }, (_, i) => fakeArea(i + 1, 'DECK-1', `Phòng dịch vụ ${i + 1}`)),
    fakeArea(51, 'DECK-4', 'Quầy bar Sundeck'),
    fakeArea(52, 'DECK-4', 'Hồ bơi Boong 4'),
  ]
  const deck4View = filterShipAreasForDisplay({
    allUnfilteredAreas: allAreas,
    pageItems: allAreas.slice(0, 50),
    pageTotal: 52,
    page: 0,
    pageSize: 50,
    deckFilter: 'DECK-4',
    query: '',
  })
  assert.equal(deck4View.isClientDeckFiltered, true)
  assert.equal(deck4View.total, 2)
  assert.equal(deck4View.items.length, 2)
  assert.equal(deck4View.items[0].name, 'Quầy bar Sundeck')

  const deck4Search = filterShipAreasForDisplay({
    allUnfilteredAreas: allAreas,
    pageItems: allAreas.slice(0, 50),
    pageTotal: 52,
    page: 0,
    pageSize: 50,
    deckFilter: 'DECK-4',
    query: 'sundeck',
  })
  assert.equal(deck4Search.total, 1)
  assert.equal(deck4Search.items[0].code, 'A-51')

  // GĐ2-P0-06: validatePlacementAvailabilityWindows supports multiple non-overlapping 24h windows
  const multiOk = validatePlacementAvailabilityWindows('FIXED_DAILY_WINDOWS', [
    { startTime: '18:00', endTime: '22:00' },
    { startTime: '11:00', endTime: '14:00' },
  ])
  assert.equal(multiOk.valid, true)
  if (multiOk.valid) {
    assert.deepEqual(multiOk.windows, [
      { startTime: '11:00', endTime: '14:00' },
      { startTime: '18:00', endTime: '22:00' },
    ])
  }
  const overlapFail = validatePlacementAvailabilityWindows('FIXED_DAILY_WINDOWS', [
    { startTime: '11:00', endTime: '15:00' },
    { startTime: '14:30', endTime: '18:00' },
  ])
  assert.equal(overlapFail.valid, false)
  const badFormatFail = validatePlacementAvailabilityWindows('FIXED_DAILY_WINDOWS', [
    { startTime: '8:00', endTime: '21:00' },
  ])
  assert.equal(badFormatFail.valid, false)
  const invertedFail = validatePlacementAvailabilityWindows('FIXED_DAILY_WINDOWS', [
    { startTime: '22:00', endTime: '18:00' },
  ])
  assert.equal(invertedFail.valid, false)
  const fullVoyageOk = validatePlacementAvailabilityWindows('FULL_VOYAGE', [])
  assert.equal(fullVoyageOk.valid, true)

  // GĐ2-P0-08: validatePortCoordinates enforces coordinate pair & non-zero invariant matching BE
  const emptyCoords = validatePortCoordinates('', '')
  assert.equal(emptyCoords.valid, true)
  const validCoords = validatePortCoordinates('20.9101', '107.0448')
  assert.equal(validCoords.valid, true)
  const latOnly = validatePortCoordinates('20.9101', '')
  assert.equal(latOnly.valid, false)
  if (!latOnly.valid) assert.ok(latOnly.lngError)
  const lngOnly = validatePortCoordinates('', '107.0448')
  assert.equal(lngOnly.valid, false)
  if (!lngOnly.valid) assert.ok(lngOnly.latError)
  const zeroCoords = validatePortCoordinates('0', '0')
  assert.equal(zeroCoords.valid, false)
  const outOfRange = validatePortCoordinates('91', '107')
  assert.equal(outOfRange.valid, false)

  // GĐ2-P1-01: registration country labels
  assert.equal(formatRegistrationCountryLabel('VN'), 'Việt Nam')
  assert.equal(formatRegistrationCountryLabel('sg'), 'Singapore')
  assert.equal(formatRegistrationCountryLabel('MH'), 'Quần đảo Marshall')

  // Source-contract regression guards across all Stage 2 screens
  const readSrc = rel => readFileSync(resolve(process.cwd(), rel), 'utf8')

  // GĐ2-P0-01/02/03 & P1-01: ShipsWorkspacePage
  const shipsSrc = readSrc('src/features/fleet-clean-core/ShipsWorkspacePage.tsx')
  assert.match(shipsSrc, /const devicesPageSize = 20\b/, 'POS pagination pageSize must match size: 20')
  assert.doesNotMatch(shipsSrc, /devicesTableNeedsCustomFetch \? 20 : 50/)
  assert.match(shipsSrc, /reconcilePosScopeSelection/, 'ShipsWorkspace POS scope must reconcile stale IDs')
  assert.match(shipsSrc, /filterShipAreasForDisplay/, 'ShipsWorkspace Areas tab must filter across allUnfilteredAreas')
  assert.match(shipsSrc, /FLEET_STANDARD_ELIGIBILITY_LABELS/, 'Version dropdowns must display standardEligibility')

  // GĐ2-P0-04 & P1-02: AdminUsersPage
  const adminSrc = readSrc('src/features/admin-users/AdminUsersPage.tsx')
  assert.match(adminSrc, /selfDisableConfirmed/, 'Disable modal must require explicit confirmation for self-disable')
  assert.doesNotMatch(adminSrc, /Nhập mã định danh đơn vị cung ứng/, 'AdminUsers must not expose raw UUID input fallback')
  assert.doesNotMatch(adminSrc, /return entityType\b/)
  assert.doesNotMatch(adminSrc, /return assignmentType\b/)

  // GĐ2-P0-05 & P1-03: ShipModelsPage
  const modelsSrc = readSrc('src/features/fleet-clean-core/ShipModelsPage.tsx')
  assert.match(modelsSrc, /dirty=\{hasUnsavedGovProfileDrafts\}/, 'Governance modal must protect unsaved cabin profiles')
  assert.match(modelsSrc, /govAbortRef/, 'Governance modal must abort stale requests')
  assert.doesNotMatch(modelsSrc, /\?\?\s*res\.standardEligibility\b/, 'Toast must not fall back to raw enum')

  // GĐ2-P0-02 & P0-06: OnboardPlacementsPage
  const placeSrc = readSrc('src/features/fleet-clean-core/OnboardPlacementsPage.tsx')
  assert.match(placeSrc, /reconcilePosScopeSelection/)
  assert.match(placeSrc, /validatePlacementAvailabilityWindows/)
  assert.match(placeSrc, /dev\.status !== 'ACTIVE'/, 'ASM POS scope must only allow ACTIVE POS devices')
  assert.match(placeSrc, /confirmDiscardEdit/, 'Edit mode cancel must protect unsaved changes')

  // GĐ2-P0-07 & P1-06: ShipActivitiesPage
  const actSrc = readSrc('src/features/catalog-clean-core/ShipActivitiesPage.tsx')
  assert.match(actSrc, /statusFilter === 'ALL'\s*\?\s*listOfferings/, 'Status filter must collect across pages for accurate total & pagination')
  assert.match(actSrc, /onClick=\{\(\) => void handleActivateActivity\(item\)\}/, 'Mobile card must reuse handleActivateActivity')

  // GĐ2-P0-08 & P1-07: PortsPage
  const portsSrc = readSrc('src/features/fleet-clean-core/PortsPage.tsx')
  assert.match(portsSrc, /validatePortCoordinates/)
  assert.match(portsSrc, /editPortAbortRef/)
  assert.match(portsSrc, /nextKind === 'WAYPOINT'\) setEditShoreAccess\(false\)/)

  // GĐ2-P0-10 & P1-08: RouteLegsPage
  const legsSrc = readSrc('src/features/planning-clean-core/RouteLegsPage.tsx')
  assert.match(legsSrc, /nowDateTimeLocalIct/)
  assert.match(legsSrc, /clearFieldError/)
  assert.match(legsSrc, /mobileCardList/)

  // GĐ2-P0-09 & P1-08: TemplatesPage
  const tplSrc = readSrc('src/features/planning-clean-core/TemplatesPage.tsx')
  assert.match(tplSrc, /sanitizeStopRowTiming/)
  assert.match(tplSrc, /pointKind !== 'WAYPOINT'/)
  assert.match(tplSrc, /days > 30/)

  // GĐ2-P1-09: OpsGovernancePage
  const govSrc = readSrc('src/features/planning-clean-core/OpsGovernancePage.tsx')
  assert.match(govSrc, /tplQuery/)
  assert.match(govSrc, /formatT3PolicyLabel/)
  assert.match(govSrc, /clientKey/)
})

test('AUDIT-GD2-R2: Stage 2 Pass 2 maintenance blockers, edit-ship cap/dirty, handoff guard, POS move warning & placement schedules', () => {
  // GĐ2-R2-P0-01: Maintenance committed-cruise blocker status mapping
  assert.equal(formatMaintenanceBlockerStatusVi('PENDING_APPROVAL'), 'Chờ phê duyệt')
  assert.equal(formatMaintenanceBlockerStatusVi('APPROVED'), 'Đã phê duyệt')
  assert.equal(formatMaintenanceBlockerStatusVi('IN_PROGRESS'), 'Đang khởi hành')
  assert.equal(formatMaintenanceBlockerStatusVi('UNKNOWN_FUTURE_STATUS'), 'Đang cam kết')

  // GĐ2-R2-P1-01: Cutover blocker raw-enum / empty detail sanitization
  assert.equal(
    sanitizeCutoverBlockerDetail('ACTIVE_CRUISE_CONFLICT'),
    'Phát hiện xung đột vận hành hoặc cấu trúc cần xử lý trước khi chuyển đổi phiên bản mô hình.',
  )
  assert.equal(
    sanitizeCutoverBlockerDetail('   '),
    'Phát hiện xung đột vận hành hoặc cấu trúc cần xử lý trước khi chuyển đổi phiên bản mô hình.',
  )
  assert.equal(
    sanitizeCutoverBlockerDetail('Tàu đang có chuyến đã phê duyệt'),
    'Tàu đang có chuyến đã phê duyệt',
  )

  // GĐ2-R2-P1-03: Placement availability schedule summaries
  assert.deepEqual(
    formatPlacementAvailabilitySummaryVi({ availabilityMode: 'FULL_VOYAGE', availabilityWindows: [] }),
    { label: 'Xuyên suốt chuyến', configured: true },
  )
  assert.deepEqual(
    formatPlacementAvailabilitySummaryVi({
      availabilityMode: 'FIXED_DAILY_WINDOWS',
      availabilityWindows: [
        { startTime: '08:00', endTime: '11:30' },
        { startTime: '14:00', endTime: '22:00' },
      ],
    }),
    { label: '08:00–11:30, 14:00–22:00', configured: true },
  )
  assert.deepEqual(
    formatPlacementAvailabilitySummaryVi({ availabilityMode: 'UNCONFIGURED', availabilityWindows: [] }),
    { label: 'Chưa cấu hình khung giờ', configured: false },
  )

  // Source-contract guards for Pass 2
  const readSrc = rel => readFileSync(resolve(process.cwd(), rel), 'utf8')
  const shipsSrc = readSrc('src/features/fleet-clean-core/ShipsWorkspacePage.tsx')
  assert.match(shipsSrc, /maintBlockers/, 'Create Maintenance must capture and render err.blockers')
  assert.match(shipsSrc, /formatMaintenanceBlockerStatusVi/, 'Maintenance blockers must render Vietnamese status')
  assert.match(shipsSrc, /editShipDesignCap/, 'Edit Ship must load design capacity from model version')
  assert.match(shipsSrc, /dirty=\{editShipDirty\}/, 'Edit Ship modal must guard unsaved edits')
  assert.match(shipsSrc, /dirty=\{editCabinDirty\}/, 'Edit Cabin modal must guard unsaved edits')
  assert.match(shipsSrc, /isSameManagerSelected/, 'Handoff modal must prevent choosing the same active Ship Manager')
  assert.match(shipsSrc, /maxLength=\{1000\}/, 'Handoff/decommission reasons must respect BE 1000-char limit')
  assert.match(shipsSrc, /editAreaDetail/, 'Edit Area modal must show model capacity and active usage impact')
  assert.match(shipsSrc, /sanitizeCutoverBlockerDetail/, 'Cutover dry-run must sanitize raw enum details')
  assert.match(shipsSrc, /listAllFleetPages\([\s\S]*?codePrefix:\s*'CREATE_SHIP_VERSIONS'/, 'Create Ship must load all model versions across pages')
  assert.match(shipsSrc, /listAllFleetPages\([\s\S]*?codePrefix:\s*'CUTOVER_VERSIONS'/, 'Cutover must load all model versions across pages')
  assert.match(shipsSrc, /tự động gỡ các phạm vi dịch vụ không nằm tại khu vực mới/, 'Move POS modal must warn about BE scope pruning')

  const placeSrc = readSrc('src/features/fleet-clean-core/OnboardPlacementsPage.tsx')
  assert.match(placeSrc, /formatPlacementAvailabilitySummaryVi/, 'OnboardPlacements table must show availability schedule summary')

  const portsSrc = readSrc('src/features/fleet-clean-core/PortsPage.tsx')
  assert.match(portsSrc, /setPortFieldErrors\(\{\}\)/, 'Ports create modals must clear stale coordinate errors on open')

  const modelsSrc = readSrc('src/features/fleet-clean-core/ShipModelsPage.tsx')
  assert.doesNotMatch(modelsSrc, /FLEET_STANDARD_ELIGIBILITY_LABELS\[v\.standardEligibility\]\s*\}/)
})

test('AUDIT-GD3: Stage 3 Supplier Ecosystem, Commercial Contracts/Rates, Crew Teams, Menus, Shore Terms & Confirmations', async () => {
  // CatalogInput.code() validation (<=60 chars, [A-Z0-9][A-Z0-9_.-]{0,59})
  assert.equal(isValidCatalogCode('SUP-HL.01_A'), true)
  assert.equal(isValidCatalogCode('A'.repeat(60)), true)
  assert.equal(isValidCatalogCode('A'.repeat(61)), false)
  assert.equal(isValidCatalogCode('-BAD'), false)
  assert.equal(isValidCatalogCode('BAD CODE'), false)

  // GĐ3-P0-06 & P1-04: Blocker status & full planning blocker translations
  assert.equal(formatCatalogBlockerStatusVi('IN_PROGRESS'), 'Đang khởi hành')
  assert.equal(formatCatalogBlockerStatusVi('APPROVED'), 'Đã phê duyệt')
  assert.match(formatCatalogPlanningBlockerVi('RATE_NOT_APPROVED'), /phê duyệt/i)
  assert.match(formatCatalogPlanningBlockerVi('RATE_DATE_OUT_OF_RANGE'), /đơn giá/i)

  // GĐ3-P0-04: Contract submit & approve prerequisite checks matching V25 guard_contract
  const incompleteDraft = {
    status: 'DRAFT',
    submittedAt: null,
    signedOn: null,
    documentRef: '   ',
    terms: null,
    validTo: '2026-12-01',
  }
  const submitMissing = getContractSubmitBlockers(incompleteDraft, '2026-12-30')
  assert.equal(submitMissing.length, 4) // signedOn, documentRef, terms, expired
  const readyDraft = {
    status: 'DRAFT',
    submittedAt: null,
    signedOn: '2026-12-01',
    documentRef: 'HD-01/2026',
    terms: 'Điều khoản chuẩn',
    validTo: '2027-12-31',
  }
  assert.equal(getContractSubmitBlockers(readyDraft, '2026-12-30').length, 0)
  assert.equal(
    getContractApproveBlockers({ status: 'DRAFT', submittedAt: '2026-12-05T00:00:00Z', validTo: '2027-12-31' }, 'DRAFT', '2026-12-30').length,
    1,
  )
  assert.equal(
    getContractApproveBlockers({ status: 'DRAFT', submittedAt: '2026-12-05T00:00:00Z', validTo: '2027-12-31' }, 'ACTIVE', '2026-12-30').length,
    0,
  )

  // GĐ3-P1-05: Rate approve prerequisite checks matching V25 guard_rate
  const rateBlocked = getRateApproveBlockers({
    supplierStatus: 'ACTIVE',
    contract: { status: 'ACTIVE', validTo: '2027-12-31' },
    rate: { status: 'PROPOSED', effectiveTo: '2026-12-01' },
    offeringStatus: 'DRAFT',
    vnToday: '2026-12-30',
  })
  assert.equal(rateBlocked.length, 2) // expired rate + draft offering
  assert.equal(
    getRateApproveBlockers({
      supplierStatus: 'ACTIVE',
      contract: { status: 'ACTIVE', validTo: '2027-12-31' },
      rate: { status: 'PROPOSED', effectiveTo: '2027-06-30' },
      offeringStatus: 'ACTIVE',
      vnToday: '2026-12-30',
    }).length,
    0,
  )

  // GĐ3-P0-08: Proposable contracts & non-RETIRED offerings
  assert.equal(isContractProposable({ status: 'ACTIVE', validTo: '2026-12-30' }, '2026-12-30'), true)
  assert.equal(isContractProposable({ status: 'ACTIVE', validTo: '2026-12-29' }, '2026-12-30'), false)
  assert.equal(isContractProposable({ status: 'TERMINATED', validTo: '2027-12-31' }, '2026-12-30'), false)
  assert.equal(
    filterProposableOfferings([
      { id: '1', status: 'ACTIVE' },
      { id: '2', status: 'DRAFT' },
      { id: '3', status: 'RETIRED' },
    ]).length,
    2,
  )

  // GĐ3-P0-01: Latest version detection for Crew Teams & Menus
  const latestIds = getLatestVersionIdsByKey(
    [
      { id: 't1', code: 'CREW-A', version: 1 },
      { id: 't2', code: 'CREW-A', version: 2 },
      { id: 't3', code: 'CREW-B', version: 1 },
    ],
    t => t.code,
    t => t.version,
  )
  assert.equal(latestIds.has('t1'), false)
  assert.equal(latestIds.has('t2'), true)
  assert.equal(latestIds.has('t3'), true)

  // GĐ3-P0-05: Inactive product detection in menu items
  assert.deepEqual(
    findInactiveSelectedMenuProducts(['p1', 'p2', 'p3'], [
      { id: 'p1', status: 'ACTIVE' },
      { id: 'p2', status: 'INACTIVE' },
    ]),
    ['p2', 'p3'],
  )

  // GĐ3-P0-10: Supplier capabilities matching V3 offering_capability() & teamType
  assert.equal(isOfferingAllowedByCapabilities('SERVICE', 'ONBOARD', ['ONBOARD_SERVICE']), true)
  assert.equal(isOfferingAllowedByCapabilities('ACTIVITY', 'ONSHORE', ['ONBOARD_SERVICE']), false)
  assert.equal(isOfferingAllowedByCapabilities('SERVICE', 'ONSHORE', ['ONBOARD_SERVICE', 'SHORE_ACTIVITY']), false)
  assert.equal(isTeamTypeAllowedByCapabilities('SHIP_CREW', ['HOUSEKEEPING_CREW']), false)
  assert.equal(isTeamTypeAllowedByCapabilities('HOUSEKEEPING_CREW', ['HOUSEKEEPING_CREW']), true)
  assert.deepEqual(pickDefaultOfferingComboForCapabilities(['SHORE_ACTIVITY']), {
    kind: 'ACTIVITY',
    locationType: 'ONSHORE',
  })

  // GĐ3-P0-03: Shore confirmation window & port/capacity guard
  const validStop = {
    shoreAccessApplicable: true,
    earliestDisembarkAt: '2027-01-10T01:30:00Z',
    allAboardDeadlineAt: '2027-01-10T09:00:00Z',
    portId: PORT_1,
  }
  assert.equal(
    validateShoreConfirmationInput({
      stop: validStop,
      offeringPortId: PORT_1,
      offeringCapacity: 30,
      startsIso: '2027-01-10T02:00:00Z',
      endsIso: '2027-01-10T08:00:00Z',
      confirmedCapacity: 25,
    }).ok,
    true,
  )
  // Rejects startsAt earlier than earliestDisembarkAt (e.g. raw arrivalAt!)
  assert.equal(
    validateShoreConfirmationInput({
      stop: validStop,
      offeringPortId: PORT_1,
      offeringCapacity: 30,
      startsIso: '2027-01-10T01:00:00Z',
      endsIso: '2027-01-10T08:00:00Z',
      confirmedCapacity: 25,
    }).ok,
    false,
  )
  // Rejects mismatched port & excess capacity
  assert.equal(
    validateShoreConfirmationInput({
      stop: validStop,
      offeringPortId: STOP_1,
      offeringCapacity: 30,
      startsIso: '2027-01-10T02:00:00Z',
      endsIso: '2027-01-10T08:00:00Z',
      confirmedCapacity: 25,
    }).ok,
    false,
  )
  assert.equal(
    validateShoreConfirmationInput({
      stop: validStop,
      offeringPortId: PORT_1,
      offeringCapacity: 20,
      startsIso: '2027-01-10T02:00:00Z',
      endsIso: '2027-01-10T08:00:00Z',
      confirmedCapacity: 25,
    }).ok,
    false,
  )

  // GĐ3-P0-02: Shore Terms availabilityWindows ISO Instant hydration & serialization (never sends HH:mm to Instant!)
  const hydratedLegacy = hydrateShoreAvailabilityDrafts(
    [{ start: '08:00', end: '17:00' }],
    iso => iso.slice(0, 16),
  )
  assert.ok(hydratedLegacy[0].legacyNote, 'Legacy HH:mm record must surface migration warning instead of crashing')
  const hydratedIso = hydrateShoreAvailabilityDrafts(
    [{ start: '2027-01-10T01:00:00Z', end: '2027-01-10T09:00:00Z' }],
    iso => (iso === '2027-01-10T01:00:00Z' ? '2027-01-10T08:00' : '2027-01-10T16:00'),
  )
  assert.equal(hydratedIso[0].startWall, '2027-01-10T08:00')
  assert.equal(hydratedIso[0].endWall, '2027-01-10T16:00')
  const serializedOk = serializeShoreAvailabilityDrafts(
    hydratedIso,
    wall => `${wall}:00+07:00`,
  )
  assert.equal(serializedOk.ok, true)
  const serializedInverted = serializeShoreAvailabilityDrafts(
    [{ startWall: '2027-01-10T16:00', endWall: '2027-01-10T08:00' }],
    wall => `${wall}:00+07:00`,
  )
  assert.equal(serializedInverted.ok, false)

  // GĐ3-P1-06: API contract updates (listCrewTeams ?q= + replaceMenuItems/transitionMenu decodeCatalogMenuDetail)
  seedSession()
  try {
    let seenTeamsUrl = ''
    await listCrewTeams({
      supplierId: 'me',
      q: 'Buồng phòng',
      fetchImpl: async url => {
        seenTeamsUrl = String(url)
        return jsonResponse({ items: [], total: 0, page: 0, size: 50 })
      },
    })
    assert.match(seenTeamsUrl, /q=/)

    const replacedMenu = await replaceMenuItems({
      menuId: STOP_1,
      revision: 2,
      items: [{ productId: TEAM_1, displayName: 'Phở bò', portionDescription: '1 tô', sortOrder: 0, enabled: true }],
      fetchImpl: async () =>
        jsonResponse({
          id: STOP_1,
          supplier_id: SUPPLIER_1,
          offering_id: PORT_1,
          name: 'Thực đơn sáng',
          effective_from: '2027-01-01',
          effective_to: '2027-12-31',
          status: 'DRAFT',
          version: 1,
          revision: 3,
          items: [
            { product_id: TEAM_1, display_name: 'Phở bò', portion_description: '1 tô', sort_order: 0, enabled: true },
          ],
        }),
    })
    assert.equal(replacedMenu.itemCount, 1)
    assert.equal(replacedMenu.enabledItemCount, 1)

    const clonedMenu = await transitionMenu({
      menuId: STOP_1,
      action: 'versions',
      revision: 3,
      fetchImpl: async () =>
        jsonResponse({
          id: TEAM_2,
          supplier_id: SUPPLIER_1,
          offering_id: PORT_1,
          name: 'Thực đơn sáng',
          effective_from: '2027-01-01',
          effective_to: '2027-12-31',
          status: 'DRAFT',
          version: 2,
          revision: 0,
          items: [],
        }),
    })
    assert.equal(clonedMenu.id, TEAM_2)
    assert.equal(clonedMenu.itemCount, 0)
  } finally {
    clearCleanCoreSession()
  }

  // Source-contract regression guards across Stage 3 screens & CSS
  const readSrc = rel => readFileSync(resolve(process.cwd(), rel), 'utf8')
  const wsSrc = readSrc('src/features/catalog-clean-core/SuppliersWorkspacePage.tsx')
  const portalSrc = readSrc('src/features/catalog-clean-core/SupplierPortalPage.tsx')
  const shipActSrc = readSrc('src/features/catalog-clean-core/ShipActivitiesPage.tsx')
  const cssSrc = readSrc('src/features/catalog-clean-core/CatalogWorkspace.module.css')

  assert.match(cssSrc, /\.subtleText\s*\{/, 'CatalogWorkspace.module.css must define .subtleText')
  assert.match(cssSrc, /\.contractContextBar\s*\{/, 'Contract context bar must use OceVie CSS class')

  assert.match(wsSrc, /<option value="DRAFT">/, 'Suppliers list status filter must include DRAFT')
  assert.match(wsSrc, /getContractSubmitBlockers/, 'ASM contract submit must enforce V25 signed_on/document_ref/terms')
  assert.match(wsSrc, /getContractApproveBlockers/, 'Finance contract approve must enforce ACTIVE supplier & unexpired date')
  assert.match(wsSrc, /getRateApproveBlockers/, 'Finance rate approve must enforce V25 prerequisites')
  assert.match(wsSrc, /confirmBlockers/, 'SuppliersWorkspace must render OPERATIONAL_BLOCKER cruise list')
  assert.match(wsSrc, /teamPredecessor/, 'ASM must support crew team successor versions')
  assert.match(wsSrc, /supplierKindLocked/, 'Edit supplier must lock kind when capabilities/offerings/teams exist')

  assert.doesNotMatch(portalSrc, /\$\{predecessor\.code\}-V/, 'Successor crew team MUST keep original predecessor.code')
  assert.match(portalSrc, /serializeShoreAvailabilityDrafts/, 'Shore terms must serialize availabilityWindows as ISO Instant')
  assert.match(portalSrc, /selectedStop\.earliestDisembarkAt/, 'Shore confirmation quick-fill must use earliestDisembarkAt -> allAboardDeadlineAt')
  assert.match(portalSrc, /allowedActions\.includes\('CAN_CONFIRM'\)/, 'Shore confirmation must check BE CAN_CONFIRM action')
  assert.match(portalSrc, /allowedActions\.includes\('CAN_REVOKE'\)/, 'Shore confirmation revoke must check BE CAN_REVOKE action')
  assert.match(portalSrc, /findInactiveSelectedMenuProducts/, 'Menu items save must guard against INACTIVE products')
  assert.match(portalSrc, /offeringTransitionBlockers/, 'Offering retire must render OPERATIONAL_BLOCKER cruise list')
  assert.match(portalSrc, /description:\s*trimmedDesc \|\| null/, 'editOffering & editProduct must preserve description')
  assert.match(portalSrc, /getSupplier\(\{\s*supplierId:\s*ownSupplierId/, 'SupplierPortalPage must load own supplier profile/capabilities via ownSupplierId prop')
  const routesSrc = readSrc('src/app/CleanCoreRoutes.tsx')
  assert.match(routesSrc, /ownSupplierId=\{session\?\.identity\.supplierId \?\? null\}/, 'CleanCoreSupplierSectionRoute must inject ownSupplierId respecting feature boundaries')
  assert.match(portalSrc, /to:\s*'\/overview'/, 'SupplierPortalPage breadcrumb must point to /overview')

  assert.match(shipActSrc, /description:\s*trimmedDesc \|\| null/, 'ShipActivitiesPage editOffering must preserve description')
  assert.match(shipActSrc, /retireBlockers/, 'ShipActivitiesPage retire modal must render OPERATIONAL_BLOCKER cruises')
})

test('AUDIT-GD3-R2: Stage 3 Pass 2 — strict planning window, team eligibility, cross-page latest version, read-only menu/offering & portal guards', () => {
  // GĐ3-R2-P0-03: validatePlanningWindow rejects impossible calendar dates and incomplete/invalid sentinels
  assert.equal(validatePlanningWindow('2026-02-30', '2026-03-05').valid, false)
  assert.equal(validatePlanningWindow('2026-03-01', '2026-02-29').valid, false)
  assert.equal(validatePlanningWindow('INCOMPLETE:12/04/', '2026-05-01').valid, false)
  assert.equal(validatePlanningWindow('2026-04-01', 'INVALID:31/02/2026').valid, false)
  assert.deepEqual(validatePlanningWindow('2027-04-01', '2027-04-10'), {
    valid: true,
    active: true,
    useFrom: '2027-04-01',
    useTo: '2027-04-10',
  })

  // GĐ3-R2-P0-01: formatTeamEligibilityVi covers RETIRED, PROPOSED, active planning window blockers & today's eligibility
  assert.equal(
    formatTeamEligibilityVi({ status: 'RETIRED', eligible: false, planningEligible: null, planningBlockerReason: null }, false),
    'Ngừng áp dụng',
  )
  assert.equal(
    formatTeamEligibilityVi({ status: 'PROPOSED', eligible: false, planningEligible: null, planningBlockerReason: null }, false),
    'Chờ phê duyệt',
  )
  assert.match(
    formatTeamEligibilityVi(
      { status: 'APPROVED', eligible: true, planningEligible: false, planningBlockerReason: 'CONTRACT_DATE_OUT_OF_RANGE' },
      true,
    ),
    /ngoài thời hạn hợp đồng/,
  )
  assert.equal(
    formatTeamEligibilityVi({ status: 'APPROVED', eligible: true, planningEligible: null, planningBlockerReason: null }, false),
    'Đủ điều kiện hôm nay',
  )
  assert.match(
    formatTeamEligibilityVi({ status: 'APPROVED', eligible: false, planningEligible: null, planningBlockerReason: null }, false),
    /Chưa đủ điều kiện hôm nay/,
  )

  // GĐ3-R2-P1-02: computeMaxVersionByKey across unsorted multi-page records
  const maxByCode = computeMaxVersionByKey(
    [
      { code: 'TEAM-A', version: 1 },
      { code: 'team-a', version: 3 },
      { code: 'TEAM-A', version: 2 },
      { code: 'TEAM-B', version: 4 },
    ],
    t => t.code.toUpperCase(),
    t => t.version,
  )
  assert.equal(maxByCode.get('TEAM-A'), 3)
  assert.equal(maxByCode.get('TEAM-B'), 4)

  // GĐ3-R2-P1-03: hasMatchingShoreStopAndOffering distinguishes matched vs mismatched port
  const stopPort1 = {
    shoreAccessApplicable: true,
    earliestDisembarkAt: '2027-05-01T01:00:00Z',
    allAboardDeadlineAt: '2027-05-01T09:00:00Z',
    portId: 'port-1',
  }
  const stopClosed = {
    shoreAccessApplicable: false,
    earliestDisembarkAt: '2027-05-02T01:00:00Z',
    allAboardDeadlineAt: '2027-05-02T09:00:00Z',
    portId: 'port-2',
  }
  assert.equal(hasMatchingShoreStopAndOffering([stopPort1, stopClosed], [{ portId: 'port-1' }]), true)
  assert.equal(hasMatchingShoreStopAndOffering([stopPort1, stopClosed], [{ portId: 'port-2' }]), false)
  assert.equal(hasMatchingShoreStopAndOffering([stopClosed], [{ portId: 'port-2' }]), false)

  // GĐ3-R2-P0-04: MAX_MENU_ITEMS matches BE 500-item ceiling
  assert.equal(MAX_MENU_ITEMS, 500)

  // Source-contract assertions across SuppliersWorkspacePage & SupplierPortalPage
  const readSrc = rel => readFileSync(resolve(process.cwd(), rel), 'utf8')
  const wsSrc = readSrc('src/features/catalog-clean-core/SuppliersWorkspacePage.tsx')
  const portalSrc = readSrc('src/features/catalog-clean-core/SupplierPortalPage.tsx')

  assert.match(wsSrc, /formatTeamEligibilityVi/, 'SuppliersWorkspace teams must render operational/planning eligibility')
  assert.match(wsSrc, /activeDetail\.status !== 'ACTIVE'/, 'SuppliersWorkspace must disable team proposal when supplier is not ACTIVE')
  assert.match(wsSrc, /teamMaxVersionByCode/, 'SuppliersWorkspace must track cross-page max team version')
  assert.match(wsSrc, /maxLength=\{254\}/, 'Supplier contact email must enforce 254-char ceiling')
  assert.match(wsSrc, /modalContractsAbortRef/, 'SuppliersWorkspace team modal must cancel stale contract loads')

  assert.match(portalSrc, /menuItemsReadOnly/, 'SupplierPortal must support read-only item inspection for ACTIVE/RETIRED menus')
  assert.match(portalSrc, /modal === 'offering-detail'/, 'SupplierPortal must render read-only offering detail modal')
  assert.match(portalSrc, /shoreLocationLoadFailed/, 'SupplierPortal shore-location modal must lock submit on load failure with retry')
  assert.match(portalSrc, /destinationsLoading/, 'SupplierPortal shore-location modal must expose destination loading state')
  assert.match(portalSrc, /hasMatchingShoreStopAndOffering/, 'SupplierPortal shore confirmations must gate CTA on port-matched eligible stop')
  assert.match(portalSrc, /readbackPending\.message/, 'SupplierPortal must show contextual readback retry error message')
  assert.match(portalSrc, /MAX_MENU_ITEMS/, 'SupplierPortal menu items modal must enforce 500-item ceiling')
  assert.match(portalSrc, /ratesPanelRef/, 'SupplierPortal contract selection must scroll/focus rates panel')
  assert.match(portalSrc, /dirty=\{createOfferingDirty\}/, 'SupplierPortal create modals must protect unsaved edits')
})

test('AUDIT-GD4: Stage 4 Cruise Planning & Studio — BE contracts, midnight guard, enum translation, permissions & dirty guards', () => {
  // GĐ4-P0-04: SHIP_NOT_ACTIVE:<STATUS> translation and unknown CODE:DETAIL sanitization
  assert.match(formatUnavailabilityReason('SHIP_NOT_ACTIVE:MAINTENANCE'), /bảo trì/i)
  assert.match(formatUnavailabilityReason('SHIP_NOT_ACTIVE:INACTIVE'), /tạm ngưng/i)
  assert.match(formatUnavailabilityReason('SHIP_NOT_ACTIVE:DECOMMISSIONED'), /ngừng hoạt động/i)
  assert.doesNotMatch(formatUnavailabilityReason('SHIP_NOT_ACTIVE:MAINTENANCE'), /SHIP_NOT_ACTIVE|MAINTENANCE/)
  assert.doesNotMatch(formatUnavailabilityReason('UNEXPECTED_BLOCKER:DETAIL_X'), /UNEXPECTED_BLOCKER|DETAIL_X/)

  // GĐ4-P0-04: Midnight 00:xx VN time never emits 24:xx
  const midnightVnIso = '2027-06-15T17:15:00Z' // 00:15 next day in Asia/Ho_Chi_Minh (+07:00)
  const vnFormatted = formatVnDateTime(midnightVnIso)
  const instFormatted = formatInstantVi24h(midnightVnIso)
  assert.match(vnFormatted, /00:15/)
  assert.doesNotMatch(vnFormatted, /24:15/)
  assert.match(instFormatted, /00:15/)
  assert.doesNotMatch(instFormatted, /24:15/)

  // GĐ4-P0-04 / FEASIBILITY_ISSUE_COPY_VI extended codes
  assert.doesNotMatch(
    formatFeasibilityIssueVi({ code: 'SHORE_TERMS_EXPIRED', severity: 'ERROR', message: 'raw SHORE_TERMS_EXPIRED', entityId: null }),
    /SHORE_TERMS_EXPIRED/,
  )
  assert.doesNotMatch(
    formatFeasibilityIssueVi({ code: 'AREA_MAINTENANCE_CONFLICT', severity: 'ERROR', message: 'raw AREA_MAINTENANCE_CONFLICT', entityId: null }),
    /AREA_MAINTENANCE_CONFLICT/,
  )

  // GĐ4-P0-01: validateActualCostSubmitInput requires non-blank evidenceRef on submit (max 255), optional on draft
  const missingEv = validateActualCostSubmitInput({ mode: 'submit', amountRaw: '5000000', evidenceRef: '   ', note: '' })
  assert.equal(missingEv.ok, false)
  if (!missingEv.ok) assert.equal(missingEv.field, 'evidenceRef')

  const longEv = validateActualCostSubmitInput({ mode: 'submit', amountRaw: '5000000', evidenceRef: 'E'.repeat(256), note: '' })
  assert.equal(longEv.ok, false)
  if (!longEv.ok) assert.equal(longEv.field, 'evidenceRef')

  const validSubmit = validateActualCostSubmitInput({ mode: 'submit', amountRaw: '5000000', evidenceRef: 'HD-2027-01', note: 'OK' })
  assert.deepEqual(validSubmit, { ok: true, amountVnd: 5000000, evidenceRef: 'HD-2027-01', note: 'OK' })

  const validDraft = validateActualCostSubmitInput({ mode: 'draft', amountRaw: '5000000', evidenceRef: '', note: '' })
  assert.deepEqual(validDraft, { ok: true, amountVnd: 5000000, evidenceRef: null, note: null })

  // GĐ4-P0-02: canAssignCruiseRoleForStatus matches BE lockEditableCruise vs lockCruiseAndShip
  assert.equal(canAssignCruiseRoleForStatus('cm', 'ACTIVITY_SERVICE_MANAGER', 'DRAFT'), true)
  assert.equal(canAssignCruiseRoleForStatus('cm', 'ACTIVITY_SERVICE_MANAGER', 'PENDING_APPROVAL'), false)
  assert.equal(canAssignCruiseRoleForStatus('cm', 'ACTIVITY_SERVICE_MANAGER', 'APPROVED'), false)
  assert.equal(canAssignCruiseRoleForStatus('ops', 'CRUISE_MANAGER', 'DRAFT'), true)
  assert.equal(canAssignCruiseRoleForStatus('ops', 'CRUISE_MANAGER', 'APPROVED'), false)
  assert.equal(canAssignCruiseRoleForStatus('ops', 'STAFF_MANAGER', 'DRAFT'), true)
  assert.equal(canAssignCruiseRoleForStatus('ops', 'STAFF_MANAGER', 'APPROVED'), true)
  assert.equal(canAssignCruiseRoleForStatus('ops', 'STAFF_MANAGER', 'IN_PROGRESS'), true)
  assert.equal(canAssignCruiseRoleForStatus('ops', 'STAFF_MANAGER', 'COMPLETED'), false)
  assert.equal(canAssignCruiseRoleForStatus('ops', 'STAFF_MANAGER', 'CANCELLED'), false)

  // GĐ4-P0-03: Crew team planning blocker translation
  assert.match(formatCrewTeamPlanningBlockerVi('CONTRACT_DATE_OUT_OF_RANGE'), /khung ngày chuyến/i)
  assert.match(formatCrewTeamPlanningBlockerVi('CONTRACT_NOT_ACTIVE'), /hiệu lực/i)
  assert.doesNotMatch(formatCrewTeamPlanningBlockerVi('SUPPLIER_NOT_ACTIVE'), /SUPPLIER_NOT_ACTIVE/)

  // GĐ4-P0-05 & GĐ4-P0-10: Code format validation & CreateCruiseEligibility code/title guards
  assert.equal(isValidPlanningCode('OV-HL-2027-01'), true)
  assert.equal(isValidPlanningCode('ov_pkg.1'), true)
  assert.equal(isValidPlanningCode('-BAD'), false)
  assert.equal(isValidPlanningCode('BAD CODE'), false)
  assert.equal(isValidPlanningCode('A'.repeat(61)), false)

  const eligBadCode = evaluateCreateCruiseEligibility({
    templateId: 'tpl-1',
    templateVersionId: 'ver-1',
    hasValidActiveVersion: true,
    shipId: 'ship-1',
    departureIso: '2027-07-01T01:00:00Z',
    scopeCountry: 'VN',
    preview: {
      templateId: 'tpl-1',
      templateVersionId: 'ver-1',
      shipId: 'ship-1',
      departureAt: '2027-07-01T01:00:00Z',
      returnAt: '2027-07-03T01:00:00Z',
      overallStatus: 'FEASIBLE',
      estimatedPortFeeVnd: 0,
      stops: [],
      legs: [],
      issues: [],
    },
    previewSelectionKey: 'tpl-1|ver-1|ship-1|2027-07-01T01:00:00Z|VN',
    selectedAvailability: {
      shipId: 'ship-1',
      available: true,
      unavailabilityReasons: [],
      shipOperatingCapacity: 100,
      availableCabinCapacity: 100,
      feasibleGuestUpperBound: 100,
    },
    availabilityError: null,
    code: 'INVALID CODE!!',
    title: 'A'.repeat(201),
    maxPassengersRaw: '50',
    saleOpenIso: '2027-06-01T00:00:00Z',
    saleCloseIso: '2027-06-25T00:00:00Z',
  })
  assert.equal(eligBadCode.canSubmit, false)
  assert.ok(eligBadCode.blockingReasons.some(r => /Mã chuyến/.test(r)))
  assert.ok(eligBadCode.blockingReasons.some(r => /200 ký tự/.test(r)))

  // GĐ4-P0-09 & GĐ4-P0-06: Consistent status badge tones & shared cost description translation
  assert.equal(cruiseStatusTone('DRAFT'), 'neutral')
  assert.equal(cruiseStatusTone('PENDING_APPROVAL'), 'warning')
  assert.equal(cruiseStatusTone('APPROVED'), 'info')
  assert.equal(cruiseStatusTone('IN_PROGRESS'), 'success')
  assert.equal(cruiseStatusTone('COMPLETED'), 'success')
  assert.equal(cruiseStatusTone('CANCELLED'), 'error')
  assert.match(formatCruiseCostDescriptionVi('Derived SHIP_CREW rental (4 days)'), /đội thuyền viên.*4 ngày/)

  // Source-contract assertions across Stage 4 screens
  const readSrc = rel => readFileSync(resolve(process.cwd(), rel), 'utf8')
  const listSrc = readSrc('src/features/planning-clean-core/CruisesListPage.tsx')
  const createSrc = readSrc('src/features/planning-clean-core/CreateCruisePage.tsx')
  const studioSrc = readSrc('src/features/planning-clean-core/CruiseStudioPage.tsx')
  const itinSrc = readSrc('src/features/planning-clean-core/StudioItineraryTab.tsx')
  const resSrc = readSrc('src/features/planning-clean-core/StudioResourcesTab.tsx')
  const commSrc = readSrc('src/features/planning-clean-core/StudioCommercialTab.tsx')
  const revSrc = readSrc('src/features/planning-clean-core/StudioReviewTab.tsx')
  const routesSrc = readSrc('src/app/CleanCoreRoutes.tsx')
  const cssSrc = readSrc('src/features/planning-clean-core/PlanningWorkspace.module.css')

  assert.match(listSrc, /getCleanCoreServerNowMs/, 'CruisesListPage must use server clock')
  assert.match(listSrc, /<Empty title=\{visibleCruises\.length/, 'CruisesListPage Empty state must check visibleCruises')
  assert.match(createSrc, /enabled:\s*Boolean\(showCustomTravelTiming/, 'CreateCruisePage must gate draft leg preview when collapsed')
  assert.match(createSrc, /deduplicateFeasibilityIssues\(preview\.issues\)/, 'CreateCruisePage must render preview.issues')
  assert.match(createSrc, /isValidPlanningCode/, 'CreateCruisePage must validate cruise code format')

  assert.match(studioSrc, /crewTeamsWindowKey/, 'CruiseStudioPage must reload crew teams when voyage dates change')
  assert.match(studioSrc, /replacePreviewAbortRef/, 'CruiseStudioPage must abort stale ship replacement preview requests')
  assert.match(studioSrc, /dirty=\{draftEditDirty\}/, 'CruiseStudioPage draft edit modal must protect unsaved edits')
  assert.match(studioSrc, /offerings=\{offerings\}/, 'CruiseStudioPage must pass offerings to StudioItineraryTab')

  assert.match(itinSrc, /candidateSupportsShore/, 'StudioItineraryTab must omit shore window when port lacks shore access')
  assert.match(itinSrc, /isOrphanedOrAffected/, 'StudioItineraryTab remap table must highlight affected windows with offering name')
  assert.match(itinSrc, /maxLength=\{1000\}/, 'StudioItineraryTab itinerary reason input must cap at 1000 chars')

  assert.doesNotMatch(resSrc, /function isoToVnDatetimeLocal/, 'StudioResourcesTab must reuse toIctDateTimeLocal without duplicate formatter')
  assert.match(resSrc, /canAssignCruiseRoleForStatus/, 'StudioResourcesTab must enforce BE DRAFT-only CM/ASM role assignment')
  assert.match(resSrc, /stopShoreCandidatesError/, 'StudioResourcesTab must expose shore candidate load error with retry')
  assert.match(resSrc, /selectedStopMissingWindow/, 'StudioResourcesTab must block shore confirmation when stop lacks disembark/all-aboard window')
  assert.match(resSrc, /confCapExceedsOffering/, 'StudioResourcesTab must block shore confirmation exceeding offering capacity')
  assert.match(resSrc, /editOfferingTarget/, 'StudioResourcesTab must allow editing rate/menu for commercial onboard offerings')
  assert.match(resSrc, /discoveryDebounceRef/, 'StudioResourcesTab must debounce headcount auto-discovery')

  assert.match(commSrc, /validateActualCostSubmitInput/, 'StudioCommercialTab must require evidenceRef on actual cost submit')
  assert.match(commSrc, /Mã chứng từ \/ hóa đơn tham chiếu \*/, 'StudioCommercialTab must mark evidenceRef required on submit')
  assert.match(commSrc, /MISSING_REQUIRED_INPUTS/, 'StudioCommercialTab must translate MISSING_REQUIRED_INPUTS')
  assert.match(commSrc, /CABIN_TYPE_PRICE_MISSING/, 'StudioCommercialTab must resolve cabin type name for missing price')
  assert.match(commSrc, /Number\(scenarioRooms\[ct\.cabinTypeId\]\) > 0/, 'StudioCommercialTab hasRoomInput must require rooms > 0')

  assert.match(revSrc, /submitModalRev/, 'StudioReviewTab must confirm CM submit with optional note')
  assert.match(revSrc, /canJumpCheck/, 'StudioReviewTab must compute readiness jump permission per check item')
  assert.match(revSrc, /formatCruiseCostDescriptionVi/, 'StudioReviewTab must translate returned cost descriptions')
  assert.match(revSrc, /formatFeasibilityIssueVi\(iss\)/, 'StudioReviewTab must translate attention issues')

  assert.match(routesSrc, /o\.locationType === 'ONSHORE' && o\.status === 'ACTIVE'/, 'CleanCoreRoutes must filter active ONSHORE offerings')
  assert.match(routesSrc, /listCrewTeams\(\{ supplierId: s\.id, useFrom, useTo/, 'CleanCoreRoutes must pass voyage useFrom/useTo to listCrewTeams')
  assert.match(routesSrc, /loadShips=\{loadShipsFn\}/, 'CleanCoreRoutes must pass loadShips to CruiseStudioPage for all roles')

  assert.match(cssSrc, /\.studioNavBtn:focus-visible/, 'PlanningWorkspace.module.css must define keyboard focus ring')
})

test('AUDIT-GD4-R2: Stage 4 Pass 2 — finance cost merge, sync enums, readiness dedup, 24:xx arrival, BigInt commission, DB varchar bounds & itinerary safeguards', () => {
  // GĐ4-R2-P0-01: mergeCruiseCostsWithVerification combines verification metadata while preserving derivedSource
  const mergedCosts = mergeCruiseCostsWithVerification(
    [
      {
        id: 'cost-1',
        costGroup: 'OPERATION',
        costType: 'FUEL',
        description: 'Nhiên liệu',
        estimatedVnd: 10_000_000,
        actualVnd: null,
        derivedSource: 'MANUAL',
        verificationStatus: null,
        revision: null,
        returnReason: null,
        returnedAt: null,
        evidenceRef: null,
      },
    ],
    [
      {
        id: 'cost-1',
        costGroup: 'OPERATION',
        costType: 'FUEL',
        description: 'Nhiên liệu',
        estimatedVnd: 10_000_000,
        actualVnd: 11_500_000,
        derivedSource: 'MANUAL',
        verificationStatus: 'RETURNED',
        revision: 3,
        returnReason: 'Thiếu hóa đơn VAT',
        returnedAt: null,
        evidenceRef: 'HD-01',
      },
    ],
  )
  assert.equal(mergedCosts[0].verificationStatus, 'RETURNED')
  assert.equal(mergedCosts[0].revision, 3)
  assert.equal(mergedCosts[0].returnReason, 'Thiếu hóa đơn VAT')
  assert.equal(mergedCosts[0].evidenceRef, 'HD-01')
  assert.equal(mergedCosts[0].actualVnd, 11_500_000)
  assert.equal(mergedCosts[0].derivedSource, 'MANUAL')

  // GĐ4-R2-P0-03: formatSyncOriginKindLabel maps DB canonical PREPARATION_FROZEN & SESSION_REGISTERED
  assert.match(formatSyncOriginKindLabel('PREPARATION_FROZEN'), /trước khởi hành/i)
  assert.match(formatSyncOriginKindLabel('SESSION_REGISTERED'), /phiên đồng bộ/i)

  // GĐ4-R2-P0-05: validateActualCostSubmitInput enforces PostgreSQL varchar(500) ceiling on note
  const note501 = validateActualCostSubmitInput({
    mode: 'submit',
    amountRaw: '500000',
    evidenceRef: 'HD-01',
    note: 'N'.repeat(501),
  })
  assert.equal(note501.ok, false)
  if (!note501.ok) assert.equal(note501.field, 'note')
  const note500 = validateActualCostSubmitInput({
    mode: 'submit',
    amountRaw: '500000',
    evidenceRef: 'HD-01',
    note: 'N'.repeat(500),
  })
  assert.equal(note500.ok, true)

  // GĐ4-R2-P0-09: deriveStudioReadinessPresentation deduplicates BE mismatched entityId between issues[] and blockers[]
  const dedupedReadiness = deriveStudioReadinessPresentation({
    cruiseStatus: 'DRAFT',
    loading: false,
    error: null,
    readiness: {
      planningReady: false,
      approvalReady: false,
      sellable: false,
      publicDisplayEligible: false,
      transactionReady: false,
      departureReady: false,
      saleState: 'NOT_YET_OPEN',
      checks: [],
      issues: [
        { code: 'OFFERING_WINDOWS_REQUIRED', severity: 'BLOCKER', entityId: 'offering-1', message: 'Thiếu khung phục vụ' },
        { code: 'ROUTE_NOT_CONFIRMED', severity: 'BLOCKER', entityId: null, message: 'Chưa có tuyến xác nhận' },
      ],
      blockers: [
        { code: 'OFFERING_WINDOWS_REQUIRED', entityId: 'window-1', message: 'Thiếu khung phục vụ' },
        { code: 'ROUTE_NOT_CONFIRMED', entityId: 'cruise-1', message: 'Chưa có tuyến xác nhận' },
      ],
    },
  })
  assert.equal(dedupedReadiness.blockerCount, 2, 'must not double-count blockers with mismatched BE entityId')

  // GĐ4-R2-P1-01: formatIctArrivalReference normalizes midnight 24:xx -> 00:xx
  const midnightArr = formatIctArrivalReference('2027-06-15T17:10:00Z', '2027-06-15T05:00:00Z')
  assert.match(midnightArr, /00:10/)
  assert.doesNotMatch(midnightArr, /24:10/)

  // GĐ4-R2-P1-04: verifyCommittedItineraryMatchesSnapshot catches port fee or shore window divergence
  const divergedFee = verifyCommittedItineraryMatchesSnapshot(
    {
      cruiseId: 'c1',
      revision: 5,
      stops: [
        {
          portId: 'p1',
          arrivalAt: '2027-07-01T01:00:00Z',
          departureAt: '2027-07-01T03:00:00Z',
          earliestDisembarkAt: null,
          allAboardDeadlineAt: null,
          shipPortFeeVnd: 999,
        },
      ],
    },
    {
      cruiseId: 'c1',
      actorKey: 'cm',
      submittedRevision: 4,
      stops: [
        {
          portId: 'p1',
          arrivalAt: '2027-07-01T01:00:00Z',
          departureAt: '2027-07-01T03:00:00Z',
          earliestDisembarkAt: null,
          allAboardDeadlineAt: null,
          shipPortFeeVnd: 500,
        },
      ],
    },
  )
  assert.equal(divergedFee, 'diverged')

  // GĐ4-R2-P1-05: formatAffectedEntityDetailVi & FEASIBILITY_ISSUE_COPY_VI strip raw DTO/enum/jargon
  assert.doesNotMatch(formatAffectedEntityDetailVi('saleCloseAt sau giờ khởi hành mới.'), /saleCloseAt/)
  assert.doesNotMatch(formatAffectedEntityDetailVi('SHIP_CREW'), /SHIP_CREW/)
  assert.doesNotMatch(formatAffectedEntityDetailVi('Còn 1 khung chưa remap/gỡ'), /remap/)
  assert.doesNotMatch(
    formatFeasibilityIssueVi({ code: 'WEATHER_ALERTS_UNREVIEWED', severity: 'WARNING', message: 'OPS advisory raw', entityId: null }),
    /\bOPS\b|advisory/,
  )
  assert.doesNotMatch(
    formatFeasibilityIssueVi({ code: 'SHORE_WINDOW_INVALID', severity: 'BLOCKER', message: 'plannedArrival <= earliestDisembark', entityId: null }),
    /plannedArrival|earliestDisembark/,
  )

  // GĐ4-R2-P1-06: computeHalfUpCommissionVnd avoids IEEE-754 1 VND drift (100 * 0.285 = 28.5 -> 29)
  assert.deepEqual(computeHalfUpCommissionVnd(100, 0.285), { commissionVnd: 29, supplierPayableVnd: 71 })

  // Source-contract assertions across Stage 4 Pass 2 files
  const readSrc = rel => readFileSync(resolve(process.cwd(), rel), 'utf8')
  const routesSrc = readSrc('src/app/CleanCoreRoutes.tsx')
  const studioSrc = readSrc('src/features/planning-clean-core/CruiseStudioPage.tsx')
  const createSrc = readSrc('src/features/planning-clean-core/CreateCruisePage.tsx')
  const listSrc = readSrc('src/features/planning-clean-core/CruisesListPage.tsx')
  const legCardSrc = readSrc('src/features/planning-clean-core/DraftLegPreviewCard.tsx')
  const itinSrc = readSrc('src/features/planning-clean-core/StudioItineraryTab.tsx')
  const resSrc = readSrc('src/features/planning-clean-core/StudioResourcesTab.tsx')
  const commSrc = readSrc('src/features/planning-clean-core/StudioCommercialTab.tsx')
  const revSrc = readSrc('src/features/planning-clean-core/StudioReviewTab.tsx')

  assert.match(routesSrc, /<CruiseStudioPage\s+key=\{cruiseId \?\? ''\}/, 'CleanCoreRoutes must key CruiseStudioPage by cruiseId')
  assert.match(studioSrc, /listCruiseFinanceCostsForStudio/, 'CruiseStudioPage must fetch finance cost verification for OPS')
  assert.match(studioSrc, /mergeCruiseCostsWithVerification/, 'CruiseStudioPage must merge verification metadata onto costs')
  assert.match(studioSrc, /replacePreviewBusy/, 'CruiseStudioPage must split replace preview and commit spinners')
  assert.match(studioSrc, /setReconcileResult\(null\)/, 'CruiseStudioPage must clear reconcileResult after ship replacement')
  assert.match(studioSrc, /draftCapUpper/, 'CruiseStudioPage draft edit must validate maxPassengers against upper bound')
  assert.match(studioSrc, /sectionErrors\.regulations/, 'CruiseStudioPage Overview must surface regulations load errors')

  assert.match(listSrc, /k !== 'SOLD_OUT'/, 'CruisesListPage must reject hidden SOLD_OUT filter from URL')
  assert.match(createSrc, /preselectedFallbackNotice/, 'CreateCruisePage must warn when URL preselected template/version is inactive')
  assert.match(legCardSrc, /aria-expanded=\{expanded\}/, 'DraftLegPreviewCard must expose aria-expanded')

  assert.match(itinSrc, /windowChoicesDirty/, 'StudioItineraryTab must lock commit until changed remap/remove choices are re-previewed')
  assert.match(itinSrc, /canRemapWindow/, 'StudioItineraryTab must disable REMAP on onboard windows or empty eligible stops')
  assert.match(itinSrc, /formatAffectedEntityDetailVi/, 'StudioItineraryTab must translate affectedEntities.detail')
  assert.match(itinSrc, /clearCarriedDraftStops/, 'StudioItineraryTab must clear pendingDraftStops from history state')
  assert.match(itinSrc, /role="button"\s+tabIndex=\{0\}/, 'StudioItineraryTab schematic SVG must be keyboard accessible')
  assert.doesNotMatch(itinSrc, /#0d4b5e|#122938|#f2f9fa/, 'StudioItineraryTab must use OceVie tokens instead of legacy hex')

  assert.match(resSrc, /assignedMissingTeams/, 'StudioResourcesTab must detect and warn on missing/retired assigned crew teams')
  assert.match(resSrc, /formatWeatherValuesVi/, 'StudioResourcesTab must display weather metric values/units')
  assert.match(resSrc, /selectedAreaNotReady/, 'StudioResourcesTab must warn on inactive/ineligible ship areas')
  assert.match(resSrc, /!s\.shoreAccessApplicable/, 'StudioResourcesTab #win-stop must disable non-shore stops')
  assert.doesNotMatch(resSrc, /for \(const c of shoreOfferingCandidates\)/, 'StudioResourcesTab shore confirmation modal must not fall back to cross-port catalog')

  assert.match(commSrc, /draftSnapshot = \{ \.\.\.cabinPriceInputs \}/, 'StudioCommercialTab handleReconcilePrices must preserve unsaved drafts across reload')
  assert.match(commSrc, /cabinPriceRowErrors/, 'StudioCommercialTab must show inline per-row cabin price validation')
  assert.match(commSrc, /computeHalfUpCommissionVnd/, 'StudioCommercialTab package preview must use BigInt HALF_UP commission')
  assert.match(commSrc, /Đặt lại giả định/, 'StudioCommercialTab economics must provide Reset Assumptions CTA')
  assert.match(commSrc, /maxLength=\{500\}/, 'StudioCommercialTab actual-cost-note must match PostgreSQL varchar(500)')

  assert.match(revSrc, /src\.sourceType === 'DEVICE' \|\| src\.sourceType === 'POS_DEVICE'/, 'StudioReviewTab must recognize DB DEVICE sourceType as POS')
  assert.match(revSrc, /case 'MISSING_DIAGNOSTIC':/, 'StudioReviewTab must map DB MISSING_DIAGNOSTIC source status')
  assert.match(revSrc, /!isReconciledSource/, 'StudioReviewTab must hide diagnostic action on RECONCILED sources')
  assert.match(revSrc, /!isSyncClosed/, 'StudioReviewTab must block offline review resolution when sync is CLOSED')
  assert.doesNotMatch(revSrc, /\{item\.itemCode\}/, 'StudioReviewTab must not leak raw item.itemCode in T-3 inspection table')
  assert.match(revSrc, /maxLength=\{400\}/, 'StudioReviewTab voyage-note must match PostgreSQL varchar(400)')
  assert.match(revSrc, /LEGACY_PRE_V36/, 'StudioReviewTab must exclude LEGACY_PRE_V36 from zero-source confirmation button')
})
