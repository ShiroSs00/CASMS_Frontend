import assert from 'node:assert/strict'
import test from 'node:test'
import { planConditionTitle, planConditionMessage } from '../src/features/cruises/model/plan-condition-copy.ts'
import { planReviewActions } from '../src/features/cruises/model/plan-review.ts'

test('missing budget blocker directs the operator to the unmet prerequisite, not a generic API failure', () => {
  for (const manager of [true, false]) {
    assert.equal(planConditionMessage('PREPARATION_BUDGET_REQUIRED', manager), 'Lưu ngân sách vận hành hợp lệ trước khi gửi hồ sơ.')
  }
})

test('submitted and approved dossiers never tell the reviewer to send the dossier first', () => {
  assert.match(planConditionTitle(false, 'SUBMITTED'), /phê duyệt/)
  assert.doesNotMatch(planConditionTitle(false, 'SUBMITTED'), /trước khi gửi/)
  assert.match(planConditionTitle(true, 'SUBMITTED'), /đã gửi/)
  assert.match(planConditionTitle(false, 'APPROVED'), /đối chiếu lại/)
  assert.match(planConditionTitle(true, 'DRAFT'), /trước khi gửi/)
})

test('tax and package blockers name the responsible role and supported correction path', () => {
  const reviewer = planConditionMessage('SALE_TERMS_REQUIRED', false)
  assert.match(reviewer, /Điều kiện thương mại mở bán/)
  assert.match(reviewer, /Người lập không tự xét duyệt/)
  assert.doesNotMatch(reviewer, /Nhờ Quản lý vận hành|trước khi gửi/)
  assert.match(planConditionMessage('FARE_PLAN_SELECTION_REQUIRED', false), /Quản lý lịch trình/)
  assert.match(planConditionMessage('FARE_PLAN_SELECTION_REQUIRED', false), /khi được cấp quyền/)
  assert.match(planConditionMessage('SALE_TERMS_REQUIRED', true), /Quản lý vận hành phụ trách/)
  assert.match(planConditionMessage('SALE_TERMS_REQUIRED', false, 'SUBMITTED'), /mở lại hồ sơ/)
  for (const code of ['SALE_TERMS_REQUIRED', 'FARE_PLAN_SELECTION_REQUIRED']) {
    assert.match(planConditionMessage(code, true, 'SUBMITTED'), /Hồ sơ đã gửi/)
    assert.doesNotMatch(planConditionMessage(code, true, 'SUBMITTED'), /trước khi gửi/)
  }
  assert.equal(planConditionMessage('UNKNOWN_SERVER_BLOCKER', false), null)
})

test('copy changes preserve separate approval and Ready gates and server action authority', () => {
  const access = { roles: ['OPERATIONS_MANAGER'], userId: 'checker', canDo: () => true, has: () => true }
  const base = { planStatus:'SUBMITTED', allowedActions:['APPROVE'], planBlockers:[],readyBlockers:[],submittedBy:'maker' }
  assert.deepEqual(planReviewActions(base, access), ['approve'])
  assert.deepEqual(planReviewActions({ ...base, planStatus:'APPROVED', allowedActions:[] }, access), [])
  assert.deepEqual(planReviewActions({ ...base, planStatus:'APPROVED', allowedActions:['SET_READY'], readyBlockers:['GUIDANCE_PUBLICATION_REQUIRED'] }, access), [])
  assert.deepEqual(planReviewActions({ ...base, planStatus:'APPROVED', allowedActions:['SET_READY'] }, access), ['ready'])
  assert.deepEqual(planReviewActions({ ...base, submittedBy:'checker' }, access), [])
})
