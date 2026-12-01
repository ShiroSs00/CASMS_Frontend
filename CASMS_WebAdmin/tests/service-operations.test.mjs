import assert from 'node:assert/strict'
import test from 'node:test'
import { decodeServiceOperationPolicy, decodeServiceOperationDefinitions, servicePolicyFingerprint } from '../src/features/service-packages/model/service-operations.ts'
import { apiPermissionRequirement, hasPermissions } from '../src/shared/auth/permission-policy.ts'

test('unconfigured source policy stays deny rather than inventing default operations', () => {
  const policy={resourceId:'service-1',resourceType:'SERVICE',configured:false,permissions:[]}
  assert.deepEqual(decodeServiceOperationPolicy(policy,'service-1'),policy)
  assert.throws(()=>decodeServiceOperationPolicy({...policy,resourceId:'foreign'},'service-1'))
  assert.throws(()=>decodeServiceOperationPolicy({...policy,permissions:['ACTIVITY_ATTENDANCE']},'service-1'))
  assert.throws(()=>decodeServiceOperationPolicy({...policy,permissions:['SERVICE_READ','SERVICE_READ']},'service-1'))
})
test('operation definitions retain the active API code contract and reject foreign resource types', () => {
  const definitions=[{code:'SERVICE_READ',resourceType:'SERVICE',category:'READ'}]
  assert.deepEqual(decodeServiceOperationDefinitions(definitions),definitions)
  assert.throws(()=>decodeServiceOperationDefinitions([{...definitions[0],resourceType:'ACTIVITY'}]))
  assert.throws(()=>decodeServiceOperationDefinitions([{permission:'SERVICE_READ',resourceType:'SERVICE',category:'READ'}]))
})
test('policy editor detects changed persisted configuration while ignoring set order', () => {
  const policy={resourceId:'s',resourceType:'SERVICE',configured:true,permissions:['SERVICE_READ','SERVICE_REQUEST_EXECUTE']}
  assert.equal(servicePolicyFingerprint(policy),servicePolicyFingerprint({...policy,permissions:[...policy.permissions].reverse()}))
  assert.notEqual(servicePolicyFingerprint(policy),servicePolicyFingerprint({...policy,permissions:[]}))
})
test('source-operation mutation belongs to authorized ASM even if another role advertises SERVICE_UPDATE', () => {
  const requirement=apiPermissionRequirement('/servicepackage/services/11111111-1111-1111-1111-111111111111/permissions','PUT')
  assert.ok(requirement)
  assert.equal(hasPermissions({status:'ready',roles:['ACTIVITY_SERVICE_MANAGER'],permissions:['SERVICE_UPDATE']},requirement),true)
  assert.equal(hasPermissions({status:'ready',roles:['ADMIN'],permissions:['SERVICE_UPDATE']},requirement),false)
  assert.equal(hasPermissions({status:'ready',roles:['ACTIVITY_SERVICE_MANAGER'],permissions:[]},requirement),false)
})
