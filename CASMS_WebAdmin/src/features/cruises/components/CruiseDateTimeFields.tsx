import { type ReactNode } from 'react'
import { Button } from '@/shared/ui'
import { DateTime24Field } from '@/shared/components/DateTime24Field'
import { validCruiseClock } from '../model/cruise-validation'
import styles from './Cruises.module.css'

export function CruiseDateTimeFields({ id, label, value, error, templateClock, minDate, maxDate, minClock, maxClock, onChange, onIncompleteChange, actions }: {
  id:string; label:string; value:string; error?:string; templateClock?:string; minDate?:string; maxDate?:string; minClock?:string; maxClock?:string;
  onChange:(value:string)=>void; onIncompleteChange?:(incomplete:boolean)=>void; actions?:ReactNode
}) {
  const hint = minClock && maxClock
    ? `Giờ khởi hành cho phép: ${minClock.slice(0, 5)}–${maxClock.slice(0, 5)} (24 giờ HH:mm, giờ Việt Nam).`
    : 'Định dạng 24 giờ HH:mm (giờ Việt Nam).'
  const suggestion = templateClock && validCruiseClock(templateClock) ? templateClock.slice(0, 5) : undefined
  return (
    <div className={styles.departureDateTime}>
      <DateTime24Field
        id={id}
        label={`Ngày giờ ${label} (giờ Việt Nam) *`}
        value={value}
        minDate={minDate}
        maxDate={maxDate}
        required
        hint={hint}
        error={error}
        onIncompleteChange={onIncompleteChange}
        onChange={onChange}
      />
      {actions}
      {suggestion && value.split('T')[0] && (
        <Button
          tone="text"
          autoWidth
          onClick={() => {
            onIncompleteChange?.(false)
            onChange(`${value.split('T')[0]}T${suggestion}`)
          }}
        >
          Dùng giờ lịch mẫu ({suggestion})
        </Button>
      )}
    </div>
  )
}
