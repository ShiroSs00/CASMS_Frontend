import { Button, Loading, Notice } from '@/shared/ui'
import { useId, useState } from 'react'
import { useSources } from '../hooks'
import styles from '../Planning.module.css'

export function CatalogChoices({catalog,values,onChange}:{catalog:ReturnType<typeof useSources>;values:string[];onChange:(values:string[])=>void}){
  const [search,setSearch]=useState('')
  const searchId=useId()
  if(catalog.loading)return <Loading label="Đang tải danh mục…"/>
  if(catalog.error)return <Notice title="Chưa tải được danh mục" tone="error">{catalog.error}<Button type="button" tone="secondary" onClick={catalog.retry}>Thử lại</Button></Notice>
  const known=new Set(catalog.data.map(item=>item.id))
  const options=[...catalog.data,...values.filter(value=>!known.has(value)).map(id=>({id,label:`${id} · Đã lưu`}))]
  const matches=options.filter(option=>`${option.label} ${option.id}`.toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi')))
  return <div className={styles.catalogChoices}>
    {options.length>8&&<><label htmlFor={searchId}>Tìm quốc gia · Đã chọn {values.length}</label><input id={searchId} type="search" value={search} placeholder="Tên hoặc mã quốc gia…" onChange={event=>setSearch(event.target.value)}/></>}
    <div className={styles.checks}>{matches.map(option=><label key={option.id}><input type="checkbox" checked={values.includes(option.id)} onChange={()=>onChange(values.includes(option.id)?values.filter(id=>id!==option.id):[...values,option.id])}/>{option.label}</label>)}</div>
    {search&&!matches.length&&<p role="status">Không tìm thấy quốc gia phù hợp.</p>}
    {!options.length&&<span>Danh mục hiện chưa có lựa chọn.</span>}
  </div>
}
