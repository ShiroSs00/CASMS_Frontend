import { ApiError, apiRequest } from '@/shared/api'
import { CABIN_ONLY_MAX_PASSENGERS_PER_ROOM } from '../model/booking-cabin-selection'
import { personGroup } from '../model/booking-party'
import type { AvailableCabin, BookingPersonDraft } from './real-booking-api'
import type { Quote } from './quote-contract'

export type CabinPricePreviewRoomInput = {
  cabinId: string
  passengerCount: number
}

export type CabinPricePreviewRequest = {
  cruiseId: string
  rooms: CabinPricePreviewRoomInput[]
}

export type CabinPricePreviewRoom = {
  cabinId: string
  cabinType: string
  passengerCount: number
  roomAmountVnd: number
}

export type CabinPricePreviewResponse = {
  cruiseId: string
  currency: 'VND'
  approvedRevision: number
  rooms: CabinPricePreviewRoom[]
  roomSubtotalVnd: number
}

const MAX_PREVIEW_ROOMS = 50
const invalidPreview = () => new ApiError('Chưa xác minh được giá phòng dự kiến từ máy chủ. Vui lòng tải lại trước khi tiếp tục.', 502)

function parsePositiveMoney(value: unknown): number {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) throw invalidPreview()
    return value
  }
  if (typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim())) {
    const parsed = Number(value.trim())
    if (!Number.isFinite(parsed) || parsed <= 0) throw invalidPreview()
    return parsed
  }
  throw invalidPreview()
}

export function buildCabinPricePreviewRequest(
  cruiseId: string,
  passengers: BookingPersonDraft[],
): CabinPricePreviewRequest {
  if (!cruiseId || !passengers.length) {
    throw new ApiError('Cần chọn chuyến khởi hành và ít nhất một hành khách trước khi xem giá phòng.', 422, 'CABIN_PREVIEW_INVALID')
  }
  const counts = new Map<string, number>()
  const owners = new Map<string, string>()
  passengers.forEach((person) => {
    if (person.cabinSelectionMode === 'CATEGORY_HOLD') {
      throw new ApiError('Chuyến bán phòng độc lập không hỗ trợ giữ chỗ theo hạng.', 422, 'CABIN_PREVIEW_INVALID')
    }
    const cabinId = person.cabinId.trim()
    if (!cabinId) {
      throw new ApiError('Cần chọn phòng cụ thể cho tất cả hành khách trước khi xem giá phòng.', 422, 'CABIN_PREVIEW_INVALID')
    }
    const group = personGroup(person)
    const existingOwner = owners.get(cabinId)
    if (existingOwner && existingOwner !== group) {
      throw new ApiError('Hai nhóm khách độc lập không thể chọn chung một phòng.', 422, 'CABIN_ROOM_DUPLICATE')
    }
    owners.set(cabinId, group)
    counts.set(cabinId, (counts.get(cabinId) ?? 0) + 1)
  })
  if (counts.size < 1 || counts.size > MAX_PREVIEW_ROOMS) {
    throw new ApiError(`Số phòng xem trước phải từ 1 đến ${MAX_PREVIEW_ROOMS} phòng.`, 422, 'CABIN_PREVIEW_INVALID')
  }
  const rooms: CabinPricePreviewRoomInput[] = []
  for (const [cabinId, passengerCount] of counts.entries()) {
    if (passengerCount < 1 || passengerCount > CABIN_ONLY_MAX_PASSENGERS_PER_ROOM) {
      throw new ApiError(`Mỗi phòng độc lập nhận tối đa ${CABIN_ONLY_MAX_PASSENGERS_PER_ROOM} hành khách.`, 422, 'CABIN_OVERCAPACITY')
    }
    rooms.push({ cabinId, passengerCount })
  }
  return { cruiseId, rooms }
}

export function cabinPricePreviewSelectionKey(request: CabinPricePreviewRequest): string {
  const sorted = [...request.rooms].sort((a, b) => a.cabinId.localeCompare(b.cabinId))
  return JSON.stringify({ cruiseId: request.cruiseId, rooms: sorted })
}

export function decodeCabinPricePreview(
  value: unknown,
  request: CabinPricePreviewRequest,
  cabins?: AvailableCabin[] | null,
): CabinPricePreviewResponse {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalidPreview()
  const row = value as Record<string, unknown>
  if (row.cruiseId !== request.cruiseId || row.currency !== 'VND') throw invalidPreview()
  if (typeof row.approvedRevision !== 'number' || !Number.isSafeInteger(row.approvedRevision) || row.approvedRevision < 0) {
    throw invalidPreview()
  }
  if (!Array.isArray(row.rooms) || row.rooms.length !== request.rooms.length) throw invalidPreview()
  const expectedByCabin = new Map(request.rooms.map(r => [r.cabinId, r.passengerCount]))
  const seen = new Set<string>()
  let computedSubtotal = 0
  const rooms: CabinPricePreviewRoom[] = row.rooms.map(raw => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw invalidPreview()
    const item = raw as Record<string, unknown>
    const cabinId = typeof item.cabinId === 'string' && item.cabinId ? item.cabinId : null
    const cabinType = typeof item.cabinType === 'string' && item.cabinType ? item.cabinType : null
    const passengerCount = item.passengerCount
    if (!cabinId || !cabinType || seen.has(cabinId)) throw invalidPreview()
    if (typeof passengerCount !== 'number' || !Number.isSafeInteger(passengerCount) || expectedByCabin.get(cabinId) !== passengerCount) {
      throw invalidPreview()
    }
    const sourceCabin = cabins?.find(c => c.cabinId === cabinId)
    if (sourceCabin && sourceCabin.cabinType !== cabinType) throw invalidPreview()
    const roomAmountVnd = parsePositiveMoney(item.roomAmountVnd)
    seen.add(cabinId)
    computedSubtotal += roomAmountVnd
    return { cabinId, cabinType, passengerCount, roomAmountVnd }
  })
  const roomSubtotalVnd = parsePositiveMoney(row.roomSubtotalVnd)
  if (Math.abs(roomSubtotalVnd - computedSubtotal) > 0.0001) throw invalidPreview()
  return {
    cruiseId: request.cruiseId,
    currency: 'VND',
    approvedRevision: row.approvedRevision,
    rooms,
    roomSubtotalVnd,
  }
}

export async function requestCabinPricePreview(
  cruiseId: string,
  passengers: BookingPersonDraft[],
  options?: { signal?: AbortSignal; cabins?: AvailableCabin[] | null },
): Promise<CabinPricePreviewResponse> {
  const req = buildCabinPricePreviewRequest(cruiseId, passengers)
  const raw = await apiRequest<unknown>('/booking/cabin-price-preview', {
    method: 'POST',
    body: req,
    signal: options?.signal,
  })
  return decodeCabinPricePreview(raw, req, options?.cabins)
}

export function reconcilePreviewWithQuote(
  preview: CabinPricePreviewResponse,
  quote: Quote,
): { matched: boolean; reason?: string } {
  if (quote.cruiseId !== preview.cruiseId || quote.currency !== 'VND' || !quote.lineItems?.length) {
    return { matched: false, reason: 'Báo giá chính thức không khớp chuyến hoặc tiền tệ đã xem trước.' }
  }
  const byCabin = new Map<string, { count: number; total: number; revision: number | null; cabinType: string | null }>()
  for (const line of quote.lineItems) {
    if (!line.cabinId || line.roomRateApprovalRevision == null) {
      return { matched: false, reason: 'Báo giá chính thức thiếu căn cứ phiên bản giá phòng đã phê duyệt.' }
    }
    if (line.roomRateApprovalRevision !== preview.approvedRevision) {
      return { matched: false, reason: 'Phiên bản giá phòng đã thay đổi giữa bước xem trước và báo giá chính thức. Vui lòng rà soát lại báo giá mới.' }
    }
    const current = byCabin.get(line.cabinId) ?? { count: 0, total: 0, revision: line.roomRateApprovalRevision, cabinType: line.cabinType }
    current.count += 1
    current.total += line.cabinPrice ?? 0
    byCabin.set(line.cabinId, current)
  }
  if (byCabin.size !== preview.rooms.length) {
    return { matched: false, reason: 'Danh sách phòng trong báo giá không khớp bước xem trước.' }
  }
  let quoteRoomSubtotal = 0
  for (const room of preview.rooms) {
    const quoted = byCabin.get(room.cabinId)
    if (!quoted || quoted.count !== room.passengerCount || quoted.cabinType !== room.cabinType) {
      return { matched: false, reason: 'Thông tin phòng hoặc số khách trong báo giá không khớp bước xem trước.' }
    }
    if (Math.abs(quoted.total - room.roomAmountVnd) > 0.0001) {
      return { matched: false, reason: 'Giá phòng trong báo giá đã thay đổi so với bước xem trước. Vui lòng rà soát lại báo giá mới.' }
    }
    quoteRoomSubtotal += quoted.total
  }
  if (Math.abs(quoteRoomSubtotal - preview.roomSubtotalVnd) > 0.0001) {
    return { matched: false, reason: 'Tổng giá phòng trong báo giá không khớp bước xem trước.' }
  }
  if (quote.subtotalCabinAmount != null && Math.abs(quote.subtotalCabinAmount - preview.roomSubtotalVnd) > 0.0001) {
    return { matched: false, reason: 'Tạm tính giá phòng trong báo giá không khớp bước xem trước.' }
  }
  return { matched: true }
}
