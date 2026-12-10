import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react'
import { Button, Field } from '@/shared/ui'
import {
  combineWallDateTime,
  formatIsoDateInZone,
  formatVietnameseDate,
  parseDirectTime24Input,
  parseVietnameseDateInput,
  parseWallDateTime,
  SHIP_TIME_ZONE,
} from '@/shared/lib/journey-time'
import { Time24Field } from './Time24Field'
import styles from './DateTime24Field.module.css'

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'] as const

function isoParts(iso: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!m) return null
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) }
}

function buildIso(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function buildMonthGrid(year: number, month: number): Array<string | null> {
  const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay()
  // Monday-first offset: Sun(0) -> 6, Mon(1) -> 0, ...
  const offset = (firstDow + 6) % 7
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const cells: Array<string | null> = Array.from({ length: offset }, () => null)
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push(buildIso(year, month, d))
  }
  return cells
}

export type VietnameseDateFieldProps = {
  id: string
  name?: string
  label?: string
  ariaLabel?: string
  value?: string
  defaultValue?: string
  onChange?: (isoDate: string, rawText: string) => void
  onBlur?: () => void
  minDate?: string
  maxDate?: string
  disabled?: boolean
  readOnly?: boolean
  required?: boolean
  hint?: string
  error?: string
  placeholder?: string
}

/**
 * Locale-independent Vietnamese dd/MM/yyyy date input with an accessible
 * top-layer Vietnamese calendar popover. Emits canonical YYYY-MM-DD LocalDate strings.
 */
export function VietnameseDateField({
  id,
  name,
  label,
  ariaLabel,
  value,
  defaultValue = '',
  onChange,
  onBlur,
  minDate,
  maxDate,
  disabled = false,
  readOnly = false,
  required = false,
  hint,
  error,
  placeholder = 'dd/mm/yyyy',
}: VietnameseDateFieldProps) {
  const controlled = value !== undefined
  const [uncontrolledIso, setUncontrolledIso] = useState(defaultValue)
  const currentIso = controlled ? value : uncontrolledIso
  const [textOverride, setTextOverride] = useState<{ baseIso: string; text: string } | null>(null)
  const [touched, setTouched] = useState(false)
  const [open, setOpen] = useState(false)

  const [todayIso] = useState(() => formatIsoDateInZone(Date.now(), SHIP_TIME_ZONE))
  const initialAnchor = isoParts(currentIso) ?? isoParts(todayIso) ?? { year: 2026, month: 1, day: 1 }
  const [viewYear, setViewYear] = useState(initialAnchor.year)
  const [viewMonth, setViewMonth] = useState(initialAnchor.month)

  const wrapperRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const popoverId = useId()

  const displayText = textOverride && textOverride.baseIso === currentIso
    ? textOverride.text
    : formatVietnameseDate(currentIso)

  const parsedDisplay = parseVietnameseDateInput(displayText)
  let internalError: string | undefined
  if (touched) {
    if (required && parsedDisplay.empty) {
      internalError = 'Vui lòng nhập ngày theo định dạng dd/MM/yyyy.'
    } else if (!parsedDisplay.empty && !parsedDisplay.valid) {
      internalError = 'Ngày không hợp lệ. Vui lòng nhập theo định dạng dd/MM/yyyy.'
    } else if (parsedDisplay.valid && parsedDisplay.iso) {
      if (minDate && parsedDisplay.iso < minDate) {
        internalError = `Ngày không được trước ${formatVietnameseDate(minDate)}.`
      } else if (maxDate && parsedDisplay.iso > maxDate) {
        internalError = `Ngày không được sau ${formatVietnameseDate(maxDate)}.`
      }
    }
  }
  const resolvedError = error || internalError

  useLayoutEffect(() => {
    const picker = popoverRef.current
    if (!open || !picker || disabled || readOnly) return
    picker.showPopover()
    const position = () => {
      const anchor = triggerRef.current?.getBoundingClientRect()
      if (!anchor) return
      const margin = 12
      const gap = 6
      const { width, height } = picker.getBoundingClientRect()
      const below = anchor.bottom + gap
      const top = below + height <= window.innerHeight - margin
        ? below
        : Math.max(margin, anchor.top - gap - height)
      picker.style.left = `${Math.max(margin, Math.min(anchor.right - width, window.innerWidth - width - margin))}px`
      picker.style.top = `${top}px`
    }
    position()
    window.addEventListener('resize', position)
    document.addEventListener('scroll', position, true)
    return () => {
      window.removeEventListener('resize', position)
      document.removeEventListener('scroll', position, true)
      if (picker.matches(':popover-open')) picker.hidePopover()
    }
  }, [open, disabled, readOnly])

  useEffect(() => {
    if (!open) return
    function handlePointerDown(event: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [open])

  function commitIso(nextIso: string, formatted: string) {
    if (!controlled) setUncontrolledIso(nextIso)
    setTextOverride(null)
    onChange?.(nextIso, formatted)
  }

  function handleTextChange(raw: string) {
    const parsed = parseVietnameseDateInput(raw)
    if (parsed.empty) {
      setTextOverride({ baseIso: '', text: '' })
      if (!controlled) setUncontrolledIso('')
      onChange?.('', '')
      return
    }
    if (parsed.valid) {
      const outOfRange = Boolean((minDate && parsed.iso < minDate) || (maxDate && parsed.iso > maxDate))
      if (!outOfRange) {
        setTextOverride({ baseIso: parsed.iso, text: raw })
        if (!controlled) setUncontrolledIso(parsed.iso)
        onChange?.(parsed.iso, raw)
        return
      }
    }
    setTextOverride({ baseIso: currentIso, text: raw })
    onChange?.('', raw)
  }

  function handleInputBlur() {
    setTouched(true)
    const parsed = parseVietnameseDateInput(displayText)
    if (parsed.valid && !parsed.empty) {
      setTextOverride(null)
    }
    onBlur?.()
  }

  function openCalendar() {
    if (disabled || readOnly) return
    const anchor = isoParts(currentIso) ?? isoParts(todayIso) ?? { year: 2026, month: 1, day: 1 }
    setViewYear(anchor.year)
    setViewMonth(anchor.month)
    setOpen(true)
  }

  function closeCalendar(returnTo: 'trigger' | 'input' = 'trigger') {
    setOpen(false)
    requestAnimationFrame(() => {
      if (returnTo === 'input') inputRef.current?.focus()
      else triggerRef.current?.focus()
    })
  }

  function shiftMonth(delta: number) {
    const next = new Date(Date.UTC(viewYear, viewMonth - 1 + delta, 1))
    setViewYear(next.getUTCFullYear())
    setViewMonth(next.getUTCMonth() + 1)
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.altKey && event.key === 'ArrowDown') {
      event.preventDefault()
      openCalendar()
    } else if (event.key === 'Escape' && open) {
      event.preventDefault()
      closeCalendar('input')
    }
  }

  function handlePopoverKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closeCalendar('trigger')
    }
  }

  const cells = useMemo(() => buildMonthGrid(viewYear, viewMonth), [viewYear, viewMonth])
  const controlClass = [
    styles.dateControl,
    resolvedError ? styles.isInvalid : '',
    disabled ? styles.isDisabled : '',
    readOnly ? styles.isReadOnly : '',
  ].filter(Boolean).join(' ')

  const control = (
    <div ref={wrapperRef} className={styles.dateWrapper}>
      {name && <input type="hidden" name={name} value={currentIso} />}
      <div className={controlClass}>
        <input
          ref={inputRef}
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          maxLength={10}
          placeholder={placeholder}
          required={required}
          disabled={disabled}
          readOnly={readOnly}
          aria-label={ariaLabel ?? label ?? 'Ngày (dd/MM/yyyy)'}
          aria-invalid={Boolean(resolvedError)}
          value={displayText}
          onChange={event => handleTextChange(event.target.value)}
          onBlur={handleInputBlur}
          onKeyDown={handleInputKeyDown}
          className={styles.dateInput}
        />
        <button
          ref={triggerRef}
          type="button"
          className={styles.calendarButton}
          disabled={disabled || readOnly}
          aria-label="Chọn ngày trên lịch"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? popoverId : undefined}
          onClick={() => (open ? closeCalendar('trigger') : openCalendar())}
        >
          <Calendar size={16} aria-hidden="true" />
        </button>
      </div>

      <div
        ref={popoverRef}
        id={popoverId}
        popover="manual"
        role="dialog"
        aria-label="Lịch chọn ngày"
        className={styles.calendarPopover}
        onKeyDown={handlePopoverKeyDown}
      >
        <div className={styles.calendarHeader}>
          <button
            type="button"
            className={styles.calendarNavBtn}
            aria-label="Tháng trước"
            onClick={() => shiftMonth(-1)}
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <span className={styles.calendarMonthLabel}>
            Tháng {viewMonth}, {viewYear}
          </span>
          <button
            type="button"
            className={styles.calendarNavBtn}
            aria-label="Tháng sau"
            onClick={() => shiftMonth(1)}
          >
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>

        <div className={styles.weekdayRow} aria-hidden="true">
          {WEEKDAYS.map(day => (
            <span key={day} className={styles.weekdayCell}>{day}</span>
          ))}
        </div>

        <div className={styles.daysGrid} role="grid" aria-label={`Tháng ${viewMonth} năm ${viewYear}`}>
          {cells.map((iso, idx) => {
            if (!iso) return <span key={`empty-${idx}`} />
            const dayNum = Number(iso.slice(8, 10))
            const isDisabled = Boolean((minDate && iso < minDate) || (maxDate && iso > maxDate))
            const isSelected = iso === currentIso
            const isToday = iso === todayIso
            const formatted = formatVietnameseDate(iso)
            return (
              <button
                key={iso}
                type="button"
                disabled={isDisabled}
                aria-label={formatted}
                aria-pressed={isSelected}
                className={[
                  styles.dayCell,
                  isSelected ? styles.daySelected : '',
                  isToday ? styles.dayToday : '',
                ].filter(Boolean).join(' ')}
                onClick={() => {
                  setTouched(true)
                  commitIso(iso, formatted)
                  onBlur?.()
                  closeCalendar('input')
                }}
              >
                {dayNum}
              </button>
            )
          })}
        </div>

        <div className={styles.calendarFooter}>
          {!required && currentIso ? (
            <Button
              type="button"
              tone="text"
              size="compact"
              autoWidth
              onClick={() => {
                commitIso('', '')
                closeCalendar('input')
              }}
            >
              Xóa ngày
            </Button>
          ) : <span />}
          <Button
            type="button"
            tone="secondary"
            size="compact"
            autoWidth
            disabled={Boolean((minDate && todayIso < minDate) || (maxDate && todayIso > maxDate))}
            onClick={() => {
              const formatted = formatVietnameseDate(todayIso)
              setTouched(true)
              commitIso(todayIso, formatted)
              onBlur?.()
              closeCalendar('input')
            }}
          >
            Hôm nay
          </Button>
        </div>
      </div>
    </div>
  )

  if (!label) return control
  return (
    <Field htmlFor={id} label={label} hint={hint} error={resolvedError}>
      {control}
    </Field>
  )
}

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
 * Accessible locale-independent Vietnamese Date (dd/MM/yyyy) + 24-hour HH:mm composite input.
 * Reuses VietnameseDateField and Time24Field so dates and times never truncate or switch to en-US MM/dd/yyyy.
 * Emits YYYY-MM-DDTHH:mm wall-clock strings (preserving non-zero seconds when time is unchanged).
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
  const { date, time, seconds } = parseWallDateTime(current)
  const timeWithPrecision = seconds ? `${time}:${seconds}` : time
  const parsedTime = parseDirectTime24Input(timeWithPrecision)
  const timeInvalid = timeTouched && !parsedTime.empty && !parsedTime.valid
  const resolvedError = error ?? (timeInvalid ? 'Giờ không hợp lệ. Vui lòng nhập theo định dạng HH:mm.' : undefined)
  const displayLabel = label ?? ariaLabel ?? 'Ngày và giờ (24 giờ HH:mm)'
  const effectiveHint = hint !== undefined ? hint : (label ? 'Định dạng dd/MM/yyyy và giờ 24h (HH:mm)' : undefined)

  function emit(nextDate: string, nextTime: string, keepSeconds: boolean) {
    const parsed = parseDirectTime24Input(nextTime)
    const incomplete = (Boolean(nextDate) !== !parsed.empty)
      || (!parsed.empty && !parsed.valid)
    onIncompleteChange?.(incomplete)
    const combined = combineWallDateTime(
      nextDate,
      parsed.valid ? parsed.normalized : nextTime,
      keepSeconds && !parsed.hasSubMinutePrecision ? seconds : undefined,
    )
    if (!controlled) setUncontrolled(combined)
    onChange?.(combined)
  }

  const controls = (
    <div className={styles.dateTimeGroup}>
      {name && <input type="hidden" name={name} value={current} />}
      <VietnameseDateField
        id={`${id}-date`}
        minDate={minDate}
        maxDate={maxDate}
        required={required}
        disabled={disabled}
        readOnly={readOnly}
        ariaLabel={`${displayLabel} — ngày (dd/MM/yyyy)`}
        value={date}
        error={error}
        onChange={nextDate => emit(nextDate, timeWithPrecision, true)}
      />
      <Time24Field
        id={`${id}-time`}
        ariaLabel={`${displayLabel} — giờ 24 giờ (HH:mm)`}
        required={required}
        disabled={disabled}
        readOnly={readOnly}
        value={timeWithPrecision}
        error={resolvedError}
        onBlur={() => setTimeTouched(true)}
        onChange={nextTime => emit(date, nextTime, false)}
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
