import { useCallback, useId, useRef, useState } from 'react'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, ButtonLink, DataTable, Empty, Field, Loading, Notice, Panel, useUnsavedFormGuard } from '@/shared/ui'
import { serviceTypes } from '@/shared/i18n/service-labels'
import { formatOperatingBudget } from '../api/preparation-api'
import { addProposalSelection, type ServiceChoice, type ProposalDraft } from '../model/service-location-selection'
import styles from './ServiceLocations.module.css'

type Option={id:string;name:string}
type Request={serviceId:string;serviceName:string;deckName:string;status:'PENDING'|'CONFIRMED'|'RETURNED';note:string;reviewNote:string|null;revision:number}
type View={canPropose:boolean;canReview:boolean;decks:Option[];requests:Request[];operatingBudgetVnd?:string|null;shipAssigned?:boolean;shipId:string|null;deckBlocker:'SHIP_REQUIRED'|'SHIP_DECK_REQUIRED'|null}
type Options={content:ServiceChoice[];page:number;totalPages:number;totalElements:number}
const statusLabels={PENDING:'Chờ Quản lý tàu',CONFIRMED:'Đã xác nhận',RETURNED:'Cần bổ sung'} as const
const statusTones={PENDING:'warning',CONFIRMED:'success',RETURNED:'error'} as const

export function ServiceLocationRequests({cruiseId,onChanged,unavailable=false}:{cruiseId:string;onChanged?:()=>void;unavailable?:boolean}) {
  const access=useSessionAccess(), id=useId()
  const root=`/cruise/${encodeURIComponent(cruiseId)}/service-locations`
  const query=useReadQuery(`${root}:${access.userId}`,useCallback(signal=>apiRequest<View>(root,{signal}),[root]))
  const [page,setPage]=useState(0),[search,setSearch]=useState(''),[keyword,setKeyword]=useState('')
  const [selected,setSelected]=useState<ProposalDraft[]>([])
  const [returnId,setReturnId]=useState(''),[reason,setReason]=useState('')
  const [busyId,setBusyId]=useState<string|null>(null),[error,setError]=useState<{target:string;message:string;code?:string}|null>(null)
  const lock=useRef(false), view=query.data, busy=busyId!==null
  const current=!unavailable&&!query.loading&&!query.refreshing&&!query.error
  const guard=useUnsavedFormGuard(selected.length>0||Boolean(reason),busy)
  const choices=useReadQuery(`${root}:options:${page}:${keyword}:${view?.canPropose}`,useCallback(signal=>view?.canPropose?apiRequest<Options>(`${root}/options`,{query:{page,size:10,keyword},signal}):Promise.resolve(null),[root,page,keyword,view?.canPropose]))
  function change(serviceId:string,key:'deckId'|'note',value:string){setSelected(old=>old.map(item=>item.id===serviceId?{...item,[key]:value}:item))}
  async function submit(url:string,body:object,target:string,done:()=>void){
    if(lock.current||!current)return
    lock.current=true;setBusyId(target);setError(null)
    try{await apiRequest<View>(url,{method:'POST',body});done();query.retry();choices.retry();onChanged?.()}
    catch(cause){
      const uncertain = mutationOutcomeUnknown(cause)
      setError({
        target,
        message: uncertain
          ? 'Chưa xác nhận được kết quả từ máy chủ. Hệ thống đang tải lại danh sách để đối chiếu trước khi gửi lại.'
          : cause instanceof Error ? cause.message : 'Chưa lưu được đề nghị. Nội dung vẫn được giữ.',
        code: cause instanceof ApiError ? cause.code : undefined,
      })
      query.retry()
      choices.retry()
    }
    finally{lock.current=false;setBusyId(null)}
  }
  function review(request:Request,confirm:boolean){void submit(`${root}/${encodeURIComponent(request.serviceId)}/review`,{revision:request.revision,confirm,note:confirm?undefined:reason.trim()},request.serviceId,()=>{setReturnId('');setReason('')})}
  if(query.error instanceof ApiError&&query.error.status===403)return <Panel title="Bố trí dịch vụ"><Notice tone="warning" title="Chưa có quyền xử lý chuyến này"><p>{query.error.message}</p><ButtonLink to="/admin/preparation-requests" tone="secondary">Yêu cầu chuẩn bị chương trình</ButtonLink></Notice>{guard.prompt}</Panel>
  return <Panel title="Bố trí dịch vụ">
    <div className={styles.workspace}>
      {query.loading&&<Loading label="Đang tải đề nghị bố trí…"/>}
      {query.error&&<Notice tone="error" title="Chưa tải được đề nghị"><p>{query.error.message}</p><Button tone="secondary" onClick={query.retry}>Thử lại</Button></Notice>}
      {view&&<>
        {view.operatingBudgetVnd&&<p className={styles.budget}>Ngân sách vận hành: <strong>{formatOperatingBudget(view.operatingBudgetVnd)}</strong></p>}
        {view.deckBlocker&&<Notice tone="warning" title={view.deckBlocker==='SHIP_REQUIRED'?'Chuyến chưa có tàu':'Tàu chưa có boong phục vụ'}>Hoàn tất cấu hình tàu và boong trước khi đề xuất bố trí.</Notice>}
        {view.canPropose&&<section aria-label="Dịch vụ có thể bố trí" className={styles.section}>
          <div className={styles.heading}><h3>Dịch vụ có thể bố trí</h3><Button tone="text" size="compact" onClick={choices.retry}>Tải lại danh mục</Button></div>
          <form className={styles.search} onSubmit={e=>{e.preventDefault();setKeyword(search.trim());setPage(0)}}>
            <Field htmlFor={`${id}-search`} label="Tìm dịch vụ"><input id={`${id}-search`} type="search" placeholder="Tên hoặc mã dịch vụ" value={search} maxLength={200} onChange={e=>setSearch(e.target.value)}/></Field>
            <Button type="submit" tone="secondary" autoWidth>Tìm kiếm</Button>
            {keyword&&<Button type="button" tone="text" onClick={()=>{setSearch('');setKeyword('');setPage(0)}}>Xóa bộ lọc</Button>}
          </form>
          {choices.loading&&<Loading label="Đang tải dịch vụ…"/>}
          {choices.error&&<Notice tone="error" title="Chưa tải được dịch vụ"><p>{choices.error.message}</p><Button onClick={choices.retry}>Thử lại</Button></Notice>}
          {!choices.loading&&!choices.error&&choices.data&&(choices.data.content.length?<DataTable label="Chọn dịch vụ" headers={['Dịch vụ','Loại','Sức chứa','Nhân sự mặc định','Thao tác']} numericColumns={[2,3]}>
            {choices.data.content.map(service=>{
              const alreadySelected=selected.some(item=>item.id===service.id)
              const sent=view.requests.some(item=>item.serviceId===service.id&&item.status!=='RETURNED')
              return <tr key={service.id}><th scope="row">{service.name}</th><td>{serviceTypes[service.type] ?? 'Dịch vụ khác'}</td><td>{service.capacity??'Chưa cấu hình'}</td><td>{service.requiredStaff??'Không có nhu cầu'}</td><td><Button tone="secondary" size="compact" disabled={busy||!current||alreadySelected||sent} onClick={()=>setSelected(old=>addProposalSelection(old,service))}>{sent?'Đã gửi':alreadySelected?'Đã chọn':'Thêm'}</Button></td></tr>
            })}
          </DataTable>:<Empty title="Không có dịch vụ phù hợp"/>)}
          {choices.data&&(choices.data.totalPages>1||page>0)&&<div className={styles.pagination}><span>{choices.data.totalElements} dịch vụ · Trang {page+1}{page<choices.data.totalPages?`/${choices.data.totalPages}`:''}</span><Button tone="secondary" size="compact" disabled={page===0||choices.loading} onClick={()=>setPage(n=>Math.max(0,n-1))}>Trang trước</Button><Button tone="secondary" size="compact" disabled={page+1>=choices.data!.totalPages||choices.loading} onClick={()=>setPage(n=>n+1)}>Trang sau</Button></div>}
        </section>}
        <section aria-label="Dịch vụ đã chọn" className={styles.section}>
          <h3>Dịch vụ đã chọn</h3>
          {!view.shipAssigned&&Boolean(selected.length||view.requests.some(item=>item.status==='PENDING'))&&<Notice title="Chờ phân công Quản lý tàu">Đề nghị được chuyển đến Quản lý tàu khi hoàn tất phân công.</Notice>}
          {selected.map(draft=><form key={draft.id} className={styles.draft} onSubmit={event=>{event.preventDefault();if(!view.canPropose||view.requests.some(item=>item.serviceId===draft.id&&item.status!=='RETURNED')||!view.decks.some(d=>d.id===draft.deckId)||!draft.note.trim())return;void submit(root,{serviceId:draft.id,deckId:draft.deckId,note:draft.note.trim()},draft.id,()=>setSelected(old=>old.filter(item=>item.id!==draft.id)))}}>
            <div className={styles.heading}><h4>{draft.name}</h4><Button type="button" tone="text" disabled={busy||!current} onClick={()=>{if(!draft.note&&!draft.deckId||window.confirm('Bỏ dịch vụ và nội dung bố trí đang nhập?'))setSelected(old=>old.filter(item=>item.id!==draft.id))}}>Bỏ chọn</Button></div>
            <Field htmlFor={`${id}-${draft.id}-deck`} label="Boong đề xuất *"><select id={`${id}-${draft.id}-deck`} required value={draft.deckId} disabled={busy||!current} onChange={e=>change(draft.id,'deckId',e.target.value)}><option value="">Chọn boong trên tàu</option>{view.decks.map(deck=><option key={deck.id} value={deck.id}>{deck.name}</option>)}</select></Field>
            <Field htmlFor={`${id}-${draft.id}-note`} label="Nhu cầu bố trí *"><textarea id={`${id}-${draft.id}-note`} required rows={2} maxLength={500} value={draft.note} disabled={busy||!current} onChange={e=>change(draft.id,'note',e.target.value)}/></Field>
            {error?.target===draft.id&&<Notice tone="error" title="Chưa gửi được đề nghị">{error.message}</Notice>}
            {view.requests.some(item=>item.serviceId===draft.id&&item.status!=='RETURNED')&&<p role="status">Dịch vụ đã có đề nghị trên máy chủ. Đối chiếu bảng đã gửi trước khi bỏ bản nhập này.</p>}
            <Button type="submit" autoWidth busy={busyId===draft.id} disabled={busy||!current||!view.canPropose||view.requests.some(item=>item.serviceId===draft.id&&item.status!=='RETURNED')||!view.decks.some(deck=>deck.id===draft.deckId)||!draft.note.trim()}>Gửi đề nghị</Button>
          </form>)}
          {!selected.length&&!view.requests.length&&<p>{view.canPropose?'Chọn dịch vụ ở bảng trên để đề xuất boong và nhu cầu bố trí.':'Chưa có đề nghị bố trí dịch vụ.'}</p>}
          {view.requests.length>0&&<DataTable label="Đề nghị đã gửi" headers={['Dịch vụ','Boong đề xuất','Nhu cầu và phản hồi','Trạng thái','Thao tác']}>
            {view.requests.map(request=><tr key={request.serviceId}><th scope="row">{request.serviceName}</th><td>{request.deckName}</td><td><p>{request.note}</p>{request.reviewNote&&<p><strong>Phản hồi:</strong> {request.reviewNote}</p>}
              {error?.target===request.serviceId&&<Notice tone="error" title="Chưa cập nhật được bố trí"><p>{error.message}</p>{error.code==='SERVICE_LOCATION_NOT_AVAILABLE'&&<ButtonLink tone="secondary" size="compact" to={view.shipId?`/admin/ships/${encodeURIComponent(view.shipId)}?tab=areas`:'/admin/ships'}>Cấu hình khu vực trên tàu</ButtonLink>}</Notice>}
              {returnId===request.serviceId&&<form onSubmit={e=>{e.preventDefault();if(reason.trim())review(request,false)}}>
                <Field htmlFor={`${id}-reason`} label="Lý do trả lại *"><textarea id={`${id}-reason`} required rows={2} maxLength={500} value={reason} disabled={busy||!current} onChange={e=>setReason(e.target.value)}/></Field>
                <Button type="submit" size="compact" disabled={busy||!current||!reason.trim()}>Gửi trả lại</Button><Button type="button" tone="text" disabled={busy||!current} onClick={()=>{setReturnId('');setReason('')}}>Hủy</Button>
              </form>}
            </td><td><Badge label={request.status==='PENDING'&&view.shipAssigned===false?'Chờ phân công Quản lý tàu':statusLabels[request.status]} tone={statusTones[request.status]}/></td><td>
              {view.canReview&&request.status==='PENDING'&&returnId!==request.serviceId&&<div className={styles.actions}><Button size="compact" disabled={busy||!current} busy={busyId===request.serviceId} onClick={()=>review(request,true)}>Xác nhận bố trí</Button><Button tone="text" disabled={busy||!current} onClick={()=>{setReturnId(request.serviceId);setReason('');setError(null)}}>Trả lại</Button></div>}
              {view.canPropose&&request.status==='RETURNED'&&!selected.some(item=>item.id===request.serviceId)&&<Button size="compact" tone="secondary" disabled={busy||!current} onClick={()=>{const matched=choices.data?.content.find(c=>c.id===request.serviceId);setSelected(old=>old.some(item=>item.id===request.serviceId)?old:[...old,{id:request.serviceId,name:request.serviceName,type:matched?.type??'OTHER',capacity:matched?.capacity??null,requiredStaff:matched?.requiredStaff??null,createdAt:matched?.createdAt??null,deckId:'',note:request.note}])}}>Đề xuất lại</Button>}
            </td></tr>)}
          </DataTable>}
        </section>
      </>}
      {guard.prompt}
    </div>
  </Panel>
}
