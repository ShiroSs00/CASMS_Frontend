import test from 'node:test'
import assert from 'node:assert/strict'
import { staffingMissing, staffingUncoveredWindows, staffingReadiness, decodeSnapshot } from '../src/features/cruises/staffing/staffing-api.ts'
import { buildPreparationReviewModel } from '../src/features/cruises/model/preparation-review-model.ts'
import { aggregateShipOperations } from '../src/features/cruises/staffing/ship-operations-model.ts'
import { formatWorkforceBlocker } from '../src/features/cruises/model/supplier-workforce.ts'
import { canAccessCanonicalRoute, matchWorkspaceRoute } from '../src/shared/routing/index.ts'

const req = { id:'req',cruiseId:'cruise',cruiseCode:'HF01',cruiseName:'Fixture only',departure:'2030-01-01T00:00:00Z',returning:'2030-01-02T00:00:00Z',workflowVersion:'V3',status:'SHIP_REVIEWED',revision:3,requirements:[],needs:[],serviceNeeds:[] }
const summary = blockers => ({ blockers, assignments:[], managers:{financeOfficerId:'finance',shipManagerId:'ship',operationsManagerId:'ops'},companyStaff:[],requirement:null,canEditManagers:false,managerEditBlockers:[] })
const model = (request, blockers, sources={}) => buildPreparationReviewModel({staffing:{request,services:[],scheduleRevision:3,hasOperatingBudget:true},workforce:summary(blockers),sources:{staffing:'ready',workforce:'ready',...sources}})
const rows = request => aggregateShipOperations({handoffTasks:[],serviceLocations:[],staffingInbox:[],staffingPipeline:[request]})

test('T01/T02: server required 2 assigned 1/0 remains blocked with exact canonical evidence', () => {
  for (const assigned of [1,0]) {
    const code = `WORKFORCE_CREW_BELOW_REQUIREMENT:required=2,actual=${assigned}`
    const result = model(req,[code])
    assert.equal(result.hr.readiness.state,'BLOCKED')
    assert.equal(result.validation.blocking.find(item=>item.code===code)?.label,formatWorkforceBlocker(code))
    assert.match(result.validation.blocking.find(item=>item.code===code).label,new RegExp(`hiện có ${assigned}`))
    assert.equal(result.hr.stageCompleted,false)
  }
})
test('T03: only fresh canonical blockers=[] establishes readiness, without invented totals',()=>{
  const result=model(req,[])
  assert.equal(result.hr.readiness.state,'READY')
  assert.equal(result.hr.stageCompleted,true)
  assert.equal(result.hr.totalRequired,null)
  assert.equal(result.hr.totalAssigned,null)
  assert.equal(result.hr.shortfallCount,null)
})
test('T04/T05/T09: excess legacy/leadership assignments cannot cancel independent server shortages or double-count',()=>{
  const codes=['WORKFORCE_CREW_BELOW_REQUIREMENT:required=2,actual=1','WORKFORCE_HOUSEKEEPING_BELOW_REQUIREMENT:required=2,actual=0']
  const request={...req,needs:[{requiredCount:2,assignedUserIds:['leader','a','b','c']}],serviceNeeds:[{requiredCount:2,assignedUserIds:['leader','a','b','c']}]}
  const result=model(request,codes)
  assert.deepEqual(result.hr.readiness.blockers,codes)
  assert.equal(result.hr.stageCompleted,false)
  assert.equal(result.hr.shortfallCount,null)
  assert.equal(result.validation.blocking.filter(item=>codes.includes(item.code)).length,2)
})
test('T06: stale ship plan and stale/error retained sources never appear completed',()=>{
  for (const sources of [{staffing:'stale'},{workforce:'stale'},{workforce:'error'},{workforce:'denied'}]) {
    const result=model(req,[],sources)
    assert.notEqual(result.hr.readiness.state,'READY')
    assert.equal(result.hr.stageCompleted,false)
    assert.equal(result.ship.stageCompleted,false)
    assert.equal(result.hasUnverifiedEvidence,true)
  }
  assert.equal(model({...req,shipPlanStale:true},[]).hr.readiness.state,'STALE')
})
test('T07: absent, loading, denied and malformed evidence cannot become zero or ready',()=>{
  for (const data of [null,{}, {blockers:null},{blockers:['']},{blockers:[1]}]) {
    assert.equal(staffingReadiness(req,data,'ready').state,'UNKNOWN')
  }
  for (const state of ['loading','empty','error','denied']) assert.equal(staffingReadiness(req,summary([]),state).state,'UNKNOWN')
  assert.equal(staffingReadiness(null).state,'UNKNOWN')
  assert.equal(staffingMissing(req),null)
  assert.equal(staffingUncoveredWindows(req),null)
})
test('T08/T10/T11: retired Legacy/V2 counters stay unavailable, not a current operational-window gate',()=>{
  for (const workflowVersion of ['LEGACY','V2']) {
    const request={...req,workflowVersion,serviceNeeds:[{operationalWindowCount:3,uncoveredWindowCount:2}]}
    const result=model(request,[])
    assert.equal(result.hr.readiness.state,'NOT_APPLICABLE')
    assert.equal(result.hr.stageCompleted,false)
    assert.equal(result.hr.uncoveredWindowCount,null)
    assert.equal(result.asm.operationalWindowTotal,null)
    assert.equal(staffingUncoveredWindows(request),null)
  }
})
test('T12/T13: V3 summary and action items use canonical workforce gates, never retired G06/HR gates',()=>{
  const result=model(req,['V3_CAPTAIN_REQUIRED'])
  assert.ok(result.validation.blocking.some(item=>item.code==='V3_CAPTAIN_REQUIRED'))
  assert.ok(result.actionItems.some(item=>item.id==='workforce-readiness'&&item.ownerRole==='Quản lý lịch trình'))
  assert.equal(result.validation.blocking.some(item=>item.code.startsWith('G06')),false)
  assert.equal(result.validation.incomplete.some(item=>item.code==='HR_ASSIGNMENT_PENDING'),false)
  assert.equal(result.actionItems.some(item=>item.id==='hr-shortfall'||item.id==='hr-windows'),false)
})
test('T14: ship inbox admits lack of canonical workforce data and preserves assigned ship actions',()=>{
  const request={...req,status:'PENDING_SHIP_REVIEW'}
  const row=aggregateShipOperations({handoffTasks:[],serviceLocations:[],staffingInbox:[request],staffingPipeline:[request]})[0]
  assert.equal(row.isActionable,true)
  assert.equal(row.bucket,'ACTIONABLE')
  assert.equal(row.staffingReadiness.state,'UNKNOWN')
  assert.equal(row.missingHeadcount,null)
  assert.equal(row.uncoveredWindows,null)
  const stale=rows({...req,status:'OPS_APPROVED',shipPlanStale:true})[0]
  assert.equal(stale.bucket,'NEEDS_REVIEW')
  assert.notEqual(stale.statusTone,'success')
  assert.equal(stale.staffingReadiness.state,'STALE')
  assert.notEqual(rows({...req,status:'OPS_APPROVED'})[0].statusTone,'success')
})
test('T14: archived requests remain read-only in ship queue',()=>{
  for (const workflowVersion of ['LEGACY','V2']) {
    const row=rows({...req,workflowVersion,status:'PENDING_SHIP_REVIEW'})[0]
    assert.equal(row.hasActionableStaffing,false)
    assert.equal(row.staffingReadiness.state,'NOT_APPLICABLE')
  }
})
test('T16: retired ship create alias never becomes an ADMIN detail route',()=>{
  const actor=roles=>({status:'ready',roles,permissions:['SHIP_READ','SHIP_CREATE']})
  assert.equal(matchWorkspaceRoute('/admin/ships/new'),null)
  assert.equal(canAccessCanonicalRoute(['ADMIN'],'/admin/ships/new',actor(['ADMIN'])),false)
  assert.equal(canAccessCanonicalRoute(['SHIP_MANAGER'],'/ship-management/ships/new',actor(['SHIP_MANAGER'])),true)
  assert.equal(canAccessCanonicalRoute(['ADMIN'],'/admin/ships/ship-id',actor(['ADMIN'])),true)
})
test('T19: staffing snapshot guards retain stale flag and reject scope/version mismatch',()=>{
  assert.equal(decodeSnapshot({...req,shipPlanStale:true},'req').shipPlanStale,true)
  assert.throws(()=>decodeSnapshot(req,'different-request'))
  assert.throws(()=>decodeSnapshot({...req,workflowVersion:'UNKNOWN'},'req'))
})

test('OPS canonical review-details can establish workforce readiness without an inaccessible preparation source',()=>{
  const result=buildPreparationReviewModel({
    reviewDetails:{request:req,plannedServices:[],activities:[],staff:[],areas:[],terminalOptions:[],ship:null,positionOptions:[]},
    workforce:summary([]),sources:{staffing:'denied',reviewDetails:'ready',workforce:'ready'},
  })
  assert.equal(result.hr.readiness.state,'READY')
  assert.equal(result.hr.stageCompleted,true)
})