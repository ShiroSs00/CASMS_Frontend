import { useState } from 'react'
import { Field } from '@/shared/ui'
import { combineWallDateTime, parseDirectTime24Input, parseWallDateTime } from '@/shared/lib/journey-time'
import { Time24Field } from './Time24Field'

export type DateTime24FieldProps = {
  id: string
  name?: string
  label?: string
  ariaLabel?: string
  value?: string
  defaultValue?: string
  onChange?: (value: string) => void
  onIncompleteChange?: (incomplete: boolean) => void
  minDate?: string
  maxDate?: string
  disabled?: boolean
  readOnly?: boolean
  required?: boolean
  hint?: string
  error?: string
}

/**
 * Accessible wall-clock Date + 24-hour HH:mm composite input.
 * Reuses Time24Field for consistent direct input, clock popover, validation, and focus/error states.
 * Emits YYYY-MM-DDTHH:mm wall-clock strings preserving exact IANA timezone semantics.
 */
export function DateTime24Field({
  id,
  name,
  label,
  ariaLabel,
  value,
  defaultValue = '',
  onChange,
  onIncompleteChange,
  minDate,
  maxDate,
  disabled = false,
  readOnly = false,
  required = false,
  hint,
  error,
}: DateTime24FieldProps) {
  const [uncontrolled, setUncontrolled] = useState(defaultValue)
  const [timeTouched, setTimeTouched] = useState(false)
  const controlled = value !== undefined
  const current = controlled ? value : uncontrolled
  const { date, time } = parseWallDateTime(current)
  const parsedTime = parseDirectTime24Input(time)
  const timeInvalid = timeTouched && !parsedTime.empty && !parsedTime.valid
  const resolvedError = error ?? (timeInvalid ? 'Giờ không hợp lệ. Vui lòng nhập theo định dạng HH:mm.' : undefined)
  const displayLabel = label ?? ariaLabel ?? 'Ngày và giờ (24 giờ HH:mm)'
  const effectiveHint = hint !== undefined ? hint : (label ? 'Chọn ngày và nhập giờ theo định dạng 24 giờ' : undefined)

  function emit(nextDate: string, nextTime: string) {
    const parsed = parseDirectTime24Input(nextTime)
    const incomplete = (Boolean(nextDate) !== !parsed.empty)
      || (!parsed.empty && !parsed.valid)
    onIncompleteChange?.(incomplete)
    const combined = combineWallDateTime(nextDate, parsed.valid ? parsed.normalized : nextTime)
    if (!controlled) setUncontrolled(combined)
    onChange?.(combined)
  }

  const controls = (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.35fr) minmax(0, 1fr)', gap: '8px', alignItems: 'start' }}>
      {name && <input type="hidden" name={name} value={current} />}
      <input
        id={`${id}-date`}
        type="date"
        min={minDate}
        max={maxDate}
        required={required}
        disabled={disabled}
        readOnly={readOnly}
        aria-label={`${displayLabel} — ngày`}
        aria-invalid={Boolean(resolvedError)}
        value={date}
        onChange={event => emit(event.target.value, time)}
      />
      <Time24Field
        id={`${id}-time`}
        ariaLabel={`${displayLabel} — giờ 24 giờ (HH:mm)`}
        required={required}
        disabled={disabled}
        readOnly={readOnly}
        value={time}
        error={resolvedError}
        onBlur={() => setTimeTouched(true)}
        onChange={nextTime => emit(date, nextTime)}
      />
    </div>
  )

  if (!label) return controls
  return (
    <Field htmlFor={`${id}-date`} label={label} hint={effectiveHint} error={resolvedError}>
      {controls}
    </Field>
  )
}
