import assert from 'node:assert/strict'
import test from 'node:test'
import { programWriteAllowed, programReadOnlyReason, programLockReason } from '../src/features/activities/model/useActivityProgramAccess.ts'

test('program editor only unlocks on an explicit handoff grant and editable plan', () => {
  for (const planStatus of ['DRAFT', 'WITHDRAWN', 'REVISION_REQUESTED']) {
    assert.equal(programWriteAllowed({ mayConfigure: true, planStatus }), true)
    for (const mayConfigure of [false, null, undefined, 'true']) {
      assert.equal(programWriteAllowed({ mayConfigure, planStatus }), false)
    }
  }
  for (const planStatus of ['SUBMITTED', 'APPROVED', 'REJECTED', null, undefined]) {
    assert.equal(programWriteAllowed({ mayConfigure: true, planStatus }), false)
  }
  for (const value of [null, undefined, {}, 'true']) assert.equal(programWriteAllowed(value), false)
})

test('read-only guidance names the existing handoff recovery instead of requesting more permissions', () => {
  assert.match(programReadOnlyReason, /Quản lý lịch trình/)
  assert.match(programReadOnlyReason, /nhận lại việc/)
  assert.doesNotMatch(programReadOnlyReason, /quản trị viên|cấp quyền/i)
  assert.equal(programLockReason({ mayConfigure: true, planStatus: 'DRAFT' }), null)
  assert.match(programLockReason({ mayConfigure: true, planStatus: 'SUBMITTED' }), /kế hoạch đang khóa/)
  assert.equal(programLockReason({ mayConfigure: false, planStatus: 'DRAFT' }), programReadOnlyReason)
})
