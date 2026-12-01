import assert from 'node:assert/strict'
import test from 'node:test'
import { queueSelection, queueCount, planQueueConditions } from '../src/features/cruises/model/operations-queue.ts'
import * as queueContract from '../src/features/cruises/model/operations-queue.ts'
import { regulationsApi } from '../src/features/regulations/api/regulations-api.ts'
import { setApiAccessToken } from '../src/shared/api/client.ts'
import { setSessionAccess } from '../src/shared/auth/session-access.ts'
import { apiPermissionRequirement, hasPermissions } from '../src/shared/auth/permission-policy.ts'

test('queue follows URL mode and status on navigation, including back/forward', () => {
  assert.deepEqual(queueSelection(new URLSearchParams('mode=port-fees&filter=returned')), { mode: 'port-fees', filter: 'returned' })
  assert.deepEqual(queueSelection(new URLSearchParams('mode=tour-dossiers&filter=reviewed')), { mode: 'tour-dossiers', filter: 'reviewed' })
  assert.deepEqual(queueSelection(new URLSearchParams('mode=invalid&filter=invalid')), { mode: 'tour-dossiers', filter: 'pending' })
})
test('both budget read routes mirror the existing OPS confirmation authorization', () => {
  for (const path of ['/cruise-preparation-reviews/operating-budgets','/cruise-preparation-reviews/operating-budgets/cruise/history']) {
    const rule=apiPermissionRequirement(path)
    assert.ok(rule)
    assert.equal(hasPermissions({status:'ready',roles:['OPERATIONS_MANAGER'],permissions:['CRUISE_PREPARATION_CONFIRM']},rule),true)
    assert.equal(hasPermissions({status:'ready',roles:['CRUISE_MANAGER'],permissions:['CRUISE_PREPARATION_CONFIRM']},rule),false)
    assert.equal(hasPermissions({status:'ready',roles:['OPERATIONS_MANAGER'],permissions:['CRUISE_READ']},rule),false)
  }
})
test('unknown, loading, failed and genuinely empty queues stay distinct', () => {
  assert.equal(queueCount(null, false, null, 0, 'yêu cầu'), '')
  assert.equal(queueCount(null, true, null, 0, 'yêu cầu'), 'Đang tải…')
  assert.equal(queueCount(null, false, new Error('offline'), 0, 'yêu cầu'), 'Chưa tải được')
  assert.equal(queueCount([], false, null, 0, 'yêu cầu'), '0 yêu cầu')
})
test('program detail does not double count the same blocking rule', () => {
  assert.deepEqual(planQueueConditions({ planBlockers: ['PROGRAM_WINDOW_INVALID', 'MISSING_ONBOARD_STAFF'], programIssues: [{ code: 'PROGRAM_WINDOW_INVALID' }, { code: 'ONBOARD_STAFF_REQUIRED' }] }), ['PROGRAM_WINDOW_INVALID', 'MISSING_ONBOARD_STAFF'])
})
test('budget queue retains exact VND and refuses missing review authority or revision', () => {
  // Keep this financial-contract regression visible without preventing unrelated queue tests from loading.
  // Do not replace a removed decoder with a permissive test-side implementation.
  const decodeSubmittedBudgets = queueContract.decodeSubmittedBudgets
  assert.equal(typeof decodeSubmittedBudgets, 'function', 'Submitted budget decoder was removed; reconcile the active budget contract before closing this regression')
  const row = { cruiseId:'cruise',cruiseCode:'CR-1',cruiseName:'Chuyến thử',amountVnd:'999999999999999999',status:'SUBMITTED',reviewRevision:1,reason:null,submittedByName:null,canReview:false }
  assert.equal(decodeSubmittedBudgets([row])[0].amountVnd, '999999999999999999')
  assert.throws(() => decodeSubmittedBudgets([{ ...row, canReview: undefined }]))
  assert.throws(() => decodeSubmittedBudgets([{ ...row, reviewRevision: 0 }]))
  assert.throws(() => decodeSubmittedBudgets([{ ...row, amountVnd: 123 }]))
  const { reason, submittedByName, ...withoutOptionalFields } = row
  void reason; void submittedByName
  assert.equal(decodeSubmittedBudgets([withoutOptionalFields])[0].reason, null)
})
test('regulation adapter does not fabricate version one when Backend has no numeric revision', async t => {
  const original = globalThis.fetch
  setApiAccessToken('qa-only')
  setSessionAccess({ status:'ready',userId:'ops',roles:['OPERATIONS_MANAGER'],permissions:['REGULATION_READ'],error:'' })
  t.after(()=>{globalThis.fetch=original;setApiAccessToken(null);setSessionAccess({status:'anonymous',userId:null,roles:[],permissions:[],error:''})})
  globalThis.fetch=async()=>Response.json({success:true,data:{regulationId:'regulation',regulationCode:'RG-1',name:'Quy định thử',regulationType:'SAFETY',scope:'GLOBAL',value:'10',effectiveFrom:'2026-01-01T00:00:00Z',status:'ACTIVE'}})
  const result=await regulationsApi.get('regulation')
  assert.equal(result.regulation.version,null)
  assert.equal(result.capabilities.canActivate.allowed,false)
})
