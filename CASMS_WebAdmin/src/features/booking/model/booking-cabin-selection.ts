import type { CruisePackageCatalog } from '@/domain/cruise-package'
import { approvedRoomPriceAmount, type AvailableCabin, type BookingPersonDraft } from '../api/real-booking-api'

export const CABIN_ONLY_MAX_PASSENGERS_PER_ROOM = 2

export type CabinEligibilityOptions = {
  cabinOnly?: boolean
}

/**
 * Matches BE BookingResourceSelection group normalization without auto-merging
 * independent passengers who have not yet been assigned a physical cabin.
 */
export function normalizedGroupKey(person: BookingPersonDraft, index?: number): string {
  const trimmed = person.cabinGroupKey?.trim() ?? ''
  if (trimmed) return trimmed
  if (person.cabinSelectionMode === 'CATEGORY_HOLD') return 'BOOKING_GROUP'
  if (person.cabinId) return `CABIN:${person.cabinId}`
  return index == null ? 'UNASSIGNED_PHYSICAL' : `UNASSIGNED_PHYSICAL:${index}`
}

export function groupMemberIndices(passengers: BookingPersonDraft[], index: number): number[] {
  const person = passengers[index]
  if (!person) return []
  const key = normalizedGroupKey(person, index)
  const indices: number[] = []
  passengers.forEach((candidate, i) => {
    if (normalizedGroupKey(candidate, i) === key) indices.push(i)
  })
  return indices
}

/** Authoritative group-level cabin eligibility shared by picker, 3D adapter, and validation. */
export function eligibleCabins(
  cabins: AvailableCabin[],
  passengers: BookingPersonDraft[],
  index: number,
  catalog?: CruisePackageCatalog | null,
  options?: CabinEligibilityOptions,
): AvailableCabin[] {
  const person = passengers[index]
  if (!person || person.cabinSelectionMode === 'CATEGORY_HOLD') return []
  const groupKey = normalizedGroupKey(person, index)
  const memberIndices = groupMemberIndices(passengers, index)
  const members = memberIndices.map(i => passengers[i])

  return cabins.filter(cabin => {
    const selectedByOtherGroup = passengers.some(
      (other, i) => normalizedGroupKey(other, i) !== groupKey && other.cabinId === cabin.cabinId,
    )
    if (selectedByOtherGroup) return false

    if (options?.cabinOnly) {
      if (cabin.remainingCapacity !== cabin.capacity) return false
      if (approvedRoomPriceAmount(cabin) === null) return false
      if (members.length < 1 || members.length > CABIN_ONLY_MAX_PASSENGERS_PER_ROOM) return false
      return cabin.capacity >= members.length
    }

    if (catalog?.fareManaged) {
      if (cabin.remainingCapacity !== cabin.capacity) return false
      const allMembersCompatible = members.every(member => {
        const fare = catalog.offers.find(o => o.selection.offerId === member.farePackageOfferId)?.selection
        return member.cabinSelectionMode === 'PHYSICAL_CABIN'
          && Boolean(fare)
          && fare!.priceRevisionId === member.farePackagePriceRevisionId
          && fare!.physicalCabinIds.includes(cabin.cabinId)
      })
      if (!allMembersCompatible) return false
    }

    return cabin.capacity >= members.length && cabin.remainingCapacity >= members.length
  })
}

/** Assigns a validated physical cabin to every compatible member of the same group in one update. */
export function applyCabinToGroup(
  passengers: BookingPersonDraft[],
  index: number,
  cabinId: string,
  cabins: AvailableCabin[],
  catalog?: CruisePackageCatalog | null,
  options?: CabinEligibilityOptions,
): BookingPersonDraft[] {
  const memberSet = new Set(groupMemberIndices(passengers, index))
  if (!memberSet.size) return passengers
  if (!cabinId) {
    return passengers.map((p, i) => (memberSet.has(i) ? { ...p, cabinId: '' } : p))
  }
  if (!eligibleCabins(cabins, passengers, index, catalog, options).some(c => c.cabinId === cabinId)) {
    return passengers
  }
  return passengers.map((p, i) => (memberSet.has(i) ? { ...p, cabinId } : p))
}

/** Clears physical cabin selections that are no longer compatible with their group, preserving other groups. */
export function invalidateIncompatibleGroupCabins(
  passengers: BookingPersonDraft[],
  cabins: AvailableCabin[],
  catalog?: CruisePackageCatalog | null,
  options?: CabinEligibilityOptions,
): BookingPersonDraft[] {
  return passengers.map((person, index) => {
    if (!person.cabinId) return person
    if (person.cabinSelectionMode === 'CATEGORY_HOLD') return { ...person, cabinId: '' }
    const stillEligible = eligibleCabins(cabins, passengers, index, catalog, options).some(
      c => c.cabinId === person.cabinId,
    )
    return stillEligible ? person : { ...person, cabinId: '' }
  })
}
