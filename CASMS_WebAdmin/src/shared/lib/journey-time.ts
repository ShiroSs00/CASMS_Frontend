export const SHIP_TIME_ZONE = 'Asia/Ho_Chi_Minh'

const TIME_ZONE_CITY_LABELS: Record<string, string> = {
  'Asia/Ho_Chi_Minh': 'Việt Nam',
  'Asia/Saigon': 'Việt Nam',
  'Asia/Bangkok': 'Bangkok',
  'Asia/Phnom_Penh': 'Phnom Penh',
  'Asia/Vientiane': 'Viêng Chăn',
  'Asia/Singapore': 'Singapore',
  'Asia/Kuala_Lumpur': 'Kuala Lumpur',
  'Asia/Kuching': 'Kuching',
  'Asia/Jakarta': 'Jakarta',
  'Asia/Makassar': 'Makassar',
  'Asia/Jayapura': 'Jayapura',
  'Asia/Pontianak': 'Pontianak',
  'Asia/Manila': 'Manila',
  'Asia/Brunei': 'Brunei',
  'Asia/Yangon': 'Yangon',
  'Asia/Hong_Kong': 'Hồng Kông',
  'Asia/Macau': 'Ma Cao',
  'Asia/Taipei': 'Đài Bắc',
  'Asia/Shanghai': 'Thượng Hải',
  'Asia/Tokyo': 'Tokyo',
  'Asia/Seoul': 'Seoul',
  'Australia/Sydney': 'Sydney',
  'Australia/Melbourne': 'Melbourne',
  'Australia/Perth': 'Perth',
  'Pacific/Auckland': 'Auckland',
  'Europe/London': 'London',
  'UTC': 'UTC',
}

function formatUtcOffsetLabel(zone: string, referenceInstant: number): string | null {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      timeZoneName: 'shortOffset',
    }).formatToParts(new Date(referenceInstant))
    const raw = parts.find(part => part.type === 'timeZoneName')?.value ?? ''
    if (!raw) return null
    if (raw === 'GMT' || raw === 'UTC') return 'UTC+0'
    return raw.replace(/^GMT/, 'UTC')
  } catch {
    return null
  }
}

/**
 * Normalize a canonical IANA timezone ID into a consistent Vietnamese display label
 * (e.g. Asia/Makassar -> "Giờ Makassar (UTC+8)"). Display-only; never mutates stored IANA IDs.
 */
export function formatTimeZoneLabel(
  timeZoneId: string | null | undefined,
  emptyLabel = 'Chưa có thông tin',
  referenceInstant: number = Date.now(),
): string {
  const trimmed = timeZoneId?.trim()
  if (!trimmed) return emptyLabel
  if (!validTimeZone(trimmed)) return trimmed
  if (trimmed === 'UTC' || trimmed === 'Etc/UTC') return 'Giờ quốc tế (UTC+0)'
  const offset = formatUtcOffsetLabel(trimmed, referenceInstant)
  const knownCity = TIME_ZONE_CITY_LABELS[trimmed]
  const fallbackCity = trimmed.includes('/')
    ? trimmed.split('/').slice(-1)[0].replaceAll('_', ' ')
    : trimmed
  const city = knownCity ?? fallbackCity
  return offset ? `Giờ ${city} (${offset})` : `Giờ ${city}`
}

export function validTimeZone(zone: string | null | undefined): zone is string {
  if (!zone) return false
  try { new Intl.DateTimeFormat('en', { timeZone: zone }).format(0); return true } catch { return false }
}

function zonedParts(instant: string | number, zone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(instant))
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)!.value
  const rawHour = get('hour')
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    // Guard against legacy ICU engines that emit "24" at midnight despite hourCycle: 'h23'.
    hour: rawHour === '24' ? '00' : rawHour,
    minute: get('minute'),
    second: get('second'),
  }
}

/** Format an instant as a wall clock YYYY-MM-DDTHH:mm:ss, independent of the browser time zone. */
export function zonedInput(instant: string | number, zone: string): string {
  if (!validTimeZone(zone)) throw new Error('Cảng chưa được cấu hình múi giờ hợp lệ.')
  const date = new Date(instant)
  if (!Number.isFinite(date.getTime())) throw new Error('Thời gian không hợp lệ.')
  const p = zonedParts(date.getTime(), zone)
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`
}

/** Resolve IANA offsets on the actual date; reject DST gaps and folds instead of guessing. */
export function wallTimeToInstant(value: string, zone: string): string {
  if (!validTimeZone(zone)) throw new Error('Cảng chưa được cấu hình múi giờ hợp lệ.')
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)) throw new Error('Nhập đầy đủ ngày và giờ hợp lệ.')
  const wall = value.length === 16 ? `${value}:00` : value
  // UTC is only a numeric representation of the input components here, not its meaning.
  const components = wall.split(/[-T:]/).map(Number)
  const numeric = Date.UTC(components[0], components[1] - 1, components[2], components[3], components[4], components[5])
  if (new Date(numeric).toISOString().slice(0, 19) !== wall) throw new Error('Ngày hoặc giờ không hợp lệ.')
  const offsets = new Set<number>()
  for (const hours of [-48, -24, -12, 0, 12, 24, 48]) {
    const probe = numeric + hours * 3600000
    const local = zonedInput(probe, zone).split(/[-T:]/).map(Number)
    offsets.add(Date.UTC(local[0], local[1] - 1, local[2], local[3], local[4], local[5]) - probe)
  }
  const matches = [...offsets].map(offset => numeric - offset).filter(candidate => zonedInput(candidate, zone) === wall)
  if (matches.length === 0) throw new Error('Giờ này không tồn tại do chuyển giờ mùa hè tại cảng. Chọn giờ khác.')
  if (matches.length > 1) throw new Error('Giờ này xảy ra hai lần do chuyển giờ mùa hè tại cảng. Chọn giờ không bị trùng.')
  return new Date(matches[0]).toISOString()
}

/** Format an instant as strict 24-hour HH:mm in the target IANA time zone (midnight = 00:00). */
export function formatTime24(instant: string | number, zone = SHIP_TIME_ZONE): string {
  if (!validTimeZone(zone) || !Number.isFinite(typeof instant === 'number' ? instant : Date.parse(instant))) {
    return 'Chưa có giờ hợp lệ'
  }
  const p = zonedParts(instant, zone)
  return `${p.hour}:${p.minute}`
}

/** Format an instant as YYYY-MM-DD business date in the target IANA time zone without browser-TZ rollover. */
export function formatIsoDateInZone(instant: string | number, zone = SHIP_TIME_ZONE): string {
  if (!validTimeZone(zone) || !Number.isFinite(typeof instant === 'number' ? instant : Date.parse(instant))) {
    return ''
  }
  const p = zonedParts(instant, zone)
  return `${p.year}-${p.month}-${p.day}`
}

/** Format an instant as strict 24-hour dd/MM/yyyy HH:mm in the target IANA time zone. */
export function formatDateTime24(instant: string | number, zone = SHIP_TIME_ZONE): string {
  if (!validTimeZone(zone) || !Number.isFinite(typeof instant === 'number' ? instant : Date.parse(instant))) {
    return 'Chưa có giờ hợp lệ'
  }
  const p = zonedParts(instant, zone)
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`
}

export function journeyTime(instant: string, zone = SHIP_TIME_ZONE): string {
  return formatDateTime24(instant, zone)
}

export type ParsedTime24 = {
  valid: boolean
  normalized: string
  empty: boolean
  hasSubMinutePrecision: boolean
  hour?: string
  minute?: string
  second?: string
  fraction?: string
}

function normalizeTimeParts(hour: string, minute: string, second?: string, rawFraction?: string): ParsedTime24 {
  const trimmedFraction = rawFraction ? rawFraction.replace(/0+$/, '') : ''
  const hasNonZeroSecond = Boolean(second && second !== '00')
  const hasNonZeroFraction = Boolean(trimmedFraction)
  const hasSubMinutePrecision = hasNonZeroSecond || hasNonZeroFraction
  const normalized = hasNonZeroFraction
    ? `${hour}:${minute}:${second ?? '00'}.${trimmedFraction}`
    : hasNonZeroSecond
      ? `${hour}:${minute}:${second}`
      : `${hour}:${minute}`
  return {
    valid: true,
    normalized,
    empty: false,
    hasSubMinutePrecision,
    hour,
    minute,
    ...(second !== undefined ? { second } : {}),
    ...(trimmedFraction ? { fraction: trimmedFraction } : {}),
  }
}

export function isValidTime24(value: string): boolean {
  const trimmed = value.trim()
  return /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?$/.test(trimmed)
}

/**
 * Precision-preserving normalizer for 24-hour clock strings.
 * - Normalizes "H:mm", "HHmm", "HH:mm:00", and "HH:mm:00.0+" to "HH:mm".
 * - Preserves non-zero seconds and non-zero fractional seconds (e.g. "15:00:30", "15:00:30.5").
 * - Never rolls over "24:00" to "00:00" and never mutates invalid input into a valid time.
 */
export function normalizeTime24Input(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  const parsed = parseDirectTime24Input(trimmed)
  return parsed.valid ? parsed.normalized : trimmed
}

/**
 * Strict direct user input parser for Time24Field and wall-clock adapters.
 * Accepts "08:30", "8:30", "0830", "08:30:00", "08:30:15", and "08:30:15.500".
 * Normalizes zero-second values to "HH:mm" while preserving non-zero seconds/fractional precision.
 * Explicitly rejects "24:00", "24:00:00", "12:60", invalid characters, and incomplete values.
 */
export function parseDirectTime24Input(raw: string | null | undefined): ParsedTime24 {
  const trimmed = (raw ?? '').trim()
  if (!trimmed) return { valid: true, normalized: '', empty: true, hasSubMinutePrecision: false }

  const full = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.(\d{1,9}))?)?$/.exec(trimmed)
  if (full) return normalizeTimeParts(full[1], full[2], full[3], full[4])

  const hmm = /^(\d):([0-5]\d)(?::([0-5]\d)(?:\.(\d{1,9}))?)?$/.exec(trimmed)
  if (hmm) return normalizeTimeParts(`0${hmm[1]}`, hmm[2], hmm[3], hmm[4])

  const compact4 = /^([01]\d|2[0-3])([0-5]\d)$/.exec(trimmed)
  if (compact4) return normalizeTimeParts(compact4[1], compact4[2])

  return { valid: false, normalized: trimmed, empty: false, hasSubMinutePrecision: false }
}

/**
 * Unified 24-hour display formatter.
 * Renders "HH:mm" when seconds are zero, preserves "HH:mm:ss[.fff]" when sub-minute precision is non-zero,
 * returns fallback for empty values, and returns trimmed raw text for invalid inputs without silent mutation.
 */
export function formatTime24Display(value: string | null | undefined, fallback = ''): string {
  const trimmed = (value ?? '').trim()
  if (!trimmed) return fallback
  const parsed = parseDirectTime24Input(trimmed)
  return parsed.valid ? parsed.normalized : trimmed
}

/**
 * Compares two 24-hour time values by canonical precision.
 * Equivalent zero-second values ("15:00" and "15:00:00") are equal;
 * different sub-minute precision ("15:00" and "15:00:30") are not equal.
 */
export function isSameTime24Value(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = parseDirectTime24Input(a)
  const right = parseDirectTime24Input(b)
  if (left.empty && right.empty) return true
  if (left.valid && right.valid) return left.normalized === right.normalized
  return (a ?? '').trim() === (b ?? '').trim()
}

export function formatVietnameseDate(isoDate: string | null | undefined): string {
  const clean = (isoDate ?? '').trim()
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean)
  if (!match) return ''
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const check = new Date(Date.UTC(year, month - 1, day))
  if (
    check.getUTCFullYear() !== year
    || check.getUTCMonth() + 1 !== month
    || check.getUTCDate() !== day
  ) {
    return ''
  }
  return `${match[3]}/${match[2]}/${match[1]}`
}

/**
 * Locale-independent Vietnamese date input parser.
 * Accepts dd/MM/yyyy, d/M/yyyy, dd-MM-yyyy, or YYYY-MM-DD and normalizes to YYYY-MM-DD.
 * Rejects impossible calendar dates (e.g. 31/02/2026).
 */
export function parseVietnameseDateInput(raw: string): {
  valid: boolean
  iso: string
  empty: boolean
} {
  const trimmed = raw.trim()
  if (!trimmed) return { valid: true, iso: '', empty: true }

  let year: number
  let month: number
  let day: number

  const vnMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(trimmed)
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed)
  if (vnMatch) {
    day = Number(vnMatch[1])
    month = Number(vnMatch[2])
    year = Number(vnMatch[3])
  } else if (isoMatch) {
    year = Number(isoMatch[1])
    month = Number(isoMatch[2])
    day = Number(isoMatch[3])
  } else {
    return { valid: false, iso: '', empty: false }
  }

  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return { valid: false, iso: '', empty: false }
  }
  const check = new Date(Date.UTC(year, month - 1, day))
  if (
    check.getUTCFullYear() !== year
    || check.getUTCMonth() + 1 !== month
    || check.getUTCDate() !== day
  ) {
    return { valid: false, iso: '', empty: false }
  }
  const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  return { valid: true, iso, empty: false }
}

export function parseWallDateTime(value: string): { date: string; time: string; seconds?: string } {
  if (!value) return { date: '', time: '' }
  const [date = '', rawTime = ''] = value.split('T')
  const parsed = parseDirectTime24Input(rawTime)
  if (parsed.valid && !parsed.empty && parsed.hour && parsed.minute) {
    const seconds = parsed.hasSubMinutePrecision
      ? `${parsed.second ?? '00'}${parsed.fraction ? `.${parsed.fraction}` : ''}`
      : undefined
    return { date, time: `${parsed.hour}:${parsed.minute}`, seconds }
  }
  return { date, time: normalizeTime24Input(rawTime) }
}

export function combineWallDateTime(date: string, time: string, preservedSeconds?: string): string {
  const cleanDate = date.trim()
  const cleanTime = normalizeTime24Input(time)
  if (!cleanDate && !cleanTime) return ''
  if (!cleanDate) return ''
  if (!cleanTime) return `${cleanDate}T`
  if (
    preservedSeconds
    && !/^00(?:\.0+)?$/.test(preservedSeconds)
    && /^([01]\d|2[0-3]):[0-5]\d$/.test(cleanTime)
  ) {
    return `${cleanDate}T${cleanTime}:${preservedSeconds}`
  }
  return `${cleanDate}T${cleanTime}`
}

export function addCalendarDays(date: string, count: number): string {
  return new Date(Date.parse(date) + count * 86400000).toISOString().slice(0, 10)
}
