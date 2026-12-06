import { apiRequest } from '@/shared/api'
import { decodeFixedReservations, decodeRosterPage, decodeRosterRequest, type RosterPage, type RosterRequest } from './model'

export type EligibleAssignee = { userId: string; username: string; fullName: string | null }

export type ServiceOperationalWindow = {
  id: string; cruiseId: string; serviceId: string; serviceName: string; requiresSchedule: boolean;
  startsAt: string; endsAt: string; requiredStaffCount: number; status: string;
  portName?: string | null; timeZoneId?: string | null
}
export async function createOperationalWindow(cruiseId: string, revision: number, body: {
  serviceId: string; cruiseStopId: string | null; startsAt: string; endsAt: string; requiredStaffCount: number; notes: string | null
}) {
  return apiRequest<ServiceOperationalWindow>(`/cruise-plans/${encodeURIComponent(cruiseId)}/operational-windows`, { method: 'POST', ifMatch: revision, body })
}

const root = (cruiseId: string) => `/cruise-plans/${encodeURIComponent(cruiseId)}/operational-windows`
const slots = (cruiseId: string, windowId: string) => `${root(cruiseId)}/${encodeURIComponent(windowId)}/reservation-slots`
const rosterRoot = (cruiseId: string, scheduleId: string) =>
  `/servicepackage/cruises/${encodeURIComponent(cruiseId)}/schedules/${encodeURIComponent(scheduleId)}/requests`

export const fixedReservationsApi = {
  async windows(cruiseId: string, signal?: AbortSignal) {
    const rows = await apiRequest<ServiceOperationalWindow[]>(root(cruiseId), { signal })
    if (!Array.isArray(rows) || rows.some(row => !row || typeof row.id !== 'string' || row.cruiseId !== cruiseId
      || typeof row.serviceId !== 'string' || typeof row.serviceName !== 'string' || typeof row.requiresSchedule !== 'boolean'
      || !Number.isFinite(Date.parse(row.startsAt)) || !Number.isFinite(Date.parse(row.endsAt))
      || Date.parse(row.endsAt) <= Date.parse(row.startsAt) || typeof row.status !== 'string')) {
      throw new Error('Chưa đọc được khung mở cửa của chuyến. Vui lòng tải lại.')
    }
    return rows
  },
  async list(cruiseId: string, windowId: string, signal?: AbortSignal) {
    return decodeFixedReservations(await apiRequest<unknown>(slots(cruiseId, windowId), { signal }))
  },
  async preview(cruiseId: string, windowId: string, signal?: AbortSignal) {
    return decodeFixedReservations(await apiRequest<unknown>(slots(cruiseId, windowId) + '/preview', { signal }), true)
  },
  async generate(cruiseId: string, windowId: string, location: string, regenerate = false) {
    const trimmed = location.trim()
    if (!trimmed || trimmed.length > 250) {
      throw new Error('Địa điểm phục vụ phải từ 1 đến 250 ký tự.')
    }
    return decodeFixedReservations(
      await apiRequest<unknown>(slots(cruiseId, windowId), { method: 'POST', body: { location: trimmed, regenerate } }),
      !regenerate,
    )
  },
  async setOpen(cruiseId: string, windowId: string, slotId: string, body: { open: boolean; slotCapacity?: number }) {
    const payload: { open: boolean; slotCapacity?: number } = body.open
      ? { open: true, ...(body.slotCapacity != null ? { slotCapacity: body.slotCapacity } : {}) }
      : { open: false }
    const value = await apiRequest<unknown>(`${slots(cruiseId, windowId)}/${encodeURIComponent(slotId)}/booking-status`, { method: 'PUT', body: payload })
    const updated = decodeFixedReservations([value])[0]
    if (updated.id !== slotId || updated.status !== (body.open ? 'OPEN' : 'CLOSED')
      || (body.open && body.slotCapacity != null && updated.capacity !== body.slotCapacity)) {
      throw new Error('Chưa xác nhận được trạng thái lượt đặt vừa cập nhật. Vui lòng tải lại danh sách.')
    }
    return updated
  },
  async roster(cruiseId: string, scheduleId: string, page = 0, size = 20, signal?: AbortSignal): Promise<RosterPage> {
    const safePage = Math.max(0, Math.trunc(page))
    const safeSize = Math.min(100, Math.max(1, Math.trunc(size)))
    return decodeRosterPage(await apiRequest<unknown>(rosterRoot(cruiseId, scheduleId), { query: { page: safePage, size: safeSize }, signal }))
  },
  async markNoShow(cruiseId: string, scheduleId: string, requestId: string): Promise<RosterRequest> {
    const updated = decodeRosterRequest(await apiRequest<unknown>(
      `${rosterRoot(cruiseId, scheduleId)}/${encodeURIComponent(requestId)}/no-show`,
      { method: 'POST' },
    ))
    if (updated.id !== requestId || updated.status !== 'NO_SHOW' || !updated.noShowAt) {
      throw new Error('Chưa xác nhận được trạng thái khách không đến. Tải lại danh sách để kiểm tra.')
    }
    return updated
  },
  async assignRequest(requestId: string, assignedUserId: string): Promise<RosterRequest> {
    const updated = decodeRosterRequest(await apiRequest<unknown>(
      `/servicepackage/requests/${encodeURIComponent(requestId)}/actions/assign`,
      { method: 'POST', body: { assignedUserId } },
    ))
    if (updated.id !== requestId || updated.assignedUserId !== assignedUserId) {
      throw new Error('Chưa xác nhận được phân công nhân viên. Tải lại danh sách để kiểm tra.')
    }
    return updated
  },
  async eligibleAssignees(cruiseId: string, signal?: AbortSignal): Promise<EligibleAssignee[]> {
    const rows = await apiRequest<unknown>(`/cruise/${encodeURIComponent(cruiseId)}/staff`, { signal })
    if (!Array.isArray(rows)) throw new Error('Không đọc được danh sách nhân viên của chuyến.')
    const seen = new Set<string>()
    const result: EligibleAssignee[] = []
    for (const raw of rows) {
      if (!raw || typeof raw !== 'object') continue
      const r = raw as Record<string, unknown>
      if (r.status !== 'ACTIVE' || r.roleInCruise !== 'ONBOARD_STAFF' || typeof r.userId !== 'string' || typeof r.username !== 'string') continue
      if (seen.has(r.userId)) continue
      seen.add(r.userId)
      result.push({ userId: r.userId, username: r.username, fullName: typeof r.fullName === 'string' && r.fullName.trim() ? r.fullName.trim() : null })
    }
    return result
  },
}
