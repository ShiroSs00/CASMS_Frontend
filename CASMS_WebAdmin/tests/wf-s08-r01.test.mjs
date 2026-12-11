import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { resolveRequirementLifecycle } from '../src/shared/lib/workforce-roles.ts'
import { decodeRequirement as decodeCatalog } from '../src/features/suppliers/operations/api/workforce-requirement-api.ts'
import { decodeOptions, decodeSummary } from '../src/features/cruises/api/supplier-workforce-api.ts'
import { workforceStageActionBlockers, isTeamSelectableInContext } from '../src/features/cruises/model/supplier-workforce.ts'
import { decodeV3DossierSnapshot } from '../src/features/cruises/model/v3-dossier-snapshot.ts'
import { CrmWorkforceTeamPicker } from '../src/features/cruises/components/CrmWorkforceTeamPicker.tsx'
import { setSessionAccess } from '../src/shared/auth/session-access.ts'
const id='11111111-1111-4111-8111-111111111111'
const team={teamId:id,teamCode:'PKG-01',teamName:'Gói vận hành tàu',teamType:'SHIP_CREW',revision:1,supplierId:id,supplierName:'Nhà cung cấp hợp lệ',offeringId:id,pricingUnit:'TEAM_TRIP',unitCostVnd:10000000,currency:'VND',costComponent:'ALL_IN',status:'ACTIVE',plannedHeadcount:20,actualRosterCount:0,roleCounts:{CAPTAIN:1,DECK_RATING:19},minPassengers:0,maxPassengers:300,maxCabins:null,minTripDays:1,maxTripDays:7,trafficScope:'DOMESTIC',billableDays:2,billableQuantity:1,estimatedTotalCostVnd:10000000,members:[],selectable:true,blockers:[],planningReady:true,operationalReady:true,dataOrigin:'OPERATIONAL',planningBlockers:[],operationalBlockers:[]}

test('ACTIVE is effective rather than estimate; legacy APPROVED remains readable',()=>{
 const day='2026-12-11'
 assert.equal(resolveRequirementLifecycle({status:'ACTIVE',planningReady:true,effectiveFrom:day},day).kind,'ACTIVE')
 assert.equal(resolveRequirementLifecycle({status:'APPROVED',effectiveFrom:day},day).kind,'APPROVED')
 assert.equal(resolveRequirementLifecycle({status:'ACTIVE',effectiveStatus:'SCHEDULED'},day).kind,'SCHEDULED')
 assert.equal(resolveRequirementLifecycle({status:'ACTIVE',effectiveStatus:'EXPIRED'},day).kind,'EXPIRED')
 assert.equal(resolveRequirementLifecycle({status:'ACTIVE',effectiveStatus:'UNVERIFIED'},day).kind,'UNKNOWN')
 assert.equal(resolveRequirementLifecycle({status:'ACTIVE',effectiveStatus:'FUTURE_STATE'},day).kind,'UNKNOWN')
 assert.equal(resolveRequirementLifecycle({status:'DRAFT'},day).kind,'DRAFT')
 assert.equal(resolveRequirementLifecycle({status:'ESTIMATE'},day).kind,'ESTIMATE')
 assert.equal(resolveRequirementLifecycle({status:'RETIRED'},day).kind,'RETIRED')
 assert.equal(resolveRequirementLifecycle({status:'UNRECOGNIZED',planningReady:true},day).kind,'UNKNOWN')
})

test('catalog decodes real activation evidence without rewriting legacy status',()=>{
 const record={requirementId:id,requirementCode:'R01',revision:2,maxServicePassengers:300,minCrew:20,minHousekeeping:10,minimumRoleCounts:{CAPTAIN:1},canEdit:false,canApprove:false,blockers:[],status:'ACTIVE',activatedBy:id,activatedAt:'2026-12-11T00:00:00Z'}
 assert.equal(decodeCatalog(record).status,'ACTIVE')
 assert.equal(decodeCatalog(record).activatedBy,id)
 assert.equal(decodeCatalog({...record,status:'APPROVED',activatedBy:null}).status,'APPROVED')
 assert.throws(()=>decodeCatalog({...record,activatedBy:123}))
})

test('preparation action uses server stage blockers instead of missing-requirement option diagnostics',()=>{
 const summary=decodeSummary({assignments:[],managers:{},companyStaff:[],blockers:[],requirement:null,readinessStage:'PREPARATION'})
 assert.equal(summary.readinessStage,'PREPARATION')
 assert.deepEqual(workforceStageActionBlockers(summary),[])
 const final=decodeSummary({assignments:[],managers:{},companyStaff:[],blockers:['WORKFORCE_REQUIREMENT_MISSING','WORKFORCE_OPERATIONAL_SAFETY_EVIDENCE_REQUIRED'],requirement:null,readinessStage:'OPERATIONAL'})
 assert.equal(final.readinessStage,'OPERATIONAL')
 assert.equal(workforceStageActionBlockers(final).length,2)
 assert.deepEqual(workforceStageActionBlockers({...summary,blockers:['WORKFORCE_REQUIREMENT_AMBIGUOUS']}),['WORKFORCE_REQUIREMENT_AMBIGUOUS'])
})

test('commercial package with zero roster remains selectable and displays package headcount',()=>{
 const options=decodeOptions({managers:{finance:[],ship:[],operations:[]},companyStaff:[],offerings:[],teams:[team],requirement:null,requirementBlockers:[]})
 assert.equal(options.teams[0].members.length,0)
 assert.equal(isTeamSelectableInContext(options.teams[0],false),true)
 setSessionAccess({status:'ready',userId:'crm',roles:['CRUISE_MANAGER'],permissions:['CRUISE_PREPARATION_SUBMIT'],error:''})
 const html=renderToStaticMarkup(createElement(CrmWorkforceTeamPicker,{cruiseId:id,teams:options.teams,offerings:[],assignments:[],editable:false,refreshing:false,onMutated(){}}))
 assert.match(html,/Số người theo gói/)
 assert.match(html,/>20</)
 assert.doesNotMatch(html,/chưa có danh sách nhân sự thực tế/)
})

test('historical snapshots preserve APPROVED and old revision without invented business version',()=>{
 const snapshot=decodeV3DossierSnapshot({workforceRequirementV3:{requirementCode:'OLD',revision:4,status:'APPROVED'}}).workforceRequirementV3
 assert.equal(snapshot.status,'APPROVED');assert.equal(snapshot.revision,4);assert.equal(snapshot.businessVersion,null)
})
