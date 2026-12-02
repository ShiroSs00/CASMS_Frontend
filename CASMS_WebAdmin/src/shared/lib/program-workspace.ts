export type PagedCollection<T> = {
  page: number
  pageSize: number
  totalItems: number
  totalPages: number
  startIndex: number
  endIndex: number
  items: T[]
}

export function paginateCollection<T>(
  items: readonly T[],
  requestedPage: number,
  pageSize = 10,
): PagedCollection<T> {
  const safeSize = Math.max(1, pageSize)
  const totalItems = items.length
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize))
  const page = Math.min(Math.max(1, requestedPage), totalPages)
  const start = (page - 1) * safeSize
  const slice = items.slice(start, start + safeSize)
  return {
    page,
    pageSize: safeSize,
    totalItems,
    totalPages,
    startIndex: totalItems === 0 ? 0 : start + 1,
    endIndex: totalItems === 0 ? 0 : start + slice.length,
    items: slice,
  }
}

/**
 * Explicit current-page selection helper (F00-T42).
 * Only toggles IDs visible on the current page, preserving cross-page selections without
 * silently selecting hidden records on other pages.
 */
export function togglePageSelection(
  currentSelected: ReadonlySet<string>,
  pageIds: readonly string[],
  selectPage: boolean,
): Set<string> {
  const next = new Set(currentSelected)
  for (const id of pageIds) {
    if (selectPage) next.add(id)
    else next.delete(id)
  }
  return next
}

export type SelectionScopeSummary = {
  selectedOnPage: number
  selectedAcrossPages: number
  allOnPageSelected: boolean
  pageCount: number
  totalFiltered: number
}

export function summarizeSelectionScope(
  selectedIds: ReadonlySet<string>,
  pageIds: readonly string[],
  totalFiltered: number,
): SelectionScopeSummary {
  const selectedOnPage = pageIds.filter(id => selectedIds.has(id)).length
  return {
    selectedOnPage,
    selectedAcrossPages: selectedIds.size,
    allOnPageSelected: pageIds.length > 0 && selectedOnPage === pageIds.length,
    pageCount: pageIds.length,
    totalFiltered,
  }
}

export type StopRef = {
  id: string
  name: string
  sequence?: number
  timeZoneId?: string | null
}

export type PortGroupedExcursions<T extends { id: string; cruiseStopId?: string | null; startsAt?: string }> = {
  key: string
  stopId: string | null
  sequence: number
  label: string
  timeZoneId: string | null
  items: T[]
}

/**
 * Groups shore excursions by itinerary port/stop while preserving stop sequence order
 * and start-time order within each stop (R07).
 */
export function groupExcursionsByPort<T extends { id: string; cruiseStopId?: string | null; startsAt?: string }>(
  excursions: readonly T[],
  stops: readonly StopRef[],
): PortGroupedExcursions<T>[] {
  const stopMap = new Map(stops.map(s => [s.id, s] as const))
  const groups = new Map<string, PortGroupedExcursions<T>>()

  for (const item of excursions) {
    const stop = item.cruiseStopId ? stopMap.get(item.cruiseStopId) : undefined
    const key = stop ? stop.id : '__unassigned__'
    const existing = groups.get(key)
    if (existing) {
      existing.items.push(item)
    } else {
      groups.set(key, {
        key,
        stopId: stop ? stop.id : null,
        sequence: stop?.sequence ?? Number.MAX_SAFE_INTEGER,
        label: stop
          ? `${stop.sequence != null ? `Chặng ${stop.sequence} · ` : ''}${stop.name}`
          : 'Chưa gắn chặng ghé cảng',
        timeZoneId: stop?.timeZoneId ?? null,
        items: [item],
      })
    }
  }

  return [...groups.values()]
    .sort((a, b) => a.sequence - b.sequence || a.label.localeCompare(b.label, 'vi'))
    .map(group => ({
      ...group,
      items: [...group.items].sort((a, b) => {
        const ta = a.startsAt ? Date.parse(a.startsAt) : Number.MAX_SAFE_INTEGER
        const tb = b.startsAt ? Date.parse(b.startsAt) : Number.MAX_SAFE_INTEGER
        return ta - tb
      }),
    }))
}

export type ScheduleStopRef = {
  clientKey: string
  portName?: string
  stopOrder: number
  arrivalDayNumber: number
  departureDayNumber: number
  plannedArrivalTime?: string | null
  plannedDepartureTime?: string | null
}

export type ScheduleEntryRef = {
  clientKey: string
  kind: string
  title: string
  stopClientKey?: string | null
  startDayNumber: number
  endDayNumber: number
  plannedStartTime?: string | null
  plannedEndTime?: string | null
}

export type PortTimelineGroup = {
  key: string
  label: string
  stopOrder: number
  dayRange: string
  windowLabel: string
  entries: ScheduleEntryRef[]
}

/**
 * Groups Trip Schedule entries (Activities & Shore Excursions) by port/stop while strictly
 * preserving existing stopOrder and day/time ordering (INT-01 / R07).
 */
export function buildTripPortTimeline(
  stops: readonly ScheduleStopRef[],
  entries: readonly ScheduleEntryRef[],
): PortTimelineGroup[] {
  const orderedStops = [...stops].sort((a, b) => a.stopOrder - b.stopOrder)
  const groups: PortTimelineGroup[] = orderedStops.map(stop => {
    const linked = entries
      .filter(e => e.stopClientKey === stop.clientKey)
      .sort((a, b) => a.startDayNumber - b.startDayNumber || (a.plannedStartTime ?? '').localeCompare(b.plannedStartTime ?? ''))
    const arr = (stop.plannedArrivalTime ?? '').slice(0, 5)
    const dep = (stop.plannedDepartureTime ?? '').slice(0, 5)
    return {
      key: stop.clientKey,
      label: `Chặng ${stop.stopOrder} · ${stop.portName || 'Cảng chưa đặt tên'}`,
      stopOrder: stop.stopOrder,
      dayRange: stop.arrivalDayNumber === stop.departureDayNumber
        ? `Ngày ${stop.arrivalDayNumber}`
        : `Ngày ${stop.arrivalDayNumber}–${stop.departureDayNumber}`,
      windowLabel: arr && dep ? `${arr}–${dep}` : 'Chưa có giờ cập/rời',
      entries: linked,
    }
  })

  const onboard = entries
    .filter(e => !e.stopClientKey || !orderedStops.some(s => s.clientKey === e.stopClientKey))
    .sort((a, b) => a.startDayNumber - b.startDayNumber || (a.plannedStartTime ?? '').localeCompare(b.plannedStartTime ?? ''))
  if (onboard.length > 0) {
    groups.push({
      key: '__onboard__',
      label: 'Trên tàu (Hoạt động & chương trình không gắn cảng)',
      stopOrder: Number.MAX_SAFE_INTEGER,
      dayRange: 'Trong hành trình',
      windowLabel: '24h (Giờ tàu)',
      entries: onboard,
    })
  }
  return groups
}
