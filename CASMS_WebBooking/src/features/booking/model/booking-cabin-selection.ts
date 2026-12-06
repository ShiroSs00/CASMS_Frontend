import type { CruisePackageCatalog } from '@/domain/cruise-package'
import { approvedRoomPriceAmount, type AvailableCabin, type BookingPersonDraft } from '../api/real-booking-api'
import { personGroup } from './booking-party'

export const CABIN_ONLY_MAX_PASSENGERS_PER_ROOM = 2

export type CabinEligibilityOptions = {
  cabinOnly?: boolean
}

/** Both the independent list and model consume this same authoritative candidate set. */
export function eligibleCabins(
  cabins: AvailableCabin[],
  passengers: BookingPersonDraft[],
  index: number,
  catalog?: CruisePackageCatalog | null,
  options?: CabinEligibilityOptions,
) {
  const person = passengers[index]
  if (!person || person.cabinSelectionMode === 'CATEGORY_HOLD') return []
  const groupKey = personGroup(person)
  const members = passengers.filter(p => personGroup(p) === groupKey)
  return cabins.filter(cabin => {
    const selectedByOtherGroup = passengers.some(p => personGroup(p) !== groupKey && p.cabinId === cabin.cabinId)
    if (selectedByOtherGroup) return false
    if (options?.cabinOnly) {
      if (cabin.remainingCapacity !== cabin.capacity) return false
      if (approvedRoomPriceAmount(cabin) === null) return false
      if (members.length < 1 || members.length > CABIN_ONLY_MAX_PASSENGERS_PER_ROOM) return false
      return cabin.capacity >= members.length
    }
    if (catalog?.fareManaged) {
      if (cabin.remainingCapacity !== cabin.capacity) return false
      if (!members.every(p => {
        const fare = catalog.offers.find(o => o.selection.offerId === p.farePackageOfferId)?.selection
        return p.cabinSelectionMode === 'PHYSICAL_CABIN' && fare && fare.priceRevisionId === p.farePackagePriceRevisionId && fare.physicalCabinIds.includes(cabin.cabinId)
      })) return false
    }
    return cabin.capacity >= members.length && cabin.remainingCapacity >= members.length
  })
}
