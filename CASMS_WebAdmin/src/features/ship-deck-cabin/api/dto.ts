import type { CabinStatus, CabinType, ShipDesignReference, ShipStatus } from '../model/types'
import type { ShipProfile } from '@/shared/lib/ship-profile'

export type ShipDto = ShipProfile & {
  shipId: string; shipCode: string; shipName: string; status: ShipStatus
  shipTypeId?: string | null; shipTypeName?: string | null; shipTypeCode?: string | null
  designReference?: ShipDesignReference | null
  classificationExpiryDate?: string | null
  archivedAt?: string | null
  totalCapacity: number; totalDecks: number; commissionDate: string | null
  manifestModelId?: string | null; deckNumberLimit?: number; lengthMeters?: number | null; beamMeters?: number | null
  createdAt: string; updatedAt: string
}
export type DeckDto = {
  deckId: string; shipId: string; deckNumber: number; deckName: string | null
  priceMultiplier?: number
  createdAt: string; updatedAt: string
}
export type CabinDto = {
  cabinId: string; shipId: string; deckId: string; cabinNumber: string
  cabinType: CabinType; capacity: number; status: CabinStatus; isAccessible: boolean
  modelWidth?: number | null; modelHeight?: number | null; modelDepth?: number | null
}
export type CruiseDto = {
  cruiseId: string; cruiseCode: string; cruiseName: string; status: string
  departureDatetime: string; returnDatetime: string
}
export type AssignmentDto = {
  cabinAssignmentId: string; bookingPassengerId: string; validFrom: string
  validTo: string | null; assignedByUserId: string; changeReason: string | null
}
export type PageDto<T> = { content: T[]; totalPages: number; totalElements: number; number: number }
