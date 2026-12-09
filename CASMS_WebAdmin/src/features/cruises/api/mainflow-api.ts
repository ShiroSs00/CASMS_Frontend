import { isInitialPlanSubmission, submittedSaleScope, supportsCommercialScope, type SaleScope } from '../model/crm-commercial-scope'
import {planEvidence} from '../model/plan-evidence'
import { ApiError, apiRequest } from '@/shared/api'
import {coordinatorDossierSections, preparationApi, type PreparationDashboard} from './preparation-api'
export type DossierSubmission={preparationEvidence:string;preparationRevisions:Record<string,number>;pendingPreparationCodes:string[];saleScope?:SaleScope}
export type RevisionOptions={recallPackages?:boolean;recallSaleTerms?:boolean}
export type MainflowAction='submit'|'withdraw'|'approve'|'reject'|'request-revision'|'ready'
export type ProgramIssue={code:string;kind:'ACTIVITY'|'EXCURSION'|'SERVICE';itemId:string;name:string;startsAt:string|null;endsAt:string|null;earliestStart:string|null;latestEnd:string|null;timeZoneId:string|null}
export type DecisionEvent={eventId:string;revision:number;action:string;actorId:string;reason:string|null;occurredAt:string|null}
export type PlanDecisionIntent={
 cruiseId:string
 userId:string
 action:MainflowAction
 expectedPlanRevision:number
 submittedRevision:number|null
 fingerprint:string
 beforePlanStatus:PlanView['planStatus']
 beforeReadyStatus:PlanView['readyStatus']
 beforeStaffing?:StaffingApprovalSummary|null
 reason:string
 submissionMode:'initial'|'supplement'|null
 saleScope?:SaleScope
 pendingPreparationCodes:string[]
 preparationRevisions:Record<string,number>
 recallPackages:boolean
 recallSaleTerms:boolean
}
export type RecoveryOutcome='CONFIRMED'|'CONFIRMED_WITH_SUBSEQUENT_UPDATE'|'CONFLICTING_RESULT'|'NOT_APPLIED'|'UNRESOLVED'
export type StaffingApprovalSummary={requestId:string;status:string;revision:number|null;workflowVersion:string|null}
export type PlanView={unifiedPackageReview?:boolean;cruisePackagePricing?:boolean;cruiseId:string;revision:number;submittedRevision:number|null;cruiseCode:string;cruiseName?:string|null;shipId?:string|null;shipName?:string|null;departureDatetime?:string|null;submittedByName:string|null;planStatus:'DRAFT'|'SUBMITTED'|'APPROVED'|'REJECTED'|'REVISION_REQUESTED'|'WITHDRAWN';submittedBy:string|null;submittedAt:string|null;reviewedBy:string|null;reviewedAt:string|null;reason:string|null;submittedSnapshot:unknown;fingerprint:string;readyStatus:'NOT_READY'|'READY'|'INVALIDATED';readyNeedsRefresh?:boolean;readyBy:string|null;readyAt:string|null;programIssues?:ProgramIssue[];planBlockers:string[];readyBlockers:string[];allowedActions:string[];windows:{expectedRevision:number;bookingOpensAt:string|null;bookingClosesAt:string|null;guidanceOpensAt:string|null;guidanceClosesAt:string|null};recentEvents?:DecisionEvent[];staffingApproval?:StaffingApprovalSummary|null;subsequentlyUpdated?:boolean;readbackUnverified?:boolean}
export function expectedEventAction(action:MainflowAction,submissionMode:'initial'|'supplement'|null):string{
 switch(action){
  case 'submit':return submissionMode==='supplement'?'SUPPLEMENT_PREPARATION':'SUBMIT'
  case 'withdraw':return 'WITHDRAW'
  case 'approve':return 'APPROVE'
  case 'reject':return 'REJECT'
  case 'request-revision':return 'REQUEST_REVISION'
  case 'ready':return 'SET_READY'
 }
}
export function evaluateDecisionEvidence(actual:PlanView,intent:PlanDecisionIntent):{outcome:RecoveryOutcome;event?:DecisionEvent}{
 const expectedAction=expectedEventAction(intent.action,intent.submissionMode)
 const targetRev=intent.expectedPlanRevision+1
 const events=actual.recentEvents??[]
 const atTarget=events.find(ev=>ev.revision===targetRev)
 if(atTarget){
  const reasonMatches=!['reject','request-revision'].includes(intent.action)||(atTarget.reason??'').trim()===intent.reason.trim()
  if(atTarget.action===expectedAction&&atTarget.actorId===intent.userId&&reasonMatches){
   if (intent.action === 'submit' && intent.submissionMode === 'initial' && intent.saleScope) {
    const scopeOutcome = submissionScopeEvidence(actual, targetRev, intent.saleScope)
    if (scopeOutcome !== 'MATCHED') return { outcome: scopeOutcome === 'MISMATCHED' ? 'CONFLICTING_RESULT' : 'UNRESOLVED', event: atTarget }
   }
   if (intent.action === 'approve' && intent.beforeStaffing?.workflowVersion === 'V3') {
    const sa = actual.staffingApproval
    if (!sa || sa.requestId !== intent.beforeStaffing.requestId || sa.status !== 'OPS_APPROVED') {
     return { outcome: 'UNRESOLVED', event: atTarget }
    }
    if (intent.beforeStaffing.revision != null && sa.revision != null && sa.revision < intent.beforeStaffing.revision) {
     return { outcome: 'UNRESOLVED', event: atTarget }
    }
   }
   return {outcome:actual.revision>targetRev?'CONFIRMED_WITH_SUBSEQUENT_UPDATE':'CONFIRMED',event:atTarget}
  }
  return {outcome:'CONFLICTING_RESULT',event:atTarget}
 }
 if(actual.revision===intent.expectedPlanRevision){
  return {outcome:'NOT_APPLIED'}
 }
 if(actual.revision<intent.expectedPlanRevision){
  return {outcome:'CONFLICTING_RESULT'}
 }
 return {outcome:'UNRESOLVED'}
}
function submissionScopeEvidence(view: PlanView, revision: number, expected: SaleScope) {
 if (view.submittedRevision !== revision || view.submittedSnapshot == null) return 'UNAVAILABLE'
 const actual = submittedSaleScope(view.submittedSnapshot)
 if (actual === null) {
  // The BE omits plannedSaleScope on whole-cruise snapshots.
  if (!view.submittedSnapshot || typeof view.submittedSnapshot !== 'object' || Array.isArray(view.submittedSnapshot)
   || 'plannedSaleScope' in view.submittedSnapshot || planEvidence(view.submittedSnapshot).packages.length === 0) return 'UNAVAILABLE'
  return expected === 'WHOLE_CRUISE' ? 'MATCHED' : 'MISMATCHED'
 }
 return actual === expected ? 'MATCHED' : 'MISMATCHED'
}

const path=(id:string)=>`/cruise-plans/${encodeURIComponent(id)}`
export function decodePlan(value:PlanView,id:string):PlanView{
 if(!value||value.cruiseId!==id||!Number.isSafeInteger(value.revision)||!['DRAFT','SUBMITTED','APPROVED','REJECTED','REVISION_REQUESTED','WITHDRAWN'].includes(value.planStatus)||!['NOT_READY','READY','INVALIDATED'].includes(value.readyStatus)||!Array.isArray(value.allowedActions)||!Array.isArray(value.planBlockers)||!Array.isArray(value.readyBlockers)||typeof value.fingerprint!=='string'||!value.windows)throw new ApiError('Không thể hoàn tất thao tác. Vui lòng tải lại và thử lại.',502)
 const strings=(items:string[])=>items.every(item=>typeof item==='string'&&Boolean(item.trim()))
 const instant=(time:string|null)=>time===null||typeof time==='string'&&Number.isFinite(Date.parse(time))
 if(value.revision<0||!value.fingerprint.trim()||!strings(value.allowedActions)||!strings(value.planBlockers)||!strings(value.readyBlockers)||!Number.isSafeInteger(value.windows.expectedRevision)||value.windows.expectedRevision<0||![value.windows.bookingOpensAt,value.windows.bookingClosesAt,value.windows.guidanceOpensAt,value.windows.guidanceClosesAt].every(instant)||value.submittedRevision!=null&&(!Number.isSafeInteger(value.submittedRevision)||value.submittedRevision<0)||value.cruisePackagePricing!=null&&typeof value.cruisePackagePricing!=='boolean'||value.unifiedPackageReview!=null&&typeof value.unifiedPackageReview!=='boolean'||![value.submittedAt,value.reviewedAt,value.readyAt].every(instant))throw new ApiError('Hồ sơ kế hoạch thiếu phiên dữ liệu hoặc thời gian hợp lệ. Tải lại trước khi thao tác.',502)
 if(value.programIssues!==undefined){
  if(!Array.isArray(value.programIssues))throw new ApiError('Chưa đọc được chi tiết lỗi chương trình.',502)
  for(const issue of value.programIssues){
   const datesValid=issue&&[issue.startsAt,issue.endsAt,issue.earliestStart,issue.latestEnd].every(t=>t===null||typeof t==='string'&&Number.isFinite(Date.parse(t)))
   if(!issue||typeof issue.code!=='string'||!['ACTIVITY','EXCURSION','SERVICE'].includes(issue.kind)||typeof issue.itemId!=='string'||!issue.itemId||typeof issue.name!=='string'||issue.timeZoneId!==null&&typeof issue.timeZoneId!=='string'||!datesValid)throw new ApiError('Chưa đọc được chi tiết lỗi chương trình.',502)
  }
 }
 if(value.recentEvents!==undefined){
  if(!Array.isArray(value.recentEvents)||value.recentEvents.some(ev=>!ev||typeof ev.eventId!=='string'||!ev.eventId||!Number.isSafeInteger(ev.revision)||ev.revision<0||typeof ev.action!=='string'||!ev.action||typeof ev.actorId!=='string'||!ev.actorId||!instant(ev.occurredAt)))throw new ApiError('Chưa đọc được lịch sử quyết định hồ sơ.',502)
 }
 if(value.staffingApproval!=null){
  const sa=value.staffingApproval
  if(typeof sa.requestId!=='string'||!sa.requestId||typeof sa.status!=='string'||!sa.status||(sa.revision!=null&&(!Number.isSafeInteger(sa.revision)||sa.revision<0)))throw new ApiError('Chưa đọc được trạng thái phê duyệt nhân sự liên kết.',502)
 }
 if(value.unifiedPackageReview&&value.submittedSnapshot!=null&&submittedSaleScope(value.submittedSnapshot)!=='CABIN_ONLY'&&!planEvidence(value.submittedSnapshot).hasPackages)throw new ApiError('Bản hồ sơ thiếu bằng chứng gói đã chọn. Tải lại trước khi xét duyệt.',502)
 return value
}
export const mainflowApi={
 async get(id:string,signal?:AbortSignal){return decodePlan(await apiRequest<PlanView>(path(id),{signal}),id)},
 async queue(signal?:AbortSignal,includeReviewed=false){const rows=await apiRequest<PlanView[]>('/cruise-plans',{signal,query:{includeReviewed}});if(!Array.isArray(rows)||rows.some(row=>!row||typeof row.cruiseId!=='string'||!row.cruiseId))throw new ApiError('Chưa đọc được danh sách kế hoạch khởi hành.',502);return rows.map(row=>decodePlan(row,row.cruiseId))},
 async action(view:PlanView,action:MainflowAction,reason:string,dossier?:DossierSubmission,revisionOptions?:RevisionOptions,actorUserId?:string){
  if(action==='submit'&&!dossier)throw new ApiError('Tải lại hồ sơ trước khi gửi.',422,'PREPARATION_REVISIONS_REQUIRED')
  const submissionMode:PlanDecisionIntent['submissionMode']=action==='submit'?(['SUBMITTED','APPROVED'].includes(view.planStatus)?'supplement':'initial'):null
  const saleScope = action === 'submit' && isInitialPlanSubmission(view.planStatus) && supportsCommercialScope(view) ? dossier?.saleScope : undefined
  const intent:PlanDecisionIntent={
   cruiseId:view.cruiseId,
   userId:actorUserId??'',
   action,
   expectedPlanRevision:view.revision,
   submittedRevision:view.submittedRevision,
   fingerprint:view.fingerprint,
   beforePlanStatus:view.planStatus,
   beforeReadyStatus:view.readyStatus,
   beforeStaffing:view.staffingApproval??null,
   reason:reason.trim(),
   submissionMode,
   saleScope,
   pendingPreparationCodes:dossier?.pendingPreparationCodes??[],
   preparationRevisions:dossier?.preparationRevisions??{},
   recallPackages:Boolean(revisionOptions?.recallPackages),
   recallSaleTerms:Boolean(revisionOptions?.recallSaleTerms),
  }
  const saved=decodePlan(await apiRequest<PlanView>(`${path(view.cruiseId)}/${action}`,{method:'POST',body:{expectedRevision:view.revision,reason,fingerprint:view.fingerprint,...(action==='submit'&&dossier?{preparationEvidence:dossier.preparationEvidence,preparationRevisions:dossier.preparationRevisions,...(saleScope?{saleScope}:{})}:{}),...(action==='request-revision'&&revisionOptions?{recallPackages:Boolean(revisionOptions.recallPackages),recallSaleTerms:Boolean(revisionOptions.recallSaleTerms)}:{})}}),view.cruiseId)
  if(saleScope && submissionScopeEvidence(saved, view.revision + 1, saleScope) !== 'MATCHED')
   throw new ApiError('Phản hồi chưa xác nhận phương án thương mại vừa trình. Hãy đối chiếu hồ sơ.',502)
  if(saved.revision<view.revision+1)throw new ApiError('Phản hồi máy chủ chưa xác nhận phiên bản quyết định mới. Vui lòng đối chiếu lại.',502)
  if(actorUserId&&saved.recentEvents){
   const immediate=evaluateDecisionEvidence(saved,intent)
   if(immediate.outcome==='CONFLICTING_RESULT'||immediate.outcome==='NOT_APPLIED')throw new ApiError('Phản hồi máy chủ không khớp quyết định vừa gửi. Vui lòng đối chiếu lại.',502)
  }
  let readback:PlanView
  try{readback=await this.get(view.cruiseId)}catch{return {...saved,readbackUnverified:true}}
  if(saleScope && submissionScopeEvidence(readback, view.revision + 1, saleScope) !== 'MATCHED')
   return {...readback,readbackUnverified:true}
  if(readback.revision<saved.revision)throw new ApiError('Hệ thống chưa xác nhận được kết quả. Vui lòng kiểm tra lại trạng thái trước khi gửi tiếp.',502)
  if(actorUserId&&readback.recentEvents){
   const verified=evaluateDecisionEvidence(readback,intent)
   if(verified.outcome==='CONFLICTING_RESULT'||verified.outcome==='NOT_APPLIED'){
    throw new ApiError('Hệ thống chưa xác nhận được kết quả khớp quyết định vừa gửi. Vui lòng đối chiếu lại.',502)
   }
   if(verified.outcome==='UNRESOLVED'){
    return {...readback,readbackUnverified:true}
   }
  }else if(action==='approve'&&view.staffingApproval?.workflowVersion==='V3'){
   const sa=readback.staffingApproval
   if(!sa||sa.requestId!==view.staffingApproval.requestId||sa.status!=='OPS_APPROVED'){
    return {...readback,readbackUnverified:true}
   }
  }else if(readback.revision===saved.revision&&(readback.planStatus!==saved.planStatus||readback.readyStatus!==saved.readyStatus)){
   throw new ApiError('Hệ thống chưa xác nhận được kết quả. Vui lòng kiểm tra lại trạng thái trước khi gửi tiếp.',502)
  }
  let subsequentlyUpdated=readback.revision>saved.revision
  if(action==='submit'&&dossier){
   let preparation:PreparationDashboard
   try{preparation=await preparationApi.get(view.cruiseId)}catch{return {...readback,...(subsequentlyUpdated?{subsequentlyUpdated:true}:{}),readbackUnverified:true}}
   for(const section of coordinatorDossierSections(preparation.sections)){
    const baseRev=dossier.preparationRevisions[section.sectionCode]??0
    const isPending=dossier.pendingPreparationCodes.includes(section.sectionCode)
    const expectedMinRev=baseRev+(isPending?1:0)
    if(section.revision<expectedMinRev)throw new ApiError('Kết quả hồ sơ đã thay đổi. Đối chiếu lại trước khi gửi tiếp.',502)
    if(section.revision>expectedMinRev){subsequentlyUpdated=true;continue}
    if(!subsequentlyUpdated&&(!['SUBMITTED','CONFIRMED'].includes(section.status)||(isPending&&section.evidence!==dossier.preparationEvidence)))throw new ApiError('Kết quả hồ sơ đã thay đổi. Đối chiếu lại trước khi gửi tiếp.',502)
   }
  }
  return subsequentlyUpdated?{...readback,subsequentlyUpdated:true}:readback
 },
 async windows(view:PlanView,windows:PlanView['windows']){
  const saved=decodePlan(await apiRequest<PlanView>(path(view.cruiseId)+'/windows',{method:'PUT',body:windows}),view.cruiseId)
  let actual:PlanView
  try{actual=await this.get(view.cruiseId)}catch{return {...saved,readbackUnverified:true}}
  if(actual.windows.expectedRevision<saved.windows.expectedRevision)throw new ApiError('Hệ thống chưa xác nhận được khung thời gian vừa lưu. Vui lòng tải lại trước khi thử lại.',502)
  if(actual.windows.expectedRevision>saved.windows.expectedRevision)return {...actual,subsequentlyUpdated:true}
  if((['bookingOpensAt','bookingClosesAt','guidanceOpensAt','guidanceClosesAt'] as const).some(key=>{
   const expected=windows[key],value=actual.windows[key]
   return expected==null?value!=null:value==null||Date.parse(value)!==Date.parse(expected)
  }))throw new ApiError('Hệ thống chưa xác nhận được khung thời gian vừa lưu. Vui lòng tải lại trước khi thử lại.',502)
  return actual
 }
}
