export type ItineraryDayRole = 'DEPARTURE' | 'REGULAR' | 'ARRIVAL' | 'DEPARTURE_AND_ARRIVAL'

export function itineraryDayRole(number: number, total: number): ItineraryDayRole {
  if (total === 1) return 'DEPARTURE_AND_ARRIVAL'
  return number === 1 ? 'DEPARTURE' : number === total ? 'ARRIVAL' : 'REGULAR'
}

export const itineraryDayRoleLabels: Record<ItineraryDayRole, string> = {
  DEPARTURE: 'Ngày khởi hành', REGULAR: 'Ngày trong hành trình', ARRIVAL: 'Ngày kết thúc', DEPARTURE_AND_ARRIVAL: 'Chuyến trong ngày (Khởi hành & Trả khách)',
}

export type TemplateDepartureWindow = { earliestDeparture?: string | null; latestDeparture?: string | null }

const previewClock = (value: string | null | undefined) =>
  value ? (value.endsWith(':00') ? value.slice(0, 5) : value) : 'Chưa có giờ'

const windowClock = (value: string | null | undefined) => {
  if (!value) return null
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(value.trim())
  return match ? `${match[1]}:${match[2]}` : null
}

/** Format Day 1 template departure time or fallback departure window without inventing an exact sailing time. */
export function templateDepartureSummary(
  day: { plannedDepartureTime?: string | null },
  window?: TemplateDepartureWindow,
): string {
  if (day.plannedDepartureTime) return `${previewClock(day.plannedDepartureTime)} · Giờ Việt Nam`
  const earliest = windowClock(window?.earliestDeparture)
  const latest = windowClock(window?.latestDeparture)
  if (earliest && latest && earliest <= latest) return `Khung khởi hành ${earliest} – ${latest} (giờ Việt Nam)`
  return 'Chưa có giờ · Giờ Việt Nam'
}
