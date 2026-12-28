import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react'
import { Button, Field, useFieldContext } from '@/shared/ui'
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

function shiftIsoDays(iso: string, deltaDays: number): string {
  const parts = isoParts(iso)
  if (!parts) return iso
  const next = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + deltaDays))
  return buildIso(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate())
}

function shiftIsoMonths(iso: string, deltaMonths: number): string {
  const parts = isoParts(iso)
  if (!parts) return iso
  const targetFirst = new Date(Date.UTC(parts.year, parts.month - 1 + deltaMonths, 1))
  const year = targetFirst.getUTCFullYear()
  const month = targetFirst.getUTCMonth() + 1
  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return buildIso(year, month, Math.min(parts.day, maxDay))
}

function startOfIsoWeek(iso: string): string {
  const parts = isoParts(iso)
  if (!parts) return iso
  const dow = new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay()
  const mondayOffset = (dow + 6) % 7
  return shiftIsoDays(iso, -mondayOffset)
}

function clampIsoDate(iso: string, minDate?: string, maxDate?: string): string {
  if (minDate && iso < minDate) return minDate
  if (maxDate && iso > maxDate) return maxDate
  return iso
}

function cleanLabelText(label: string): string {
  return label.replace(/\s*\*\s*$/, '').trim()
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
  ariaDescribedBy?: string
  ariaErrorMessage?: string
  value?: string
  defaultValue?: string
  onChange?: (isoDate: string, rawText: string) => void
  onDraftChange?: (rawText: string) => void
  onIncompleteChange?: (incomplete: boolean) => void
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
 * top-layer Vietnamese calendar popover. Emits canonical YYYY-MM-DD LocalDate strings
 * only when valid or explicitly cleared; preserves partial/invalid raw drafts locally.
 */
export function VietnameseDateField({
  id,
  name,
  label,
  ariaLabel,
  ariaDescribedBy,
  ariaErrorMessage,
  value,
  defaultValue = '',
  onChange,
  onDraftChange,
  onIncompleteChange,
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
  const currentIso = controlled ? (value ?? '') : uncontrolledIso
  const [draft, setDraft] = useState<{ baseIso: string; text: string } | null>(null)
  const [touched, setTouched] = useState(false)
  const [open, setOpen] = useState(false)

  const [todayIso] = useState(() => formatIsoDateInZone(Date.now(), SHIP_TIME_ZONE))
  const initialAnchor = isoParts(currentIso) ?? isoParts(todayIso) ?? { year: 2026, month: 1, day: 1 }
  const [viewYear, setViewYear] = useState(initialAnchor.year)
  const [viewMonth, setViewMonth] = useState(initialAnchor.month)
  const [focusedIso, setFocusedIso] = useState(() => clampIsoDate(currentIso || todayIso, minDate, maxDate))

  const wrapperRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const dayButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const openedFromRef = useRef<'input' | 'trigger'>('trigger')
  const popoverId = useId()
  const fieldCtx = useFieldContext()

  const displayText = draft && draft.baseIso === currentIso
    ? draft.text
    : formatVietnameseDate(currentIso)

  const parsedDisplay = parseVietnameseDateInput(displayText)
  const isOutOfRange = parsedDisplay.valid && !parsedDisplay.empty && Boolean(
    (minDate && parsedDisplay.iso < minDate) || (maxDate && parsedDisplay.iso > maxDate),
  )
  const isIncomplete = (!parsedDisplay.empty && !parsedDisplay.valid) || isOutOfRange

  const validationMessage = (() => {
    if (required && parsedDisplay.empty) {
      return 'Vui lòng nhập ngày theo định dạng dd/MM/yyyy.'
    }
    if (!parsedDisplay.empty && !parsedDisplay.valid) {
      return 'Ngày không hợp lệ. Vui lòng nhập theo định dạng dd/MM/yyyy.'
    }
    if (parsedDisplay.valid && parsedDisplay.iso) {
      if (minDate && parsedDisplay.iso < minDate) {
        return `Ngày không được trước ${formatVietnameseDate(minDate)}.`
      }
      if (maxDate && parsedDisplay.iso > maxDate) {
        return `Ngày không được sau ${formatVietnameseDate(maxDate)}.`
      }
    }
    return undefined
  })()

  const internalError = touched ? validationMessage : undefined
  const resolvedError = error || internalError
  const inheritedDescribedBy = !label && ariaDescribedBy === undefined ? fieldCtx?.describedBy : undefined
  const mergedDescribedBy = (ariaDescribedBy ?? inheritedDescribedBy) || undefined
  const resolvedErrorMessageId = ariaErrorMessage ?? (!label && resolvedError ? fieldCtx?.errorId : undefined)
  const isRequired = required || (!label && Boolean(fieldCtx?.required))

  // Sync native constraint validation so forms without noValidate block stale submissions.
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.setCustomValidity(isIncomplete ? (validationMessage ?? 'Ngày không hợp lệ.') : '')
  }, [isIncomplete, validationMessage])

  // Prevent stale canonical submission in <form noValidate> consumers that do not wire onIncompleteChange.
  useEffect(() => {
    if (!isIncomplete || onIncompleteChange) return
    const form = inputRef.current?.form
    if (!form) return
    const handleCaptureSubmit = (event: SubmitEvent) => {
      event.preventDefault()
      event.stopImmediatePropagation()
      setTouched(true)
      inputRef.current?.focus()
    }
    form.addEventListener('submit', handleCaptureSubmit, { capture: true })
    return () => form.removeEventListener('submit', handleCaptureSubmit, { capture: true })
  }, [isIncomplete, onIncompleteChange])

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
    setDraft(null)
    onDraftChange?.(formatted)
    onIncompleteChange?.(false)
    onChange?.(nextIso, formatted)
  }

  function handleTextChange(raw: string) {
    onDraftChange?.(raw)
    const parsed = parseVietnameseDateInput(raw)
    if (parsed.empty) {
      setDraft(null)
      if (!controlled) setUncontrolledIso('')
      onIncompleteChange?.(false)
      onChange?.('', '')
      return
    }
    if (parsed.valid) {
      const outOfRange = Boolean((minDate && parsed.iso < minDate) || (maxDate && parsed.iso > maxDate))
      if (!outOfRange) {
        setDraft({ baseIso: parsed.iso, text: raw })
        if (!controlled) setUncontrolledIso(parsed.iso)
        onIncompleteChange?.(false)
        onChange?.(parsed.iso, raw)
        return
      }
    }
    // Partial, invalid, or out-of-range input: preserve raw draft locally without wiping canonical value.
    setDraft({ baseIso: currentIso, text: raw })
    onIncompleteChange?.(true)
  }

  function handleInputBlur() {
    setTouched(true)
    const parsed = parseVietnameseDateInput(displayText)
    const outOfRange = parsed.valid && !parsed.empty && Boolean(
      (minDate && parsed.iso < minDate) || (maxDate && parsed.iso > maxDate),
    )
    if (parsed.valid && !parsed.empty && !outOfRange) {
      setDraft(null)
    }
    onBlur?.()
  }

  // Keep DOM focus synchronized with focusedIso whenever the calendar is open or switches month/year.
  useEffect(() => {
    if (!open || disabled || readOnly || !focusedIso) return
    const idFrame = requestAnimationFrame(() => {
      dayButtonRefs.current[focusedIso]?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(idFrame)
  }, [open, disabled, readOnly, focusedIso, viewYear, viewMonth])

  function openCalendar(source: 'input' | 'trigger' = 'trigger') {
    if (disabled || readOnly) return
    openedFromRef.current = source
    const targetIso = isoParts(currentIso) ? currentIso : clampIsoDate(todayIso, minDate, maxDate)
    const anchor = isoParts(targetIso) ?? { year: 2026, month: 1, day: 1 }
    setViewYear(anchor.year)
    setViewMonth(anchor.month)
    setFocusedIso(targetIso)
    setOpen(true)
  }

  function closeCalendar(returnTo?: 'trigger' | 'input') {
    const target = returnTo ?? openedFromRef.current
    setOpen(false)
    requestAnimationFrame(() => {
      if (target === 'input') inputRef.current?.focus()
      else triggerRef.current?.focus()
    })
  }

  function moveFocusToIso(nextIso: string) {
    const parts = isoParts(nextIso)
    if (!parts) return
    setViewYear(parts.year)
    setViewMonth(parts.month)
    setFocusedIso(nextIso)
  }

  function shiftMonth(delta: number) {
    const nextIso = shiftIsoMonths(focusedIso || currentIso || todayIso, delta)
    moveFocusToIso(nextIso)
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.altKey && event.key === 'ArrowDown') {
      event.preventDefault()
      openCalendar('input')
    } else if (event.key === 'Escape' && open) {
      event.preventDefault()
      closeCalendar('input')
    }
  }

  function handlePopoverKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closeCalendar()
    }
  }

  function handleGridKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const base = isoParts(focusedIso) ? focusedIso : clampIsoDate(currentIso || todayIso, minDate, maxDate)
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      moveFocusToIso(shiftIsoDays(base, -1))
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      moveFocusToIso(shiftIsoDays(base, 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      moveFocusToIso(shiftIsoDays(base, -7))
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      moveFocusToIso(shiftIsoDays(base, 7))
    } else if (event.key === 'Home') {
      event.preventDefault()
      moveFocusToIso(startOfIsoWeek(base))
    } else if (event.key === 'End') {
      event.preventDefault()
      moveFocusToIso(shiftIsoDays(startOfIsoWeek(base), 6))
    } else if (event.key === 'PageUp') {
      event.preventDefault()
      moveFocusToIso(shiftIsoMonths(base, event.shiftKey ? -12 : -1))
    } else if (event.key === 'PageDown') {
      event.preventDefault()
      moveFocusToIso(shiftIsoMonths(base, event.shiftKey ? 12 : 1))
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
      {name && <input type="hidden" name={name} value={isIncomplete ? '' : currentIso} />}
      <div className={controlClass}>
        <input
          ref={inputRef}
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          maxLength={20}
          placeholder={placeholder}
          required={required}
          disabled={disabled}
          readOnly={readOnly}
          aria-label={label ? undefined : (ariaLabel ?? 'Ngày (dd/MM/yyyy)')}
          aria-invalid={Boolean(resolvedError)}
          aria-required={isRequired || undefined}
          aria-describedby={mergedDescribedBy}
          aria-errormessage={resolvedError ? resolvedErrorMessageId : undefined}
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
          onClick={() => (open ? closeCalendar('trigger') : openCalendar('trigger'))}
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

        <div className={styles.daysGrid} role="grid" aria-label={`Tháng ${viewMonth} năm ${viewYear}`} onKeyDown={handleGridKeyDown}>
          {cells.map((iso, idx) => {
            if (!iso) return <span key={`empty-${idx}`} />
            const dayNum = Number(iso.slice(8, 10))
            const isDisabled = Boolean((minDate && iso < minDate) || (maxDate && iso > maxDate))
            const isSelected = iso === currentIso
            const isFocused = iso === focusedIso
            const isToday = iso === todayIso
            const formatted = formatVietnameseDate(iso)
            return (
              <button
                key={iso}
                ref={el => { dayButtonRefs.current[iso] = el }}
                type="button"
                tabIndex={isFocused ? 0 : -1}
                aria-disabled={isDisabled || undefined}
                aria-label={formatted}
                aria-pressed={isSelected}
                aria-selected={isSelected}
                className={[
                  styles.dayCell,
                  isSelected ? styles.daySelected : '',
                  isToday ? styles.dayToday : '',
                ].filter(Boolean).join(' ')}
                onFocus={() => { if (focusedIso !== iso) setFocusedIso(iso) }}
                onClick={() => {
                  if (isDisabled) return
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
  const [dateTouched, setDateTouched] = useState(false)
  const [timeTouched, setTimeTouched] = useState(false)
  const [pending, setPending] = useState<{ baseValue: string; date: string; time: string } | null>(null)
  const [dateIncompleteState, setDateIncompleteState] = useState<{ base: string; incomplete: boolean }>({ base: '', incomplete: false })
  const [timeIncompleteState, setTimeIncompleteState] = useState<{ base: string; incomplete: boolean }>({ base: '', incomplete: false })
  const groupRef = useRef<HTMLDivElement>(null)
  const controlled = value !== undefined
  const current = controlled ? (value ?? '') : uncontrolled
  const { date: canonicalDate, time: canonicalTime, seconds } = parseWallDateTime(current)
  const canonicalTimeWithPrecision = seconds ? `${canonicalTime}:${seconds}` : canonicalTime
  const activePending = pending && pending.baseValue === current ? pending : null
  const date = canonicalDate || activePending?.date || ''
  const timeWithPrecision = canonicalTimeWithPrecision || activePending?.time || ''
  const dateIncomplete = dateIncompleteState.base === date && dateIncompleteState.incomplete
  const timeIncomplete = timeIncompleteState.base === timeWithPrecision && timeIncompleteState.incomplete
  const parsedTime = parseDirectTime24Input(timeWithPrecision)
  const pairIncomplete = Boolean(date) !== !parsedTime.empty
  const compositeIncomplete = dateIncomplete || timeIncomplete || pairIncomplete || (!parsedTime.empty && !parsedTime.valid)
  const timeMissing = timeTouched && Boolean(date) && parsedTime.empty
  const dateMissing = dateTouched && !date && !parsedTime.empty
  const timeInvalid = timeTouched && !parsedTime.empty && !parsedTime.valid
  const dateInvalid = dateTouched && dateIncomplete
  const resolvedError = error
    ?? (dateInvalid ? 'Ngày không hợp lệ. Vui lòng nhập theo định dạng dd/MM/yyyy.' : undefined)
    ?? (dateMissing ? 'Vui lòng nhập đầy đủ ngày theo định dạng dd/MM/yyyy.' : undefined)
    ?? (timeInvalid ? 'Giờ không hợp lệ. Vui lòng nhập theo định dạng HH:mm.' : undefined)
    ?? (timeMissing ? 'Vui lòng nhập đầy đủ giờ 24h theo định dạng HH:mm.' : undefined)
  const displayLabel = cleanLabelText(label ?? ariaLabel ?? 'Ngày và giờ')
  const effectiveHint = hint !== undefined ? hint : (label ? 'Định dạng dd/MM/yyyy và giờ 24h (HH:mm)' : undefined)
  const hintId = label && effectiveHint ? `${id}-date-hint` : undefined
  const errorId = label && resolvedError ? `${id}-date-error` : undefined
  const dateError = error
    ?? (dateInvalid ? 'Ngày không hợp lệ. Vui lòng nhập theo định dạng dd/MM/yyyy.' : undefined)
    ?? (dateMissing ? 'Vui lòng nhập đầy đủ ngày theo định dạng dd/MM/yyyy.' : undefined)
  const timeError = error
    ?? (timeInvalid ? 'Giờ không hợp lệ. Vui lòng nhập theo định dạng HH:mm.' : undefined)
    ?? (timeMissing ? 'Vui lòng nhập đầy đủ giờ 24h theo định dạng HH:mm.' : undefined)
  const dateDescribedBy = [hintId, dateError ? errorId : undefined].filter(Boolean).join(' ') || undefined
  const timeDescribedBy = [hintId, timeError ? errorId : undefined].filter(Boolean).join(' ') || undefined

  // Block stale canonical submission in <form noValidate> consumers that do not wire onIncompleteChange.
  useEffect(() => {
    if (!compositeIncomplete || onIncompleteChange) return
    const form = groupRef.current?.closest('form')
    if (!form) return
    const handleCaptureSubmit = (event: SubmitEvent) => {
      event.preventDefault()
      event.stopImmediatePropagation()
      setDateTouched(true)
      setTimeTouched(true)
      const targetId = dateIncomplete || !date ? `${id}-date` : `${id}-time`
      document.getElementById(targetId)?.focus()
    }
    form.addEventListener('submit', handleCaptureSubmit, { capture: true })
    return () => form.removeEventListener('submit', handleCaptureSubmit, { capture: true })
  }, [compositeIncomplete, date, dateIncomplete, id, onIncompleteChange])

  function emit(
    nextDate: string,
    nextTime: string,
    keepSeconds: boolean,
    nextDateIncomplete = dateIncomplete,
    nextTimeIncomplete = timeIncomplete,
  ) {
    const parsed = parseDirectTime24Input(nextTime)
    const nextPairIncomplete = Boolean(nextDate) !== !parsed.empty
    const nextCompositeIncomplete = nextDateIncomplete
      || nextTimeIncomplete
      || nextPairIncomplete
      || (!parsed.empty && !parsed.valid)
    onIncompleteChange?.(nextCompositeIncomplete)

    if (!nextDate && !parsed.empty) {
      // Explicit date clear (or time entered before date): preserve time draft locally.
      setPending({ baseValue: '', date: '', time: parsed.valid ? parsed.normalized : nextTime })
      if (!controlled) setUncontrolled('')
      if (current !== '') onChange?.('')
      return
    }

    const combined = combineWallDateTime(
      nextDate,
      parsed.valid ? parsed.normalized : nextTime,
      keepSeconds && !parsed.hasSubMinutePrecision ? seconds : undefined,
    )
    setPending(null)
    if (!controlled) setUncontrolled(combined)
    onChange?.(combined)
  }

  const controls = (
    <div ref={groupRef} className={styles.dateTimeGroup}>
      {name && <input type="hidden" name={name} value={compositeIncomplete ? '' : current} />}
      <VietnameseDateField
        id={`${id}-date`}
        minDate={minDate}
        maxDate={maxDate}
        required={required}
        disabled={disabled}
        readOnly={readOnly}
        ariaLabel={`${displayLabel} — Ngày (dd/MM/yyyy)`}
        ariaDescribedBy={dateDescribedBy}
        ariaErrorMessage={dateError ? errorId : undefined}
        value={date}
        error={dateError}
        onBlur={() => setDateTouched(true)}
        onIncompleteChange={inc => {
          setDateIncompleteState({ base: date, incomplete: inc })
          const nextComposite = inc || timeIncomplete || pairIncomplete || (!parsedTime.empty && !parsedTime.valid)
          onIncompleteChange?.(nextComposite)
        }}
        onChange={nextDate => {
          setDateIncompleteState({ base: nextDate, incomplete: false })
          emit(nextDate, timeWithPrecision, true, false, timeIncomplete)
        }}
      />
      <Time24Field
        id={`${id}-time`}
        ariaLabel={`${displayLabel} — Giờ (24 giờ HH:mm)`}
        ariaDescribedBy={timeDescribedBy}
        ariaErrorMessage={timeError ? errorId : undefined}
        required={required}
        disabled={disabled}
        readOnly={readOnly}
        value={timeWithPrecision}
        error={timeError}
        onBlur={() => setTimeTouched(true)}
        onIncompleteChange={inc => {
          setTimeIncompleteState({ base: timeWithPrecision, incomplete: inc })
          const nextComposite = dateIncomplete || inc || pairIncomplete
          onIncompleteChange?.(nextComposite)
        }}
        onChange={nextTime => {
          const parsedNext = parseDirectTime24Input(nextTime)
          const nextTimeInc = !parsedNext.empty && !parsedNext.valid
          setTimeIncompleteState({ base: parsedNext.valid ? parsedNext.normalized : nextTime, incomplete: nextTimeInc })
          emit(date, nextTime, false, dateIncomplete, nextTimeInc)
        }}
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
