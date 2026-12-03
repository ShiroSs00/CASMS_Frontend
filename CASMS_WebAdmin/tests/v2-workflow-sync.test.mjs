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
import {
  buildAsmPackageLink,
  FORBIDDEN_V2_STAFFING_ACTIONS,
  getV2DossierLink,
  isForbiddenV2StaffingAction,
  isOpsActionableStaffingRequest,
  isV2HistoricalStatus,
  isVoyageServiceConflictError,
  parsePackageBenefitUnboundErrors,
} from '../src/features/cruises/staffing/v2-workflow.ts'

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

test('[MOCKED][V2-AC01/05/07] V2 transition guard blocks forbidden standalone actions client-side without network call', async () => {
  const v2Req = makeRequest({ workflowVersion: 'V2', status: 'HR_SUBMITTED' })
  for (const action of ['PLANNER_CONFIRMED', 'OPS_APPROVED', 'OPS_RETURN_CRM', 'SHIP_CONFIRMED', 'RETURNED', 'SEND_TO_HR']) {
    assert.equal(FORBIDDEN_V2_STAFFING_ACTIONS.has(action), true)
    assert.equal(isForbiddenV2StaffingAction(v2Req, action), true)
    await assert.rejects(
      () => staffingApi.transition(v2Req, action),
      err => err instanceof ApiError && err.status === 409 && err.code === 'STAFFING_REVIEW_IN_CRUISE_PLAN',
    )
  }

  // Allowed V2 actions are NOT blocked by the guard
  for (const allowed of ['SHIP_CHECKED', 'HR_SUBMITTED', 'SHIP_RETURN_ASM', 'HR_RETURN_SHIP', 'CRM_RETURN_HR', 'CRM_RETURN_SHIP']) {
    assert.equal(isForbiddenV2StaffingAction(v2Req, allowed), false)
  }

  // LEGACY workflow retains full action union
  const legacyReq = makeRequest({ workflowVersion: 'LEGACY', status: 'HR_SUBMITTED' })
  for (const action of ['PLANNER_CONFIRMED', 'OPS_APPROVED', 'OPS_RETURN_CRM', 'SHIP_CONFIRMED', 'RETURNED', 'SEND_TO_HR']) {
    assert.equal(isForbiddenV2StaffingAction(legacyReq, action), false)
  }
})

test('[MOCKED][V2-AC05] V2 HR_SUBMITTED uses exact Vietnamese label and routes CRM to Cruise Plan dossier', () => {
  const v2HrSubmitted = makeRequest({ workflowVersion: 'V2', status: 'HR_SUBMITTED' })
  assert.equal(staffingStatusLabel(v2HrSubmitted), 'Chờ Quản lý lịch trình rà soát hồ sơ')

  const legacyHrSubmitted = makeRequest({ workflowVersion: 'LEGACY', status: 'HR_SUBMITTED' })
  assert.equal(staffingStatusLabel(legacyHrSubmitted), 'Chờ Quản lý tàu xác nhận')

  const crmLink = getV2DossierLink(v2HrSubmitted, 'CRM')
  assert.ok(crmLink)
  assert.equal(crmLink.label, 'Mở hồ sơ chuyến')
  assert.equal(crmLink.to, `/admin/cruises/${CRUISE_ID}?section=preparation`)

  // Ship Manager has no V2 action link at HR_SUBMITTED
  assert.equal(getV2DossierLink(v2HrSubmitted, 'SHIP'), null)
})

test('[MOCKED][V2-AC07] OPS standalone staffing queue excludes V2 PLANNER_CONFIRMED and links to dossier review', () => {
  const v2PlannerConfirmed = makeRequest({ workflowVersion: 'V2', status: 'PLANNER_CONFIRMED' })
  assert.equal(isOpsActionableStaffingRequest(v2PlannerConfirmed), false)

  const opsLink = getV2DossierLink(v2PlannerConfirmed, 'OPS')
  assert.ok(opsLink)
  assert.equal(opsLink.to, '/admin/cruise-plan-reviews?mode=tour-dossiers&filter=pending')

  // LEGACY OPS queue preserved
  assert.equal(isOpsActionableStaffingRequest(makeRequest({ workflowVersion: 'LEGACY', status: 'PLANNER_CONFIRMED' })), true)
  assert.equal(isOpsActionableStaffingRequest(makeRequest({ workflowVersion: 'LEGACY', status: 'HR_APPROVED' })), true)

  // Historical V2 statuses detected for read-only guidance
  assert.equal(isV2HistoricalStatus('SHIP_REVIEWED'), true)
  assert.equal(isV2HistoricalStatus('SHIP_CONFIRMED'), true)
  assert.equal(isV2HistoricalStatus('HR_SUBMITTED'), false)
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
    `/admin/cruises/${CRUISE_ID}?work=program&asmTab=packages&offerId=${OFFER_A}`,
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
    `/admin/cruises/${CRUISE_ID}?work=program&asmTab=packages`,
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
  assert.equal(isVoyageServiceConflictError(conflict), true)
  assert.match(staffingError(conflict), /một dịch vụ trong cùng chuyến/)
  assert.match(businessErrorMessage('STAFF_VOYAGE_SERVICE_CONFLICT', ''), /một dịch vụ trong cùng chuyến/)
  assert.match(businessErrorMessage('STAFFING_REVIEW_IN_CRUISE_PLAN', ''), /hồ sơ chuyến khởi hành/)
  assert.match(businessErrorMessage('STAFFING_HR_SUBMISSION_REQUIRED', ''), /Quản lý nhân sự/)
  assert.match(businessErrorMessage('PACKAGE_BENEFIT_UNBOUND', ''), /liên kết với chương trình chuyến/)
})

test('[MOCKED][V2-AC03] cruiseContextReturn preserves valid offerId for ASM packages deep-link', () => {
  const valid = cruiseContextReturn(
    `/admin/cruises/${CRUISE_ID}?work=program&asmTab=packages&offerId=${OFFER_A}`,
    CRUISE_ID,
  )
  assert.equal(valid, `/admin/cruises/${CRUISE_ID}?work=program&asmTab=packages&offerId=${OFFER_A}`)

  const invalidOffer = cruiseContextReturn(
    `/admin/cruises/${CRUISE_ID}?work=program&asmTab=packages&offerId=not-a-uuid`,
    CRUISE_ID,
  )
  assert.equal(invalidOffer, `/admin/cruises/${CRUISE_ID}?work=program&asmTab=packages`)
})
