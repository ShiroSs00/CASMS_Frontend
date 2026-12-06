import type { AvailableCabin, BookingCruiseOption, BookingDetail, BookingDraft } from '../api/real-booking-api'
import type { CruisePackageCatalog } from '@/domain/cruise-package'

export const roomLimit = 50
export const isWholeVnd = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
export const isCabinUuid = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
export const cabinKey = (id: string) => 'CABIN:' + id
export const roomCapacity = (cabin: AvailableCabin) => Math.min(2, cabin.capacity)
export const isEmptyRoom = (cabin: AvailableCabin) => cabin.remainingCapacity === cabin.capacity && cabin.capacity <= 20
export const isPricedRoom = (cabin: AvailableCabin) =>
  isEmptyRoom(cabin) && Boolean(cabin.cabinType) && isCabinUuid(cabin.cabinId)
  && isWholeVnd(cabin.approvedRoomPriceVnd) && cabin.approvedRoomPriceVnd > 0

export function bookingSaleMode(cruise: BookingCruiseOption | undefined, catalog?: CruisePackageCatalog | null) {
  if (!cruise?.saleCurrency) return 'unverified'
  if (cruise.saleScope === 'CABIN_ONLY') {
    return cruise.saleCurrency === 'VND' && cruise.cabinTypes?.some(type => isWholeVnd(type.approvedRoomPriceVnd) && type.approvedRoomPriceVnd > 0)
      ? 'cabin-only' : 'unverified'
  }
  if (cruise.saleScope !== null && cruise.saleScope !== 'WHOLE_CRUISE' && cruise.saleScope !== 'SELECTED_PACKAGES') return 'unverified'
  if (catalog?.cruiseId !== cruise.cruiseId) return 'unverified'
  if (catalog.fareManaged) return 'fare'
  return cruise.saleScope === 'SELECTED_PACKAGES' ? 'unverified' : 'legacy'
}

export type RoomRequest = { cabinId: string; passengerCount: number }

export function roomSelection(draft: BookingDraft): RoomRequest[] {
  const counts = new Map<string, number>()
  for (const person of draft.passengers) {
    counts.set(person.cabinId, (counts.get(person.cabinId) ?? 0) + 1)
  }
  return [...counts].map(([cabinId, passengerCount]) => ({ cabinId, passengerCount }))
}

export function validRoomSelection(rooms: RoomRequest[], cabins: AvailableCabin[]) {
  const inventory = new Map(cabins.map(cabin => [cabin.cabinId, cabin]))
  return rooms.length > 0 && rooms.length <= roomLimit && new Set(rooms.map(room => room.cabinId)).size === rooms.length
    && rooms.every(({ cabinId, passengerCount }) => {
      const cabin = inventory.get(cabinId)
      return cabin && isPricedRoom(cabin) && Number.isInteger(passengerCount)
        && passengerCount >= 1 && passengerCount <= roomCapacity(cabin)
    })
}

type Member = BookingDetail['passengers'][number]
export type BookedRoom = { groupKey: string; cabinId: string; cabinType: string; members: Member[] }

export function bookingRoomEvidence(booking: BookingDetail): { mode: 'cabin-only' | 'legacy' | 'fare' | 'unverified'; groups: BookedRoom[] } {
  const active = booking.passengers.filter(person => person.participationStatus === 'Active')
  const hasGroup = booking.passengers.some(person => person.roomGroupEvidence)
  if (!hasGroup) {
    if (booking.passengers.some(person => person.farePackageOfferId)) return { mode: 'fare', groups: [] }
    // On the audited API both historical VND bookings and V3 omit non-fare group fields.
    if (booking.currency !== 'VND' || booking.passengers.some(person => person.tourPackageId)) return { mode: 'legacy', groups: [] }
    return { mode: 'unverified', groups: [] }
  }
  const unknown = { mode: 'unverified' as const, groups: [] }
  if (booking.currency !== 'VND' || !active.length || booking.passengers.some(person => person.farePackageOfferId || person.tourPackageId)) return unknown
  const groups = new Map<string, BookedRoom>()
  const usedCabins = new Set<string>()
  for (const person of active) {
    const { cabinId, cabinGroupKey, cabinType, requestedCabinCategory } = person
    if (!isCabinUuid(cabinId) || !cabinGroupKey || person.cabinSelectionMode !== 'PHYSICAL_CABIN'
      || !cabinType || requestedCabinCategory !== cabinType) return unknown
    const group = groups.get(cabinGroupKey)
    if (group) {
      if (group.cabinId !== cabinId || group.cabinType !== cabinType || group.members.length >= 2) return unknown
      group.members.push(person)
    } else {
      if (usedCabins.has(cabinId)) return unknown
      usedCabins.add(cabinId)
      groups.set(cabinGroupKey, { groupKey: cabinGroupKey, cabinId, cabinType, members: [person] })
    }
  }
  return { mode: 'cabin-only', groups: [...groups.values()] }
}
