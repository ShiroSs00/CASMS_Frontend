import { CLEAN_CORE_ROLE_LABELS } from '@/shared/api/clean-core-roles'
import { CrmDossierNavigation, CrmDossierSection } from './CrmDossierNavigation'
import { useCrmDossierNavigation } from '../hooks/useCrmDossierNavigation'
import crmStyles from './CrmCruiseWorkspace.module.css'
import { workspaceFromPathname } from '@/shared/routing'
import { OperatingBudgetHistory } from './OperatingBudgetHistory'
import type { ReactNode } from 'react'
import {useLocation,useNavigate} from 'react-router'
import {usePlanQuery} from '../hooks/usePlanQuery'
import {planEvidence} from '../model/plan-evidence'
import {uniqueConditionCodes} from '../model/operations-issues'
import {FrozenPlanPackages,PlanPackageSelection} from './PlanPackageSelection'
import { CommercialChargeBreakdown } from './CommercialChargeBreakdown'
import { selectCrmCommercialSource } from '../model/commercial-terms'
import {allowedDepartureSections,type DepartureSection} from '../model/preparation'
import {operationsConditionTarget,operationsStaffRole,planMakerReason} from '../model/operations-workflow'
import {DeparturePricingPolicy} from './DeparturePricingPolicy'
import {PlanSnapshot} from './PlanSnapshot'
import { CrmCabinRateProposals } from './CrmCabinRateProposals'
import { CrmEconomics, CrmReadFeedback, type SharedQuery } from './CrmEconomics'
import { CrmRegulationDocuments } from './CrmRegulationDocuments'
import { CrmV3Progress } from './CrmV3Progress'
import { CrmV3SupplySummary } from './CrmV3SupplySummary'
import { CrmDossierInsurance } from './CrmDossierInsurance'
import { CrmDossierWorkforce } from './CrmDossierWorkforce'
import { CrmDossierPlacement } from './CrmDossierPlacement'
import { CrmDossierMenus } from './CrmDossierMenus'
import { crmV3Api, type CabinProposal, type CrmRead, type CurrentSaleTerms, type RegulationDocuments, type SupplyCosts } from '../api/crm-v3-api'
import { saleTermsApi } from '../api/sale-terms'
import { acquireCrmMutationLock, crmV3StatusLabel } from '../model/crm-v3-workflow'
import {PreparationReviewSummary} from './PreparationReviewSummary'
import { useCallback, useRef, useState } from 'react'
import { useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { businessErrorMessage } from '@/shared/api/business-errors'
import { formatStructuredApprovalError } from '../model/supplier-workforce'
import { ApiError, apiRequest } from '@/shared/api'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { businessCopy, domainStatus } from '@/shared/i18n/business-copy'
import { Badge, Button, Field, Loading, Modal, Notice, Panel, RecordFacts, useFormChanges } from '@/shared/ui'
import { DateTime24Field } from '@/shared/components/DateTime24Field'
import { evaluateDecisionEvidence, mainflowApi, type MainflowAction, type PlanDecisionIntent, type PlanView } from '../api/mainflow-api'
import {preparationWallTime,preparationInstant} from '../model/preparation-time'
import {journeyTime,SHIP_TIME_ZONE,validTimeZone} from '@/shared/lib/journey-time'
import styles from './ManagerWorkspace.module.css'
import {planReviewActions,planReviewStates} from '../model/plan-review'
import {planConditionMessage,planConditionTitle} from '../model/plan-condition-copy'
import { bookingWindowsNeedAttention, packagePreparationBlockers } from '../model/package-selection-state'
import {coordinatorDossierSections,formatOperatingBudget,preparationApi,preparationStatusLabels} from '../api/preparation-api'
const actionKeys={submit:'cruise.plan.SUBMIT_ACTION',withdraw:'cruise.plan.WITHDRAW_ACTION',approve:'cruise.plan.APPROVE_ACTION',reject:'cruise.plan.REJECT_ACTION','request-revision':'cruise.plan.REQUEST_REVISION_ACTION',ready:'cruise.ready.SET_READY_ACTION'} as const
const safeError=(error:unknown)=>{
 if(error instanceof ApiError){
  if(error.code==='SELF_APPROVAL_FORBIDDEN')return 'Bạn đã tham gia chuẩn bị hồ sơ hoặc điều khoản. Cần người xét duyệt khác.'
  if(error.status===403)return 'Bạn chưa có quyền thực hiện thao tác này trên hồ sơ chuyến.'
  const structured=formatStructuredApprovalError(error.code,error.details)
  if(structured)return structured
  return businessErrorMessage(error.code,error.message)
 }
 return businessErrorMessage(undefined,'')
}
const recoveryStorageKey=(userId:string,cruiseId:string)=>`casms:plan-recovery:${userId}:${cruiseId}`
function loadStoredIntent(userId:string|null|undefined,cruiseId:string):PlanDecisionIntent|null{
 if(!userId||!cruiseId)return null
 try{
  const key=recoveryStorageKey(userId,cruiseId)
  const raw=localStorage.getItem(key)??sessionStorage.getItem(key)
  if(!raw)return null
  const parsed=JSON.parse(raw) as PlanDecisionIntent
  return parsed&&parsed.cruiseId===cruiseId&&parsed.userId===userId&&Number.isSafeInteger(parsed.expectedPlanRevision)?parsed:null
 }catch{return null}
}
function saveStoredIntent(userId:string|null|undefined,cruiseId:string,intent:PlanDecisionIntent|null):boolean{
 if(!userId||!cruiseId)return false
 const key=recoveryStorageKey(userId,cruiseId)
 try{
  if(intent){
   const serialized=JSON.stringify(intent)
   localStorage.setItem(key,serialized)
   if(localStorage.getItem(key)!==serialized)return false
  }else{
   localStorage.removeItem(key)
   sessionStorage.removeItem(key)
  }
  return true
 }catch{return false}
}
function staffingApprovalMeta(status?:string|null):{label:string;tone:'neutral'|'info'|'success'|'warning'|'error'}{
 switch(status){
  case 'OPS_APPROVED':return {label:`${CLEAN_CORE_ROLE_LABELS.OPERATIONS_MANAGER} đã duyệt đồng bộ`,tone:'success'}
  case 'PLANNER_CONFIRMED':return {label:`${CLEAN_CORE_ROLE_LABELS.CRUISE_MANAGER} đã xác nhận · Chờ ${CLEAN_CORE_ROLE_LABELS.OPERATIONS_MANAGER} duyệt`,tone:'info'}
  case 'HR_APPROVED':return {label:`Quản lý nhân sự đã duyệt · Chờ ${CLEAN_CORE_ROLE_LABELS.OPERATIONS_MANAGER} duyệt`,tone:'info'}
  case 'HR_SUBMITTED':return {label:`Chờ ${CLEAN_CORE_ROLE_LABELS.CRUISE_MANAGER} rà soát hồ sơ · Xác nhận đồng bộ khi nộp hồ sơ`,tone:'warning'}
  case 'SHIP_CONFIRMED':return {label:`${CLEAN_CORE_ROLE_LABELS.SHIP_MANAGER} đã xác nhận · Chờ ${CLEAN_CORE_ROLE_LABELS.CRUISE_MANAGER} xác nhận`,tone:'warning'}
  case 'SENT_TO_HR':return {label:'Quản lý nhân sự đang bố trí nhân sự',tone:'warning'}
  case 'PENDING_SHIP_REVIEW':return {label:`Chờ ${CLEAN_CORE_ROLE_LABELS.SHIP_MANAGER} rà soát`,tone:'warning'}
  case 'PENDING_ASM':return {label:`Chờ ${CLEAN_CORE_ROLE_LABELS.ACTIVITY_SERVICE_MANAGER} hoàn thiện`,tone:'warning'}
  default:return {label:status||'Chưa có hồ sơ nhân sự',tone:'neutral'}
 }
}
function confirmedDecisionCopy(intent:PlanDecisionIntent):string{
 switch(intent.action){
  case 'submit':return intent.submissionMode==='supplement'?'Đã xác nhận gửi bổ sung hồ sơ chuẩn bị.':'Đã xác nhận gửi hồ sơ chuyến khởi hành.'
  case 'withdraw':return 'Đã xác nhận rút hồ sơ chuyến khởi hành.'
  case 'approve':return 'Đã phê duyệt đồng bộ hồ sơ kế hoạch và phương án nhân sự. Bước xác nhận sẵn sàng và mở bán vẫn tách biệt.'
  case 'reject':return 'Đã xác nhận quyết định từ chối hồ sơ.'
  case 'request-revision':return 'Đã xác nhận yêu cầu chỉnh sửa hồ sơ.'
  case 'ready':return 'Đã xác nhận sẵn sàng mở bán cho chuyến khởi hành.'
 }
}
function conflictCopy(error:ApiError):string{
 switch(error.code){
  case 'READINESS_FINGERPRINT_STALE':return 'Dữ liệu sẵn sàng hoặc cấu hình thương mại vừa thay đổi. Đã tự động tải lại phiên bản mới nhất — kiểm tra trước khi quyết định.'
  case 'PLAN_SNAPSHOT_STALE':return 'Nội dung bản kế hoạch đã nộp vừa thay đổi so với lúc gửi duyệt. Đã tự động tải lại để đối chiếu.'
  case 'INVALID_PLAN_TRANSITION':return 'Trạng thái hồ sơ đã thay đổi và không còn hợp lệ cho thao tác này. Đã tự động tải lại trạng thái mới nhất.'
  case 'STAFFING_PLANNER_CONFIRMATION_REQUIRED':return `Hồ sơ nhân sự chưa ở trạng thái chờ ${CLEAN_CORE_ROLE_LABELS.OPERATIONS_MANAGER} duyệt (${CLEAN_CORE_ROLE_LABELS.CRUISE_MANAGER} chưa xác nhận hoặc đã thay đổi). Toàn bộ giao dịch phê duyệt đã được hoàn tác và tự động tải lại.`
  case 'STAFFING_SHIP_REVIEW_STALE':return 'Phương án bố trí tàu hoặc nhân sự đã thay đổi so với lần rà soát trước. Toàn bộ giao dịch phê duyệt đã được hoàn tác — cần rà soát lại trước khi duyệt.'
  case 'STAFFING_SELF_APPROVAL':return 'Vi phạm quy tắc tách bạch người lập và người duyệt trên hồ sơ nhân sự. Toàn bộ giao dịch phê duyệt đã được hoàn tác.'
  case 'STAFFING_CREW_SHORTAGE':return 'Phân công nhân sự chưa đủ định biên theo khung giờ vận hành. Toàn bộ giao dịch phê duyệt đã được hoàn tác.'
  case 'CABIN_RATE_PROPOSAL_STALE':
  case 'CABIN_RATE_BASIS_MISSING':
  case 'INSURANCE_PROGRAM_NOT_READY':
  case 'INSURANCE_PROGRAM_STALE':
  case 'STAFFING_V3_SHIP_REVIEW_REQUIRED':
  case 'STAFFING_ASSIGNMENT_REQUIRED':
  case 'STAFFING_ASSIGNED_MANAGER_REQUIRED':return businessErrorMessage(error.code, error.message)
  case 'STAFFING_HR_SUBMISSION_REQUIRED':return `Cần Quản lý nhân sự hoàn tất và gửi phân công trước khi ${CLEAN_CORE_ROLE_LABELS.CRUISE_MANAGER} nộp hồ sơ chuyến.`
  case 'STAFFING_REVIEW_IN_CRUISE_PLAN':return 'Trình duyệt và phê duyệt phương án nhân sự được thực hiện trực tiếp trong hồ sơ chuyến khởi hành.'
  default:return 'Phiên bản hồ sơ vừa thay đổi trên hệ thống. Đã tự động tải lại phiên bản mới nhất — nội dung bạn nhập vẫn được giữ nguyên, hãy kiểm tra và gửi lại.'
 }
}
type BudgetRead={data:import('../api/preparation-api').OperatingBudget|null;loading:boolean;refreshing?:boolean;error:Error|null;retry:()=>void}
type CruisePlanReviewProps = {providedBudget?:BudgetRead;providedSupplyCosts?:SharedQuery<SupplyCosts>;providedCabinProposals?:SharedQuery<CabinProposal[]>;providedTerms?:CrmRead<CurrentSaleTerms>;providedRegulations?:CrmRead<RegulationDocuments>;packageSelectionPlacement?:'inline'|'external';readOnly?:boolean;historical?:boolean;cruiseId:string;refreshKey?:number|string;onChanged?:()=>void;onSection?:(section:DepartureSection,focus?:string)=>void;onReview?:()=>void;onNextStep?:()=>void;itineraryMode?:'FIXED'|'CUSTOM';embedded?:boolean;preparationContent?:ReactNode;mode?:'dossier'|'all'|'prepare'|'submit'|'review'|'ready'|'summary'}
export function CruisePlanReview(props:CruisePlanReviewProps){
 const access=useSessionAccess()
 return <CruisePlanReviewContent key={`${access.userId}:${props.cruiseId}`} {...props}/>
}
function CruisePlanReviewContent({providedBudget,providedSupplyCosts,providedCabinProposals,providedTerms,providedRegulations,cruiseId,refreshKey=0,onChanged,onSection,onReview,onNextStep,itineraryMode,mode='all',embedded=false,preparationContent,packageSelectionPlacement='inline',readOnly=false,historical=false}:CruisePlanReviewProps){
 const access=useSessionAccess(),[epoch,setEpoch]=useState(0)
 const navigate=useNavigate()
 const allowed=['CRUISE_MANAGER','OPERATIONS_MANAGER','SHIP_MANAGER'].some(role=>access.roles.includes(role))&&access.has('CRUISE_READ')
 const query=usePlanQuery(cruiseId,`${epoch}:${refreshKey}`,allowed)
 const [action,setAction]=useState<MainflowAction|null>(null),[reason,setReason]=useState(''),[recallPackages,setRecallPackages]=useState(false),[recallSaleTerms,setRecallSaleTerms]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[success,setSuccess]=useState('')
 const [pendingIntent,setPendingIntent]=useState<PlanDecisionIntent|null>(()=>loadStoredIntent(access.userId,cruiseId))
 const [recoveryNotice,setRecoveryNotice]=useState<{tone:'success'|'info'|'warning'|'error';title:string;detail:string}|null>(null)
 const [uncertain,setUncertain]=useState<boolean>(()=>Boolean(loadStoredIntent(access.userId,cruiseId))),lock=useRef(false)
 const [evidence,setEvidence]=useState('')

 const readDossier=allowed&&action==='submit'&&access.has('CRUISE_PREPARATION_READ')
 const dossier=useReadQuery(`submit-dossier:${access.userId}:${access.status}:${cruiseId}:${epoch}:${refreshKey}:${readDossier}`,useCallback(signal=>readDossier?preparationApi.get(cruiseId,signal):Promise.resolve(null),[readDossier,cruiseId]))
 const needsFallbackTerms = mode === 'dossier' && !historical && !providedTerms && allowed
 const fallbackTerms = useReadQuery(
   `dossier-terms:${cruiseId}:${epoch}:${refreshKey}:${needsFallbackTerms}`,
   useCallback(signal => (needsFallbackTerms ? saleTermsApi.readCurrent(cruiseId, signal) : Promise.resolve(null)), [cruiseId, needsFallbackTerms]),
   `dossier-terms:${cruiseId}`,
 )
 const termsQuery = providedTerms ?? fallbackTerms
 const needsFallbackRegulations = mode === 'dossier' && !historical && !providedRegulations && access.has('CRUISE_PREPARATION_SUBMIT')
 const fallbackRegulations = useReadQuery(
   `dossier-regs:${cruiseId}:${epoch}:${refreshKey}:${needsFallbackRegulations}`,
   useCallback(signal => (needsFallbackRegulations ? crmV3Api.regulations(cruiseId, signal) : Promise.resolve(null)), [cruiseId, needsFallbackRegulations]),
   `dossier-regs:${cruiseId}`,
 )
 const regulationsQuery = providedRegulations ?? fallbackRegulations
 const dossierNav=useCrmDossierNavigation()
 const crmDossier=mode==='dossier'&&packageSelectionPlacement==='external'
 const readV3=crmDossier&&!historical&&access.has('CRUISE_PREPARATION_SUBMIT')
 const currentRefreshKey=`${epoch}:${refreshKey}`
 const readDossierBudget=!readOnly&&allowed&&mode==='dossier'&&access.canDo('CRUISE_PREPARATION_SUBMIT')
 const hasProvidedBudget=Boolean(providedBudget)
 const fallbackBudget=useReadQuery(`dossier-budget:${access.userId}:${cruiseId}:${epoch}:${refreshKey}:${readDossierBudget}`,useCallback(signal=>readDossierBudget&&!hasProvidedBudget?preparationApi.operatingBudget(cruiseId,signal):Promise.resolve(null),[readDossierBudget,cruiseId,hasProvidedBudget]))
 const dossierBudget=providedBudget??fallbackBudget
 const coordinatorSections=coordinatorDossierSections(dossier.data?.sections??[])
 const pendingSections=coordinatorSections.filter(section=>!['SUBMITTED','CONFIRMED'].includes(section.status))
 const dossierAllowed=Boolean(dossier.data&&!dossier.loading&&!dossier.error&&dossier.data.coordinatorUserId===access.userId&&access.has('CRUISE_PREPARATION_SUBMIT')&&pendingSections.every(section=>section.allowedActions.includes('SUBMIT')))
 const dossierValid=!dossier.refreshing&&dossierAllowed&&(pendingSections.length===0||Boolean(evidence.trim()))

 const activeWorkspace = workspaceFromPathname(useLocation().pathname)
 const crm=activeWorkspace==='cruise-management'&&access.roles.includes('CRUISE_MANAGER')&&access.canDo('CRUISE_UPDATE_DRAFT'),ops=activeWorkspace==='operations'&&access.roles.includes('OPERATIONS_MANAGER')&&access.canDo('ITINERARY_APPROVE')
 const data=query.data
 const makerReason=data?planMakerReason(data,access.userId):null
 const evidenceMissing=Boolean(data?.unifiedPackageReview&&data.planStatus==='SUBMITTED'&&!planEvidence(data.submittedSnapshot).valid)
 const manager=activeWorkspace==='cruise-management'
 const availableActions=data&&!readOnly?planReviewActions(data,access).filter(action=>{
  if(mode==='ready')return action==='ready'
  if(mode==='review')return ['approve','reject','request-revision'].includes(action)
  if(mode==='submit'||mode==='dossier')return ['submit','withdraw'].includes(action)
  return true
 }):[]
 const approvalNeedsReview=data?.planStatus==='APPROVED'&&(data.planBlockers.length>0||data.readyBlockers.includes('PLAN_APPROVAL_REQUIRED'))
 const readyToSubmit=Boolean(data&&availableActions.includes('submit')&&data.planBlockers.length===0)
 async function reconcile(){
  if(lock.current)return
  const release=acquireCrmMutationLock(access.userId,cruiseId)
  if(!release){setError('Đang có thao tác khác xử lý trên hồ sơ chuyến này. Vui lòng chờ hoàn tất rồi đối chiếu lại.');return}
  lock.current=true;setBusy(true);setError('');setSuccess('');setRecoveryNotice(null)
  try{
   const actual=await mainflowApi.get(cruiseId)
   if(access.has('CRUISE_PREPARATION_READ'))await preparationApi.get(cruiseId).catch(()=>null)
   if(!pendingIntent){
    setAction(null);setUncertain(false);setEpoch(n=>n+1);query.retry();onChanged?.()
    setRecoveryNotice({tone:'info',title:'Đã tải lại trạng thái mới nhất',detail:'Vui lòng kiểm tra trạng thái hồ sơ hiện tại trước khi tiếp tục.'})
    return
   }
   const result=evaluateDecisionEvidence(actual,pendingIntent)
   if(result.outcome==='CONFIRMED'){
    saveStoredIntent(access.userId,cruiseId,null)
    setPendingIntent(null);setUncertain(false);setAction(null)
    if(pendingIntent.action==='submit')setEvidence('')
    if(pendingIntent.action==='request-revision'){setRecallPackages(false);setRecallSaleTerms(false)}
    setEpoch(n=>n+1);query.retry();onChanged?.()
    setRecoveryNotice({tone:'success',title:'Đã xác nhận quyết định',detail:confirmedDecisionCopy(pendingIntent)})
   }else if(result.outcome==='CONFIRMED_WITH_SUBSEQUENT_UPDATE'){
    saveStoredIntent(access.userId,cruiseId,null)
    setPendingIntent(null);setUncertain(false);setAction(null)
    setEpoch(n=>n+1);query.retry();onChanged?.()
    setRecoveryNotice({tone:'info',title:'Quyết định đã được ghi nhận',detail:'Quyết định đã được ghi nhận. Hồ sơ hiện có cập nhật mới hơn từ hệ thống.'})
   }else if(result.outcome==='CONFLICTING_RESULT'){
    saveStoredIntent(access.userId,cruiseId,null)
    setPendingIntent(null);setUncertain(false);setAction(null)
    setEpoch(n=>n+1);query.retry();onChanged?.()
    setRecoveryNotice({tone:'error',title:'Phát hiện thay đổi mâu thuẫn',detail:'Hồ sơ đã được người khác xử lý. Thao tác của bạn chưa được xác nhận.'})
   }else if(result.outcome==='NOT_APPLIED'){
    setEpoch(n=>n+1);query.retry();onChanged?.()
    setRecoveryNotice({tone:'warning',title:'Dữ liệu máy chủ vẫn ở phiên bản cũ',detail:'Máy chủ hiện vẫn giữ phiên bản cũ nhưng chưa chứng minh yêu cầu trước đã kết thúc hoàn toàn. Hệ thống tiếp tục giữ khóa để tránh gửi trùng — bấm "Đối chiếu kết quả" lại sau vài giây.'})
   }else{
    setEpoch(n=>n+1);query.retry();onChanged?.()
    setRecoveryNotice({tone:'warning',title:'Chưa đủ bằng chứng đối chiếu',detail:'Chưa đủ dữ liệu để xác định kết quả. Vui lòng đối chiếu lại trước khi gửi tiếp.'})
   }
  }catch(e){setError(safeError(e))}finally{release();lock.current=false;setBusy(false)}
 }
 async function execute(){
  if(!data||!action||lock.current||uncertain||query.loading||query.refreshing||query.error||!availableActions.includes(action)||action==='approve'&&evidenceMissing)return
  if(action==='ready'?!(access.roles.includes('OPERATIONS_MANAGER')&&access.has('CRUISE_VALIDATE')):['submit','withdraw'].includes(action)?!crm:!ops)return
  if(action==='submit'&&(!dossierValid||data.planBlockers.length>0))return
  if(action==='approve'&&data.planBlockers.length>0){
   setError('Hồ sơ còn điều kiện chưa đạt từ máy chủ (bao gồm dự báo kinh tế nếu có) nên không thể phê duyệt. Dùng "Yêu cầu chỉnh sửa" để trả hồ sơ.')
   return
  }
  const release=acquireCrmMutationLock(access.userId,cruiseId)
  if(!release){setError('Đang có thao tác khác xử lý trên hồ sơ chuyến này. Vui lòng chờ hoàn tất trước khi gửi.');return}
  const submissionMode:PlanDecisionIntent['submissionMode']=action==='submit'?(['SUBMITTED','APPROVED'].includes(data.planStatus)?'supplement':'initial'):null
  const capturedIntent:PlanDecisionIntent={
   cruiseId,
   userId:access.userId??'',
   action,
   expectedPlanRevision:data.revision,
   submittedRevision:data.submittedRevision,
   fingerprint:data.fingerprint,
   beforePlanStatus:data.planStatus,
   beforeReadyStatus:data.readyStatus,
   beforeStaffing:data.staffingApproval??null,
   reason:reason.trim(),
   submissionMode,
   pendingPreparationCodes:action==='submit'?pendingSections.map(section=>section.sectionCode):[],
   preparationRevisions:action==='submit'?Object.fromEntries(coordinatorSections.map(section=>[section.sectionCode,section.revision])):{},
   recallPackages:action==='request-revision'&&recallPackages,
   recallSaleTerms:action==='request-revision'&&recallSaleTerms,
  }
  if(!saveStoredIntent(access.userId,cruiseId,capturedIntent)){
   release()
   setError('Không thể lưu trạng thái khôi phục trước khi gửi quyết định. Vui lòng kiểm tra bộ nhớ trình duyệt rồi thử lại.')
   return
  }
  lock.current=true;setBusy(true);setError('');setSuccess('');setRecoveryNotice(null)
  try{
   const actual=await mainflowApi.action(
    data,action,reason,
    action==='submit'&&dossier.data?{preparationEvidence:evidence.trim(),pendingPreparationCodes:capturedIntent.pendingPreparationCodes,preparationRevisions:capturedIntent.preparationRevisions}:undefined,
    action==='request-revision'?{recallPackages,recallSaleTerms}:undefined,
    access.userId??undefined,
   )
   if(actual.readbackUnverified){
    saveStoredIntent(access.userId,cruiseId,capturedIntent)
    setPendingIntent(capturedIntent)
    setUncertain(true)
    setAction(null)
    setRecoveryNotice({
     tone:'warning',
     title:'Chưa hoàn tất đối chiếu kết quả',
     detail:action==='approve'&&capturedIntent.beforeStaffing?.workflowVersion==='V3'
      ?'Yêu cầu phê duyệt đã gửi tới máy chủ nhưng chưa xác minh được trạng thái phê duyệt đồng bộ của hồ sơ nhân sự liên kết. Không gửi lại phê duyệt — hãy bấm "Đối chiếu lại hồ sơ".'
      :'Thao tác đã gửi tới máy chủ nhưng chưa tải lại được trạng thái hiện tại. Vui lòng đối chiếu lại trước khi thao tác tiếp.',
    })
    setEpoch(n=>n+1);query.retry();onChanged?.()
    return
   }
   saveStoredIntent(access.userId,cruiseId,null)
   setPendingIntent(null);setUncertain(false);setAction(null)
   if(action==='submit')setEvidence('')
   if(action==='request-revision'){setRecallPackages(false);setRecallSaleTerms(false)}
   if(action==='request-revision'&&mode==='review'){void navigate('/operations/reviews?mode=tour-dossiers&filter=returned');return}
   setSuccess(actual.subsequentlyUpdated?'Quyết định đã được ghi nhận. Hồ sơ hiện có cập nhật mới hơn từ hệ thống.':confirmedDecisionCopy(capturedIntent))
   setEpoch(n=>n+1);query.retry();onChanged?.()
  }
  catch(e){
   if(e instanceof ApiError&&e.status===409){
    saveStoredIntent(access.userId,cruiseId,null)
    setError(conflictCopy(e))
    setEpoch(n=>n+1);query.retry();dossier.retry();onChanged?.()
   }else{
    setError(safeError(e))
   }
   if(mutationOutcomeUnknown(e)){
    saveStoredIntent(access.userId,cruiseId,capturedIntent)
    setPendingIntent(capturedIntent)
    setUncertain(true)
   }else if(!(e instanceof ApiError&&e.status===409)){
    saveStoredIntent(access.userId,cruiseId,null)
   }
  }finally{release();lock.current=false;setBusy(false)}
 }
 const packagePreparation = Boolean(mode === 'prepare' && manager && data?.cruisePackagePricing && ['DRAFT','WITHDRAWN','REVISION_REQUESTED'].includes(data.planStatus))
 const blockers = data ? uniqueConditionCodes(data.planBlockers).filter(code =>
   !(mode === 'prepare' && manager && ['ASM_HANDOFF_PENDING', 'SHIP_HANDOFF_PENDING'].includes(code))
   && (!packagePreparation || !packagePreparationBlockers.some(handled => handled === code))) : []
 const planConditions = (!readOnly || crmDossier && !historical) && data && blockers.length > 0 && (
  <div className={styles.blockerChecklist} role="region" aria-label={packagePreparation ? 'Điều kiện khác của hồ sơ' : planConditionTitle(manager,data.planStatus)}>
   <div className={styles.blockerChecklistHead}>
    <strong>{packagePreparation ? 'Điều kiện khác của hồ sơ' : planConditionTitle(manager,data.planStatus)}</strong>
    <Badge label={packagePreparation ? `${blockers.length} điều kiện khác` : `Còn ${blockers.length} mục`} tone="warning" />
   </div>
   <ul className={styles.conditionList}>
    {blockers.map(code => {
     const target = manager ? operationsConditionTarget(code) : null
     const destination = target && target !== 'review' && target !== 'overview' ? allowedDepartureSections(access).find(([key]) => key === target) : null
     const message = planConditionMessage(code,manager,data.planStatus)
     const crmTarget = crmDossier ? crmDossierBlockerTarget(code) : null
     return (
      <li key={code}>
       {message && !data.programIssues?.some(issue=>issue.code===code) ? <div className={styles.conditionBody}><p>{message}</p></div>
        : <ProgramBlocker code={code} data={data} fixed={itineraryMode === 'FIXED'} />}
       {crmTarget && onSection && <Button size="compact" autoWidth tone="secondary" onClick={() => onSection(crmTarget.section, crmTarget.focus)}>{crmTarget.label}</Button>}
       {!crmTarget && destination && onSection && <Button size="compact" autoWidth tone="secondary" onClick={() => onSection(destination[0])}>{destination[0] === 'fare-packages' ? 'Xem cấu hình gói' : `Mở ${destination[1].toLocaleLowerCase('vi-VN')}`}</Button>}
      </li>
     )
    })}
   </ul>
  </div>
 )
 const editablePlan=Boolean(!readOnly&&!query.loading&&!query.refreshing&&!query.error&&data&&crm&&['DRAFT','WITHDRAWN','REVISION_REQUESTED'].includes(data.planStatus))
 const refreshPlan=()=>{setEpoch(n=>n+1);query.retry();onChanged?.()}
 if(!allowed)return null
 if(mode==='summary')return null
 if(mode==='prepare'){
  const timeFields=<>
   {query.loading&&<Loading/>}{query.error&&<Notice title="Chưa tải được khung thời gian" tone="error"><p>{safeError(query.error)}</p><Button tone="secondary" onClick={query.retry}>Thử lại</Button></Notice>}
   {data&&<PlanWindows key={`${cruiseId}:${packageSelectionPlacement==='external'?'crm':data.windows.expectedRevision}`} preserveDraftOnRefresh={packageSelectionPlacement==='external'} data={data} onSaved={refreshPlan} editable={editablePlan}/>}
  </>
  return <>
  {manager&&planConditions}
  {manager&&editablePlan&&data?.cruisePackagePricing&&<PlanPackageSelection cruiseId={cruiseId} refreshKey={`${epoch}:${refreshKey}`} onSaved={refreshPlan} preparation onPackages={onSection && allowedDepartureSections(access).some(([key]) => key === 'fare-packages') ? () => onSection('fare-packages') : undefined}/>}
  {embedded?<section className={styles.bookingSchedule} aria-label="Lịch nhận đặt chỗ và hướng dẫn">
   <h4>Lịch nhận đặt chỗ và hướng dẫn{data && bookingWindowsNeedAttention(data.planBlockers) ? ' · Cần kiểm tra' : ''}</h4>
   <div className={styles.workspaceBody}>{timeFields}</div>
  </section>:<Panel title="Thời gian nhận đặt chỗ và hướng dẫn">{timeFields}</Panel>}
  {manager&&data&&!data.unifiedPackageReview&&<DeparturePricingPolicy cruiseId={cruiseId} refreshKey={refreshKey} onChanged={onChanged}/>}
 </>
 }
 const supplement=Boolean(data&&['SUBMITTED','APPROVED'].includes(data.planStatus))
 const submitLabel=supplement?'Gửi bổ sung hồ sơ':'Gửi hồ sơ xét duyệt'
 const actionLabel=(value:MainflowAction)=>value==='ready'?'Xác nhận sẵn sàng mở bán':value==='approve'?'Phê duyệt kế hoạch':value==='reject'?'Từ chối kế hoạch':value==='request-revision'?'Yêu cầu chỉnh sửa kế hoạch':businessCopy(actionKeys[value])
 const actionDialog=action&&<Modal busy={busy} title={action==='submit'?submitLabel:actionLabel(action)} onClose={()=>{if(!busy)setAction(null)}} footer={<><Button tone="secondary" disabled={busy} onClick={()=>setAction(null)}>Quay lại</Button><Button disabled={busy||uncertain||query.loading||query.refreshing||Boolean(query.error)||(action==='approve'&&(evidenceMissing||Boolean(data?.planBlockers.length)))||(action==='submit'&&(!dossierValid||Boolean(data?.planBlockers.length)))||(['reject','request-revision'].includes(action)&&!reason.trim())} onClick={()=>void execute()}>{busy?'Đang gửi…':action==='submit'?submitLabel:actionLabel(action)}</Button></>}>
   {action==='submit'&&<>
    <p><strong>{data?.cruiseCode}</strong> · {supplement?'Bổ sung các nhóm hồ sơ được trả lại hoặc chưa gửi.':data?.unifiedPackageReview?'Gửi kế hoạch, các gói và phiên bản giá đã chọn cùng thuế/phí để xét duyệt chung.':'Gửi kế hoạch và hồ sơ chuẩn bị cho Quản lý vận hành.'}</p>
    {dossier.loading&&<Loading label="Đang đối chiếu hồ sơ chuẩn bị…"/>}
    {dossier.error&&<Notice title="Chưa đọc được hồ sơ chuẩn bị" tone="error"><Button tone="secondary" onClick={dossier.retry}>Tải lại hồ sơ</Button></Notice>}
    {dossier.data&&!dossier.loading&&!dossier.error&&<>
     {!dossierAllowed&&<Notice title="Chưa thể gửi hồ sơ">Kiểm tra điều phối viên và quyền gửi hai nhóm hồ sơ của {CLEAN_CORE_ROLE_LABELS.CRUISE_MANAGER}.</Notice>}
     <RecordFacts entries={dossier.data.sections.map(section=>[
      section.sectionName,
      `${operationsStaffRole(section.ownerRole)} · ${preparationStatusLabels[section.status]}${section.returnReason ? ` (${section.returnReason})` : ''}`,
     ] as const)}/>
     {pendingSections.length>0&&<Field htmlFor="departure-dossier-evidence" label={supplement?'Nội dung bổ sung hồ sơ *':'Nội dung và bằng chứng chuẩn bị *'} hint="Bắt buộc nhập tóm tắt chuẩn bị trước khi nộp hồ sơ cho Quản lý vận hành."><textarea id="departure-dossier-evidence" rows={5} value={evidence} onChange={event=>setEvidence(event.target.value)} required disabled={busy||uncertain}/></Field>}
    </>}
    {data?.staffingApproval?.workflowVersion==='V3' ? <p>Gửi hồ sơ đồng thời xác nhận phần chuẩn bị của Quản lý chuyến. Quản lý vận hành xét duyệt kế hoạch, giá phòng, giá gói và điều khoản thương mại trong cùng hồ sơ.</p>
      : <p>{data?.unifiedPackageReview?'Quản lý vận hành duyệt kế hoạch, giá các gói đã chọn, thuế/phí và phương án nhân sự trong cùng hồ sơ.':'Quản lý vận hành xét duyệt kế hoạch, phương án nhân sự và các điều kiện thương mại.'} Nộp hồ sơ đồng thời xác nhận phương án nhân sự và chưa mở bán chuyến.</p>}
   </>}
   {action==='ready'&&<>
    <p>Xác nhận sẵn sàng thương mại trên bản kế hoạch, gói giá và thuế/phí đã được duyệt. Sau bước này vẫn cần quyết định mở bán riêng.</p>
    <Notice title="Chưa xác nhận điều kiện xuất bến">
     Nhân sự thực tế, xác nhận các nhóm hồ sơ vận hành và hướng dẫn hành khách được kiểm tra riêng trước xuất bến. Thao tác này không xác nhận các mục đó đã hoàn tất và không cho phép khởi hành.
    </Notice>
   </>}
   {action==='approve'&&<>
    <p>{data?.unifiedPackageReview?'Phê duyệt đồng bộ trong một giao dịch duy nhất: kế hoạch chuyến khởi hành, phiên bản giá gói đã chọn, thuế/phí và hồ sơ nhân sự liên kết (nếu có).':'Phê duyệt đồng bộ kế hoạch đã gửi cùng hồ sơ nhân sự liên kết trong một giao dịch duy nhất.'}</p>
    {data?.staffingApproval&&<RecordFacts entries={[
     [data.staffingApproval.workflowVersion==='V3'?'Yêu cầu chuẩn bị liên kết':'Hồ sơ nhân sự liên kết', data.staffingApproval.workflowVersion==='V3'?crmV3StatusLabel(data.staffingApproval.status):staffingApprovalMeta(data.staffingApproval.status).label],
     ['Phiên bản yêu cầu', data.staffingApproval.revision != null ? `Bản #${data.staffingApproval.revision}` : '—'],
    ]}/>}
    <Notice title="Tách biệt phê duyệt và mở bán">
     Nếu hồ sơ kế hoạch hoặc hồ sơ nhân sự có điều kiện chưa đạt hoặc lỗi thời, toàn bộ giao dịch sẽ được hoàn tác. Thao tác phê duyệt này chưa xác nhận sẵn sàng (SET_READY) và chưa mở bán (OPEN_FOR_SALE).
    </Notice>
   </>}
   {action==='request-revision'&&<>
    <p>{data?.planStatus==='APPROVED'?`Kế hoạch sẽ mở lại cho ${CLEAN_CORE_ROLE_LABELS.CRUISE_MANAGER} chỉnh sửa và gửi duyệt lại; phương án nhân sự V2 trở về bước rà soát của ${CLEAN_CORE_ROLE_LABELS.CRUISE_MANAGER} và giữ nguyên phân công nhân sự đã lưu. Xác nhận sẵn sàng trước đó sẽ mất hiệu lực.`:`Hồ sơ sẽ được trả về ${CLEAN_CORE_ROLE_LABELS.CRUISE_MANAGER} chỉnh sửa và phương án nhân sự V2 trở về bước rà soát của ${CLEAN_CORE_ROLE_LABELS.CRUISE_MANAGER} (giữ nguyên phân công nhân sự đã lưu). Mặc định các phiên bản giá gói và thuế/phí cảng đã hợp lệ sẽ được giữ nguyên.`}</p>
    {data?.unifiedPackageReview&&<fieldset style={{border:'1px solid var(--border-soft, #D5E0E4)',borderRadius:'8px',padding:'12px 14px',margin:'8px 0',display:'grid',gap:'8px'}}>
     <legend style={{fontSize:'13px',fontWeight:600,padding:'0 6px'}}>Phạm vi cần lập lại (tùy chọn)</legend>
     <label style={{display:'flex',alignItems:'center',gap:'8px',fontSize:'13px',cursor:'pointer'}}>
      <input type="checkbox" checked={recallPackages} disabled={busy} onChange={e=>setRecallPackages(e.target.checked)}/>
      <span>Yêu cầu Quản lý hoạt động và dịch vụ lập lại phiên bản giá gói</span>
     </label>
     <label style={{display:'flex',alignItems:'center',gap:'8px',fontSize:'13px',cursor:'pointer'}}>
      <input type="checkbox" checked={recallSaleTerms} disabled={busy} onChange={e=>setRecallSaleTerms(e.target.checked)}/>
      <span>Yêu cầu rà soát lại thuế và phí cảng</span>
     </label>
    </fieldset>}
   </>}
   {error&&<Notice title="Chưa hoàn tất thao tác" tone="error">{error}</Notice>}
   {uncertain&&<Notice title="Chưa xác định kết quả"><p>Đọc lại trạng thái đã lưu trước khi gửi tiếp để tránh nộp trùng.</p><Button tone="secondary" disabled={busy} onClick={()=>void reconcile()}>Đối chiếu kết quả</Button></Notice>}
   <p>{businessCopy('cruise.plan.revision')}: {data?.revision}</p>{['reject','request-revision'].includes(action)&&<Field htmlFor="plan-reason" label={businessCopy(action==='reject'?'cruise.plan.rejectReason':'cruise.plan.revisionFeedback')}><textarea id="plan-reason" value={reason} onChange={e=>setReason(e.target.value)} required/></Field>}
  </Modal>
 if(mode==='ready'){
  const isReady = data?.readyStatus === 'READY' && !data.readyNeedsRefresh
  const readyBlockers = uniqueConditionCodes(data?.readyBlockers ?? [])
  return <Panel title="Điều kiện mở bán">
   {query.loading&&<Loading label="Đang kiểm tra điều kiện mở bán…"/>}
   {query.error&&<Notice title="Chưa kiểm tra được điều kiện mở bán" tone="error"><p>{safeError(query.error)}</p><Button tone="secondary" onClick={query.retry}>Tải lại điều kiện</Button></Notice>}
   {data&&!query.loading&&!query.error&&<>
    <RecordFacts entries={[
      ['Hồ sơ kế hoạch', domainStatus('cruise.plan', data.planStatus)],
      ['Xác nhận mở bán', data.readyNeedsRefresh ? 'Cần cập nhật xác nhận' : domainStatus('cruise.ready', data.readyStatus)],
      ['Xác nhận lúc', data.readyAt ? journeyTime(data.readyAt, SHIP_TIME_ZONE) : 'Chưa xác nhận'],
    ]}/>
    <p className={styles.sectionMeta}>Xác nhận sẵn sàng không tự mở bán. Điều kiện khởi hành được kiểm tra riêng khi chuẩn bị xuất bến.</p>
    {readyBlockers.length ? <section aria-label="Điều kiện mở bán cần xử lý">
      <h3>Cần hoàn thiện</h3>
      <ul className={styles.conditionList}>{readyBlockers.map(code=>{
        const target=operationsConditionTarget(code)
        const destination=target&&target!=='review'?allowedDepartureSections(access).find(([key])=>key===target):null
        return <li key={code}>
          <ProgramBlocker code={code} data={data} fixed={itineraryMode==='FIXED'}/>
          {target==='review'&&onReview?<Button tone="secondary" size="compact" autoWidth onClick={onReview}>Xem hồ sơ xét duyệt</Button>
            :destination&&onSection?<Button tone="secondary" size="compact" autoWidth onClick={()=>onSection(destination[0])}>Mở {destination[1].toLocaleLowerCase('vi-VN')}</Button>:null}
        </li>
      })}</ul>
    </section>:<p>{isReady?'Đã ghi nhận xác nhận sẵn sàng mở bán.':'Kết quả kiểm tra hiện tại không có điều kiện cản trở. Có thể xác nhận khi hệ thống cho phép.'}</p>}
    <div className={styles.planActions}>
      <Button tone="secondary" disabled={busy} onClick={query.retry}>Kiểm tra lại</Button>
      {availableActions.includes('ready')&&(!isReady||data.readyNeedsRefresh)&&<Button disabled={busy||uncertain||readyBlockers.length>0} onClick={()=>{setAction('ready');setReason('');setSuccess('')}}>{data.readyNeedsRefresh?'Cập nhật xác nhận sẵn sàng':'Xác nhận sẵn sàng mở bán'}</Button>}
      {isReady&&onNextStep&&<Button disabled={busy||uncertain||query.loading||query.refreshing||Boolean(query.error)} onClick={onNextStep}>Xem phạm vi mở bán</Button>}
    </div>
   </>}
   {recoveryNotice&&<Notice title={recoveryNotice.title} tone={recoveryNotice.tone}>{recoveryNotice.detail}</Notice>}
   {success&&<Notice title="Đã cập nhật xác nhận" tone="success">{success}</Notice>}
   {error&&!action&&<Notice title="Chưa xác nhận được kết quả" tone="error">{error}</Notice>}
   {uncertain&&!action&&<Notice title="Chưa xác định kết quả" tone="warning"><p>Đọc lại trạng thái đã lưu trước khi thao tác tiếp để tránh gửi trùng.</p><Button tone="secondary" busy={busy} onClick={()=>void reconcile()}>Đối chiếu kết quả</Button></Notice>}
   {actionDialog}
  </Panel>
 }
 const reviewActions=data&&availableActions.length>0&&<div className={styles.reviewDecision}>
  {availableActions.length>0&&<p>{manager?'Gửi hồ sơ chuyến khởi hành cho Quản lý vận hành.':'Quyết định kế hoạch'}</p>}
  <div className={styles.planActions}>{availableActions.map(a=><Button key={a} tone={a==='submit'||a==='approve'?'primary':a==='reject'?'danger':'secondary'} disabled={busy||uncertain||query.loading||query.refreshing||Boolean(query.error)||(a==='submit'&&data.planBlockers.length>0)||(a==='approve'&&(evidenceMissing||data.planBlockers.length>0))} onClick={()=>{setAction(a);setReason('');setSuccess('')}}>{a==='submit'?submitLabel:actionLabel(a)}</Button>)}</div>
 </div>
 return <Panel className={`${styles.reviewPanel} ${mode==='review' ? styles.operationsReview : ''}`}>
  {mode!=='dossier'&&(<header className={styles.reviewHeader}><h2>{manager?'Hồ sơ chuyến khởi hành':'Xét duyệt hồ sơ chuyến khởi hành'}</h2><Button tone="text" disabled={busy||query.loading} onClick={query.retry}>Tải lại kế hoạch</Button></header>)}

  {query.loading&&<Loading/>}{query.error&&<Notice title="Chưa tải được hồ sơ xét duyệt" tone="error">Chưa xác minh được trạng thái và điều kiện của hồ sơ. Tải lại để đối chiếu dữ liệu mới nhất.<Button onClick={query.retry}>Tải lại dữ liệu</Button></Notice>}
  {data&&<>
   {mode==='review'&&<section className={styles.decisionContext} aria-label="Bản kế hoạch đang xét duyệt">
    <dl>
      <div><dt>Phiên bản đã gửi</dt><dd>{data.submittedRevision == null ? 'Chưa có bản gửi' : `Bản ${data.submittedRevision}`}</dd></div>
      <div><dt>Thời điểm gửi</dt><dd>{data.submittedAt ? journeyTime(data.submittedAt,SHIP_TIME_ZONE) : 'Chưa có bản gửi'}</dd></div>
      <div><dt>Người gửi</dt><dd>{data.submittedByName ? (({ cruise_manager: CLEAN_CORE_ROLE_LABELS.CRUISE_MANAGER, operations_manager: CLEAN_CORE_ROLE_LABELS.OPERATIONS_MANAGER, ops_manager: CLEAN_CORE_ROLE_LABELS.OPERATIONS_MANAGER, activity_manager: CLEAN_CORE_ROLE_LABELS.ACTIVITY_SERVICE_MANAGER, ship_manager: CLEAN_CORE_ROLE_LABELS.SHIP_MANAGER, hr_manager: 'Quản lý nhân sự', finance_officer: CLEAN_CORE_ROLE_LABELS.FINANCE_OFFICER, admin: CLEAN_CORE_ROLE_LABELS.ADMIN } as Record<string, string>)[data.submittedByName.toLowerCase()] ?? data.submittedByName) : 'Chưa có thông tin'}</dd></div>
      <div><dt>Trạng thái kế hoạch</dt><dd><Badge label={approvalNeedsReview?'Cần xét lại':planReviewStates[data.planStatus].title} tone={approvalNeedsReview?'warning':planReviewStates[data.planStatus].tone}/></dd></div>
      {data.staffingApproval&&<div><dt>Hồ sơ nhân sự</dt><dd><Badge label={staffingApprovalMeta(data.staffingApproval.status).label} tone={staffingApprovalMeta(data.staffingApproval.status).tone}/></dd></div>}
    </dl>
   </section>}
   {mode!=='dossier'&&<div className={styles.reviewSummary}>
    <Badge label={approvalNeedsReview?'Phê duyệt trước đó cần xét lại':planReviewStates[data.planStatus].title} tone={approvalNeedsReview?'warning':planReviewStates[data.planStatus].tone}/>
    <p>{approvalNeedsReview?`Nội dung kế hoạch đã thay đổi hoặc còn thiếu. Cần yêu cầu ${CLEAN_CORE_ROLE_LABELS.CRUISE_MANAGER} bổ sung trước khi phê duyệt lại.`:readyToSubmit?'Kế hoạch đã đủ thông tin. Đối chiếu hồ sơ chuẩn bị trước khi gửi.':mode==='review'&&data.planStatus==='SUBMITTED'?'Đối chiếu bản kế hoạch đã gửi bên dưới trước khi quyết định.':planReviewStates[data.planStatus].description}</p>
    {mode!=='review'&&data.submittedAt&&<p className={styles.sectionMeta}>Đã gửi lúc {journeyTime(data.submittedAt,SHIP_TIME_ZONE)} · Giờ Việt Nam{data.submittedByName?' · Người gửi: '+((({ cruise_manager: CLEAN_CORE_ROLE_LABELS.CRUISE_MANAGER, operations_manager: CLEAN_CORE_ROLE_LABELS.OPERATIONS_MANAGER, ops_manager: CLEAN_CORE_ROLE_LABELS.OPERATIONS_MANAGER, activity_manager: CLEAN_CORE_ROLE_LABELS.ACTIVITY_SERVICE_MANAGER, ship_manager: CLEAN_CORE_ROLE_LABELS.SHIP_MANAGER, hr_manager: 'Quản lý nhân sự', finance_officer: CLEAN_CORE_ROLE_LABELS.FINANCE_OFFICER, admin: CLEAN_CORE_ROLE_LABELS.ADMIN } as Record<string, string>)[data.submittedByName.toLowerCase()]) ?? data.submittedByName):''}</p>}
    {data.reviewedAt&&<p className={styles.sectionMeta}>Phản hồi lúc {journeyTime(data.reviewedAt,SHIP_TIME_ZONE)} · Giờ Việt Nam</p>}
    {readyToSubmit&&<p className={styles.submitReady}>Đủ thông tin kế hoạch</p>}
   </div>}
   {!manager&&mode!=='review'&&<Badge label={data.readyStatus==='INVALIDATED'?'Cần xác nhận lại':domainStatus('cruise.ready',data.readyStatus)}/>}
   {makerReason&&mode==='review'&&data.planStatus==='SUBMITTED'&&<Notice title="Cần người xét duyệt khác">{makerReason}</Notice>}
   {evidenceMissing&&<Notice title="Bằng chứng thương mại chưa đầy đủ" tone="error">Tải lại bản hồ sơ để đối chiếu gói, phiên bản giá và thuế/phí trước khi phê duyệt.</Notice>}
   {data.reason&&<Notice title={data.planStatus==='APPROVED'?'Ghi nhận phê duyệt':'Phản hồi từ Quản lý vận hành'} tone={data.planStatus==='REJECTED'?'error':data.planStatus==='APPROVED'?'info':'warning'}>{data.reason}</Notice>}
   {mode==='dossier' ? <>
    <div className={styles.dossierHeaderBar}>
      <div className={styles.dossierStatusGroup}>
        <div className={styles.dossierStatusTitle}>
          <Badge label={approvalNeedsReview ? 'Kế hoạch cần đối chiếu lại' : planReviewStates[data.planStatus].title} tone={approvalNeedsReview ? 'warning' : planReviewStates[data.planStatus].tone} />
          {data.submittedRevision != null && (
            <><span className={styles.dossierVersionTag}>Kế hoạch hiện tại #{data.revision}</span><span className={styles.dossierVersionTag}>Bản đã gửi #{data.submittedRevision}</span></>
          )}
        </div>
        {(data.submittedAt || data.reviewedAt) && (
          <p className={styles.sectionMeta}>
            {data.submittedAt ? `Đã gửi: ${journeyTime(data.submittedAt, SHIP_TIME_ZONE)} (UTC+7)` : ''}
            {data.submittedAt && data.reviewedAt ? ' · ' : ''}
            {data.reviewedAt ? `Phản hồi: ${journeyTime(data.reviewedAt, SHIP_TIME_ZONE)} (UTC+7)` : ''}
          </p>
        )}
      </div>
      <div className={styles.dossierHeaderActions}>
        <Button tone="text" size="compact" autoWidth disabled={busy || query.loading} onClick={query.retry}>Tải lại</Button>
        {availableActions.includes('withdraw') && (
          <Button tone="secondary" size="compact" autoWidth disabled={busy || uncertain || query.loading || query.refreshing || Boolean(query.error)} onClick={() => { setAction('withdraw'); setReason(''); setSuccess('') }}>
            {actionLabel('withdraw')}
          </Button>
        )}
        {availableActions.includes('submit') && (
          <Button tone="primary" size="compact" autoWidth disabled={busy || uncertain || query.loading || query.refreshing || Boolean(query.error) || data.planBlockers.length > 0} onClick={() => { setAction('submit'); setReason(''); setSuccess('') }}>
            {submitLabel}
          </Button>
        )}
      </div>
    </div>

    {crmDossier && (
      <div className={crmStyles.dossierContextBar} role="status">
        <span>
          <strong>
            {historical
              ? 'Bản lịch sử (chỉ xem)'
              : data.planStatus === 'APPROVED'
                ? 'Hồ sơ đã phê duyệt'
                : data.planStatus === 'SUBMITTED'
                  ? 'Hồ sơ đã nộp duyệt'
                  : 'Hồ sơ nháp hiện tại'}
          </strong>
          {data.submittedRevision != null ? ` · Phiên bản đã nộp: ${data.submittedRevision}` : ' · Chưa nộp duyệt'}
        </span>
        <span>
          {data.submittedSnapshot != null
            ? 'Bản chụp đã nộp được giữ tách biệt với dữ liệu nháp hiện tại; các mục hỗ trợ trực tiếp được gắn nhãn riêng.'
            : ['SUBMITTED', 'APPROVED'].includes(data.planStatus)
              ? 'Chưa đọc được bản chụp đã nộp — không tự thay thế bằng dữ liệu nháp hiện tại.'
              : 'Dữ liệu bên dưới phản ánh trạng thái nháp hiện tại trước khi nộp.'}
        </span>
      </div>
    )}

    <div className={crmDossier ? crmStyles.dossierShell : undefined}>
    {crmDossier&&<CrmDossierNavigation current={dossierNav.current} onChange={dossierNav.select}/>}
    <div className={crmDossier ? crmStyles.dossierContent : undefined}>
    <CrmDossierSection name="summary" current={dossierNav.current} enabled={crmDossier}>
    {planConditions}
    {crmDossier && !historical && data.readyBlockers.length > 0 && <details>
      <summary>Điều kiện sẵn sàng mở bán ({uniqueConditionCodes(data.readyBlockers).length})</summary>
      <ul className={styles.conditionList}>{uniqueConditionCodes(data.readyBlockers).map(code=><li key={code}>
        <ProgramBlocker code={code} data={data} fixed={false}/>
      </li>)}</ul>
    </details>}

    {readDossierBudget && data.submittedSnapshot == null && (
      <div className={styles.dossierHeaderBar}>
        <div className={styles.dossierStatusGroup}>
          <span className={styles.prepTaskOwner}>Ngân sách vận hành gửi kèm hồ sơ</span>
          <strong>
            {dossierBudget.loading
              ? 'Đang tải…'
              : dossierBudget.error
                ? 'Chưa xác minh được ngân sách vận hành'
              : dossierBudget.data?.amountVnd
                ? formatOperatingBudget(dossierBudget.data.amountVnd)
                : 'Chưa nhập ngân sách vận hành'}
          </strong>
        </div>
        {dossierBudget.error && <Button tone="secondary" size="compact" autoWidth onClick={dossierBudget.retry}>Tải lại ngân sách</Button>}
        {editablePlan && onSection && !dossierBudget.loading && !dossierBudget.error && (
          <Button tone="secondary" size="compact" autoWidth onClick={() => onSection('overview')}>
            {dossierBudget.data?.amountVnd ? 'Chỉnh sửa ngân sách' : 'Nhập ngân sách'}
          </Button>
        )}
      </div>
    )}

    {crmDossier&&data.submittedSnapshot!=null&&<section aria-label="Tóm tắt bản đã gửi"><h3>Bản hồ sơ đã gửi</h3><PlanSnapshot snapshot={data.submittedSnapshot} audience="crm" section="summary" includePricing={false}/></section>}
    </CrmDossierSection>
    <div className={crmDossier?crmStyles.dossierGrid:styles.dossierColumns}><CrmDossierSection name="terms" current={dossierNav.current} enabled={crmDossier}>
    {packageSelectionPlacement==='external' && onSection && <Button tone="secondary" autoWidth onClick={() => onSection('fare-packages')}>Xem gói và phiên bản giá đã chọn</Button>}
    {!historical && crmDossier && <section aria-label="Điều khoản và giá phòng hiện tại"><h3>Dữ liệu hiện tại</h3>
      <CrmReadFeedback query={termsQuery} label="thuế và phí cảng" />
      {termsQuery.data && <CommercialChargeBreakdown evidence={selectCrmCommercialSource({ planStatus: data.planStatus, historical, currentTerms: termsQuery.data, submittedSnapshot: data.submittedSnapshot, submittedRevision: data.submittedRevision }).primary} allowOpsCatalogLinks={false} />}
      {readV3 && <CrmCabinRateProposals cruiseId={cruiseId} refreshKey={currentRefreshKey} canEdit={false} onChanged={refreshPlan} providedQuery={providedCabinProposals}/>}
    </section>}
    {crmDossier && data.submittedSnapshot!=null && <PlanSnapshot snapshot={data.submittedSnapshot} audience="crm" section="cabin-rates" includePricing={false}/>}
      <div className={styles.dossierMainCol}>
        {packageSelectionPlacement==='inline'&&editablePlan&&data.cruisePackagePricing&&<PlanPackageSelection cruiseId={cruiseId} refreshKey={`${epoch}:${refreshKey}`} onSaved={refreshPlan} preparation onPackages={onSection && allowedDepartureSections(access).some(([key]) => key === 'fare-packages') ? () => onSection('fare-packages') : undefined}/>}
        {historical&&!data.unifiedPackageReview&&data.submittedSnapshot!=null&&<PlanSnapshot snapshot={data.submittedSnapshot} audience="crm" section="summary"/>}
        {data.unifiedPackageReview&&data.submittedSnapshot!=null&&<FrozenPlanPackages snapshot={data.submittedSnapshot}/>}
        {!data.unifiedPackageReview&&!historical&&!crmDossier&&<DeparturePricingPolicy cruiseId={cruiseId} refreshKey={refreshKey} onChanged={onChanged}/>}
      </div></CrmDossierSection><CrmDossierSection name="windows" current={dossierNav.current} enabled={crmDossier}>
      {historical&&<p>Các mốc nhận đặt chỗ và hướng dẫn lịch sử chưa được xác minh trong phần dữ liệu này.</p>}
      {!historical && <aside className={styles.dossierSupporting} aria-label="Khung thời gian nhận đặt chỗ và hướng dẫn">
        <section className={styles.dossierWindowsCard}>
          <h3>Nhận đặt chỗ và hướng dẫn</h3>
          <PlanWindows key={`${cruiseId}:${packageSelectionPlacement==='external'?'crm':data.windows.expectedRevision}`} preserveDraftOnRefresh={packageSelectionPlacement==='external'} data={data} onSaved={refreshPlan} editable={editablePlan}/>
        </section>
      </aside>}
    </CrmDossierSection></div>

    {data.submittedSnapshot != null && !crmDossier && <section className={styles.reviewEvidence} aria-label="Nội dung bản kế hoạch đã gửi"><h3>Nội dung bản kế hoạch đã gửi</h3><PlanSnapshot snapshot={data.submittedSnapshot} includePricing={false}/></section>}
    {data.planStatus === 'APPROVED' && preparationContent}
    {crmDossier&&<>
      <CrmDossierSection name="economics" current={dossierNav.current} enabled>
        <h3>Phương án kinh tế hiện tại</h3>
        {readV3 ? <CrmEconomics cruiseId={cruiseId} refreshKey={currentRefreshKey} canEdit={false} onChanged={refreshPlan} budgetQuery={providedBudget ? { ...providedBudget, refreshing: Boolean(providedBudget.refreshing) } : undefined} supplyCostsQuery={providedSupplyCosts} cabinProposalsQuery={providedCabinProposals}/>
          : <p>Chưa có dữ liệu kinh tế để đối chiếu tại hồ sơ này.</p>}
        {!historical && onSection && <Button tone="secondary" autoWidth onClick={()=>onSection('overview','crm-economics')}>Mở phương án kinh tế của chuyến</Button>}
      </CrmDossierSection>
      <CrmDossierSection name="workforce" current={dossierNav.current} enabled>
        <h3>Nhân lực và tiến độ chuẩn bị</h3>
        {data.staffingApproval?.workflowVersion==='V3' && !historical && <section className={crmStyles.coordination}>
          <CrmV3Progress verified={!query.loading&&!query.refreshing&&!query.error} request={data.staffingApproval} onResults={()=>onSection?.('program','crm-program-results')} onDossier={()=>dossierNav.select('summary')}/>
        </section>}
        <CrmDossierWorkforce cruiseId={cruiseId} refreshKey={currentRefreshKey} requestId={data.staffingApproval?.requestId ?? null} snapshot={data.submittedSnapshot} historical={historical}/>
        {!historical && onSection && <Button tone="secondary" autoWidth onClick={()=>onSection('staff','crm-coordination')}>Mở phối hợp nhân lực</Button>}
      </CrmDossierSection>
      <CrmDossierSection name="coordination" current={dossierNav.current} enabled>
        <h3>Giá vốn và nguồn cung hiện tại</h3>
        {readV3 ? <CrmV3SupplySummary cruiseId={cruiseId} refreshKey={currentRefreshKey} providedCosts={providedSupplyCosts}/>
          : <p>Chưa có dữ liệu giá vốn nguồn cung để đối chiếu tại hồ sơ này.</p>}
        {!historical && onSection && <Button tone="secondary" autoWidth onClick={()=>onSection('staff','crm-coordination')}>Xem phối hợp chuyến</Button>}
      </CrmDossierSection>
      <CrmDossierSection name="insurance" current={dossierNav.current} enabled>
        <h3>Bảo hiểm chuyến (chỉ xem)</h3>
        {historical ? <p>Bằng chứng bảo hiểm trực tiếp chỉ khả dụng trong giai đoạn chuẩn bị và vận hành.</p> : <CrmDossierInsurance cruiseId={cruiseId} refreshKey={currentRefreshKey}/>}
      </CrmDossierSection>
      <CrmDossierSection name="placement" current={dossierNav.current} enabled>
        <h3>Vị trí phục vụ và máy POS (chỉ xem)</h3>
        {historical ? <p>Dữ liệu bố trí vị trí phục vụ lịch sử được lưu trong bản chụp hồ sơ.</p> : <CrmDossierPlacement cruiseId={cruiseId} refreshKey={currentRefreshKey} requestId={data.staffingApproval?.requestId ?? null}/>}
      </CrmDossierSection>
      <CrmDossierSection name="menus" current={dossierNav.current} enabled>
        <h3>Thực đơn nhà cung cấp và giá bán (chỉ xem)</h3>
        <CrmDossierMenus cruiseId={cruiseId} refreshKey={currentRefreshKey} snapshot={data.submittedSnapshot} historical={historical}/>
      </CrmDossierSection>
      {(['schedule','program','regulations'] as const).map(group=><CrmDossierSection key={group} name={group} current={dossierNav.current} enabled>
        {group==='regulations' && readV3 && <section aria-label="Quy định đang áp dụng"><h3>Quy định hiện tại</h3><CrmRegulationDocuments cruiseId={cruiseId} query={regulationsQuery} canRead={readV3} canEdit={false} planStatus={data.planStatus} submittedSnapshot={data.submittedSnapshot} submittedRevision={data.submittedRevision} historical={historical} onChanged={refreshPlan}/></section>}
        {group==='program' && data.programIssues && !historical && <section aria-label="Các mục chương trình cần đối chiếu"><h3>Kết quả kiểm tra chương trình hiện tại</h3>
          {data.programIssues.length ? uniqueConditionCodes(data.programIssues.map(issue=>issue.code)).map(code=><ProgramBlocker key={code} code={code} data={data} fixed={false}/>)
            : <p>Chưa ghi nhận mục cần xử lý trong kết quả kiểm tra.</p>}
        </section>}
        {data.submittedSnapshot!=null ? <><h3>Bản hồ sơ đã gửi</h3><PlanSnapshot snapshot={data.submittedSnapshot} includePricing={false} audience="crm" section={group}/></>
          : <p>Chưa có bản hồ sơ đã gửi để đối chiếu phần này.</p>}
        {!historical && onSection && <Button tone="secondary" autoWidth onClick={()=>onSection(group==='schedule'?'schedule':group==='program'?'program':'resources',group==='program'?'crm-program-results':group==='regulations'?'crm-regulation-documents':undefined)}>Mở dữ liệu hiện tại của chuyến</Button>}
      </CrmDossierSection>)}
      <CrmDossierSection name="history" current={dossierNav.current} enabled><h3>Lịch sử xét duyệt</h3>{data.recentEvents?.length?<ol className={crmStyles.decisionHistory}>{data.recentEvents.map(event=><li key={event.eventId}><strong>{({SUBMIT:'Gửi hồ sơ',SUPPLEMENT_PREPARATION:'Gửi bổ sung hồ sơ',WITHDRAW:'Thu hồi hồ sơ',APPROVE:'Phê duyệt',REJECT:'Từ chối',REQUEST_REVISION:'Yêu cầu bổ sung',SET_READY:'Xác nhận điều kiện vận hành'} as Record<string,string>)[event.action]??'Cập nhật hồ sơ'} · Phiên bản {event.revision}</strong><span>{event.occurredAt?journeyTime(event.occurredAt):'Chưa có thời điểm'}</span>{event.reason&&<p>{event.reason}</p>}</li>)}</ol>:<p>Chưa có sự kiện xét duyệt trong dữ liệu trả về.</p>}</CrmDossierSection>
    </>}
    </div></div>
   </> : <>
   {planConditions}
   {mode==='review'&&<PreparationReviewSummary audience="ops" cruiseId={cruiseId} refreshKey={`${epoch}:${refreshKey}`} plan={data} planState={query.loading ? 'loading' : query.error ? 'error' : query.refreshing ? 'stale' : 'ready'} planError={query.error} onSection={onSection} onRefresh={refreshPlan}/>}
   {crm&&mode!=='submit'&&<PlanWindows key={`${cruiseId}:${packageSelectionPlacement==='external'?'crm':data.windows.expectedRevision}`} preserveDraftOnRefresh={packageSelectionPlacement==='external'} data={data} onSaved={()=>{setEpoch(n=>n+1);query.retry()}} editable={editablePlan}/>}
   {mode!=='submit'&&editablePlan&&data.cruisePackagePricing&&<PlanPackageSelection cruiseId={cruiseId} refreshKey={`${epoch}:${refreshKey}`} onSaved={refreshPlan}/>}
   {data.unifiedPackageReview&&data.submittedSnapshot!=null&&<FrozenPlanPackages snapshot={data.submittedSnapshot}/>}
   {data.submittedSnapshot!=null&&(mode==='review'
     ? <section className={styles.reviewEvidence} aria-label="Nội dung bản kế hoạch đã gửi"><h3>Nội dung bản kế hoạch đã gửi</h3><PlanSnapshot snapshot={data.submittedSnapshot} includePricing={false}/></section>
     : <section className={styles.reviewEvidence} aria-label="Kế hoạch đã gửi"><h3>Kế hoạch đã gửi</h3><PlanSnapshot snapshot={data.submittedSnapshot} includePricing={mode!=='submit'}/></section>)}
   {preparationContent}
   {reviewActions}
   </>}
  </>}
  {recoveryNotice&&<Notice title={recoveryNotice.title} tone={recoveryNotice.tone}>{recoveryNotice.detail}</Notice>}
  {success&&<Notice title={manager?'Kết quả gửi hồ sơ':'Đã ghi nhận quyết định'} tone="success">{success}</Notice>} {error&&!action&&<Notice title="Không thể hoàn tất thao tác" tone="error">{error}</Notice>}
  {uncertain&&!action&&<Notice title="Hệ thống chưa xác nhận được kết quả" tone="warning"><p>Đối chiếu quyết định đã lưu từ máy chủ trước khi thao tác tiếp.</p><Button tone="secondary" busy={busy} onClick={()=>void reconcile()}>Đối chiếu lại hồ sơ</Button></Notice>}
  {ops&&access.has('CRUISE_PREPARATION_CONFIRM')&&data&&data.planStatus!=='DRAFT'&&<OperatingBudgetHistory cruiseId={cruiseId} refreshKey={epoch}/>}
  {actionDialog}
 </Panel>
}
function PlanWindows({data,onSaved,editable=true,preserveDraftOnRefresh=false}:{data:PlanView;onSaved:()=>void;editable?:boolean;preserveDraftOnRefresh?:boolean}){
 const [open,setOpen]=useState(false),[attempted,setAttempted]=useState(false),[touched,setTouched]=useState<Record<string,boolean>>({})
 const [windows,setWindows]=useState(data.windows),[staleServer,setStaleServer]=useState<PlanView['windows']|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),lock=useRef(false)
 useFormChanges(open && JSON.stringify(windows) !== JSON.stringify(data.windows), busy || uncertain)
 const fields=[['bookingOpensAt','cruise.window.bookingOpen'],['bookingClosesAt','cruise.window.bookingClose'],['guidanceOpensAt','cruise.window.guidanceOpen'],['guidanceClosesAt','cruise.window.guidanceClose']] as const
 type WindowField=typeof fields[number][0]
 const departure=useReadQuery(`window-departure:${data.cruiseId}:${data.windows.expectedRevision}:${open}`,useCallback(async signal=>{
  if(!open)return null
  const cruise=await apiRequest<{cruiseId:string;departureDatetime:string}>(`/cruise/${encodeURIComponent(data.cruiseId)}`,{signal})
  if(cruise.cruiseId!==data.cruiseId||!Number.isFinite(Date.parse(cruise.departureDatetime)))throw new ApiError('Chưa xác định được giờ khởi hành.',502)
  return cruise.departureDatetime
 },[open,data.cruiseId]))
 const errors:Partial<Record<WindowField,string>>={}
 const departureAt=departure.data?Date.parse(departure.data):null
 const precise=(instant:string)=>new Intl.DateTimeFormat('vi-VN',{timeZone:SHIP_TIME_ZONE,dateStyle:'short',timeStyle:'short'}).format(new Date(instant))
 const wallMinute=(instant:string|null)=>instant?preparationWallTime(instant).slice(0,16):''
 for(const [key] of fields)if(!windows[key])errors[key]='Nhập đầy đủ ngày và giờ.'
 if(windows.bookingOpensAt&&windows.bookingClosesAt&&Date.parse(windows.bookingOpensAt)>=Date.parse(windows.bookingClosesAt))errors.bookingClosesAt='Đóng nhận đặt chỗ phải sau thời điểm mở nhận đặt chỗ.'
 if(departureAt!==null&&windows.bookingClosesAt&&Date.parse(windows.bookingClosesAt)>=departureAt)errors.bookingClosesAt='Đóng nhận đặt chỗ phải trước giờ khởi hành: '+precise(departure.data!)+'.'
 if(windows.guidanceOpensAt&&windows.guidanceClosesAt&&Date.parse(windows.guidanceOpensAt)>=Date.parse(windows.guidanceClosesAt))errors.guidanceClosesAt='Kết thúc thời gian hướng dẫn phải sau thời điểm bắt đầu.'
 if(windows.bookingClosesAt&&windows.guidanceOpensAt&&Date.parse(windows.guidanceOpensAt)<Date.parse(windows.bookingClosesAt))errors.guidanceOpensAt='Thời gian hướng dẫn không được bắt đầu trước khi đóng nhận đặt chỗ: '+precise(windows.bookingClosesAt)+'.'
 if(departureAt!==null&&windows.guidanceClosesAt&&Date.parse(windows.guidanceClosesAt)>departureAt)errors.guidanceClosesAt='Kết thúc hướng dẫn không được sau giờ khởi hành: '+precise(departure.data!)+'.'
 if(departureAt!==null&&windows.bookingOpensAt&&Date.parse(windows.bookingOpensAt)>=departureAt)errors.bookingOpensAt='Mở nhận đặt chỗ phải trước giờ khởi hành.'
 if(departureAt!==null&&windows.guidanceOpensAt&&Date.parse(windows.guidanceOpensAt)>=departureAt)errors.guidanceOpensAt='Bắt đầu hướng dẫn phải trước giờ khởi hành.'
 async function save(){
  if(!editable||preserveDraftOnRefresh&&staleServer||lock.current||uncertain||departure.loading||departure.error||!departure.data)return
  setAttempted(true)
  const invalid=fields.find(([key])=>errors[key])
  if(invalid){document.getElementById(invalid[0])?.focus();return}
  lock.current=true;setBusy(true);setError('')
  try{const saved=await mainflowApi.windows(data,windows);if(preserveDraftOnRefresh&&(saved.readbackUnverified||saved.subsequentlyUpdated)){setUncertain(Boolean(saved.readbackUnverified));setStaleServer(saved.subsequentlyUpdated?saved.windows:null);setError('Chưa xác nhận được kết quả khớp bản nhập. Đối chiếu hồ sơ trước khi lưu tiếp.');return}setStaleServer(null);setOpen(false);onSaved()}
  catch(e){
   if(e instanceof ApiError&&(e.status===409||e.code==='STALE_REVISION')){
    try{
     const latest=await mainflowApi.get(data.cruiseId)
     setStaleServer(latest.windows)
     if(!preserveDraftOnRefresh)setWindows(current=>({...current,expectedRevision:latest.windows.expectedRevision}))
     departure.retry()
     setError('Hồ sơ chuyến đã được cập nhật lên phiên bản '+latest.windows.expectedRevision+'. Đối chiếu các mốc hiện hành trên hệ thống bên dưới trước khi bấm lưu lại — nội dung bạn vừa nhập vẫn được giữ nguyên.')
    }catch{
     setError('Hồ sơ chuyến đã thay đổi trên hệ thống nhưng chưa tải lại được phiên bản mới nhất. Tải lại trang trước khi lưu tiếp.')
    }
   }else{
    setError(e instanceof ApiError&&e.code==='INVALID_WINDOWS'?'Khung thời gian chưa khớp giờ khởi hành hiện tại. Tải lại giờ khởi hành để đối chiếu rồi chỉnh các mốc trước khi lưu.':safeError(e))
    if(e instanceof ApiError&&e.code==='INVALID_WINDOWS')departure.retry()
    if(!(e instanceof ApiError)||e.status===0||e.status>=500)setUncertain(true)
   }
  }
  finally{lock.current=false;setBusy(false)}
 }
 return <>
  <p className={styles.sectionMeta}>Các mốc nhận đặt chỗ và hướng dẫn hiển thị theo giờ Việt Nam (UTC+7).</p>
  <RecordFacts entries={fields.map(([key,label])=>[businessCopy(label),data.windows[key]?journeyTime(data.windows[key]!,SHIP_TIME_ZONE):'Chưa thiết lập'] as const)}/>
  {editable&&<Button tone="secondary" disabled={busy||uncertain} onClick={()=>{setWindows(data.windows);setStaleServer(null);setError('');setAttempted(false);setTouched({});setOpen(true)}}>Tùy chỉnh thời gian nhận đặt chỗ và hướng dẫn</Button>}
  {open&&<Modal wide busy={busy} title={businessCopy('cruise.window.title')} description="Tất cả ngày giờ bên dưới theo giờ Việt Nam." onClose={()=>setOpen(false)} footer={<><Button tone="secondary" disabled={busy} onClick={()=>setOpen(false)} data-overlay-dismiss>Hủy</Button><Button type="submit" form="plan-windows-form" disabled={!editable||busy||uncertain||Boolean(preserveDraftOnRefresh&&staleServer)||departure.loading||Boolean(departure.error)||!departure.data}>{busy?'Đang lưu…':businessCopy('cruise.window.save')}</Button></>}>
   {departure.loading&&<Loading label="Đang tải giờ khởi hành để đối chiếu…"/>}
   {departure.error&&<Notice title="Chưa tải được giờ khởi hành" tone="error"><Button tone="secondary" onClick={departure.retry}>Tải lại giờ khởi hành</Button></Notice>}
   {departure.data&&!departure.loading&&!departure.error&&<div className={styles.sectionActions} style={{alignItems:'center',justifyContent:'space-between'}}>
    <p style={{margin:0}}><strong>Khởi hành: {precise(departure.data)} · Giờ Việt Nam</strong></p>
    <Button type="button" tone="secondary" size="compact" autoWidth disabled={busy||uncertain} onClick={()=>{setWindows(data.windows);setTouched({});setAttempted(false);setError('')}}>Khôi phục mốc từ hồ sơ</Button>
   </div>}
   <form id="plan-windows-form" noValidate onSubmit={event=>{event.preventDefault();void save()}}>
    <fieldset className={styles.windowFields} disabled={!editable||busy||uncertain}><legend>Lịch nhận đặt chỗ và hướng dẫn</legend>{([['Nhận đặt chỗ',fields.slice(0,2)],['Khung hướng dẫn trước chuyến',fields.slice(2)]] as const).map(([title,group])=><section className={styles.windowGroup} key={title}><h3>{title}</h3><div className={styles.fieldGrid}>{group.map(([key,label])=>{
     const fieldError=attempted||touched[key]?errors[key]:undefined
     const hint=key==='guidanceOpensAt'?'Không sớm hơn thời điểm đóng nhận đặt chỗ.':key==='guidanceClosesAt'?'Không muộn hơn giờ khởi hành.':undefined
     const minBound=key==='bookingClosesAt'?wallMinute(windows.bookingOpensAt):key==='guidanceOpensAt'?wallMinute(windows.bookingClosesAt):key==='guidanceClosesAt'?wallMinute(windows.guidanceOpensAt):undefined
     const maxBound=departure.data?wallMinute(departure.data):undefined
     return <DateTime24Field key={key} id={key} label={businessCopy(label)} error={fieldError} hint={hint} required minDate={minBound?minBound.slice(0,10):undefined} maxDate={maxBound?maxBound.slice(0,10):undefined} value={wallMinute(windows[key])} onChange={nextVal=>{try{setWindows({...windows,[key]:preparationInstant(nextVal)});setTouched(current=>({...current,[key]:true}));setError('')}catch{setError(businessCopy('program.time.invalid'))}}}/>
    })}</div></section>)}</fieldset>
   </form>
   {staleServer&&<Notice title={`Mốc hiện hành trên hệ thống (phiên bản ${staleServer.expectedRevision})`} tone="warning">
    <RecordFacts entries={fields.map(([key,label])=>[businessCopy(label),staleServer[key]?journeyTime(staleServer[key]!,SHIP_TIME_ZONE):'Chưa thiết lập'] as const)}/>
    <Button type="button" tone="secondary" size="compact" autoWidth disabled={busy||uncertain} onClick={()=>{setWindows(staleServer);setStaleServer(null);setError('')}}>Lấy mốc hiện hành từ hệ thống</Button>{preserveDraftOnRefresh && <Button type="button" tone="secondary" disabled={!editable||busy||uncertain} onClick={() => { if (window.confirm('Đã đối chiếu các mốc hiện hành? Giữ bản nhập để lưu trên phiên bản này có thể thay đổi nội dung của người khác.')) { setWindows(current => ({ ...current, expectedRevision: staleServer.expectedRevision })); setStaleServer(null); setError('') } }}>Giữ bản nhập sau đối chiếu</Button>}
   </Notice>}
   {error&&<Notice title="Chưa lưu được khung thời gian" tone="error">{error}</Notice>}
   {uncertain&&<Notice title={businessCopy('cruise.window.unconfirmed')}>{businessCopy('cruise.window.reloadBeforeRetry')}</Notice>}
  </Modal>}
 </>
}

function crmDossierBlockerTarget(code: string): { section: DepartureSection; focus: string; label: string } | null {
 if (code === 'ECONOMICS_FORECAST_INVALID' || code.startsWith('FORECAST_')) return { section: 'overview', focus: 'crm-economics', label: 'Xem phương án kinh tế' }
 if (code.startsWith('CABIN_RATE_')) return { section: 'fare-packages', focus: 'crm-room-rates', label: 'Xem giá phòng' }
 if (code.startsWith('STAFFING_') || code.startsWith('INSURANCE_')) return { section: 'staff', focus: 'crm-coordination', label: 'Xem phối hợp chuyến' }
 if (code.startsWith('REGULATION_')) return { section: 'fare-packages', focus: 'crm-regulation-documents', label: 'Xem quy định áp dụng' }
 if (code === 'PREPARATION_BUDGET_REQUIRED') return { section: 'overview', focus: 'crm-budget', label: 'Xem ngân sách' }
 return null
}

function ProgramBlocker({code,data,fixed}:{code:string;data:PlanView;fixed:boolean}){
 const issues=data.programIssues?.filter(issue=>issue.code===code)??[]
 const timeIssue=['ACTIVITY_OUTSIDE_CRUISE','EXCURSION_OUTSIDE_PORT_CALL','SERVICE_OUTSIDE_WINDOW'].includes(code)
 return <div className={styles.conditionBody}><p>{planConditionMessage(code,false,data.planStatus)??businessErrorMessage(code,'')}</p>
  {issues.length>0&&<ul className={styles.issueDetails}>{issues.map(issue=>{
   const showTime=(instant:string|null)=>instant&&validTimeZone(issue.timeZoneId)?new Intl.DateTimeFormat('vi-VN',{timeZone:issue.timeZoneId,dateStyle:'short',timeStyle:'medium'}).format(new Date(instant)):'Chưa đủ thời gian hoặc múi giờ'
   return <li key={issue.itemId}><strong>{issue.name}</strong>{timeIssue&&<>
    <p>Đang cấu hình: {showTime(issue.startsAt)} → {showTime(issue.endsAt)}</p>
    <p>{issue.kind==='SERVICE'?'Khoảng thời gian cho phép của lịch dịch vụ':issue.kind==='ACTIVITY'?'Thời gian chuyến':'Khoảng thời gian cho phép của lần ghé cảng'}: {showTime(issue.earliestStart)} → {showTime(issue.latestEnd)}</p>
    <p>{issue.kind==='SERVICE'?'Múi giờ lịch dịch vụ':issue.kind==='ACTIVITY'?'Giờ tàu (Việt Nam)':'Giờ địa phương của cảng'}</p>
   </>}</li>
  })}</ul>}
  {timeIssue&&fixed&&<p className={styles.issueHint}>{code==='ACTIVITY_OUTSIDE_CRUISE'?'Lịch trình cố định: mở Chương trình và dịch vụ, chọn “Sửa giờ không hợp lệ” cho hoạt động này. Giờ hợp lệ vẫn khóa chỉnh sửa.':'Lịch trình cố định: giờ tour đang khóa chỉnh sửa. Cần đối chiếu lịch trình nguồn để xử lý lỗi thời gian.'}</p>}
 </div>
}

