import test from 'node:test'
import assert from 'node:assert/strict'
import {
  getDepartmentsForRoles,
  getPositionsForDepartment,
  isHistoricalProfileOutsideCatalog,
  isValidProfileSelection,
  reconcileProfileOnRoleChange,
  resolveEmployeeProfilePayload,
  validateAssignableRoleSelection,
  validateProfilePairSelection,
} from '../src/features/employees/employee-profile-model.ts'

const CATALOG = Object.freeze([
  Object.freeze({ role: 'ONBOARD_STAFF', department: 'Hàng hải', position: 'Thuyền trưởng' }),
  Object.freeze({ role: 'ONBOARD_STAFF', department: 'Hàng hải', position: 'Sĩ quan boong' }),
  Object.freeze({ role: 'ONBOARD_STAFF', department: 'Buồng phòng', position: 'Nhân viên buồng phòng' }),
  Object.freeze({ role: 'SHIP_MANAGER', department: 'Hàng hải', position: 'Quản lý tàu' }),
  Object.freeze({ role: 'SHIP_MANAGER', department: 'Kỹ thuật tàu', position: 'Kỹ sư máy trưởng' }),
  Object.freeze({ role: 'FINANCE_OFFICER', department: 'Tài chính', position: 'Chuyên viên tài chính' }),
])

test('EP-04: Filter departments strictly by role without mutating catalog', () => {
  assert.deepEqual(getDepartmentsForRoles(CATALOG, ['ONBOARD_STAFF']), ['Hàng hải', 'Buồng phòng'])
  assert.deepEqual(getDepartmentsForRoles(CATALOG, ['FINANCE_OFFICER']), ['Tài chính'])
  assert.deepEqual(getDepartmentsForRoles(CATALOG, ['UNKNOWN_ROLE']), [])
  assert.deepEqual(getDepartmentsForRoles(CATALOG, []), [])
})

test('EP-05: Filter positions strictly by role and department', () => {
  assert.deepEqual(
    getPositionsForDepartment(CATALOG, ['ONBOARD_STAFF'], 'Hàng hải'),
    ['Thuyền trưởng', 'Sĩ quan boong'],
  )
  assert.deepEqual(
    getPositionsForDepartment(CATALOG, ['SHIP_MANAGER'], 'Hàng hải'),
    ['Quản lý tàu'],
  )
  assert.deepEqual(
    getPositionsForDepartment(CATALOG, ['ONBOARD_STAFF'], 'Kỹ thuật tàu'),
    [],
  )
  assert.deepEqual(getPositionsForDepartment(CATALOG, ['ONBOARD_STAFF'], ''), [])
})

test('EP-06: Reject invalid (role, department, position) tuple', () => {
  assert.equal(isValidProfileSelection(CATALOG, ['ONBOARD_STAFF'], 'Hàng hải', 'Quản lý tàu'), false)
  assert.equal(isValidProfileSelection(CATALOG, ['FINANCE_OFFICER'], 'Hàng hải', 'Thuyền trưởng'), false)
  const errors = validateProfilePairSelection(CATALOG, ['ONBOARD_STAFF'], 'Hàng hải', 'Quản lý tàu')
  assert.ok(errors.department)
  assert.ok(errors.position)
})

test('EP-07: Allow both department and position empty', () => {
  assert.equal(isValidProfileSelection(CATALOG, ['ONBOARD_STAFF'], null, null), true)
  assert.equal(isValidProfileSelection(CATALOG, ['ONBOARD_STAFF'], '', ''), true)
  assert.equal(isValidProfileSelection(CATALOG, ['ONBOARD_STAFF'], '   ', null), true)
  assert.deepEqual(validateProfilePairSelection(CATALOG, ['ONBOARD_STAFF'], null, null), {})
})

test('EP-08: Reject department without position', () => {
  assert.equal(isValidProfileSelection(CATALOG, ['ONBOARD_STAFF'], 'Hàng hải', null), false)
  assert.equal(isValidProfileSelection(CATALOG, ['ONBOARD_STAFF'], 'Hàng hải', ''), false)
  const errors = validateProfilePairSelection(CATALOG, ['ONBOARD_STAFF'], 'Hàng hải', '')
  assert.ok(errors.position)
  assert.equal(errors.department, undefined)
})

test('EP-09: Reject position without department', () => {
  assert.equal(isValidProfileSelection(CATALOG, ['ONBOARD_STAFF'], null, 'Thuyền trưởng'), false)
  assert.equal(isValidProfileSelection(CATALOG, ['ONBOARD_STAFF'], '', 'Thuyền trưởng'), false)
  const errors = validateProfilePairSelection(CATALOG, ['ONBOARD_STAFF'], '', 'Thuyền trưởng')
  assert.ok(errors.department)
  assert.equal(errors.position, undefined)
})

test('EP-10: Reset invalid selections on role change and never auto-select first position', () => {
  // Department still exists for SHIP_MANAGER ('Hàng hải'), but 'Thuyền trưởng' is invalid -> clear position only
  const partial = reconcileProfileOnRoleChange(CATALOG, 'SHIP_MANAGER', 'Hàng hải', 'Thuyền trưởng')
  assert.deepEqual(partial, {
    department: 'Hàng hải',
    position: '',
    cleared: true,
    clearedFields: ['position'],
  })

  // Department does not exist for FINANCE_OFFICER -> clear both
  const full = reconcileProfileOnRoleChange(CATALOG, 'FINANCE_OFFICER', 'Hàng hải', 'Thuyền trưởng')
  assert.deepEqual(full, {
    department: '',
    position: '',
    cleared: true,
    clearedFields: ['department', 'position'],
  })
})

test('EP-11: Preserve still-valid department and position when changing role', () => {
  const sharedCatalog = [
    ...CATALOG,
    { role: 'SHIP_MANAGER', department: 'Hàng hải', position: 'Sĩ quan boong' },
  ]
  const kept = reconcileProfileOnRoleChange(sharedCatalog, 'SHIP_MANAGER', 'Hàng hải', 'Sĩ quan boong')
  assert.deepEqual(kept, {
    department: 'Hàng hải',
    position: 'Sĩ quan boong',
    cleared: false,
    clearedFields: [],
  })
})

test('EP-12: Support multi-role employees with deduplicated departments and positions', () => {
  const roles = ['ONBOARD_STAFF', 'SHIP_MANAGER']
  assert.deepEqual(getDepartmentsForRoles(CATALOG, roles), [
    'Hàng hải',
    'Buồng phòng',
    'Kỹ thuật tàu',
  ])
  assert.deepEqual(getPositionsForDepartment(CATALOG, roles, 'Hàng hải'), [
    'Thuyền trưởng',
    'Sĩ quan boong',
    'Quản lý tàu',
  ])
  assert.equal(isValidProfileSelection(CATALOG, roles, 'Kỹ thuật tàu', 'Kỹ sư máy trưởng'), true)
  assert.equal(isValidProfileSelection(CATALOG, roles, 'Hàng hải', 'Thuyền trưởng'), true)
})

test('EP-13: Reject cross-combining department and position from different tuples', () => {
  const roles = ['ONBOARD_STAFF', 'SHIP_MANAGER']
  // 'Buồng phòng' belongs to ONBOARD_STAFF and 'Quản lý tàu' belongs to SHIP_MANAGER ('Hàng hải')
  assert.equal(isValidProfileSelection(CATALOG, roles, 'Buồng phòng', 'Quản lý tàu'), false)
  assert.equal(isValidProfileSelection(CATALOG, roles, 'Kỹ thuật tàu', 'Thuyền trưởng'), false)
})

test('EP-14: Detect and preserve untouched historical profile outside catalog', () => {
  const historical = { department: 'Phòng vận hành cũ', position: 'Tổ trưởng cũ' }
  assert.equal(isHistoricalProfileOutsideCatalog(CATALOG, ['ONBOARD_STAFF'], historical), true)
  const payload = resolveEmployeeProfilePayload(
    historical,
    { department: null, position: null },
    false,
  )
  assert.deepEqual(payload, historical)
})

test('EP-15: Preserve exact whitespace, case, null, and empty string of untouched historical profile', () => {
  const cases = [
    { department: '  Hàng hải ', position: 'THUYỀN TRƯỞNG' },
    { department: '', position: '' },
    { department: null, position: null },
    { department: '', position: null },
    { department: '  Legacy Dept  ', position: null },
  ]
  for (const original of cases) {
    const resolved = resolveEmployeeProfilePayload(
      original,
      { department: 'Hàng hải', position: 'Thuyền trưởng' },
      false,
    )
    assert.strictEqual(resolved.department, original.department)
    assert.strictEqual(resolved.position, original.position)
  }
})

test('EP-16: Edited profile must be validated against current catalog and return canonical values', () => {
  const original = { department: 'Phòng cũ', position: 'Chức vụ cũ' }
  const invalidEditErrors = validateProfilePairSelection(
    CATALOG,
    ['ONBOARD_STAFF'],
    'Phòng cũ',
    'Chức vụ cũ',
  )
  assert.ok(invalidEditErrors.department)

  const validEditErrors = validateProfilePairSelection(
    CATALOG,
    ['ONBOARD_STAFF'],
    'Hàng hải',
    'Thuyền trưởng',
  )
  assert.deepEqual(validEditErrors, {})

  const resolvedValid = resolveEmployeeProfilePayload(
    original,
    { department: 'Hàng hải', position: 'Thuyền trưởng' },
    true,
  )
  assert.deepEqual(resolvedValid, { department: 'Hàng hải', position: 'Thuyền trưởng' })

  const resolvedCleared = resolveEmployeeProfilePayload(
    original,
    { department: '', position: '' },
    true,
  )
  assert.deepEqual(resolvedCleared, { department: null, position: null })
})

test('EP-17: Reject role not present in assignableRoles', () => {
  const err = validateAssignableRoleSelection('ADMIN', ['ONBOARD_STAFF', 'SHIP_MANAGER'])
  assert.ok(err)
  assert.equal(validateAssignableRoleSelection('ONBOARD_STAFF', ['ONBOARD_STAFF', 'SHIP_MANAGER']), undefined)
})

test('EP-18: Reject any role when assignableRoles is empty', () => {
  const err = validateAssignableRoleSelection('ONBOARD_STAFF', [])
  assert.ok(err)
})
