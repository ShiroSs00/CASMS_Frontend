import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Button, Field, Icon, useFieldContext } from '@/shared/ui'
import { formatTime24Display, isSameTime24Value, parseDirectTime24Input } from '@/shared/lib/journey-time'
import styles from './Time24Field.module.css'

export type Time24FieldProps = {
  id: string
  name?: string
  label?: string
  ariaLabel?: string
  ariaDescribedBy?: string
  ariaErrorMessage?: string
  value?: string
  defaultValue?: string
  onChange?: (value: string) => void
  onBlur?: () => void
  onIncompleteChange?: (incomplete: boolean) => void
  disabled?: boolean
  readOnly?: boolean
  required?: boolean
  hint?: string
  error?: string
  placeholder?: string
  variant?: 'default' | 'planning'
}

const HOURS = Array.from({ length: 24 }, (_, idx) => String(idx).padStart(2, '0'))
const MINUTES = Array.from({ length: 60 }, (_, idx) => String(idx).padStart(2, '0'))

function cleanFieldName(label?: string): string {
  if (!label) return 'giờ'
  const stripped = label.replace(/\s*\*\s*$/, '').trim()
  if (!stripped) return 'giờ'
  return stripped.charAt(0).toLowerCase() + stripped.slice(1)
}

function splitParts(value: string): { hour: string; minute: string } {
  const parsed = parseDirectTime24Input(value)
  if (parsed.valid && !parsed.empty && parsed.hour && parsed.minute) {
    return { hour: parsed.hour, minute: parsed.minute }
  }
  return { hour: '08', minute: '00' }
}

/**
 * Unified, accessible 24-hour HH:mm time input (OceVie standard).
 * - Direct keyboard entry supporting HH:mm, H:mm, and 4-digit HHmm (e.g. 0830 -> 08:30).
 * - Compact accessible clock popover (00-23 hours, 00-59 minutes, 1-minute precision).
 * - Never displays premature validation errors before blur/submit.
 * - Locale-independent 24-hour presentation (no AM/PM, no SA/CH).
 */
export function Time24Field({
  id,
  name,
  label,
  ariaLabel,
  ariaDescribedBy,
  ariaErrorMessage,
  value,
  defaultValue = '',
  onChange,
  onBlur,
  onIncompleteChange,
  disabled = false,
  readOnly = false,
  required = false,
  hint,
  error,
  placeholder,
  variant = 'default',
}: Time24FieldProps) {
  const effectivePlaceholder = placeholder ?? (variant === 'planning' ? 'HH:mm' : '08:00')
  const [uncontrolled, setUncontrolled] = useState(defaultValue)
  const [draft, setDraft] = useState<{ baseCanonical: string; text: string } | null>(null)
  const [touched, setTouched] = useState(false)
  const [open, setOpen] = useState(false)
  const [draftHour, setDraftHour] = useState('08')
  const [draftMinute, setDraftMinute] = useState('00')

  const wrapperRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const clockBtnRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const hourOptionRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const minuteOptionRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const openedFromRef = useRef<'input' | 'clock'>('clock')
  const popoverId = useId()
  const fieldCtx = useFieldContext()

  const controlled = value !== undefined
  const canonicalValue = controlled ? (value ?? '') : uncontrolled
  const activeDraft = draft && draft.baseCanonical === canonicalValue ? draft.text : null
  const displayValue = activeDraft !== null ? activeDraft : formatTime24Display(canonicalValue)
  const parsedCurrent = parseDirectTime24Input(displayValue)

  // Validation UX: never show internal errors before blur/touch; clear immediately on valid input.
  let internalError: string | undefined
  if (touched) {
    if (required && parsedCurrent.empty) {
      internalError = `Vui lòng nhập ${cleanFieldName(label)}.`
    } else if (!parsedCurrent.empty && !parsedCurrent.valid) {
      internalError = 'Giờ không hợp lệ. Vui lòng nhập theo định dạng HH:mm.'
    }
  }
  const resolvedError = error || internalError
  const effectiveHint = hint !== undefined ? hint : (variant === 'planning' ? '' : (label ? 'Nhập giờ theo định dạng 24 giờ' : undefined))
  const inheritedDescribedBy = !label && ariaDescribedBy === undefined ? fieldCtx?.describedBy : undefined
  const mergedDescribedBy = (ariaDescribedBy ?? inheritedDescribedBy) || undefined
  const resolvedErrorMessageId = ariaErrorMessage ?? (!label && resolvedError ? fieldCtx?.errorId : undefined)
  const isRequired = required || (!label && Boolean(fieldCtx?.required))

  // Keep the picker in the same DOM/focus scope as its form, but render it in
  // the browser top layer so scrolling cards and modal bodies cannot clip it.
  useLayoutEffect(() => {
    const picker = popoverRef.current
    if (!open || !picker || disabled || readOnly) return
    picker.showPopover()
    const position = () => {
      const anchor = clockBtnRef.current?.getBoundingClientRect()
      if (!anchor) return
      const margin = 12, gap = 6
      const { width, height } = picker.getBoundingClientRect()
      const below = anchor.bottom + gap
      const top = below + height <= window.innerHeight - margin
        ? below : Math.max(margin, anchor.top - gap - height)
      picker.style.left = `${Math.max(margin, Math.min(anchor.right - width, window.innerWidth - width - margin))}px`
      picker.style.top = `${top}px`
    }
    position()
    picker.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')?.focus({ preventScroll: true })
    picker.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
    window.addEventListener('resize', position)
    document.addEventListener('scroll', position, true)
    return () => {
      window.removeEventListener('resize', position)
      document.removeEventListener('scroll', position, true)
      if (picker.matches(':popover-open')) picker.hidePopover()
    }
  }, [open, disabled, readOnly])

  // Close popover on outside click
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

  function emitValue(next: string) {
    if (!controlled) setUncontrolled(next)
    const parsed = parseDirectTime24Input(next)
    onIncompleteChange?.(!parsed.empty && !parsed.valid)
    onChange?.(next)
  }

  function openPicker(source: 'input' | 'clock' = 'clock') {
    if (disabled || readOnly) return
    openedFromRef.current = source
    const parts = splitParts(displayValue)
    setDraftHour(parts.hour)
    setDraftMinute(parts.minute)
    setOpen(true)
  }

  function focusHourOption(nextHour: string) {
    setDraftHour(nextHour)
    requestAnimationFrame(() => {
      const el = hourOptionRefs.current[nextHour]
      el?.focus({ preventScroll: true })
      el?.scrollIntoView({ block: 'nearest' })
    })
  }

  function focusMinuteOption(nextMinute: string) {
    setDraftMinute(nextMinute)
    requestAnimationFrame(() => {
      const el = minuteOptionRefs.current[nextMinute]
      el?.focus({ preventScroll: true })
      el?.scrollIntoView({ block: 'nearest' })
    })
  }

  function closePicker(returnTo?: 'clock' | 'input') {
    const target = returnTo ?? openedFromRef.current
    setOpen(false)
    requestAnimationFrame(() => {
      if (target === 'input') inputRef.current?.focus()
      else clockBtnRef.current?.focus()
    })
  }

  function confirmPicker() {
    const picked = `${draftHour}:${draftMinute}`
    const existing = parseDirectTime24Input(canonicalValue)
    const unchangedSubMinute = existing.valid
      && !existing.empty
      && existing.hasSubMinutePrecision
      && existing.hour === draftHour
      && existing.minute === draftMinute
    setTouched(true)
    setDraft(null)
    if (unchangedSubMinute) {
      onIncompleteChange?.(false)
    } else if (!isSameTime24Value(picked, canonicalValue)) {
      emitValue(picked)
    } else {
      onIncompleteChange?.(false)
    }
    onBlur?.()
    closePicker('input')
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.altKey && event.key === 'ArrowDown') {
      event.preventDefault()
      openPicker('input')
    } else if (event.key === 'Escape' && open) {
      event.preventDefault()
      closePicker('input')
    }
  }

  function handlePopoverKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closePicker()
    }
  }

  function stepValue(list: readonly string[], currentVal: string, delta: number): string {
    const idx = list.indexOf(currentVal)
    const nextIdx = (idx + delta + list.length) % list.length
    return list[nextIdx]
  }

  const controlClass = [
    styles.timeControl,
    variant === 'planning' ? styles.planningVariant : '',
    resolvedError ? styles.isInvalid : '',
    disabled ? styles.isDisabled : '',
    readOnly ? styles.isReadOnly : '',
  ]
    .filter(Boolean)
    .join(' ')

  const control = (
    <div ref={wrapperRef} className={styles.wrapper}>
      <div className={controlClass}>
        <input
          ref={inputRef}
          id={id}
          name={name}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          placeholder={effectivePlaceholder}
          maxLength={18}
          required={required}
          disabled={disabled}
          readOnly={readOnly}
          aria-label={label ? undefined : (ariaLabel ?? 'Giờ (định dạng 24 giờ HH:mm)')}
          aria-invalid={Boolean(resolvedError)}
          aria-required={isRequired || undefined}
          aria-describedby={mergedDescribedBy}
          aria-errormessage={resolvedError ? resolvedErrorMessageId : undefined}
          className={styles.input}
          value={displayValue}
          onKeyDown={handleInputKeyDown}
          onChange={event => {
            const next = event.target.value
            const parsed = parseDirectTime24Input(next)
            if (parsed.empty) {
              setDraft(null)
              if (canonicalValue !== '') emitValue('')
              else onIncompleteChange?.(false)
              return
            }
            if (parsed.valid) {
              const targetCanonical = parsed.normalized
              if (isSameTime24Value(targetCanonical, canonicalValue)) {
                setDraft({ baseCanonical: canonicalValue, text: next })
                onIncompleteChange?.(false)
              } else {
                setDraft({ baseCanonical: targetCanonical, text: next })
                emitValue(targetCanonical)
              }
              return
            }
            setDraft({ baseCanonical: canonicalValue, text: next })
            emitValue(next)
          }}
          onBlur={event => {
            // Do not prematurely blur-validate while user moves focus inside the composite field or top-layer popover
            const nextFocus = event.relatedTarget as Node | null
            if (nextFocus && (wrapperRef.current?.contains(nextFocus) || popoverRef.current?.contains(nextFocus))) return
            if (open) return
            setTouched(true)
            const rawText = event.target.value
            const parsed = parseDirectTime24Input(rawText)
            if (parsed.valid) {
              setDraft(null)
              if (!isSameTime24Value(parsed.normalized, canonicalValue)) {
                emitValue(parsed.normalized)
              } else {
                onIncompleteChange?.(false)
              }
            } else {
              onIncompleteChange?.(!parsed.empty && !parsed.valid)
            }
            onBlur?.()
          }}
        />
        {resolvedError && (
          <span className={styles.invalidIcon} aria-hidden="true">
            <Icon name="circleAlert" size={16} />
          </span>
        )}
        <button
          ref={clockBtnRef}
          type="button"
          className={styles.clockButton}
          disabled={disabled || readOnly}
          aria-label={label || ariaLabel ? `Chọn ${cleanFieldName(label ?? ariaLabel)} (24 giờ)` : 'Chọn giờ (định dạng 24 giờ)'}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? popoverId : undefined}
          onClick={() => (open ? closePicker('clock') : openPicker('clock'))}
        >
          <Icon name="clock" size={18} />
        </button>
      </div>

      {open && !disabled && !readOnly && (
        <div
          ref={popoverRef}
          popover="manual"
          id={popoverId}
          role="dialog"
          aria-label="Chọn giờ theo định dạng 24 giờ"
          className={styles.popover}
          onKeyDown={handlePopoverKeyDown}
        >
          <div className={styles.popoverHeader}>
            <span className={styles.popoverTitle}>Chọn giờ (24 giờ)</span>
            <span className={styles.popoverPreview} aria-live="polite">
              {draftHour}:{draftMinute}
            </span>
          </div>

          <div className={styles.columns}>
            <div className={styles.column}>
              <span className={styles.columnLabel} id={`${popoverId}-h`}>Giờ (00–23)</span>
              <div
                className={styles.optionList}
                role="listbox"
                aria-labelledby={`${popoverId}-h`}
                onKeyDown={e => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault()
                    focusHourOption(stepValue(HOURS, draftHour, 1))
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault()
                    focusHourOption(stepValue(HOURS, draftHour, -1))
                  } else if (e.key === 'Home') {
                    e.preventDefault()
                    focusHourOption(HOURS[0])
                  } else if (e.key === 'End') {
                    e.preventDefault()
                    focusHourOption(HOURS[HOURS.length - 1])
                  } else if (e.key === 'ArrowRight') {
                    e.preventDefault()
                    minuteOptionRefs.current[draftMinute]?.focus({ preventScroll: true })
                    minuteOptionRefs.current[draftMinute]?.scrollIntoView({ block: 'nearest' })
                  }
                }}
              >
                {HOURS.map(hour => {
                  const active = hour === draftHour
                  return (
                    <button
                      key={hour}
                      ref={el => { hourOptionRefs.current[hour] = el }}
                      type="button"
                      role="option"
                      tabIndex={active ? 0 : -1}
                      aria-selected={active}
                      className={`${styles.optionButton} ${active ? styles.optionSelected : ''}`}
                      onClick={() => focusHourOption(hour)}
                    >
                      {hour}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className={styles.column}>
              <span className={styles.columnLabel} id={`${popoverId}-m`}>Phút (00–59)</span>
              <div
                className={styles.optionList}
                role="listbox"
                aria-labelledby={`${popoverId}-m`}
                onKeyDown={e => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault()
                    focusMinuteOption(stepValue(MINUTES, draftMinute, 1))
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault()
                    focusMinuteOption(stepValue(MINUTES, draftMinute, -1))
                  } else if (e.key === 'Home') {
                    e.preventDefault()
                    focusMinuteOption(MINUTES[0])
                  } else if (e.key === 'End') {
                    e.preventDefault()
                    focusMinuteOption(MINUTES[MINUTES.length - 1])
                  } else if (e.key === 'ArrowLeft') {
                    e.preventDefault()
                    hourOptionRefs.current[draftHour]?.focus({ preventScroll: true })
                    hourOptionRefs.current[draftHour]?.scrollIntoView({ block: 'nearest' })
                  }
                }}
              >
                {MINUTES.map(minute => {
                  const active = minute === draftMinute
                  return (
                    <button
                      key={minute}
                      ref={el => { minuteOptionRefs.current[minute] = el }}
                      type="button"
                      role="option"
                      tabIndex={active ? 0 : -1}
                      aria-selected={active}
                      className={`${styles.optionButton} ${active ? styles.optionSelected : ''}`}
                      onClick={() => focusMinuteOption(minute)}
                    >
                      {minute}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>

          <div className={styles.popoverFooter}>
            <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => closePicker()}>
              Hủy
            </Button>
            <Button
              type="button"
              tone="primary"
              size="compact"
              autoWidth
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  e.stopPropagation()
                  confirmPicker()
                }
              }}
              onClick={confirmPicker}
            >
              Xác nhận
            </Button>
          </div>
        </div>
      )}
    </div>
  )

  if (!label) return control
  return (
    <Field htmlFor={id} label={label} hint={effectiveHint} error={resolvedError}>
      {control}
    </Field>
  )
}
