import { useState, type InputHTMLAttributes } from 'react'
import { autoFormatVnDate, isoDateToVnDisplay, parseVnDisplayToIso } from '../lib/clean-core-date-input'

/**
 * Locale-independent dd/MM/yyyy date input (R2-03).
 * Always renders dd/MM/yyyy in both vi-VN and en-US browsers while emitting canonical YYYY-MM-DD to state/API.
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

  if (syncedValue !== value) {
    setSyncedValue(value)
    const converted = isoDateToVnDisplay(value)
    if (converted || value === '') {
      setText(converted)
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
        const formatted = autoFormatVnDate(e.target.value)
        setText(formatted)
        if (!formatted) {
          onChangeIso('')
          return
        }
        if (formatted.length === 10) {
          const iso = parseVnDisplayToIso(formatted)
          onChangeIso(iso ?? `INVALID:${formatted}`)
        } else {
          onChangeIso(`PARTIAL:${formatted}`)
        }
      }}
    />
  )
}
