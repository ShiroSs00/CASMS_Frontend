export type ServiceOperatingWindow = { startsAt: string; endsAt: string }
export type ServiceOperatingPeriod = 'DAYTIME' | 'EVENING' | 'NIGHTTIME'
export const operatingPeriodLabels: Record<ServiceOperatingPeriod, string> = { DAYTIME:'Ban ngày', EVENING:'Buổi tối', NIGHTTIME:'Ban đêm' }
const clock = /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?$/
export function validOperatingWindows(value: unknown): value is ServiceOperatingWindow[] | null | undefined {
  return value == null || Array.isArray(value) && value.every(row => row && typeof row.startsAt === 'string' && typeof row.endsAt === 'string' && clock.test(row.startsAt) && clock.test(row.endsAt) && normalizeClock(row.startsAt) !== normalizeClock(row.endsAt))
}
function normalizeClock(value: string) { return value.length === 5 ? `${value}:00` : value.replace(/\.0+$/, '') }
export function sameOperatingWindows(a: ServiceOperatingWindow[] | null | undefined, b: ServiceOperatingWindow[] | null) {
  return a == null || b == null ? a == null && b == null : a.length === b.length && a.every((row,index) => normalizeClock(row.startsAt) === normalizeClock(b[index].startsAt) && normalizeClock(row.endsAt) === normalizeClock(b[index].endsAt))
}
export function isServiceHoursRestricted(windows: ServiceOperatingWindow[] | null | undefined, periods?: ServiceOperatingPeriod[] | null) {
  return windows != null ? windows.length > 0 : Boolean(periods?.length && periods.length < 3)
}
export function serviceHoursLabel(windows: ServiceOperatingWindow[] | null | undefined, periods?: ServiceOperatingPeriod[] | null) {
  if (windows != null) return windows.length ? windows.map(row => `${row.startsAt}–${row.endsAt}${row.endsAt < row.startsAt ? ' (qua đêm)' : ''}`).join(', ') : 'Không giới hạn giờ hoạt động'
  return periods?.length && periods.length < 3 ? periods.map(value => operatingPeriodLabels[value]).join(', ') : 'Không giới hạn giờ hoạt động'
}
