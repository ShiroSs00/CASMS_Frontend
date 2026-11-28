import { useId } from 'react'
import { Button, Field, FormSection, Icon } from '@/shared/ui'
import { serviceHoursLabel, type ServiceOperatingPeriod, type ServiceOperatingWindow } from '../model/service-hours'
import styles from './Catalog.module.css'

export function ServiceHoursEditor({ value, periods, onChange, error }: { value:ServiceOperatingWindow[] | null; periods?:ServiceOperatingPeriod[] | null; onChange:(value:ServiceOperatingWindow[] | null)=>void; error?:string }) {
  const id=useId()
  return <FormSection title="Giờ hoạt động" columns={1}>
    <Field htmlFor={id} label="Phạm vi giờ phục vụ" error={error} hint="Khung giờ lặp hằng ngày theo múi giờ áp dụng; giờ kết thúc nhỏ hơn giờ bắt đầu được tính qua nửa đêm.">
      <select id={id} name="operatingWindows" value={value===null?'legacy':value.length?'windows':'unrestricted'} onChange={event=>onChange(event.target.value==='legacy'?null:event.target.value==='unrestricted'?[]:[{startsAt:'',endsAt:''}])}>
        <option value="legacy">Giữ cấu hình đã có{value===null?` · ${serviceHoursLabel(null,periods)}`:''}</option>
        <option value="unrestricted">Không giới hạn giờ (24/7)</option>
        <option value="windows">Theo khung giờ cố định</option>
      </select>
    </Field>
    {value && value.length > 0 && <div className={styles.operatingWindowList}>
      {value.map((row,index)=>{
        const overnight = Boolean(row.startsAt && row.endsAt && row.endsAt < row.startsAt)
        return <div className={styles.operatingWindow} key={index}>
          <Field htmlFor={`${id}-start-${index}`} label={`Khung ${index+1} · Bắt đầu`}><input id={`${id}-start-${index}`} type="time" step="any" value={row.startsAt} onChange={event=>onChange(value.map((item,i)=>i===index?{...item,startsAt:event.target.value}:item))}/></Field>
          <Field htmlFor={`${id}-end-${index}`} label={`Kết thúc${overnight ? ' (qua đêm)' : ''}`}><input id={`${id}-end-${index}`} type="time" step="any" value={row.endsAt} onChange={event=>onChange(value.map((item,i)=>i===index?{...item,endsAt:event.target.value}:item))}/></Field>
          <Button tone="text" size="compact" autoWidth aria-label={`Gỡ khung giờ ${index+1}`} onClick={()=>onChange(value.filter((_,i)=>i!==index))}><Icon name="trash" size={16}/><span>Gỡ</span></Button>
        </div>
      })}
      <div><Button tone="secondary" size="compact" autoWidth onClick={()=>onChange([...value,{startsAt:'',endsAt:''}])}><Icon name="plus" size={16}/><span>Thêm khung giờ</span></Button></div>
    </div>}
  </FormSection>
}
