/**
 * Pure conversion helpers between ISO YYYY-MM-DD and display dd/MM/yyyy.
 * Zero Date/timezone conversions — prevents day shifting across timezones or locales (vi-VN / en-US).
 */
export function isoDateToVnDisplay(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim())
  if (!m) return ''
  return `${m[3]}/${m[2]}/${m[1]}`
}

export function parseVnDisplayToIso(display: string): string | null {
  const trimmed = display.trim()
  if (!trimmed) return ''
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed)
  if (!m) return null
  const day = Number(m[1])
  const month = Number(m[2])
  const year = Number(m[3])
  if (year < 1900 || year > 2199 || month < 1 || month > 12 || day < 1 || day > 31) return null
  const check = new Date(Date.UTC(year, month - 1, day))
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return null
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export function autoFormatVnDate(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8)
  if (digits.length <= 2) return digits
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`
}

export function isValidRealCalendarDate(isoDate: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim())
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > 31) return false
  const d = new Date(Date.UTC(year, month - 1, day))
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day
}

export function todayIctIsoDate(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const y = parts.find(p => p.type === 'year')?.value ?? '2026'
  const m = parts.find(p => p.type === 'month')?.value ?? '01'
  const d = parts.find(p => p.type === 'day')?.value ?? '01'
  return `${y}-${m}-${d}`
}

export function isIncompleteOrInvalidDateSentinel(value: string | null | undefined): boolean {
  if (typeof value !== 'string') return false
  return value.startsWith('PARTIAL:') || value.startsWith('INVALID:')
}

export type CalendarGridCell = {
  readonly iso: string
  readonly day: number
  readonly inCurrentMonth: boolean
}

/**
 * Builds a Monday-first (T2..CN) calendar grid for a given year and 1-based month (1..12).
 * Pure UTC math — zero local browser timezone drift.
 */
export function buildCalendarMonthGrid(year: number, month1To12: number): readonly CalendarGridCell[] {
  const safeYear = Math.min(2199, Math.max(1900, Math.trunc(year)))
  const safeMonth = Math.min(12, Math.max(1, Math.trunc(month1To12)))
  const firstOfMonth = new Date(Date.UTC(safeYear, safeMonth - 1, 1))
  const startOffset = (firstOfMonth.getUTCDay() + 6) % 7
  const daysInMonth = new Date(Date.UTC(safeYear, safeMonth, 0)).getUTCDate()
  const totalCells = startOffset + daysInMonth > 35 ? 42 : 35
  const cells: CalendarGridCell[] = []
  for (let i = 0; i < totalCells; i++) {
    const d = new Date(Date.UTC(safeYear, safeMonth - 1, 1 - startOffset + i))
    const cy = d.getUTCFullYear()
    const cm = d.getUTCMonth() + 1
    const cd = d.getUTCDate()
    const iso = `${String(cy).padStart(4, '0')}-${String(cm).padStart(2, '0')}-${String(cd).padStart(2, '0')}`
    cells.push({
      iso,
      day: cd,
      inCurrentMonth: cy === safeYear && cm === safeMonth,
    })
  }
  return cells
}
