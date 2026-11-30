import { ApiError, apiRequest } from '@/shared/api'
import { journeyTime, validTimeZone, zonedInput } from '@/shared/lib/journey-time'
import { type ExcursionFormValues, type ShoreExcursion } from '../model/shore-excursion'

export type StopOption = { isDisembarkation?:boolean; disembarkationStartsAt?:string|null; disembarkationEndsAt?:string|null; cruiseStopId: string; cruiseId?:string|null; timeZoneId?:string|null; portTimeZoneId?:string|null; portName?:string|null; label: string; plannedArrival: string; plannedDeparture: string; allAboardTime?: string | null; arrivalMethod?: string | null; tenderTransferMinutes?: number | null }
export type SupplierOption = { supplierId: string; supplierName: string; status: string; verificationStatus: string }
export type DestinationOption = { destinationId: string; destinationName: string; country?: string | null; status?: string | null }
async function plans(signal?: AbortSignal) {
  const items: { itineraryId: string; itineraryName: string;cruiseId?:string|null }[] = []
  for (let page = 0, count = 1; page < count; page++) {
    const data = await apiRequest<{ content: { itineraryId: string; itineraryName: string;cruiseId?:string|null }[]; totalPages: number }>('/itineraries', { query: { page, size: 100 }, signal })
    if (!data || !Array.isArray(data.content) || !Number.isSafeInteger(data.totalPages) || data.content.some(item => !item?.itineraryId || !item.itineraryName)) throw new Error('Danh sách lịch trình không đầy đủ.')
    items.push(...data.content); count = data.totalPages
  }
  return items
}
export const excursionContextApi = {
  async suppliers(signal?: AbortSignal) {
    const data = await apiRequest<SupplierOption[]>('/suppliers', { signal })
    if (!Array.isArray(data) || data.some(item => !item?.supplierId || !item.supplierName || typeof item.status !== 'string' || typeof item.verificationStatus !== 'string')) throw new Error('Danh sách nhà cung cấp không đầy đủ.')
    return data
  },
  async destinations(signal?: AbortSignal): Promise<DestinationOption[]> {
    const data = await apiRequest<DestinationOption[]>('/destinations', { signal })
    return Array.isArray(data) ? data.filter(item => Boolean(item?.destinationId && item?.destinationName)) : []
  },
  async activeDestinations(signal?: AbortSignal): Promise<DestinationOption[]> {
    const data = await apiRequest<DestinationOption[]>('/destinations/active', { signal })
    return Array.isArray(data) ? data.filter(item => Boolean(item?.destinationId && item?.destinationName)) : []
  },
  async stops(signal?: AbortSignal,cruiseId?:string): Promise<StopOption[]> {
    const [itineraries, ports] = await Promise.all([plans(signal), apiRequest<{ portId: string; portName: string; timeZoneId?: string | null }[]>('/ports/active', { signal })])
    if (!Array.isArray(ports)) throw new Error('Không đọc được tên cảng.')
    const targets = itineraries.filter(item => !cruiseId || item.cruiseId === cruiseId)
    const settled = await Promise.allSettled(targets.map(async itinerary => {
      const rows = await apiRequest<(Omit<StopOption, 'label'> & { portId: string; stopOrder: number })[]>(`/cruise-stops/by-itinerary/${encodeURIComponent(itinerary.itineraryId)}`, { signal })
      if (!Array.isArray(rows)) return [] as StopOption[]
      return rows
        .filter(item => Boolean(item?.cruiseStopId) && Number.isFinite(Date.parse(item.plannedArrival)) && Number.isFinite(Date.parse(item.plannedDeparture)))
        .map(item => {
          const port = ports.find(port => port.portId === item.portId)
          const zone = item.portTimeZoneId ?? port?.timeZoneId
          const portLabel = item.portName ?? port?.portName ?? 'Chưa tải được tên cảng'
          return { ...item, cruiseId: itinerary.cruiseId, timeZoneId: zone,
            label: `${itinerary.itineraryName} · Lần ghé ${item.stopOrder ?? 'chưa có thứ tự'} · ${portLabel}` }
        })
    }))
    const failed = settled.find(result => {
      if (result.status !== 'rejected') return false
      if (!cruiseId && result.reason instanceof ApiError && (result.reason.status === 403 || result.reason.status === 404)) {
        return false
      }
      return true
    })
    if (failed?.status === 'rejected') throw failed.reason
    return settled
      .flatMap(result => result.status === 'fulfilled' ? result.value : [])
      .sort((a, b) => Date.parse(b.plannedArrival) - Date.parse(a.plannedArrival))
  },
}

export function excursionFinalPortBlocker(stop:StopOption|undefined) {
  if (!stop?.isDisembarkation) return ''
  const start=Date.parse(stop.disembarkationStartsAt??''),arrival=Date.parse(stop.plannedArrival)
  if (!Number.isFinite(start)||!Number.isFinite(arrival)) return 'Cần nhập giờ trả khách trước khi thêm tour.'
  return start-arrival<120*60000?'Không đủ 2 giờ trước khi trả khách.':''
}

export function excursionWindow(stop: StopOption | undefined) {
  if (!stop || excursionFinalPortBlocker(stop)) return null
  const earliestStart = Date.parse(stop.plannedArrival) + Math.max(0, stop.tenderTransferMinutes ?? 0) * 60000
  const portDeadline = Date.parse(stop.allAboardTime || stop.plannedDeparture)
  const disembarkation = Date.parse(stop.disembarkationStartsAt ?? '')
  const returnDeadline = Number.isFinite(disembarkation) ? Math.min(portDeadline,disembarkation) : portDeadline
  return Number.isFinite(earliestStart) && Number.isFinite(returnDeadline) && returnDeadline > earliestStart ? { earliestStart, returnDeadline } : null
}

export function validateExcursionWindow(start: string, end: string, stop: StopOption | undefined, checkTimingPolicy = true): Partial<Record<keyof ExcursionFormValues, string>> {
  if (!stop) return { cruiseStopId: 'Chọn điểm dừng từ danh sách đã tải.' }
  if (!validTimeZone(stop.timeZoneId)) return { cruiseStopId: 'Cảng chưa có múi giờ hợp lệ.' }
  const zone = stop.timeZoneId
  const window = excursionWindow(stop)
  if (!window) return { cruiseStopId: 'Điểm dừng chưa có khung giờ tham quan hợp lệ. Cần cập nhật giờ lưu cảng và trung chuyển.' }
  const errors: Partial<Record<keyof ExcursionFormValues, string>> = {}
  const startMs = Date.parse(start), endMs = Date.parse(end)
  if (startMs < window.earliestStart || startMs >= window.returnDeadline) errors.startTime = `Bắt đầu từ ${journeyTime(new Date(window.earliestStart).toISOString(), zone)} và trước hạn trở về.`
  if (endMs >= window.returnDeadline) errors.plannedReturnTime = `Phải trở về trước ${journeyTime(new Date(window.returnDeadline).toISOString(), zone)}.`
  else if (checkTimingPolicy && Number.isFinite(startMs) && Number.isFinite(endMs)) {
    if (endMs - startMs <= 60 * 60000) errors.plannedReturnTime = 'Thời lượng tour phải lớn hơn 60 phút.'
    else if (endMs > window.returnDeadline - 60 * 60000) errors.plannedReturnTime = 'Tour phải trở về trước hạn cuối ít nhất 60 phút (dành cho thủ tục và hành lý).'
  }
  return errors
}

// Same source statuses and strict overlap boundaries as BE countScheduleConflicts.
export function scheduledExcursions(items: ShoreExcursion[], excludeId?: string) {
  return items.filter(item => item.shoreExcursionId !== excludeId && ['PLANNED', 'OPEN', 'FULL', 'CLOSED', 'IN_PROGRESS'].includes(item.status))
    .sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime))
}

export function suggestExcursionTimes(stop: StopOption | undefined, occupied: ShoreExcursion[]) {
  const window = excursionWindow(stop)
  const zone = stop?.timeZoneId
  if (!window || !validTimeZone(zone)) return null
  const minute = 60000
  const minDurationMs = 61 * minute
  let begin = Math.ceil(window.earliestStart / minute) * minute
  const latest = Math.floor((window.returnDeadline - 60 * minute) / minute) * minute
  const times = (end: number) => ({
    startTime: zonedInput(begin, zone).slice(0, 16),
    plannedReturnTime: zonedInput(end, zone).slice(0, 16),
    startInstant: new Date(begin).toISOString(),
    plannedReturnInstant: new Date(end).toISOString(),
  })
  for (const item of occupied) {
    const start = Date.parse(item.startTime), end = Date.parse(item.plannedReturnTime)
    if (end <= begin) continue
    const gapEnd = Math.min(latest, Math.floor(start / minute) * minute)
    if (gapEnd - begin >= minDurationMs) return times(gapEnd)
    begin = Math.max(begin, Math.ceil(end / minute) * minute)
  }
  return latest - begin >= minDurationMs ? times(latest) : null
}
