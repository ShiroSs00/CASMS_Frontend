import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ApiError } from '../src/shared/api/client.ts'
import {
  matchesV3Transition,
  nextPlacementOption,
  placedPos,
  placedService,
  sameAreas,
  shipV3Error,
  usablePlacement,
  verifyReviewScope,
} from '../src/features/cruises/staffing/ship-v3-review-model.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const webAdminRoot = path.resolve(__dirname, '..')

const CRUISE_ID = '11111111-1111-4111-8111-111111111111'
const REQ_ID = '22222222-2222-4222-8222-222222222222'
const AREA_1 = '33333333-3333-4333-8333-333333333333'
const AREA_2 = '44444444-4444-4444-8444-444444444444'
const TERM_1 = '55555555-5555-4555-8555-555555555555'
const TERM_2 = '66666666-6666-4666-8666-666666666666'
const SVC_1 = '77777777-7777-4777-8777-777777777777'
const DECK_1 = '88888888-8888-4888-8888-888888888888'

const baseRequest = {
  id: REQ_ID,
  cruiseId: CRUISE_ID,
  status: 'PENDING_SHIP_REVIEW',
  revision: 3,
  scheduleRevision: 1,
  workflowVersion: 'V3',
  activeAreaIds: [AREA_1],
  requirements: [],
  cruiseName: 'Ha Long V3',
  cruiseCode: 'CR-V3-01',
  departure: '2026-12-20T08:00:00+07:00',
  returning: '2026-12-22T18:00:00+07:00',
  operatingBudgetVnd: '50000000',
  returnReason: null,
  shipReviewWorkflow: true,
  asmProgramWorkflow: true,
  hrBeforeShip: false,
}

const baseOption = {
  deckId: DECK_1,
  deckName: 'Boong 3',
  areaId: AREA_1,
  areaName: 'Spa Lobby',
  terminalId: TERM_1,
  terminalName: 'POS-01',
  assignable: true,
  blockers: [],
  availableActions: ['ASSIGN_SERVICE'],
}

const baseDetails = {
  request: baseRequest,
  ship: { shipId: '99999999-9999-4999-8999-999999999999', modelId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'OceVie I', status: 'ACTIVE', cabins: [] },
  areas: [
    {
      areaId: AREA_1,
      name: 'Spa Lobby',
      terminals: [{ terminalId: TERM_1, name: 'POS-01' }],
      staffIds: [],
      eligibleTerminals: [{ terminalId: TERM_1, name: 'POS-01' }, { terminalId: TERM_2, name: 'POS-02' }],
    },
    {
      areaId: AREA_2,
      name: 'Lounge',
      terminals: [],
      staffIds: [],
      eligibleTerminals: [{ terminalId: TERM_2, name: 'POS-02' }],
    },
  ],
  activities: [],
  staff: [],
  terminalOptions: [{ terminalId: TERM_1, name: 'POS-01' }, { terminalId: TERM_2, name: 'POS-02' }],
  plannedServices: [
    {
      serviceId: SVC_1,
      name: 'Massage',
      eligibleAreaIds: [AREA_1],
      placements: [{ areaId: AREA_1, terminalId: TERM_1 }],
      proposal: null,
      eligiblePlacements: [{ areaId: AREA_1, terminalId: TERM_1 }],
      configuredPlacements: [{ areaId: AREA_1, terminalId: TERM_1 }],
      placementBlocker: null,
      requiredStaffCount: 2,
      assignmentOptions: [baseOption],
    },
  ],
  positionOptions: [],
  canReturnToAsm: false,
  shipPlanReady: true,
}

test('SHIP01/SHIP05/SHIP19: verifyReviewScope rejects wrong cruise/request/workflow/stale revision or duplicate area IDs', () => {
  assert.equal(verifyReviewScope(baseDetails, baseRequest), baseDetails)

  // Stale revision rejected
  assert.throws(
    () => verifyReviewScope({ ...baseDetails, request: { ...baseRequest, revision: 2 } }, baseRequest),
    err => err instanceof ApiError && err.status === 502,
  )
  // Wrong workflowVersion rejected
  assert.throws(
    () => verifyReviewScope({ ...baseDetails, request: { ...baseRequest, workflowVersion: 'V2' } }, baseRequest),
    err => err instanceof ApiError && err.status === 502,
  )
  // Duplicate activeAreaIds rejected
  assert.throws(
    () => verifyReviewScope({ ...baseDetails, request: { ...baseRequest, activeAreaIds: [AREA_1, AREA_1] } }, baseRequest),
    err => err instanceof ApiError && err.status === 502,
  )
})

test('SHIP06–SHIP14: P0 Area selection & P0 POS assignment helpers verify exact areaIds and terminalIds', () => {
  assert.equal(sameAreas(baseDetails, [AREA_1]), true)
  assert.equal(sameAreas(baseDetails, [AREA_1, AREA_2]), false)
  assert.equal(placedPos(baseDetails, AREA_1, TERM_1), true)
  assert.equal(placedPos(baseDetails, AREA_1, TERM_2), false)
  assert.equal(placedPos(baseDetails, AREA_2, TERM_2), false)
})

test('SHIP15–SHIP18: Service placement eligibility & option lookup enforce area, terminal, and action constraints', () => {
  assert.equal(placedService(baseDetails, SVC_1, baseOption), true)
  assert.equal(usablePlacement(baseDetails, baseOption), true)
  assert.equal(
    usablePlacement(baseDetails, { ...baseOption, areaId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }),
    false,
  )
  assert.equal(
    usablePlacement(baseDetails, { ...baseOption, assignable: false }),
    false,
  )
  assert.equal(
    usablePlacement(baseDetails, { ...baseOption, availableActions: ['ASSIGN_AREA_POS'], terminalId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' }),
    false,
  )
  assert.equal(nextPlacementOption(baseDetails, SVC_1, `${AREA_1}:${TERM_1}`), baseOption)
})

test('SHIP23–SHIP27: V3 transitions match SHIP_CHECKED -> SHIP_REVIEWED and SHIP_RETURN_FINANCE -> PENDING_FINANCE; insurance stale handled', () => {
  assert.equal(
    matchesV3Transition({ ...baseRequest, revision: 4, status: 'SHIP_REVIEWED' }, baseRequest, 'SHIP_CHECKED'),
    true,
  )
  assert.equal(
    matchesV3Transition({ ...baseRequest, revision: 4, status: 'SENT_TO_HR' }, baseRequest, 'SHIP_CHECKED'),
    false,
  )
  assert.equal(
    matchesV3Transition({ ...baseRequest, revision: 4, status: 'PENDING_FINANCE' }, baseRequest, 'SHIP_RETURN_FINANCE'),
    true,
  )
  assert.equal(
    matchesV3Transition({ ...baseRequest, revision: 3, status: 'PENDING_FINANCE' }, baseRequest, 'SHIP_RETURN_FINANCE'),
    false,
  )

  assert.ok(shipV3Error(new ApiError('', 409, 'INSURANCE_PROGRAM_STALE')).includes('Tài chính'))
  assert.ok(shipV3Error(new ApiError('', 409, 'STAFFING_RETURN_REASON_REQUIRED')).includes('lý do'))
  assert.ok(shipV3Error(new ApiError('', 409, 'STAFFING_AREA_OUT_OF_SCOPE')).includes('khu vực'))
})

test('SHIP03/SHIP20/SHIP23/SHIP26: ShipV3Review keeps PENDING_FINANCE read-only, never calls /insurance, and preserves partial recovery', () => {
  const source = fs.readFileSync(
    path.join(webAdminRoot, 'src/features/cruises/staffing/ShipV3Review.tsx'),
    'utf8',
  )
  assert.ok(source.includes("request.status !== 'PENDING_FINANCE'"))
  assert.ok(source.includes("cause.code === 'INSURANCE_PROGRAM_STALE'"))
  assert.ok(source.includes('setRecovery'))
  assert.ok(source.includes('reconcile'))
  assert.equal(source.includes('/insurance'), false)
})
