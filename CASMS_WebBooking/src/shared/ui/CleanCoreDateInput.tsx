import { useState, type InputHTMLAttributes } from 'react'
import { autoFormatVnDate, isoDateToVnDisplay, parseVnDisplayToIso } from '../lib/clean-core-date-input'

/**
 * Locale-independent dd/MM/yyyy date input (R2-03 + UX-P04-1).
 * Always renders dd/MM/yyyy in both vi-VN and en-US browsers while emitting canonical YYYY-MM-DD to state/API.
 * Preserves in-progress typing when parent normalizes PARTIAL:/INVALID: sentinels to '', and accepts Field ARIA props.
 */
export function CleanCoreDateInput({
  value,
  onChangeIso,
  placeholder = 'dd/MM/yyyy',
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> & {
  value: string
  onChangeIso: (nextIsoOrRaw: string) => void
}) {
  const [text, setText] = useState(() => isoDateToVnDisplay(value))
  const [syncedValue, setSyncedValue] = useState(value)
  const [lastEmittedKind, setLastEmittedKind] = useState<'iso' | 'empty' | 'partial'>(value ? 'iso' : 'empty')

  if (syncedValue !== value) {
    setSyncedValue(value)
    if (value === '' && lastEmittedKind === 'partial') {
      // Parent normalized a PARTIAL:/INVALID: emission to '' during Backspace/typing — preserve user's in-progress text
    } else {
      const converted = isoDateToVnDisplay(value)
      if (converted || value === '') {
        setText(converted)
        setLastEmittedKind(value === '' ? 'empty' : 'iso')
      }
    }
  }

  return (
    <input
      {...props}
      type="text"
      inputMode="numeric"
      maxLength={10}
      placeholder={placeholder}
      value={text}
      onChange={e => {
        const rawInput = e.target.value.trim()
        const isoPaste = /^(\d{4})-(\d{2})-(\d{2})$/.exec(rawInput)
        const formatted = isoPaste
          ? `${isoPaste[3]}/${isoPaste[2]}/${isoPaste[1]}`
          : autoFormatVnDate(e.target.value)
        setText(formatted)
        if (!formatted) {
          setLastEmittedKind('empty')
          onChangeIso('')
          return
        }
        if (formatted.length === 10) {
          const iso = parseVnDisplayToIso(formatted)
          if (iso) {
            setLastEmittedKind('iso')
            onChangeIso(iso)
          } else {
            setLastEmittedKind('partial')
            onChangeIso(`INVALID:${formatted}`)
          }
        } else {
          setLastEmittedKind('partial')
          onChangeIso(`PARTIAL:${formatted}`)
        }
      }}
    />
  )
}

CleanCoreDateInput.acceptsFieldAria = true
