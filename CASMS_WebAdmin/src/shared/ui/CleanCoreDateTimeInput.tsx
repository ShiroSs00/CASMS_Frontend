import { useState, type InputHTMLAttributes } from 'react'
import {
  autoFormatVnDateTime,
  isIncompleteOrInvalidDateSentinel,
  localDateTimeToVnDisplay,
  parseVnDateTimeDisplayToLocal,
} from '../lib/clean-core-date-input'
import { useFieldContext } from './field-context'

/**
 * Locale-independent Vietnamese 24h datetime input (dd/MM/yyyy HH:mm).
 * Eliminates browser en-US mm/dd/yyyy AM/PM drift on native <input type="datetime-local">
 * while emitting canonical YYYY-MM-DDTHH:mm (or '' when cleared/incomplete).
 */
export function CleanCoreDateTimeInput({
  value,
  onChangeLocal,
  placeholder = 'dd/MM/yyyy HH:mm',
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
  onChangeLocal: (nextLocal: string) => void
  /** When true, emits PARTIAL:/INVALID: sentinels for explicit validation instead of '' on incomplete/malformed input. */
  emitSentinels?: boolean
}) {
  const field = useFieldContext()
  const [text, setText] = useState(() => localDateTimeToVnDisplay(value))
  const [syncedValue, setSyncedValue] = useState(value)
  const [lastEmittedKind, setLastEmittedKind] = useState<'local' | 'empty' | 'partial'>(value ? 'local' : 'empty')
  const [localInvalid, setLocalInvalid] = useState(false)

  if (syncedValue !== value) {
    setSyncedValue(value)
    if (isIncompleteOrInvalidDateSentinel(value) || (value === '' && lastEmittedKind === 'partial')) {
      // Preserve in-progress typing until user completes dd/MM/yyyy HH:mm
    } else {
      const converted = localDateTimeToVnDisplay(value)
      if (converted || value === '') {
        setText(converted)
        setLocalInvalid(false)
        setLastEmittedKind(value === '' ? 'empty' : 'local')
      }
    }
  }

  return (
    <input
      {...props}
      id={id ?? field?.htmlFor}
      type="text"
      inputMode="numeric"
      maxLength={16}
      placeholder={placeholder}
      required={required}
      aria-invalid={ariaInvalid ?? (field?.invalid || localInvalid ? true : undefined)}
      aria-errormessage={ariaErrorMessage ?? (field?.invalid ? field.errorId : undefined)}
      aria-describedby={ariaDescribedBy ?? field?.describedBy}
      aria-required={ariaRequired ?? (required || field?.required || undefined)}
      value={text}
      onBlur={e => {
        if (text.length > 0 && text.length < 16) {
          setLocalInvalid(true)
        }
        onBlur?.(e)
      }}
      onChange={e => {
        const rawInput = e.target.value.trim()
        const isoPaste = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::\d{2})?$/.exec(rawInput)
        const formatted = isoPaste
          ? `${isoPaste[3]}/${isoPaste[2]}/${isoPaste[1]} ${isoPaste[4]}:${isoPaste[5]}`
          : autoFormatVnDateTime(e.target.value)
        setText(formatted)
        if (!formatted) {
          setLocalInvalid(false)
          setLastEmittedKind('empty')
          onChangeLocal('')
          return
        }
        if (formatted.length === 16) {
          const localVal = parseVnDateTimeDisplayToLocal(formatted)
          if (localVal) {
            setLocalInvalid(false)
            setLastEmittedKind('local')
            onChangeLocal(localVal)
          } else {
            setLocalInvalid(true)
            setLastEmittedKind('partial')
            onChangeLocal(emitSentinels ? `INVALID:${formatted}` : '')
          }
        } else {
          setLocalInvalid(false)
          setLastEmittedKind('partial')
          onChangeLocal(emitSentinels ? `PARTIAL:${formatted}` : '')
        }
      }}
    />
  )
}

CleanCoreDateTimeInput.acceptsFieldAria = true
