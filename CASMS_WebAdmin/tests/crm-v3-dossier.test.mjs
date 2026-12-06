import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  decimalText,
  economicsWarnings,
  formatMoney,
  multiplyDecimals,
  readDecimalInput,
  supplyComponents,
} from '../src/features/cruises/model/crm-v3-economics.ts'
import {
  commercialSubmission,
  isInitialPlanSubmission,
  submittedSaleScope,
  supportsCommercialScope,
} from '../src/features/cruises/model/crm-commercial-scope.ts'
import {
  decodePlan,
  evaluateDecisionEvidence,
  expectedEventAction,
} from '../src/features/cruises/api/mainflow-api.ts'
import { planEvidence } from '../src/features/cruises/model/plan-evidence.ts'

const CRUISE_ID = '11111111-1111-4111-8111-111111111111'
const USER_ID = '22222222-2222-4222-8222-222222222222'
const OTHER_USER_ID = '33333333-3333-4333-8333-333333333333'
const OFFER_ID = '44444444-4444-4444-8444-444444444444'
const TEMPLATE_ID = '55555555-5555-4555-8555-555555555555'
const PRICE_ID = '66666666-6666-4666-8666-666666666666'
const REQUEST_ID = '77777777-7777-4777-8777-777777777777'

function makePlan(overrides = {}) {
  return {
    unifiedPackageReview: true,
    cruisePackagePricing: true,
    cruiseId: CRUISE_ID,
    revision: 5,
    submittedRevision: null,
    cruiseCode: 'CR-V3-001',
    cruiseName: 'V3 Commercial Cruise',
    shipId: '88888888-8888-4888-8888-888888888888',
    shipName: 'Ocean Star',
    departureDatetime: '2027-06-01T08:00:00Z',
    submittedByName: null,
    planStatus: 'DRAFT',
    submittedBy: null,
    submittedAt: null,
    reviewedBy: null,
    reviewedAt: null,
    reason: null,
    submittedSnapshot: null,
    fingerprint: 'fp-v3-rev5',
    readyStatus: 'NOT_READY',
    readyBy: null,
    readyAt: null,
    planBlockers: ['FARE_PLAN_SELECTION_REQUIRED'],
    readyBlockers: [],
    allowedActions: ['SUBMIT'],
    windows: {
      expectedRevision: 2,
      bookingOpensAt: '2027-05-01T00:00:00Z',
      bookingClosesAt: '2027-05-30T00:00:00Z',
      guidanceOpensAt: '2027-05-25T00:00:00Z',
      guidanceClosesAt: '2027-06-01T00:00:00Z',
    },
    recentEvents: [],
    staffingApproval: {
      requestId: REQUEST_ID,
      status: 'SHIP_REVIEWED',
      revision: 4,
      workflowVersion: 'V3',
    },
    ...overrides,
  }
}

function validCabinOnlySnapshot(overrides = {}) {
  return {
    plannedSaleScope: 'CABIN_ONLY',
    cruise: {
      cruise_id: CRUISE_ID,
      cruise_code: 'CR-V3-001',
      sale_currency: 'VND',
      operating_budget_vnd: '150000000',
    },
    packageEvidence: [],
    saleTerms: {
      tax: { applicability: 'APPLICABLE', value: 0.1, evidence: 'VAT 10%' },
      portFee: { applicability: 'APPLICABLE', value: 80000, evidence: 'Port fee' },
    },
    roomRatesV3: [
      {
        cabin_type: 'BALCONY',
        nights: 3,
        nightly_reference_vnd: '1000000',
        room_amount_vnd: '3300000',
        rate_source: 'PROPOSAL',
        proposal_revision: 1,
        reason: 'Điều chỉnh mùa cao điểm',
        stale: false,
      },
      {
        cabin_type: 'INTERIOR',
        nights: 3,
        nightly_reference_vnd: '700000',
        room_amount_vnd: '2100000',
        rate_source: 'REFERENCE',
        proposal_revision: null,
        reason: null,
        stale: false,
      },
    ],
    ...overrides,
  }
}

function validWholeCruiseSnapshot(overrides = {}) {
  return {
    cruise: {
      cruise_id: CRUISE_ID,
      cruise_code: 'CR-V3-001',
      sale_currency: 'VND',
    },
    packageEvidence: [
      {
        offer: {
          offer_id: OFFER_ID,
          cruise_id: CRUISE_ID,
          template_version_id: TEMPLATE_ID,
          logical_category: 'STANDARD',
          logical_category_id: '99999999-9999-4999-8999-999999999999',
          max_sale_quantity: 50,
          max_cabins: 25,
        },
        template: {
          template_version_id: TEMPLATE_ID,
          name: 'Gói Tiêu Chuẩn',
          version_number: 1,
        },
        price: {
          price_revision_id: PRICE_ID,
          offer_id: OFFER_ID,
          template_version_id: TEMPLATE_ID,
          revision_number: 1,
          amount: '5000000',
          currency_code: 'VND',
          price_unit: 'PERSON',
          created_by: USER_ID,
        },
        benefits: [],
        bindings: [],
      },
    ],
    saleTerms: {
      tax: { applicability: 'APPLICABLE', value: 0.1, evidence: 'VAT 10%' },
      portFee: { applicability: 'APPLICABLE', value: 80000, evidence: 'Port fee' },
    },
    ...overrides,
  }
}

test('DOS05-DOS10: economics decimal precision, warnings, and supply cost separation', () => {
  assert.equal(decimalText('12500000.5000'), '12500000.5000')
  assert.equal(multiplyDecimals('1500000.25', '3'), '4500000.75')
  assert.equal(readDecimalInput('123456789012345.1234', 15, 4), '123456789012345.1234')
  assert.equal(readDecimalInput('0', 19, 0), null)
  assert.equal(readDecimalInput('3300000', 19, 0), '3300000')
  assert.match(formatMoney('5000000', 'VND'), /5\.000\.000\s₫/)
  assert.match(formatMoney('1200', 'USD'), /1\.200\sUSD/)
  assert.equal(supplyComponents.ALL_IN, 'Chi phí trọn gói')
  assert.equal(supplyComponents.DIRECT_NON_LABOR, 'Chi phí trực tiếp ngoài nhân công')

  const warnings = economicsWarnings(
    {
      status: 'NO_FINITE_BREAK_EVEN',
      passengers: 15,
      minimumOperationalPassengers: 20,
      fixedVnd: '100000000',
      variablePerPassengerVnd: '2000000',
      projectedCostVnd: '180000000',
      contributionVnd: '-100000',
      breakEvenPassengers: '250',
      requiredAverageNetVnd: '12000000',
    },
    200,
    '150000000',
  )
  assert.equal(warnings.length, 5)
  assert.ok(warnings.some(w => w.includes('hòa vốn hữu hạn')))
  assert.ok(warnings.some(w => w.includes('ngân sách vận hành')))
})

test('DOS15-DOS17: commercialScope rules for CABIN_ONLY vs WHOLE_CRUISE and V2 preservation', () => {
  const plan = makePlan()
  assert.equal(supportsCommercialScope(plan), true)
  assert.equal(isInitialPlanSubmission('DRAFT'), true)
  assert.equal(isInitialPlanSubmission('SUBMITTED'), false)

  // CABIN_ONLY with 0 fares + VND removes FARE_PLAN_SELECTION_REQUIRED
  const cabinOk = commercialSubmission(plan, {
    scope: 'CABIN_ONLY',
    fareCount: 0,
    currency: 'VND',
    current: true,
  })
  assert.equal(cabinOk.saleScope, 'CABIN_ONLY')
  assert.deepEqual(cabinOk.blockers, [])

  // CABIN_ONLY with selected fare -> blocked with CABIN_ONLY_FARE_SELECTION_NOT_ALLOWED
  const cabinWithFare = commercialSubmission(plan, {
    scope: 'CABIN_ONLY',
    fareCount: 1,
    currency: 'VND',
    current: true,
  })
  assert.equal(cabinWithFare.saleScope, undefined)
  assert.ok(cabinWithFare.blockers.includes('CABIN_ONLY_FARE_SELECTION_NOT_ALLOWED'))

  // CABIN_ONLY with non-VND -> blocked with CABIN_ONLY_V3_VND_REQUIRED
  const cabinUsd = commercialSubmission(plan, {
    scope: 'CABIN_ONLY',
    fareCount: 0,
    currency: 'USD',
    current: true,
  })
  assert.equal(cabinUsd.saleScope, undefined)
  assert.ok(cabinUsd.blockers.includes('CABIN_ONLY_V3_VND_REQUIRED'))

  // WHOLE_CRUISE preserves FARE_PLAN_SELECTION_REQUIRED blocker
  const whole = commercialSubmission(plan, {
    scope: 'WHOLE_CRUISE',
    fareCount: 0,
    currency: 'VND',
    current: true,
  })
  assert.equal(whole.saleScope, 'WHOLE_CRUISE')
  assert.ok(whole.blockers.includes('FARE_PLAN_SELECTION_REQUIRED'))

  // Legacy V2 plan does not expose V3 commercial scope
  const v2Plan = makePlan({
    staffingApproval: { requestId: REQUEST_ID, status: 'HR_SUBMITTED', revision: 2, workflowVersion: 'V2' },
  })
  assert.equal(supportsCommercialScope(v2Plan), false)
})

test('DOS20-DOS26: evaluateDecisionEvidence covers initial/supplement submit, withdraw, and recovery outcomes', () => {
  assert.equal(expectedEventAction('submit', 'initial'), 'SUBMIT')
  assert.equal(expectedEventAction('submit', 'supplement'), 'SUPPLEMENT_PREPARATION')
  assert.equal(expectedEventAction('withdraw', null), 'WITHDRAW')

  const intent = {
    cruiseId: CRUISE_ID,
    userId: USER_ID,
    action: 'submit',
    expectedPlanRevision: 5,
    submittedRevision: null,
    fingerprint: 'fp-v3-rev5',
    beforePlanStatus: 'DRAFT',
    beforeReadyStatus: 'NOT_READY',
    reason: '',
    submissionMode: 'initial',
    saleScope: 'CABIN_ONLY',
    pendingPreparationCodes: ['CRM_DOSSIER'],
    preparationRevisions: { CRM_DOSSIER: 1 },
    recallPackages: false,
    recallSaleTerms: false,
  }

  // Confirmed CABIN_ONLY submission at rev 6
  const confirmed = makePlan({
    revision: 6,
    submittedRevision: 6,
    planStatus: 'SUBMITTED',
    submittedSnapshot: validCabinOnlySnapshot(),
    recentEvents: [{ eventId: 'ev-1', revision: 6, action: 'SUBMIT', actorId: USER_ID, reason: null, occurredAt: '2027-05-01T10:00:00Z' }],
  })
  assert.equal(evaluateDecisionEvidence(confirmed, intent).outcome, 'CONFIRMED')

  // Scope mismatch -> CONFLICTING_RESULT
  const wrongScope = makePlan({
    revision: 6,
    submittedRevision: 6,
    planStatus: 'SUBMITTED',
    submittedSnapshot: validWholeCruiseSnapshot(),
    recentEvents: [{ eventId: 'ev-1', revision: 6, action: 'SUBMIT', actorId: USER_ID, reason: null, occurredAt: '2027-05-01T10:00:00Z' }],
  })
  assert.equal(evaluateDecisionEvidence(wrongScope, intent).outcome, 'CONFLICTING_RESULT')

  // Concurrent actor at rev 6 -> CONFLICTING_RESULT
  const otherActor = makePlan({
    revision: 6,
    submittedRevision: 6,
    planStatus: 'SUBMITTED',
    submittedSnapshot: validCabinOnlySnapshot(),
    recentEvents: [{ eventId: 'ev-1', revision: 6, action: 'SUBMIT', actorId: OTHER_USER_ID, reason: null, occurredAt: '2027-05-01T10:00:00Z' }],
  })
  assert.equal(evaluateDecisionEvidence(otherActor, intent).outcome, 'CONFLICTING_RESULT')

  // Unchanged revision -> NOT_APPLIED
  assert.equal(evaluateDecisionEvidence(makePlan({ revision: 5 }), intent).outcome, 'NOT_APPLIED')

  // Advanced revision without matching event -> UNRESOLVED
  assert.equal(evaluateDecisionEvidence(makePlan({ revision: 7, recentEvents: [] }), intent).outcome, 'UNRESOLVED')
})

test('DOS27-DOS28: snapshot integrity for V3 CABIN_ONLY, WHOLE_CRUISE, stale room rates, and legacy snapshots', () => {
  const cabinEvidence = planEvidence(validCabinOnlySnapshot())
  assert.equal(cabinEvidence.saleScope, 'CABIN_ONLY')
  assert.equal(cabinEvidence.roomsValid, true)
  assert.equal(cabinEvidence.valid, true)

  // Stale room rate invalidates CABIN_ONLY evidence
  const staleSnap = validCabinOnlySnapshot({
    roomRatesV3: [
      {
        cabin_type: 'BALCONY',
        nights: 3,
        nightly_reference_vnd: '1000000',
        room_amount_vnd: '3300000',
        rate_source: 'PROPOSAL',
        proposal_revision: 1,
        reason: 'Điều chỉnh',
        stale: true,
      },
    ],
  })
  assert.equal(planEvidence(staleSnap).roomsValid, false)
  assert.equal(planEvidence(staleSnap).valid, false)

  // Legacy/WHOLE_CRUISE snapshot without roomRatesV3 remains valid
  const legacyWhole = validWholeCruiseSnapshot()
  assert.equal(submittedSaleScope(legacyWhole), null)
  assert.equal(planEvidence(legacyWhole).valid, true)

  // decodePlan accepts CABIN_ONLY submittedSnapshot with empty packageEvidence
  const decodedCabin = decodePlan(
    makePlan({
      revision: 6,
      submittedRevision: 6,
      planStatus: 'SUBMITTED',
      submittedSnapshot: validCabinOnlySnapshot(),
      staffingApproval: { requestId: REQUEST_ID, status: 'PLANNER_CONFIRMED', revision: 5, workflowVersion: 'V3' },
    }),
    CRUISE_ID,
  )
  assert.equal(decodedCabin.planStatus, 'SUBMITTED')
  assert.equal(decodedCabin.staffingApproval?.status, 'PLANNER_CONFIRMED')
})

test('DOS01-DOS30 source contracts: no CRM /insurance call, no separate PLANNER_CONFIRMED transition, currency/ALL_IN disclaimers & If-Match', () => {
  const crmWorkspace = readFileSync(new URL('../src/features/cruises/components/CrmCruiseWorkspace.tsx', import.meta.url), 'utf8')
  const crmApi = readFileSync(new URL('../src/features/cruises/api/crm-v3-api.ts', import.meta.url), 'utf8')
  const supplySummary = readFileSync(new URL('../src/features/cruises/components/CrmV3SupplySummary.tsx', import.meta.url), 'utf8')
  const planReview = readFileSync(new URL('../src/features/cruises/components/CruisePlanReview.tsx', import.meta.url), 'utf8')
  const opsSummary = readFileSync(new URL('../src/features/cruises/components/OpsV3ReviewSummary.tsx', import.meta.url), 'utf8')
  const planSnapshot = readFileSync(new URL('../src/features/cruises/components/PlanSnapshot.tsx', import.meta.url), 'utf8')

  // CRM never calls /insurance endpoint directly
  assert.equal(crmWorkspace.includes('/insurance'), false)
  assert.equal(crmApi.includes('/insurance'), false)

  // CRM regulation save uses If-Match header
  assert.ok(crmApi.includes('ifMatch: revision'))

  // Supply summary explicitly separates currency & ALL_IN and does not add into economics forecast
  assert.ok(supplySummary.includes('ALL_IN đã gồm nhân công'))
  assert.ok(supplySummary.includes('chưa được cộng vào dự báo kinh tế'))

  // CruisePlanReview does not issue a separate staffing transition for PLANNER_CONFIRMED
  assert.equal(planReview.includes('staffingApi.transition'), false)
  assert.ok(planReview.includes('mainflowApi.action'))

  // PlanSnapshot & OpsV3ReviewSummary render V3 snapshot fields without fabricating legacy data
  assert.ok(planSnapshot.includes('roomRatesV3'))
  assert.ok(planSnapshot.includes('roomPriceProposals'))
  assert.ok(planSnapshot.includes('privateRegulation'))
  assert.ok(opsSummary.includes('OpsV3ProgramPrices'))
  assert.ok(opsSummary.includes('submittedRevision'))
})
