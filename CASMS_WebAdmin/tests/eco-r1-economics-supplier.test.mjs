import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  checkAssumption,
  checkForecast,
  decodeCruiseInventorySummary,
} from '../src/features/cruises/api/crm-v3-api.ts'
import {
  compareCanonicalAssumptions,
  computeRoomMixCapacity,
  deriveAvgOccupancy,
  evaluatePackageAssumption,
  formatEconomicsBlocker,
  formatPackagePriceBasis,
  isEconomicsBlockerCode,
  maxCapacityForPlannedRooms,
  normalizeSavedRoomsMap,
  validateMinimumOperationalPassengers,
  validateRoomMixDraft,
} from '../src/features/cruises/model/crm-v3-economics.ts'
import { operationsConditionTarget } from '../src/features/cruises/model/operations-workflow.ts'
import { planConditionMessage } from '../src/features/cruises/model/plan-condition-copy.ts'
import { readinessMessage } from '../src/features/cruises/model/readiness-copy.ts'
import { buildSupplierListQuery } from '../src/features/suppliers/api/supplier-api.ts'
import {
  buildScopedInternalSupplierRows,
  parseSupplierDirectoryScope,
  reconcileSupplierDeleteProbe,
} from '../src/features/suppliers/operations/model/supplier-directory.ts'

const __dirname = dirname(fileURLToPath(import.meta.url))
const CRUISE_ID = '11111111-1111-4111-8111-111111111111'
const SHIP_ID = '22222222-2222-4222-8222-222222222222'

test('ECO-R1.1: api-permissions.json grants inventory-summary to preparation roles without CABIN_READ', () => {
  const raw = readFileSync(resolve(__dirname, '../src/shared/auth/api-permissions.json'), 'utf8')
  const entries = JSON.parse(raw)
  const entry = entries.find(item => item.method === 'GET' && item.path === '/cruise/{cruiseId}/inventory-summary')
  assert.ok(entry, 'inventory-summary permission entry must exist')
  assert.equal(entry.mode, 'ANY')
  assert.ok(entry.permissions.includes('CRUISE_READ'))
  assert.ok(entry.permissions.includes('BOOKING_READ'))
  assert.ok(entry.permissions.includes('CRUISE_PREPARATION_SUBMIT'))
  assert.ok(entry.permissions.includes('CRUISE_PREPARATION_CONFIRM'))
  assert.ok(!entry.permissions.includes('CABIN_READ'))
})

test('ECO-R1.1: decodeCruiseInventorySummary validates canonical additive limits and rejects mismatches', () => {
  const validPayload = {
    cruiseId: CRUISE_ID,
    cruiseCode: 'CR-ECO-01',
    shipId: SHIP_ID,
    shipName: 'MV OceVie',
    physicalCapacity: 640,
    totalCabins: 350,
    operationalCabins: 350,
    blockedCabins: 0,
    cabinTypeInventory: [
      {
        cabinType: 'BALCONY',
        totalCabins: 15,
        operationalCabins: 15,
        totalCapacity: 20,
        availableSingleCabins: 10,
        availableDoubleCabins: 5,
        maxForecastRooms: 15,
        maxForecastPassengers: 20,
      },
    ],
  }
  const decoded = decodeCruiseInventorySummary(validPayload, CRUISE_ID, SHIP_ID)
  assert.equal(decoded.cruiseId, CRUISE_ID)
  assert.equal(decoded.hasForecastLimits, true)
  assert.equal(decoded.cabinTypeInventory[0].availableSingleCabins, 10)
  assert.equal(decoded.cabinTypeInventory[0].availableDoubleCabins, 5)
  assert.equal(decoded.cabinTypeInventory[0].maxForecastRooms, 15)
  assert.equal(decoded.cabinTypeInventory[0].maxForecastPassengers, 20)

  // Missing additive fields stay null (distinct from explicit 0)
  const legacyPayload = {
    ...validPayload,
    cabinTypeInventory: [{ cabinType: 'BALCONY', totalCabins: 15, operationalCabins: 15, totalCapacity: 30 }],
  }
  const legacyDecoded = decodeCruiseInventorySummary(legacyPayload, CRUISE_ID, SHIP_ID)
  assert.equal(legacyDecoded.hasForecastLimits, false)
  assert.equal(legacyDecoded.cabinTypeInventory[0].availableSingleCabins, null)
  assert.equal(legacyDecoded.cabinTypeInventory[0].maxForecastRooms, null)

  // Wrong cruiseId
  assert.throws(() => decodeCruiseInventorySummary({ ...validPayload, cruiseId: 'other' }, CRUISE_ID, SHIP_ID))
  // Wrong shipId
  assert.throws(() => decodeCruiseInventorySummary({ ...validPayload, shipId: 'other' }, CRUISE_ID, SHIP_ID))
  // Duplicate cabinType
  assert.throws(() => decodeCruiseInventorySummary({
    ...validPayload,
    cabinTypeInventory: [validPayload.cabinTypeInventory[0], validPayload.cabinTypeInventory[0]],
  }, CRUISE_ID, SHIP_ID))
  // maxForecastRooms !== single + double
  assert.throws(() => decodeCruiseInventorySummary({
    ...validPayload,
    cabinTypeInventory: [{ ...validPayload.cabinTypeInventory[0], maxForecastRooms: 14 }],
  }, CRUISE_ID, SHIP_ID))
  // maxForecastPassengers !== single + 2*double
  assert.throws(() => decodeCruiseInventorySummary({
    ...validPayload,
    cabinTypeInventory: [{ ...validPayload.cabinTypeInventory[0], maxForecastPassengers: 21 }],
  }, CRUISE_ID, SHIP_ID))
})

test('ECO-R1.2: mixed single/double room capacity formula and HALF_UP derived occupancy', () => {
  // Mixed 10 single + 5 double
  assert.equal(maxCapacityForPlannedRooms(5, 5), 10)
  assert.equal(maxCapacityForPlannedRooms(8, 5), 13)
  assert.equal(maxCapacityForPlannedRooms(15, 5), 20)
  // All double (0 single + 10 double)
  assert.equal(maxCapacityForPlannedRooms(7, 10), 14)
  // All single (10 single + 0 double)
  assert.equal(maxCapacityForPlannedRooms(7, 0), 7)
  // Zero / negative
  assert.equal(maxCapacityForPlannedRooms(0, 5), 0)

  // HALF_UP 2 decimals
  assert.equal(deriveAvgOccupancy(600, 350), '1.71')
  assert.equal(deriveAvgOccupancy(3, 2), '1.50')
  assert.equal(deriveAvgOccupancy(1, 3), '0.33')
  assert.equal(deriveAvgOccupancy(2, 3), '0.67')
  assert.equal(deriveAvgOccupancy(5, 4), '1.25')
  assert.equal(deriveAvgOccupancy(100, 0), null)

  const summary = computeRoomMixCapacity(
    [
      {
        cabinType: 'BALCONY',
        proposal: null,
        inventory: {
          cabinType: 'BALCONY',
          physicalCount: 15,
          sellableCount: 15,
          maxCapacityPerRoom: 2,
          totalPhysicalCapacity: 20,
          availableSingleCabins: 10,
          availableDoubleCabins: 5,
          maxForecastRooms: 15,
          maxForecastPassengers: 20,
          hasForecastLimits: true,
        },
      },
    ],
    { BALCONY: 8 },
    12,
  )
  assert.equal(summary.totalRooms, 8)
  assert.equal(summary.totalRoomCap, 13)
  assert.equal(summary.hasAllLimits, true)
  assert.equal(summary.derivedOccupancy, '1.50')
})

test('ECO-R1.3: checkAssumption & package assumption validation (Cases A–E)', () => {
  const pkgA = { packageId: 'p1', packageCode: 'PKG-DINING', packageName: 'Ẩm thực', netPriceVnd: '1000000', status: 'ACTIVE' }
  const pkgB = { packageId: 'p2', packageCode: 'PKG-SPA', packageName: 'Thư giãn', netPriceVnd: '800000', status: 'ACTIVE' }

  const decoded = checkAssumption({
    revision: 3,
    minimumOperationalPassengers: 350,
    forecastNetFareVnd: null,
    forecastAncillaryNetVnd: '400000',
    assumptionNote: 'Căn cứ Q4',
    forecastRoomsByType: { BALCONY: 200, SUITE: 150 },
    forecastPackageCount: 300,
    forecastPackageNetVnd: null,
    forecastAvgOccupancy: null,
    derivedAvgOccupancy: '1.71',
    suggestedPackageCount: 300,
    packageOptions: [pkgA],
    blockers: [],
  })
  assert.equal(decoded.derivedAvgOccupancy, '1.71')
  assert.equal(decoded.suggestedPackageCount, 300)
  assert.equal(decoded.packageOptions.length, 1)

  // Case A: explicit 0 packages, empty net -> valid
  const caseA = evaluatePackageAssumption({ rawPkgCount: '0', rawPkgNet: '', packageOptions: [pkgA, pkgB], expectedPassengers: 600 })
  assert.equal(caseA.packageCountError, undefined)
  assert.equal(caseA.packageNetError, undefined)

  // Case B: single priced option, empty net -> valid (auto single-bundle price)
  const caseB = evaluatePackageAssumption({ rawPkgCount: '250', rawPkgNet: '', packageOptions: [pkgA], expectedPassengers: 600 })
  assert.equal(caseB.packageCountError, undefined)
  assert.equal(caseB.packageNetError, undefined)

  // Case C: multiple priced options, empty net -> invalid (never average)
  const caseC = evaluatePackageAssumption({ rawPkgCount: '250', rawPkgNet: '', packageOptions: [pkgA, pkgB], expectedPassengers: 600 })
  assert.ok(caseC.packageNetError && caseC.packageNetError.includes('không tự lấy trung bình'))

  // Case D: zero priced options, empty net -> invalid
  const caseD = evaluatePackageAssumption({ rawPkgCount: '250', rawPkgNet: '', packageOptions: [], expectedPassengers: 600 })
  assert.ok(caseD.packageNetError)

  // Case E (HF02-A Case 1): explicit count = 0 with previous positive net -> ALLOWED and normalizes net to "0"
  const caseZeroWithPrevNet = evaluatePackageAssumption({ rawPkgCount: '0', rawPkgNet: '1000000', packageOptions: [pkgA], expectedPassengers: 600, totalPlannedRooms: 350 })
  assert.equal(caseZeroWithPrevNet.packageCountError, undefined)
  assert.equal(caseZeroWithPrevNet.packageNetError, undefined)
  assert.equal(caseZeroWithPrevNet.normalizedZeroNet, true)
  assert.equal(caseZeroWithPrevNet.predictedEffectiveNetVnd, '0')

  // Case 2: null count + valid room mix + positive net -> allowed (auto count = totalPlannedRooms)
  const caseNullCountPositiveNet = evaluatePackageAssumption({ rawPkgCount: '', rawPkgNet: '900000', packageOptions: [pkgA, pkgB], expectedPassengers: 600, totalPlannedRooms: 350 })
  assert.equal(caseNullCountPositiveNet.packageCountError, undefined)
  assert.equal(caseNullCountPositiveNet.packageNetError, undefined)
  assert.equal(caseNullCountPositiveNet.autoCountDefaultApplied, true)
  assert.equal(caseNullCountPositiveNet.predictedEffectiveCount, 350)

  // Case 3: null count + valid room mix + 1 priced bundle -> allowed (auto count & auto price)
  const caseNullCountOneBundle = evaluatePackageAssumption({ rawPkgCount: '', rawPkgNet: '', packageOptions: [pkgA], expectedPassengers: 600, totalPlannedRooms: 350 })
  assert.equal(caseNullCountOneBundle.packageCountError, undefined)
  assert.equal(caseNullCountOneBundle.packageNetError, undefined)
  assert.equal(caseNullCountOneBundle.autoCountDefaultApplied, true)
  assert.equal(caseNullCountOneBundle.autoPriceApplied, true)

  // Case 4: positive count + net = 0 + 1 priced bundle -> allowed (auto single bundle price)
  const caseZeroNetOneBundle = evaluatePackageAssumption({ rawPkgCount: '250', rawPkgNet: '0', packageOptions: [pkgA], expectedPassengers: 600, totalPlannedRooms: 350 })
  assert.equal(caseZeroNetOneBundle.packageCountError, undefined)
  assert.equal(caseZeroNetOneBundle.packageNetError, undefined)
  assert.equal(caseZeroNetOneBundle.autoPriceApplied, true)

  // Duplicate packageId in checkAssumption rejected (HF02-C)
  assert.throws(() => checkAssumption({
    revision: 3,
    minimumOperationalPassengers: 350,
    forecastNetFareVnd: null,
    forecastAncillaryNetVnd: '400000',
    assumptionNote: 'Căn cứ Q4',
    forecastRoomsByType: { BALCONY: 200 },
    forecastPackageCount: 100,
    forecastPackageNetVnd: null,
    forecastAvgOccupancy: null,
    derivedAvgOccupancy: '1.71',
    suggestedPackageCount: 200,
    packageOptions: [pkgA, pkgA],
    blockers: [],
  }))

  // Count > expectedPassengers -> invalid
  const exceed = evaluatePackageAssumption({ rawPkgCount: '650', rawPkgNet: '1000000', packageOptions: [pkgA], expectedPassengers: 600 })
  assert.ok(exceed.packageCountError)
})

test('ECO-HF01: complete room-mix constraints, minimum operational passengers and cabin-type normalization', () => {
  const rowBalcony = {
    cabinType: 'BALCONY',
    proposal: null,
    inventory: {
      cabinType: 'BALCONY',
      physicalCount: 400,
      sellableCount: 400,
      maxCapacityPerRoom: 2,
      totalPhysicalCapacity: null,
      operationalSlotCapacity: 800,
      availableSingleCabins: 0,
      availableDoubleCabins: 400,
      maxForecastRooms: 400,
      maxForecastPassengers: 800,
      hasForecastLimits: true,
    },
  }

  // HF-E01: 300 pax and 350 rooms blocked
  const exceedsPax = validateRoomMixDraft({
    rows: [rowBalcony],
    values: { 'room:BALCONY': '350' },
    expectedPassengers: 300,
    inventoryComplete: true,
  })
  assert.equal(exceedsPax.exceedsPassengers, true)
  assert.ok(exceedsPax.summaryErrors.some(msg => msg.includes('không được lớn hơn số khách dự kiến')))

  // HF-E02 & HF-E03: null or 0 expectedPassengers with nonempty room mix blocked
  const nullPax = validateRoomMixDraft({ rows: [rowBalcony], values: { 'room:BALCONY': '10' }, expectedPassengers: null, inventoryComplete: true })
  assert.equal(nullPax.missingExpectedPassengers, true)
  const zeroPax = validateRoomMixDraft({ rows: [rowBalcony], values: { 'room:BALCONY': '10' }, expectedPassengers: 0, inventoryComplete: true })
  assert.equal(zeroPax.missingExpectedPassengers, true)

  // HF-E04 & HF-E05: minOperationalPassengers = 0 rejected, positive accepted, empty accepted
  assert.ok(validateMinimumOperationalPassengers('0'))
  assert.ok(validateMinimumOperationalPassengers('-5'))
  assert.ok(validateMinimumOperationalPassengers('10.5'))
  assert.equal(validateMinimumOperationalPassengers('350'), null)
  assert.equal(validateMinimumOperationalPassengers(''), null)

  // HF-E06: empty / all-zero draft permitted
  const emptyDraft = validateRoomMixDraft({ rows: [rowBalcony], values: { 'room:BALCONY': '0' }, expectedPassengers: null, inventoryComplete: true })
  assert.equal(emptyDraft.summaryErrors.length, 0)
  assert.equal(Object.keys(emptyDraft.fieldErrors).length, 0)

  // HF-E08, HF-E09, HF-E10: lowercase/whitespace preserved, duplicates flagged, unsupported preserved
  const norm = normalizeSavedRoomsMap({ ' balcony ': 100, BALCONY: 50, PENTHOUSE: 5 })
  assert.equal(norm.normalized.BALCONY, 100)
  assert.deepEqual(norm.duplicateKeys, ['BALCONY'])
  assert.equal(norm.unsupportedEntries.length, 1)
  assert.equal(norm.unsupportedEntries[0].normalizedKey, 'PENTHOUSE')
})

test('ECO-HF03, HF04 & HF05: exact BE enums/blockers, canonical readback comparison, and strict shipId/totalSlots decoding', () => {
  // HF-E25: all 5 exact packagePriceBasis values
  assert.equal(formatPackagePriceBasis('CRUISE_BUNDLE'), 'Căn cứ giá gói dịch vụ của chuyến')
  assert.equal(formatPackagePriceBasis('MANUAL_OVERRIDE'), 'Đơn giá dự báo nhập thủ công')
  assert.equal(formatPackagePriceBasis('MULTI_BUNDLE_SELECTION_REQUIRED'), 'Có nhiều gói dịch vụ, cần chọn căn cứ đơn giá')
  assert.equal(formatPackagePriceBasis('MISSING_PRICE'), 'Chưa có căn cứ đơn giá hợp lệ')
  assert.equal(formatPackagePriceBasis('NONE'), 'Không dự kiến doanh thu gói dịch vụ')

  // HF-E26..E29: exact BE blocker codes + scoped + fallback
  assert.ok(formatEconomicsBlocker('FORECAST_CAPACITY_INSUFFICIENT').includes('không đáp ứng số khách dự kiến'))
  assert.ok(formatEconomicsBlocker('FORECAST_MULTI_PACKAGE_PRICE_REQUIRED').includes('không tự lấy trung bình'))
  assert.ok(formatEconomicsBlocker('FORECAST_CABIN_TYPE_INVALID:UNKNOWN').includes('UNKNOWN'))
  assert.ok(formatEconomicsBlocker('FUTURE_BE_CODE_99').includes('FUTURE_BE_CODE_99'))

  // HF04: compareCanonicalAssumptions
  const baseAssumption = checkAssumption({
    revision: 5,
    minimumOperationalPassengers: 350,
    forecastNetFareVnd: null,
    forecastAncillaryNetVnd: '400000',
    assumptionNote: 'Ghi chú',
    forecastRoomsByType: { BALCONY: 200 },
    forecastPackageCount: 200,
    forecastPackageNetVnd: '1000000',
    forecastAvgOccupancy: null,
    derivedAvgOccupancy: '1.50',
    suggestedPackageCount: 200,
    packageOptions: [],
    blockers: [],
  })
  assert.equal(compareCanonicalAssumptions(baseAssumption, { ...baseAssumption }), 'MATCHED')
  assert.equal(compareCanonicalAssumptions(baseAssumption, { ...baseAssumption, revision: 6 }), 'NEWER_CONCURRENT_UPDATE')
  assert.equal(compareCanonicalAssumptions(baseAssumption, { ...baseAssumption, revision: 4 }), 'MISMATCHED')
  assert.equal(compareCanonicalAssumptions(baseAssumption, { ...baseAssumption, forecastPackageCount: 150 }), 'MISMATCHED')

  // HF05-A/B: missing shipId rejected when expectedShipId provided; totalSlots decoded without total*2 fabrication
  assert.throws(() => decodeCruiseInventorySummary({
    cruiseId: CRUISE_ID,
    cruiseCode: 'CR-1',
    shipId: null,
    shipName: null,
    physicalCapacity: 100,
    totalCabins: 50,
    operationalCabins: 50,
    blockedCabins: 0,
    cabinTypeInventory: [],
  }, CRUISE_ID, SHIP_ID))

  const slotsOnly = decodeCruiseInventorySummary({
    cruiseId: CRUISE_ID,
    cruiseCode: 'CR-1',
    shipId: SHIP_ID,
    shipName: 'MV OceVie',
    physicalCapacity: 100,
    totalCabins: 50,
    operationalCabins: 45,
    blockedCabins: 5,
    cabinTypeInventory: [{ cabinType: 'BALCONY', totalCabins: 50, operationalCabins: 45, totalSlots: 90 }],
  }, CRUISE_ID, SHIP_ID)
  assert.equal(slotsOnly.cabinTypeInventory[0].operationalSlotCapacity, 90)
  assert.equal(slotsOnly.cabinTypeInventory[0].totalPhysicalCapacity, null)
})

test('ECO-R1.4: checkForecast decodes 13 additive fields and allows negative profit/margin/contribution', () => {
  const lossForecast = checkForecast({
    status: 'COMPLETE',
    passengers: 600,
    minimumOperationalPassengers: 350,
    fixedVnd: '2400000000',
    variablePerPassengerVnd: '1000000',
    projectedCostVnd: '3000000000',
    contributionVnd: '-250000',
    breakEvenPassengers: '420',
    requiredAverageNetVnd: '5000000',
    roomRevenueVnd: '2100000000',
    packageRevenueVnd: '300000000',
    ancillaryRevenueVnd: '240000000',
    projectedMenuRevenueVnd: '150000000',
    totalRevenueVnd: '2790000000',
    projectedProfitVnd: '-210000000',
    profitMarginPercent: '-7.53',
    derivedAvgOccupancy: '1.71',
    plannedRoomsTotal: 350,
    plannedRoomMaxCapacity: 640,
    suggestedPackageCount: 300,
    packagePriceBasis: 'CRUISE_BUNDLE',
    breakEvenNote: 'Lợi nhuận dự kiến âm ở quy mô hiện tại.',
    blockers: ['FORECAST_ROOMS_EXCEED_AVAILABLE:BALCONY'],
  })
  assert.equal(lossForecast.projectedProfitVnd, '-210000000')
  assert.equal(lossForecast.profitMarginPercent, '-7.53')
  assert.equal(lossForecast.plannedRoomsTotal, 350)
  assert.equal(lossForecast.plannedRoomMaxCapacity, 640)
  assert.equal(formatPackagePriceBasis(lossForecast.packagePriceBasis), 'Căn cứ giá gói dịch vụ của chuyến')
  assert.ok(formatEconomicsBlocker('FORECAST_ROOMS_EXCEED_AVAILABLE:BALCONY').includes('BALCONY'))
})

test('ECO-R1.5 & ECO-R1.6: economics blocker separation and OPS readiness mapping', () => {
  assert.equal(isEconomicsBlockerCode('FORECAST_ROOM_MIX_INSUFFICIENT_CAPACITY'), true)
  assert.equal(isEconomicsBlockerCode('ECONOMICS_FORECAST_INVALID'), true)
  assert.equal(isEconomicsBlockerCode('WORKFORCE_CREW_SHORTAGE'), false)

  assert.ok(readinessMessage('ECONOMICS_FORECAST_INVALID').includes('Dự báo kinh tế'))
  assert.ok(planConditionMessage('ECONOMICS_FORECAST_INVALID', true)?.includes('Phương án kinh tế'))
  assert.ok(planConditionMessage('ECONOMICS_FORECAST_INVALID', false)?.includes('Yêu cầu chỉnh sửa'))
  assert.equal(operationsConditionTarget('ECONOMICS_FORECAST_INVALID'), 'overview')
})

test('ECO-R1.7: supplier scope query building, internal isolation and identity-specific delete recovery', () => {
  // Default commercial query has no includeInternal
  assert.equal(buildSupplierListQuery(), undefined)
  assert.deepEqual(buildSupplierListQuery({ includeInternal: true, supplierType: 'INTERNAL_SHIP' }), {
    includeInternal: true,
    supplierType: 'INTERNAL_SHIP',
  })

  // Finance-only cannot widen scope beyond COMMERCIAL
  assert.equal(parseSupplierDirectoryScope('INTERNAL_SHIP', false), 'COMMERCIAL')
  assert.equal(parseSupplierDirectoryScope('INTERNAL_SHIP', true), 'INTERNAL_SHIP')

  // Scoped internal rows only include matching type and never claim commercial classification
  const scopedRows = buildScopedInternalSupplierRows(
    [
      {
        id: 'sup-int-1',
        supplierName: 'Tàu Nội Bộ A',
        supplierType: 'INTERNAL_SHIP',
        contactName: null,
        contactEmail: null,
        contactPhone: null,
        status: 'ACTIVE',
        verificationStatus: 'VERIFIED',
        updatedAt: '2026-12-01T00:00:00Z',
        notes: null,
        createdAt: null,
        verifiedAt: null,
        verifiedBy: null,
        verificationNotes: null,
      },
      {
        id: 'sup-sim-1',
        supplierName: 'Mô phỏng B',
        supplierType: 'CASMS_SIMULATION_ONLY',
        contactName: null,
        contactEmail: null,
        contactPhone: null,
        status: 'INACTIVE',
        verificationStatus: 'PENDING',
        updatedAt: '2026-12-01T00:00:00Z',
        notes: null,
        createdAt: null,
        verifiedAt: null,
        verifiedBy: null,
        verificationNotes: null,
      },
    ],
    'INTERNAL_SHIP',
  )
  assert.equal(scopedRows.length, 1)
  assert.equal(scopedRows[0].supplierId, 'sup-int-1')
  assert.equal(scopedRows[0].classificationState, 'UNAVAILABLE')

  // Identity-specific delete reconciliation
  const stillExists = reconcileSupplierDeleteProbe('sup-1', { kind: 'FOUND', supplierId: 'sup-1' })
  assert.equal(stillExists.outcome, 'STILL_EXISTS')
  assert.equal(stillExists.clearLock, false)

  const verifiedDeleted = reconcileSupplierDeleteProbe('sup-1', { kind: 'NOT_FOUND' })
  assert.equal(verifiedDeleted.outcome, 'VERIFIED_DELETED')
  assert.equal(verifiedDeleted.clearLock, true)

  const forbidden = reconcileSupplierDeleteProbe('sup-1', { kind: 'ERROR', status: 403, message: 'Forbidden' })
  assert.equal(forbidden.outcome, 'KEEP_LOCK')
  assert.equal(forbidden.clearLock, false)

  const gateway = reconcileSupplierDeleteProbe('sup-1', { kind: 'ERROR', status: 502, message: 'Bad Gateway' })
  assert.equal(gateway.outcome, 'KEEP_LOCK')
  assert.equal(gateway.clearLock, false)
})
