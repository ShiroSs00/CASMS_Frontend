import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type InputHTMLAttributes } from 'react'
import { createPortal } from 'react-dom'
import {
  autoFormatVnDateTime,
  buildCalendarMonthGrid,
  isIncompleteOrInvalidDateSentinel,
  isoDateToVnDisplay,
  localDateTimeToVnDisplay,
  normalizeFlexibleVnDateTimeDisplay,
  nowVnTimeHm,
  parseVnDateTimeDisplayToLocal,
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
const HOURS_24 = Array.from({ length: 24 }, (_, i) => i)
const BASE_MINUTES = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55] as const
const QUICK_TIMES = ['06:00', '08:00', '12:00', '14:00', '18:00', '22:00'] as const

function parseLocalParts(localIso: string): { year: number; month: number; day: number; hour: number; minute: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(localIso.trim())
  if (!m) return null
  return {
    year: Number(m[1]),
    month: Number(m[2]),
    day: Number(m[3]),
    hour: Number(m[4]),
    minute: Number(m[5]),
  }
}

function parseIsoParts(iso: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim())
  if (!m) return null
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) }
}

/**
 * Locale-independent Vietnamese 24h datetime input (dd/MM/yyyy HH:mm) with an OceVie calendar + 24h time picker.
 * Eliminates browser en-US mm/dd/yyyy AM/PM drift on native <input type="datetime-local">
 * while emitting canonical YYYY-MM-DDTHH:mm (or '' when cleared/incomplete).
 */
export function CleanCoreDateTimeInput({
  value,
  onChangeLocal,
  placeholder = 'dd/MM/yyyy HH:mm',
  emitSentinels = false,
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
  onChangeLocal: (nextLocal: string) => void
  /** When true, emits PARTIAL:/INVALID: sentinels for explicit validation instead of '' on incomplete/malformed input. */
  emitSentinels?: boolean
}) {
  const field = useFieldContext()
  const popoverId = useId()
  const wrapRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)

  const [text, setText] = useState(() => localDateTimeToVnDisplay(value))
  const [syncedValue, setSyncedValue] = useState(value)
  const [lastEmittedKind, setLastEmittedKind] = useState<'local' | 'empty' | 'partial'>(value ? 'local' : 'empty')
  const [localInvalid, setLocalInvalid] = useState(false)

  const [open, setOpen] = useState(false)
  const [portalHost, setPortalHost] = useState<HTMLElement | null>(null)
  const [popoverStyle, setPopoverStyle] = useState<CSSProperties>({})

  const todayIso = todayVnIsoDate()
  const selectedLocal = useMemo(() => {
    const parsed = parseVnDateTimeDisplayToLocal(text)
    return parsed && parsed.length === 16 ? parsed : ''
  }, [text])
  const selectedParts = useMemo(() => parseLocalParts(selectedLocal), [selectedLocal])
  const selectedDateIso = selectedLocal ? selectedLocal.slice(0, 10) : ''
  const activeHour = selectedParts?.hour ?? 8
  const activeMinute = selectedParts?.minute ?? 0

  const initialView = parseIsoParts(selectedDateIso || todayIso) ?? { year: 2026, month: 1, day: 1 }
  const [viewYear, setViewYear] = useState(initialView.year)
  const [viewMonth, setViewMonth] = useState(initialView.month)

  if (syncedValue !== value) {
    setSyncedValue(value)
    if (isIncompleteOrInvalidDateSentinel(value) || (value === '' && lastEmittedKind === 'partial')) {
      // Preserve in-progress typing until user completes dd/MM/yyyy HH:mm
    } else {
      const converted = localDateTimeToVnDisplay(value)
      if (converted || value === '') {
        setText(converted)
        setLocalInvalid(false)
        setLastEmittedKind(value === '' ? 'empty' : 'local')
      }
    }
  }

  function updatePopoverPosition() {
    const anchor = wrapRef.current
    if (!anchor) return
    const rect = anchor.getBoundingClientRect()
    const popWidth = Math.min(320, window.innerWidth - 16)
    const estHeight = 456
    const spaceBelow = window.innerHeight - rect.bottom
    const openAbove = spaceBelow < estHeight + 12 && rect.top > estHeight + 12
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - popWidth - 8))
    if (openAbove) {
      setPopoverStyle({ left, bottom: Math.max(8, window.innerHeight - rect.top + 6) })
    } else {
      setPopoverStyle({ left, top: Math.min(rect.bottom + 6, Math.max(8, window.innerHeight - estHeight - 8)) })
    }
  }

  function togglePopover() {
    if (disabled || readOnly) return
    if (open) {
      setOpen(false)
      return
    }
    const anchorParts = parseIsoParts(selectedDateIso || todayIso)
    if (anchorParts) {
      setViewYear(anchorParts.year)
      setViewMonth(anchorParts.month)
    }
    const host = wrapRef.current?.closest('dialog') ?? document.body
    setPortalHost(host instanceof HTMLElement ? host : document.body)
    updatePopoverPosition()
    setOpen(true)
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

  function emitDateTime(dateIso: string, hour: number, minute: number) {
    const h = String(Math.min(23, Math.max(0, Math.trunc(hour)))).padStart(2, '0')
    const m = String(Math.min(59, Math.max(0, Math.trunc(minute)))).padStart(2, '0')
    const nextLocal = `${dateIso}T${h}:${m}`
    setText(localDateTimeToVnDisplay(nextLocal))
    setLocalInvalid(false)
    setLastEmittedKind('local')
    onChangeLocal(nextLocal)
    const parts = parseIsoParts(dateIso)
    if (parts) {
      setViewYear(parts.year)
      setViewMonth(parts.month)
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
    const minY = Math.min(2020, viewYear - 5)
    const maxY = Math.max(baseYear + 15, viewYear + 5)
    const out: number[] = []
    for (let y = minY; y <= maxY; y++) out.push(y)
    return out
  }, [todayIso, viewYear])

  const minuteOptions = useMemo(() => {
    const set = new Set<number>(BASE_MINUTES)
    set.add(activeMinute)
    return Array.from(set).sort((a, b) => a - b)
  }, [activeMinute])

  const activeHmStr = `${String(activeHour).padStart(2, '0')}:${String(activeMinute).padStart(2, '0')}`

  return (
    <div ref={wrapRef} className={styles.dateFieldWrap}>
      <input
        {...props}
        id={id ?? field?.htmlFor}
        className={[styles.input, className].filter(Boolean).join(' ')}
        type="text"
        inputMode="numeric"
        maxLength={16}
        placeholder={placeholder}
        disabled={disabled}
        readOnly={readOnly}
        required={required}
        aria-invalid={ariaInvalid ?? (field?.invalid || localInvalid ? true : undefined)}
        aria-errormessage={ariaErrorMessage ?? (field?.invalid ? field.errorId : undefined)}
        aria-describedby={ariaDescribedBy ?? field?.describedBy}
        aria-required={ariaRequired ?? (required || field?.required || undefined)}
        value={text}
        onClick={() => {
          if (!open && !disabled && !readOnly) togglePopover()
        }}
        onBlur={e => {
          if (text.trim().length > 0 && text.trim().length < 16) {
            const normalized = normalizeFlexibleVnDateTimeDisplay(text)
            if (normalized) {
              const localVal = parseVnDateTimeDisplayToLocal(normalized)
              if (localVal) {
                setText(normalized)
                setLocalInvalid(false)
                setLastEmittedKind('local')
                onChangeLocal(localVal)
                onBlur?.(e)
                return
              }
            }
            setLocalInvalid(true)
          }
          onBlur?.(e)
        }}
        onChange={e => {
          const rawInput = e.target.value.trim()
          const isoPaste = /^(\d{4})-(\d{1,2})-(\d{1,2})[T ](\d{1,2}):(\d{1,2})(?::\d{2})?$/.exec(rawInput)
          const formatted = isoPaste
            ? `${isoPaste[3].padStart(2, '0')}/${isoPaste[2].padStart(2, '0')}/${isoPaste[1]} ${isoPaste[4].padStart(2, '0')}:${isoPaste[5].padStart(2, '0')}`
            : autoFormatVnDateTime(e.target.value)
          setText(formatted)
          if (!formatted) {
            setLocalInvalid(false)
            setLastEmittedKind('empty')
            onChangeLocal('')
            return
          }
          if (formatted.length === 16) {
            const localVal = parseVnDateTimeDisplayToLocal(formatted)
            if (localVal) {
              setLocalInvalid(false)
              setLastEmittedKind('local')
              onChangeLocal(localVal)
            } else {
              setLocalInvalid(true)
              setLastEmittedKind('partial')
              onChangeLocal(emitSentinels ? `INVALID:${formatted}` : '')
            }
          } else {
            setLocalInvalid(false)
            setLastEmittedKind('partial')
            onChangeLocal(emitSentinels ? `PARTIAL:${formatted}` : '')
          }
        }}
      />
      <button
        ref={triggerRef}
        type="button"
        className={`${styles.triggerBtn} ${open ? styles.triggerBtnOpen : ''}`.trim()}
        aria-label="Mở lịch chọn ngày và giờ 24h"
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
          aria-label="Lịch chọn ngày và giờ Việt Nam (24h)"
          className={`${styles.popover} ${styles.popoverWide}`}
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
              const isSelected = cell.iso === selectedDateIso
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
                  onClick={() => emitDateTime(cell.iso, activeHour, activeMinute)}
                >
                  {cell.day}
                </button>
              )
            })}
          </div>

          <div className={styles.timeSection}>
            <div className={styles.timeHeader}>
              <span className={styles.timeLabel}>
                <Icon name="clock" size={14} />
                <span>Giờ VN (24h)</span>
              </span>
              <div className={styles.timeSelectors}>
                <select
                  className={styles.calSelect}
                  aria-label="Chọn giờ (00 đến 23)"
                  value={activeHour}
                  onChange={e => emitDateTime(selectedDateIso || todayIso, Number(e.target.value), activeMinute)}
                >
                  {HOURS_24.map(h => (
                    <option key={h} value={h}>{String(h).padStart(2, '0')}g</option>
                  ))}
                </select>
                <span className={styles.timeColon} aria-hidden="true">:</span>
                <select
                  className={styles.calSelect}
                  aria-label="Chọn phút (00 đến 59)"
                  value={activeMinute}
                  onChange={e => emitDateTime(selectedDateIso || todayIso, activeHour, Number(e.target.value))}
                >
                  {minuteOptions.map(m => (
                    <option key={m} value={m}>{String(m).padStart(2, '0')}p</option>
                  ))}
                </select>
              </div>
            </div>
            <div className={styles.presetRow} aria-label="Chọn nhanh giờ">
              {QUICK_TIMES.map(hm => {
                const [hh, mm] = hm.split(':').map(Number)
                const isActive = Boolean(selectedDateIso) && activeHmStr === hm
                return (
                  <button
                    key={hm}
                    type="button"
                    className={`${styles.presetChip} ${isActive ? styles.presetChipActive : ''}`.trim()}
                    onClick={() => emitDateTime(selectedDateIso || todayIso, hh, mm)}
                  >
                    {hm}
                  </button>
                )
              })}
            </div>
          </div>

          <div className={styles.calFooter}>
            <button
              type="button"
              className={styles.footerBtn}
              onClick={() => {
                const now = nowVnTimeHm()
                emitDateTime(todayIso, now.hour, now.minute)
              }}
            >
              Hiện tại (VN)
            </button>
            <div className={styles.footerGroup}>
              {text && (
                <button
                  type="button"
                  className={styles.footerBtn}
                  onClick={() => {
                    setText('')
                    setLocalInvalid(false)
                    setLastEmittedKind('empty')
                    onChangeLocal('')
                    setOpen(false)
                    triggerRef.current?.focus()
                  }}
                >
                  Xóa
                </button>
              )}
              <button
                type="button"
                className={`${styles.footerBtn} ${styles.footerBtnPrimary}`}
                onClick={() => {
                  setOpen(false)
                  triggerRef.current?.focus()
                }}
              >
                Xong
              </button>
            </div>
          </div>
        </div>,
        portalHost,
      )}
    </div>
  )
}

CleanCoreDateTimeInput.acceptsFieldAria = true
