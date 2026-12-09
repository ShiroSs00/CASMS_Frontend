import type { BookingRecoveryEvidence } from '../api/booking-quote-api'

export type DurableBookingPending = BookingRecoveryEvidence & {
  schemaVersion?: 1 | 2
  ownerScope: string
  quoteId: string
  fingerprint: string | null
  createdAt: string
  state: 'PENDING_WRITE' | 'UNCERTAIN'
  legacySchema?: boolean
}

const KEY_PREFIX = 'ocevie.webbooking.pending.v1:'
const VALID_SALE_MODES = new Set(['cabin-only', 'fare', 'legacy', 'unverified'])

export function pendingOwnerScope(userId: string | null | undefined): string {
  const clean = typeof userId === 'string' ? userId.trim() : ''
  return clean ? `user:${clean}` : 'guest'
}

function keyFor(ownerScope: string) {
  return `${KEY_PREFIX}${ownerScope}`
}

function defaultStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null
  } catch {
    return null
  }
}

function isNonNegMoney(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function isValidRooms(raw: unknown): boolean {
  if (!Array.isArray(raw)) return false
  return raw.every(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return false
    const r = item as Record<string, unknown>
    if (typeof r.cabinId !== 'string' || !r.cabinId.trim()) return false
    if (typeof r.passengerCount !== 'number' || !Number.isSafeInteger(r.passengerCount) || r.passengerCount < 1) return false
    if (r.cabinType != null && typeof r.cabinType !== 'string') return false
    if (r.packages != null) {
      if (!Array.isArray(r.packages)) return false
      if (r.packages.some(pkg => {
        if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) return true
        const p = pkg as Record<string, unknown>
        return typeof p.packageId !== 'string' || !p.packageId.trim() || !isNonNegMoney(p.netPrice)
      })) return false
    }
    return true
  })
}

function isValidFares(raw: unknown): boolean {
  if (!Array.isArray(raw)) return false
  return raw.every(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return false
    const r = item as Record<string, unknown>
    return (
      (r.cabinId == null || typeof r.cabinId === 'string')
      && (r.cabinSelectionMode == null || r.cabinSelectionMode === 'PHYSICAL_CABIN' || r.cabinSelectionMode === 'CATEGORY_HOLD')
      && (r.cabinGroupKey == null || typeof r.cabinGroupKey === 'string')
      && typeof r.offerId === 'string' && r.offerId.trim().length > 0
      && typeof r.priceRevisionId === 'string' && r.priceRevisionId.trim().length > 0
      && typeof r.cabinType === 'string' && r.cabinType.trim().length > 0
    )
  })
}

function isValidLegacyPackages(raw: unknown): boolean {
  if (!Array.isArray(raw)) return false
  return raw.every(item => item === null || (typeof item === 'string' && item.trim().length > 0))
}

export function isValidPending(raw: unknown, expectedOwner: string): raw is DurableBookingPending {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false
  const r = raw as Record<string, unknown>
  if (
    typeof r.idempotencyKey !== 'string' || !r.idempotencyKey.trim()
    || r.ownerScope !== expectedOwner
    || typeof r.cruiseId !== 'string' || !r.cruiseId.trim()
    || typeof r.quoteId !== 'string' || !r.quoteId.trim()
    || (r.fingerprint != null && typeof r.fingerprint !== 'string')
    || typeof r.createdAt !== 'string' || !Number.isFinite(Date.parse(r.createdAt))
    || (r.state !== 'PENDING_WRITE' && r.state !== 'UNCERTAIN')
  ) {
    return false
  }
  if (r.schemaVersion != null && r.schemaVersion !== 1 && r.schemaVersion !== 2) return false
  if (r.guestToken != null && typeof r.guestToken !== 'string') return false
  if (r.cabinOnly != null && typeof r.cabinOnly !== 'boolean') return false
  if (r.saleMode != null && (typeof r.saleMode !== 'string' || !VALID_SALE_MODES.has(r.saleMode))) return false
  if (r.expectedCurrency != null && (typeof r.expectedCurrency !== 'string' || !/^[A-Z]{3}$/.test(r.expectedCurrency))) return false
  if (r.expectedTotalAmount != null && !isNonNegMoney(r.expectedTotalAmount)) return false
  if (r.expectedPassengerCount != null && (typeof r.expectedPassengerCount !== 'number' || !Number.isSafeInteger(r.expectedPassengerCount) || r.expectedPassengerCount < 1)) return false
  if (r.hasOptionalInsurance != null && typeof r.hasOptionalInsurance !== 'boolean') return false
  if (r.expectedRooms != null && !isValidRooms(r.expectedRooms)) return false
  if (r.expectedFares != null && !isValidFares(r.expectedFares)) return false
  if (r.expectedLegacyPackages != null && !isValidLegacyPackages(r.expectedLegacyPackages)) return false
  return true
}

export function readDurableBookingPending(
  ownerScope: string,
  storage: Pick<Storage, 'getItem'> | null = defaultStorage(),
): { record: DurableBookingPending | null; storageError: boolean } {
  if (!storage) return { record: null, storageError: true }
  try {
    const raw = storage.getItem(keyFor(ownerScope))
    if (raw == null) return { record: null, storageError: false }
    const parsed: unknown = JSON.parse(raw)
    if (!isValidPending(parsed, ownerScope)) {
      return { record: null, storageError: true }
    }
    // Safely migrate legacy v1 records without discarding unresolved recovery intent
    const migrated: DurableBookingPending = parsed.saleMode
      ? { ...parsed, schemaVersion: parsed.schemaVersion ?? 2 }
      : {
          ...parsed,
          schemaVersion: parsed.schemaVersion ?? 1,
          saleMode: parsed.cabinOnly === true ? 'cabin-only' : 'unverified',
          legacySchema: true,
        }
    return { record: migrated, storageError: false }
  } catch {
    return { record: null, storageError: true }
  }
}

export function writeDurableBookingPending(
  ownerScope: string,
  record: DurableBookingPending | null,
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null = defaultStorage(),
): boolean {
  if (!storage) return false
  const k = keyFor(ownerScope)
  try {
    if (record == null) {
      storage.removeItem(k)
      return storage.getItem(k) == null
    }
    if (!isValidPending(record, ownerScope)) return false
    const serialized = JSON.stringify({ ...record, schemaVersion: 2 })
    storage.setItem(k, serialized)
    return storage.getItem(k) === serialized
  } catch {
    return false
  }
}
