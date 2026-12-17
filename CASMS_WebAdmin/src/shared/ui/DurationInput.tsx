import { useId } from 'react'
import {
  formatDurationHmVi,
  hoursAndMinutesToMinutes,
  minutesToHoursAndMinutes,
} from '@/shared/lib/smart-data-entry'

/**
 * Human-readable duration input (giờ + phút) backed by exact integer minutes for Backend DTOs (SC-FE02B).
 */
export function DurationInput({
  label,
  valueMinutes,
  onChangeMinutes,
  disabled = false,
  hint,
}: {
  label: string
  valueMinutes: number
  onChangeMinutes: (nextMinutes: number) => void
  disabled?: boolean
  hint?: string
}) {
  const baseId = useId()
  const { hours, minutes } = minutesToHoursAndMinutes(valueMinutes)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--navy, #0b2a4a)' }}>{label}</span>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <label htmlFor={`${baseId}-h`} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.8125rem' }}>
          <input
            id={`${baseId}-h`}
            type="number"
            min={0}
            max={240}
            value={hours}
            disabled={disabled}
            onChange={e => onChangeMinutes(hoursAndMinutesToMinutes(Number(e.target.value) || 0, minutes))}
            style={{ width: 68 }}
          />
          <span>giờ</span>
        </label>
        <label htmlFor={`${baseId}-m`} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.8125rem' }}>
          <input
            id={`${baseId}-m`}
            type="number"
            min={0}
            max={59}
            value={minutes}
            disabled={disabled}
            onChange={e => onChangeMinutes(hoursAndMinutesToMinutes(hours, Number(e.target.value) || 0))}
            style={{ width: 68 }}
          />
          <span>phút</span>
        </label>
        <span style={{ fontSize: '0.78rem', color: 'var(--muted, #506777)' }}>
          = <strong>{formatDurationHmVi(valueMinutes)}</strong> ({Math.max(0, Math.round(valueMinutes))} phút)
        </span>
      </div>
      {hint && <span style={{ fontSize: '0.75rem', color: 'var(--muted, #506777)' }}>{hint}</span>}
    </div>
  )
}
