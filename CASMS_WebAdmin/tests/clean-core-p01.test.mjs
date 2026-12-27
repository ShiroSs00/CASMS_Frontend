import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SHIP_TIME_ZONE,
  wallTimeToInstant,
} from '../src/shared/lib/journey-time.ts'
import {
  decodeModelDetail,
  formatShipSpeedSourceLabel,
  getShipModelDetail,
  listModelCabinCandidates,
  listPosDeviceTypes,
  listShipDecks,
  patchShipCabin,
} from '../src/features/fleet-clean-core/fleet-api.ts'
import {
  buildCleanCoreBreadcrumbs,
  getCleanCoreNavGroups,
} from '../src/features/auth/clean-core/clean-core-nav.ts'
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
  validateOptionalAdminEmail,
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

  assert.equal(CLEAN_CORE_ROLE_HOME.ADMIN, '/overview')
  assert.equal(safeCleanCoreStaffReturnTo('/overview', 'ADMIN'), '/overview')
  assert.equal(safeCleanCoreStaffReturnTo('/admin/users', 'ADMIN'), '/admin/users')
  assert.equal(safeCleanCoreStaffReturnTo('/assignments/candidates', 'OPERATIONS_MANAGER'), '/assignments/candidates')
  assert.equal(safeCleanCoreStaffReturnTo('/assignments/candidates', 'CRUISE_MANAGER'), '/assignments/candidates')
  assert.equal(safeCleanCoreStaffReturnTo('/assignments/candidates', 'SHIP_MANAGER'), '/overview')
  assert.equal(safeCleanCoreStaffReturnTo('/admin/users', 'OPERATIONS_MANAGER'), '/overview')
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

  const passengerImmutableErr = parseCleanCoreHttpError(
    409,
    JSON.stringify({
      status: 409,
      error: 'Conflict',
      code: 'PASSENGER_ROLE_IMMUTABLE',
      message: 'PASSENGER role is immutable and strictly separated from internal/partner roles',
      blockers: [],
    }),
    'application/json',
    'admin-users',
  )
  assert.equal(passengerImmutableErr.code, 'PASSENGER_ROLE_IMMUTABLE')
  assert.match(passengerImmutableErr.message, /Hành khách.*cố định/i)

  assert.ok(validateChangeRoleInput({ role: 'PASSENGER', supplierId: '' }).role)
  assert.ok(validateChangeRoleInput({ currentRole: 'PASSENGER', role: 'CRUISE_MANAGER', supplierId: '' }).role)
  assert.deepEqual(validateChangeRoleInput({ currentRole: 'CRUISE_MANAGER', role: 'OPERATIONS_MANAGER', supplierId: '' }), {})

  const invalidEmailErr = parseCleanCoreHttpError(
    400,
    JSON.stringify({ status: 400, error: 'Bad Request', code: 'INVALID_EMAIL', field: 'email', message: 'Email address format is invalid.' }),
    'application/json',
    'admin-users',
  )
  assert.equal(invalidEmailErr.code, 'INVALID_EMAIL')
  assert.equal(invalidEmailErr.field, 'email')
  assert.match(invalidEmailErr.message, /email/i)

  assert.equal(validateOptionalAdminEmail(''), undefined)
  assert.equal(validateOptionalAdminEmail('ops.minh@ocevie.vn'), undefined)
  assert.ok(validateOptionalAdminEmail('not-an-email'))
  assert.ok(validateInviteAccountInput({ username: 'ops.minh', role: 'OPERATIONS_MANAGER', supplierId: '', email: 'bad@' }).email)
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

  // Reset activation (backward-compatible without email body)
  const reset = await resetAdminUserActivation({
    userId: UID_1,
    fetchImpl: async (url, init) => {
      assert.equal(url, `/api/admin/users/${UID_1}/reset`)
      assert.equal(init.method, 'POST')
      assert.equal(init.body, undefined)
      return jsonResponse({ userId: UID_1, token: 'reset-tok', expiresAt: '2026-12-16T11:00:00Z' }, 200)
    },
  })
  assert.equal(reset.token, 'reset-tok')
  assert.equal(reset.emailDeliveryStatus, null)

  // IAM-04 & IAM-05: Invite & Reset with email + delivery metadata
  const invWithEmail = await inviteAdminUser({
    username: 'ops.minh',
    email: 'Minh.Nguyen@OceVie.vn',
    role: 'OPERATIONS_MANAGER',
    supplierId: null,
    fetchImpl: async (url, init) => {
      assert.equal(url, '/api/admin/users')
      assert.deepEqual(JSON.parse(init.body), {
        username: 'ops.minh',
        role: 'OPERATIONS_MANAGER',
        supplierId: null,
        email: 'minh.nguyen@ocevie.vn',
      })
      return jsonResponse({
        userId: UID_2,
        token: 'email-tok',
        expiresAt: '2026-12-25T13:30:00Z',
        emailDeliveryStatus: 'SENT',
        recipientEmailMasked: 'm***@ocevie.vn',
      }, 201)
    },
  })
  assert.equal(invWithEmail.emailDeliveryStatus, 'SENT')
  assert.equal(invWithEmail.recipientEmailMasked, 'm***@ocevie.vn')

  const resetWithEmail = await resetAdminUserActivation({
    userId: UID_2,
    email: 'ops.new@ocevie.vn',
    fetchImpl: async (url, init) => {
      assert.equal(url, `/api/admin/users/${UID_2}/reset`)
      assert.deepEqual(JSON.parse(init.body), { email: 'ops.new@ocevie.vn' })
      return jsonResponse({
        userId: UID_2,
        token: 'reset-email-tok',
        expiresAt: '2026-12-25T14:30:00Z',
        emailDeliveryStatus: 'FAILED',
        recipientEmailMasked: 'o***@ocevie.vn',
      }, 200)
    },
  })
  assert.equal(resetWithEmail.emailDeliveryStatus, 'FAILED')
  assert.equal(resetWithEmail.recipientEmailMasked, 'o***@ocevie.vn')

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

  // R4.1-01: strict non-negative safe integer validation on pagination & assignment counts
  await assert.rejects(
    () => listAdminUsers({
      fetchImpl: async () => jsonResponse({ items: [], total: 0, page: 0, size: 0 }),
    }),
    err => err instanceof CleanCoreApiError && err.code === 'INVALID_ADMIN_USER_PAGE_SIZE' && err.message.includes('phân trang'),
  )
  await assert.rejects(
    () => listAdminUsers({
      fetchImpl: async () => jsonResponse({
        items: [{ id: UID_1, username: 'admin_a', role: 'ADMIN', status: 'ACTIVE', supplierId: null, activeCruiseAssignmentCount: 0 }],
        total: 1,
        page: 0,
        size: 20,
      }),
    }),
    err => err instanceof CleanCoreApiError && err.code === 'INVALID_ACTIVE_SHIP_COUNT' && err.message.includes('phân công'),
  )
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

test('P01-UX-00: getCleanCoreNavGroups covers all 8 roles with icons; breadcrumbs stay Vietnamese without UUID/role leak', () => {
  const allRoles = [
    'ADMIN',
    'OPERATIONS_MANAGER',
    'CRUISE_MANAGER',
    'ACTIVITY_SERVICE_MANAGER',
    'SHIP_MANAGER',
    'STAFF_MANAGER',
    'FINANCE_OFFICER',
    'SUPPLIER',
  ]
  for (const role of allRoles) {
    const groups = getCleanCoreNavGroups(role)
    assert.ok(groups.length >= 1, `Role ${role} must have nav groups`)
    for (const g of groups) {
      assert.ok(g.items.length >= 1)
      for (const item of g.items) {
        assert.ok(item.to.startsWith('/'))
        assert.ok(item.icon.length > 0)
      }
    }
  }

  // Deep UUID route never leaks UUID into breadcrumbs
  const adminGroups = getCleanCoreNavGroups('ADMIN')
  assert.deepEqual(
    adminGroups[0].items.map(i => i.to),
    ['/overview', '/admin/users', '/admin/models', '/admin/cabin-types'],
  )
  const adminCtCrumbs = buildCleanCoreBreadcrumbs({
    pathname: '/admin/cabin-types',
    role: 'ADMIN',
    navGroups: adminGroups,
    isAllowed: true,
  })
  assert.deepEqual(adminCtCrumbs, [{ label: 'Danh mục hạng phòng' }])

  const opsGroups = getCleanCoreNavGroups('OPERATIONS_MANAGER')
  const detailCrumbs = buildCleanCoreBreadcrumbs({
    pathname: '/ops/fleet/11111111-1111-4111-8111-111111111111',
    role: 'OPERATIONS_MANAGER',
    navGroups: opsGroups,
    isAllowed: true,
  })
  assert.deepEqual(detailCrumbs, [
    { label: 'Danh sách tàu', to: '/ops/fleet' },
    { label: 'Chi tiết' },
  ])

  // Contextual navigation produces readable Vietnamese hierarchy & links only allowed backTo
  const ctxCrumbs = buildCleanCoreBreadcrumbs({
    pathname: '/ops/fleet/11111111-1111-4111-8111-111111111111',
    role: 'OPERATIONS_MANAGER',
    navGroups: opsGroups,
    isAllowed: true,
    contextualNav: {
      backTo: '/ops/fleet',
      backLabel: 'Danh sách tàu',
      title: 'OceVie Sóng Xanh',
      activeKey: 'cabins',
      groups: [{ title: 'Cấu hình', items: [{ key: 'cabins', label: 'Phòng thực tế' }] }],
      onSelect: () => {},
    },
  })
  assert.deepEqual(ctxCrumbs, [
    { label: 'Danh sách tàu', to: '/ops/fleet' },
    { label: 'OceVie Sóng Xanh' },
    { label: 'Phòng thực tế' },
  ])

  // Unauthorized role accessing /admin/models gets denied breadcrumb linking to own home only
  const cmGroups = getCleanCoreNavGroups('CRUISE_MANAGER')
  const deniedCrumbs = buildCleanCoreBreadcrumbs({
    pathname: '/admin/models',
    role: 'CRUISE_MANAGER',
    navGroups: cmGroups,
    isAllowed: false,
  })
  assert.equal(deniedCrumbs[0].to, '/overview')
  assert.equal(deniedCrumbs[1].label, 'Không có quyền truy cập')
})

test('P01-UX-01 (UI-01): getShipModelDetail decodes latestVersion & versionCount, supports 0 active versions, and rejects mismatched modelId', async () => {
  const M1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
  const M2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'
  const V1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'

  setCleanCoreAccessToken('token-admin')
  try {
    const detail = await getShipModelDetail({
      modelId: M1,
      fetchImpl: async url => {
        assert.equal(url, `/api/ship-models/${M1}`)
        return jsonResponse({
          id: M1,
          code: 'OV-35M-V1',
          name: 'OceVie Sóng Xanh',
          status: 'ACTIVE',
          versionCount: 21,
          latestVersion: {
            id: V1,
            modelId: M1,
            version: 21,
            binaryAssetAvailable: true,
            manifest: { capacity: 40, decks: [], areas: [], cabins: [] },
          },
        })
      },
    })
    assert.equal(detail.versionCount, 21)
    assert.equal(detail.latestVersion?.version, 21)
    assert.equal(detail.latestVersion?.manifest.capacity, 40)

    // 0 active versions -> latestVersion is null, versionCount is 0
    const emptyDetail = decodeModelDetail({
      id: M1,
      code: 'OV-EMPTY',
      name: 'Mẫu trống',
      status: 'ACTIVE',
      versionCount: 0,
      latestVersion: null,
    })
    assert.equal(emptyDetail.latestVersion, null)
    assert.equal(emptyDetail.versionCount, 0)

    // Mismatched modelId in latestVersion -> fail-closed malformed error
    assert.throws(
      () => decodeModelDetail({
        id: M1,
        code: 'OV-BAD',
        name: 'Mẫu lệch',
        status: 'ACTIVE',
        versionCount: 1,
        latestVersion: {
          id: V1,
          modelId: M2,
          version: 1,
          binaryAssetAvailable: false,
          manifest: { capacity: 40, decks: [], areas: [], cabins: [] },
        },
      }),
      err => err instanceof CleanCoreApiError && err.code === 'MODEL_VERSION_MISMATCH',
    )
  } finally {
    clearCleanCoreSession()
  }
})

test('P01-UX-00-R1: listShipDecks decodes ModelDeck[] array and rejects non-array payload fail-closed', async () => {
  const SHIP_ID = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1'
  setCleanCoreAccessToken('token-ops')
  try {
    const decks = await listShipDecks({
      shipId: SHIP_ID,
      fetchImpl: async url => {
        assert.equal(url, `/api/ships/${SHIP_ID}/decks`)
        return jsonResponse([
          { code: 'D1', name: 'Boong chính', ordinal: 1 },
          { code: 'D2', name: 'Boong thượng', ordinal: 2 },
        ])
      },
    })
    assert.equal(decks.length, 2)
    assert.equal(decks[0].code, 'D1')
    assert.equal(decks[1].ordinal, 2)

    await assert.rejects(
      () => listShipDecks({
        shipId: SHIP_ID,
        fetchImpl: async () => jsonResponse({ items: [], total: 0, page: 0, size: 20 }),
      }),
      err => err instanceof CleanCoreApiError && err.code === 'INVALID_DECKS',
    )
  } finally {
    clearCleanCoreSession()
  }
})

test('P01-UX-03: model-cabin-candidates, pos-device-types, 3-way patchShipCabin unlink, and speed source labels', async () => {
  const SHIP_ID = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1'
  const CABIN_ID = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1'
  setCleanCoreAccessToken('token-sm')
  try {
    const candidates = await listModelCabinCandidates({
      shipId: SHIP_ID,
      fetchImpl: async url => {
        assert.equal(url, `/api/ships/${SHIP_ID}/model-cabin-candidates`)
        return jsonResponse([
          {
            modelCabinCode: 'M-D3-301',
            name: 'Suite 301',
            deckCode: 'D3',
            bound: false,
            boundShipCabinId: null,
            boundPhysicalCode: null,
            boundCabinTypeId: null,
            boundStatus: null,
          },
        ])
      },
    })
    assert.equal(candidates.length, 1)
    assert.equal(candidates[0].modelCabinCode, 'M-D3-301')
    assert.equal(candidates[0].bound, false)

    const posTypes = await listPosDeviceTypes({
      fetchImpl: async url => {
        assert.equal(url, '/api/pos-device-types')
        return jsonResponse([
          { code: 'HANDHELD_POS', displayName: 'Máy POS cầm tay', description: 'Di động' },
        ])
      },
    })
    assert.equal(posTypes[0].displayName, 'Máy POS cầm tay')

    // 3-way PATCH contract: omit vs '' (unlink) vs 'M-D3-301' (bind)
    const sentBodies = []
    const mockPatchFetch = async (_url, init) => {
      sentBodies.push(JSON.parse(String(init.body)))
      return jsonResponse({
        id: CABIN_ID,
        shipId: SHIP_ID,
        modelVersionId: UID_1,
        deckCode: 'D3',
        cabinTypeId: UID_2,
        cabinTypeCode: 'SUITE',
        code: 'P-D3-01',
        modelCabinCode: null,
        minOccupancy: 1,
        maxOccupancy: 2,
        status: 'ACTIVE',
        revision: 2,
        affectedDraftCruiseIds: [],
      })
    }

    await patchShipCabin({ shipId: SHIP_ID, cabinId: CABIN_ID, status: 'ACTIVE', revision: 1, fetchImpl: mockPatchFetch })
    await patchShipCabin({ shipId: SHIP_ID, cabinId: CABIN_ID, modelCabinCode: '', revision: 1, fetchImpl: mockPatchFetch })
    await patchShipCabin({ shipId: SHIP_ID, cabinId: CABIN_ID, modelCabinCode: 'M-D3-301', revision: 1, fetchImpl: mockPatchFetch })

    assert.equal('modelCabinCode' in sentBodies[0], false)
    assert.equal(sentBodies[1].modelCabinCode, '')
    assert.equal(sentBodies[2].modelCabinCode, 'M-D3-301')

    assert.equal(formatShipSpeedSourceLabel('SIMULATED_DEFAULT'), 'Ước tính mô phỏng mặc định (chưa chứng nhận)')
    assert.equal(formatShipSpeedSourceLabel('Hồ sơ đăng kiểm VR-2026'), 'Hồ sơ đăng kiểm VR-2026')
    assert.match(formatShipSpeedSourceLabel('DEMO_ESTIMATE – not certified'), /chưa chứng nhận/)
    assert.match(formatShipSpeedSourceLabel('DEMO_ESTIMATE – standard conditions'), /điều kiện tiêu chuẩn/)
    assert.equal(formatShipSpeedSourceLabel(null), 'Chưa cấu hình')

    // R2-04: ICT overnight maintenance wall time -> exact UTC instants independent of host TZ
    assert.equal(wallTimeToInstant('2026-12-22T22:00', SHIP_TIME_ZONE), '2026-12-22T15:00:00.000Z')
    assert.equal(wallTimeToInstant('2026-12-23T06:00', SHIP_TIME_ZONE), '2026-12-22T23:00:00.000Z')
    assert.throws(() => wallTimeToInstant('2026-02-31T10:00', SHIP_TIME_ZONE))
  } finally {
    clearCleanCoreSession()
  }
})
