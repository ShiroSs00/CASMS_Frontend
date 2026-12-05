import { useCallback, useState } from 'react'
import { useSearchParams } from 'react-router'
import { apiRequest, useReadQuery } from '@/shared/api'
import { Button, DataTable, Empty, Field, Loading, Notice } from '@/shared/ui'
import { journeyTime } from '@/shared/lib/journey-time'
import { decodeActivities, type ScopedActivity } from '../api/scoped-activity'
import { decodeCommercialExcursions, type ExcursionCommercial } from '../api/scoped-excursion'
import styles from './CrmCruiseWorkspace.module.css'

type Result={id:string;name:string;startsAt?:string;endsAt?:string;location?:string|null;capacity?:number|null;price?:number|null;currency?:string|null}
const groups=[['activities','Hoạt động trên tàu'],['excursions','Tour trên bờ'],['serving-windows','Dịch vụ']] as const
type Kind=typeof groups[number][0]
export function CrmProgramResults({cruiseId,refreshKey}:{cruiseId:string;refreshKey:string}) {
 const [params,setParams]=useSearchParams()
 const raw=params.get('result')
 const kind:Kind=groups.some(([key])=>key===raw)?raw as Kind:'activities'
 const [search,setSearch]=useState('')
 const [page,setPage]=useState(1)
 const key=`crm-program-results:${cruiseId}:${kind}`
 const read=useReadQuery(`${key}:${refreshKey}`,useCallback(async signal=>{
  const data=await apiRequest<unknown>(`/cruise-plans/${encodeURIComponent(cruiseId)}/${kind}`,{signal})
  if(kind==='activities')return decodeActivities(data as ScopedActivity[],cruiseId).map(row=>({...row,startsAt:row.startTime,endsAt:row.endTime,currency:row.currencyCode}))
  if(kind==='excursions')return decodeCommercialExcursions(data as ExcursionCommercial[])
  if(!Array.isArray(data))throw new Error('Chưa đọc được danh sách dịch vụ.')
  return data as Result[]
 },[cruiseId,kind]),key)
 const filtered=(read.data??[]).filter(row=>`${row.name} ${row.location??''}`.toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi')))
 const pages=Math.max(1,Math.ceil(filtered.length/12)),currentPage=Math.min(page,pages)
 return <section className={styles.resultWorkspace} aria-labelledby="crm-program-results-title" tabIndex={-1} id="crm-program-results">
  <h2 id="crm-program-results-title">Kết quả chuẩn bị chương trình và dịch vụ</h2>
  <div className={styles.resultToolbar}><Field htmlFor="crm-result-kind" label="Nội dung rà soát"><select id="crm-result-kind" value={kind} onChange={event=>{const next=new URLSearchParams(params);next.set('result',event.target.value);setParams(next,{preventScrollReset:true});setPage(1)}}>{groups.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></Field><Field htmlFor="crm-result-search" label="Tìm kết quả"><input id="crm-result-search" type="search" value={search} placeholder="Tên hoặc địa điểm…" onChange={event=>{setSearch(event.target.value);setPage(1)}}/></Field><Button tone="text" onClick={read.retry}>Tải lại</Button></div>
  {read.loading?<Loading label="Đang tải kết quả chuẩn bị…"/>:read.error?<Notice title="Chưa xác minh được kết quả" tone="error"><p>{read.error.message}</p><Button onClick={read.retry}>Thử lại</Button></Notice>:null}
  {read.refreshing&&<p role="status">Đang cập nhật kết quả chuẩn bị…</p>}
  {read.data&&(!filtered.length?<Empty title="Không có kết quả trong danh sách đã tải"/>:<DataTable label="Kết quả chuẩn bị chỉ xem" headers={['Nội dung','Bắt đầu','Kết thúc','Địa điểm','Sức chứa','Giá công bố']}>
   {filtered.slice((currentPage-1)*12,currentPage*12).map(row=><tr key={row.id}><th scope="row">{row.name}</th><td>{row.startsAt?journeyTime(row.startsAt):'—'}</td><td>{row.endsAt?journeyTime(row.endsAt):'—'}</td><td>{row.location||'—'}</td><td>{row.capacity??'—'}</td><td>{row.price!=null&&row.currency&&/^[A-Z]{3}$/.test(row.currency)?new Intl.NumberFormat('vi-VN',{style:'currency',currency:row.currency}).format(row.price):'—'}</td></tr>)}
  </DataTable>)}
  {pages>1&&<nav className={styles.inlineActions} aria-label="Phân trang kết quả"><span>{filtered.length} mục · Trang {currentPage}/{pages}</span><Button tone="secondary" size="compact" disabled={currentPage<=1} onClick={()=>setPage(currentPage-1)}>Trước</Button><Button tone="secondary" size="compact" disabled={currentPage>=pages} onClick={()=>setPage(currentPage+1)}>Sau</Button></nav>}
 </section>
}
