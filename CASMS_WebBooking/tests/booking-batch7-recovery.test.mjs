import './helpers/booking-loader.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { recoverQuotedBooking } from '../src/features/booking/api/booking-quote-api.ts'

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify({ success: status < 400, data }), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function makeBookingDetail(overrides = {}) {
  return {
    bookingId: 'bk-001',
    bookingReference: 'BK-20261201-0001',
    bookingStatus: 'Draft',
    cruiseId: 'cruise-bk7',
    cruiseName: 'Ha Long Voyage',
    agreedFareAmount: 5000000,
    requiredDepositAmount: 1500000,
    totalPaidAmount: 0,
    outstandingBalance: 5000000,
    fullyPaid: false,
    currency: 'VND',
    paymentPlan: 'DEPOSIT',
    contractStatus: 'Draft',
    contractReference: 'CT-001',
    holdExpiresAt: '2026-12-01T08:30:00Z',
    departureDatetime: '2027-01-15T01:00:00Z',
    returnDatetime: '2027-01-18T01:00:00Z',
    passengers: [
      {
        bookingPassengerId: 'bp-1',
        passengerId: 'p-1',
        fullName: 'Nguyen Van A',
        participationStatus: 'Active',
        cabinId: 'cab-1',
        cabinNumber: 'A101',
      },
    ],
    installments: [
      {
        sequenceNo: 1,
        requiredAmount: 1500000,
        paidAmount: 0,
        outstandingAmount: 1500000,
        paid: false,
        currency: 'VND',
        dueAt: '2026-12-01T08:30:00Z',
        status: 'Scheduled',
        installmentType: 'Deposit',
        description: 'Cọc giữ chỗ',
      },
    ],
    ...overrides,
  }
}

test('BK-05: WebBooking recoverQuotedBooking sends idempotencyKey and X-Guest-Token and returns committed booking', async () => {
  const prevFetch = globalThis.fetch
  let seenUrl = ''
  let seenGuestToken = ''
  globalThis.fetch = async (url, init) => {
    seenUrl = String(url)
    const headers = new Headers(init?.headers)
    seenGuestToken = headers.get('X-Guest-Token') ?? ''
    return jsonResponse(makeBookingDetail())
  }
  try {
    const recovered = await recoverQuotedBooking({
      cruiseId: 'cruise-bk7',
      idempotencyKey: 'idem-bk7-001',
      guestToken: 'guest-tok-001',
    })
    assert.equal(recovered.bookingReference, 'BK-20261201-0001')
    assert.ok(seenUrl.includes('/booking/recovery?idempotencyKey=idem-bk7-001'))
    assert.equal(seenGuestToken, 'guest-tok-001')
  } finally {
    globalThis.fetch = prevFetch
  }
})

test('BK-05: WebBooking recoverQuotedBooking rejects mismatched cruiseId with 502', async () => {
  const prevFetch = globalThis.fetch
  globalThis.fetch = async () => jsonResponse(makeBookingDetail({ cruiseId: 'other-cruise' }))
  try {
    await assert.rejects(
      () => recoverQuotedBooking({ cruiseId: 'cruise-bk7', idempotencyKey: 'idem-bk7-002' }),
      (err) => err?.status === 502,
    )
  } finally {
    globalThis.fetch = prevFetch
  }
})
