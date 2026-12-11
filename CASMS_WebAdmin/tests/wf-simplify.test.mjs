import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveRequirementLifecycle } from '../src/shared/lib/workforce-roles.ts'
import { workforceRequirementApi } from '../src/features/suppliers/operations/api/workforce-requirement-api.ts'
import { staffingApi } from '../src/features/cruises/staffing/staffing-api.ts'
import { businessErrorMessage } from '../src/shared/api/business-errors.ts'
import { setApiAccessToken } from '../src/shared/api/index.ts'
import { setSessionAccess } from '../src/shared/auth/session-access.ts'

const id='11111111-1111-4111-8111-111111111111'
const row={requirementId:id,requirementCode:'WF-2',revision:2,maxServicePassengers:100,minCrew:5,minHousekeeping:3,minimumRoleCounts:{CAPTAIN:1},canEdit:false,canApprove:false,blockers:[],status:'APPROVED',effectiveFrom:'2036-01-01',effectiveTo:null}

test('effective lifecycle has future/current/expired/unknown states and exclusive end',()=>{
 const date='2026-12-11'
 assert.equal(resolveRequirementLifecycle({status:'APPROVED',effectiveFrom:'2026-12-12'},date).kind,'SCHEDULED')
 assert.equal(resolveRequirementLifecycle({status:'APPROVED',effectiveFrom:date},date).kind,'APPROVED')
 assert.equal(resolveRequirementLifecycle({status:'APPROVED',effectiveFrom:'2026-01-01',effectiveTo:date},date).kind,'EXPIRED')
 assert.equal(resolveRequirementLifecycle({status:'ESTIMATE',planningReady:true},date).kind,'ESTIMATE')
 assert.equal(resolveRequirementLifecycle({status:'UNRECOGNIZED',operationalReady:true},date).kind,'UNKNOWN')
})

test('new requirement failure reasons have distinct business copy',()=>{
 const codes=['WORKFORCE_REQUIREMENT_CAPACITY_INSUFFICIENT','WORKFORCE_REQUIREMENT_NOT_YET_EFFECTIVE','WORKFORCE_REQUIREMENT_EXPIRED','WORKFORCE_REQUIREMENT_WINDOW_NOT_COVERED','WORKFORCE_REQUIREMENT_ESTIMATE_ONLY','STAFF_INTERNAL_ASSIGNMENT_INCOMPLETE']
 const messages=codes.map(code=>businessErrorMessage(code,''))
 assert.equal(new Set(messages).size,codes.length)
 for(let i=0;i<codes.length;i++) assert.equal(messages[i].includes(codes[i]),false)
})

test('save-and-apply and successor each use a single mutation with revision',async()=>{
 setSessionAccess({status:'ready',userId:'ops',roles:['OPERATIONS_MANAGER'],permissions:[],error:''});setApiAccessToken('test')
 const original=globalThis.fetch, requests=[]
 globalThis.fetch=async(url,options)=>{requests.push({url:String(url),method:options?.method,body:JSON.parse(options?.body??'{}')});return new Response(JSON.stringify({success:true,data:row}),{headers:{'Content-Type':'application/json'}})}
 try {
  await workforceRequirementApi.create({intent:'SAVE_AND_APPLY'})
  assert.equal(requests.length,1);assert.equal(requests[0].body.intent,'SAVE_AND_APPLY')
  await workforceRequirementApi.successor(id,{intent:'SAVE_DRAFT',expectedRevision:2})
  assert.equal(requests.length,2);assert.ok(requests[1].url.endsWith('/successors'));assert.equal(requests[1].body.expectedRevision,2)
  assert.equal(requests.some(r=>r.url.endsWith('/approve')),false)
 } finally {globalThis.fetch=original}
})

test('work-plan does not fabricate zero demand on malformed response',async()=>{
 setSessionAccess({status:'ready',userId:'hr',roles:['HR_MANAGER'],permissions:['CRUISE_STAFF_READ','CRUISE_STAFF_ASSIGN'],error:''});setApiAccessToken('test')
 const original=globalThis.fetch
 globalThis.fetch=async()=>new Response(JSON.stringify({success:true,data:{windows:[{windowId:id,userIds:[]}],allowedActions:['ASSIGN_INTERNAL_STAFF']}}),{headers:{'Content-Type':'application/json'}})
 try { await assert.rejects(()=>staffingApi.workPlan(id),/Chưa xác minh/) } finally {globalThis.fetch=original}
})
