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

export function autoFormatVnDateTime(raw: string): string {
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
