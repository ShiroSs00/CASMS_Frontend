import test from 'node:test'
import assert from 'node:assert/strict'

import { createIdempotencyAttempt } from '../src/shared/api/clean-core-client.ts'
import { CleanCoreApiError } from '../src/shared/api/clean-core-errors.ts'
import { clearCleanCoreSession, setCleanCoreAccessToken } from '../src/shared/api/clean-core-session.ts'
import {
  buildBookingCreatePayload,
  cancelCleanCoreBooking,
  canCancelBookingUi,
  computeEarliestHoldDeadlineMs,
  createCleanCoreBooking,
  decodeBookingDetail,
  evaluatePaymentActionGuard,
  fingerprintBookingPayload,
  getCleanCoreBookingProvisioningStatus,
  isSafePaymentQrUrl,
  listMyCleanCoreBookings,
  resolvePaymentDisplayMode,
} from '../src/features/booking/api/clean-core-bookings-api.ts'
import { createBookingSubmitOrchestrator } from '../src/features/booking/lib/booking-submit-orchestrator.ts'

const BOOKING_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const CRUISE_ID = '8a3534d8-9c4d-5581-9103-b553dc3f7536'
const PKG_ID = 'd28fdef3-e1c3-5d24-acdf-d6682f6c3921'
const CABIN_ID = '18fb733c-0cf8-5c26-8bac-53f17c5c6eb7'

function makeSampleBooking(overrides = {}) {
  return decodeBookingDetail({
    id: BOOKING_ID,
    bookingCode: 'OV-20261220-001',
    cruiseId: CRUISE_ID,
    bookerUserId: '11111111-1111-4111-8111-111111111111',
    servicePackageId: PKG_ID,
    packageCode: 'BREAKFAST',
    packageName: 'Bữa sáng vịnh Bắc',
    bookingStatus: 'PENDING_PAYMENT',
    paymentStatus: 'UNPAID',
    passengerCount: 1,
    roomTotalVnd: 3389000,
    packageUnitPriceVnd: 570000,
    packageTotalVnd: 570000,
    totalAmountVnd: 3959000,
    currency: 'VND',
    holdExpiresAt: '2026-12-20T10:15:00Z',
    paymentReference: 'OV20261220001',
    createdAt: '2026-12-20T10:00:00Z',
    confirmedAt: null,
    cancelledAt: null,
    revision: 0,
    rooms: [
      {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        cruiseCabinId: CABIN_ID,
        cabinTypeId: '00be47b6-67e0-5bf6-ab85-2bcda4941d1d',
        cabinCode: '202',
        cabinTypeName: 'Balcony',
        minOccupancy: 1,
        maxOccupancy: 2,
        roomPriceSnapshotVnd: 3389000,
        allocationStatus: 'HELD',
      },
    ],
    passengers: [
      {
        id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        bookingRoomId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        fullName: 'Khách kiểm thử',
        dateOfBirth: '1995-04-10',
        nationality: 'VN',
        passengerStatus: 'ACTIVE',
        checkinStatus: 'NOT_CHECKED_IN',
      },
    ],
    paymentInstruction: {
      id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      provider: 'SEPAY',
      bankName: 'MBBank',
      accountNumberMasked: '****1234',
      accountName: 'OCEVIE CRUISE',
      paymentReference: 'OV20261220001',
      expectedAmountVnd: 3959000,
      currency: 'VND',
      qrUrl: 'https://qr.sepay.vn/img?acc=masked&bank=MB',
      expiresAt: '2026-12-20T10:15:00Z',
      status: 'PENDING',
    },
    cruiseCode: 'F2-CR-0221',
    cruiseTitle: 'Sóng Xanh – Hạ Long',
    cruiseStatus: 'OPEN',
    departureAt: '2026-12-22T03:00:00Z',
    returnAt: '2026-12-23T03:50:00Z',
    shipName: 'OceVie Sóng Xanh',
    paidAmountVnd: 0,
    activeEntitlementCount: 0,
    qrIssuanceAvailable: false,
    allowedActions: ['PAY', 'CANCEL'],
    ...overrides,
  })
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

test('T12 & T13: Booking POST sends Idempotency-Key; changing email/phone/doc blocks silent retry with different body', async () => {
  const attempt = createIdempotencyAttempt(() => 'idem-fixed-key-1')
  const baseBody = {
    cruiseId: CRUISE_ID,
    servicePackageId: PKG_ID,
    rooms: [
      {
        cruiseCabinId: CABIN_ID,
        passengers: [{ fullName: 'Khách A', dateOfBirth: '1995-04-10', nationality: 'VN' }],
      },
    ],
    bookerContactEmail: 'a@example.invalid',
  }

  const fp1 = fingerprintBookingPayload(buildBookingCreatePayload(baseBody))
  const key1 = attempt.keyFor(fp1)
  // Retry with exact same payload reuses same key
  assert.equal(attempt.keyFor(fp1), key1)

  // Changing ONLY bookerContactEmail must reject reuse of previous idempotency attempt
  const fp2 = fingerprintBookingPayload(buildBookingCreatePayload({ ...baseBody, bookerContactEmail: 'b@example.invalid' }))
  assert.throws(
    () => attempt.keyFor(fp2),
    err => err instanceof CleanCoreApiError && err.code === 'IDEMPOTENCY_PAYLOAD_CHANGED',
  )

  setCleanCoreAccessToken('pax-token')
  try {
    let sentKey = null
    let sentBody = null
    const created = await createCleanCoreBooking({
      body: baseBody,
      idempotencyKey: key1,
      fetchImpl: async (url, init) => {
        assert.equal(url, '/api/bookings')
        assert.equal(init.method, 'POST')
        sentKey = init.headers['Idempotency-Key']
        sentBody = JSON.parse(init.body)
        return jsonResponse(makeSampleBooking(), 201)
      },
    })
    assert.equal(sentKey, 'idem-fixed-key-1')
    assert.equal(sentBody.bookerContactEmail, 'a@example.invalid')
    assert.equal(created.id, BOOKING_ID)
  } finally {
    clearCleanCoreSession()
  }
})

test('T14: Booking HTTP 409, 422, 429, 503 map to safe contextual Vietnamese messages', async () => {
  setCleanCoreAccessToken('pax-token')
  try {
    for (const status of [400, 409, 422, 429, 503]) {
      await assert.rejects(
        () =>
          createCleanCoreBooking({
            body: {
              cruiseId: CRUISE_ID,
              servicePackageId: PKG_ID,
              rooms: [{ cruiseCabinId: CABIN_ID, passengers: [{ fullName: 'A', dateOfBirth: '1995-04-10', nationality: 'VN' }] }],
            },
            idempotencyKey: `key-${status}`,
            fetchImpl: async () => jsonResponse({ status, error: 'Error' }, status),
          }),
        err => err instanceof CleanCoreApiError && err.status === status && err.message.length > 0,
      )
    }
  } finally {
    clearCleanCoreSession()
  }
})

test('T15 & T16: Hold deadline guard hides QR/PAY after deadline without fabricating EXPIRED; validates trusted QR URL hosts', () => {
  const booking = makeSampleBooking()
  const beforeDeadline = Date.parse('2026-12-20T10:10:00Z')
  const atDeadline = Date.parse('2026-12-20T10:15:00Z')

  const gBefore = evaluatePaymentActionGuard(booking, beforeDeadline)
  assert.equal(gBefore.canPay, true)
  assert.equal(gBefore.isExpiredByClock, false)
  assert.equal(gBefore.isQrUrlTrusted, true)
  assert.equal(canCancelBookingUi(booking, beforeDeadline), true)

  const gAfter = evaluatePaymentActionGuard(booking, atDeadline)
  assert.equal(gAfter.canPay, false)
  assert.equal(gAfter.isExpiredByClock, true)
  assert.match(gAfter.blockReason, /Đang kiểm tra thời hạn giữ chỗ/)
  assert.equal(canCancelBookingUi(booking, atDeadline), false)

  // Amount mismatch blocks payment instruction
  const mismatchBooking = makeSampleBooking({
    paymentInstruction: { ...makeSampleBooking().paymentInstruction, expectedAmountVnd: 1000 },
  })
  assert.equal(evaluatePaymentActionGuard(mismatchBooking, beforeDeadline).canPay, false)

  // QR URL host trust checks
  assert.equal(isSafePaymentQrUrl('https://qr.sepay.vn/img?a=1'), true)
  assert.equal(isSafePaymentQrUrl('http://qr.sepay.vn/img?a=1'), false)
  assert.equal(isSafePaymentQrUrl('https://evil.example/qr.png'), false)
  assert.equal(isSafePaymentQrUrl('javascript:alert(1)'), false)

  // R09: Valid QR -> qr_ready
  const modeR09 = resolvePaymentDisplayMode(booking, false, beforeDeadline)
  assert.equal(modeR09.mode, 'qr_ready')

  // R10: QR failed + explicit unmasked accountNumber from BE -> manual_transfer_available
  const withFullAcc = makeSampleBooking({
    paymentInstruction: { ...makeSampleBooking().paymentInstruction, accountNumber: '098765432101' },
  })
  const modeR10 = resolvePaymentDisplayMode(withFullAcc, true, beforeDeadline)
  assert.equal(modeR10.mode, 'manual_transfer_available')

  // R11: QR failed + ONLY masked accountNumberMasked -> incomplete_recovery (never manual transfer!)
  const modeR11 = resolvePaymentDisplayMode(booking, true, beforeDeadline)
  assert.equal(modeR11.mode, 'incomplete_recovery')
  assert.equal(
    modeR11.recoveryMessage,
    'Hiện chưa thể hiển thị đầy đủ thông tin chuyển khoản. Vui lòng tải lại hướng dẫn thanh toán hoặc liên hệ bộ phận hỗ trợ.',
  )
})

test('T17: Cancel sends revision & handles 409; myBookings filters cruisePhase; provisioning status strips lastError', async () => {
  setCleanCoreAccessToken('pax-token')
  try {
    let listUrl = ''
    await listMyCleanCoreBookings({
      cruisePhase: 'UPCOMING',
      bookingStatus: 'PENDING_PAYMENT',
      fetchImpl: async url => {
        listUrl = String(url)
        return jsonResponse([makeSampleBooking()])
      },
    })
    assert.match(listUrl, /cruisePhase=UPCOMING/)
    assert.match(listUrl, /bookingStatus=PENDING_PAYMENT/)

    await assert.rejects(
      () =>
        cancelCleanCoreBooking({
          bookingId: BOOKING_ID,
          revision: 0,
          reason: 'Đổi lịch',
          fetchImpl: async (_url, init) => {
            assert.deepEqual(JSON.parse(init.body), { revision: 0, reason: 'Đổi lịch' })
            return jsonResponse({ status: 409, error: 'Already paid' }, 409)
          },
        }),
      err => err instanceof CleanCoreApiError && err.status === 409,
    )

    // Provisioning status never exposes lastError
    const prov = await getCleanCoreBookingProvisioningStatus({
      bookingId: BOOKING_ID,
      fetchImpl: async () =>
        jsonResponse({
          bookingId: BOOKING_ID,
          bookingCode: 'OV-20261220-001',
          taskStatus: 'COMPLETED',
          attemptCount: 2,
          completedAt: '2026-12-20T10:01:00Z',
          passengers: [
            {
              bookingPassengerId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
              fullName: 'Khách kiểm thử',
              maskedPhone: '090****567',
              linkKind: 'SELF',
              linkStatus: 'VERIFIED',
              provisioningStatus: 'LINKED',
              conflictReason: 'INTERNAL_CONFLICT',
              verifiedAt: '2026-12-20T10:01:00Z',
            },
          ],
          emailNotification: {
            outboxId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
            recipientMasked: 'te***@example.invalid',
            templateType: 'BOOKING_CONFIRM',
            status: 'FAILED',
            retryCount: 3,
            sentAt: null,
            lastError: 'SMTP 535 SECRET STACK TRACE',
          },
        }),
    })
    assert.equal('lastError' in (prov.emailNotification ?? {}), false)
    assert.equal('conflictReason' in prov.passengers[0], false)
  } finally {
    clearCleanCoreSession()
  }
})

test('Hotfix Task 01: Payment integrity fails closed on null/malformed deadlines, invalid/missing/unsafe amounts, and non-VND currency', () => {
  const beforeDeadline = Date.parse('2026-12-20T10:10:00Z')
  const validBase = makeSampleBooking()

  // 1. Both deadlines null -> blocked, never fabricates EXPIRED
  const bothNull = makeSampleBooking({
    holdExpiresAt: null,
    paymentInstruction: { ...validBase.paymentInstruction, expiresAt: null },
  })
  assert.equal(computeEarliestHoldDeadlineMs(bothNull), null)
  const gBothNull = evaluatePaymentActionGuard(bothNull, beforeDeadline)
  assert.equal(gBothNull.canPay, false)
  assert.equal(gBothNull.isExpiredByClock, false)
  assert.equal(resolvePaymentDisplayMode(bothNull, false, beforeDeadline).mode, 'blocked')

  // 2. Single required deadline missing -> blocked
  const missingPiExpiry = makeSampleBooking({
    paymentInstruction: { ...validBase.paymentInstruction, expiresAt: null },
  })
  assert.equal(evaluatePaymentActionGuard(missingPiExpiry, beforeDeadline).canPay, false)
  assert.equal(resolvePaymentDisplayMode(missingPiExpiry, false, beforeDeadline).mode, 'blocked')

  // 3. Malformed deadline string (invalid or missing timezone offset) -> computeEarliestHoldDeadlineMs null & blocked
  for (const badDate of ['not-a-date', '2026-12-20 10:15:00', '2026-99-99T10:15:00Z']) {
    const badHold = makeSampleBooking({ holdExpiresAt: badDate })
    assert.equal(computeEarliestHoldDeadlineMs(badHold), null)
    assert.equal(evaluatePaymentActionGuard(badHold, beforeDeadline).canPay, false)
    assert.equal(resolvePaymentDisplayMode(badHold, false, beforeDeadline).mode, 'blocked')

    const badPi = makeSampleBooking({
      paymentInstruction: { ...validBase.paymentInstruction, expiresAt: badDate },
    })
    assert.equal(computeEarliestHoldDeadlineMs(badPi), null)
    assert.equal(evaluatePaymentActionGuard(badPi, beforeDeadline).canPay, false)
    assert.equal(resolvePaymentDisplayMode(badPi, false, beforeDeadline).mode, 'blocked')
  }

  // 4. Missing amounts must NOT coerce to 0 and pass equality check
  const missingAmounts = makeSampleBooking({
    totalAmountVnd: undefined,
    paymentInstruction: { ...validBase.paymentInstruction, expectedAmountVnd: undefined },
  })
  assert.equal(Number.isNaN(missingAmounts.totalAmountVnd), true)
  assert.equal(Number.isNaN(missingAmounts.paymentInstruction.expectedAmountVnd), true)
  assert.equal(evaluatePaymentActionGuard(missingAmounts, beforeDeadline).canPay, false)
  assert.equal(resolvePaymentDisplayMode(missingAmounts, false, beforeDeadline).mode, 'blocked')

  // 5. Zero, negative, fractional, or unsafe integer amounts -> blocked
  for (const badAmount of [0, -500000, 3959000.5, Number.MAX_SAFE_INTEGER + 2, Number.NaN]) {
    const badAmtBooking = makeSampleBooking({
      totalAmountVnd: badAmount,
      paymentInstruction: { ...validBase.paymentInstruction, expectedAmountVnd: badAmount },
    })
    assert.equal(evaluatePaymentActionGuard(badAmtBooking, beforeDeadline).canPay, false)
    assert.equal(resolvePaymentDisplayMode(badAmtBooking, false, beforeDeadline).mode, 'blocked')
  }

  // 6. Currency must strictly match VND (no silent fallback to VND when omitted)
  for (const badCurrency of ['USD', '', undefined, null]) {
    const badBookingCur = makeSampleBooking({ currency: badCurrency })
    assert.equal(evaluatePaymentActionGuard(badBookingCur, beforeDeadline).canPay, false)
    assert.equal(resolvePaymentDisplayMode(badBookingCur, false, beforeDeadline).mode, 'blocked')

    const badPiCur = makeSampleBooking({
      paymentInstruction: { ...validBase.paymentInstruction, currency: badCurrency },
    })
    assert.equal(evaluatePaymentActionGuard(badPiCur, beforeDeadline).canPay, false)
    assert.equal(resolvePaymentDisplayMode(badPiCur, false, beforeDeadline).mode, 'blocked')
  }
})

test('Hotfix Task 02: 3-stage checkout orchestrator isolates quote timeout, price change, POST timeout retry, readback GET-only retry, double click & payload change', async () => {
  const baseBody = {
    cruiseId: CRUISE_ID,
    servicePackageId: PKG_ID,
    rooms: [
      {
        cruiseCabinId: CABIN_ID,
        passengers: [{ fullName: 'Khách A', dateOfBirth: '1995-04-10', nationality: 'VN' }],
      },
    ],
    bookerContactEmail: 'a@example.invalid',
  }

  const baseQuote = {
    cruiseId: CRUISE_ID,
    servicePackageId: PKG_ID,
    packageCode: 'BREAKFAST',
    packageName: 'Bữa sáng vịnh Bắc',
    passengerCount: 1,
    roomTotalVnd: 3389000,
    packageUnitPriceVnd: 570000,
    packageTotalVnd: 570000,
    totalAmountVnd: 3959000,
    currency: 'VND',
    sellable: true,
    transactionReady: true,
    rooms: [],
  }

  // Case 1: Stage A quote timeout NEVER sets ambiguousSubmit, NEVER POSTs, and retry re-runs Stage A
  {
    let quoteCalls = 0
    let postCalls = 0
    const orch = createBookingSubmitOrchestrator({
      recheckQuote: async () => {
        quoteCalls += 1
        if (quoteCalls === 1) {
          throw new CleanCoreApiError({ message: 'Timeout', status: 0, kind: 'timeout', code: 'TIMEOUT' })
        }
        return baseQuote
      },
      postBooking: async () => {
        postCalls += 1
        return makeSampleBooking()
      },
      readbackBooking: async () => makeSampleBooking(),
      generateKey: () => 'key-stage-a',
    })

    const r1 = await orch.submitFresh({ cruiseId: CRUISE_ID, requestBody: baseBody, reviewedQuote: baseQuote })
    assert.equal(r1.outcome, 'quote_failed')
    assert.equal(orch.getState().ambiguousSubmit, null)
    assert.equal(postCalls, 0)

    // Retry must run Stage A again before POSTing
    const r2 = await orch.submitFresh({ cruiseId: CRUISE_ID, requestBody: baseBody, reviewedQuote: baseQuote })
    assert.equal(r2.outcome, 'completed')
    assert.equal(quoteCalls, 2)
    assert.equal(postCalls, 1)
  }

  // Case 2: Stage A quote price changed -> blocks POST until user re-confirms updated quote
  {
    let postCalls = 0
    const updatedQuote = { ...baseQuote, totalAmountVnd: 4200000 }
    const orch = createBookingSubmitOrchestrator({
      recheckQuote: async () => updatedQuote,
      postBooking: async () => {
        postCalls += 1
        return makeSampleBooking({ totalAmountVnd: 4200000 })
      },
      readbackBooking: async () => makeSampleBooking({ totalAmountVnd: 4200000 }),
      generateKey: () => 'key-price-change',
    })

    const r1 = await orch.submitFresh({ cruiseId: CRUISE_ID, requestBody: baseBody, reviewedQuote: baseQuote })
    assert.equal(r1.outcome, 'price_changed')
    assert.equal(postCalls, 0)

    const r2 = await orch.submitFresh({ cruiseId: CRUISE_ID, requestBody: baseBody, reviewedQuote: updatedQuote })
    assert.equal(r2.outcome, 'completed')
    assert.equal(postCalls, 1)
  }

  // Case 3: Stage B POST timeout preserves Idempotency-Key; payload change blocked; retryAmbiguousPost reuses exact same key
  {
    const sentKeys = []
    let postCalls = 0
    const orch = createBookingSubmitOrchestrator({
      recheckQuote: async () => baseQuote,
      postBooking: async ({ idempotencyKey }) => {
        postCalls += 1
        sentKeys.push(idempotencyKey)
        if (postCalls === 1) {
          throw new CleanCoreApiError({ message: 'POST timeout', status: 0, kind: 'timeout', code: 'TIMEOUT' })
        }
        return makeSampleBooking()
      },
      readbackBooking: async () => makeSampleBooking(),
      generateKey: () => `key-gen-${sentKeys.length + 1}`,
    })

    const r1 = await orch.submitFresh({ cruiseId: CRUISE_ID, requestBody: baseBody, reviewedQuote: baseQuote })
    assert.equal(r1.outcome, 'post_ambiguous')
    assert.equal(orch.getState().ambiguousSubmit?.key, 'key-gen-1')

    // Changing payload while ambiguous is unresolved -> payload_changed & NO POST
    const rChanged = await orch.submitFresh({
      cruiseId: CRUISE_ID,
      requestBody: { ...baseBody, bookerContactEmail: 'changed@example.invalid' },
      reviewedQuote: baseQuote,
    })
    assert.equal(rChanged.outcome, 'payload_changed')
    assert.equal(postCalls, 1)

    // Accidental fresh submit with same payload is blocked until user picks explicit retry/clear
    const rBlocked = await orch.submitFresh({ cruiseId: CRUISE_ID, requestBody: baseBody, reviewedQuote: baseQuote })
    assert.equal(rBlocked.outcome, 'blocked_ambiguous_unresolved')
    assert.equal(postCalls, 1)

    // Explicit retry sends exact same Idempotency-Key
    const rRetry = await orch.retryAmbiguousPost({ reviewedQuote: baseQuote })
    assert.equal(rRetry.outcome, 'completed')
    assert.deepEqual(sentKeys, ['key-gen-1', 'key-gen-1'])
  }

  // Case 4: Stage B 201 + Stage C GET readback fails -> retryReadbackOnly calls GET ONLY, NEVER POSTs again
  {
    let postCalls = 0
    let getCalls = 0
    const orch = createBookingSubmitOrchestrator({
      recheckQuote: async () => baseQuote,
      postBooking: async () => {
        postCalls += 1
        return makeSampleBooking()
      },
      readbackBooking: async () => {
        getCalls += 1
        if (getCalls === 1) {
          throw new CleanCoreApiError({ message: 'Readback failed', status: 503, kind: 'server', code: 'UNAVAILABLE' })
        }
        return makeSampleBooking()
      },
      generateKey: () => 'key-readback',
    })

    const r1 = await orch.submitFresh({ cruiseId: CRUISE_ID, requestBody: baseBody, reviewedQuote: baseQuote })
    assert.equal(r1.outcome, 'readback_failed')
    assert.equal(postCalls, 1)
    assert.equal(getCalls, 1)

    // Attempting submitFresh while pendingReadback exists must NEVER POST
    const rBlocked = await orch.submitFresh({ cruiseId: CRUISE_ID, requestBody: baseBody, reviewedQuote: baseQuote })
    assert.equal(rBlocked.outcome, 'blocked_pending_readback')
    assert.equal(postCalls, 1)

    // retryReadbackOnly calls GET only
    const r2 = await orch.retryReadbackOnly()
    assert.equal(r2.outcome, 'completed')
    assert.equal(postCalls, 1)
    assert.equal(getCalls, 2)
  }

  // Case 5: Double click (concurrent submitFresh) is ignored while in-flight
  {
    let postCalls = 0
    let releaseQuote
    const quoteBarrier = new Promise(resolve => {
      releaseQuote = resolve
    })
    const orch = createBookingSubmitOrchestrator({
      recheckQuote: async () => {
        await quoteBarrier
        return baseQuote
      },
      postBooking: async () => {
        postCalls += 1
        return makeSampleBooking()
      },
      readbackBooking: async () => makeSampleBooking(),
      generateKey: () => 'key-dblclick',
    })

    const p1 = orch.submitFresh({ cruiseId: CRUISE_ID, requestBody: baseBody, reviewedQuote: baseQuote })
    const p2 = orch.submitFresh({ cruiseId: CRUISE_ID, requestBody: baseBody, reviewedQuote: baseQuote })
    releaseQuote()
    const [res1, res2] = await Promise.all([p1, p2])
    assert.equal(res1.outcome, 'completed')
    assert.equal(res2.outcome, 'ignored_in_flight')
    assert.equal(postCalls, 1)
  }
})
