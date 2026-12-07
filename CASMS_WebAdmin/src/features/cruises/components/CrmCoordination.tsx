import { useSearchParams } from 'react-router'
import { useCallback } from 'react'
import { apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Badge, Button, Icon, Notice } from '@/shared/ui'
import type { PlanView } from '../api/mainflow-api'
import type { OperatingBudget } from '../api/preparation-api'
import { buildPreparationReviewModel, resolveSourceState, type SourceLoadState } from '../model/preparation-review-model'
import { planReviewStates } from '../model/plan-review'
import { staffingApi } from '../staffing/staffing-api'
import { staffingHrBeforeShip } from '../staffing/v2-workflow'
import { StaffingPreparation } from '../staffing/StaffingPreparation'
import { CrmV3Preparation } from './CrmV3Preparation'
import { CrmV3SupplySummary } from './CrmV3SupplySummary'
import type { SharedQuery } from './CrmEconomics'
import type { SupplyCosts } from '../api/crm-v3-api'
import { CrmWorkActions, type Work } from './CruiseWorkHandoff'
import styles from './CrmCruiseWorkspace.module.css'

type Read<T>={data:T|null;loading:boolean;refreshing?:boolean;error:Error|null;retry:()=>void}
const sourceLabels:Record<SourceLoadState,string>={loading:'Đang tải…',ready:'Đã xác minh',empty:'Chưa có yêu cầu',error:'Chưa tải được',denied:'Không có quyền xem',stale:'Cần cập nhật để xác minh'}
export function CrmCoordination({cruiseId,refreshKey,editable,budget,plan,providedSupplyCosts,onChanged,onBudget,onResults,onDossier}:{cruiseId:string;refreshKey:string;editable:boolean;budget:Read<OperatingBudget>;plan:Read<PlanView>;providedSupplyCosts?:SharedQuery<SupplyCosts>;onChanged:()=>void;onBudget:()=>void;onResults:()=>void;onDossier:()=>void}) {
 const access=useSessionAccess()
 const [params,setParams]=useSearchParams()
 const allowed=access.has('CRUISE_PREPARATION_READ')||access.has('CRUISE_PREPARATION_SUBMIT')
 const canReadSupply=access.has('CRUISE_PREPARATION_SUBMIT')
 const staffing=useReadQuery(`crm-staffing:${cruiseId}:${refreshKey}:${allowed}`,useCallback(signal=>allowed?staffingApi.preparation(cruiseId,signal):Promise.resolve(null),[cruiseId,allowed]),`crm-staffing:${cruiseId}`)
 const work=useReadQuery(`crm-handoffs:${cruiseId}:${refreshKey}:${allowed}`,useCallback(signal=>allowed?apiRequest<Work>(`/cruise-work/${encodeURIComponent(cruiseId)}`,{signal}):Promise.resolve(null),[cruiseId,allowed]),`crm-handoffs:${cruiseId}`)
 const staffSource=allowed?resolveSourceState({...staffing,hasData:Boolean(staffing.data),isEmpty:!staffing.data?.request}):'denied'
 const workSource=allowed?resolveSourceState({...work,hasData:Boolean(work.data),isEmpty:work.data?.tasks.length===0}):'denied'
 const planSource=resolveSourceState({...plan,hasData:Boolean(plan.data)})
 const budgetSource=resolveSourceState({...budget,hasData:Boolean(budget.data)})
 const current=staffing.data?.request
 const asm=work.data?.tasks.find(task=>task.group==='ASM')
 const standaloneShip=work.data?.tasks.find(task=>task.group==='SHIP')
 const linkedRequest=params.get('requestId')
 const requestMatches=!linkedRequest||current?.id===linkedRequest
 const write=editable&&requestMatches&&access.canDo('CRUISE_PREPARATION_SUBMIT')
 const reload=()=>{staffing.retry();work.retry();onChanged()}
 const oldLink=linkedRequest&&!requestMatches&&(staffSource==='ready'||staffSource==='empty')&&<Notice title="Yêu cầu trong liên kết không còn là yêu cầu hiện hành" tone="warning">
  <Button tone="secondary" onClick={()=>{const next=new URLSearchParams(params);next.delete('requestId');setParams(next,{preventScrollReset:true})}}>Xem yêu cầu hiện hành</Button>
 </Notice>
 if (!current || current.workflowVersion === 'V3' || ['CANCELLED', 'RETURNED'].includes(current.status)) return <>
  {oldLink}
  <CrmV3Preparation cruiseId={cruiseId} refreshKey={refreshKey} preparation={staffing.data} source={staffSource} work={work.data} workSource={workSource}
    canDispatch={write} onReload={reload} onBudget={onBudget} onResults={onResults} onDossier={onDossier}/>
  {canReadSupply && <CrmV3SupplySummary cruiseId={cruiseId} refreshKey={refreshKey} providedCosts={providedSupplyCosts}/>}
 </>
 const facts=buildPreparationReviewModel({staffing:staffing.data,work:work.data,plan:plan.data,sources:{staffing:staffSource,work:workSource,plan:planSource}})
 const budgetReady=budgetSource==='ready'&&Boolean(budget.data?.amountVnd)
 const departmentRows=[
  {key:'asm',name:'Quản lý hoạt động và dịch vụ',source:workSource,complete:workSource==='ready'&&asm?.status==='COMPLETED',status:asm?({PENDING:'Chờ tiếp nhận',IN_PROGRESS:'Đang xử lý',COMPLETED:'Đã bàn giao',RETURNED:'Cần bổ sung'} as const)[asm.status]:sourceLabels[workSource],summary:asm?.response||asm?.request,person:asm?.assignee,exists:Boolean(asm||current?.asmProgramWorkflow)},
  ...((current&&staffingHrBeforeShip(current))?['hr','ship']:['ship','hr']).map(key=>{
   const standalone=key==='ship'&&!current?standaloneShip:null
   const source=standalone?workSource:staffSource
   const complete=standalone?workSource==='ready'&&standalone.status==='COMPLETED':staffSource==='ready'&&(key==='hr'?facts.hr.stageCompleted:facts.ship.stageCompleted)
   return {key,name:key==='hr'?'Quản lý nhân sự':'Quản lý tàu',source,complete,status:source!=='ready'?sourceLabels[source]:complete?'Hoàn thành bước phụ trách':standalone?({PENDING:'Chờ tiếp nhận',IN_PROGRESS:'Đang xử lý',COMPLETED:'Đã bàn giao',RETURNED:'Cần bổ sung'} as const)[standalone.status]:current?.status===(key==='hr'?'SENT_TO_HR':'PENDING_SHIP_REVIEW')?'Đang xử lý':'Theo tiến độ phương án',summary:standalone?.response||((key==='ship'&&current?.shipPlanStale)?'Phương án tàu cần được đối chiếu lại.':null),person:standalone?.assignee,exists:Boolean(current||standalone)}
  }),
 ]
 const rows=departmentRows.map(row=>{
  const department=row.key==='asm'?'ASM':row.key==='hr'?'HR':'SHIP_MANAGER'
  const progress=staffSource==='ready'?staffing.data?.departmentProgress?.find(item=>item.department===department):null
  if(!progress)return row
  const known=['IN_PROGRESS','COMPLETED','WAITING'].includes(progress.status)
  const missing=progress.blockers.map(code=>code==='SERVICE_STAFFING_INCOMPLETE'?'Còn dịch vụ chưa đủ nhân sự.':code==='SERVICE_PLACEMENT_INCOMPLETE'?'Còn dịch vụ chưa hoàn thiện vị trí phục vụ.':'Bộ phận cần đối chiếu nội dung chưa đáp ứng.').join(' ')
  return {...row,source:known?staffSource:'stale' as SourceLoadState,complete:known&&progress.status==='COMPLETED',status:({IN_PROGRESS:'Đang xử lý',COMPLETED:'Hoàn thành bước phụ trách',WAITING:'Đang chờ'} as Record<string,string>)[progress.status]??'Chưa xác minh tiến độ',summary:missing?`${missing}${progress.incompleteCount>0?` Còn ${progress.incompleteCount} mục cần xử lý.`:''}`:row.summary}
 })
 const actual=rows.filter(row=>row.exists)
 const verified=actual.length>0&&actual.every(row=>row.source==='ready')
 return <><section className={styles.coordination} aria-labelledby="crm-progress-title">
  <header className={styles.sectionHead}><div><h2 id="crm-progress-title">Tiến độ chuẩn bị chuyến</h2><p role="status">{verified?`${actual.filter(row=>row.complete).length}/${actual.length} bộ phận hoàn thành`:'Tiến độ chỉ tính từ các yêu cầu đã được xác minh.'}</p></div><Button tone="text" size="compact" onClick={()=>{staffing.retry();work.retry();budget.retry();plan.retry()}}>Cập nhật tiến độ</Button></header>
  {oldLink}
  {staffSource==='ready'&&current?.returnReason&&<Notice title="Nội dung cần bổ sung" tone="warning">{current.returnReason}</Notice>}
  <ol className={styles.departmentList}>{rows.map(row=><li key={row.key} className={styles.departmentRow}>
   <span className={styles.departmentMark} aria-hidden="true"><Icon name={row.complete?'circleCheck':row.source==='denied'||row.source==='error'?'circleAlert':'clock'} size={22}/></span>
   <div className={styles.departmentBody}><div className={styles.sectionHead}><h3>{row.name}</h3><Badge label={row.source==='ready'?row.status:sourceLabels[row.source]} tone={row.complete?'success':row.source==='denied'||row.source==='error'?'warning':'neutral'}/></div>
    {row.person&&<p className={styles.person}><span aria-hidden="true">{row.person.split(/\s+/).slice(-2).map(word=>word[0]).join('')}</span>{row.person}</p>}
    {row.source==='ready'&&row.summary&&<p>{row.summary}</p>}
    {(row.source==='error'||row.source==='denied'||row.source==='stale')&&<Button tone="text" size="compact" onClick={row.key==='asm'?work.retry:staffing.retry}>Tải lại để đối chiếu</Button>}
    {row.key==='ship'&&!current&&work.data&&<CrmWorkActions group="SHIP" cruiseId={cruiseId} work={work.data} enabled={write&&workSource==='ready'} budgetReady={budgetReady} onChanged={()=>{work.retry();onChanged()}}/>}
    {row.key==='asm'&&workSource!=='ready'&&workSource!=='empty'&&<p>Kết quả bàn giao: {sourceLabels[workSource]}</p>}
    {row.key==='asm'&&<div className={styles.inlineActions}><Button tone="text" size="compact" onClick={onResults}>Xem kết quả chuẩn bị</Button>{work.data&&<CrmWorkActions cruiseId={cruiseId} work={work.data} enabled={write&&workSource==='ready'} budgetReady={budgetReady} onChanged={()=>{work.retry();onChanged()}}/>}</div>}
   </div>
  </li>)}<li className={styles.departmentRow}><span className={styles.departmentMark} aria-hidden="true"><Icon name="clipboardCheck" size={22}/></span><div className={styles.departmentBody}><div className={styles.sectionHead}><h3>Quản lý vận hành</h3><Badge label={planSource==='ready'&&plan.data?planReviewStates[plan.data.planStatus].title:sourceLabels[planSource]}/></div><p>{planSource==='ready'&&plan.data?.submittedRevision!=null?`Hồ sơ đã gửi · Phiên bản ${plan.data.submittedRevision}`:'Xét duyệt sau khi nhận hồ sơ hợp lệ; không tính vào tiến độ chuẩn bị.'}</p></div></li></ol>
  <div className={styles.coordinationFooter}>
   <div>{budgetSource==='loading'||budgetSource==='stale'?<p role="status">Đang xác minh ngân sách…</p>:budgetSource==='error'||budgetSource==='denied'?<><p>Chưa xác minh được ngân sách.</p><Button tone="text" onClick={budget.retry}>Tải lại ngân sách</Button></>:!budget.data?.amountVnd?<><p>Chưa thiết lập ngân sách vận hành.</p>{write&&<Button tone="secondary" onClick={onBudget}>Nhập ngân sách</Button>}</>:<p>Ngân sách đã thiết lập{!write?' · Chỉ xem':''}.</p>}</div>
   <div className={styles.inlineActions}>{allowed&&staffing.data&&<StaffingPreparation cruiseId={cruiseId} refreshKey={refreshKey} providedQuery={staffing} presentation="actions" readOnly={!write||!['ready','empty'].includes(staffSource)} canStart={budgetReady&&Boolean(plan.data&&['DRAFT','WITHDRAWN','REVISION_REQUESTED'].includes(plan.data.planStatus))} onStarted={onChanged} onBudgetRequired={onBudget} onRefresh={onChanged}/>}<Button onClick={onDossier}>Rà soát hồ sơ xét duyệt</Button></div>
  </div>
 </section>{canReadSupply && <CrmV3SupplySummary cruiseId={cruiseId} refreshKey={refreshKey} providedCosts={providedSupplyCosts}/>}</>
}
