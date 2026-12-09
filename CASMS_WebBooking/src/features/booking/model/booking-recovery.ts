import type { BookingRecoveryEvidence } from '../api/booking-quote-api'

export type DurableBookingPending = BookingRecoveryEvidence & {
  ownerScope: string
  quoteId: string
  fingerprint: string | null
  createdAt: string
  state: 'PENDING_WRITE' | 'UNCERTAIN'
}

const KEY_PREFIX = 'ocevie.webbooking.pending.v1:'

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

function isValidPending(raw: unknown, expectedOwner: string): raw is DurableBookingPending {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false
  const r = raw as Record<string, unknown>
  return (
    typeof r.idempotencyKey === 'string' && r.idempotencyKey.length > 0
    && r.ownerScope === expectedOwner
    && typeof r.cruiseId === 'string' && r.cruiseId.length > 0
    && typeof r.quoteId === 'string' && r.quoteId.length > 0
    && (r.fingerprint == null || typeof r.fingerprint === 'string')
    && typeof r.createdAt === 'string' && Number.isFinite(Date.parse(r.createdAt))
    && (r.state === 'PENDING_WRITE' || r.state === 'UNCERTAIN')
  )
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
    return { record: parsed, storageError: false }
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
    if (record.ownerScope !== ownerScope) return false
    const serialized = JSON.stringify(record)
    storage.setItem(k, serialized)
    return storage.getItem(k) === serialized
  } catch {
    return false
  }
}
