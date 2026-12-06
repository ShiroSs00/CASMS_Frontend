import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ApiError } from '../src/shared/api/client.ts'
import { apiPermissionRequirement, hasPermissions } from '../src/shared/auth/permission-policy.ts'
import {
  crmV3Stages,
  crmV3StatusLabel,
  evaluateV3DispatchEligibility,
  validateV3ManagerSelection,
} from '../src/features/cruises/model/crm-v3-workflow.ts'
import { staffingApi, staffingError } from '../src/features/cruises/staffing/staffing-api.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const webAdminRoot = path.resolve(__dirname, '..')

const CRUISE_ID = '11111111-1111-4111-8111-111111111111'
const REQ_ID = '22222222-2222-4222-8222-222222222222'
const FIN_ID = '33333333-3333-4333-8333-333333333333'
const SHIP_ID = '44444444-4444-4444-8444-444444444444'
const OPS_ID = '55555555-5555-4555-8555-555555555555'

const baseEligibility = {
  canDispatch: true,
  sourceReady: true,
  hasOperatingBudget: true,
  hasOpenRequest: false,
  cruiseStatusValid: true,
  candidateSourceAvailable: true,
  candidateSourceStale: false,
  assignedManagersVerifiedByServer: false,
  managers: {
    financeOfficerId: FIN_ID,
    shipManagerId: SHIP_ID,
    operationsManagerId: OPS_ID,
  },
  mutationPending: false,
}

test('CRM02/CRM03/CRM22/CRM24: Eligibility blocks missing budget, open request, pending mutation, and missing permission', () => {
  assert.equal(evaluateV3DispatchEligibility(baseEligibility).eligible, true)
  assert.equal(evaluateV3DispatchEligibility({ ...baseEligibility, hasOperatingBudget: false }).eligible, false)
  assert.equal(evaluateV3DispatchEligibility({ ...baseEligibility, hasOpenRequest: true }).eligible, false)
  assert.equal(evaluateV3DispatchEligibility({ ...baseEligibility, mutationPending: true }).eligible, false)
  assert.equal(evaluateV3DispatchEligibility({ ...baseEligibility, canDispatch: false }).eligible, false)
  assert.equal(evaluateV3DispatchEligibility({ ...baseEligibility, cruiseStatusValid: false }).eligible, false)
})

test('CRM04–CRM08: Manager selection requires three distinct verified IDs', () => {
  assert.equal(
    validateV3ManagerSelection({
      financeOfficerId: FIN_ID,
      shipManagerId: SHIP_ID,
      operationsManagerId: OPS_ID,
    }).valid,
    true,
  )
  assert.equal(
    validateV3ManagerSelection({ financeOfficerId: '', shipManagerId: SHIP_ID, operationsManagerId: OPS_ID }).code,
    'STAFFING_ASSIGNED_MANAGER_REQUIRED',
  )
  assert.equal(
    validateV3ManagerSelection({ financeOfficerId: FIN_ID, shipManagerId: '', operationsManagerId: OPS_ID }).code,
    'STAFFING_ASSIGNED_MANAGER_REQUIRED',
  )
  assert.equal(
    validateV3ManagerSelection({ financeOfficerId: FIN_ID, shipManagerId: SHIP_ID, operationsManagerId: '' }).code,
    'STAFFING_ASSIGNED_MANAGER_REQUIRED',
  )
  assert.equal(
    validateV3ManagerSelection({ financeOfficerId: FIN_ID, shipManagerId: FIN_ID, operationsManagerId: OPS_ID }).code,
    'STAFFING_ASSIGNED_MANAGER_REQUIRED',
  )
})

test('CRM10/CRM12/CRM25: Stale or unavailable candidate source blocks dispatch; CRM lacks CRUISE_STAFF_ASSIGN', () => {
  assert.equal(
    evaluateV3DispatchEligibility({ ...baseEligibility, candidateSourceStale: true }).eligible,
    false,
  )
  assert.equal(
    evaluateV3DispatchEligibility({
      ...baseEligibility,
      candidateSourceAvailable: false,
      assignedManagersVerifiedByServer: false,
    }).eligible,
    false,
  )

  const staffOptionsRule = apiPermissionRequirement(`/cruise/${CRUISE_ID}/staff/options`, 'GET')
  assert.ok(staffOptionsRule)
  const crmAccess = {
    status: 'ready',
    roles: ['CRUISE_MANAGER'],
    permissions: ['CRUISE_READ', 'CRUISE_PREPARATION_READ', 'CRUISE_PREPARATION_SUBMIT'],
  }
  assert.equal(hasPermissions(crmAccess, staffOptionsRule), false)
})

test('CRM13/CRM15/CRM16/CRM17/CRM18: staffingApi.send enforces revision guard, V3 payload contract, and response verification', async () => {
  const originalPrep = staffingApi.preparation
  try {
    staffingApi.preparation = async () => ({
      scheduleRevision: 5,
      request: null,
      services: [],
      hasOperatingBudget: true,
      requiresReplanning: false,
      departmentProgress: [],
    })

    // CRM13: Must reject stale expectedScheduleRevision instead of silently using new revision 5
    await assert.rejects(
      () =>
        staffingApi.send(CRUISE_ID, {
          workflowVersion: 'V3',
          expectedScheduleRevision: 4,
          managers: {
            financeOfficerId: FIN_ID,
            shipManagerId: SHIP_ID,
            operationsManagerId: OPS_ID,
          },
        }),
      err => err instanceof ApiError && err.status === 409 && err.code === 'STAFFING_SOURCE_REVISION_STALE',
    )

    // CRM08 via staffingApi.send: Duplicate manager IDs rejected before network call
    await assert.rejects(
      () =>
        staffingApi.send(CRUISE_ID, {
          workflowVersion: 'V3',
          expectedScheduleRevision: 5,
          managers: {
            financeOfficerId: FIN_ID,
            shipManagerId: FIN_ID,
            operationsManagerId: OPS_ID,
          },
        }),
      err => err instanceof ApiError && err.status === 422 && err.code === 'STAFFING_ASSIGNED_MANAGER_REQUIRED',
    )

    // CRM02 via staffingApi.send: Missing budget rejected
    staffingApi.preparation = async () => ({
      scheduleRevision: 5,
      request: null,
      services: [],
      hasOperatingBudget: false,
      requiresReplanning: false,
      departmentProgress: [],
    })
    await assert.rejects(
      () =>
        staffingApi.send(CRUISE_ID, {
          workflowVersion: 'V3',
          expectedScheduleRevision: 5,
          managers: {
            financeOfficerId: FIN_ID,
            shipManagerId: SHIP_ID,
            operationsManagerId: OPS_ID,
          },
        }),
      err => err instanceof ApiError && err.status === 422 && err.code === 'PREPARATION_BUDGET_REQUIRED',
    )

    // CRM03 via staffingApi.send: Open request rejected
    staffingApi.preparation = async () => ({
      scheduleRevision: 5,
      request: {
        id: REQ_ID,
        cruiseId: CRUISE_ID,
        status: 'PENDING_ASM',
        revision: 1,
        scheduleRevision: 5,
        workflowVersion: 'V3',
        requirements: [],
        cruiseName: 'Test',
        cruiseCode: 'CR-01',
        departure: null,
        returning: null,
        operatingBudgetVnd: '1000000',
        returnReason: null,
        shipReviewWorkflow: true,
        asmProgramWorkflow: true,
        hrBeforeShip: false,
      },
      services: [],
      hasOperatingBudget: true,
      requiresReplanning: false,
      departmentProgress: [],
    })
    await assert.rejects(
      () =>
        staffingApi.send(CRUISE_ID, {
          workflowVersion: 'V3',
          expectedScheduleRevision: 5,
          managers: {
            financeOfficerId: FIN_ID,
            shipManagerId: SHIP_ID,
            operationsManagerId: OPS_ID,
          },
        }),
      err => err instanceof ApiError && err.status === 409 && err.code === 'STAFFING_OPEN_REQUEST_EXISTS',
    )
  } finally {
    staffingApi.preparation = originalPrep
  }

  // Verify send() source contract: no V2 requirements field in POST body, checks cruiseId & workflowVersion on response
  const apiSource = fs.readFileSync(
    path.join(webAdminRoot, 'src/features/cruises/staffing/staffing-api.ts'),
    'utf8',
  )
  const sendBodyMatch = apiSource.match(/async send\([\s\S]*?reviewDetails:/)
  assert.ok(sendBodyMatch, 'Expected send() method in staffing-api.ts')
  assert.ok(sendBodyMatch[0].includes('value.cruiseId !== id || value.workflowVersion !== dispatch.workflowVersion'))
  assert.equal(sendBodyMatch[0].includes('requirements:'), false)
})

test('CRM14/CRM19/CRM20: V3 error messages and canonical PENDING_ASM / PENDING_FINANCE progression', () => {
  const requiredCodes = [
    'PREPARATION_BUDGET_REQUIRED',
    'STAFFING_OPEN_REQUEST_EXISTS',
    'STAFFING_SOURCE_REVISION_STALE',
    'STAFFING_ASSIGNED_MANAGER_REQUIRED',
    'CRUISE_MANAGER_ALREADY_ASSIGNED',
    'CRUISE_STAFFING_ALREADY_DISPATCHED',
    'STAFFING_PLANNER_SCOPE_FORBIDDEN',
    'STAFFING_WORKFLOW_VERSION_INVALID',
  ]
  for (const code of requiredCodes) {
    const text = staffingError(new ApiError('', 409, code))
    assert.ok(text.length > 0, `Expected mapped Vietnamese copy for ${code}`)
    assert.notEqual(text, code)
  }

  assert.equal(crmV3Stages[0][0], 'PENDING_ASM')
  assert.equal(crmV3Stages[1][0], 'PENDING_FINANCE')
  assert.equal(crmV3StatusLabel('PENDING_ASM'), 'Chờ Quản lý hoạt động và dịch vụ chuẩn bị')
  assert.equal(crmV3StatusLabel('PENDING_FINANCE'), 'Chờ Tài chính xác nhận bảo hiểm')
})

test('CRM23/CRM26/CRM27: CrmV3Preparation stays honest when BE sources are missing and preserves V2', () => {
  const prepSource = fs.readFileSync(
    path.join(webAdminRoot, 'src/features/cruises/components/CrmV3Preparation.tsx'),
    'utf8',
  )
  assert.ok(prepSource.includes('Chưa có nguồn lựa chọn người phụ trách'))
  assert.ok(prepSource.includes('Chưa có nguồn tra cứu ứng viên và phân công đội vận hành thuê ngoài theo chuyến.'))
  // Never fabricates /employees or /users calls or manual UUID inputs
  assert.equal(prepSource.includes('/employees'), false)
  assert.equal(prepSource.includes('/identity/users'), false)

  const coordSource = fs.readFileSync(
    path.join(webAdminRoot, 'src/features/cruises/components/CrmCoordination.tsx'),
    'utf8',
  )
  assert.ok(coordSource.includes('<StaffingPreparation'))
})
