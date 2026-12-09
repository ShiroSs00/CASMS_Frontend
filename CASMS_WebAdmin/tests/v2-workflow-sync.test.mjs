import test from 'node:test'
import assert from 'node:assert/strict'
import { ApiError } from '../src/shared/api/index.ts'
import { businessErrorMessage } from '../src/shared/api/business-errors.ts'
import { cruiseContextReturn } from '../src/shared/lib/cruise-context.ts'
import {
  staffingApi,
  staffingError,
  staffingStatusLabel,
} from '../src/features/cruises/staffing/staffing-api.ts'
import { buildAsmPackageLink, parsePackageBenefitUnboundErrors } from '../src/features/cruises/model/package-benefit-errors.ts'
import { crmV3StatusLabel } from '../src/features/cruises/model/crm-v3-workflow.ts'
import { isShipManagerActionableStaffing } from '../src/features/cruises/staffing/ship-operations-model.ts'

const CRUISE_ID = '11111111-1111-4111-8111-111111111111'
const OFFER_A = '22222222-2222-4222-8222-222222222222'
const OFFER_B = '33333333-3333-4333-8333-333333333333'
const BENEFIT_1 = '44444444-4444-4444-8444-444444444444'
const BENEFIT_2 = '55555555-5555-4555-8555-555555555555'

function makeRequest(overrides = {}) {
  return {
    id: 'req-1',
    cruiseId: CRUISE_ID,
    cruiseCode: 'CR-V2',
    cruiseName: 'Test V2 Cruise',
    departure: '2026-12-20T08:00:00Z',
    returning: '2026-12-22T08:00:00Z',
    status: 'HR_SUBMITTED',
    revision: 3,
    workflowVersion: 'V2',
    requirements: [],
    ...overrides,
  }
}

test('[HF01][migration] retired standalone actions fail closed without a network write', async t => {
  let writes = 0
  t.mock.method(globalThis, 'fetch', async () => { writes++; throw new Error('Unexpected network') })
  for (const workflowVersion of ['LEGACY', 'V2', 'V3']) {
    for (const action of ['PLANNER_CONFIRMED', 'OPS_APPROVED', 'OPS_RETURN_CRM', 'SHIP_CONFIRMED', 'RETURNED', 'SEND_TO_HR', 'HR_SUBMITTED', 'HR_RETURN_SHIP']) {
      await assert.rejects(staffingApi.transition(makeRequest({ workflowVersion }), action), error => error instanceof ApiError && error.status === 409)
    }
  }
  assert.equal(writes, 0)
})

test('[HF01][migration] V3 labels use current workflow; historical snapshots stay read-only', () => {
  assert.equal(staffingStatusLabel(makeRequest({ workflowVersion: 'V3', status: 'PLANNER_CONFIRMED' })), crmV3StatusLabel('PLANNER_CONFIRMED'))
  for (const workflowVersion of ['LEGACY', 'V2']) {
    assert.match(staffingStatusLabel(makeRequest({ workflowVersion })), /Chỉ xem/)
    assert.equal(isShipManagerActionableStaffing(makeRequest({ workflowVersion, status: 'PENDING_SHIP_REVIEW' })), false)
  }
  assert.equal(isShipManagerActionableStaffing(makeRequest({ workflowVersion: 'V3', status: 'PENDING_SHIP_REVIEW' })), true)
})

test('[MOCKED][V2-AC03] PACKAGE_BENEFIT_UNBOUND parses both nested and top-level errors and avoids random offer guessing', () => {
  const offers = [
    {
      offer: { id: OFFER_A },
      template: {
        version: { name: 'Gói Ocean View' },
        benefits: [{ id: BENEFIT_1 }],
      },
    },
    {
      offer: { id: OFFER_B },
      template: {
        version: { name: 'Gói Suite' },
        benefits: [{ id: BENEFIT_2 }],
      },
    },
  ]

  // 1. Nested inside ITINERARY_PROGRAMS_INCOMPLETE (BE 4278f9bf shape)
  const nestedError = new ApiError('Chương trình chưa hoàn tất.', 409, 'ITINERARY_PROGRAMS_INCOMPLETE', {
    issues: [
      {
        code: 'PACKAGE_BENEFIT_UNBOUND',
        itemType: 'PACKAGE_BENEFIT',
        itemId: BENEFIT_1,
        message: 'Liên kết quyền lợi với chương trình chuyến cho gói: Gói Ocean View',
      },
      {
        code: 'ACTIVITY_MISSING_AREA',
        message: 'Hoạt động Gala Dinner chưa chọn khu vực.',
      },
    ],
  })

  const parsedNested = parsePackageBenefitUnboundErrors(nestedError, offers)
  assert.equal(parsedNested.unboundGroups.length, 1)
  assert.equal(parsedNested.unboundGroups[0].offerId, OFFER_A)
  assert.equal(parsedNested.unboundGroups[0].ambiguous, false)
  assert.equal(
    buildAsmPackageLink(CRUISE_ID, parsedNested.unboundGroups[0].offerId),
    `/asm/preparation/${CRUISE_ID}/packages?offerId=${OFFER_A}`,
  )
  assert.deepEqual(parsedNested.otherIssues, ['Hoạt động Gala Dinner chưa chọn khu vực.'])

  // 2. Ambiguous: same benefitId appears in two offers -> must NOT guess an offerId
  const duplicateOffers = [
    { offer: { id: OFFER_A }, template: { version: { name: 'Gói Ocean View' }, benefits: [{ id: BENEFIT_1 }] } },
    { offer: { id: OFFER_B }, template: { version: { name: 'Gói Ocean View' }, benefits: [{ id: BENEFIT_1 }] } },
  ]
  const parsedAmbiguous = parsePackageBenefitUnboundErrors(nestedError, duplicateOffers)
  assert.equal(parsedAmbiguous.unboundGroups.length, 1)
  assert.equal(parsedAmbiguous.unboundGroups[0].offerId, null)
  assert.equal(parsedAmbiguous.unboundGroups[0].ambiguous, true)
  assert.equal(
    buildAsmPackageLink(CRUISE_ID, parsedAmbiguous.unboundGroups[0].offerId),
    `/asm/preparation/${CRUISE_ID}/packages`,
  )

  // 3. Top-level PACKAGE_BENEFIT_UNBOUND
  const topLevelError = new ApiError('Liên kết quyền lợi với chương trình chuyến cho gói: Gói Suite', 409, 'PACKAGE_BENEFIT_UNBOUND', {
    benefitId: BENEFIT_2,
  })
  const parsedTop = parsePackageBenefitUnboundErrors(topLevelError, offers)
  assert.equal(parsedTop.unboundGroups.length, 1)
  assert.equal(parsedTop.unboundGroups[0].offerId, OFFER_B)
})

test('[MOCKED][V2-AC09] STAFF_VOYAGE_SERVICE_CONFLICT and V2 business error codes map to clear Vietnamese copy', () => {
  const conflict = new ApiError('Nhân viên đã được phân công cho dịch vụ khác trên chuyến này.', 409, 'STAFF_VOYAGE_SERVICE_CONFLICT')
  assert.match(staffingError(conflict), /một dịch vụ trong cùng chuyến/)
  assert.match(businessErrorMessage('STAFF_VOYAGE_SERVICE_CONFLICT', ''), /một dịch vụ trong cùng chuyến/)
  assert.match(businessErrorMessage('STAFFING_REVIEW_IN_CRUISE_PLAN', ''), /hồ sơ chuyến khởi hành/)
  assert.match(businessErrorMessage('STAFFING_HR_SUBMISSION_REQUIRED', ''), /Quản lý nhân sự/)
  assert.match(businessErrorMessage('PACKAGE_BENEFIT_UNBOUND', ''), /liên kết với chương trình chuyến/)
})

test('[MOCKED][V2-AC03] cruiseContextReturn preserves valid offerId for ASM packages deep-link', () => {
  const valid = cruiseContextReturn(
    `/asm/preparation/${CRUISE_ID}/packages?offerId=${OFFER_A}`,
    CRUISE_ID,
  )
  assert.equal(valid, `/asm/preparation/${CRUISE_ID}/packages?offerId=${OFFER_A}`)

  const invalidOffer = cruiseContextReturn(
    `/admin/cruises/${CRUISE_ID}?work=program&asmTab=packages&offerId=not-a-uuid`,
    CRUISE_ID,
  )
  assert.equal(invalidOffer, `/asm/preparation/${CRUISE_ID}/packages`)
})
