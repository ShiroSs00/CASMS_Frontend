import { useId } from 'react'
import { Button, Field, FormSection, Icon } from '@/shared/ui'
import { Time24Field } from '@/shared/components/Time24Field'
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
    <FormSection title="Khung giờ vận hành chuẩn (24 giờ)" columns={1}>
      <Field
        htmlFor={id}
        label="Chính sách giờ vận hành"
        hint="Khung giờ vận hành tách biệt với khung đặt chỗ (Reservation Slot) và không yêu cầu vị trí vật lý."
        error={error}
      >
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
          <option value="windows">Theo khung giờ 24h (HH:mm)</option>
        </select>
      </Field>

      {mode === 'windows' && value && value.length > 0 && (
        <div className={styles.operatingWindowList}>
          <div className={styles.operatingWindowHeader} aria-hidden="true">
            <span>Bắt đầu (HH:mm)</span>
            <span>Kết thúc (HH:mm)</span>
            <span />
          </div>
          {value.map((row, index) => {
            const overnight = isOvernightWindow(row)
            const singleRow = value.length <= 1
            return (
              <div className={styles.operatingWindow} key={index}>
                <Time24Field
                  id={`${id}-start-${index}`}
                  ariaLabel={`Bắt đầu khung giờ ${index + 1} (HH:mm)`}
                  value={row.startsAt}
                  onChange={next => onChange(value.map((item, i) => (i === index ? { ...item, startsAt: next } : item)))}
                />
                <Time24Field
                  id={`${id}-end-${index}`}
                  ariaLabel={`Kết thúc khung giờ ${index + 1} (HH:mm)`}
                  value={row.endsAt}
                  onChange={next => onChange(value.map((item, i) => (i === index ? { ...item, endsAt: next } : item)))}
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
          <p className={styles.operatingWindowHint}>
            Nhập giờ 24h (00:00–23:59). Giờ kết thúc nhỏ hơn giờ bắt đầu được tính qua đêm.
          </p>
        </div>
      )}
    </FormSection>
  )
}
