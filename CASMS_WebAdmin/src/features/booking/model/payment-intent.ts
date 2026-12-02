import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import type { Payment } from '../api/payment-api'

export type PaymentIntentPayload = {
  bookingId: string
  requestedAmount: number
  currency: string
  paymentMethod: string
}
type Intent = { payload: PaymentIntentPayload; key: string; status: 'sending' | 'unknown' }

/** Non-reversible FNV-1a 64-bit hex fingerprint for privacy-safe receipt evidence comparison across reloads. */
export function fingerprintEvidence(reference: string): string {
  const normalized = reference.trim()
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized.charCodeAt(i)
    h1 ^= ch
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= ch ^ (i & 0xff)
    h2 = Math.imul(h2, 0x01000193)
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`
}

export function paymentIntent(
  owner: string,
  bookingId: string,
  storage: Pick<Storage, 'getItem' | 'setItem'>,
) {
  const storageKey = 'ocvviet:payment-intent:v1:' + owner + ':' + bookingId
  let current: Intent | null = null
  let storageError = false
  let inFlight: Promise<Payment> | null = null
  try {
    const raw = storage.getItem(storageKey)
    if (raw && raw !== 'null') {
      const saved = JSON.parse(raw) as Intent
      const p = saved?.payload
      if (
        !saved?.key
        || !['sending', 'unknown'].includes(saved.status)
        || p?.bookingId !== bookingId
        || !Number.isFinite(p.requestedAmount)
        || p.requestedAmount <= 0
        || !/^[A-Z]{3}$/.test(p.currency)
        || !['Cash', 'GatewaySandbox'].includes(p.paymentMethod)
      ) {
        throw Error('Invalid payment intent')
      }
      current = { ...saved, status: 'unknown' }
    }
  } catch {
    storageError = true
  }
  function persist() {
    try {
      storage.setItem(storageKey, JSON.stringify(current))
    } catch {
      storageError = true
    }
  }
  return {
    get record() {
      return current
    },
    get storageError() {
      return storageError
    },
    clear() {
      if (storageError) return false
      current = null
      persist()
      return !storageError
    },
    execute(
      payload: PaymentIntentPayload,
      send: (body: PaymentIntentPayload & { idempotencyKey: string }) => Promise<Payment>,
    ) {
      if (inFlight) return inFlight
      if (storageError || !owner || payload.bookingId !== bookingId) {
        return Promise.reject(
          Error('Chưa lưu được mã yêu cầu thu tiền. Đối chiếu lịch sử trước khi tiếp tục.'),
        )
      }
      if (
        !Number.isFinite(payload.requestedAmount)
        || payload.requestedAmount <= 0
        || !/^[A-Z]{3}$/.test(payload.currency)
        || !['Cash', 'GatewaySandbox'].includes(payload.paymentMethod)
      ) {
        return Promise.reject(Error('Số tiền, tiền tệ hoặc phương thức thu chưa hợp lệ.'))
      }
      if (current && JSON.stringify(current.payload) !== JSON.stringify(payload)) {
        return Promise.reject(
          Error('Chưa xác minh được kết quả yêu cầu thu tiền trước đó. Vui lòng kiểm tra lịch sử giao dịch trước khi tiếp tục.'),
        )
      }
      current = current
        ? { ...current, status: 'sending' }
        : { payload: structuredClone(payload), key: crypto.randomUUID(), status: 'sending' }
      persist()
      if (storageError) {
        return Promise.reject(Error('Chưa lưu được mã yêu cầu; chưa gửi khoản thu.'))
      }
      const intent = current
      inFlight = Promise.resolve()
        .then(() => send({ ...intent.payload, idempotencyKey: intent.key }))
        .then(saved => {
          if (
            saved.bookingId !== bookingId
            || saved.operationType !== 'Collect'
            || saved.requestedAmount !== intent.payload.requestedAmount
            || saved.currency !== intent.payload.currency
            || saved.paymentMethod !== intent.payload.paymentMethod
            || (saved.idempotencyKey != null && saved.idempotencyKey !== intent.key)
          ) {
            throw Error('Phản hồi khoản thu không khớp yêu cầu. Đối chiếu lịch sử trước khi gửi lại.')
          }
          current = null
          persist()
          return saved
        })
        .catch(error => {
          current = mutationOutcomeUnknown(error) ? { ...intent, status: 'unknown' } : null
          persist()
          throw error
        })
        .finally(() => {
          inFlight = null
        })
      return inFlight
    },
  }
}

export type PendingConfirmationRecord = {
  paymentId: string
  requestedAmount: number
  currency: string
  paymentMethod: string
  evidenceHash: string
}

export type ConfirmationReadbackOutcome = 'matched' | 'conflicted' | 'not_committed' | 'unknown'

/**
 * Keep an unresolved confirmation across reloads using a non-reversible evidence fingerprint
 * (no raw receipt stored in browser storage) so recovery verifies actual amount and evidence.
 */
export function paymentConfirmation(
  owner: string,
  bookingId: string,
  storage: Pick<Storage, 'getItem' | 'setItem'>,
) {
  const key = 'ocvviet:payment-confirm:v2:' + owner + ':' + bookingId
  let pending: PendingConfirmationRecord | null = null
  let storageError = false
  try {
    const raw = storage.getItem(key)
    if (raw && raw !== 'null') {
      const value = JSON.parse(raw) as Partial<PendingConfirmationRecord>
      if (
        !value
        || typeof value.paymentId !== 'string'
        || !value.paymentId.trim()
        || typeof value.requestedAmount !== 'number'
        || !Number.isFinite(value.requestedAmount)
        || typeof value.currency !== 'string'
        || !/^[A-Z]{3}$/.test(value.currency)
        || typeof value.paymentMethod !== 'string'
        || typeof value.evidenceHash !== 'string'
        || !value.evidenceHash
      ) {
        throw Error('Invalid confirmation state')
      }
      pending = value as PendingConfirmationRecord
    }
  } catch {
    storageError = true
  }
  function persist(value: PendingConfirmationRecord | null) {
    try {
      storage.setItem(key, JSON.stringify(value))
      pending = value
      return true
    } catch {
      storageError = true
      return false
    }
  }
  return {
    get pending() {
      return pending?.paymentId ?? null
    },
    get record() {
      return pending
    },
    get storageError() {
      return storageError
    },
    begin(row: Pick<Payment, 'paymentId' | 'requestedAmount' | 'currency' | 'paymentMethod'>, reference: string) {
      const trimmed = reference.trim()
      if (!owner || !bookingId || !row.paymentId || !trimmed || pending || storageError) return false
      return persist({
        paymentId: row.paymentId,
        requestedAmount: row.requestedAmount,
        currency: row.currency,
        paymentMethod: row.paymentMethod,
        evidenceHash: fingerprintEvidence(trimmed),
      })
    },
    classifyReadback(rows: readonly Payment[] | null | undefined): ConfirmationReadbackOutcome {
      if (!pending || !rows) return 'unknown'
      const found = rows.find(r => r.paymentId === pending?.paymentId)
      if (!found) return 'unknown'
      if (found.status === 'Pending') return 'not_committed'
      if (found.status === 'Confirmed') {
        const persistedRef =
          found.paymentMethod === 'Cash'
            ? (found.internalReceiptReference ?? '').trim()
            : (found.processorReference ?? '').trim()
        const exactMatch =
          found.bookingId === bookingId
          && found.operationType === 'Collect'
          && found.paymentMethod === pending.paymentMethod
          && found.currency === pending.currency
          && found.confirmedAmount === pending.requestedAmount
          && Boolean(persistedRef)
          && fingerprintEvidence(persistedRef) === pending.evidenceHash
        return exactMatch ? 'matched' : 'conflicted'
      }
      return 'conflicted'
    },
    clear() {
      return !storageError && persist(null)
    },
  }
}
