import { cabinTypeLabels } from '@/shared/i18n/business-copy'
import type { ShipProfile } from '@/shared/lib/ship-profile'
export type ShipStatus = 'DRAFT' | 'READY' | 'IN_SERVICE' | 'MAINTENANCE' | 'SUSPENDED' | 'RETIRED'
export type CabinStatus = 'AVAILABLE' | 'OCCUPIED' | 'MAINTENANCE' | 'OUT_OF_SERVICE'
export type CabinType = 'INTERIOR' | 'OCEAN_VIEW' | 'BALCONY' | 'SUITE'
export type EntityKind = 'ships' | 'decks' | 'cabins'
export type RecordBase = { id: string; createdAt?: string; updatedAt?: string }
export type ShipDesignMetadata = {
  manufacturerShipCode?: string | null
  shipyard?: string | null
  buildCountry?: string | null
  buildYear?: number | null
}
export type ShipDesignReference = {
  modelKey: string
  assetVersion: string
  manufacturingMetadata?: ShipDesignMetadata | null
}
export type Ship = RecordBase & ShipProfile & {
  shipTypeId?: string | null; shipTypeName?: string | null; shipTypeCode?: string | null
  designReference?: ShipDesignReference | null
  classificationExpiryDate?: string | null
  archivedAt?: string | null
  code: string; name: string; status: ShipStatus
  capacity: number; totalDecks: number; commissionDate: string
  manifestModelId?: string | null; deckNumberLimit?: number; lengthMeters?: number | null; beamMeters?: number | null
}
export type Deck = RecordBase & { shipId: string; number: number; name: string; priceMultiplier?: number }
export type Cabin = RecordBase & {
  shipId: string; deckId: string; number: string; type: CabinType
  capacity: number; status: CabinStatus; accessible: boolean
  modelWidth?: number | null; modelHeight?: number | null; modelDepth?: number | null
}
export type ShipDraft = Omit<Ship, keyof RecordBase>
export type DeckDraft = Omit<Deck, keyof RecordBase | 'number'> & { number: number | '' }
export type CabinDraft = Omit<Cabin, keyof RecordBase>
export type Entity = Ship | Deck | Cabin
export type DataSnapshot = { ships: Ship[]; decks: Deck[]; cabins: Cabin[] }
export type FieldErrors = Record<string, string>
export type CheckResult = {
  tone: 'success' | 'warning' | 'error'
  title: string; message: string; allowed: boolean
}
export type CruisePreview = { id: string; code: string; name: string; departure: string; returnAt: string; status: string }
export type HistoryEntry = { id: string; passengerId: string; from: string; to: string | null; actorId: string; reason: string }
export type ShipCapacity = { actualServiceAreaCount?: number; configuredTotalCapacity: number; configuredTotalDecks: number; actualCabinCount: number; availableCabinCount: number; actualDeckCount: number }
export type DeckCapacity = { totalCabins: number; availableCabins: number; totalPassengerCapacity: number }
export type AvailableCabinQuery = { shipId?: string; deckId?: string; cabinType?: CabinType; minCapacity?: number; isAccessible?: boolean }

export const shipStatuses: Record<ShipStatus,string> = {
  DRAFT:'Đang thiết lập',READY:'Sẵn sàng hoạt động',IN_SERVICE:'Đang hoạt động',
  MAINTENANCE:'Bảo trì',SUSPENDED:'Tạm đình chỉ',RETIRED:'Ngừng hoạt động',
}

export const cabinStatuses: Record<CabinStatus, string> = {
  AVAILABLE: 'Sẵn sàng', OCCUPIED: 'Đang có khách',
  MAINTENANCE: 'Bảo trì', OUT_OF_SERVICE: 'Ngừng phục vụ',
}
export const cabinTypes: Record<CabinType, string> = cabinTypeLabels
export const kindLabels: Record<EntityKind, string> = { ships: 'tàu', decks: 'boong', cabins: 'cabin' }
export const sectionLabels: Record<EntityKind, string> = { ships: 'Ship', decks: 'Deck', cabins: 'Cabin' }
export function entityName(entity: Entity) {
  return 'code' in entity ? `${entity.code} · ${entity.name}`
    : 'deckId' in entity ? `Cabin ${entity.number}` : `Boong ${entity.number} · ${entity.name || 'Chưa đặt tên'}`
}
export function formatDate(value?: string | null) {
  return value && !Number.isNaN(new Date(value).getTime())
    ? new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(value))
    : 'Chưa cập nhật'
}
