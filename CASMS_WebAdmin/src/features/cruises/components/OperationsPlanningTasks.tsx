import { FixedServiceReservations } from '@/domain/service-reservations'
import { useCallback, useState } from 'react'
import { apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Button, DataTable, EntityIdentity, Field, Loading, Notice, UnsavedForms, useWorkspaceChange } from '@/shared/ui'
import { journeyTime } from '@/shared/lib/journey-time'
import { DisembarkationPlan } from './DisembarkationPlan'
import { CruisePrivateRegulations } from './CruisePrivateRegulations'
import styles from './ServiceLocations.module.css'

type Task={cruiseId:string;cruiseCode:string;cruiseName:string;shipName:string|null;departureAt:string;returnAt:string;coordinatorName:string}
type Page={content:Task[];totalElements:number;totalPages:number;page:number}
export function OperationsPlanningTasks(){return <UnsavedForms><PlanningTasks/></UnsavedForms>}
function PlanningTasks(){
  const changeWorkspace=useWorkspaceChange()
  const access=useSessionAccess()
  const [page,setPage]=useState(0),[search,setSearch]=useState(''),[keyword,setKeyword]=useState(''),[selected,setSelected]=useState<Task|null>(null)
  const query=useReadQuery(`ops-planning:${access.userId}:${page}:${keyword}`,useCallback(signal=>apiRequest<Page>('/cruise-preparation-reviews/planning-tasks',{query:{page,size:20,keyword},signal}),[page,keyword]))
  if(selected)return <section className={styles.workspace} aria-label="Công việc chuẩn bị của Quản lý vận hành">
    <div className={styles.heading}><div><h2>{selected.cruiseName}</h2><p>{selected.cruiseCode} · {selected.shipName??'Chưa gán tàu'}</p><p>{journeyTime(selected.departureAt)} đến {journeyTime(selected.returnAt)} · Giờ Việt Nam</p></div><Button tone="secondary" onClick={()=>changeWorkspace(()=>setSelected(null))}>Danh sách chuẩn bị</Button></div>
    <FixedServiceReservations cruiseId={selected.cruiseId} cruiseStatus="DRAFT"/>
    <DisembarkationPlan key={selected.cruiseId} cruiseId={selected.cruiseId}/>
    <CruisePrivateRegulations key={`rules:${selected.cruiseId}`} cruiseId={selected.cruiseId} canCreate={access.canDo('CRUISE_REGULATION_ASSIGN')} onSaved={query.retry}/>
  </section>
  return <section className={styles.workspace} aria-label="Trả khách và quy định trước xét duyệt">
    <h2>Trả khách và quy định</h2>
    <p>Hoàn tất kế hoạch trả khách và quy định riêng tại đây trước khi thực hiện phê duyệt đồng bộ hồ sơ kế hoạch và nhân sự trong hàng chờ xét duyệt (tách biệt với xác nhận sẵn sàng và mở bán).</p>
    <form className={styles.search} onSubmit={event=>{event.preventDefault();setKeyword(search.trim());setPage(0)}}><Field htmlFor="ops-planning-search" label="Tìm chuyến"><input id="ops-planning-search" type="search" value={search} maxLength={200} onChange={e=>setSearch(e.target.value)}/></Field><Button type="submit" tone="secondary" autoWidth>Tìm kiếm</Button></form>
    {query.loading&&<Loading label="Đang tải chuyến đang chuẩn bị…"/>}
    {query.error&&<Notice title="Chưa tải được công việc chuẩn bị" tone="error"><p>{query.error.message}</p><Button onClick={query.retry}>Thử lại</Button></Notice>}
    {!query.loading&&!query.error&&query.data&&(query.data.content.length?<DataTable label="Chuyến cần chuẩn bị kế hoạch vận hành" headers={['Chuyến','Tàu','Khởi hành (giờ Việt Nam)','Người phụ trách','Thao tác']}>
      {query.data.content.map(task=><tr key={task.cruiseId}><th scope="row"><EntityIdentity name={task.cruiseName} code={task.cruiseCode} /></th><td>{task.shipName??'Chưa gán tàu'}</td><td>{journeyTime(task.departureAt)}</td><td>{task.coordinatorName}</td><td><Button tone="secondary" size="compact" onClick={()=>setSelected(task)}>Chuẩn bị</Button></td></tr>)}
    </DataTable>:<p>Không có chuyến đang chuẩn bị phù hợp.</p>)}
    {query.data&&(query.data.totalPages>1||page>0)&&<div className={styles.pagination}><span>{query.data.totalElements} chuyến · Trang {page+1}</span><Button tone="secondary" disabled={query.loading||page===0} onClick={()=>setPage(value=>value-1)}>Trang trước</Button><Button tone="secondary" disabled={query.loading||page+1>=query.data.totalPages} onClick={()=>setPage(value=>value+1)}>Trang sau</Button></div>}
  </section>
}
