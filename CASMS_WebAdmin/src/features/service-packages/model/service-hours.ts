export type ServiceOperatingWindow = { startsAt: string; endsAt: string }
export type ServiceOperatingPeriod = 'DAYTIME' | 'EVENING' | 'NIGHTTIME'
export const operatingPeriodLabels: Record<ServiceOperatingPeriod, string> = { DAYTIME: 'Ban ngày', EVENING: 'Buổi tối', NIGHTTIME: 'Ban đêm' }
const clock = /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?$/

export function normalizeOperatingClock(value: string): string {
  const [time, fraction] = value.split('.')
  const hms = time.length === 5 ? `${time}:00` : time
  if (!fraction) return hms
  const trimmed = fraction.replace(/0+$/, '')
  return trimmed ? `${hms}.${trimmed}` : hms
}

function clockNanosOfDay(value: string): bigint {
  const normalized = normalizeOperatingClock(value)
  const [hms, fraction = ''] = normalized.split('.')
  const [hours, minutes, seconds] = hms.split(':').map(Number)
  const totalSeconds = BigInt(hours * 3600 + minutes * 60 + seconds)
  const nanos = BigInt(fraction.padEnd(9, '0'))
  return totalSeconds * 1_000_000_000n + nanos
}

export function compareOperatingClock(a: string, b: string): number {
  const diff = clockNanosOfDay(a) - clockNanosOfDay(b)
  return diff < 0n ? -1 : diff > 0n ? 1 : 0
}

export function isOvernightWindow(window: ServiceOperatingWindow): boolean {
  return Boolean(
    clock.test(window.startsAt)
    && clock.test(window.endsAt)
    && compareOperatingClock(window.endsAt, window.startsAt) < 0,
  )
}

export function formatOperatingClock(value: string): string {
  if (!clock.test(value)) return value
  const normalized = normalizeOperatingClock(value)
  return normalized.length === 8 && normalized.endsWith(':00') ? normalized.slice(0, 5) : normalized
}

export function validOperatingWindows(value: unknown): value is ServiceOperatingWindow[] | null | undefined {
  return value == null || Array.isArray(value) && value.every(row =>
    Boolean(row)
    && typeof row.startsAt === 'string'
    && typeof row.endsAt === 'string'
    && clock.test(row.startsAt)
    && clock.test(row.endsAt)
    && compareOperatingClock(row.startsAt, row.endsAt) !== 0,
  )
}

export function sameOperatingWindows(a: ServiceOperatingWindow[] | null | undefined, b: ServiceOperatingWindow[] | null) {
  return a == null || b == null
    ? a == null && b == null
    : a.length === b.length && a.every((row, index) =>
      compareOperatingClock(row.startsAt, b[index].startsAt) === 0
      && compareOperatingClock(row.endsAt, b[index].endsAt) === 0,
    )
}

export function isServiceHoursRestricted(windows: ServiceOperatingWindow[] | null | undefined, periods?: ServiceOperatingPeriod[] | null) {
  return windows != null ? windows.length > 0 : Boolean(periods?.length && periods.length < 3)
}

export function serviceHoursLabel(windows: ServiceOperatingWindow[] | null | undefined, periods?: ServiceOperatingPeriod[] | null) {
  if (windows != null) {
    return windows.length
      ? windows.map(row => `${formatOperatingClock(row.startsAt)}–${formatOperatingClock(row.endsAt)}${isOvernightWindow(row) ? ' (qua đêm)' : ''}`).join(', ')
      : 'Không giới hạn'
  }
  return periods?.length && periods.length < 3
    ? periods.map(value => operatingPeriodLabels[value]).join(', ')
    : 'Không giới hạn'
}
