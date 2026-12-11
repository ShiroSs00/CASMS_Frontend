import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeGroup, groupToForm, formToGroupRequest, coordinatorId, supplierCoverageLabel } from '../src/features/tour-groups/model/tour-group.ts'
import { tourGroupApi } from '../src/features/tour-groups/api/tour-group-api.ts'
import { readWorkforcePending, persistWorkforcePending, readCompanyStaffPending, persistCompanyStaffPending, companyStaffMutationConfirmed } from '../src/features/cruises/model/workforce-pending.ts'
import { setApiAccessToken } from '../src/shared/api/index.ts'
import { setSessionAccess } from '../src/shared/auth/index.ts'
const id='10000000-0000-4000-8000-000000000001', coordinator='10000000-0000-4000-8000-000000000002'
const raw={tourGroupId:id,shoreExcursionId:id,excursionName:'Tour',groupCode:'TG-1',maximumCapacity:10,assignedPassengers:0,availableCapacity:10,status:'PLANNED'}
test('canonical coordinator and supplier guide remain distinct through edit serialization',()=>{
 const row=normalizeGroup({...raw,guideId:id,internalCoordinatorUserId:coordinator,internalCoordinatorName:'Điều phối',supplierGuideReference:'Supplier guide A',supplierCoverageConfirmed:true})
 assert.equal(coordinatorId(row),coordinator)
 const request=formToGroupRequest(groupToForm(row))
 assert.equal(request.internalCoordinatorUserId,coordinator)
 assert.equal(request.supplierGuideReference,'Supplier guide A')
 assert.equal('guideId' in request,false)
 assert.equal(supplierCoverageLabel(row),'Đã xác nhận nguồn cung')
})
test('legacy guide stays readable but is not silently promoted into a new coordinator mutation',()=>{
 const row=normalizeGroup({...raw,guideId:coordinator,guideName:'Legacy'})
 assert.equal(coordinatorId(row),null)
 assert.equal(row.guideId,coordinator)
 assert.equal(groupToForm(row).internalCoordinatorUserId,'')
 assert.equal(row.supplierCoverageConfirmed,null)
 assert.equal(supplierCoverageLabel(row),'Chưa xác minh nguồn cung')
 assert.throws(()=>normalizeGroup({...raw,supplierCoverageConfirmed:'true'}))
})
test('coordinator endpoints use the latest verified coordinatorUserId PATCH DTO',async()=>{
 setSessionAccess({status:'ready',userId:'asm',roles:['ACTIVITY_SERVICE_MANAGER'],permissions:['TOUR_GROUP_GUIDE_ASSIGN'],error:''})
 setApiAccessToken('fixture')
 const original=globalThis.fetch, calls=[]
 globalThis.fetch=async(url,init)=>{calls.push([String(url),init]);return new Response(JSON.stringify(init?.method==='PATCH'?raw:[{id:coordinator,name:'Điều phối',roleInCruise:'TOUR_COORDINATOR'}]),{status:200})}
 try{
  await tourGroupApi.coordinatorOptions(id)
  await tourGroupApi.assignCoordinator(id,coordinator)
  assert.ok(calls[0][0].endsWith('/coordinator-options'))
  assert.ok(calls[1][0].endsWith('/coordinator'))
  assert.deepEqual(JSON.parse(calls[1][1].body),{coordinatorUserId:coordinator})
 }finally{globalThis.fetch=original;setApiAccessToken(null)}
})
test('workforce recovery restores only the same actor/cruise and retains assignment identities',()=>{
 const data=new Map(), storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)}
 const intent={kind:'TEAM',actorId:'crm',cruiseId:id,teamId:'team',expectedTeamRevision:2,planningMode:false,existingAssignmentIds:new Set(['before'])}
 assert.equal(persistWorkforcePending('crm',id,intent,storage),true)
 assert.deepEqual(readWorkforcePending('crm',id,storage).intent.existingAssignmentIds,new Set(['before']))
 assert.equal(readWorkforcePending('other',id,storage).intent,null)
 assert.equal(readWorkforcePending('crm',coordinator,storage).intent,null)
 data.set(`casms:workforce-pending:other:${id}`,data.get(`casms:workforce-pending:crm:${id}`))
 assert.equal(readWorkforcePending('other',id,storage).invalid,true)
})

test('company staff recovery survives reload, rejects other scope and requires exact canonical role/managers',()=>{
 const data=new Map(), storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)}
 const intent={kind:'ADD',actorId:'crm',cruiseId:id,userId:coordinator,roleInCruise:'TOUR_COORDINATOR'}
 assert.equal(persistCompanyStaffPending('crm',id,intent,storage),true)
 assert.deepEqual(readCompanyStaffPending('crm',id,storage).intent,intent)
 assert.equal(readCompanyStaffPending('other',id,storage).intent,null)
 const summary={companyStaff:[{userId:coordinator,roleInCruise:'ONBOARD_STAFF'}],managers:{financeOfficerId:null,shipManagerId:null,operationsManagerId:null}}
 assert.equal(companyStaffMutationConfirmed(intent,summary),false)
 summary.companyStaff[0].roleInCruise='TOUR_COORDINATOR'
 assert.equal(companyStaffMutationConfirmed(intent,summary),true)
 assert.equal(companyStaffMutationConfirmed({...intent,kind:'REMOVE'},summary),false)
 summary.companyStaff=[]
 assert.equal(companyStaffMutationConfirmed({...intent,kind:'REMOVE'},summary),true)
 const managers={kind:'MANAGERS',actorId:'crm',cruiseId:id,financeOfficerId:'f',shipManagerId:'s',operationsManagerId:'o'}
 assert.equal(companyStaffMutationConfirmed(managers,summary),false)
 summary.managers={financeOfficerId:'f',shipManagerId:'s',operationsManagerId:'o'}
 assert.equal(companyStaffMutationConfirmed(managers,summary),true)
})
