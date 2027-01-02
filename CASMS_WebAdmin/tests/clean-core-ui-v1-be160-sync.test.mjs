import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  clearCleanCoreSession,
  setCleanCoreAccessToken,
} from '../src/shared/api/clean-core-session.ts'
import { mapCleanCoreHttpMessage } from '../src/shared/api/clean-core-errors.ts'
import {
  formatDueDateStatusVi,
  formatObligationStatusLabel,
  formatSettlementTypeLabel,
  formatSupplierDebtHeroBadge,
  obligationStatusTone,
} from '../src/shared/lib/clean-core-obligations.ts'
import { decodeCleanCoreIdentity } from '../src/features/auth/clean-core/clean-core-iam.ts'
import {
  filterSupplierNavGroups,
  getCleanCoreNavGroups,
} from '../src/features/auth/clean-core/clean-core-nav.ts'
import {
  prioritizeSupplierObligations,
  resolveActiveDatePresetId,
} from '../src/features/dashboard-clean-core/dashboard-logic.ts'
import {
  decodeSupplierAnalyticsDashboard,
  decodeSupplierObligationGrain,
} from '../src/features/dashboard-clean-core/dashboard-api.ts'
import {
  canRecordSettlementPayment,
  formatSettlementStatusVi,
  validateSettlementFinalizeDueDate,
} from '../src/features/finance-clean-core/finance-ops-logic.ts'
import {
  finalizeSettlement,
  getSupplierStatement,
  listSupplierPayables,
} from '../src/features/finance-clean-core/finance-ops-api.ts'
import {
  createOffering,
  createProduct,
  decodeCommercialRate,
  decodeSupplierProfile,
  editContractRate,
  proposeCrewTeam,
} from '../src/features/catalog-clean-core/catalog-api.ts'
import {
  addDaysLocalDate,
  canRateBeEditedBySupplier,
  canRevokeShoreConfirmationRow,
  canSupplierCreateCrewTeam,
  filterActiveOfferingsForDirectRate,
  formatRateActivationModeVi,
  formatShoreActionBlockerVi,
  getAllowedCrewTeamTypes,
  isContractEligibleForDirectRate,
  resolveRateEditModeKind,
} from '../src/features/catalog-clean-core/catalog-stage3-helpers.ts'
import { evaluateAllowedActualStopEvents } from '../src/features/planning-clean-core/trip-operations-api.ts'

const SUP_ID = '11111111-1111-4111-8111-111111111111'
const CON_ID = '22222222-2222-4222-8222-222222222222'
const OFF_ID = '33333333-3333-4333-8333-333333333333'
const RATE_ID = '44444444-4444-4444-8444-444444444444'
const CRUISE_ID = '55555555-5555-4555-8555-555555555555'

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

test('UI-V1 Item 1: Date preset disambiguation never highlights two pills simultaneously on day 30 or day 7', () => {
  // On 2026-12-30, 30 days inclusive = 2026-12-01..2026-12-30 === "Tháng này"
  const supplierPresets = [
    { id: '30d', from: '2026-12-01', to: '2026-12-30' },
    { id: '90d', from: '2026-10-02', to: '2026-12-30' },
    { id: 'month', from: '2026-12-01', to: '2026-12-30' },
  ]
  assert.equal(resolveActiveDatePresetId(supplierPresets, '2026-12-01', '2026-12-30', '30d'), '30d')
  assert.equal(resolveActiveDatePresetId(supplierPresets, '2026-12-01', '2026-12-30', 'month'), 'month')
  assert.equal(resolveActiveDatePresetId(supplierPresets, '2026-12-01', '2026-12-30', null), '30d')
  assert.equal(resolveActiveDatePresetId(supplierPresets, '2026-11-01', '2026-12-30', 'month'), null)

  // On 2026-12-07, 7 days inclusive = 2026-12-01..2026-12-07 === "Tháng này"
  const financePresets = [
    { id: '7d', from: '2026-12-01', to: '2026-12-07' },
    { id: '30d', from: '2026-11-08', to: '2026-12-07' },
    { id: 'month', from: '2026-12-01', to: '2026-12-07' },
  ]
  assert.equal(resolveActiveDatePresetId(financePresets, '2026-12-01', '2026-12-07', 'month'), 'month')
  assert.equal(resolveActiveDatePresetId(financePresets, '2026-12-01', '2026-12-07', '7d'), '7d')

  const finSrc = readFileSync(new URL('../src/features/dashboard-clean-core/FinanceOverviewView.tsx', import.meta.url), 'utf8')
  const supSrc = readFileSync(new URL('../src/features/dashboard-clean-core/SupplierOverviewView.tsx', import.meta.url), 'utf8')
  assert.match(finSrc, /resolveActiveDatePresetId/)
  assert.match(supSrc, /resolveActiveDatePresetId/)
})

test('UI-V1 Item 2: Shore confirmations redesign respects BE allowedActions & translates actionBlockers cleanly', () => {
  assert.match(formatShoreActionBlockerVi('NO_COVERING_APPROVED_RATE'), /đơn giá đang áp dụng/)
  assert.match(formatShoreActionBlockerVi('NO_ELIGIBLE_SHORE_STOP'), /cửa sổ xuống bờ/)
  assert.match(formatShoreActionBlockerVi('REVOKE_BLOCKED_BY_OFFERING_WINDOW'), /chưa thể thu hồi/)
  assert.match(formatShoreActionBlockerVi('SUPPLIER_NOT_ACTIVE'), /Đang hoạt động/)
  assert.match(formatShoreActionBlockerVi('SHORE_ACTIVITY_CAPABILITY_REQUIRED'), /hoạt động trên bờ/)

  const portalSrc = readFileSync(new URL('../src/features/catalog-clean-core/SupplierPortalPage.tsx', import.meta.url), 'utf8')
  assert.match(portalSrc, /allowedActions\.includes\('CAN_CONFIRM'\)/)
  assert.match(portalSrc, /allowedActions\.includes\('CAN_REVOKE'\)/)
  assert.doesNotMatch(portalSrc, /allowedActions\.includes\('CAN_REVOKE'\)\s*\|\|\s*cruise\.cruiseStatus\s*===\s*'DRAFT'/)
  assert.match(portalSrc, /formatShoreActionBlockerVi/)
})

test('UI-V1 Item 3: Picker-first OceVie calendar date selector in WebAdmin', () => {
  const dateSrc = readFileSync(new URL('../src/shared/ui/CleanCoreDateInput.tsx', import.meta.url), 'utf8')
  const dateTimeSrc = readFileSync(new URL('../src/shared/ui/CleanCoreDateTimeInput.tsx', import.meta.url), 'utf8')
  assert.match(dateSrc, /allowManualInput\s*=\s*false/)
  assert.match(dateSrc, /readOnly=\{readOnly \|\| isPickerOnly\}/)
  assert.match(dateSrc, /Chọn ngày/)
  assert.match(dateSrc, /1920/)
  assert.match(dateTimeSrc, /onClick=\{\(\) =>/)
  assert.match(dateTimeSrc, /2020/)
})

test('UI-V1 Item 4: Remove redundant "Xem đơn giá" button for single contract & select contract row cleanly', () => {
  const portalSrc = readFileSync(new URL('../src/features/catalog-clean-core/SupplierPortalPage.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(portalSrc, />Xem đơn giá</)
  assert.match(portalSrc, /hasMultipleContracts/)
  assert.match(portalSrc, /Đang xem/)
})

test('UI-V1 Item 5: Fail-closed Supplier sidebar navigation & BE PR #160 crew team capability guards', () => {
  const baseGroups = getCleanCoreNavGroups('SUPPLIER')

  // Before profile loads -> fail-closed hides /supplier/teams and /supplier/shore-confirmations
  const unloadedPaths = filterSupplierNavGroups(baseGroups, null).flatMap(g => g.items.map(i => i.to))
  assert.equal(unloadedPaths.includes('/supplier/teams'), false)
  assert.equal(unloadedPaths.includes('/supplier/shore-confirmations'), false)

  // SERVICE_ACTIVITY supplier without SHORE_ACTIVITY -> hides both teams and shore confirmations
  const svcNoShore = filterSupplierNavGroups(baseGroups, {
    kind: 'SERVICE_ACTIVITY',
    capabilities: ['ONBOARD_SERVICE'],
    canCreateTeam: false,
  }).flatMap(g => g.items.map(i => i.to))
  assert.equal(svcNoShore.includes('/supplier/teams'), false)
  assert.equal(svcNoShore.includes('/supplier/shore-confirmations'), false)
  assert.equal(svcNoShore.includes('/supplier/offerings'), true)

  // SERVICE_ACTIVITY supplier with SHORE_ACTIVITY -> shows shore confirmations, hides teams
  const svcWithShore = filterSupplierNavGroups(baseGroups, {
    kind: 'SERVICE_ACTIVITY',
    capabilities: ['SHORE_ACTIVITY'],
    canCreateTeam: false,
  }).flatMap(g => g.items.map(i => i.to))
  assert.equal(svcWithShore.includes('/supplier/teams'), false)
  assert.equal(svcWithShore.includes('/supplier/shore-confirmations'), true)

  // CREW supplier -> shows overview, contracts, teams only
  const crewPaths = filterSupplierNavGroups(baseGroups, {
    kind: 'CREW',
    capabilities: ['SHIP_CREW'],
    canCreateTeam: true,
  }).flatMap(g => g.items.map(i => i.to))
  assert.deepEqual(crewPaths, ['/overview', '/supplier/contracts', '/supplier/teams'])

  // Profile decoder + helpers
  const decodedCrew = decodeSupplierProfile({
    id: SUP_ID,
    code: 'SUP-CREW',
    name: 'Đội Tàu A',
    kind: 'CREW',
    status: 'ACTIVE',
    revision: 1,
    capabilities: ['HOUSEKEEPING_CREW'],
    allowed_team_types: ['HOUSEKEEPING_CREW'],
    can_create_team: true,
  })
  assert.equal(canSupplierCreateCrewTeam(decodedCrew), true)
  assert.deepEqual(getAllowedCrewTeamTypes(decodedCrew), ['HOUSEKEEPING_CREW'])

  const decodedSvc = decodeSupplierProfile({
    id: SUP_ID,
    code: 'SUP-SVC',
    name: 'Spa B',
    kind: 'SERVICE_ACTIVITY',
    status: 'ACTIVE',
    revision: 1,
    capabilities: ['ONBOARD_SERVICE'],
    allowed_team_types: [],
    can_create_team: false,
  })
  assert.equal(canSupplierCreateCrewTeam(decodedSvc), false)
  assert.deepEqual(getAllowedCrewTeamTypes(decodedSvc), [])

  const shellSrc = readFileSync(new URL('../src/features/auth/clean-core/CleanCoreShell.tsx', import.meta.url), 'utf8')
  assert.match(shellSrc, /filterSupplierNavGroups/)
  assert.match(shellSrc, /fetchOwnSupplierNavProfile/)
})

test('UI-V1 Item 6: Canonical obligation statuses, debt layer separation, zero-activity & zero-obligation fixes', async () => {
  // 6.1 & 6.2: Decode canonical obligations & prioritize actionable debt above paid/zero
  const dashboard = decodeSupplierAnalyticsDashboard({
    meta: {
      dateBasis: 'CRUISE_DEPARTURE_DATE',
      from: '2026-12-01',
      to: '2026-12-31',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      asOf: '2026-12-31T06:00:00Z',
      dataCompleteness: 'COMPLETE',
      metricSemantics: 'CANONICAL_OBLIGATION_V1',
    },
    supplierId: SUP_ID,
    supplierCode: 'SUP-01',
    supplierName: 'Nhà hàng Hải Sản',
    supplierKind: 'SERVICE_ACTIVITY',
    activeOfferings: 2,
    activeProducts: 5,
    activeMenus: 1,
    activeContracts: 1,
    expiringContracts: 0,
    upcomingCruises: 1,
    inProgressCruises: 1,
    completedCruises: 2,
    commercialGrossVnd: 100_000_000,
    commercialCommissionVnd: 10_000_000,
    commercialPayableVnd: 90_000_000,
    crewRentalPayableVnd: 0,
    totalPayableVnd: 90_000_000,
    settledPaidVnd: 20_000_000,
    outstandingPayableVnd: 70_000_000,
    plannedCommittedVnd: 15_000_000,
    inProgressVnd: 5_000_000,
    pendingSettlementVnd: 10_000_000,
    finalizedApprovedVnd: 65_000_000,
    outstandingFinalizedVnd: 45_000_000,
    totalOpenObligationVnd: 75_000_000,
    adjustmentVnd: 5_000_000,
    discrepancyVnd: 0,
    distinctEligiblePassengers: 20,
    distinctServedPassengers: 18,
    distinctAttendedPassengers: 0,
    validUsageEvents: 18,
    onboardAttendanceEvents: 0,
    onshoreAttendanceEvents: 0,
    avgQuantityPerServedPassenger: 1.5,
    utilizationPercent: 90,
    totalProductQuantity: 30,
    cruiseBreakdown: [],
    productBreakdown: [],
    obligationBreakdown: [
      {
        supplierId: SUP_ID,
        cruiseId: CRUISE_ID,
        cruiseCode: 'CR-PAID',
        cruiseStatus: 'COMPLETED',
        settlementType: 'SERVICE_COMMISSION',
        obligationStatus: 'FINALIZED_PAID',
        baseAmountVnd: 20_000_000,
        adjustmentVnd: 0,
        finalizedApprovedVnd: 20_000_000,
        paidVnd: 20_000_000,
        outstandingFinalizedVnd: 0,
        pendingSettlementVnd: 0,
        plannedCommittedVnd: 0,
        inProgressVnd: 0,
        totalOpenObligationVnd: 0,
        discrepancyVnd: 0,
      },
      {
        supplierId: SUP_ID,
        cruiseId: SUP_ID,
        cruiseCode: 'CR-UNPAID',
        cruiseStatus: 'COMPLETED',
        settlementType: 'SERVICE_COMMISSION',
        obligationStatus: 'FINALIZED_UNPAID',
        baseAmountVnd: 40_000_000,
        adjustmentVnd: 5_000_000,
        finalizedApprovedVnd: 45_000_000,
        paidVnd: 0,
        outstandingFinalizedVnd: 45_000_000,
        pendingSettlementVnd: 0,
        plannedCommittedVnd: 0,
        inProgressVnd: 0,
        totalOpenObligationVnd: 45_000_000,
        discrepancyVnd: 0,
      },
    ],
  })

  assert.equal(dashboard.hasCanonicalObligations, true)
  assert.equal(dashboard.outstandingFinalizedVnd, 45_000_000)
  assert.equal(dashboard.pendingSettlementVnd, 10_000_000)
  assert.equal(dashboard.plannedCommittedVnd, 15_000_000)
  assert.equal(dashboard.finalizedApprovedVnd, 65_000_000)
  assert.equal(dashboard.adjustmentVnd, 5_000_000)
  const ordered = prioritizeSupplierObligations(dashboard.obligationBreakdown)
  assert.equal(ordered[0].cruiseCode, 'CR-UNPAID')
  assert.equal(ordered[1].cruiseCode, 'CR-PAID')

  // 6.3: Zero-activity supplier NEVER shows "Đã tất toán"
  const zeroHero = formatSupplierDebtHeroBadge({
    hasCanonicalObligations: true,
    totalPayableVnd: 0,
    settledPaidVnd: 0,
    outstandingPayableVnd: 0,
    finalizedApprovedVnd: 0,
    outstandingFinalizedVnd: 0,
    pendingSettlementVnd: 0,
    plannedCommittedVnd: 0,
    inProgressVnd: 0,
  })
  assert.equal(zeroHero.label, 'Chưa phát sinh công nợ')
  assert.equal(zeroHero.tone, 'neutral')

  // 6.3: Zero-obligation settlement NEVER shows "Đã thanh toán đủ" or allows recording payment
  const zeroSettleStatus = formatSettlementStatusVi('PAID', 'PAID', 'ZERO_OBLIGATION')
  assert.match(zeroSettleStatus.label, /Không phát sinh công nợ/)
  assert.equal(zeroSettleStatus.tone, 'neutral')
  assert.equal(canRecordSettlementPayment({ status: 'FINALIZED', outstandingAmountVnd: 0, approvedAmountVnd: 0, canRecordPayment: false }), false)
  assert.equal(canRecordSettlementPayment({ status: 'FINALIZED', outstandingAmountVnd: 5_000_000, approvedAmountVnd: 5_000_000, canRecordPayment: true }), true)

  // Labels & tones
  assert.equal(formatObligationStatusLabel('FINALIZED_PARTIALLY_PAID'), 'Đã chốt — Thanh toán một phần')
  assert.equal(obligationStatusTone('FINALIZED_PARTIALLY_PAID'), 'warning')
  assert.equal(formatSettlementTypeLabel('SERVICE_COMMISSION'), 'Dịch vụ thương mại')
  assert.equal(formatSettlementTypeLabel('CREW_RENTAL'), 'Thuê đội nhân sự')

  const grain = decodeSupplierObligationGrain({
    supplierId: SUP_ID,
    cruiseId: CRUISE_ID,
    cruiseCode: 'CR-01',
    cruiseStatus: 'COMPLETED',
    settlementType: 'CREW_RENTAL',
    obligationStatus: 'FINALIZED_PARTIALLY_PAID',
    baseAmountVnd: 10_000_000,
    adjustmentVnd: 0,
    finalizedApprovedVnd: 10_000_000,
    paidVnd: 4_000_000,
    outstandingFinalizedVnd: 6_000_000,
    pendingSettlementVnd: 0,
    plannedCommittedVnd: 0,
    inProgressVnd: 0,
    totalOpenObligationVnd: 6_000_000,
    discrepancyVnd: 0,
  })
  assert.equal(grain.outstandingFinalizedVnd, 6_000_000)

  // 6.4: Finance payables & statement decode canonical obligation totals
  clearCleanCoreSession()
  setCleanCoreAccessToken('fin-token')
  try {
    const payables = await listSupplierPayables({
      fetchImpl: async () => jsonResponse({
        items: [{
          supplierId: SUP_ID,
          supplierName: 'Nhà hàng Hải Sản',
          supplierKind: 'SERVICE_ACTIVITY',
          accruedPayableVnd: 75_000_000,
          approvedSettlementVnd: 65_000_000,
          paidVnd: 20_000_000,
          outstandingVnd: 45_000_000,
          unsettledAccruedVnd: 10_000_000,
          discrepancyVnd: 0,
          plannedCommittedVnd: 15_000_000,
          inProgressVnd: 5_000_000,
          pendingSettlementVnd: 10_000_000,
          outstandingFinalizedVnd: 45_000_000,
          totalOpenObligationVnd: 75_000_000,
          adjustmentVnd: 5_000_000,
          overdueFinalizedVnd: 0,
          unknownDueDateOutstandingVnd: 0,
        }],
        totalSuppliers: 1,
        page: 0,
        size: 20,
        totalAccruedPayableVnd: 75_000_000,
        totalPaidVnd: 20_000_000,
        totalOutstandingVnd: 45_000_000,
        totalFinalizedApprovedVnd: 65_000_000,
        totalFinalizedOutstandingVnd: 45_000_000,
        totalPendingSettlementVnd: 10_000_000,
        totalPlannedCommittedVnd: 15_000_000,
        totalInProgressVnd: 5_000_000,
        totalOpenObligationVnd: 75_000_000,
        totalDiscrepancyVnd: 0,
        totalOverdueFinalizedVnd: 0,
        totalUnknownDueDateOutstandingVnd: 0,
      }),
    })
    assert.equal(payables.hasCanonicalBreakdown, true)
    assert.equal(payables.totalFinalizedOutstandingVnd, 45_000_000)
    assert.equal(payables.items[0].pendingSettlementVnd, 10_000_000)

    const stmt = await getSupplierStatement({
      supplierId: SUP_ID,
      fetchImpl: async () => jsonResponse({
        supplierId: SUP_ID,
        supplierName: 'Nhà hàng Hải Sản',
        commercialGrossVnd: 75_000_000,
        commercialCommissionVnd: 10_000_000,
        commercialPayableVnd: 65_000_000,
        crewRentalPayableVnd: 0,
        totalPayableVnd: 65_000_000,
        approvedSettlementVnd: 65_000_000,
        paidVnd: 20_000_000,
        outstandingVnd: 45_000_000,
        plannedCommittedVnd: 15_000_000,
        inProgressVnd: 5_000_000,
        pendingSettlementVnd: 10_000_000,
        outstandingFinalizedVnd: 45_000_000,
        totalOpenObligationVnd: 75_000_000,
        adjustmentVnd: 5_000_000,
        discrepancyVnd: 0,
        settlements: [],
        obligationBreakdown: [{
          supplierId: SUP_ID,
          cruiseId: CRUISE_ID,
          cruiseCode: 'CR-01',
          cruiseStatus: 'COMPLETED',
          settlementType: 'SERVICE_COMMISSION',
          obligationStatus: 'FINALIZED_PARTIALLY_PAID',
          baseAmountVnd: 60_000_000,
          adjustmentVnd: 5_000_000,
          finalizedApprovedVnd: 65_000_000,
          paidVnd: 20_000_000,
          outstandingFinalizedVnd: 45_000_000,
          pendingSettlementVnd: 0,
          plannedCommittedVnd: 0,
          inProgressVnd: 0,
          totalOpenObligationVnd: 45_000_000,
          discrepancyVnd: 0,
        }],
      }),
    })
    assert.equal(stmt.hasCanonicalBreakdown, true)
    assert.equal(stmt.obligationBreakdown.length, 1)
    assert.equal(stmt.obligationBreakdown[0].adjustmentVnd, 5_000_000)
  } finally {
    clearCleanCoreSession()
  }
})

test('UI-V1 Item 7: Direct commercial rate creation & PATCH editing (IN_PLACE / SUCCESSOR_CREATED) + PR #160 error codes', async () => {
  assert.equal(isContractEligibleForDirectRate({ status: 'ACTIVE', validTo: '2027-06-30' }, '2026-12-31'), true)
  assert.equal(isContractEligibleForDirectRate({ status: 'DRAFT', validTo: '2027-06-30' }, '2026-12-31'), false)
  assert.equal(isContractEligibleForDirectRate({ status: 'ACTIVE', validTo: '2026-12-01' }, '2026-12-31'), false)

  const activeOnly = filterActiveOfferingsForDirectRate(
    [
      { id: OFF_ID, supplierId: SUP_ID, code: 'OFF-1', name: 'Spa', kind: 'SERVICE', locationType: 'ONBOARD', portId: null, status: 'ACTIVE', capacity: 10, durationMinutes: 60, revision: 1 },
      { id: RATE_ID, supplierId: SUP_ID, code: 'OFF-2', name: 'Draft', kind: 'SERVICE', locationType: 'ONBOARD', portId: null, status: 'DRAFT', capacity: 10, durationMinutes: 60, revision: 1 },
    ],
    ['ONBOARD_SERVICE'],
  )
  assert.equal(activeOnly.length, 1)
  assert.equal(activeOnly[0].id, OFF_ID)

  assert.equal(formatRateActivationModeVi('DIRECT'), 'Áp dụng trực tiếp')
  assert.equal(formatRateActivationModeVi('LEGACY_APPROVAL'), 'Bản phê duyệt trước đây')

  const decoded = decodeCommercialRate({
    id: RATE_ID,
    contract_id: CON_ID,
    offering_id: OFF_ID,
    price_vnd: 1_500_000,
    commission_rate: 0.15,
    effective_from: '2027-01-01',
    effective_to: '2027-06-30',
    status: 'APPROVED',
    revision: 2,
    activation_mode: 'DIRECT',
    edit_mode: 'SUCCESSOR_CREATED',
    predecessor_rate_id: CRUISE_ID,
  })
  assert.equal(decoded.activationMode, 'DIRECT')
  assert.equal(decoded.editMode, 'SUCCESSOR_CREATED')
  assert.equal(decoded.predecessorRateId, CRUISE_ID)

  // PATCH editContractRate sends exact CatalogInput.RateEdit body (including revision)
  clearCleanCoreSession()
  setCleanCoreAccessToken('sup-token')
  try {
    let sentMethod = ''
    let sentPath = ''
    let sentBody = null
    const updated = await editContractRate({
      contractId: CON_ID,
      rateId: RATE_ID,
      priceVnd: 1_800_000,
      commissionRate: 0.12,
      effectiveFrom: '2027-02-01',
      effectiveTo: '2027-06-30',
      revision: 2,
      fetchImpl: async (url, init) => {
        sentMethod = init.method
        sentPath = String(url)
        sentBody = JSON.parse(String(init.body))
        return jsonResponse({
          id: RATE_ID,
          contract_id: CON_ID,
          offering_id: OFF_ID,
          price_vnd: 1_800_000,
          commission_rate: 0.12,
          effective_from: '2027-02-01',
          effective_to: '2027-06-30',
          status: 'APPROVED',
          revision: 3,
          activation_mode: 'DIRECT',
          edit_mode: 'IN_PLACE',
        })
      },
    })
    assert.equal(sentMethod, 'PATCH')
    assert.match(sentPath, new RegExp(`/supplier/me/contracts/${CON_ID}/rates/${RATE_ID}$`))
    assert.deepEqual(sentBody, {
      priceVnd: 1_800_000,
      commissionRate: 0.12,
      effectiveFrom: '2027-02-01',
      effectiveTo: '2027-06-30',
      revision: 2,
    })
    assert.equal(updated.editMode, 'IN_PLACE')
  } finally {
    clearCleanCoreSession()
  }

  // PR #160 error code Vietnamese mapping
  for (const code of [
    'TEAM_SUPPLIER_INELIGIBLE',
    'TEAM_CAPABILITY_REQUIRED',
    'SUPPLIER_NOT_ACTIVE',
    'CONTRACT_NOT_ACTIVE',
    'OFFERING_NOT_ACTIVE',
    'SUPPLIER_CAPABILITY_REQUIRED',
    'RATE_DATE_OVERLAP',
    'RATE_EDIT_CONFLICT',
    'CODE_GENERATION_COLLISION',
  ]) {
    const msg = mapCleanCoreHttpMessage(409, 'default', code)
    assert.ok(msg.length > 10, `Expected non-empty Vietnamese copy for ${code}`)
    assert.equal(msg.includes(code), false, `Must never leak raw BE error code ${code}`)
  }
})

test('UI-V1 Item 8: Optional auto-generated code omits blank code on Products, Offerings, Crew Teams & Ship Activities', async () => {
  clearCleanCoreSession()
  setCleanCoreAccessToken('sup-token')
  try {
    let prodBody = null
    await createProduct({
      name: 'Cà phê muối Hạ Long',
      unit: 'ly',
      fetchImpl: async (_url, init) => {
        prodBody = JSON.parse(String(init.body))
        return jsonResponse({
          id: OFF_ID,
          supplier_id: SUP_ID,
          code: 'PRD-20261231-001',
          name: 'Cà phê muối Hạ Long',
          unit: 'ly',
          status: 'ACTIVE',
          revision: 0,
        }, 201)
      },
    })
    assert.equal('code' in prodBody, false, 'Blank product code must be omitted so BE auto-generates PRD-*')

    let offBody = null
    await createOffering({
      name: 'Massage đá nóng',
      kind: 'SERVICE',
      locationType: 'ONBOARD',
      fetchImpl: async (_url, init) => {
        offBody = JSON.parse(String(init.body))
        return jsonResponse({
          id: OFF_ID,
          supplier_id: SUP_ID,
          code: 'OFF-20261231-001',
          name: 'Massage đá nóng',
          kind: 'SERVICE',
          location_type: 'ONBOARD',
          status: 'ACTIVE',
          revision: 0,
        }, 201)
      },
    })
    assert.equal('code' in offBody, false, 'Blank offering code must be omitted so BE auto-generates OFF-*')

    let teamBody = null
    await proposeCrewTeam({
      supplierId: SUP_ID,
      contractId: CON_ID,
      code: '   ',
      name: 'Đội thuyền viên ca sáng',
      teamType: 'SHIP_CREW',
      headcount: 10,
      pricePerDayVnd: 12_000_000,
      fetchImpl: async (_url, init) => {
        teamBody = JSON.parse(String(init.body))
        return jsonResponse({
          id: RATE_ID,
          supplier_id: SUP_ID,
          contract_id: CON_ID,
          code: 'TEAM-20261231-001',
          name: 'Đội thuyền viên ca sáng',
          team_type: 'SHIP_CREW',
          headcount: 10,
          price_per_day_vnd: 12_000_000,
          status: 'PROPOSED',
          version: 1,
          revision: 0,
        }, 201)
      },
    })
    assert.equal('code' in teamBody, false, 'Blank crew team code must be omitted so BE auto-generates TEAM-*')
  } finally {
    clearCleanCoreSession()
  }

  const shipActSrc = readFileSync(new URL('../src/features/catalog-clean-core/ShipActivitiesPage.tsx', import.meta.url), 'utf8')
  assert.match(shipActSrc, /Mã hoạt động \(tùy chọn\)/)
  assert.match(shipActSrc, /Để trống để hệ thống tự sinh mã/)
})

test('BE PR #162 (5f91565f): V52 dueDate finalization & overdue display, V51 rate supersession, per-row shore revoke & /auth/me supplier metadata', async () => {
  // 1. BE-SETTLE-01 (V52): Finalize dueDate validation & wire contract
  assert.equal(
    validateSettlementFinalizeDueDate({ approvedAmountVnd: 1_000_000, dueDate: '', todayVnIso: '2027-01-01' }).ok,
    false,
  )
  assert.equal(
    validateSettlementFinalizeDueDate({ approvedAmountVnd: 1_000_000, dueDate: '2026-12-31', todayVnIso: '2027-01-01' }).ok,
    false,
  )
  assert.deepEqual(
    validateSettlementFinalizeDueDate({ approvedAmountVnd: 1_000_000, dueDate: '2027-01-15', todayVnIso: '2027-01-01' }),
    { ok: true, dueDate: '2027-01-15' },
  )
  assert.deepEqual(
    validateSettlementFinalizeDueDate({ approvedAmountVnd: 0, dueDate: '2027-01-15', todayVnIso: '2027-01-01' }),
    { ok: true, dueDate: null },
  )

  // Due-date badge semantics: UNKNOWN is NEVER rendered as on-time
  assert.deepEqual(formatDueDateStatusVi({ dueDateStatus: 'UNKNOWN', isOverdue: null, overdueDays: null }), {
    label: 'Chưa có hạn thanh toán',
    tone: 'neutral',
  })
  assert.deepEqual(formatDueDateStatusVi({ dueDate: '2026-12-25', dueDateStatus: 'OVERDUE', isOverdue: true, overdueDays: 7 }), {
    label: 'Quá hạn 7 ngày',
    tone: 'error',
  })
  assert.deepEqual(formatDueDateStatusVi({ dueDate: '2027-01-01', dueDateStatus: 'DUE_TODAY', isOverdue: false, overdueDays: 0 }), {
    label: 'Đến hạn hôm nay',
    tone: 'warning',
  })
  assert.deepEqual(formatDueDateStatusVi({ dueDate: '2027-01-15', dueDateStatus: 'NOT_DUE', isOverdue: false, overdueDays: 0 }), {
    label: 'Hạn 15/01/2027',
    tone: 'info',
  })
  assert.equal(formatDueDateStatusVi({ dueDateStatus: 'NOT_APPLICABLE' }), null)

  clearCleanCoreSession()
  setCleanCoreAccessToken('fin-token')
  try {
    let sentPositiveBody = null
    const finalizedPos = await finalizeSettlement({
      settlementId: RATE_ID,
      revision: 1,
      dueDate: '2027-01-15',
      fetchImpl: async (_url, init) => {
        sentPositiveBody = JSON.parse(String(init.body))
        return jsonResponse({
          id: RATE_ID,
          settlementCode: 'STL-2027-001',
          cruiseId: CRUISE_ID,
          supplierId: SUP_ID,
          settlementType: 'COMMERCIAL',
          status: 'FINALIZED',
          paymentProgressStatus: 'UNPAID',
          obligationStatus: 'FINALIZED_UNPAID',
          canRecordPayment: true,
          dueDate: '2027-01-15',
          dueDateStatus: 'NOT_DUE',
          isOverdue: false,
          overdueDays: 0,
          grossAmountVnd: 10_000_000,
          commissionAmountVnd: 1_000_000,
          payableAmountVnd: 9_000_000,
          adjustmentAmountVnd: 0,
          approvedAmountVnd: 9_000_000,
          paidAmountVnd: 0,
          outstandingAmountVnd: 9_000_000,
          revision: 2,
          lines: [],
          payments: [],
        })
      },
    })
    assert.deepEqual(sentPositiveBody, { revision: 1, dueDate: '2027-01-15' })
    assert.equal(finalizedPos.dueDate, '2027-01-15')
    assert.equal(finalizedPos.dueDateStatus, 'NOT_DUE')

    let sentZeroBody = null
    await finalizeSettlement({
      settlementId: RATE_ID,
      revision: 1,
      dueDate: null,
      fetchImpl: async (_url, init) => {
        sentZeroBody = JSON.parse(String(init.body))
        return jsonResponse({
          id: RATE_ID,
          settlementCode: 'STL-2027-002',
          cruiseId: CRUISE_ID,
          supplierId: SUP_ID,
          settlementType: 'COMMERCIAL',
          status: 'PAID',
          paymentProgressStatus: 'PAID',
          obligationStatus: 'ZERO_OBLIGATION',
          canRecordPayment: false,
          dueDate: null,
          dueDateStatus: 'NOT_APPLICABLE',
          isOverdue: false,
          overdueDays: 0,
          grossAmountVnd: 0,
          commissionAmountVnd: 0,
          payableAmountVnd: 0,
          adjustmentAmountVnd: 0,
          approvedAmountVnd: 0,
          paidAmountVnd: 0,
          outstandingAmountVnd: 0,
          revision: 2,
          lines: [],
          payments: [],
        })
      },
    })
    assert.deepEqual(sentZeroBody, { revision: 1 })
  } finally {
    clearCleanCoreSession()
  }

  for (const code of ['SETTLEMENT_DUE_DATE_REQUIRED', 'SETTLEMENT_DUE_DATE_INVALID']) {
    const msg = mapCleanCoreHttpMessage(400, 'default', code)
    assert.match(msg, /hạn thanh toán/i)
    assert.equal(msg.includes(code), false)
  }

  // 2. BE-RATE-01 (V51): Supersession metadata & helpers
  const supersededRate = decodeCommercialRate({
    id: RATE_ID,
    contract_id: CON_ID,
    offering_id: OFF_ID,
    price_vnd: 1_500_000,
    commission_rate: 0.15,
    effective_from: '2026-05-01',
    effective_to: '2027-01-01',
    original_effective_to: '2027-06-30',
    superseded_at: '2027-01-01T02:00:00Z',
    superseded_by: SUP_ID,
    status: 'APPROVED',
    revision: 3,
    activation_mode: 'LEGACY_APPROVAL',
    is_referenced: true,
    can_edit_in_place: false,
    can_supersede: false,
  })
  assert.equal(supersededRate.supersededAt, '2027-01-01T02:00:00Z')
  assert.equal(supersededRate.originalEffectiveTo, '2027-06-30')
  assert.equal(canRateBeEditedBySupplier(supersededRate, '2027-01-01'), false)

  const legacyEditable = decodeCommercialRate({
    id: RATE_ID,
    contract_id: CON_ID,
    offering_id: OFF_ID,
    price_vnd: 1_500_000,
    commission_rate: 0.15,
    effective_from: '2026-05-01',
    effective_to: '2027-06-30',
    status: 'APPROVED',
    revision: 1,
    activation_mode: 'LEGACY_APPROVAL',
    is_referenced: true,
    can_edit_in_place: false,
    can_supersede: true,
  })
  assert.equal(canRateBeEditedBySupplier(legacyEditable, '2027-01-01'), true)
  assert.equal(resolveRateEditModeKind(legacyEditable), 'SUPERSEDE')
  assert.equal(addDaysLocalDate('2026-12-31', 1), '2027-01-01')

  // 3. BE-SHORE-01: Per-row canRevoke & revokeBlocker
  assert.equal(canRevokeShoreConfirmationRow({ status: 'CONFIRMED', canRevoke: false }, true), false)
  assert.equal(canRevokeShoreConfirmationRow({ status: 'CONFIRMED', canRevoke: true }, false), true)
  assert.equal(canRevokeShoreConfirmationRow({ status: 'CONFIRMED' }, true), true)
  assert.match(formatShoreActionBlockerVi('NO_ELIGIBLE_SHORE_OFFERING'), /hoạt động trên bờ/)
  assert.match(formatShoreActionBlockerVi('CRUISE_NOT_DRAFT'), /Bản nháp/)

  // 4. BE-AUTH-01: Live /auth/me supplier metadata & COMBINED kind nav
  const identity = decodeCleanCoreIdentity({
    id: RATE_ID,
    username: 'sup-crew-01',
    role: 'SUPPLIER',
    supplierId: SUP_ID,
    fleetCapabilities: [],
    supplierKind: 'CREW',
    supplierStatus: 'ACTIVE',
    supplierCapabilities: ['SHIP_CREW', 'HOUSEKEEPING_CREW'],
    allowedTeamTypes: ['SHIP_CREW', 'HOUSEKEEPING_CREW'],
    canCreateTeam: true,
  })
  assert.equal(identity.supplierKind, 'CREW')
  assert.equal(identity.canCreateTeam, true)
  assert.deepEqual(identity.allowedTeamTypes, ['SHIP_CREW', 'HOUSEKEEPING_CREW'])

  const combinedNav = filterSupplierNavGroups(getCleanCoreNavGroups('SUPPLIER'), {
    kind: 'COMBINED',
    capabilities: ['ONBOARD_SERVICE', 'SHORE_ACTIVITY', 'SHIP_CREW'],
    canCreateTeam: true,
  }).flatMap(g => g.items.map(i => i.to))
  assert.equal(combinedNav.includes('/supplier/teams'), true)
  assert.equal(combinedNav.includes('/supplier/shore-confirmations'), true)
  assert.equal(combinedNav.includes('/supplier/offerings'), true)

  const finPageSrc = readFileSync(new URL('../src/features/finance-clean-core/FinanceOperationsPage.tsx', import.meta.url), 'utf8')
  assert.match(finPageSrc, /fin-finalize-due-date/)
  assert.match(finPageSrc, /validateSettlementFinalizeDueDate/)
  assert.match(finPageSrc, /formatDueDateStatusVi/)
})

test('BE PR #163 (9cedd7e7): OPS read-only templates & port operations + stop-type actual-event sequence rules', () => {
  // Departure port (seq 1 of 4): ACTUAL_DEPARTURE allowed directly without ACTUAL_ARRIVAL
  const depStop = evaluateAllowedActualStopEvents(
    { seq: 1, actualArrivalAt: null, actualDisembarkAt: null, actualReturnToShipAt: null, actualDepartureAt: null },
    4,
  )
  assert.equal(depStop.stopKind, 'DEPARTURE')
  assert.equal(depStop.allowedTypes.includes('ACTUAL_DEPARTURE'), true)
  assert.equal(depStop.recommendedNext, 'ACTUAL_DEPARTURE')

  // Intermediate port (seq 2 of 4) before arrival -> only ACTUAL_ARRIVAL
  const midBeforeArr = evaluateAllowedActualStopEvents(
    { seq: 2, actualArrivalAt: null, actualDisembarkAt: null, actualReturnToShipAt: null, actualDepartureAt: null },
    4,
  )
  assert.deepEqual(midBeforeArr.allowedTypes, ['ACTUAL_ARRIVAL'])
  assert.equal(midBeforeArr.recommendedNext, 'ACTUAL_ARRIVAL')

  // Intermediate port after arrival (no disembark) -> DISEMBARK & DEPARTURE valid
  const midAfterArr = evaluateAllowedActualStopEvents(
    { seq: 2, actualArrivalAt: '2027-01-01T08:00:00Z', actualDisembarkAt: null, actualReturnToShipAt: null, actualDepartureAt: null },
    4,
  )
  assert.equal(midAfterArr.allowedTypes.includes('ACTUAL_DISEMBARK'), true)
  assert.equal(midAfterArr.allowedTypes.includes('ACTUAL_DEPARTURE'), true)
  assert.equal(midAfterArr.allowedTypes.includes('ACTUAL_RETURN_TO_SHIP'), false)

  // Intermediate port after disembark without return -> blocks DEPARTURE, requires RETURN_TO_SHIP
  const midAfterDis = evaluateAllowedActualStopEvents(
    { seq: 2, actualArrivalAt: '2027-01-01T08:00:00Z', actualDisembarkAt: '2027-01-01T08:30:00Z', actualReturnToShipAt: null, actualDepartureAt: null },
    4,
  )
  assert.equal(midAfterDis.allowedTypes.includes('ACTUAL_DEPARTURE'), false)
  assert.equal(midAfterDis.allowedTypes.includes('ACTUAL_RETURN_TO_SHIP'), true)
  assert.equal(midAfterDis.recommendedNext, 'ACTUAL_RETURN_TO_SHIP')

  // Final port (seq 4 of 4) -> ACTUAL_DEPARTURE strictly disallowed
  const finalStop = evaluateAllowedActualStopEvents(
    { seq: 4, actualArrivalAt: '2027-01-03T10:00:00Z', actualDisembarkAt: null, actualReturnToShipAt: null, actualDepartureAt: null },
    4,
  )
  assert.equal(finalStop.stopKind, 'FINAL')
  assert.equal(finalStop.allowedTypes.includes('ACTUAL_DEPARTURE'), false)
  assert.ok(finalStop.disallowedReasons.ACTUAL_DEPARTURE)

  for (const code of [
    'ACTUAL_ARRIVAL_REQUIRED',
    'ACTUAL_DISEMBARK_REQUIRED',
    'ACTUAL_RETURN_TO_SHIP_REQUIRED',
    'FINAL_PORT_DEPARTURE_NOT_ALLOWED',
  ]) {
    const msg = mapCleanCoreHttpMessage(422, 'default', code)
    assert.ok(msg.length > 15)
    assert.equal(msg.includes(code), false)
  }

  // RBAC source contracts: OPS read-only on Templates & Port Operations
  const tplSrc = readFileSync(new URL('../src/features/planning-clean-core/TemplatesPage.tsx', import.meta.url), 'utf8')
  assert.match(tplSrc, /const canManageTemplates = basePath === '\/cm\/templates'/)
  const portOpsSrc = readFileSync(new URL('../src/features/planning-clean-core/PortOperationsWorkspacePage.tsx', import.meta.url), 'utf8')
  assert.match(portOpsSrc, /const canWrite = actorRole === 'STAFF_MANAGER'/)
  assert.doesNotMatch(portOpsSrc, /const canWrite = \(actorRole === 'STAFF_MANAGER' \|\| actorRole === 'OPERATIONS_MANAGER'\)/)
})
