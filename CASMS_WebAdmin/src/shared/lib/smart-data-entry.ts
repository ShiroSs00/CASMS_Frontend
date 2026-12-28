/**
 * Pure Smart Data Entry & Decision Support utilities (SC-FE01..04).
 * Zero React/DOM imports for direct Node testability.
 *
 * All calculations here are strictly UI input assistance / reference previews;
 * Backend V37 remains the authoritative source for pricing, capacity, feasibility, and readiness.
 */

export type HoursAndMinutes = {
  hours: number
  minutes: number
}

export type RelativeDayClock = {
  /** 1-based journey day (Day 1 = offset 0..1439 min). */
  day: number
  hours: number
  minutes: number
}

export type CommissionBreakdownVnd = {
  grossPriceVnd: number
  commissionPercent: number
  companyCommissionVnd: number
  supplierPayableVnd: number
}

export function minutesToHoursAndMinutes(totalMinutes: number | null | undefined): HoursAndMinutes {
  if (totalMinutes == null || !Number.isFinite(totalMinutes) || totalMinutes <= 0) {
    return { hours: 0, minutes: 0 }
  }
  const rounded = Math.round(totalMinutes)
  return {
    hours: Math.floor(rounded / 60),
    minutes: rounded % 60,
  }
}

export function hoursAndMinutesToMinutes(hours: number, minutes: number): number {
  const h = Number.isFinite(hours) && hours > 0 ? Math.floor(hours) : 0
  const m = Number.isFinite(minutes) && minutes > 0 ? Math.floor(minutes) : 0
  return h * 60 + m
}

export function formatDurationHmVi(totalMinutes: number | null | undefined): string {
  if (totalMinutes == null || !Number.isFinite(totalMinutes)) return '—'
  const rounded = Math.round(totalMinutes)
  if (rounded === 0) return '0 phút'
  const abs = Math.abs(rounded)
  const h = Math.floor(abs / 60)
  const m = abs % 60
  const sign = rounded < 0 ? '-' : ''
  if (h === 0) return `${sign}${m} phút`
  if (m === 0) return `${sign}${h} giờ`
  return `${sign}${h} giờ ${m} phút`
}

/**
 * Converts canonical elapsed offsetMinutes (since departure) to 1-based relative Day + HH:mm.
 * Example: 0 -> Day 1 +00:00; 180 -> Day 1 +03:00; 1920 -> Day 2 +08:00; 3360 -> Day 3 +08:00.
 */
export function offsetMinutesToDayHourMin(offsetMinutes: number): RelativeDayClock {
  const safe = Number.isFinite(offsetMinutes) && offsetMinutes >= 0 ? Math.floor(offsetMinutes) : 0
  const day = Math.floor(safe / 1440) + 1
  const rem = safe % 1440
  const hours = Math.floor(rem / 60)
  const minutes = rem % 60
  return { day, hours, minutes }
}

/** Converts 1-based relative Day + HH:mm back to exact integer offsetMinutes for Backend DTOs. */
export function dayHourMinToOffsetMinutes(day: number, hours: number, minutes: number): number {
  const d = Number.isFinite(day) && day >= 1 ? Math.floor(day) : 1
  const h = Number.isFinite(hours) && hours >= 0 ? Math.min(23, Math.floor(hours)) : 0
  const m = Number.isFinite(minutes) && minutes >= 0 ? Math.min(59, Math.floor(minutes)) : 0
  return (d - 1) * 1440 + h * 60 + m
}

export function formatRelativeDayClockVi(offsetMinutes: number): string {
  const { day, hours, minutes } = offsetMinutesToDayHourMin(offsetMinutes)
  const hh = String(hours).padStart(2, '0')
  const mm = String(minutes).padStart(2, '0')
  return `Ngày ${day} · +${hh}:${mm}`
}

/** Formats ISO date/instant as dd/MM/yyyy in Asia/Ho_Chi_Minh without browser-locale drift. */
export function formatVnDateOnly(isoOrDate: string | null | undefined): string {
  if (!isoOrDate) return '—'
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoOrDate.trim())) {
    const [y, m, d] = isoOrDate.trim().split('-')
    return `${d}/${m}/${y}`
  }
  const date = new Date(isoOrDate)
  if (Number.isNaN(date.getTime())) return '—'
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(date)
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? ''
  return `${get('day')}/${get('month')}/${get('year')}`
}

/**
 * Returns today's canonical LocalDate (`YYYY-MM-DD`) in Asia/Ho_Chi_Minh (+07:00).
 * Never uses UTC `toISOString().slice(0, 10)` which drifts to yesterday between 00:00 and 06:59 ICT.
 */
export function todayVnLocalDate(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

/**
 * Adds durationMinutes to a VN wall-clock datetime-local string (`YYYY-MM-DDTHH:mm`),
 * returning the resulting VN wall-clock string safely across midnight, month-end, and leap years.
 */
export function addMinutesToVnDatetimeLocal(startLocal: string, durationMinutes: number): string {
  const m = startLocal.trim().match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/)
  if (!m || !Number.isFinite(durationMinutes) || durationMinutes <= 0) return ''
  const [, y, mo, d, h, mi] = m
  // Construct UTC instant for Asia/Ho_Chi_Minh (+07:00) explicitly
  const startUtcMs = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h) - 7, Number(mi))
  const endUtc = new Date(startUtcMs + Math.round(durationMinutes) * 60_000)
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(endUtc)
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`
}

/**
 * Decimal-safe integer VND breakdown for CF-04 (commission included inside gross service price).
 * Uses BigInt HALF_UP rounding on basis points (0.01% precision) so gross = commission + payable
 * with zero IEEE-754 floating-point drift on large VND amounts.
 */
export function computeCommissionBreakdownVnd(
  unitPriceVnd: number,
  commissionPercent: number,
): CommissionBreakdownVnd | null {
  if (!Number.isSafeInteger(unitPriceVnd) || unitPriceVnd < 0) return null
  if (!Number.isFinite(commissionPercent) || commissionPercent < 0 || commissionPercent > 100) return null
  // Convert percentage (up to 4 decimal places) to scaled integer parts per 1,000,000 (100% = 1_000_000)
  const scaledRate = BigInt(Math.round(commissionPercent * 10_000))
  const gross = BigInt(unitPriceVnd)
  const denom = 1_000_000n
  const numerator = gross * scaledRate
  // HALF_UP integer division
  const companyCommission = (numerator + denom / 2n) / denom
  const supplierPayable = gross - companyCommission
  return {
    grossPriceVnd: unitPriceVnd,
    commissionPercent,
    companyCommissionVnd: Number(companyCommission),
    supplierPayableVnd: Number(supplierPayable),
  }
}

/**
 * Suggests a readable uppercase business code from a Vietnamese/Latin name.
 * Never uses Date.now() or random UUIDs; Backend remains uniqueness authority.
 */
export function suggestBusinessCode(name: string, prefix = ''): string {
  const cleaned = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  const base = prefix ? `${prefix.toUpperCase().replace(/-+$/, '')}-${cleaned}` : cleaned
  return base.replace(/-+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24)
}

export const PRODUCT_UNIT_SUGGESTIONS: readonly string[] = [
  'Phần',
  'Suất',
  'Ly',
  'Chai',
  'Lượt',
  'Giờ',
  'Bộ',
  'Gói',
]
