import { apiRequest } from '@/shared/api'

export type ServiceSlot = {
  responsibleUserId?: string | null
  shipName?: string | null
  portName?: string | null
  timeZoneId?: string | null
  cruiseId?: string | null
  cruiseStopId?: string | null
  cruiseName?: string | null
  id: string
  serviceId: string
  startsAt: string
  endsAt: string
  location: string
  capacity: number
  remainingCapacity: number
  status: string
}

export type ServiceOperationalWindow = {
  id: string
  cruiseId: string
  cruiseName?: string | null
  serviceId: string
  serviceName: string
  requiresSchedule: boolean
  cruiseStopId?: string | null
  portName?: string | null
  timeZoneId?: string | null
  startsAt: string
  endsAt: string
  requiredStaffCount: number
  status: string
  notes?: string | null
}

export async function serviceSlots(serviceId: string, signal?: AbortSignal) {
  const rows = await apiRequest<ServiceSlot[]>(`/servicepackage/services/${encodeURIComponent(serviceId)}/schedules`, { signal })
  if (!Array.isArray(rows) || rows.some(row => !row || typeof row.id !== 'string' || !row.id || row.serviceId !== serviceId || typeof row.location !== 'string'
    || !Number.isFinite(Date.parse(row.startsAt)) || !Number.isFinite(Date.parse(row.endsAt)) || Date.parse(row.endsAt) <= Date.parse(row.startsAt)
    || !Number.isSafeInteger(row.capacity) || row.capacity < 1 || !Number.isSafeInteger(row.remainingCapacity) || row.remainingCapacity < 0 || row.remainingCapacity > row.capacity
    || row.status !== 'OPEN') || new Set(rows.map(row => row.id)).size !== rows.length) throw new Error('Không đọc được lịch dịch vụ.')
  return rows
}

export async function serviceOperationalWindows(serviceId: string, signal?: AbortSignal) {
  const rows = await apiRequest<ServiceOperationalWindow[]>(
    `/servicepackage/services/${encodeURIComponent(serviceId)}/operational-windows`,
    { signal },
  )
  if (!Array.isArray(rows)) throw new Error('Không đọc được khung giờ vận hành của dịch vụ.')
  return rows
}

export async function createOperationalWindow(
  cruiseId: string,
  ifMatch: number,
  body: {
    serviceId: string
    cruiseStopId: string | null
    startsAt: string
    endsAt: string
    requiredStaffCount: number
    notes: string | null
  },
) {
  return apiRequest<ServiceOperationalWindow>(
    `/cruise-plans/${encodeURIComponent(cruiseId)}/operational-windows`,
    { method: 'POST', ifMatch, body },
  )
}

export async function removeOperationalWindow(cruiseId: string, windowId: string, ifMatch: number) {
  return apiRequest<void>(
    `/cruise-plans/${encodeURIComponent(cruiseId)}/operational-windows/${encodeURIComponent(windowId)}`,
    { method: 'DELETE', ifMatch },
  )
}
