import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { apiPermissionRequirement, hasPermissions } from '../src/shared/auth/permission-policy.ts'
import { businessErrorMessage } from '../src/shared/api/business-errors.ts'
import {
  canAccessEmployeeProfileOptions,
  decodeEmployeeProfileOptions,
  employeeProfileOptionsQueryKey,
} from '../src/features/employees/employee-profile-api.ts'
import {
  buildEmployeeCreateBody,
  buildEmployeeUpdateBody,
  verifyEmployeeMutationResponse,
} from '../src/features/employees/employee-profile-model.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const webAdminRoot = path.resolve(__dirname, '..')

const mkAccess = (roles, permissions, status = 'ready') => ({ status, roles, permissions })

test('EP-01: Decode valid EmployeeProfileOption[] response without mutating canonical strings', () => {
  const input = [
    { role: 'ONBOARD_STAFF', department: 'Hàng hải', position: 'Thuyền trưởng' },
    { role: 'SHIP_MANAGER', department: 'Quản lý đội tàu', position: 'Quản lý tàu' },
  ]
  const decoded = decodeEmployeeProfileOptions(input)
  assert.equal(decoded.length, 2)
  assert.deepEqual(decoded[0], {
    role: 'ONBOARD_STAFF',
    department: 'Hàng hải',
    position: 'Thuyền trưởng',
  })
  assert.notEqual(decoded, input)
})

test('EP-02: Reject malformed EmployeeProfileOption responses', () => {
  const invalidPayloads = [
    null,
    undefined,
    'not-an-array',
    { role: 'ONBOARD_STAFF', department: 'Hàng hải', position: 'Thuyền trưởng' },
    [null],
    [[]],
    [{ role: '', department: 'Hàng hải', position: 'Thuyền trưởng' }],
    [{ role: 'ONBOARD_STAFF', department: '   ', position: 'Thuyền trưởng' }],
    [{ role: 'ONBOARD_STAFF', department: 'Hàng hải', position: 123 }],
    [{ role: 'ONBOARD_STAFF', department: 'Hàng hải' }],
  ]
  for (const payload of invalidPayloads) {
    assert.throws(
      () => decodeEmployeeProfileOptions(payload),
      err => err && err.status === 502 && err.code === 'EMPLOYEE_PROFILE_OPTIONS_INVALID',
      `Expected 502 ApiError for payload: ${JSON.stringify(payload)}`,
    )
  }
})

test('EP-03: Empty catalog returns empty array with no static fallback', () => {
  const decoded = decodeEmployeeProfileOptions([])
  assert.deepEqual(decoded, [])
  const modelSource = fs.readFileSync(
    path.join(webAdminRoot, 'src/features/employees/employee-model.ts'),
    'utf8',
  )
  assert.equal(modelSource.includes('departmentPositions'), false)
  assert.equal(modelSource.includes('hrDepartmentList'), false)
  assert.equal(modelSource.includes('CUSTOM_OPTION'), false)
})

test('EP-19: EMPLOYEE_PROFILE_OPTION_INVALID maps to expected Vietnamese message and offers catalog reload', () => {
  const msg = businessErrorMessage('EMPLOYEE_PROFILE_OPTION_INVALID', 'raw server text')
  assert.equal(
    msg,
    'Bộ phận và chức vụ không còn phù hợp với vai trò đã chọn. Vui lòng tải lại danh mục và kiểm tra thông tin.',
  )
  const pageSource = fs.readFileSync(
    path.join(webAdminRoot, 'src/features/employees/EmployeesPage.tsx'),
    'utf8',
  )
  assert.ok(pageSource.includes("reason.code === 'EMPLOYEE_PROFILE_OPTION_INVALID'"))
  assert.ok(pageSource.includes('profileOptionsQuery.retry()'))
})

test('EP-20: Form stays open and preserves entered fields when API error occurs', () => {
  const pageSource = fs.readFileSync(
    path.join(webAdminRoot, 'src/features/employees/EmployeesPage.tsx'),
    'utf8',
  )
  const createCatchMatch = pageSource.match(
    /async function submitEmployee[\s\S]*?catch \(reason\) \{([\s\S]*?)\} finally/,
  )
  assert.ok(createCatchMatch, 'Expected catch block in submitEmployee')
  assert.equal(createCatchMatch[1].includes('setCreating(false)'), false)
  assert.equal(createCatchMatch[1].includes('resetForm()'), false)

  const editCatchMatch = pageSource.match(
    /async function submitEditEmployee[\s\S]*?catch \(reason\) \{([\s\S]*?)\} finally/,
  )
  assert.ok(editCatchMatch, 'Expected catch block in submitEditEmployee')
  assert.equal(editCatchMatch[1].includes('setEditingEmployee(null)'), false)
})

test('EP-21: Update payload only contains UpdateInput fields (no role, userId, or permissions)', () => {
  const body = buildEmployeeUpdateBody({
    fullName: '  Nguyễn Văn A  ',
    email: ' a@ocevie.vn ',
    phone: ' 0901234567 ',
    gender: 'MALE',
    dateOfBirth: '1990-01-15',
    address: ' Hải Phòng ',
    originalProfile: { department: 'Hàng hải', position: 'Thuyền trưởng' },
    selectedProfile: { department: 'Hàng hải', position: 'Thuyền trưởng' },
    profileChanged: false,
  })
  assert.deepEqual(Object.keys(body).sort(), [
    'address',
    'dateOfBirth',
    'department',
    'email',
    'fullName',
    'gender',
    'phone',
    'position',
  ])
  assert.equal('role' in body, false)
  assert.equal('roles' in body, false)
  assert.equal('userId' in body, false)
  assert.equal('permissions' in body, false)
})

test('EP-22: FE never sends captain_profile_verified or fabricates CAPTAIN account role', () => {
  const createBody = buildEmployeeCreateBody({
    employeeCode: 'NV-OBS-01',
    fullName: 'Trần Văn Thuyền',
    email: 'captain@ocevie.vn',
    phone: '',
    gender: '',
    dateOfBirth: '',
    address: '',
    department: 'Hàng hải',
    position: 'Thuyền trưởng',
    role: 'ONBOARD_STAFF',
  })
  assert.equal(createBody.role, 'ONBOARD_STAFF')
  assert.equal('captain_profile_verified' in createBody, false)
  assert.equal('captainProfileVerified' in createBody, false)

  const updateBody = buildEmployeeUpdateBody({
    fullName: 'Trần Văn Thuyền',
    email: 'captain@ocevie.vn',
    phone: '',
    gender: '',
    dateOfBirth: '',
    address: '',
    originalProfile: { department: null, position: null },
    selectedProfile: { department: 'Hàng hải', position: 'Thuyền trưởng' },
    profileChanged: true,
  })
  assert.equal('captain_profile_verified' in updateBody, false)
  assert.equal('captainProfileVerified' in updateBody, false)

  // Verify response guard rejects mismatched role or profile
  assert.throws(
    () =>
      verifyEmployeeMutationResponse(
        {
          employeeId: 'e1',
          userId: 'u1',
          employeeCode: 'NV-OBS-01',
          fullName: 'Trần Văn Thuyền',
          email: 'captain@ocevie.vn',
          department: 'Khác',
          position: 'Khác',
          status: 'PENDING_ACTIVATION',
          roles: ['ONBOARD_STAFF'],
        },
        {
          fullName: 'Trần Văn Thuyền',
          email: 'captain@ocevie.vn',
          role: 'ONBOARD_STAFF',
          department: 'Hàng hải',
          position: 'Thuyền trưởng',
        },
      ),
    err => err && err.status === 502,
  )
})

test('EP-23: Employee Excel import flow remains intact', () => {
  const importSource = fs.readFileSync(
    path.join(webAdminRoot, 'src/features/employees/EmployeeImportModal.tsx'),
    'utf8',
  )
  assert.ok(importSource.includes('/employees/imports/template'))
  assert.ok(importSource.includes('/employees/imports'))
  assert.ok(importSource.includes('/confirm'))
  assert.ok(importSource.includes('/result'))

  const pageSource = fs.readFileSync(
    path.join(webAdminRoot, 'src/features/employees/EmployeesPage.tsx'),
    'utf8',
  )
  assert.ok(pageSource.includes('<EmployeeImportModal'))
})

test('EP-24: Profile options permission rule and query guard block unauthorized actors', () => {
  const rule = apiPermissionRequirement('/employees/profile-options', 'GET')
  assert.ok(rule, 'GET /employees/profile-options must be mapped in api-permissions.json')

  const adminRead = mkAccess(['ADMIN'], ['USER_READ'])
  const adminCreate = mkAccess(['ADMIN'], ['USER_CREATE'])
  const hrRead = mkAccess(['HR_MANAGER'], ['USER_READ'])
  const hrCreate = mkAccess(['HR_MANAGER'], ['USER_CREATE'])
  const hrNoPerm = mkAccess(['HR_MANAGER'], ['CRUISE_READ'])
  const crmWithRead = mkAccess(['CRUISE_MANAGER'], ['USER_READ', 'USER_CREATE'])
  const opsWithRead = mkAccess(['OPERATIONS_MANAGER'], ['USER_READ'])
  const loadingAdmin = mkAccess(['ADMIN'], ['USER_READ'], 'loading')

  for (const allowed of [adminRead, adminCreate, hrRead, hrCreate]) {
    assert.equal(hasPermissions(allowed, rule), true)
    assert.equal(canAccessEmployeeProfileOptions(allowed), true)
  }
  for (const denied of [hrNoPerm, crmWithRead, opsWithRead, loadingAdmin]) {
    assert.equal(hasPermissions(denied, rule), false)
    assert.equal(canAccessEmployeeProfileOptions(denied), false)
  }

  // Query keys are scoped per actor and access flag
  assert.notEqual(
    employeeProfileOptionsQueryKey('user-hr', true),
    employeeProfileOptionsQueryKey('user-admin', true),
  )

  const pageSource = fs.readFileSync(
    path.join(webAdminRoot, 'src/features/employees/EmployeesPage.tsx'),
    'utf8',
  )
  assert.ok(pageSource.includes('if (!canLoadProfileOptions) return [] as EmployeeProfileOption[]'))
})
