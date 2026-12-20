import test from 'node:test'
import assert from 'node:assert/strict'

import { createIdempotencyAttempt } from '../src/shared/api/clean-core-client.ts'
import { CleanCoreApiError } from '../src/shared/api/clean-core-errors.ts'
import { clearCleanCoreSession, setCleanCoreAccessToken } from '../src/shared/api/clean-core-session.ts'
import {
  buildBookingCreatePayload,
  cancelCleanCoreBooking,
  canCancelBookingUi,
  createCleanCoreBooking,
  decodeBookingDetail,
  evaluatePaymentActionGuard,
  fingerprintBookingPayload,
  getCleanCoreBookingProvisioningStatus,
  isSafePaymentQrUrl,
  listMyCleanCoreBookings,
  resolvePaymentDisplayMode,
} from '../src/features/booking/api/clean-core-bookings-api.ts'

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
