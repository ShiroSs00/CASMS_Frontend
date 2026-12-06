import { ApiError, apiRequest } from '@/shared/api'
import { isWholeVnd, roomLimit, type RoomRequest } from '../model/cabin-only-booking'

export type CabinPricePreview = {
  cruiseId: string
  currency: 'VND'
  approvedRevision: number
  rooms: (RoomRequest & { cabinType: string; roomAmountVnd: number })[]
  roomSubtotalVnd: number
}

export async function previewCabinPrices(cruiseId: string, rooms: RoomRequest[], signal: AbortSignal) {
  const expected = new Map(rooms.map(room => [room.cabinId, room.passengerCount]))
  if (!cruiseId || rooms.length < 1 || rooms.length > roomLimit || expected.size !== rooms.length
    || rooms.some(room => !room.cabinId || (room.passengerCount !== 1 && room.passengerCount !== 2))) {
    throw new ApiError('Kiểm tra lại danh sách phòng và số khách.', 422, 'CABIN_ONLY_SELECTION_INVALID')
  }
  const result = await apiRequest<CabinPricePreview>('/booking/cabin-price-preview', {
    method: 'POST', body: { cruiseId, rooms }, signal,
  })
  let subtotal = 0
  if (!result || result.cruiseId !== cruiseId || result.currency !== 'VND'
    || !Number.isSafeInteger(result.approvedRevision) || result.approvedRevision <= 0
    || !Array.isArray(result.rooms) || result.rooms.length !== expected.size
    || result.rooms.some(room => {
      if (!room || expected.get(room.cabinId) !== room.passengerCount || !expected.delete(room.cabinId)
        || typeof room.cabinType !== 'string' || !room.cabinType || !isWholeVnd(room.roomAmountVnd) || room.roomAmountVnd <= 0) return true
      subtotal += room.roomAmountVnd
      return !isWholeVnd(subtotal)
    }) || !isWholeVnd(result.roomSubtotalVnd) || subtotal !== result.roomSubtotalVnd) {
    throw new ApiError('Chưa xác minh được giá phòng tạm tính.', 502)
  }
  return result
}
