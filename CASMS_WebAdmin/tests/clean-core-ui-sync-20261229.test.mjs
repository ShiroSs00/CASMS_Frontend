import test from 'node:test'
import assert from 'node:assert/strict'

import {
  decodeCommercialRate,
  formatProductUnitLabelVi,
  listSupplierShoreConfirmationCruises,
  parseExactVnd,
} from '../src/features/catalog-clean-core/catalog-api.ts'
import {
  decodeFinanceDashboard,
  resolveDashboardOfflineReview,
  resolveFinanceReconciliation,
} from '../src/features/dashboard-clean-core/dashboard-api.ts'
import { describeReconciliationScope } from '../src/features/dashboard-clean-core/dashboard-logic.ts'
import {
  listFinanceCosts,
} from '../src/features/finance-clean-core/finance-ops-api.ts'
import {
  decodeCruiseCost,
  formatBreakEvenStatusLabel,
  formatFeasibilityIssueVi,
  submitCruiseActualCost,
} from '../src/features/planning-clean-core/planning-api.ts'
import {
  computeInsertedStopDepartureIso,
  computeNextOfferingWindowSeq,
  deriveStudioReadinessPresentation,
  evaluateOnboardRateCoverageForCruise,
  findMatchingConfirmedRouteLegs,
  formatAffectedEntityTypeVi,
  formatImpactKindVi,
  mapReadinessCheckStatusVi,
  resolveDefaultTemplateVersionStops,
  resolveDefaultWindowStopId,
  resolveInitialTourWindowCapacity,
  resolveShoreConfirmationOfferingName,
  validateTemplateVersionDraft,
} from '../src/features/planning-clean-core/planning-integrity.ts'
import {
  listWeatherAlerts,
  listWeatherBulletins,
} from '../src/features/planning-clean-core/weather-monitoring-api.ts'
import {
  decodeModel,
  FLEET_STANDARD_ELIGIBILITY_LABELS,
  formatShipSpeedSourceLabel,
  provisionPosDeviceCredential,
  revokePosDeviceCredential,
  setPosDeviceOfferingScope,
} from '../src/features/fleet-clean-core/fleet-api.ts'
import {
  buildOperationalEstimatePayload,
  closeCruiseSync,
  completeCruiseVoyage,
  confirmCruiseZeroSyncSources,
  decodeOperationalTimeline,
  getCruiseShipInspection,
  getCruiseSyncStatus,
  isDefinitiveNonCreatedError,
  markSyncSourceDiagnostic,
  patchTimingIncident,
  reopenCruiseSync,
  resolveCruiseOfflineReview,
  startCruiseVoyage,
  updateCruiseActualCost,
  upsertCruiseInspectionItem,
} from '../src/features/planning-clean-core/trip-operations-api.ts'
import { validateCleanCoreRelativePath } from '../src/shared/api/clean-core-client.ts'
import { CleanCoreApiError, mapCleanCoreHttpMessage } from '../src/shared/api/clean-core-errors.ts'
import { clearCleanCoreSession, setCleanCoreAccessToken } from '../src/shared/api/clean-core-session.ts'
import {
  autoFormatVnDate,
  autoFormatVnDateTime,
  isCleanCoreUuid,
  isIncompleteOrInvalidDateSentinel,
  isValidIsoDateString,
  isValidLocalDateTimeString,
  isoDateToVnDisplay,
  localDateTimeToVnDisplay,
  parseVnDateTimeDisplayToLocal,
  parseVnDisplayToIso,
} from '../src/shared/lib/clean-core-date-input.ts'
import { toIctOffsetTimestamp } from '../src/features/planning-clean-core/draft-leg-preview-helpers.ts'

test('UI-SYNC-A01: WebAdmin CleanCoreDateInput helpers convert ISO <-> dd/MM/yyyy without locale drift', () => {
  assert.equal(isoDateToVnDisplay('2026-12-28'), '28/12/2026')
  assert.equal(parseVnDisplayToIso('28/12/2026'), '2026-12-28')
  assert.equal(parseVnDisplayToIso('31/02/2026'), null)
  assert.equal(autoFormatVnDate('28122026'), '28/12/2026')
})

test('UI-SYNC-A02: formatProductUnitLabelVi localizes raw English unit enums like CUP', () => {
  assert.equal(formatProductUnitLabelVi('CUP'), 'Ly')
  assert.equal(formatProductUnitLabelVi('PORTION'), 'Phần')
  assert.equal(formatProductUnitLabelVi('Suất ăn'), 'Suất ăn')
})

test('UI-SYNC-A03: decodeCommercialRate decodes optional BE offeringCode & offeringName', () => {
  const rate = decodeCommercialRate({
    id: '11111111-2222-4333-8444-555555555551',
    contract_id: '11111111-2222-4333-8444-555555555552',
    offering_id: '11111111-2222-4333-8444-555555555553',
    offering_code: 'F1-OFF-TEA',
    offering_name: 'Trà chiều hoàng hôn',
    price_vnd: 180000,
    commission_rate: 0.2,
    effective_from: '2026-01-01',
    effective_to: '2026-12-31',
    status: 'APPROVED',
    revision: 1,
  })
  assert.equal(rate.offeringCode, 'F1-OFF-TEA')
  assert.equal(rate.offeringName, 'Trà chiều hoàng hôn')
})

test('UI-SYNC-A04: describeReconciliationScope avoids contradicting CRUISE_SCOPED with ship-unassigned message', () => {
  const cruiseScoped = describeReconciliationScope({
    appliedScope: 'CRUISE_SCOPED_BY_RECONCILIATION_CREATED_AT',
    ignoredFilters: ['shipId', 'status'],
    metric: 'underpaidAmountVnd',
    totalContributionVnd: 100000,
    totalElements: 1,
    page: 0,
    size: 20,
    items: [],
  })
  assert.match(cruiseScoped.scopeLabel, /Chỉ trong chuyến đã chọn/)
  assert.doesNotMatch(cruiseScoped.ignoredNote ?? '', /không gán khoản chưa xác định cho tàu đang lọc/)

  const systemWide = describeReconciliationScope({
    appliedScope: 'SYSTEM_WIDE_BY_RECONCILIATION_CREATED_AT',
    ignoredFilters: ['shipId'],
    metric: 'unallocatedReceiptsVnd',
    totalContributionVnd: 100000,
    totalElements: 1,
    page: 0,
    size: 20,
    items: [],
  })
  assert.match(systemWide.ignoredNote ?? '', /không gán khoản chưa xác định cho tàu đang lọc/)
})

test('UI-SYNC-A05: formatFeasibilityIssueVi translates CRUISE_NOT_APPROVED and never leaks raw UPPER_SNAKE_CASE', () => {
  const translated = formatFeasibilityIssueVi({
    code: 'CRUISE_NOT_APPROVED',
    severity: 'ERROR',
    message: 'CRUISE_NOT_APPROVED',
    entityId: null,
  })
  assert.equal(translated, 'Chuyến du thuyền chưa ở trạng thái Đã phê duyệt.')

  const unknownRaw = formatFeasibilityIssueVi({
    code: 'SOME_FUTURE_BACKEND_CODE',
    severity: 'ERROR',
    message: 'SOME_FUTURE_BACKEND_CODE',
    entityId: null,
  })
  assert.doesNotMatch(unknownRaw, /^[A-Z0-9_]+$/)
})

test('UI-SYNC-A06: formatShipSpeedSourceLabel replaces frozen lab-assumption notes cleanly', () => {
  assert.equal(
    formatShipSpeedSourceLabel('Giả định phòng lab; không phải số liệu chứng nhận'),
    'Thông số tham chiếu vận hành (chưa gắn hồ sơ đăng kiểm)',
  )
})

test('UI-SYNC-A07: decodeFinanceDashboard decodes BE-05a verified cost subtotals and tolerates legacy omission', () => {
  const basePayload = {
    meta: {
      dateBasis: 'PLANNED_DEPARTURE',
      from: '2026-11-29',
      to: '2026-12-29',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      asOf: '2026-12-29T02:16:07Z',
      dataCompleteness: 'INCOMPLETE',
      metricSemantics: 'NOTE',
    },
    confirmedBookings: 10,
    paidPassengers: 20,
    soldCabins: 12,
    verifiedReceiptsVnd: 100000000,
    unmatchedReceiptsVnd: 0,
    roomRevenueVnd: 80000000,
    packageGrossVnd: 20000000,
    companyCommissionVnd: 4000000,
    companyRevenueVnd: 84000000,
    commercialSupplierPayableVnd: 16000000,
    crewSupplierPayableVnd: 30000000,
    estimatedManagementCostVnd: 30000000,
    estimatedOperatingCostVnd: 10000000,
    verifiedManagementCostVnd: null,
    verifiedOperatingCostVnd: null,
    verifiedManagementCostSubtotalVnd: 5360466000,
    verifiedOperatingCostSubtotalVnd: 4393212000,
    realizedProfitVnd: null,
    revenueByCabinType: [],
    commissionBySupplier: [],
    revenueByCruise: [],
    reconciliationCounts: {},
    settlementStatusCounts: {},
    confirmedBookingValueVnd: 100000000,
    matchedReceiptsVnd: 100000000,
    unallocatedReceiptsVnd: 0,
    underpaidAmountVnd: 0,
    overpaymentExcessVnd: 0,
    completeCruiseCount: 20,
    incompleteCruiseCount: 9,
    completedRealizedProfitSubtotalVnd: 1222182000,
    scopes: {},
  }
  const decoded = decodeFinanceDashboard(basePayload)
  assert.equal(decoded.verifiedManagementCostVnd, null)
  assert.equal(decoded.verifiedOperatingCostVnd, null)
  assert.equal(decoded.verifiedManagementCostSubtotalVnd, 5360466000)
  assert.equal(decoded.verifiedOperatingCostSubtotalVnd, 4393212000)

  const legacyPayload = { ...basePayload }
  delete legacyPayload.verifiedManagementCostSubtotalVnd
  delete legacyPayload.verifiedOperatingCostSubtotalVnd
  const legacyDecoded = decodeFinanceDashboard(legacyPayload)
  assert.equal(legacyDecoded.verifiedManagementCostSubtotalVnd, null)
  assert.equal(legacyDecoded.verifiedOperatingCostSubtotalVnd, null)
})

test('UI-SYNC-A08: deriveStudioReadinessPresentation handles BE-03 CANCELLED/COMPLETED terminal readiness cleanly', () => {
  const terminalReadiness = {
    cruiseId: '11111111-2222-4333-8444-555555555555',
    planningReady: false,
    approvalReady: false,
    publicDisplayEligible: false,
    sellable: false,
    transactionReady: false,
    departureReady: false,
    saleState: 'CLOSED',
    blockers: [],
    issues: [],
    checks: [],
  }
  const cancelled = deriveStudioReadinessPresentation({
    readiness: terminalReadiness,
    cruiseStatus: 'CANCELLED',
  })
  assert.equal(cancelled.state, 'closed')
  assert.equal(cancelled.shortLabel, 'Đã hủy')
  assert.equal(cancelled.sidebarBadge, undefined)

  const completed = deriveStudioReadinessPresentation({
    readiness: terminalReadiness,
    cruiseStatus: 'COMPLETED',
  })
  assert.equal(completed.state, 'closed')
  assert.equal(completed.shortLabel, 'Hoàn thành')
  assert.equal(completed.sidebarBadge, undefined)

  const draftFailClosed = deriveStudioReadinessPresentation({
    readiness: terminalReadiness,
    cruiseStatus: 'DRAFT',
  })
  assert.equal(draftFailClosed.state, 'needs-attention')
  assert.equal(draftFailClosed.sidebarBadge, '!')
})

test('UI-SYNC-A09: decodeModel decodes BE PR #149 batch-loaded latest active ModelVersion and tolerates null', () => {
  const modelId = 'a2fb00a7-9d55-4607-b999-95782ad6890d'
  const versionId = 'f3199745-0d21-49c4-9753-bcfae495836a'
  const withLatest = decodeModel({
    id: modelId,
    code: 'BHAYA-SOUL-V1.1',
    name: 'Bhaya Soul v1.1',
    status: 'ACTIVE',
    version: {
      id: versionId,
      modelId,
      version: 2,
      manifestSha256: 'a'.repeat(64),
      manifest: {
        schemaVersion: 1,
        capacity: 50,
        assetReference: 'model/bhaya_soul_v1_1.glb',
        decks: [{ code: 'D01_MAIN', name: 'Deck 1', ordinal: 1 }],
        areas: [],
        cabins: [],
      },
      binaryAssetAvailable: true,
      standardEligibility: 'STANDARD_APPROVED',
    },
  })
  assert.equal(withLatest.version?.version, 2)
  assert.equal(withLatest.version?.manifest.capacity, 50)
  assert.equal(withLatest.version?.binaryAssetAvailable, true)
  assert.equal(withLatest.version?.standardEligibility, 'STANDARD_APPROVED')

  const withoutVersion = decodeModel({
    id: modelId,
    code: 'EMPTY-MODEL',
    name: 'Empty Model',
    status: 'ACTIVE',
    version: null,
  })
  assert.equal(withoutVersion.version, null)
})

test('UI-SYNC-A10: decodeModel preserves V47 default LEGACY_ALLOWED standardEligibility with Vietnamese label', () => {
  const modelId = 'd5d3e40c-def7-42cc-a792-426db49910ca'
  const versionId = 'ca51efd6-0e86-44c3-a7ff-3d9699068753'
  const decoded = decodeModel({
    id: modelId,
    code: 'CAPELLA-V1.1',
    name: 'Capella Cruise v1.1',
    status: 'ACTIVE',
    version: {
      id: versionId,
      modelId,
      version: 1,
      manifestSha256: 'b'.repeat(64),
      manifest: { schemaVersion: 1, capacity: 78, decks: [], areas: [], cabins: [] },
      binaryAssetAvailable: true,
      standardEligibility: 'LEGACY_ALLOWED',
    },
  })
  assert.equal(decoded.version?.standardEligibility, 'LEGACY_ALLOWED')
  assert.ok(FLEET_STANDARD_ELIGIBILITY_LABELS.LEGACY_ALLOWED.length > 0)
})

test('UI-SYNC-A11: CleanCoreDateTimeInput 24h helpers and isCleanCoreUuid validate strictly without locale drift', () => {
  assert.equal(localDateTimeToVnDisplay('2027-01-12T09:30'), '12/01/2027 09:30')
  assert.equal(parseVnDateTimeDisplayToLocal('12/01/2027 09:30'), '2027-01-12T09:30')
  assert.equal(parseVnDateTimeDisplayToLocal('12/01/2027 24:00'), null)
  assert.equal(parseVnDateTimeDisplayToLocal('31/02/2027 09:30'), null)
  assert.equal(autoFormatVnDateTime('120120270930'), '12/01/2027 09:30')

  assert.equal(isCleanCoreUuid('724aefd8-765e-5ef4-a4bd-631855af3707'), true)
  assert.equal(isCleanCoreUuid('not-a-uuid'), false)
  assert.equal(isCleanCoreUuid(undefined), false)
})

test('UI-SYNC-A12: FE-P2-01 date/datetime sentinel helpers distinguish empty from partial/invalid optional inputs', () => {
  assert.equal(isIncompleteOrInvalidDateSentinel(''), false)
  assert.equal(isIncompleteOrInvalidDateSentinel('2026-12-29'), false)
  assert.equal(isIncompleteOrInvalidDateSentinel('2027-01-12T09:30'), false)
  assert.equal(isIncompleteOrInvalidDateSentinel('PARTIAL:12/01/2027 09:'), true)
  assert.equal(isIncompleteOrInvalidDateSentinel('INVALID:31/02/2027 09:30'), true)

  assert.equal(isValidIsoDateString('2026-12-29'), true)
  assert.equal(isValidIsoDateString('2026-02-31'), false)
  assert.equal(isValidIsoDateString('INVALID:31/02/2026'), false)

  assert.equal(isValidLocalDateTimeString('2027-01-12T09:30'), true)
  assert.equal(isValidLocalDateTimeString('2027-02-31T09:30'), false)
  assert.equal(isValidLocalDateTimeString('PARTIAL:12/01/2027 09:'), false)

  assert.equal(toIctOffsetTimestamp('PARTIAL:12/01/2027 09:'), null)
  assert.equal(toIctOffsetTimestamp('INVALID:31/02/2027 09:30'), null)
  assert.equal(toIctOffsetTimestamp('2027-01-12T09:30'), '2027-01-12T09:30:00+07:00')
})

test('FE-PLAN-01: evaluateOnboardRateCoverageForCruise distinguishes FULL_VOYAGE vs SCHEDULED_WINDOWS', () => {
  const fullCov = evaluateOnboardRateCoverageForCruise({
    effectiveFrom: '2027-01-01',
    effectiveTo: '2027-12-31',
    contractValidFrom: '2027-01-01',
    contractValidTo: '2027-12-31',
    cruiseDepartureDateVn: '2027-04-01',
    cruiseReturnDateVn: '2027-04-03',
    coverageMode: 'FULL_VOYAGE',
  })
  assert.equal(fullCov.compatible, true)
  assert.equal(fullCov.coversFullVoyage, true)

  const partialFullVoyage = evaluateOnboardRateCoverageForCruise({
    effectiveFrom: '2027-04-02',
    effectiveTo: '2027-04-05',
    contractValidFrom: '2027-01-01',
    contractValidTo: '2027-12-31',
    cruiseDepartureDateVn: '2027-04-01',
    cruiseReturnDateVn: '2027-04-03',
    coverageMode: 'FULL_VOYAGE',
  })
  assert.equal(partialFullVoyage.compatible, false)
  assert.equal(partialFullVoyage.coversFullVoyage, false)

  const partialScheduled = evaluateOnboardRateCoverageForCruise({
    effectiveFrom: '2027-04-02',
    effectiveTo: '2027-04-05',
    contractValidFrom: '2027-01-01',
    contractValidTo: '2027-12-31',
    cruiseDepartureDateVn: '2027-04-01',
    cruiseReturnDateVn: '2027-04-03',
    coverageMode: 'SCHEDULED_WINDOWS',
  })
  assert.equal(partialScheduled.compatible, true)
})

test('FE-PLAN-02: computeNextOfferingWindowSeq avoids seq collision after deleting an earlier window', () => {
  // Window #1 was deleted, leaving only seq=2 -> must produce 3, NOT existingCount + 1 (= 2)!
  assert.equal(
    computeNextOfferingWindowSeq(
      [
        { cruiseOfferingId: 'co-1', seq: 2 },
        { cruiseOfferingId: 'co-other', seq: 5 },
      ],
      'co-1',
    ),
    3,
  )
  assert.equal(computeNextOfferingWindowSeq([], 'co-1'), 1)
})

test('FE-PLAN-03: tour capacity avoids silent 20/24 fallback and onboard windows default to unattached stop', () => {
  assert.equal(resolveInitialTourWindowCapacity(18, '30'), '18')
  assert.equal(resolveInitialTourWindowCapacity(40, '25'), '25')
  assert.equal(resolveInitialTourWindowCapacity(null, ''), '')
  assert.equal(resolveInitialTourWindowCapacity(0, 'abc'), '')

  const stops = [
    { id: 's-1', shoreAccessApplicable: false },
    { id: 's-2', shoreAccessApplicable: true },
  ]
  assert.equal(
    resolveDefaultWindowStopId({
      offering: { id: 'co-ship', offeringId: 'o-ship', sourceKind: 'SHIP_INCLUDED' },
      stops,
      existingWindows: [],
      shoreOfferingIds: new Set(['o-shore']),
    }),
    '',
  )
  assert.equal(
    resolveDefaultWindowStopId({
      offering: { id: 'co-ob', offeringId: 'o-ob', sourceKind: 'COMMERCIAL' },
      stops,
      existingWindows: [],
      shoreOfferingIds: new Set(['o-shore']),
      onboardOfferingIds: new Set(['o-ob']),
    }),
    '',
  )
  assert.equal(
    resolveDefaultWindowStopId({
      offering: { id: 'co-shore', offeringId: 'o-shore', sourceKind: 'COMMERCIAL' },
      stops,
      existingWindows: [],
      shoreOfferingIds: new Set(['o-shore']),
    }),
    's-2',
  )
})

test('FE-PLAN-04: template version defaults keep 1-day on Day 1, filter legs strictly, and validate stops/chronology/buffers', () => {
  const oneDay = resolveDefaultTemplateVersionStops([{ id: 'p1' }, { id: 'p2' }], 1)
  assert.equal(oneDay.length, 3)
  assert.ok(oneDay[2].departureOffsetMinutes < 1440, '1-day template must finish on Day 1')

  const legs = [
    { id: 'l-ab-ok', status: 'CONFIRMED', originPortId: 'p1', destinationPortId: 'p2' },
    { id: 'l-ab-ret', status: 'RETIRED', originPortId: 'p1', destinationPortId: 'p2' },
    { id: 'l-ba-ok', status: 'CONFIRMED', originPortId: 'p2', destinationPortId: 'p1' },
  ]
  assert.deepEqual(
    findMatchingConfirmedRouteLegs(legs, 'p1', 'p2').map(l => l.id),
    ['l-ab-ok'],
  )

  const badChrono = validateTemplateVersionDraft({
    durationDaysRaw: '2',
    durationNightsRaw: '1',
    stops: [
      { portId: 'p1', arrivalOffsetMinutes: 0, departureOffsetMinutes: 120, disembarkPrepRaw: '', allAboardBufferRaw: '', shipPortFeeRaw: '0' },
      { portId: 'p2', arrivalOffsetMinutes: 120, departureOffsetMinutes: 300, disembarkPrepRaw: '15', allAboardBufferRaw: '30', shipPortFeeRaw: '0' },
    ],
    legRouteIds: ['l-ab-ok'],
    routeLegs: legs,
  })
  assert.equal(badChrono.valid, false)

  const badLegDirection = validateTemplateVersionDraft({
    durationDaysRaw: '2',
    durationNightsRaw: '1',
    stops: [
      { portId: 'p1', arrivalOffsetMinutes: 0, departureOffsetMinutes: 0, disembarkPrepRaw: '', allAboardBufferRaw: '', shipPortFeeRaw: '0' },
      { portId: 'p2', arrivalOffsetMinutes: 240, departureOffsetMinutes: 480, disembarkPrepRaw: '15', allAboardBufferRaw: '30', shipPortFeeRaw: '1000000' },
    ],
    legRouteIds: ['l-ba-ok'],
    routeLegs: legs,
  })
  assert.equal(badLegDirection.valid, false)

  const valid = validateTemplateVersionDraft({
    durationDaysRaw: '2',
    durationNightsRaw: '1',
    stops: [
      { portId: 'p1', arrivalOffsetMinutes: 0, departureOffsetMinutes: 0, disembarkPrepRaw: '', allAboardBufferRaw: '', shipPortFeeRaw: '0' },
      { portId: 'p2', arrivalOffsetMinutes: 240, departureOffsetMinutes: 480, disembarkPrepRaw: '15', allAboardBufferRaw: '30', shipPortFeeRaw: '1000000' },
    ],
    legRouteIds: ['l-ab-ok'],
    routeLegs: legs,
  })
  assert.equal(valid.valid, true)
})

test('FE-PLAN-05: computeInsertedStopDepartureIso honors requestedStayMinutes instead of consuming all slack up to latestDep', () => {
  const depIso = computeInsertedStopDepartureIso({
    mode: 'KEEP_DOWNSTREAM_SCHEDULE',
    candidateEarliestArrivalAt: '2027-04-01T04:00:00Z',
    candidateLatestDepartureAt: '2027-04-01T14:00:00Z', // 600 min slack
    requestedStayMinutes: 180,
  })
  assert.equal(depIso, '2027-04-01T07:00:00.000Z')
})

test('FE-PLAN-06: resolveShoreConfirmationOfferingName falls back to catalog candidates before program scheduling', () => {
  assert.equal(
    resolveShoreConfirmationOfferingName(
      'off-shore-1',
      [],
      [{ offeringId: 'off-shore-1', name: 'Khám phá Hang Sửng Sốt' }],
    ),
    'Khám phá Hang Sửng Sốt',
  )
  assert.equal(
    resolveShoreConfirmationOfferingName(
      'off-shore-1',
      [{ offeringId: 'off-shore-1', offeringName: 'Hang Sửng Sốt (Chương trình)' }],
      [{ offeringId: 'off-shore-1', name: 'Khám phá Hang Sửng Sốt' }],
    ),
    'Hang Sửng Sốt (Chương trình)',
  )
})

test('FE-OPS-01..04: estimate never leaks internal reason into publicSafeReason, incident PATCH sends revision, and timeout keeps idempotency key', async () => {
  const CID = '44444444-4444-4444-8444-444444444444'
  const STOP_ID = '22222222-2222-4222-8222-222222222222'
  const INC_ID = '99999999-9999-4999-8999-999999999999'

  // FE-OPS-01: internal reason is NEVER promoted to publicSafeReason when publicNotice is empty
  const estPayload = buildOperationalEstimatePayload({
    baseRevision: 2,
    stopId: STOP_ID,
    mode: 'DELTA',
    delayDeltaMinutes: 20,
    reason: 'Hỏng bơm máy chính nội bộ',
    internalNote: 'Kỹ thuật đang kiểm tra',
    publicNotice: null,
  }, false)
  assert.equal('publicSafeReason' in estPayload, false)
  assert.equal(estPayload.internalNote, 'Kỹ thuật đang kiểm tra')

  const estWithPublic = buildOperationalEstimatePayload({
    baseRevision: 2,
    stopId: STOP_ID,
    mode: 'DELTA',
    delayDeltaMinutes: 20,
    confirmStopIds: [STOP_ID],
    clientRequestId: 'req-123',
    publicNotice: 'Tàu cập cảng chậm khoảng 20 phút do điều kiện luồng.',
  }, true)
  assert.equal(estWithPublic.publicSafeReason, 'Tàu cập cảng chậm khoảng 20 phút do điều kiện luồng.')
  assert.deepEqual(estWithPublic.confirmStopIds, [STOP_ID])

  // FE-OPS-03: timeout/network/5xx must NOT reset idempotency key; 400/409/422 may reset
  assert.equal(isDefinitiveNonCreatedError(new CleanCoreApiError({ message: 'timeout', status: 0, kind: 'timeout' })), false)
  assert.equal(isDefinitiveNonCreatedError(new CleanCoreApiError({ message: '502', status: 502, kind: 'http' })), false)
  assert.equal(isDefinitiveNonCreatedError(new CleanCoreApiError({ message: '422', status: 422, kind: 'http' })), true)
  assert.equal(isDefinitiveNonCreatedError(new CleanCoreApiError({ message: '409', status: 409, kind: 'http' })), true)

  // FE-OPS-04: patchTimingIncident forwards revision & status when provided
  clearCleanCoreSession()
  setCleanCoreAccessToken('ops-test-jwt')
  try {
    let capturedPatch = null
    await patchTimingIncident({
      cruiseId: CID,
      incidentId: INC_ID,
      revision: 3,
      status: 'RESOLVED',
      delayKnown: true,
      reportedDelayMinutes: 15,
      fetchImpl: async (_url, init) => {
        capturedPatch = JSON.parse(String(init.body))
        return new Response(JSON.stringify({ id: INC_ID, revision: 4, status: 'RESOLVED' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      },
    })
    assert.equal(capturedPatch.revision, 3)
    assert.equal(capturedPatch.status, 'RESOLVED')
    assert.equal(capturedPatch.reportedDelayMinutes, 15)
  } finally {
    clearCleanCoreSession()
  }
})

test('Post-Approval Ops (D1–D5): allowlist and adapters cover start/complete, T-3 inspection, POS credentials/scope, offline sync & actual costs', async () => {
  const CID = '44444444-4444-4444-8444-444444444444'
  const SID = '11111111-1111-4111-8111-111111111111'
  const DID = '22222222-2222-4222-8222-222222222222'
  const COST_ID = '33333333-3333-4333-8333-333333333333'
  const REV_ID = '55555555-5555-4555-8555-555555555555'
  const OFF_ID = '66666666-6666-4666-8666-666666666666'

  for (const path of [
    `/cruises/${CID}/start`,
    `/cruises/${CID}/complete`,
    `/cruises/${CID}/inspection`,
    `/cruises/${CID}/inspection/items`,
    `/cruises/${CID}/costs/${COST_ID}/actual`,
    `/cruises/${CID}/sync-status`,
    `/cruises/${CID}/sync/confirm-zero-sources`,
    `/cruises/${CID}/sync/close`,
    `/cruises/${CID}/sync/reopen`,
    `/cruises/${CID}/offline-reviews/${REV_ID}/resolve`,
    `/ships/${SID}/pos-devices/${DID}/credentials`,
    `/ships/${SID}/pos-devices/${DID}/credentials/revoke`,
    `/ships/${SID}/pos-devices/${DID}/offering-scope`,
  ]) {
    assert.equal(validateCleanCoreRelativePath(path), path)
  }

  const okJson = (body, status = 200) =>
    new Response(status === 204 ? null : JSON.stringify(body), {
      status,
      headers: status === 204 ? {} : { 'content-type': 'application/json' },
    })

  clearCleanCoreSession()
  setCleanCoreAccessToken('ops-post-jwt')
  try {
    const started = await startCruiseVoyage({
      cruiseId: CID,
      revision: 5,
      note: 'Đủ điều kiện rời bến',
      fetchImpl: async () => okJson({ cruiseId: CID, status: 'IN_PROGRESS', saleControl: 'CLOSED', actualDepartureAt: '2027-01-01T01:00:00Z', actualReturnAt: null, revision: 6 }),
    })
    assert.equal(started.status, 'IN_PROGRESS')

    const completed = await completeCruiseVoyage({
      cruiseId: CID,
      revision: 6,
      fetchImpl: async () => okJson({ cruiseId: CID, status: 'COMPLETED', saleControl: 'CLOSED', actualDepartureAt: '2027-01-01T01:00:00Z', actualReturnAt: '2027-01-02T03:00:00Z', revision: 7 }),
    })
    assert.equal(completed.status, 'COMPLETED')

    const insp = await getCruiseShipInspection({
      cruiseId: CID,
      fetchImpl: async () => okJson({ id: REV_ID, cruiseId: CID, shipId: SID, status: 'PENDING', departureReady: false, items: [{ id: OFF_ID, itemCode: 'SAFETY_01', label: 'Áo phao', mandatory: true, passed: false }] }),
    })
    assert.equal(insp.items.length, 1)

    const updatedInsp = await upsertCruiseInspectionItem({
      cruiseId: CID,
      itemCode: 'SAFETY_01',
      label: 'Áo phao',
      mandatory: true,
      passed: true,
      evidenceNote: 'Đủ 100%',
      fetchImpl: async () => okJson({ id: REV_ID, cruiseId: CID, shipId: SID, status: 'READY', departureReady: true, items: [{ id: OFF_ID, itemCode: 'SAFETY_01', label: 'Áo phao', mandatory: true, passed: true, evidenceNote: 'Đủ 100%' }] }),
    })
    assert.equal(updatedInsp.departureReady, true)

    await updateCruiseActualCost({
      cruiseId: CID,
      costId: COST_ID,
      actualVnd: 12500000,
      expectedRevision: 1,
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(String(init.body))
        assert.equal(body.actualVnd, 12500000)
        assert.equal(body.expectedRevision, 1)
        return okJson({ id: COST_ID, actualVnd: 12500000 })
      },
    })

    const cred = await provisionPosDeviceCredential({
      shipId: SID,
      deviceId: DID,
      ttlHours: 48,
      fetchImpl: async () => okJson({ credentialId: REV_ID, deviceId: DID, shipId: SID, deviceToken: 'pos-tok-123', expiresAt: '2027-01-03T00:00:00Z', status: 'ACTIVE' }, 201),
    })
    assert.equal(cred.deviceToken, 'pos-tok-123')
    await revokePosDeviceCredential({ shipId: SID, deviceId: DID, fetchImpl: async () => okJson(null, 204) })
    const scope = await setPosDeviceOfferingScope({
      shipId: SID,
      deviceId: DID,
      offeringIds: [OFF_ID, OFF_ID],
      fetchImpl: async (_url, init) => {
        assert.deepEqual(JSON.parse(String(init.body)), { offeringIds: [OFF_ID] })
        return okJson({ deviceId: DID, shipId: SID, offeringIds: [OFF_ID] })
      },
    })
    assert.deepEqual(scope.offeringIds, [OFF_ID])

    const sync = await getCruiseSyncStatus({
      cruiseId: CID,
      fetchImpl: async () => okJson({ cruiseId: CID, cruiseCode: 'CR-01', cruiseStatus: 'COMPLETED', syncStatus: 'COLLECTING', sourceInventoryStatus: 'UNPREPARED', expectedSourceCount: 0, reconciledSourceCount: 0, missingSourceCount: 0, openReviewCount: 0, acceptedOfflineCount: 0, rejectedOfflineCount: 0, eligibleToClose: false, closureBlockers: ['ZERO_SOURCES_NOT_CONFIRMED'], sources: [] }),
    })
    assert.equal(sync.eligibleToClose, false)
    await confirmCruiseZeroSyncSources({
      cruiseId: CID,
      note: 'Chuyến không phát sinh thiết bị ngoại tuyến',
      fetchImpl: async () => okJson({ cruiseId: CID, cruiseCode: 'CR-01', cruiseStatus: 'COMPLETED', syncStatus: 'READY_TO_CLOSE', sourceInventoryStatus: 'VERIFIED_ZERO_SOURCES', expectedSourceCount: 0, reconciledSourceCount: 0, missingSourceCount: 0, openReviewCount: 0, acceptedOfflineCount: 0, rejectedOfflineCount: 0, eligibleToClose: true, closureBlockers: [], sources: [] }),
    })
    await closeCruiseSync({
      cruiseId: CID,
      note: 'Chốt dữ liệu',
      fetchImpl: async () => okJson({ cruiseId: CID, cruiseCode: 'CR-01', cruiseStatus: 'COMPLETED', syncStatus: 'CLOSED', sourceInventoryStatus: 'VERIFIED_ZERO_SOURCES', expectedSourceCount: 0, reconciledSourceCount: 0, missingSourceCount: 0, openReviewCount: 0, acceptedOfflineCount: 0, rejectedOfflineCount: 0, eligibleToClose: true, closureBlockers: [], sources: [] }),
    })
    await reopenCruiseSync({
      cruiseId: CID,
      reason: 'Bổ sung chứng từ ngoại tuyến',
      fetchImpl: async () => okJson({ cruiseId: CID, cruiseCode: 'CR-01', cruiseStatus: 'COMPLETED', syncStatus: 'COLLECTING', sourceInventoryStatus: 'VERIFIED_ZERO_SOURCES', expectedSourceCount: 0, reconciledSourceCount: 0, missingSourceCount: 0, openReviewCount: 0, acceptedOfflineCount: 0, rejectedOfflineCount: 0, eligibleToClose: false, closureBlockers: [], sources: [] }),
    })
    await resolveCruiseOfflineReview({
      cruiseId: CID,
      reviewId: REV_ID,
      action: 'APPROVE_REPROCESS',
      note: 'Đã đối chiếu tại quầy',
      fetchImpl: async (_url, init) => {
        assert.deepEqual(JSON.parse(String(init.body)), { action: 'APPROVE_REPROCESS', note: 'Đã đối chiếu tại quầy' })
        return okJson({ reviewId: REV_ID, resolutionStatus: 'APPROVED' })
      },
    })
  } finally {
    clearCleanCoreSession()
  }
})

test('FE-STAGE0-4-PR150: allowlist, error codes, strict VND, decoders, PortOps timeline, Finance resolve & Weather/Ops APIs', async () => {
  const U1 = '11111111-1111-4111-8111-111111111111'
  const U2 = '22222222-2222-4222-8222-222222222222'

  // 1. Allowlist covers all new Stage 0–4 and BE PR #150 endpoints
  for (const path of [
    '/admin/suppliers/lookup',
    `/internal/finance/reconciliations/${U1}/resolve`,
    '/internal/finance/costs',
    `/cruises/${U1}/costs/${U2}/verify`,
    `/cruises/${U1}/costs/${U2}/return`,
    '/internal/finance/settlements',
    `/internal/finance/settlements/${U1}`,
    `/internal/finance/settlements/${U1}/finalize`,
    `/internal/finance/settlements/${U1}/payments`,
    `/internal/finance/settlements/${U1}/adjustments`,
    '/internal/finance/supplier-payables',
    `/internal/finance/suppliers/${U1}/statement`,
    '/internal/finance/bank-transactions',
    `/cruises/${U1}/costs/${U2}/submit-actual`,
    `/cruises/${U1}/costs/${U2}/history`,
    `/internal/finance/cruises/${U1}/settlement-readiness`,
    `/internal/finance/cruises/${U1}/settlements/generate`,
    `/cruises/${U1}/stops/${U2}/shore-confirmation-candidates`,
    `/cruises/${U1}/offline-reviews`,
    `/cruises/${U1}/sync/sources/${U2}/diagnostic`,
    '/supplier/me/shore-confirmation-cruises',
    `/supplier/me/offerings/${U1}/retire`,
    `/supplier/me/menus/${U1}/retire`,
    `/ships/${U1}/model-bindings`,
    `/ships/${U1}/model-cutover/dry-run`,
    `/ships/${U1}/model-cutover/apply`,
    `/ship-models/${U1}/retire`,
    `/ship-models/${U1}/versions/${U2}/cabin-profiles`,
    `/ship-models/${U1}/versions/${U2}/standard-eligibility`,
    '/inspection-checklist-templates',
    '/ops/weather-monitoring/run',
    '/ops/weather-alerts',
    `/ops/weather-alerts/${U1}/history`,
    `/ops/weather-alerts/${U1}/acknowledge`,
    `/ops/weather-alerts/${U1}/review`,
    '/ops/weather-bulletins',
    `/ops/weather-bulletins/${U1}/retract`,
    `/cruises/${U1}/weather-reschedule-preview`,
  ]) {
    assert.equal(validateCleanCoreRelativePath(path), path)
  }

  // 2. PR #150 error codes + 429 lockout
  assert.match(mapCleanCoreHttpMessage(429, 'login'), /đăng nhập sai quá nhiều lần/i)
  assert.match(mapCleanCoreHttpMessage(409, 'default', 'SALE_WINDOW_CLOSED'), /cửa sổ mở bán|quá hạn/i)
  assert.match(mapCleanCoreHttpMessage(400, 'default', 'REFUND_CONFIRMATION_REQUIRED'), /hoàn tiền/i)
  assert.match(mapCleanCoreHttpMessage(409, 'default', 'RECONCILIATION_ALREADY_RESOLVED'), /đã được xử lý/i)
  assert.match(mapCleanCoreHttpMessage(422, 'default', 'ONBOARD_PLACEMENT_INVALID'), /vị trí bố trí/i)

  // 3. S2-08: strict parseExactVnd rejects decimal fractions while keeping Vietnamese thousands separators
  assert.equal(parseExactVnd('12.5'), null)
  assert.equal(parseExactVnd('100.50'), null)
  assert.equal(parseExactVnd('1200000'), 1200000)
  assert.equal(parseExactVnd('1.200.000'), 1200000)

  // 4. S3-09, S3-12, S4-02 formatters & decoders
  assert.equal(formatBreakEvenStatusLabel('FEASIBLE'), 'Khả thi đạt mục tiêu')
  assert.equal(formatBreakEvenStatusLabel('INCOMPLETE'), 'Chưa đủ dữ liệu giá hoặc chi phí')
  assert.equal(mapReadinessCheckStatusVi('BLOCKER').tone, 'danger')
  assert.equal(formatAffectedEntityTypeVi('OFFERING_WINDOW'), 'Khung giờ phục vụ')
  assert.equal(formatAffectedEntityTypeVi('CRUISE_OFFERING'), 'Dịch vụ / hoạt động trên chuyến')
  assert.equal(formatImpactKindVi('REMAP_REQUIRED'), 'Cần gán lại điểm dừng hoặc gỡ bỏ')
  assert.equal(formatImpactKindVi('LOCATION_MISMATCH'), 'Lệch địa điểm cảng dừng')
  const missingCost = decodeCruiseCost({
    id: U1,
    cruiseId: U2,
    costGroup: 'OPERATING',
    costType: 'PORT_CALL_FEE',
    description: 'Phí cập cảng',
    estimatedVnd: 5000000,
    actualVnd: null,
    verificationStatus: 'MISSING',
    revision: 1,
  })
  assert.equal(missingCost.verificationStatus, 'MISSING')

  // 5. S4-07 & S4-09: decodeOperationalTimeline reads effectiveArrivalAt/effectiveDepartureAt & downstreamConflicts
  const timeline = decodeOperationalTimeline({
    cruiseId: U1,
    cruiseStatus: 'IN_PROGRESS',
    revision: 4,
    stops: [{
      stopId: U2,
      seq: 1,
      portCode: 'VN-HLG',
      portName: 'Cảng Hạ Long',
      plannedArrivalAt: '2027-01-10T01:00:00Z',
      plannedDepartureAt: '2027-01-10T03:00:00Z',
      effectiveArrivalAt: '2027-01-10T01:30:00Z',
      effectiveDepartureAt: '2027-01-10T03:30:00Z',
      overdueNeedsReport: true,
      arrivalExceedsMaxSpeed: true,
      arrivalDiscrepancyNote: 'Vượt tốc độ khai thác tối đa',
    }],
    incidents: [],
    actualEvents: [],
    activityImpactWarnings: [],
    downstreamConflicts: [{
      code: 'SHIP_TURNAROUND_CONFLICT',
      severity: 'WARNING',
      entityId: U2,
      message: 'Xung đột quay đầu tàu tại cảng với chuyến kế tiếp',
    }],
  })
  assert.equal(timeline.stops[0].estimatedArrivalAt, '2027-01-10T01:30:00Z')
  assert.equal(timeline.stops[0].estimatedDepartureAt, '2027-01-10T03:30:00Z')
  assert.equal(timeline.stops[0].overdueNeedsReport, true)
  assert.equal(timeline.stops[0].arrivalExceedsMaxSpeed, true)
  assert.equal(timeline.downstreamConflicts.length, 1)
  assert.equal(timeline.downstreamConflicts[0].code, 'SHIP_TURNAROUND_CONFLICT')

  // 6. Empty note validation throws 400 config (not 502 malformed) & BE-W2-02 resolveFinanceReconciliation
  clearCleanCoreSession()
  setCleanCoreAccessToken('stage-sync-jwt')
  try {
    await assert.rejects(
      () => resolveDashboardOfflineReview({ cruiseId: U1, reviewId: U2, action: 'REJECT_CLOSE', note: '   ' }),
      (err) => err instanceof CleanCoreApiError && err.status === 400 && err.kind === 'config',
    )
    await assert.rejects(
      () => resolveFinanceReconciliation({ reconciliationId: U1, resolutionNote: '  ' }),
      (err) => err instanceof CleanCoreApiError && err.status === 400 && err.kind === 'config',
    )

    let capturedResolve = null
    const resolved = await resolveFinanceReconciliation({
      reconciliationId: U1,
      resolutionNote: 'Đã hoàn tiền qua chuyển khoản',
      refundExecuted: true,
      refundReference: 'FT263630001',
      fetchImpl: async (_url, init) => {
        capturedResolve = JSON.parse(String(init.body))
        return new Response(JSON.stringify({
          id: U1,
          bookingId: U2,
          bookingCode: 'BK-01',
          cruiseId: U2,
          cruiseCode: 'CR-01',
          exceptionType: 'OVERPAID',
          status: 'RESOLVED',
          expectedAmountVnd: 1000000,
          receivedAmountVnd: 1500000,
          differenceVnd: 500000,
          unallocatedContributionVnd: 500000,
          refundRequired: true,
          resolvedBy: U2,
          resolvedAt: '2026-12-29T06:00:00Z',
          resolutionNote: 'Đã hoàn tiền qua chuyển khoản [RefundRef: FT263630001]',
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      },
    })
    assert.equal(capturedResolve.refundExecuted, true)
    assert.equal(capturedResolve.refundReference, 'FT263630001')
    assert.equal(resolved.status, 'RESOLVED')

    // 7. New Stage 3-4 APIs: submitCruiseActualCost, listFinanceCosts, listWeatherAlerts/Bulletins, supplier shore cruises, sync diagnostic
    let capturedSubmitActual = null
    await submitCruiseActualCost({
      cruiseId: U1,
      costId: U2,
      actualVnd: 1100000,
      revision: 2,
      note: 'Đủ hóa đơn',
      fetchImpl: async (_url, init) => {
        capturedSubmitActual = JSON.parse(String(init.body))
        return new Response(JSON.stringify({
          id: U2, cruiseId: U1, costGroup: 'OPERATING', costType: 'FUEL', description: 'Nhiên liệu',
          estimatedVnd: 1000000, actualVnd: 1100000, verificationStatus: 'SUBMITTED', revision: 3,
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      },
    })
    assert.deepEqual(capturedSubmitActual, { actualVnd: 1100000, note: 'Đủ hóa đơn', revision: 2 })

    const finCosts = await listFinanceCosts({
      verificationStatus: 'SUBMITTED',
      fetchImpl: async () => new Response(JSON.stringify([{
        id: U2, cruiseId: U1, cruiseCode: 'CR-01', costGroup: 'OPERATING', costType: 'FUEL',
        description: 'Nhiên liệu', estimatedVnd: 1000000, actualVnd: 1100000,
        verificationStatus: 'SUBMITTED', revision: 3,
      }]), { status: 200, headers: { 'content-type': 'application/json' } }),
    })
    assert.equal(finCosts.length, 1)
    assert.equal(finCosts[0].verificationStatus, 'SUBMITTED')

    const alerts = await listWeatherAlerts({
      fetchImpl: async () => new Response(JSON.stringify({
        items: [{
          id: U1, cruiseId: U2, cruiseCode: 'CR-01', status: 'OPEN', priority: 'HIGH',
          severity: 'WARNING', alertRevision: 1, title: 'Cảnh báo gió mùa',
        }],
        total: 1, page: 0, size: 30,
      }), { status: 200, headers: { 'content-type': 'application/json' } }),
    })
    assert.equal(alerts.items.length, 1)

    const bulletins = await listWeatherBulletins({
      fetchImpl: async () => new Response(JSON.stringify([{
        id: U1, issuer: 'KTTV', hazardType: 'STORM', officialSeverity: 'WARNING',
        status: 'ACTIVE', title: 'Bản tin bão số 1', summary: 'Gió giật cấp 8',
        effectiveFrom: '2027-01-01T00:00:00Z', expiresAt: '2027-01-02T00:00:00Z',
        impactedCruiseAlertCount: 2,
      }]), { status: 200, headers: { 'content-type': 'application/json' } }),
    })
    assert.equal(bulletins[0].impactedCruiseAlertCount, 2)

    const supCruises = await listSupplierShoreConfirmationCruises({
      fetchImpl: async () => new Response(JSON.stringify({
        items: [{
          cruiseId: U1, cruiseCode: 'CR-01', cruiseTitle: 'Vịnh Hạ Long', cruiseStatus: 'DRAFT',
          departureAt: '2027-02-01T01:00:00Z', returnAt: '2027-02-02T04:00:00Z',
          stops: [{ cruisePortId: U2, seq: 1, portId: U1, portCode: 'VN-HLG', portName: 'Hạ Long', arrivalAt: '2027-02-01T01:00:00Z', departureAt: '2027-02-01T05:00:00Z', shoreAccessApplicable: true }],
          ownOfferings: [],
          existingConfirmations: [],
          allowedActions: ['CONFIRM'],
        }],
        total: 1,
        page: 0,
        size: 20,
      }), { status: 200, headers: { 'content-type': 'application/json' } }),
    })
    assert.equal(supCruises.items[0].stops.length, 1)

    let capturedDiagnostic = null
    const diag = await markSyncSourceDiagnostic({
      cruiseId: U1,
      sourceId: U2,
      note: 'Hỏng máy POS tại quầy',
      fetchImpl: async (_url, init) => {
        capturedDiagnostic = JSON.parse(String(init.body))
        return new Response(JSON.stringify({
          sourceId: U2,
          sourceType: 'POS_DEVICE',
          originKind: 'EXPECTED',
          sourceStatus: 'DIAGNOSTIC_LOGGED',
          diagnosticNote: 'Hỏng máy POS tại quầy',
        }), {
          status: 200, headers: { 'content-type': 'application/json' },
        })
      },
    })
    assert.deepEqual(capturedDiagnostic, { note: 'Hỏng máy POS tại quầy' })
    assert.equal(diag.diagnosticNote, 'Hỏng máy POS tại quầy')
  } finally {
    clearCleanCoreSession()
  }
})
