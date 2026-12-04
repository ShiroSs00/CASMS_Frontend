import { Changes } from '@/shared/ui/form-change-context'
import { useContext, useCallback, useRef, useState } from 'react'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { useSessionAccess } from '@/shared/auth'
import { Button, DataTable, Field, Loading, Notice, useFormChanges, UnsavedForms } from '@/shared/ui'
import { DateTime24Field } from '@/shared/components/DateTime24Field'
import { regulationTypeLabels, regulationUnitLabels, regulationStatusLabels, formatRegulationValue } from '@/shared/i18n/regulation-labels'
import { journeyTime, SHIP_TIME_ZONE, zonedInput, wallTimeToInstant } from '@/shared/lib/journey-time'
import styles from './PrivateRegulations.module.css'
import type { SharedRegulationType, SharedRegulationUnit, SharedRegulationStatus } from '@/shared/i18n/regulation-labels'
type RegulationDto = {regulationId:string;revision:number;name:string;description?:string|null;regulationType:SharedRegulationType;value:string;unit?:SharedRegulationUnit|null;effectiveFrom:string;effectiveTo?:string|null;status:SharedRegulationStatus}

type SaveContent={name:string;description:string;regulationType:string;value:string;unit:string|null;effectiveFrom:string;effectiveTo:string|null}
type Recovery={kind:'save'|'activate'|'delete';id:string|null;knownIds:string[];expected?:SaveContent}
type Draft = { name:string; description:string; regulationType:string; value:string; unit:string; effectiveFrom:string; effectiveTo:string }
const empty = ():Draft => ({name:'',description:'',regulationType:'',value:'',unit:'',effectiveFrom:'',effectiveTo:''})
type Props={cruiseId:string;canCreate:boolean;canWrite?:boolean;onSaved:()=>void}
export function CruisePrivateRegulations(props:Props){
  const managed=useContext(Changes)
  return managed?<PrivateRegulationsForm {...props}/>:<UnsavedForms><PrivateRegulationsForm {...props}/></UnsavedForms>
}
function PrivateRegulationsForm({cruiseId,canCreate,canWrite=true,onSaved}:Props) {
  const access=useSessionAccess()
  const path=`/cruise/${encodeURIComponent(cruiseId)}/regulations/private`
  const query=useReadQuery(`private-regulations:${access.userId}:${cruiseId}`,useCallback(signal=>apiRequest<{regulations:RegulationDto[];canCreate:boolean;canActivate:boolean;canRemove:boolean;blockedReason:string|null}>(path,{signal}),[path]))
  const [recovery,setRecovery]=useState<Recovery|null>(null),[stale,setStale]=useState(false)
  const writable = canWrite && !query.loading && !query.refreshing && !query.error && !recovery
  const mayCreate = canCreate && writable && Boolean(query.data?.canCreate)
  const [draft,setDraft]=useState<Draft|null>(null),[editingId,setEditingId]=useState<string|null>(null),[editingRevision,setEditingRevision]=useState<number|null>(null)
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[errors,setErrors]=useState<Record<string,string>>({})
  const lock=useRef(false)
  useFormChanges(Boolean(recovery)||Boolean(draft && JSON.stringify(draft)!==JSON.stringify(empty())),busy)
  function change(field:keyof Draft,value:string){setDraft(old=>old?{...old,[field]:value}:old);setErrors(old=>({...old,[field]:''}))}
  async function mutate(action:()=>Promise<unknown>,intent:Recovery){
    if(!writable||lock.current||recovery)return
    lock.current=true;setBusy(true);setError('')
    try{await action();setDraft(null);setEditingId(null);query.retry();onSaved()}
    catch(cause){setError(cause instanceof Error?cause.message:'Chưa lưu được quy định. Nội dung nhập vẫn được giữ.');setStale(cause instanceof ApiError&&cause.code==='STALE_REVISION');if(mutationOutcomeUnknown(cause))setRecovery(intent);query.retry()}
    finally{lock.current=false;setBusy(false)}
  }
  async function reconcile(){
    if(!recovery||lock.current)return
    lock.current=true;setBusy(true)
    try{
      const actual=await apiRequest<{regulations:RegulationDto[]}>(path)
      const target=actual.regulations.find(row=>row.regulationId===recovery.id)
      const expected=recovery.expected
      const matches=actual.regulations.filter(row=>(recovery.id?row.regulationId===recovery.id:!recovery.knownIds.includes(row.regulationId))
        && expected&&row.name===expected.name&&(row.description??'')===expected.description
        &&row.regulationType===expected.regulationType&&row.value===expected.value&&(row.unit??null)===expected.unit
        &&Date.parse(row.effectiveFrom)===Date.parse(expected.effectiveFrom)
        &&(row.effectiveTo?Date.parse(row.effectiveTo):null)===(expected.effectiveTo?Date.parse(expected.effectiveTo):null))
      const confirmed=recovery.kind==='delete'?!target:recovery.kind==='activate'?target?.status==='ACTIVE':matches.length===1
      if(!confirmed){setError('Chưa xác định được kết quả đã gửi. Giữ bản nhập và đối chiếu lại; hệ thống chưa cho gửi lặp.');return}
      setRecovery(null);setStale(false);setError('');setDraft(null);setEditingId(null);query.retry();onSaved()
    }catch(cause){setError(cause instanceof Error?cause.message:'Chưa đọc lại được quy định.')}
    finally{lock.current=false;setBusy(false)}
  }
  async function save(event:React.SubmitEvent<HTMLFormElement>){
    event.preventDefault();if(!draft||!mayCreate||stale)return
    const issues:Record<string,string>={}
    if(!draft.name.trim())issues.name='Nhập tên quy định.'
    if(!draft.regulationType)issues.regulationType='Chọn loại quy định.'
    if(!draft.value.trim())issues.value='Nhập giá trị quy định.'
    let effectiveFrom='',effectiveTo:string|null=null
    try{effectiveFrom=wallTimeToInstant(draft.effectiveFrom,SHIP_TIME_ZONE)}catch{issues.effectiveFrom='Nhập thời điểm hiệu lực hợp lệ.'}
    if(draft.effectiveTo)try{effectiveTo=wallTimeToInstant(draft.effectiveTo,SHIP_TIME_ZONE);if(effectiveFrom&&effectiveTo<=effectiveFrom)issues.effectiveTo='Kết thúc hiệu lực phải sau bắt đầu.'}catch{issues.effectiveTo='Nhập thời điểm hợp lệ.'}
    setErrors(issues);if(Object.keys(issues).length)return
    const regulation={...draft,name:draft.name.trim(),value:draft.value.trim(),unit:draft.unit||null,effectiveFrom,effectiveTo}
    await mutate(()=>apiRequest(editingId?`${path}/${encodeURIComponent(editingId)}`:path,{method:editingId?'PUT':'POST',body:editingId?{expectedRevision:editingRevision,regulation}:regulation}),{kind:'save',id:editingId,knownIds:query.data?.regulations.map(row=>row.regulationId)??[],expected:regulation})
  }
  return <section aria-label="Quy định riêng của chuyến" className={styles.section}>
    <div className={styles.heading}><h3>Quy định riêng của chuyến</h3>{mayCreate&&!draft&&<Button tone="secondary" size="compact" disabled={busy} onClick={()=>{setDraft(empty());setEditingId(null);setStale(false);setError('')}}>Tạo quy định</Button>}</div>
    {query.loading&&<Loading label="Đang tải quy định riêng…"/>}
    {query.error&&<Notice tone="error" title="Chưa tải được quy định riêng"><p>{query.error.message}</p><Button tone="secondary" onClick={query.retry}>Thử lại</Button></Notice>}
    {query.data?.blockedReason&&<p>{query.data.blockedReason}</p>}
    {error&&<Notice tone="error" title="Chưa cập nhật được quy định">{error}</Notice>}
    {recovery&&<Notice title="Chưa xác định được kết quả đã gửi" tone="warning"><p>Nội dung đang nhập được giữ. Đối chiếu dữ liệu đã lưu trước khi gửi tiếp.</p><Button tone="secondary" busy={busy} onClick={()=>void reconcile()}>Đối chiếu kết quả</Button></Notice>}
    {stale&&draft&&editingId&&!recovery&&<Notice title="Quy định đã có phiên bản mới" tone="warning">
      {query.data?.regulations.filter(row=>row.regulationId===editingId).map(row=><div key={row.regulationId}><p>Bản đã lưu {row.revision}: {row.name} · {formatRegulationValue(row.value,row.unit)} · {journeyTime(row.effectiveFrom)}</p><p>{row.description}</p>
        <Button tone="secondary" disabled={busy||query.loading||Boolean(query.error)||row.status!=='DRAFT'} onClick={()=>{if(window.confirm('Đã đối chiếu nội dung trên? Giữ bản nhập và lưu tiếp trên phiên bản mới có thể thay nội dung người khác vừa sửa.')){setEditingRevision(row.revision);setStale(false);setError('')}}}>Giữ bản nhập trên phiên bản mới</Button></div>)}
    </Notice>}
    {draft&&<form onSubmit={event=>void save(event)} noValidate className={styles.form}>
      <Field htmlFor="private-reg-name" label="Tên quy định *" error={errors.name}><input id="private-reg-name" value={draft.name} maxLength={150} disabled={busy} onChange={e=>change('name',e.target.value)}/></Field>
      <Field htmlFor="private-reg-type" label="Loại quy định *" error={errors.regulationType}><select id="private-reg-type" value={draft.regulationType} disabled={busy} onChange={e=>change('regulationType',e.target.value)}><option value="">Chọn loại</option>{Object.entries(regulationTypeLabels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></Field>
      <Field htmlFor="private-reg-value" label="Giá trị *" error={errors.value}><input id="private-reg-value" value={draft.value} maxLength={100} disabled={busy} onChange={e=>change('value',e.target.value)}/></Field>
      <Field htmlFor="private-reg-unit" label="Đơn vị"><select id="private-reg-unit" value={draft.unit} disabled={busy} onChange={e=>change('unit',e.target.value)}><option value="">Không có đơn vị</option>{Object.entries(regulationUnitLabels).filter(([key])=>key!=='NONE').map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></Field>
      <DateTime24Field id="private-reg-start" label="Bắt đầu hiệu lực (giờ Việt Nam) *" error={errors.effectiveFrom} value={draft.effectiveFrom} disabled={busy} onChange={v=>change('effectiveFrom',v)}/>
      <DateTime24Field id="private-reg-end" label="Kết thúc hiệu lực (giờ Việt Nam)" error={errors.effectiveTo} value={draft.effectiveTo} disabled={busy} onChange={v=>change('effectiveTo',v)}/>
      <Field htmlFor="private-reg-description" label="Nội dung"><textarea id="private-reg-description" rows={3} value={draft.description} disabled={busy} onChange={e=>change('description',e.target.value)}/></Field>
      <p>Quy định được lưu dưới dạng bản nháp riêng cho chuyến; Quản lý vận hành kích hoạt theo quyền và hiệu lực.</p>
      <Button type="submit" autoWidth busy={busy} disabled={!mayCreate||stale}>Lưu quy định nháp</Button>
      <Button type="button" tone="text" disabled={busy} onClick={()=>{if(window.confirm('Bỏ nội dung quy định đang nhập?'))setDraft(null)}}>Hủy</Button>
    </form>}
    {!query.loading&&!query.error&&query.data&&(query.data.regulations.length?<DataTable label="Quy định riêng" headers={['Quy định','Giá trị','Hiệu lực (giờ Việt Nam)','Trạng thái','Thao tác']}>
      {query.data.regulations.map(item=><tr key={item.regulationId}><th scope="row">{item.name}<small>{regulationTypeLabels[item.regulationType]}</small></th><td>{formatRegulationValue(item.value,item.unit)}</td><td>{journeyTime(item.effectiveFrom)}{item.effectiveTo&&<> đến {journeyTime(item.effectiveTo)}</>}</td><td>{regulationStatusLabels[item.status]}</td><td>{item.status==='DRAFT'&&<>
        {mayCreate&&<Button tone="text" disabled={busy||Boolean(draft)} onClick={()=>{setStale(false);setError('');setErrors({});setEditingId(item.regulationId);setEditingRevision(item.revision);setDraft({name:item.name,description:item.description??'',regulationType:item.regulationType,value:item.value,unit:item.unit??'',effectiveFrom:zonedInput(item.effectiveFrom,SHIP_TIME_ZONE),effectiveTo:item.effectiveTo?zonedInput(item.effectiveTo,SHIP_TIME_ZONE):''})}}>Sửa</Button>}
        {writable&&query.data?.canActivate&&<Button tone="secondary" size="compact" disabled={busy||Boolean(draft)} onClick={()=>void mutate(()=>apiRequest(`${path}/${encodeURIComponent(item.regulationId)}/activate`,{method:'POST',body:{expectedRevision:item.revision}}),{kind:'activate',id:item.regulationId,knownIds:[]})}>Kích hoạt</Button>}
        {writable&&query.data?.canRemove&&<Button tone="text" disabled={busy||Boolean(draft)} onClick={()=>{if(window.confirm(`Xóa bản nháp “${item.name}”?`))void mutate(()=>apiRequest(`${path}/${encodeURIComponent(item.regulationId)}`,{method:'DELETE',body:{expectedRevision:item.revision}}),{kind:'delete',id:item.regulationId,knownIds:[]})}}>Xóa bản nháp</Button>}
      </>}</td></tr>)}
    </DataTable>:<p>Chưa có quy định riêng.</p>)}
    
  </section>
}
