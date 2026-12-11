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

export const bookingSaleLabels = {
  'cabin-only': 'Phòng độc lập V3',
  'legacy-cabin-only': 'Chỉ bán chỗ trong phòng · theo khách',
  fare: 'Gói du thuyền · theo khách',
  legacy: 'Phòng và dịch vụ hiện hành · theo khách',
  unverified: 'Cần xác minh',
}

export function bookingSaleMode(cruise: BookingCruiseOption | undefined, catalog?: CruisePackageCatalog | null): keyof typeof bookingSaleLabels {
  if (!cruise?.saleCurrency) return 'unverified'
  const { saleScope, cabinTypes, pricingPolicyVersion } = cruise
  const hasRoomEvidence = cabinTypes?.some(type => type.approvedRoomPriceVnd !== null)
  if (saleScope === 'CABIN_ONLY') {
    if (cruise.saleCurrency === 'VND' && !pricingPolicyVersion && cabinTypes?.length
      && !cabinTypes.some(type => type.baseFare != null || type.approvedRoomPriceVnd === undefined)
      && cabinTypes.some(type => isWholeVnd(type.approvedRoomPriceVnd) && type.approvedRoomPriceVnd > 0)) return 'cabin-only'
    return catalog?.cruiseId === cruise.cruiseId && catalog.fareManaged === false && !catalog.offers.length
      && !hasRoomEvidence && Boolean(pricingPolicyVersion) && cabinTypes?.some(type => type.baseFare != null)
      ? 'legacy-cabin-only' : 'unverified'
  }
  if (saleScope !== null && saleScope !== 'WHOLE_CRUISE' && saleScope !== 'SELECTED_PACKAGES') return 'unverified'
  if (catalog?.cruiseId !== cruise.cruiseId || hasRoomEvidence) return 'unverified'
  if (catalog.fareManaged) return 'fare'
  return saleScope === 'SELECTED_PACKAGES' || catalog.offers.length ? 'unverified' : 'legacy'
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
  const hasFare = booking.passengers.some(person => Boolean(person.farePackageOfferId || person.selectedFare))
  const hasVerifiedLegacyPackage = booking.passengers.some(
    person => Boolean(person.tourPackageId) && person.tourPackageType != null && person.tourPackageType !== 'SERVICE_BUNDLE',
  )
  const hasNonV3Package = booking.passengers.some(
    person => Boolean(person.tourPackageId) && person.tourPackageType !== 'SERVICE_BUNDLE',
  )
  if (!hasGroup) {
    if (hasFare) return { mode: 'fare', groups: [] }
    // Distinguish verified legacy tour packages from V3 SERVICE_BUNDLE or missing package type metadata.
    if (hasVerifiedLegacyPackage) return { mode: 'legacy', groups: [] }
    return { mode: 'unverified', groups: [] }
  }
  const unknown = { mode: 'unverified' as const, groups: [] }
  // V3 independent SERVICE_BUNDLE is legitimately persisted via tourPackageId when tourPackageType === 'SERVICE_BUNDLE'
  // and canonical VND physical-cabin room group evidence holds. Missing or non-SERVICE_BUNDLE package types remain unverified.
  if (booking.currency !== 'VND' || !active.length || hasFare || hasNonV3Package) return unknown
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
