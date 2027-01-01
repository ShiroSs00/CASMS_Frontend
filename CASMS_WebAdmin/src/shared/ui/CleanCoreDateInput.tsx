import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type InputHTMLAttributes } from 'react'
import { createPortal } from 'react-dom'
import {
  autoFormatVnDate,
  buildCalendarMonthGrid,
  isIncompleteOrInvalidDateSentinel,
  isoDateToVnDisplay,
  normalizeFlexibleVnDateDisplay,
  parseVnDisplayToIso,
  todayVnIsoDate,
} from '../lib/clean-core-date-input'
import { Icon } from './Icon'
import { useFieldContext } from './field-context'
import styles from './DatePickerPopover.module.css'

const WEEKDAYS_VI = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'] as const
const MONTHS_VI = [
  'Tháng 1', 'Tháng 2', 'Tháng 3', 'Tháng 4', 'Tháng 5', 'Tháng 6',
  'Tháng 7', 'Tháng 8', 'Tháng 9', 'Tháng 10', 'Tháng 11', 'Tháng 12',
] as const

function parseIsoParts(iso: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim())
  if (!m) return null
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) }
}

/**
 * Locale-independent Vietnamese date picker (dd/MM/yyyy) with an OceVie calendar popover.
 * Picker-first by default so users select dates cleanly from the calendar without typing errors,
 * while always displaying dd/MM/yyyy and emitting canonical YYYY-MM-DD (or '' when cleared).
 */
export function CleanCoreDateInput({
  value,
  onChangeIso,
  placeholder = 'Chọn ngày',
  emitSentinels = false,
  allowManualInput = false,
  id,
  className,
  disabled,
  readOnly,
  'aria-describedby': ariaDescribedBy,
  'aria-errormessage': ariaErrorMessage,
  'aria-invalid': ariaInvalid,
  'aria-required': ariaRequired,
  required,
  onBlur,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> & {
  value: string
  onChangeIso: (nextIsoOrRaw: string) => void
  /** When true, emits PARTIAL:/INVALID: sentinels for explicit validation; otherwise emits '' until valid dd/MM/yyyy is completed. */
  emitSentinels?: boolean
  /** When true, allows freehand dd/MM/yyyy typing in addition to calendar selection. Defaults to false (calendar picker-first). */
  allowManualInput?: boolean
}) {
  const isPickerOnly = !allowManualInput
  const field = useFieldContext()
  const popoverId = useId()
  const wrapRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)

  const [text, setText] = useState(() => isoDateToVnDisplay(value))
  const [syncedValue, setSyncedValue] = useState(value)
  const [lastEmittedKind, setLastEmittedKind] = useState<'iso' | 'empty' | 'partial'>(value ? 'iso' : 'empty')
  const [localInvalid, setLocalInvalid] = useState(false)

  const [open, setOpen] = useState(false)
  const [portalHost, setPortalHost] = useState<HTMLElement | null>(null)
  const [popoverStyle, setPopoverStyle] = useState<CSSProperties>({})

  const todayIso = todayVnIsoDate()
  const selectedIso = useMemo(() => {
    const parsed = parseVnDisplayToIso(text)
    return parsed && parsed.length === 10 ? parsed : ''
  }, [text])

  const initialView = parseIsoParts(selectedIso || todayIso) ?? { year: 2026, month: 1, day: 1 }
  const [viewYear, setViewYear] = useState(initialView.year)
  const [viewMonth, setViewMonth] = useState(initialView.month)

  if (syncedValue !== value) {
    setSyncedValue(value)
    if (isIncompleteOrInvalidDateSentinel(value) || (value === '' && lastEmittedKind === 'partial')) {
      // Preserve in-progress typing when parent keeps sentinel or '' until a complete valid date is entered
    } else {
      const converted = isoDateToVnDisplay(value)
      if (converted || value === '') {
        setText(converted)
        setLocalInvalid(false)
        setLastEmittedKind(value === '' ? 'empty' : 'iso')
      }
    }
  }

  function updatePopoverPosition() {
    const anchor = wrapRef.current
    if (!anchor) return
    const rect = anchor.getBoundingClientRect()
    const popWidth = Math.min(304, window.innerWidth - 16)
    const estHeight = 356
    const spaceBelow = window.innerHeight - rect.bottom
    const openAbove = spaceBelow < estHeight + 12 && rect.top > estHeight + 12
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - popWidth - 8))
    if (openAbove) {
      setPopoverStyle({ left, bottom: Math.max(8, window.innerHeight - rect.top + 6) })
    } else {
      setPopoverStyle({ left, top: Math.min(rect.bottom + 6, Math.max(8, window.innerHeight - estHeight - 8)) })
    }
  }

  function openPopover() {
    if (disabled || readOnly || open) return
    const anchorParts = parseIsoParts(selectedIso || todayIso)
    if (anchorParts) {
      setViewYear(anchorParts.year)
      setViewMonth(anchorParts.month)
    }
    const host = wrapRef.current?.closest('dialog') ?? document.body
    setPortalHost(host instanceof HTMLElement ? host : document.body)
    updatePopoverPosition()
    setOpen(true)
  }

  function togglePopover() {
    if (disabled || readOnly) return
    if (open) {
      setOpen(false)
      return
    }
    openPopover()
  }

  useEffect(() => {
    if (!open) return
    function onPointerDown(event: PointerEvent) {
      const target = event.target
      if (!(target instanceof Node)) return
      if (wrapRef.current?.contains(target) || popoverRef.current?.contains(target)) return
      setOpen(false)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
      triggerRef.current?.focus()
    }
    function onWindowChange() {
      updatePopoverPosition()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('resize', onWindowChange)
    window.addEventListener('scroll', onWindowChange, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('resize', onWindowChange)
      window.removeEventListener('scroll', onWindowChange, true)
    }
  }, [open])

  function applySelectedIso(nextIso: string, closeAfter: boolean) {
    if (!nextIso) {
      setText('')
      setLocalInvalid(false)
      setLastEmittedKind('empty')
      onChangeIso('')
      if (closeAfter) {
        setOpen(false)
        triggerRef.current?.focus()
      }
      return
    }
    const formatted = isoDateToVnDisplay(nextIso)
    setText(formatted)
    setLocalInvalid(false)
    setLastEmittedKind('iso')
    onChangeIso(nextIso)
    const parts = parseIsoParts(nextIso)
    if (parts) {
      setViewYear(parts.year)
      setViewMonth(parts.month)
    }
    if (closeAfter) {
      setOpen(false)
      triggerRef.current?.focus()
    }
  }

  function shiftMonth(delta: number) {
    let nextMonth = viewMonth + delta
    let nextYear = viewYear
    if (nextMonth < 1) {
      nextMonth = 12
      nextYear = Math.max(1900, viewYear - 1)
    } else if (nextMonth > 12) {
      nextMonth = 1
      nextYear = Math.min(2199, viewYear + 1)
    }
    setViewMonth(nextMonth)
    setViewYear(nextYear)
  }

  const cells = useMemo(() => buildCalendarMonthGrid(viewYear, viewMonth), [viewYear, viewMonth])
  const yearOptions = useMemo(() => {
    const baseYear = parseIsoParts(todayIso)?.year ?? 2026
    const minY = Math.min(1920, viewYear - 5)
    const maxY = Math.max(baseYear + 15, viewYear + 5)
    const out: number[] = []
    for (let y = minY; y <= maxY; y++) out.push(y)
    return out
  }, [todayIso, viewYear])

  return (
    <div ref={wrapRef} className={styles.dateFieldWrap}>
      <input
        {...props}
        id={id ?? field?.htmlFor}
        className={[styles.input, isPickerOnly ? styles.pickerInput : '', className].filter(Boolean).join(' ')}
        type="text"
        inputMode={isPickerOnly ? 'none' : 'numeric'}
        maxLength={10}
        placeholder={placeholder}
        disabled={disabled}
        readOnly={readOnly || isPickerOnly}
        required={required}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        aria-invalid={ariaInvalid ?? (field?.invalid || localInvalid ? true : undefined)}
        aria-errormessage={ariaErrorMessage ?? (field?.invalid ? field.errorId : undefined)}
        aria-describedby={ariaDescribedBy ?? field?.describedBy}
        aria-required={ariaRequired ?? (required || field?.required || undefined)}
        value={text}
        onClick={() => {
          if (isPickerOnly) togglePopover()
          else openPopover()
        }}
        onKeyDown={e => {
          if (disabled || readOnly) return
          if (isPickerOnly) {
            if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
              e.preventDefault()
              openPopover()
            } else if ((e.key === 'Backspace' || e.key === 'Delete') && text) {
              e.preventDefault()
              applySelectedIso('', false)
            }
          } else if (e.key === 'ArrowDown' && !open) {
            e.preventDefault()
            openPopover()
          }
        }}
        onBlur={e => {
          if (!isPickerOnly && text.trim().length > 0 && text.trim().length < 10) {
            const normalized = normalizeFlexibleVnDateDisplay(text)
            if (normalized) {
              const iso = parseVnDisplayToIso(normalized)
              if (iso) {
                setText(normalized)
                setLocalInvalid(false)
                setLastEmittedKind('iso')
                onChangeIso(iso)
                onBlur?.(e)
                return
              }
            }
            setLocalInvalid(true)
          }
          onBlur?.(e)
        }}
        onChange={e => {
          if (isPickerOnly) return
          const rawInput = e.target.value.trim()
          const isoPaste = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(rawInput)
          const formatted = isoPaste
            ? `${isoPaste[3].padStart(2, '0')}/${isoPaste[2].padStart(2, '0')}/${isoPaste[1]}`
            : autoFormatVnDate(e.target.value)
          setText(formatted)
          if (!formatted) {
            setLocalInvalid(false)
            setLastEmittedKind('empty')
            onChangeIso('')
            return
          }
          if (formatted.length === 10) {
            const iso = parseVnDisplayToIso(formatted)
            if (iso) {
              setLocalInvalid(false)
              setLastEmittedKind('iso')
              onChangeIso(iso)
            } else {
              setLocalInvalid(true)
              setLastEmittedKind('partial')
              onChangeIso(emitSentinels ? `INVALID:${formatted}` : '')
            }
          } else {
            setLocalInvalid(false)
            setLastEmittedKind('partial')
            onChangeIso(emitSentinels ? `PARTIAL:${formatted}` : '')
          }
        }}
      />
      <button
        ref={triggerRef}
        type="button"
        className={`${styles.triggerBtn} ${open ? styles.triggerBtnOpen : ''}`.trim()}
        aria-label="Mở lịch chọn ngày"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        disabled={disabled || readOnly}
        data-no-dirty="true"
        onClick={togglePopover}
      >
        <Icon name="calendarDays" size={16} />
      </button>

      {open && portalHost && createPortal(
        <div
          ref={popoverRef}
          id={popoverId}
          role="dialog"
          aria-label="Lịch chọn ngày"
          className={styles.popover}
          style={popoverStyle}
          data-no-dirty="true"
        >
          <div className={styles.calHeader}>
            <button
              type="button"
              className={styles.calNavBtn}
              aria-label="Tháng trước"
              onClick={() => shiftMonth(-1)}
            >
              <Icon name="chevronLeft" size={16} />
            </button>
            <div className={styles.calSelectGroup}>
              <select
                className={styles.calSelect}
                aria-label="Chọn tháng"
                value={viewMonth}
                onChange={e => setViewMonth(Number(e.target.value))}
              >
                {MONTHS_VI.map((label, idx) => (
                  <option key={label} value={idx + 1}>{label}</option>
                ))}
              </select>
              <select
                className={styles.calSelect}
                aria-label="Chọn năm"
                value={viewYear}
                onChange={e => setViewYear(Number(e.target.value))}
              >
                {yearOptions.map(y => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>
            <button
              type="button"
              className={styles.calNavBtn}
              aria-label="Tháng sau"
              onClick={() => shiftMonth(1)}
            >
              <Icon name="chevronRight" size={16} />
            </button>
          </div>

          <div className={styles.weekdayRow} aria-hidden="true">
            {WEEKDAYS_VI.map(dayLabel => (
              <span key={dayLabel} className={styles.weekdayCell}>{dayLabel}</span>
            ))}
          </div>

          <div className={styles.dayGrid}>
            {cells.map(cell => {
              const isSelected = cell.iso === selectedIso
              const isToday = cell.iso === todayIso
              return (
                <button
                  key={cell.iso}
                  type="button"
                  className={[
                    styles.dayBtn,
                    !cell.inCurrentMonth ? styles.dayMuted : '',
                    isToday ? styles.dayToday : '',
                    isSelected ? styles.daySelected : '',
                  ].filter(Boolean).join(' ')}
                  aria-label={isoDateToVnDisplay(cell.iso)}
                  aria-pressed={isSelected}
                  onClick={() => applySelectedIso(cell.iso, true)}
                >
                  {cell.day}
                </button>
              )
            })}
          </div>

          <div className={styles.calFooter}>
            <button
              type="button"
              className={styles.footerBtn}
              onClick={() => applySelectedIso(todayIso, true)}
            >
              Hôm nay
            </button>
            <div className={styles.footerGroup}>
              {text && (
                <button
                  type="button"
                  className={styles.footerBtn}
                  onClick={() => applySelectedIso('', true)}
                >
                  Xóa
                </button>
              )}
              <button
                type="button"
                className={styles.footerBtn}
                onClick={() => {
                  setOpen(false)
                  triggerRef.current?.focus()
                }}
              >
                Đóng
              </button>
            </div>
          </div>
        </div>,
        portalHost,
      )}
    </div>
  )
}

CleanCoreDateInput.acceptsFieldAria = true
