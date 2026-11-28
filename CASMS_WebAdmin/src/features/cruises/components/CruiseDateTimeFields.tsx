import { type ReactNode } from 'react'
import { Button, Field } from '@/shared/ui'
import { validCruiseClock } from '../model/cruise-validation'
import styles from './Cruises.module.css'

export function CruiseDateTimeFields({ id, label, value, error, templateClock, minDate, maxDate, minClock, maxClock, onChange, onIncompleteChange, actions }: {
  id:string; label:string; value:string; error?:string; templateClock?:string; minDate?:string; maxDate?:string; minClock?:string; maxClock?:string;
  onChange:(value:string)=>void; onIncompleteChange?:(incomplete:boolean)=>void; actions?:ReactNode
}) {
  const hint=minClock&&maxClock?`Giờ khởi hành cho phép: ${minClock}–${maxClock} (giờ Việt Nam).`:undefined
  const suggestion=templateClock&&validCruiseClock(templateClock)?templateClock:undefined
  return <div className={styles.departureDateTime}>
    <Field htmlFor={id} label={`Ngày giờ ${label} (giờ Việt Nam) *`} hint={hint} error={error}>
      <input id={id} type="datetime-local" required step={1} value={value}
        min={minDate?`${minDate}T${minClock||'00:00'}`:undefined} max={maxDate?`${maxDate}T${maxClock||'23:59:59'}`:undefined}
        onChange={event=>{onIncompleteChange?.(event.currentTarget.validity.badInput);onChange(event.target.value)}}/>
    </Field>
    {actions}
    {suggestion&&value.split('T')[0]&&<Button tone="text" autoWidth onClick={()=>{onIncompleteChange?.(false);onChange(`${value.split('T')[0]}T${suggestion}`)}}>Dùng giờ lịch mẫu ({suggestion})</Button>}
  </div>
}
