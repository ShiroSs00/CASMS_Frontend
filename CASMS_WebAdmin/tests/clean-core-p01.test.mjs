import test from 'node:test'
import assert from 'node:assert/strict'
import { CleanCoreApiError, parseCleanCoreHttpError } from '../src/shared/api/clean-core-errors.ts'
import { clearCleanCoreSession, setCleanCoreAccessToken } from '../src/shared/api/clean-core-session.ts'
import { validateCleanCoreRelativePath } from '../src/shared/api/clean-core-client.ts'
import {
  CLEAN_CORE_HUMAN_ROLES,
  CLEAN_CORE_ROLE_HOME,
  decodeCleanCoreIdentity,
  safeCleanCoreStaffReturnTo,
  WEBADMIN_CLEAN_CORE_ROLES,
} from '../src/features/auth/clean-core/clean-core-iam.ts'
import {
  changeAdminUserRole,
  disableAdminUser,
  enableAdminUser,
  inviteAdminUser,
  listAdminUsers,
  resetAdminUserActivation,
  validateChangeRoleInput,
  validateInviteAccountInput,
} from '../src/features/admin-users/admin-users-api.ts'
import {
  getAllowedCandidateRolesForActor,
  isCandidateLookupAllowed,
  listAssignmentCandidates,
} from '../src/features/assignments/assignment-candidates-api.ts'

const UID_1 = '11111111-1111-1111-1111-111111111111'
const UID_2 = '22222222-2222-2222-2222-222222222222'
const SUP_1 = '33333333-3333-3333-3333-333333333333'

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

test('P01-A: Recognizes all 9 V25 HumanRoles, admits 8 in WebAdmin, rejects unknown fail-closed', () => {
  assert.equal(CLEAN_CORE_HUMAN_ROLES.length, 9)
  assert.equal(WEBADMIN_CLEAN_CORE_ROLES.length, 8)
  for (const role of ['ADMIN', 'CRUISE_MANAGER', 'OPERATIONS_MANAGER', 'ACTIVITY_SERVICE_MANAGER', 'SHIP_MANAGER', 'STAFF_MANAGER', 'FINANCE_OFFICER']) {
    const id = decodeCleanCoreIdentity({ id: UID_1, username: `user_${role.toLowerCase()}`, role, supplierId: null })
    assert.equal(id.role, role)
  }
  const sup = decodeCleanCoreIdentity({ id: UID_1, username: 'sup_1', role: 'SUPPLIER', supplierId: SUP_1 })
  assert.equal(sup.supplierId, SUP_1)

  assert.throws(
    () => decodeCleanCoreIdentity({ id: UID_1, username: 'bad', role: 'CAPTAIN', supplierId: null }),
    err => err instanceof CleanCoreApiError && err.code === 'UNKNOWN_CLEAN_CORE_ROLE',
  )

  assert.equal(CLEAN_CORE_ROLE_HOME.ADMIN, '/admin/users')
  assert.equal(safeCleanCoreStaffReturnTo('/admin/users', 'ADMIN'), '/admin/users')
  assert.equal(safeCleanCoreStaffReturnTo('/assignments/candidates', 'OPERATIONS_MANAGER'), '/assignments/candidates')
  assert.equal(safeCleanCoreStaffReturnTo('/assignments/candidates', 'CRUISE_MANAGER'), '/assignments/candidates')
  assert.equal(safeCleanCoreStaffReturnTo('/assignments/candidates', 'SHIP_MANAGER'), '/ship/fleet')
  assert.equal(safeCleanCoreStaffReturnTo('/admin/users', 'OPERATIONS_MANAGER'), '/ops/fleet')
})

test('P01-A: Parses IamRuleViolationException blockers[] and canonical codes without raw HTML/SQL', () => {
  const blockerErr = parseCleanCoreHttpError(
    409,
    JSON.stringify({
      status: 409,
      error: 'Conflict',
      code: 'OPERATIONAL_BLOCKER',
      message: 'Account holds active operational assignments; hand off before disabling',
      blockers: [
        {
          entityType: 'SHIP',
          entityId: UID_2,
          entityCode: 'OV-01',
          assignmentType: 'SHIP_MANAGER',
          entityStatus: 'ACTIVE',
          reason: 'Active ship manager assignment on ship OV-01; reassign ship manager first',
        },
      ],
    }),
    'application/json',
    'admin-users',
  )
  assert.equal(blockerErr.status, 409)
  assert.equal(blockerErr.code, 'OPERATIONAL_BLOCKER')
  assert.equal(blockerErr.blockers?.length, 1)
  assert.equal(blockerErr.blockers?.[0].entityCode, 'OV-01')

  const lastAdminErr = parseCleanCoreHttpError(
    409,
    JSON.stringify({ status: 409, error: 'Conflict', code: 'LAST_ACTIVE_ADMIN', message: 'Cannot disable the last active ADMIN account', blockers: [] }),
    'application/json',
    'admin-users',
  )
  assert.equal(lastAdminErr.code, 'LAST_ACTIVE_ADMIN')
  assert.match(lastAdminErr.message, /duy nhất/i)
})

test('P01-C: Admin Account Management allowlist, validation, list, invite, reset, role change, disable, enable', async () => {
  assert.equal(validateCleanCoreRelativePath('/admin/users'), '/admin/users')
  assert.equal(validateCleanCoreRelativePath(`/admin/users/${UID_1}/reset`), `/admin/users/${UID_1}/reset`)
  assert.equal(validateCleanCoreRelativePath(`/admin/users/${UID_1}/role`), `/admin/users/${UID_1}/role`)
  assert.equal(validateCleanCoreRelativePath(`/admin/users/${UID_1}/disable`), `/admin/users/${UID_1}/disable`)
  assert.equal(validateCleanCoreRelativePath(`/admin/users/${UID_1}/enable`), `/admin/users/${UID_1}/enable`)
  assert.throws(() => validateCleanCoreRelativePath('/admin/users/not-a-uuid/disable'), /UNAPPROVED_CLEAN_CORE_PATH|chưa được đăng ký/i)

  // Validation: SUPPLIER requires UUID, non-SUPPLIER rejects supplierId
  assert.ok(validateInviteAccountInput({ username: 'sup_01', role: 'SUPPLIER', supplierId: '' }).supplierId)
  assert.ok(validateInviteAccountInput({ username: 'ops_01', role: 'OPERATIONS_MANAGER', supplierId: SUP_1 }).supplierId)
  assert.deepEqual(validateInviteAccountInput({ username: 'sup_01', role: 'SUPPLIER', supplierId: SUP_1 }), {})
  assert.ok(validateChangeRoleInput({ role: 'SUPPLIER', supplierId: 'invalid' }).supplierId)

  clearCleanCoreSession()
  setCleanCoreAccessToken('token-admin')

  // List users with query params
  const page = await listAdminUsers({
    q: 'ops',
    role: 'OPERATIONS_MANAGER',
    status: 'ACTIVE',
    page: 0,
    size: 20,
    sort: 'username,asc',
    fetchImpl: async url => {
      assert.ok(String(url).includes('/api/admin/users?'))
      assert.ok(String(url).includes('q=ops'))
      assert.ok(String(url).includes('role=OPERATIONS_MANAGER'))
      assert.ok(String(url).includes('status=ACTIVE'))
      return jsonResponse({
        items: [
          {
            id: UID_1,
            username: 'ops_lead',
            role: 'OPERATIONS_MANAGER',
            status: 'ACTIVE',
            supplierId: null,
            supplierStatus: null,
            activeShipAssignmentCount: 0,
            activeCruiseAssignmentCount: 2,
          },
        ],
        total: 1,
        page: 0,
        size: 20,
      })
    },
  })
  assert.equal(page.total, 1)
  assert.equal(page.items[0].activeCruiseAssignmentCount, 2)

  // Invite
  const inv = await inviteAdminUser({
    username: 'cm_new',
    role: 'CRUISE_MANAGER',
    supplierId: null,
    fetchImpl: async (url, init) => {
      assert.equal(url, '/api/admin/users')
      assert.equal(init.method, 'POST')
      assert.deepEqual(JSON.parse(init.body), { username: 'cm_new', role: 'CRUISE_MANAGER', supplierId: null })
      return jsonResponse({ userId: UID_2, token: 'one-time-tok', expiresAt: '2026-12-16T10:00:00Z' }, 201)
    },
  })
  assert.equal(inv.token, 'one-time-tok')

  // Reset activation
  const reset = await resetAdminUserActivation({
    userId: UID_1,
    fetchImpl: async (url, init) => {
      assert.equal(url, `/api/admin/users/${UID_1}/reset`)
      assert.equal(init.method, 'POST')
      return jsonResponse({ userId: UID_1, token: 'reset-tok', expiresAt: '2026-12-16T11:00:00Z' }, 200)
    },
  })
  assert.equal(reset.token, 'reset-tok')

  // Change role
  const changed = await changeAdminUserRole({
    userId: UID_2,
    role: 'FINANCE_OFFICER',
    supplierId: null,
    fetchImpl: async (url, init) => {
      assert.equal(url, `/api/admin/users/${UID_2}/role`)
      assert.equal(init.method, 'PUT')
      assert.deepEqual(JSON.parse(init.body), { role: 'FINANCE_OFFICER', supplierId: null })
      return jsonResponse({ id: UID_2, username: 'cm_new', role: 'FINANCE_OFFICER', supplierId: null })
    },
  })
  assert.equal(changed.role, 'FINANCE_OFFICER')

  // Disable returns 409 OPERATIONAL_BLOCKER with blockers[]
  await assert.rejects(
    () => disableAdminUser({
      userId: UID_1,
      fetchImpl: async () => jsonResponse({
        status: 409,
        error: 'Conflict',
        code: 'OPERATIONAL_BLOCKER',
        message: 'Active cruise assignment',
        blockers: [
          { entityType: 'CRUISE', entityId: UID_2, entityCode: 'CR-01', assignmentType: 'CRUISE_MANAGER', entityStatus: 'APPROVED', reason: 'Reassign first' },
        ],
      }, 409),
    }),
    err => err instanceof CleanCoreApiError && err.status === 409 && err.code === 'OPERATIONAL_BLOCKER' && err.blockers?.length === 1,
  )

  // Enable succeeds
  const enabled = await enableAdminUser({
    userId: UID_2,
    fetchImpl: async (url, init) => {
      assert.equal(url, `/api/admin/users/${UID_2}/enable`)
      assert.equal(init.method, 'POST')
      return jsonResponse({ id: UID_2, username: 'cm_new', role: 'FINANCE_OFFICER', status: 'ACTIVE', supplierId: null })
    },
  })
  assert.equal(enabled.status, 'ACTIVE')
  clearCleanCoreSession()
})

test('P01-D: Assignment Candidates scope guards and GET /api/assignments/candidates decoder', async () => {
  assert.deepEqual(getAllowedCandidateRolesForActor('CRUISE_MANAGER'), ['ACTIVITY_SERVICE_MANAGER'])
  assert.deepEqual(getAllowedCandidateRolesForActor('OPERATIONS_MANAGER'), ['CRUISE_MANAGER', 'SHIP_MANAGER', 'STAFF_MANAGER'])
  assert.deepEqual(getAllowedCandidateRolesForActor('ADMIN'), [])
  assert.deepEqual(getAllowedCandidateRolesForActor('SHIP_MANAGER'), [])
  assert.equal(isCandidateLookupAllowed('CRUISE_MANAGER', 'ACTIVITY_SERVICE_MANAGER'), true)
  assert.equal(isCandidateLookupAllowed('CRUISE_MANAGER', 'SHIP_MANAGER'), false)
  assert.equal(isCandidateLookupAllowed('OPERATIONS_MANAGER', 'ACTIVITY_SERVICE_MANAGER'), false)
  assert.equal(isCandidateLookupAllowed('OPERATIONS_MANAGER', 'STAFF_MANAGER'), true)

  setCleanCoreAccessToken('token-ops')
  const res = await listAssignmentCandidates({
    role: 'SHIP_MANAGER',
    q: 'sm_',
    page: 0,
    size: 10,
    fetchImpl: async url => {
      assert.ok(String(url).includes('/api/assignments/candidates?'))
      assert.ok(String(url).includes('role=SHIP_MANAGER'))
      assert.ok(String(url).includes('q=sm_'))
      return jsonResponse({
        items: [{ id: UID_1, username: 'sm_alpha', role: 'SHIP_MANAGER', eligible: true }],
        total: 1,
        page: 0,
        size: 10,
      })
    },
  })
  assert.equal(res.items[0].eligible, true)
  assert.equal(res.items[0].username, 'sm_alpha')

  await assert.rejects(
    () => listAssignmentCandidates({
      role: 'SHIP_MANAGER',
      fetchImpl: async () => jsonResponse({ status: 403, error: 'Forbidden' }, 403),
    }),
    err => err instanceof CleanCoreApiError && err.status === 403,
  )
  clearCleanCoreSession()
})
