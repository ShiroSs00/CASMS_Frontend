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

/**
 * Normalizes flexible Vietnamese date strings (e.g. "5/3/2027", "5-3-2027", "2027-03-05")
 * into canonical dd/MM/yyyy when valid, or returns null if malformed/out-of-range.
 */
export function normalizeFlexibleVnDateDisplay(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed)
  if (isoMatch) {
    const candidate = `${isoMatch[3].padStart(2, '0')}/${isoMatch[2].padStart(2, '0')}/${isoMatch[1]}`
    return parseVnDisplayToIso(candidate) ? candidate : null
  }
  const vnMatch = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(trimmed)
  if (vnMatch) {
    const candidate = `${vnMatch[1].padStart(2, '0')}/${vnMatch[2].padStart(2, '0')}/${vnMatch[3]}`
    return parseVnDisplayToIso(candidate) ? candidate : null
  }
  return null
}

export function autoFormatVnDate(raw: string): string {
  // Support single-digit day/month padding when user explicitly enters "/" (e.g. "5/" -> "05/", "05/3/" -> "05/03/")
  const trimmedStart = raw.replace(/^\s+/, '')
  const singleDaySep = /^(\d)[/.-]$/.exec(trimmedStart)
  if (singleDaySep) return `0${singleDaySep[1]}/`
  const singleMonthSep = /^(\d{1,2})[/.-](\d)[/.-]$/.exec(trimmedStart)
  if (singleMonthSep) return `${singleMonthSep[1].padStart(2, '0')}/0${singleMonthSep[2]}/`
  const flexibleFull = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{1,4})$/.exec(trimmedStart)
  if (flexibleFull && (flexibleFull[1].length === 1 || flexibleFull[2].length === 1)) {
    return `${flexibleFull[1].padStart(2, '0')}/${flexibleFull[2].padStart(2, '0')}/${flexibleFull[3]}`
  }

  const digits = raw.replace(/\D/g, '').slice(0, 8)
  if (digits.length <= 2) return digits
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`
}

const STRICT_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isCleanCoreUuid(value: string | null | undefined): value is string {
  return typeof value === 'string' && STRICT_UUID_RE.test(value.trim())
}

/**
 * Pure conversion helpers between canonical local datetime YYYY-MM-DDTHH:mm and
 * locale-independent Vietnamese 24h display dd/MM/yyyy HH:mm (zero browser locale drift).
 */
export function localDateTimeToVnDisplay(localIso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2})?$/.exec(localIso.trim())
  if (!m) return ''
  return `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}`
}

export function parseVnDateTimeDisplayToLocal(display: string): string | null {
  const trimmed = display.trim()
  if (!trimmed) return ''
  const m = /^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})$/.exec(trimmed)
  if (!m) return null
  const dateIso = parseVnDisplayToIso(`${m[1]}/${m[2]}/${m[3]}`)
  if (!dateIso) return null
  const hour = Number(m[4])
  const minute = Number(m[5])
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return null
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) return null
  return `${dateIso}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

/**
 * Normalizes flexible Vietnamese 24h datetime strings (e.g. "5/3/2027 8:30", "18/05/2027 8:5", "2027-03-05T8:30")
 * into canonical dd/MM/yyyy HH:mm when valid, or returns null if malformed.
 */
export function normalizeFlexibleVnDateTimeDisplay(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})[T\s]+(\d{1,2}):(\d{1,2})(?::\d{2})?$/.exec(trimmed)
  if (isoMatch) {
    const candidate = `${isoMatch[3].padStart(2, '0')}/${isoMatch[2].padStart(2, '0')}/${isoMatch[1]} ${isoMatch[4].padStart(2, '0')}:${isoMatch[5].padStart(2, '0')}`
    return parseVnDateTimeDisplayToLocal(candidate) ? candidate : null
  }
  const vnMatch = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})\s+(\d{1,2}):(\d{1,2})$/.exec(trimmed)
  if (vnMatch) {
    const candidate = `${vnMatch[1].padStart(2, '0')}/${vnMatch[2].padStart(2, '0')}/${vnMatch[3]} ${vnMatch[4].padStart(2, '0')}:${vnMatch[5].padStart(2, '0')}`
    return parseVnDateTimeDisplayToLocal(candidate) ? candidate : null
  }
  return null
}

export function autoFormatVnDateTime(raw: string): string {
  const trimmedStart = raw.replace(/^\s+/, '')
  const singleDaySep = /^(\d)[/.-]$/.exec(trimmedStart)
  if (singleDaySep) return `0${singleDaySep[1]}/`
  const singleMonthSep = /^(\d{1,2})[/.-](\d)[/.-]$/.exec(trimmedStart)
  if (singleMonthSep) return `${singleMonthSep[1].padStart(2, '0')}/0${singleMonthSep[2]}/`
  const singleHourColon = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\s+(\d):$/.exec(trimmedStart)
  if (singleHourColon) {
    return `${singleHourColon[1].padStart(2, '0')}/${singleHourColon[2].padStart(2, '0')}/${singleHourColon[3]} 0${singleHourColon[4]}:`
  }
  const flexibleWithTime = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\s+(\d{1,2}):(\d{0,2})$/.exec(trimmedStart)
  if (flexibleWithTime && (flexibleWithTime[1].length === 1 || flexibleWithTime[2].length === 1 || flexibleWithTime[4].length === 1)) {
    const mins = flexibleWithTime[5]
    return `${flexibleWithTime[1].padStart(2, '0')}/${flexibleWithTime[2].padStart(2, '0')}/${flexibleWithTime[3]} ${flexibleWithTime[4].padStart(2, '0')}:${mins}`
  }

  const digits = raw.replace(/\D/g, '').slice(0, 12)
  if (digits.length <= 2) return digits
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`
  if (digits.length <= 8) return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`
  if (digits.length <= 10) return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4, 8)} ${digits.slice(8)}`
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4, 8)} ${digits.slice(8, 10)}:${digits.slice(10)}`
}

export function isIncompleteOrInvalidDateSentinel(value: string | null | undefined): boolean {
  if (typeof value !== 'string') return false
  return value.startsWith('PARTIAL:') || value.startsWith('INVALID:')
}

export function isValidIsoDateString(value: string | null | undefined): boolean {
  if (typeof value !== 'string') return false
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim())
  if (!m) return false
  return parseVnDisplayToIso(`${m[3]}/${m[2]}/${m[1]}`) !== null
}

export function isValidLocalDateTimeString(value: string | null | undefined): boolean {
  if (typeof value !== 'string') return false
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value.trim())
  if (!m) return false
  return parseVnDateTimeDisplayToLocal(`${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}`) !== null
}

const VN_OFFSET_MS = 7 * 60 * 60 * 1000

/** Returns today's calendar date YYYY-MM-DD in Vietnam time (UTC+7). */
export function todayVnIsoDate(nowMs: number = Date.now()): string {
  const shifted = new Date(nowMs + VN_OFFSET_MS)
  const y = shifted.getUTCFullYear()
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0')
  const d = String(shifted.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** Returns current 24h { hour, minute } in Vietnam time (UTC+7). */
export function nowVnTimeHm(nowMs: number = Date.now()): { hour: number; minute: number } {
  const shifted = new Date(nowMs + VN_OFFSET_MS)
  return {
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  }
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
  // JS getUTCDay(): 0=Sun..6=Sat -> Monday-first offset: Mon=0..Sun=6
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
