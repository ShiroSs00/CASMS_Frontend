import test from 'node:test'
import assert from 'node:assert/strict'
import { validateCleanCoreRelativePath } from '../src/shared/api/clean-core-client.ts'
import { clearCleanCoreSession, setCleanCoreAccessToken } from '../src/shared/api/clean-core-session.ts'
import {
  cancelShipMaintenanceBlock,
  createShipMaintenanceBlock,
  getShipModelBinding,
  listShipsAvailability,
  patchCabinType,
  patchShipCabin,
} from '../src/features/fleet-clean-core/fleet-api.ts'
import { getOfferingShoreTerms } from '../src/features/catalog-clean-core/catalog-api.ts'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import {
  addCruiseOffering,
  commitItineraryMutation,
  createCruise,
  evaluateCruiseEconomics,
  formatBreakEvenStatusLabel,
  formatCountryLabel,
  formatDurationVi,
  formatRelativeOffsetVi,
  formatSlackVi,
  formatUnavailabilityReason,
  formatVnDateTime,
  listStopEligibleActivities,
  patchCruisePackage,
  previewInsertStop,
  previewTemplateMaterialize,
  transitionCruiseLifecycle,
} from '../src/features/planning-clean-core/planning-api.ts'
import { CLEAN_CORE_ROLE_HOME } from '../src/shared/api/clean-core-roles.ts'

const ID_1 = '11111111-1111-4111-8111-111111111111'
const ID_2 = '22222222-2222-4222-8222-222222222222'
const ID_3 = '33333333-3333-4333-8333-333333333333'

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

test('P03-01: V26/V28 Fleet delta (availability, model-binding, maintenance, cabin PATCH, shore-terms GET)', async () => {
  setCleanCoreAccessToken('tok-p03-delta')

  const avail = await listShipsAvailability({
    departureAt: '2026-07-01T08:00:00Z',
    returnAt: '2026-07-03T17:00:00Z',
    fetchImpl: async url => {
      assert.ok(String(url).includes('/ships/availability?'))
      return jsonResponse([{
        shipId: ID_1, shipCode: 'OV-HL-01', shipName: 'OceVie Hạ Long 01', shipStatus: 'ACTIVE',
        modelVersionId: ID_2, available: true, unavailabilityReasons: [],
        modelDesignCapacity: 60, shipOperatingCapacity: 56, availableCabinCapacity: 40, feasibleGuestUpperBound: 40,
        cabinBreakdown: [{ cabinTypeId: ID_3, cabinTypeCode: 'DELUXE', cabinTypeName: 'Deluxe', minOccupancy: 1, maxOccupancy: 2, totalCabins: 20, availableCabins: 18, unavailableCabins: 2, availableCapacity: 36 }],
        areaSummary: { totalAreas: 4, activeAreas: 4, maintenanceBlockedAreas: 0, totalAreaOperatingCapacity: 120 },
      }])
    },
  })
  assert.equal(avail[0].feasibleGuestUpperBound, 40)
  assert.equal(avail[0].cabinBreakdown[0].unavailableCabins, 2)

  const binding = await getShipModelBinding({
    shipId: ID_1,
    fetchImpl: async () => jsonResponse({
      shipId: ID_1, shipCode: 'OV-HL-01', modelId: ID_2, modelCode: 'OV-35M', modelVersionId: ID_3,
      version: 1, binaryAssetAvailable: false, assetUrl: null, coordinateSystem: 'RIGHT_HANDED_Y_UP',
      coordinateUnit: 'METER', modelUnitsPerMeter: 1,
      mappingCompleteness: { deckCount: 2, areaCount: 2, modelCabinCount: 10, boundPhysicalCabinCount: 8, totalPhysicalCabinCount: 10, sceneNodeCount: null, binaryAssetAvailable: false },
      decks: [], areas: [], cabins: [],
    }),
  })
  assert.equal(binding.mappingCompleteness.boundPhysicalCabinCount, 8)

  const block = await createShipMaintenanceBlock({
    shipId: ID_1, scopeType: 'SHIP', startsAt: '2026-08-01T00:00:00Z', endsAt: '2026-08-03T00:00:00Z', reason: 'Bảo dưỡng máy',
    fetchImpl: async (_url, init) => {
      assert.equal(init?.method, 'POST')
      return jsonResponse({ id: ID_3, shipId: ID_1, scopeType: 'SHIP', shipCabinId: null, shipAreaId: null, startsAt: '2026-08-01T00:00:00Z', endsAt: '2026-08-03T00:00:00Z', reason: 'Bảo dưỡng máy', status: 'SCHEDULED', revision: 1 }, 201)
    },
  })
  assert.equal(block.status, 'SCHEDULED')

  const cancelled = await cancelShipMaintenanceBlock({
    shipId: ID_1, blockId: ID_3,
    fetchImpl: async () => jsonResponse({ ...block, status: 'CANCELLED', revision: 2 }),
  })
  assert.equal(cancelled.status, 'CANCELLED')

  const patchedCt = await patchCabinType({
    cabinTypeId: ID_3, name: 'Deluxe Mới', status: 'ACTIVE', revision: 1,
    fetchImpl: async () => jsonResponse({ id: ID_3, code: 'DELUXE', name: 'Deluxe Mới', minOccupancy: 1, maxOccupancy: 2, status: 'ACTIVE', revision: 2 }),
  })
  assert.equal(patchedCt.name, 'Deluxe Mới')

  const patchedCabin = await patchShipCabin({
    shipId: ID_1, cabinId: ID_2, cabinTypeId: ID_3, status: 'MAINTENANCE', modelCabinCode: 'D1-101', revision: 1,
    fetchImpl: async () => jsonResponse({ id: ID_2, shipId: ID_1, modelVersionId: ID_3, deckCode: 'D1', cabinTypeId: ID_3, cabinTypeCode: 'DELUXE', code: 'D1-101', modelCabinCode: 'D1-101', minOccupancy: 1, maxOccupancy: 2, status: 'MAINTENANCE', revision: 2, affectedDraftCruiseIds: [ID_1] }),
  })
  assert.deepEqual(patchedCabin.affectedDraftCruiseIds, [ID_1])

  const terms = await getOfferingShoreTerms({
    offeringId: ID_2,
    fetchImpl: async () => jsonResponse({ id: ID_3, offeringId: ID_2, durationBasis: 'TOTAL_INCLUSIVE', totalDurationMinutes: 145, tourBufferMinutes: 15, availabilityWindows: [], tripSpecificConfirmed: true }),
  })
  assert.equal(terms.totalDurationMinutes, 145)
  clearCleanCoreSession()
})

test('P03-02..07: Allowlist rejects /itinerary/commit typo, template pin, PUT itinerary, CF-09, If-Match, economics & lifecycle', async () => {
  assert.equal(CLEAN_CORE_ROLE_HOME.CRUISE_MANAGER, '/cm/cruises')
  assert.throws(() => validateCleanCoreRelativePath(`/cruises/${ID_1}/itinerary/commit`), /UNAPPROVED_CLEAN_CORE_PATH|chưa được đăng ký/i)
  assert.equal(validateCleanCoreRelativePath(`/cruises/${ID_1}/itinerary`), `/cruises/${ID_1}/itinerary`)

  setCleanCoreAccessToken('tok-p03-plan')

  // Materialize preview -> computedReturnAt -> createCruise pins BOTH templateId & templateVersionId
  const preview = await previewTemplateMaterialize({
    templateId: ID_1, templateVersionId: ID_2, shipId: ID_3, departureAt: '2026-07-01T08:00:00Z', scopeCountry: 'VN',
    fetchImpl: async () => jsonResponse({
      templateId: ID_1, templateVersionId: ID_2, shipId: ID_3,
      departureAt: '2026-07-01T08:00:00Z', computedReturnAt: '2026-07-03T17:00:00Z',
      durationDays: 3, durationNights: 2, overallStatus: 'FEASIBLE', stops: [], legs: [], issues: [],
    }),
  })
  assert.equal(preview.computedReturnAt, '2026-07-03T17:00:00Z')

  let createBody = null
  const created = await createCruise({
    code: 'OV-2026-01', title: 'Hành trình Vịnh Hạ Long 3N2Đ', shipId: ID_3,
    templateId: ID_1, templateVersionId: ID_2,
    departureAt: preview.departureAt, returnAt: preview.computedReturnAt,
    saleOpenAt: '2026-06-01T00:00:00Z', saleCloseAt: '2026-06-30T00:00:00Z',
    scopeCountry: 'VN', maxPassengers: 40,
    fetchImpl: async (_url, init) => {
      createBody = JSON.parse(String(init?.body))
      return jsonResponse({
        id: ID_1, code: 'OV-2026-01', title: 'Hành trình Vịnh Hạ Long 3N2Đ', shipId: ID_3,
        templateId: ID_1, templateVersionId: ID_2, departureAt: preview.departureAt, returnAt: preview.computedReturnAt,
        saleOpenAt: '2026-06-01T00:00:00Z', saleCloseAt: '2026-06-30T00:00:00Z', scopeCountry: 'VN',
        maxPassengers: 40, effectiveMaxPassengers: 40, status: 'DRAFT', saleControl: 'NOT_OPEN', saleState: 'NOT_YET_OPEN',
        publicDisplayEligible: false, sellable: false, transactionReady: false, departureReady: false, revision: 1,
        cabinTypes: [], ports: [], teams: [], packages: [], blockers: [],
      }, 201)
    },
  })
  assert.equal(createBody.templateId, ID_1)
  assert.equal(createBody.templateVersionId, ID_2)
  assert.equal(createBody.returnAt, '2026-07-03T17:00:00Z')
  assert.equal(created.status, 'DRAFT')

  // PUT /cruises/{id}/itinerary (canonical commit, not /commit)
  await commitItineraryMutation({
    cruiseId: ID_1,
    body: { revision: 1, newDepartureAt: preview.departureAt, newReturnAt: preview.computedReturnAt, stops: [], legs: [], removeOfferingWindowIds: [ID_3] },
    fetchImpl: async (url, init) => {
      assert.equal(init?.method, 'PUT')
      assert.ok(String(url).endsWith(`/cruises/${ID_1}/itinerary`))
      return jsonResponse({ cruiseId: ID_1, revision: 2, overallStatus: 'FEASIBLE', stops: [], legs: [], issues: [] })
    },
  })

  // Tour discovery + CF-09 SCHEDULED_WINDOWS + If-Match header
  const eligible = await listStopEligibleActivities({
    cruiseId: ID_1, stopId: ID_2, requestedHeadcount: 20,
    fetchImpl: async () => jsonResponse({
      cruiseId: ID_1, stopId: ID_2, portId: ID_3, portStayMinutes: 210, shoreAvailableMinutes: 165,
      earliestDisembarkAt: '2026-07-02T03:45:00Z', allAboardDeadlineAt: '2026-07-02T06:30:00Z',
      activities: [{
        offeringId: ID_1, offeringCode: 'KAYAK', offeringName: 'Chèo Kayak', supplierId: ID_2,
        placementId: ID_3, destinationId: ID_2, destinationPortId: ID_3, candidateRateId: ID_2,
        status: 'FEASIBLE', requiredTourMinutes: 145, slackMinutes: 20, confirmedCapacity: 24, issues: [],
      }],
    }),
  })
  assert.equal(eligible.activities[0].candidateRateId, ID_2)

  await addCruiseOffering({
    cruiseId: ID_1, offeringId: ID_1, placementId: ID_3, rateId: ID_2, coverageMode: 'SCHEDULED_WINDOWS', revision: 2,
    fetchImpl: async (_url, init) => {
      assert.equal(init?.headers?.['If-Match'], '"2"')
      const body = JSON.parse(String(init?.body))
      assert.equal(body.coverageMode, 'SCHEDULED_WINDOWS')
      return jsonResponse({ id: ID_3, offeringId: ID_1, placementId: ID_3, sourceKind: 'COMMERCIAL', offeringName: 'Chèo Kayak', pricePerPassengerVnd: 800000, commissionRate: 0.12, coverageMode: 'SCHEDULED_WINDOWS', frozen: false }, 201)
    },
  })

  // Package PATCH sends BOTH aggregate If-Match & package revision
  await patchCruisePackage({
    cruiseId: ID_1, packageId: ID_2, name: 'Gói Nghỉ Dưỡng Cao Cấp', cruiseOfferingIds: [ID_3],
    packageRevision: 1, cruiseRevision: 3,
    fetchImpl: async (_url, init) => {
      assert.equal(init?.headers?.['If-Match'], '"3"')
      const body = JSON.parse(String(init?.body))
      assert.equal(body.revision, 1)
      return jsonResponse({ id: ID_2, code: 'PKG-VIP', name: 'Gói Nghỉ Dưỡng Cao Cấp', unitPriceVnd: 800000, commissionUnitVnd: 95000, supplierPayableUnitVnd: 705000, status: 'ACTIVE', frozen: false, revision: 2, cruiseOfferingIds: [ID_3] })
    },
  })

  // Economics report
  const econ = await evaluateCruiseEconomics({
    cruiseId: ID_1, targetProfitVnd: 10000000,
    fetchImpl: async () => jsonResponse({
      cruiseId: ID_1, effectiveMaxPassengers: 40, managementCostVnd: 30000000, operationCostVnd: 20000000, totalCostVnd: 50000000,
      actualRevenueVnd: null, actualCostVnd: null, actualProfitVnd: null,
      statedScenario: { label: 'Kịch bản đã chọn', occupancyPercent: 100, passengers: 40, feasible: true, roomAllocationByType: {}, packageAllocation: {}, projectedRoomRevenueVnd: 60000000, projectedGrossPackageVnd: 32000000, projectedCommissionVnd: 3800000, projectedSupplierPayableVnd: 28200000, projectedCompanyRevenueVnd: 63800000, totalCostVnd: 50000000, projectedProfitVnd: 13800000, infeasibilityReason: null },
      occupancyScenarios: [], statedMixBreakEven: { basis: 'STATED_MIX', targetProfitVnd: 10000000, feasibilityStatus: 'ACHIEVABLE', minimumPassengers: 34, roomAllocationByType: {}, packageAllocation: {} },
      optimisticBreakEven: { basis: 'OPTIMISTIC', targetProfitVnd: 10000000, feasibilityStatus: 'ACHIEVABLE', minimumPassengers: 30, roomAllocationByType: {}, packageAllocation: {} },
      blockers: [],
    }),
  })
  assert.equal(econ.statedScenario?.projectedProfitVnd, 13800000)

  // Lifecycle submit -> reject -> approve -> sale/open
  const approved = await transitionCruiseLifecycle({
    cruiseId: ID_1, action: 'approve', revision: 4,
    fetchImpl: async () => jsonResponse({ ...created, status: 'APPROVED', saleControl: 'NOT_OPEN', saleState: 'NOT_YET_OPEN', revision: 5 }),
  })
  assert.equal(approved.status, 'APPROVED')
  assert.equal(approved.saleControl, 'NOT_OPEN')
  clearCleanCoreSession()
})

test('P03 UX Refinement: UXF-01..12 formatters, CF-02 copy, insert-stop preview, stale discovery stopId & 409 revision conflict', async () => {
  // UXF-12 shared Vietnamese formatters (dd/MM/yyyy 24h, natural hours/minutes, no raw enums)
  assert.equal(formatVnDateTime('2027-01-15T01:00:00Z'), '15/01/2027 08:00')
  assert.equal(formatDurationVi(165), '2 giờ 45 phút')
  assert.equal(formatSlackVi(-160), 'Thiếu 2 giờ 40 phút')
  assert.equal(formatSlackVi(30), 'Dư 30 phút')
  assert.equal(formatSlackVi(0), 'Vừa đủ (0 phút)')
  assert.equal(formatRelativeOffsetVi(1680), 'Ngày 2 · +04:00 (1.680 phút)')
  assert.equal(formatCountryLabel('VN'), 'Việt Nam')
  assert.equal(formatBreakEvenStatusLabel('ACHIEVABLE'), 'Khả thi đạt mục tiêu')
  assert.match(formatUnavailabilityReason('SHIP_MAINTENANCE_OVERLAP'), /bảo trì/i)

  // UXF-02: CF-02 copy check in SupplierPortalPage.tsx (no outdated "tự tổ chức và bán tour")
  const here = dirname(fileURLToPath(import.meta.url))
  const supplierSrc = readFileSync(resolve(here, '../src/features/catalog-clean-core/SupplierPortalPage.tsx'), 'utf8')
  assert.ok(!supplierSrc.includes('tự tổ chức và bán tour'), 'Outdated SR-DEC-03 direct-sale copy must be removed per CF-02')
  assert.ok(supplierSrc.includes('CASMS hỗ trợ bán tour trong gói'), 'CF-02 updated tour copy must be present')

  // UXF-01: Out-of-order / mismatched stopId discovery response is accurately decoded with its stopId so UI rejects stale context
  setCleanCoreAccessToken('tok-p03-uxf')
  const stop1Res = await listStopEligibleActivities({
    cruiseId: ID_1,
    stopId: ID_2,
    fetchImpl: async url => {
      assert.ok(String(url).includes(`/stops/${ID_2}/eligible-activities`))
      return jsonResponse({
        cruiseId: ID_1, stopId: ID_2, portId: ID_3, portStayMinutes: 30, shoreAvailableMinutes: 15,
        earliestDisembarkAt: '2027-01-15T01:00:00Z', allAboardDeadlineAt: '2027-01-15T01:15:00Z', activities: [],
      })
    },
  })
  assert.equal(stop1Res.stopId, ID_2)
  assert.equal(stop1Res.shoreAvailableMinutes, 15)

  // UXF-11: Insert-stop preview decodes both KEEP and SHIFT options cleanly
  const ins = await previewInsertStop({
    cruiseId: ID_1, revision: 3, afterStopId: ID_2, beforeStopId: ID_3, candidatePortId: ID_1, requestedStayMinutes: 180,
    fetchImpl: async () => jsonResponse({
      cruiseId: ID_1, revision: 3, afterStopId: ID_2, beforeStopId: ID_3, candidatePortId: ID_1,
      options: [
        { mode: 'KEEP_DOWNSTREAM_SCHEDULE', feasible: false, maxStayMinutes: 20, requestedStayMinutes: 180, remainingSlackMinutes: -160, downstreamShiftMinutes: 0, issues: [] },
        { mode: 'SHIFT_DOWNSTREAM_SCHEDULE', feasible: true, maxStayMinutes: 180, requestedStayMinutes: 180, remainingSlackMinutes: 30, downstreamShiftMinutes: 180, shiftedCruiseReturnAt: '2027-01-17T13:00:00Z', issues: [] },
      ],
    }),
  })
  assert.equal(ins.options.length, 2)
  assert.equal(ins.options[0].remainingSlackMinutes, -160)
  assert.equal(ins.options[1].feasible, true)

  // Revision conflict (409) on stale submit
  await assert.rejects(
    () => transitionCruiseLifecycle({
      cruiseId: ID_1, action: 'submit', revision: 1,
      fetchImpl: async () => jsonResponse({ status: 409, error: 'Conflict', code: 'STALE_REVISION', message: 'Revision mismatch' }, 409),
    }),
    err => err && err.status === 409,
  )

  // TASK 01: Tour capacity integrity — canonical stop endpoint with requestedHeadcount=40 returns CAPACITY_EXCEEDED blocker; 24 returns FEASIBLE
  const capBlocked = await listStopEligibleActivities({
    cruiseId: ID_1,
    stopId: ID_2,
    proposedStartAt: '2027-01-16T01:30:00Z',
    requestedHeadcount: 40,
    fetchImpl: async url => {
      const s = String(url)
      assert.ok(s.includes(`/cruises/${ID_1}/stops/${ID_2}/eligible-activities`))
      assert.ok(s.includes('requestedHeadcount=40'))
      assert.ok(s.includes('proposedStartAt='))
      return jsonResponse({
        cruiseId: ID_1, stopId: ID_2, portId: ID_3, portStayMinutes: 1740, shoreAvailableMinutes: 1695,
        earliestDisembarkAt: '2027-01-15T04:15:00Z', allAboardDeadlineAt: '2027-01-16T08:30:00Z',
        activities: [{
          offeringId: ID_3, offeringCode: 'KAYAK-DAY2', offeringName: 'Kayak', supplierId: ID_1,
          placementId: ID_2, candidateRateId: ID_3, status: 'BLOCKED', confirmedCapacity: 24,
          issues: [{ code: 'CAPACITY_EXCEEDED', severity: 'BLOCKER', message: 'Số khách yêu cầu (40) vượt quá sức chứa xác nhận (24 khách).' }],
        }],
      })
    },
  })
  assert.equal(capBlocked.activities[0].status, 'BLOCKED')
  assert.equal(capBlocked.activities[0].issues[0].code, 'CAPACITY_EXCEEDED')

  const capOk = await listStopEligibleActivities({
    cruiseId: ID_1,
    stopId: ID_2,
    requestedHeadcount: 24,
    fetchImpl: async url => {
      assert.ok(String(url).includes('requestedHeadcount=24'))
      return jsonResponse({
        cruiseId: ID_1, stopId: ID_2, portId: ID_3, portStayMinutes: 1740, shoreAvailableMinutes: 1695,
        earliestDisembarkAt: '2027-01-15T04:15:00Z', allAboardDeadlineAt: '2027-01-16T08:30:00Z',
        activities: [{
          offeringId: ID_3, offeringCode: 'KAYAK-DAY2', offeringName: 'Kayak', supplierId: ID_1,
          placementId: ID_2, candidateRateId: ID_3, status: 'FEASIBLE', confirmedCapacity: 24, issues: [],
        }],
      })
    },
  })
  assert.equal(capOk.activities[0].status, 'FEASIBLE')
  clearCleanCoreSession()
})
