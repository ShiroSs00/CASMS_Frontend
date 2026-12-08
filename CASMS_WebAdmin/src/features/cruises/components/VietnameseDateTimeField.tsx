import { useState } from 'react'
import { Field } from '@/shared/ui'
import {
  formatVnDatePart,
  formatVnTimePart,
  parseVnDateTimeToLocal,
} from '../model/finance-insurance-workflow'
import styles from './FinanceInsurance.module.css'

/**
 * Locale-independent Vietnamese Date (dd/MM/yyyy) + 24-hour Time (HH:mm or HH:mm:ss) input
 * for Asia/Ho_Chi_Minh (+07:00). Never renders mm/dd/yyyy or AM/PM under en-US or vi-VN locales.
 * Emits canonical wall-clock strings (YYYY-MM-DDTHH:mm[:ss[.fff]]) when valid, or '' when empty/incomplete.
 */
export function VietnameseDateTimeField({
  id,
  label,
  value,
  disabled = false,
  required = false,
  error,
  onChange,
}: {
  id: string
  label: string
  value: string
  disabled?: boolean
  required?: boolean
  error?: string
  onChange: (nextLocal: string) => void
}) {
  // Store local raw edits only while the user is mid-typing an incomplete/invalid date or time.
  const [rawPair, setRawPair] = useState<{ source: string; date: string; time: string } | null>(null)
  const dateText = rawPair?.source === value ? rawPair.date : formatVnDatePart(value)
  const timeText = rawPair?.source === value ? rawPair.time : formatVnTimePart(value)

  function handleChange(nextDate: string, nextTime: string) {
    const parsed = parseVnDateTimeToLocal(nextDate, nextTime)
    if (parsed !== null) {
      setRawPair(null)
      onChange(parsed)
    } else if (!nextDate.trim() && !nextTime.trim()) {
      setRawPair(null)
      onChange('')
    } else {
      // Keep what the user typed without losing focus; emit empty so validation catches incomplete date/time.
      setRawPair({ source: '', date: nextDate, time: nextTime })
      if (value !== '') onChange('')
    }
  }

  return (
    <Field
      htmlFor={`${id}-date`}
      label={label}
      hint="Định dạng dd/MM/yyyy và giờ 24h HH:mm (giờ Việt Nam +07:00)."
      error={error}
    >
      <div className={styles.vnDateTimeGrid}>
        <input
          id={`${id}-date`}
          type="text"
          inputMode="numeric"
          placeholder="dd/MM/yyyy"
          maxLength={10}
          required={required}
          disabled={disabled}
          aria-label={`${label} — ngày (dd/MM/yyyy)`}
          aria-invalid={Boolean(error)}
          value={dateText}
          onChange={e => handleChange(e.target.value, timeText)}
        />
        <input
          id={`${id}-time`}
          type="text"
          inputMode="numeric"
          placeholder="HH:mm"
          maxLength={12}
          required={required}
          disabled={disabled}
          aria-label={`${label} — giờ 24h (HH:mm)`}
          aria-invalid={Boolean(error)}
          value={timeText}
          onChange={e => handleChange(dateText, e.target.value)}
        />
      </div>
    </Field>
  )
}
