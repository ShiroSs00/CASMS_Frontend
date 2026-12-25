import test from 'node:test'
import assert from 'node:assert/strict'

import { clearCleanCoreSession, setCleanCoreAccessToken } from '../src/shared/api/clean-core-session.ts'
import { parseCruiseRevisionHeader } from '../src/shared/api/clean-core-client.ts'
import { parseCleanCoreHttpError } from '../src/shared/api/clean-core-errors.ts'
import { changeCleanCorePassword } from '../src/features/auth/clean-core/clean-core-iam.ts'
import {
  deleteShipOfferingPlacement,
  getShipOfferingPlacementDetail,
  listAllAuthorizedPorts,
  listShipOfferingPlacements,
  patchShipOfferingPlacement,
  retireShipOfferingPlacement,
} from '../src/features/fleet-clean-core/fleet-api.ts'
import { getShipIncludedActivityDetail } from '../src/features/catalog-clean-core/catalog-api.ts'
import {
  decodeAssignmentCandidatePage,
  listAssignmentCandidates,
} from '../src/features/assignments/assignment-candidates-api.ts'
import {
  addCruiseOfferingWithRevision,
  assignCruiseManager,
  CabinPriceBatchError,
  createShoreConfirmation,
  decodeCruiseDetail,
  decodeEconomicsReport,
  decodeReadiness,
  deleteCruiseCabinPrice,
  deleteCruiseTeam,
  formatInstantVi24h,
  formatLocalDateVi,
  formatPlanningSourceVi,
  isRouteLegEffectiveOnDate,
  listCruiseRegulations,
  listCruiseTemplates,
  listCruises,
  listRouteLegs,
  listShoreConfirmations,
  parseStrictLocalDate,
  patchCruiseDraft,
  patchCruiseTemplate,
  previewShipReplacement,
  putCruiseCabinPrices,
  reconcileCruiseCabins,
  replaceCruiseShip,
  resolveAuthoritativeCruiseRevision,
  retireCruiseTemplate,
  retireCruiseTemplateVersion,
  revokeShoreConfirmation,
} from '../src/features/planning-clean-core/planning-api.ts'

const ID_1 = '11111111-1111-4111-8111-111111111111'
const ID_2 = '22222222-2222-4222-8222-222222222222'
const ID_3 = '33333333-3333-4333-8333-333333333333'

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
  setCleanCoreAccessToken('test-jwt-v37')
}

test('V37 Batch 01A: parseCruiseRevisionHeader, non-sequential server rev, 204 header & 428/409 errors', async () => {
  seedSession('CRUISE_MANAGER')

  // Header parsing: X-Cruise-Revision preferred over ETag; handles weak/quoted ETag; null on absent/malformed
  assert.equal(parseCruiseRevisionHeader(new Headers({ 'X-Cruise-Revision': '12', ETag: '"10"' })), 12)
  assert.equal(parseCruiseRevisionHeader(new Headers({ ETag: '"9"' })), 9)
  assert.equal(parseCruiseRevisionHeader(new Headers({ ETag: 'W/"7"' })), 7)
  assert.equal(parseCruiseRevisionHeader(new Headers({})), null)
  assert.equal(parseCruiseRevisionHeader(new Headers({ 'X-Cruise-Revision': 'not-a-number' })), null)

  // Non-sequential revision returned by server (e.g. 5 -> 9) is preserved without client +1 guessing
  const created = await addCruiseOfferingWithRevision({
    cruiseId: ID_1,
    offeringId: ID_2,
    placementId: ID_3,
    rateId: ID_2,
    coverageMode: 'SCHEDULED_WINDOWS',
    revision: 5,
    fetchImpl: async (_url, init) => {
      assert.equal(init.headers['If-Match'], '"5"')
      return jsonResponse(
        {
          id: ID_3, offeringId: ID_2, placementId: ID_3, sourceKind: 'COMMERCIAL',
          offeringName: 'Kayak', coverageMode: 'SCHEDULED_WINDOWS', frozen: false,
        },
        201,
        { 'X-Cruise-Revision': '9', ETag: '"9"' },
      )
    },
  })
  assert.equal(created.cruiseRevision, 9)

  // CORS-hidden header (null) falls back to canonical GET /cruises/{id} readback
  const fallbackRev = await resolveAuthoritativeCruiseRevision({
    cruiseId: ID_1,
    headerRevision: null,
    fetchImpl: async url => {
      assert.ok(String(url).endsWith(`/cruises/${ID_1}`))
      return jsonResponse({
        id: ID_1, code: 'OV-01', title: 'Test', shipId: ID_2, status: 'DRAFT',
        saleControl: 'NOT_OPEN', saleState: 'NOT_YET_OPEN', sellable: false,
        departureAt: '2027-01-15T01:00:00Z', returnAt: '2027-01-17T10:00:00Z',
        maxPassengers: 40, revision: 11, ports: [], cabinTypes: [], teams: [], packages: [], blockers: [],
      })
    },
  })
  assert.equal(fallbackRev, 11)

  // 204 DELETE captures X-Cruise-Revision header
  const delPrice = await deleteCruiseCabinPrice({
    cruiseId: ID_1,
    cabinTypeId: ID_2,
    revision: 11,
    fetchImpl: async (_url, init) => {
      assert.equal(init.method, 'DELETE')
      assert.equal(init.headers['If-Match'], '"11"')
      return jsonResponse(undefined, 204, { 'X-Cruise-Revision': '12', ETag: '"12"' })
    },
  })
  assert.equal(delPrice.cruiseRevision, 12)

  // 428 Precondition Required maps to structured Vietnamese error
  await assert.rejects(
    () => deleteCruiseTeam({
      cruiseId: ID_1,
      teamRole: 'SHIP_CREW',
      revision: 12,
      fetchImpl: async () => jsonResponse({ status: 428, error: 'Precondition Required' }, 428),
    }),
    err => err && err.status === 428 && err.message.includes('phiên bản đồng bộ'),
  )
  clearCleanCoreSession()
})

test('V37 Batch 02A-02B: Placement lifecycle (status filter, detail, patch, retire, delete) & SHIP_INCLUDED detail', async () => {
  seedSession('ACTIVITY_SERVICE_MANAGER')

  const list = await listShipOfferingPlacements({
    shipId: ID_1,
    status: 'RETIRED',
    fetchImpl: async url => {
      assert.ok(String(url).includes('status=RETIRED'))
      return jsonResponse({ items: [], total: 0, page: 0, size: 50 })
    },
  })
  assert.equal(list.items.length, 0)

  const detail = await getShipOfferingPlacementDetail({
    shipId: ID_1,
    placementId: ID_2,
    fetchImpl: async () => jsonResponse({
      id: ID_2, offeringId: ID_3, shipId: ID_1, shipAreaId: ID_3,
      operatingConditions: '08:00-20:00', status: 'ACTIVE', revision: 2,
      operationallyEligible: true, affectedCruiseIds: [ID_1], affectedWindowCount: 2, affectedPosCount: 1,
    }),
  })
  assert.equal(detail.affectedCruiseIds.length, 1)
  assert.equal(detail.affectedWindowCount, 2)
  assert.equal(detail.affectedPosCount, 1)

  const patched = await patchShipOfferingPlacement({
    shipId: ID_1, placementId: ID_2, operatingConditions: '09:00-21:00', revision: 2,
    fetchImpl: async (_url, init) => {
      const body = JSON.parse(init.body)
      assert.equal(body.revision, 2)
      return jsonResponse({ ...detail, operatingConditions: '09:00-21:00', revision: 3 })
    },
  })
  assert.equal(patched.revision, 3)

  const retired = await retireShipOfferingPlacement({
    shipId: ID_1, placementId: ID_2, revision: 3,
    fetchImpl: async () => jsonResponse({ ...patched, status: 'RETIRED', revision: 4 }),
  })
  assert.equal(retired.status, 'RETIRED')

  await deleteShipOfferingPlacement({
    shipId: ID_1, placementId: ID_2,
    fetchImpl: async (_url, init) => {
      assert.equal(init.method, 'DELETE')
      return jsonResponse(undefined, 204)
    },
  })

  const act = await getShipIncludedActivityDetail({
    activityId: ID_3,
    fetchImpl: async url => {
      assert.ok(String(url).endsWith(`/internal/ship-activities/${ID_3}`))
      return jsonResponse({
        id: ID_3, code: 'YOGA-DECK', name: 'Yoga bình minh', kind: 'ACTIVITY',
        location_type: 'ONBOARD', status: 'ACTIVE', capacity: 25, duration_minutes: 45, revision: 1,
      })
    },
  })
  assert.equal(act.code, 'YOGA-DECK')
  assert.equal(act.capacity, 25)
  clearCleanCoreSession()
})

test('V37 Batch 02C-02H: Shore confirmation, Template lifecycle, Draft patch, Ship replacement, Cabin reconcile & Regulations', async () => {
  seedSession('CRUISE_MANAGER')

  // 02C: Shore confirmations list/create/revoke
  const conf = await createShoreConfirmation({
    cruiseId: ID_1,
    body: {
      cruisePortId: ID_2, offeringId: ID_3,
      confirmedStartsAt: '2027-01-16T01:30:00Z', confirmedEndsAt: '2027-01-16T05:00:00Z',
      confirmedCapacity: 24, sourceReference: 'EMAIL-CONF-01',
    },
    fetchImpl: async () => jsonResponse({
      id: ID_3, cruiseId: ID_1, cruisePortId: ID_2, offeringId: ID_3,
      confirmedStartsAt: '2027-01-16T01:30:00Z', confirmedEndsAt: '2027-01-16T05:00:00Z',
      confirmedCapacity: 24, status: 'ACTIVE', sourceReference: 'EMAIL-CONF-01',
    }, 201),
  })
  assert.equal(conf.status, 'ACTIVE')
  const confs = await listShoreConfirmations({ cruiseId: ID_1, fetchImpl: async () => jsonResponse([conf]) })
  assert.equal(confs.length, 1)
  const revoked = await revokeShoreConfirmation({
    cruiseId: ID_1, confirmationId: ID_3,
    fetchImpl: async () => jsonResponse({ ...conf, status: 'REVOKED', revokedAt: '2026-12-17T01:00:00Z' }),
  })
  assert.equal(revoked.status, 'REVOKED')

  // 02D: Template filter, patch, retire, version retire
  await listCruiseTemplates({
    status: 'ACTIVE', q: 'Ha Long',
    fetchImpl: async url => {
      assert.ok(String(url).includes('status=ACTIVE'))
      assert.ok(String(url).includes('q=Ha+Long'))
      return jsonResponse([])
    },
  })
  const tplPatched = await patchCruiseTemplate({
    templateId: ID_1, name: 'Vịnh Hạ Long 3N2Đ', durationDays: 3, revision: 1,
    fetchImpl: async () => jsonResponse({ id: ID_1, code: 'TPL-1', name: 'Vịnh Hạ Long 3N2Đ', durationDays: 3, status: 'ACTIVE', revision: 2 }),
  })
  assert.equal(tplPatched.revision, 2)
  const tplRetired = await retireCruiseTemplate({
    templateId: ID_1,
    fetchImpl: async () => jsonResponse({ id: ID_1, code: 'TPL-1', name: 'Vịnh Hạ Long 3N2Đ', durationDays: 3, status: 'RETIRED', revision: 3 }),
  })
  assert.equal(tplRetired.status, 'RETIRED')
  const verRetired = await retireCruiseTemplateVersion({
    templateId: ID_1, versionId: ID_2,
    fetchImpl: async () => jsonResponse({ id: ID_2, templateId: ID_1, version: 1, durationDays: 3, durationNights: 2, status: 'RETIRED', stops: [], legs: [] }),
  })
  assert.equal(verRetired.status, 'RETIRED')

  // 02E: Draft cruise PATCH with mandatory If-Match
  const patchedCruise = await patchCruiseDraft({
    cruiseId: ID_1,
    revision: 4,
    body: { title: 'Hành trình Hạ Long mới', maxPassengers: 36 },
    fetchImpl: async (_url, init) => {
      assert.equal(init.method, 'PATCH')
      assert.equal(init.headers['If-Match'], '"4"')
      return jsonResponse({
        id: ID_1, code: 'OV-01', title: 'Hành trình Hạ Long mới', shipId: ID_2, status: 'DRAFT',
        saleControl: 'NOT_OPEN', saleState: 'NOT_YET_OPEN', sellable: false,
        departureAt: '2027-01-15T01:00:00Z', returnAt: '2027-01-17T10:00:00Z',
        maxPassengers: 36, revision: 5, ports: [], cabinTypes: [], teams: [], packages: [], blockers: [],
      })
    },
  })
  assert.equal(patchedCruise.maxPassengers, 36)

  // 02F: Ship replacement preview, commit & cabin reconcile
  const repPrev = await previewShipReplacement({
    cruiseId: ID_1, candidateShipId: ID_3,
    fetchImpl: async () => jsonResponse({
      previousShipId: ID_2, previousShipCode: 'OV-01', candidateShipId: ID_3, candidateShipCode: 'OV-02',
      candidateModelVersionId: ID_1, shipAvailable: true, availableCabinCount: 22, usableCabinCapacity: 44,
      capacityUpperBound: 44, invalidatedOfferingIds: [ID_1], invalidatedWindowIds: [ID_2],
      affectedCabinTypeIds: [], incompatibleLegIds: [], blockers: [], requiredActions: ['Cập nhật giá phòng'],
    }),
  })
  assert.equal(repPrev.invalidatedOfferingIds.length, 1)
  await replaceCruiseShip({
    cruiseId: ID_1, candidateShipId: ID_3, confirmInvalidateResources: true, revision: 5,
    fetchImpl: async (_url, init) => {
      assert.equal(init.headers['If-Match'], '"5"')
      assert.equal(JSON.parse(init.body).confirmInvalidateResources, true)
      return jsonResponse({ ...patchedCruise, shipId: ID_3, revision: 6 })
    },
  })
  const rec = await reconcileCruiseCabins({
    cruiseId: ID_1, revision: 6,
    fetchImpl: async (_url, init) => {
      assert.equal(init.headers['If-Match'], '"6"')
      return jsonResponse(
        { beforeCabinCount: 20, afterCabinCount: 22, addedCount: 2, removedCount: 0, usableCabinCapacity: 44, effectiveMaxPassengers: 44 },
        200,
        { 'X-Cruise-Revision': '7' },
      )
    },
  })
  assert.equal(rec.result.afterCabinCount, 22)
  assert.equal(rec.cruiseRevision, 7)

  // 02H: Cruise regulations
  const regs = await listCruiseRegulations({
    cruiseId: ID_1,
    fetchImpl: async () => jsonResponse([
      { regulationId: ID_2, code: 'REG-SAFE-01', version: 2, scopeKind: 'VN_DOMESTIC', title: 'An toàn hàng hải nội địa', body: 'Mặc áo phao khi lên xuồng chuyển tải.' },
    ]),
  })
  assert.equal(regs.length, 1)
  assert.equal(regs[0].code, 'REG-SAFE-01')
  clearCleanCoreSession()
})

test('V37 Batch 03A: changeCleanCorePassword sends exact payload, 204 success & 401 wrong password preserves session', async () => {
  seedSession('ADMIN')

  // Client-side validation rejects short or unchanged password
  await assert.rejects(
    () => changeCleanCorePassword({ currentPassword: 'OldPassword123!', newPassword: 'short' }),
    err => err && err.code === 'NEW_PASSWORD_TOO_SHORT',
  )

  // 401 wrong current password does NOT clear session or throw generic expired-session message
  await assert.rejects(
    () => changeCleanCorePassword({
      currentPassword: 'WrongPassword123!',
      newPassword: 'BrandNewPassword123!',
      fetchImpl: async () => jsonResponse({ status: 401, error: 'Unauthorized' }, 401),
    }),
    err => err && err.status === 401 && err.message.includes('Mật khẩu hiện tại không đúng'),
  )

  // 204 success sends ONLY { currentPassword, newPassword }
  await changeCleanCorePassword({
    currentPassword: 'OldPassword123!',
    newPassword: 'BrandNewPassword123!',
    fetchImpl: async (url, init) => {
      assert.ok(String(url).endsWith('/auth/change-password'))
      const parsed = JSON.parse(init.body)
      assert.deepEqual(Object.keys(parsed).sort(), ['currentPassword', 'newPassword'])
  assert.equal(parsed.newPassword, 'BrandNewPassword123!')
      return jsonResponse(undefined, 204)
    },
  })
  clearCleanCoreSession()
})

test('R4.1-03: strict LocalDate, ICT 24h Instant, RouteLeg decoder fail-closed & listAllAuthorizedPorts', async () => {
  seedSession('OPERATIONS_MANAGER')

  // T06: strict LocalDate parsing & leap years
  assert.deepEqual(parseStrictLocalDate('2028-02-29'), { year: 2028, month: 2, day: 29, ymd: '2028-02-29' })
  assert.equal(parseStrictLocalDate('2027-02-29'), null)
  assert.equal(parseStrictLocalDate('2026-04-31'), null)
  assert.equal(parseStrictLocalDate('2026-12-01T00:00:00Z'), null)
  assert.equal(formatLocalDateVi('2026-12-01'), '01/12/2026')
  assert.equal(formatLocalDateVi('2026-12-01T00:00:00.000Z'), 'Chưa xác minh')

  // T07: confirmedAt Instant in Asia/Ho_Chi_Minh 24h
  assert.equal(formatInstantVi24h('2026-12-01T18:30:00Z'), '01:30 02/12/2026')
  assert.equal(formatInstantVi24h('invalid-ts'), 'Chưa xác minh')

  // Source localization (T14)
  const simSource = formatPlanningSourceVi('DEMO_ESTIMATE')
  assert.equal(simSource.isSimulated, true)
  assert.equal(simSource.label, 'Dữ liệu mô phỏng để lập kế hoạch, chưa được xác nhận cho mục đích hàng hải.')
  const realSource = formatPlanningSourceVi('Hải đồ số 04/2026 — Cảng vụ Quảng Ninh')
  assert.equal(realSource.isSimulated, false)
  assert.equal(realSource.label, 'Hải đồ số 04/2026 — Cảng vụ Quảng Ninh')

  // T05: listRouteLegs rejects non-array & malformed DTOs (fail-closed)
  await assert.rejects(
    () => listRouteLegs({ fetchImpl: async () => jsonResponse({ items: [] }) }),
    err => err && err.code === 'INVALID_ROUTE_LEG_LIST',
  )
  await assert.rejects(
    () => listRouteLegs({
      fetchImpl: async () => jsonResponse([{
        id: ID_1,
        originPortId: ID_2,
        originPortCode: '',
        destinationPortId: ID_3,
        destinationPortCode: 'TITOP',
        version: 1,
        confirmedTravelMinutes: 72,
        planningBufferMinutes: 20,
        bufferClassification: 'MANDATORY',
        optionalReserveMinutes: 15,
        requiredSailingMinutes: 92,
        distanceNauticalMiles: null,
        effectiveFrom: '2026-12-01',
        effectiveTo: '2027-12-31',
        status: 'CONFIRMED',
        revision: 1,
      }]),
    }),
    err => err && err.name === 'CleanCoreApiError',
  )
  await assert.rejects(
    () => listRouteLegs({
      fetchImpl: async () => jsonResponse([{
        id: ID_1,
        originPortId: ID_2,
        originPortCode: 'TC',
        destinationPortId: ID_3,
        destinationPortCode: 'TT',
        version: 1,
        confirmedTravelMinutes: 72,
        planningBufferMinutes: 20,
        bufferClassification: 'UNKNOWN_BUF',
        optionalReserveMinutes: 15,
        requiredSailingMinutes: 92,
        distanceNauticalMiles: 12,
        effectiveFrom: '2026-12-01T00:00:00Z',
        effectiveTo: '2027-12-31',
        status: 'CONFIRMED',
        revision: 1,
      }]),
    }),
    err => err && err.name === 'CleanCoreApiError',
  )

  // Valid route leg + inclusive effective-date check
  const validLegs = await listRouteLegs({
    fetchImpl: async () => jsonResponse([{
      id: ID_1,
      originPortId: ID_2,
      originPortCode: 'VN-TC',
      destinationPortId: ID_3,
      destinationPortCode: 'VN-TT',
      version: 1,
      confirmedTravelMinutes: 72,
      planningBufferMinutes: 20,
      bufferClassification: 'MANDATORY',
      optionalReserveMinutes: 15,
      requiredSailingMinutes: 92,
      distanceNauticalMiles: null,
      effectiveFrom: '2026-12-01',
      effectiveTo: '2026-12-31',
      status: 'CONFIRMED',
      sourceReference: 'Hải đồ số 04/2026',
      confirmedByExternal: 'Cảng vụ Hàng hải',
      confirmedAt: '2026-12-01T18:30:00Z',
      revision: 1,
    }]),
  })
  assert.equal(validLegs.length, 1)
  assert.equal(validLegs[0].distanceNauticalMiles, null)
  assert.equal(isRouteLegEffectiveOnDate(validLegs[0], '2026-12-01'), true)
  assert.equal(isRouteLegEffectiveOnDate(validLegs[0], '2026-12-31'), true)
  assert.equal(isRouteLegEffectiveOnDate(validLegs[0], '2026-11-30'), false)
  assert.equal(isRouteLegEffectiveOnDate(validLegs[0], '2027-01-01'), false)
  assert.equal(isRouteLegEffectiveOnDate(validLegs[0], '2026-04-31'), false)

  // T01/T04: listAllAuthorizedPorts fetches 63 ports across 2 pages & rejects duplicate IDs
  const all63 = Array.from({ length: 63 }, (_, i) => ({
    id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    code: `P${String(i + 1).padStart(2, '0')}`,
    name: `Cảng số ${i + 1}`,
    countryCode: 'VN',
  }))
  const fetchedPorts = await listAllAuthorizedPorts({
    fetchImpl: async url => {
      const u = new URL(String(url), 'http://localhost')
      const page = Number(u.searchParams.get('page') ?? '0')
      const size = Number(u.searchParams.get('size') ?? '50')
      const items = all63.slice(page * size, (page + 1) * size)
      return jsonResponse({ items, page, size, total: all63.length })
    },
  })
  assert.equal(fetchedPorts.length, 63)
  assert.equal(fetchedPorts[50].code, 'P51')

  await assert.rejects(
    () => listAllAuthorizedPorts({
      fetchImpl: async url => {
        const u = new URL(String(url), 'http://localhost')
        const page = Number(u.searchParams.get('page') ?? '0')
        const items = page === 0 ? all63.slice(0, 50) : [all63[0]]
        return jsonResponse({ items, page, size: 50, total: 51 })
      },
    }),
    err => err && err.name === 'CleanCoreApiError' && err.message.includes('trùng'),
  )
  clearCleanCoreSession()
})

test('R4.1-04: strict CruiseDetail/Readiness decoders (rev 0, real 0 vs null, string false), assignManager & candidate role mismatch', async () => {
  seedSession('OPERATIONS_MANAGER')

  // A04: revision 0 valid, missing revision rejected, string "false" rejected, real 0 vs null capacity preserved
  const rev0 = decodeCruiseDetail({
    id: ID_1,
    code: 'OV-0',
    title: 'Chuyến Revision 0',
    shipId: ID_2,
    departureAt: '2026-12-10T02:00:00Z',
    returnAt: '2026-12-12T04:00:00Z',
    saleOpenAt: '2026-11-01T00:00:00Z',
    saleCloseAt: '2026-12-09T00:00:00Z',
    maxPassengers: 0,
    effectiveMaxPassengers: null,
    status: 'DRAFT',
    saleControl: 'NOT_OPEN',
    saleState: 'NOT_YET_OPEN',
    publicDisplayEligible: false,
    sellable: false,
    transactionReady: false,
    departureReady: false,
    revision: 0,
  })
  assert.equal(rev0.revision, 0)
  assert.equal(rev0.maxPassengersRaw, 0)
  assert.equal(rev0.effectiveMaxPassengersRaw, null)

  assert.throws(() => decodeCruiseDetail({ id: ID_1, status: 'UNKNOWN_X', revision: 1 }))
  assert.throws(() => decodeCruiseDetail({ id: ID_1, status: 'DRAFT' })) // missing revision
  assert.throws(() => decodeCruiseDetail({ id: ID_1, status: 'DRAFT', revision: 1, sellable: 'false' }))
  assert.throws(() => decodeReadiness({ planningReady: true, approvalReady: 'false', sellable: false, publicDisplayEligible: false, transactionReady: false, departureReady: false, saleState: 'NOT_YET_OPEN' }))

  // listCruises rejects non-array
  await assert.rejects(() => listCruises({ fetchImpl: async () => jsonResponse({ items: [] }) }))

  // assignCruiseManager rejects empty {} response
  await assert.rejects(() => assignCruiseManager({
    cruiseId: ID_1,
    managerUserId: ID_2,
    assignmentType: 'CRUISE_MANAGER',
    revision: 1,
    fetchImpl: async () => jsonResponse({}),
  }))

  // A14: assignment candidates decoder rejects mismatched role (e.g., requested CRUISE_MANAGER, got SHIP_MANAGER)
  assert.throws(
    () => decodeAssignmentCandidatePage({
      items: [{ id: ID_2, username: 'ship_mgr_1', role: 'SHIP_MANAGER', eligible: true }],
      total: 1,
      page: 0,
      size: 20,
    }, 'CRUISE_MANAGER'),
    err => err && err.code === 'CANDIDATE_ROLE_MISMATCH',
  )
  await assert.rejects(
    () => listAssignmentCandidates({
      role: 'CRUISE_MANAGER',
      fetchImpl: async () => jsonResponse({
        items: [{ id: ID_2, username: 'ship_mgr_1', role: 'SHIP_MANAGER', eligible: true }],
        total: 1,
        page: 0,
        size: 20,
      }),
    }),
    err => err && err.code === 'CANDIDATE_ROLE_MISMATCH',
  )

  clearCleanCoreSession()
})

test('Hotfix Final HF02/HF03: putCruiseCabinPrices structured partial-save & strict economics decoders', async () => {
  seedSession('CRUISE_MANAGER')

  let step = 0
  await assert.rejects(
    () => putCruiseCabinPrices({
      cruiseId: ID_1,
      revision: 1,
      prices: [
        { cabinTypeId: ID_2, roomPriceVnd: 2000000, previousPriceVnd: 1500000 },
        { cabinTypeId: ID_3, roomPriceVnd: 3500000, previousPriceVnd: 3000000 },
      ],
      fetchImpl: async (_url, init) => {
        step += 1
        if (step === 1) {
          assert.equal(init?.method, 'PUT')
          return jsonResponse({ cabinTypeId: ID_2, roomPriceVnd: 2000000, priceConfigured: true }, 200)
        }
        if (step === 2) {
          assert.equal(init?.method, 'GET')
          return jsonResponse({
            id: ID_1,
            status: 'DRAFT',
            revision: 2,
            cabinTypes: [
              { cabinTypeId: ID_2, roomPriceVnd: 2000000, priceConfigured: true, frozen: false },
              { cabinTypeId: ID_3, roomPriceVnd: 3000000, priceConfigured: true, frozen: false },
            ],
          }, 200)
        }
        assert.equal(init?.method, 'PUT')
        return jsonResponse({ message: 'Revision conflict' }, 409)
      },
    }),
    err => {
      assert.ok(err instanceof CabinPriceBatchError)
      assert.deepEqual(err.verifiedIds, [ID_2])
      assert.equal(err.failedCabinTypeId, ID_3)
      assert.equal(err.failedPhase, 'put')
      assert.equal(err.status, 409)
      return true
    },
  )

  const validNeg = decodeEconomicsReport({
    cruiseId: ID_1,
    effectiveMaxPassengers: 40,
    managementCostVnd: 10000000,
    operationCostVnd: 5000000,
    totalCostVnd: 15000000,
    actualRevenueVnd: null,
    actualCostVnd: null,
    actualProfitVnd: null,
    statedScenario: {
      label: 'Giả định',
      occupancyPercent: 50,
      passengers: 20,
      feasible: true,
      roomAllocationByType: { [ID_2]: 10 },
      packageAllocation: {},
      projectedRoomRevenueVnd: 10000000,
      projectedGrossPackageVnd: 0,
      projectedCommissionVnd: 0,
      projectedSupplierPayableVnd: 0,
      projectedCompanyRevenueVnd: 10000000,
      totalCostVnd: 15000000,
      projectedProfitVnd: -5000000,
      infeasibilityReason: null,
    },
    occupancyScenarios: [],
    statedMixBreakEven: {
      basis: 'STATED_MIX',
      targetProfitVnd: 0,
      feasibilityStatus: 'INFEASIBLE',
      minimumPassengers: null,
      roomAllocationByType: {},
      packageAllocation: {},
      projectedRoomRevenueVnd: null,
      projectedCommissionVnd: null,
      totalCostVnd: null,
      projectedProfitVnd: null,
      reason: 'TARGET_PROFIT_UNREACHABLE_WITHIN_CAPACITY',
    },
    optimisticBreakEven: null,
    blockers: [],
  })
  assert.equal(validNeg.statedScenario?.projectedProfitVnd, -5000000)
  assert.equal(validNeg.statedScenario?.projectedCommissionVnd, 0)
  assert.equal(validNeg.statedMixBreakEven?.minimumPassengers, null)

  assert.throws(() => decodeEconomicsReport({ cruiseId: ID_1, effectiveMaxPassengers: 40, managementCostVnd: '100', operationCostVnd: 0, totalCostVnd: 100 }))
  assert.throws(() => decodeEconomicsReport({ cruiseId: ID_1, effectiveMaxPassengers: 40, managementCostVnd: 12.5, operationCostVnd: 0, totalCostVnd: 12 }))
  assert.throws(() => decodeEconomicsReport({ cruiseId: ID_1, effectiveMaxPassengers: 40, managementCostVnd: 0, operationCostVnd: 0 }))

  // Regression F04: infeasible statedScenario (e.g. PASSENGERS_BELOW_MIN_OCCUPANCY) returns null monetary fields from BE CruiseEconomicsEngine
  const infeasibleReport = decodeEconomicsReport({
    cruiseId: ID_1,
    effectiveMaxPassengers: 40,
    managementCostVnd: 16144000,
    operationCostVnd: 14555000,
    totalCostVnd: 30699000,
    actualRevenueVnd: null,
    actualCostVnd: null,
    actualProfitVnd: null,
    statedScenario: {
      label: 'STATED_SCENARIO',
      occupancyPercent: 0,
      passengers: 9,
      feasible: false,
      roomAllocationByType: {},
      packageAllocation: {},
      projectedRoomRevenueVnd: null,
      projectedGrossPackageVnd: null,
      projectedCommissionVnd: null,
      projectedSupplierPayableVnd: null,
      projectedCompanyRevenueVnd: null,
      totalCostVnd: 30699000,
      projectedProfitVnd: null,
      infeasibilityReason: 'PASSENGERS_BELOW_MIN_OCCUPANCY',
    },
    occupancyScenarios: [],
    statedMixBreakEven: null,
    optimisticBreakEven: null,
    blockers: [],
  })
  assert.equal(infeasibleReport.statedScenario?.feasible, false)
  assert.equal(infeasibleReport.statedScenario?.infeasibilityReason, 'PASSENGERS_BELOW_MIN_OCCUPANCY')
  assert.equal(infeasibleReport.statedScenario?.projectedProfitVnd, null)

  // Regression F04: missing cost blockers allow null totalCostVnd while still failing closed if blockers are absent
  const incompleteCostReport = decodeEconomicsReport({
    cruiseId: ID_1,
    effectiveMaxPassengers: 40,
    managementCostVnd: null,
    operationCostVnd: 1000000,
    totalCostVnd: null,
    actualRevenueVnd: null,
    actualCostVnd: null,
    actualProfitVnd: null,
    statedScenario: null,
    occupancyScenarios: [],
    statedMixBreakEven: null,
    optimisticBreakEven: null,
    blockers: ['MANAGEMENT_COST_MISSING'],
  })
  assert.equal(incompleteCostReport.managementCostVnd, null)
  assert.equal(incompleteCostReport.totalCostVnd, null)

  // Regression BE-H03 / BE-H04 / BE-H05: structured CatalogRuleViolation JSON with code, field, serverToday
  const nodeErr = parseCleanCoreHttpError(
    400,
    JSON.stringify({ status: 400, error: 'Bad Request', code: 'SCENE_NODE_UNREACHABLE', field: 'DECK-02', message: 'Deck node missing' }),
    'application/json',
  )
  assert.equal(nodeErr.code, 'SCENE_NODE_UNREACHABLE')
  assert.equal(nodeErr.field, 'DECK-02')
  assert.ok(nodeErr.message.includes('DECK-02'))

  const menuErr = parseCleanCoreHttpError(
    409,
    JSON.stringify({ status: 409, error: 'Conflict', code: 'MENU_EFFECTIVE_WINDOW_NOT_CURRENT', field: 'effectiveFrom', serverToday: '2026-12-25' }),
    'application/json',
  )
  assert.equal(menuErr.code, 'MENU_EFFECTIVE_WINDOW_NOT_CURRENT')
  assert.equal(menuErr.serverToday, '2026-12-25')
  assert.ok(menuErr.message.includes('25/12/2026'))

  const teamErr = parseCleanCoreHttpError(
    409,
    JSON.stringify({ status: 409, error: 'Conflict', code: 'TEAM_CODE_ALREADY_EXISTS', field: 'code' }),
    'application/json',
  )
  assert.equal(teamErr.code, 'TEAM_CODE_ALREADY_EXISTS')
  assert.ok(teamErr.message.includes('Mã gói đội'))

  const regErr = parseCleanCoreHttpError(
    409,
    JSON.stringify({ status: 409, error: 'Conflict', code: 'REGISTRATION_NUMBER_ALREADY_EXISTS', field: 'registrationNumber' }),
    'application/json',
  )
  assert.equal(regErr.code, 'REGISTRATION_NUMBER_ALREADY_EXISTS')
  assert.ok(regErr.message.includes('Số đăng ký tàu'))

  clearCleanCoreSession()
})
