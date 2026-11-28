import { useId } from 'react'
import { Button, Field, FormSection, Icon } from '@/shared/ui'
import {
  isOvernightWindow,
  isServiceHoursRestricted,
  serviceHoursLabel,
  type ServiceOperatingPeriod,
  type ServiceOperatingWindow,
} from '../model/service-hours'
import styles from './Catalog.module.css'

type HoursMode = 'existing' | 'unrestricted' | 'windows'

export function ServiceHoursEditor({
  value,
  periods,
  allowKeepExisting = false,
  onChange,
  error,
}: {
  value: ServiceOperatingWindow[] | null
  periods?: ServiceOperatingPeriod[] | null
  allowKeepExisting?: boolean
  onChange: (value: ServiceOperatingWindow[] | null) => void
  error?: string
}) {
  const id = useId()
  const hasRestrictedExisting = Boolean(allowKeepExisting && isServiceHoursRestricted(null, periods))
  const mode: HoursMode = value === null
    ? (hasRestrictedExisting ? 'existing' : 'unrestricted')
    : value.length > 0
      ? 'windows'
      : 'unrestricted'

  function handleModeChange(next: HoursMode) {
    if (next === 'existing' && hasRestrictedExisting) {
      onChange(null)
      return
    }
    if (next === 'windows') {
      onChange(value && value.length > 0 ? value : [{ startsAt: '', endsAt: '' }])
      return
    }
    onChange([])
  }

  return (
    <FormSection title="Giờ hoạt động" columns={1}>
      <Field htmlFor={id} label="Giờ hoạt động" error={error}>
        <select
          id={id}
          name="operatingWindows"
          value={mode}
          onChange={event => handleModeChange(event.target.value as HoursMode)}
        >
          {hasRestrictedExisting && (
            <option value="existing">{`Giữ cấu hình hiện tại · ${serviceHoursLabel(null, periods)}`}</option>
          )}
          <option value="unrestricted">Không giới hạn</option>
          <option value="windows">Theo khung giờ</option>
        </select>
      </Field>

      {mode === 'windows' && value && value.length > 0 && (
        <div className={styles.operatingWindowList}>
          <div className={styles.operatingWindowHeader} aria-hidden="true">
            <span>Bắt đầu</span>
            <span>Kết thúc</span>
            <span />
          </div>
          {value.map((row, index) => {
            const overnight = isOvernightWindow(row)
            const singleRow = value.length <= 1
            return (
              <div className={styles.operatingWindow} key={index}>
                <input
                  id={`${id}-start-${index}`}
                  type="time"
                  step="any"
                  aria-label={`Bắt đầu khung giờ ${index + 1}`}
                  value={row.startsAt}
                  onChange={event => onChange(value.map((item, i) => (i === index ? { ...item, startsAt: event.target.value } : item)))}
                />
                <input
                  id={`${id}-end-${index}`}
                  type="time"
                  step="any"
                  aria-label={`Kết thúc khung giờ ${index + 1}`}
                  value={row.endsAt}
                  onChange={event => onChange(value.map((item, i) => (i === index ? { ...item, endsAt: event.target.value } : item)))}
                />
                <div className={styles.operatingWindowEndActions}>
                  {overnight && <span className={styles.overnightTag}>Qua đêm</span>}
                  <Button
                    type="button"
                    tone="text"
                    size="compact"
                    autoWidth
                    disabled={singleRow}
                    title={singleRow ? 'Cần giữ ít nhất 1 khung giờ. Chọn Không giới hạn nếu không áp dụng khung giờ.' : `Xóa khung giờ ${index + 1}`}
                    aria-label={`Xóa khung giờ ${index + 1}`}
                    onClick={() => {
                      if (value.length > 1) onChange(value.filter((_, i) => i !== index))
                    }}
                  >
                    <Icon name="trash" size={16} />
                  </Button>
                </div>
              </div>
            )
          })}
          <div>
            <Button
              type="button"
              tone="secondary"
              size="compact"
              autoWidth
              onClick={() => onChange([...value, { startsAt: '', endsAt: '' }])}
            >
              <Icon name="plus" size={16} />
              <span>Thêm khung giờ</span>
            </Button>
          </div>
          <p className={styles.operatingWindowHint}>Giờ kết thúc nhỏ hơn giờ bắt đầu được tính qua đêm.</p>
        </div>
      )}
    </FormSection>
  )
}
