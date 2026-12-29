import { useState, type InputHTMLAttributes } from 'react'
import {
  autoFormatVnDate,
  isIncompleteOrInvalidDateSentinel,
  isoDateToVnDisplay,
  parseVnDisplayToIso,
} from '../lib/clean-core-date-input'
import { useFieldContext } from './field-context'

/**
 * Locale-independent dd/MM/yyyy date input synchronized with WebBooking.
 * Always displays dd/MM/yyyy in both vi-VN and en-US browsers while emitting canonical YYYY-MM-DD (or '' when cleared).
 */
export function CleanCoreDateInput({
  value,
  onChangeIso,
  placeholder = 'dd/MM/yyyy',
  emitSentinels = false,
  id,
  'aria-describedby': ariaDescribedBy,
  'aria-errormessage': ariaErrorMessage,
  'aria-invalid': ariaInvalid,
  'aria-required': ariaRequired,
  required,
  onBlur,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> & {
  value: string
  onChangeIso: (nextIsoOrRaw: string) => void
  /** When true, emits PARTIAL:/INVALID: sentinels for explicit validation; otherwise emits '' until valid dd/MM/yyyy is completed. */
  emitSentinels?: boolean
}) {
  const field = useFieldContext()
  const [text, setText] = useState(() => isoDateToVnDisplay(value))
  const [syncedValue, setSyncedValue] = useState(value)
  const [lastEmittedKind, setLastEmittedKind] = useState<'iso' | 'empty' | 'partial'>(value ? 'iso' : 'empty')
  const [localInvalid, setLocalInvalid] = useState(false)

  if (syncedValue !== value) {
    setSyncedValue(value)
    if (isIncompleteOrInvalidDateSentinel(value) || (value === '' && lastEmittedKind === 'partial')) {
      // Preserve in-progress typing when parent keeps sentinel or '' until a complete valid date is entered
    } else {
      const converted = isoDateToVnDisplay(value)
      if (converted || value === '') {
        setText(converted)
        setLocalInvalid(false)
        setLastEmittedKind(value === '' ? 'empty' : 'iso')
      }
    }
  }

  return (
    <input
      {...props}
      id={id ?? field?.htmlFor}
      type="text"
      inputMode="numeric"
      maxLength={10}
      placeholder={placeholder}
      required={required}
      aria-invalid={ariaInvalid ?? (field?.invalid || localInvalid ? true : undefined)}
      aria-errormessage={ariaErrorMessage ?? (field?.invalid ? field.errorId : undefined)}
      aria-describedby={ariaDescribedBy ?? field?.describedBy}
      aria-required={ariaRequired ?? (required || field?.required || undefined)}
      value={text}
      onBlur={e => {
        if (text.length > 0 && text.length < 10) {
          setLocalInvalid(true)
        }
        onBlur?.(e)
      }}
      onChange={e => {
        const rawInput = e.target.value.trim()
        const isoPaste = /^(\d{4})-(\d{2})-(\d{2})$/.exec(rawInput)
        const formatted = isoPaste
          ? `${isoPaste[3]}/${isoPaste[2]}/${isoPaste[1]}`
          : autoFormatVnDate(e.target.value)
        setText(formatted)
        if (!formatted) {
          setLocalInvalid(false)
          setLastEmittedKind('empty')
          onChangeIso('')
          return
        }
        if (formatted.length === 10) {
          const iso = parseVnDisplayToIso(formatted)
          if (iso) {
            setLocalInvalid(false)
            setLastEmittedKind('iso')
            onChangeIso(iso)
          } else {
            setLocalInvalid(true)
            setLastEmittedKind('partial')
            onChangeIso(emitSentinels ? `INVALID:${formatted}` : '')
          }
        } else {
          setLocalInvalid(false)
          setLastEmittedKind('partial')
          onChangeIso(emitSentinels ? `PARTIAL:${formatted}` : '')
        }
      }}
    />
  )
}

CleanCoreDateInput.acceptsFieldAria = true
