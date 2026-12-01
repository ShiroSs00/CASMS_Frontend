import test from 'node:test'
import assert from 'node:assert/strict'
import { paymentConfirmation, paymentIntent } from './payment-intent.ts'

function memoryStorage() {
  const map = new Map()
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, val) => { map.set(key, val) },
    dump: () => Object.fromEntries(map.entries()),
  }
}

function makePayment(overrides = {}) {
  return {
    paymentId: 'pay-100',
    bookingId: 'bk-1',
    installmentId: null,
    sequenceNo: 1,
    operationType: 'Collect',
    requestedAmount: 5_000_000,
    confirmedAmount: null,
    currency: 'VND',
    paymentMethod: 'Cash',
    provider: null,
    status: 'Pending',
    requestedAt: '2026-12-01T10:00:00Z',
    confirmedAt: null,
    processorReference: null,
    internalReceiptReference: null,
    failureReason: null,
    idempotencyKey: 'key-1',
    ...overrides,
  }
}

test('C04-FE-01: paymentIntent rejects wrong idempotencyKey, method, or bookingId and preserves unknown intent', async () => {
  const store = memoryStorage()
  const pi = paymentIntent('fin-1', 'bk-1', store)
  const payload = { bookingId: 'bk-1', requestedAmount: 5_000_000, currency: 'VND', paymentMethod: 'Cash' }

  await assert.rejects(
    () => pi.execute(payload, async body => makePayment({ idempotencyKey: 'WRONG-KEY', bookingId: body.bookingId })),
    /không khớp yêu cầu/,
  )
  assert.equal(pi.record?.status, 'unknown')

  // Same-intent retry after reload reuses exact idempotency key even if payment already progressed to Confirmed
  const piReloaded = paymentIntent('fin-1', 'bk-1', store)
  assert.equal(piReloaded.record?.status, 'unknown')
  const savedKey = piReloaded.record.key
  const ok = await piReloaded.execute(payload, async body => {
    assert.equal(body.idempotencyKey, savedKey)
    return makePayment({ idempotencyKey: body.idempotencyKey, status: 'Confirmed', confirmedAmount: 5_000_000 })
  })
  assert.equal(ok.status, 'Confirmed')
  assert.equal(piReloaded.record, null)
})

test('C04-FE-02: paymentIntent blocks changed payload while unknown, isolates owner & booking, and handles storage error', async () => {
  const store = memoryStorage()
  const pi = paymentIntent('fin-1', 'bk-1', store)
  const payload = { bookingId: 'bk-1', requestedAmount: 5_000_000, currency: 'VND', paymentMethod: 'Cash' }
  await assert.rejects(() => pi.execute(payload, async () => { throw new Error('Network timeout') }))
  assert.equal(pi.record?.status, 'unknown')

  // Changed method rejected
  await assert.rejects(
    () => pi.execute({ ...payload, paymentMethod: 'GatewaySandbox' }, async () => makePayment()),
    /Chưa xác minh được kết quả yêu cầu thu tiền trước đó/,
  )

  // Account switch & booking switch are completely isolated
  assert.equal(paymentIntent('fin-2', 'bk-1', store).record, null)
  assert.equal(paymentIntent('fin-1', 'bk-2', store).record, null)

  // Storage unavailable
  const brokenStorage = {
    getItem: () => { throw new Error('Quota') },
    setItem: () => { throw new Error('Quota') },
  }
  const broken = paymentIntent('fin-1', 'bk-1', brokenStorage)
  assert.equal(broken.storageError, true)
  await assert.rejects(() => broken.execute(payload, async () => makePayment()))
})

test('C04-FE-03: paymentConfirmation verifies evidence fingerprint (no raw receipt stored) and detects another session conflict', () => {
  const store = memoryStorage()
  const pc = paymentConfirmation('fin-1', 'bk-1', store)
  const row = makePayment({ paymentId: 'pay-200', requestedAmount: 5_000_000 })

  assert.equal(pc.begin(row, 'RCPT-SESSION-A'), true)
  // Raw receipt is NOT stored in browser storage
  assert.equal(JSON.stringify(store.dump()).includes('RCPT-SESSION-A'), false)

  // Reload recovery: Pending -> not_committed
  const pcReload = paymentConfirmation('fin-1', 'bk-1', store)
  assert.equal(pcReload.classifyReadback([row]), 'not_committed')

  // Confirmed with MATCHING amount & receipt -> matched
  assert.equal(
    pcReload.classifyReadback([
      makePayment({ paymentId: 'pay-200', status: 'Confirmed', confirmedAmount: 5_000_000, internalReceiptReference: 'RCPT-SESSION-A' }),
    ]),
    'matched',
  )

  // Confirmed by ANOTHER Finance session with DIFFERENT receipt -> conflicted!
  assert.equal(
    pcReload.classifyReadback([
      makePayment({ paymentId: 'pay-200', status: 'Confirmed', confirmedAmount: 5_000_000, internalReceiptReference: 'RCPT-SESSION-B' }),
    ]),
    'conflicted',
  )

  // Confirmed with WRONG amount -> conflicted!
  assert.equal(
    pcReload.classifyReadback([
      makePayment({ paymentId: 'pay-200', status: 'Confirmed', confirmedAmount: 4_000_000, internalReceiptReference: 'RCPT-SESSION-A' }),
    ]),
    'conflicted',
  )

  // Account & booking switch isolation
  assert.equal(paymentConfirmation('fin-2', 'bk-1', store).pending, null)
  assert.equal(paymentConfirmation('fin-1', 'bk-2', store).pending, null)
})
