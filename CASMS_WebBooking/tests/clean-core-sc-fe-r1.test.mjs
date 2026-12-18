import test from 'node:test'
import assert from 'node:assert/strict'

import { validateCleanCoreRelativePath } from '../src/shared/api/clean-core-client.ts'
import {
  decodePublicCruiseDetail,
  getPublicCruiseDetail,
  listPublicCruises,
  requestPublicCruiseQuote,
  resolvePublicCruiseCta,
} from '../src/features/booking/api/clean-core-public-booking-api.ts'

const CRUISE_1 = '11111111-1111-4111-8111-111111111111'
const PKG_1 = '22222222-2222-4222-8222-222222222222'
const CABIN_1 = '33333333-3333-4333-8333-333333333333'

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

test('FE-09 / T14: WebBooking Clean Core allowlist, sellable vs visible distinction, quote flow & zero internalNote leak', async () => {
  assert.equal(validateCleanCoreRelativePath('/public/cruises'), '/public/cruises')
  assert.equal(validateCleanCoreRelativePath(`/public/cruises/${CRUISE_1}`), `/public/cruises/${CRUISE_1}`)
  assert.equal(validateCleanCoreRelativePath(`/public/cruises/${CRUISE_1}/quote`), `/public/cruises/${CRUISE_1}/quote`)
  assert.throws(() => validateCleanCoreRelativePath('/public/cruises/not-a-uuid'))

  // sellable=false stays viewable, CTA blocks booking
  const notSellableCta = resolvePublicCruiseCta({
    sellable: false,
    transactionReady: false,
    saleState: 'NOT_OPEN',
  })
  assert.equal(notSellableCta.canRequestQuote, false)
  assert.match(notSellableCta.label, /Chưa mở bán/)

  // sellable=true allows quote (even if inspection is PENDING on BE)
  const sellableCta = resolvePublicCruiseCta({
    sellable: true,
    transactionReady: true,
    saleState: 'OPEN',
  })
  assert.equal(sellableCta.canRequestQuote, true)

  // Public detail projection NEVER leaks internalNote
  const projected = decodePublicCruiseDetail({
    id: CRUISE_1,
    code: 'OV-PUB-01',
    title: 'Hạ Long 3N2Đ',
    shipName: 'OceVie Star',
    departureAt: '2026-12-20T08:00:00+07:00',
    returnAt: '2026-12-22T18:00:00+07:00',
    durationDays: 3,
    durationNights: 2,
    scopeCountry: 'VN',
    saleState: 'OPEN',
    publicDisplayEligible: true,
    sellable: true,
    transactionReady: true,
    startingRoomPriceVnd: 5000000,
    startingPackagePriceVnd: 1500000,
    minimumEstimatedBookingPriceVnd: 6500000,
    availableCabins: 10,
    remainingPassengerCapacity: 20,
    internalNote: 'SECRET_OPS_NOTE_MUST_NOT_LEAK',
    stops: [],
    cabinTypes: [{ cabinTypeId: CABIN_1, cabinTypeCode: 'DLX', cabinTypeName: 'Deluxe', minOccupancy: 1, maxOccupancy: 2, availableCabins: 10, roomPriceVnd: 5000000 }],
    packages: [{ id: PKG_1, code: 'STD', name: 'Tiêu chuẩn', unitPriceVnd: 1500000 }],
  })
  assert.equal('internalNote' in projected, false, 'internalNote must never be exposed in public model')

  // Public endpoints never send Authorization header
  let listAuthHeader = 'UNSET'
  const list = await listPublicCruises({
    fetchImpl: async (_url, init) => {
      listAuthHeader = init.headers.Authorization ?? null
      return jsonResponse([projected])
    },
  })
  assert.equal(listAuthHeader, null)
  assert.equal(list.length, 1)

  const detail = await getPublicCruiseDetail({
    cruiseId: CRUISE_1,
    fetchImpl: async () => jsonResponse(projected),
  })
  assert.equal(detail.sellable, true)

  const quote = await requestPublicCruiseQuote({
    cruiseId: CRUISE_1,
    body: { packageId: PKG_1, passengerCount: 2, cabinSelections: [{ cabinTypeId: CABIN_1, quantity: 1 }] },
    fetchImpl: async (_url, init) => {
      assert.equal(init.method, 'POST')
      return jsonResponse({
        cruiseId: CRUISE_1,
        packageId: PKG_1,
        passengerCount: 2,
        roomTotalVnd: 5000000,
        packageTotalVnd: 3000000,
        totalVnd: 8000000,
        currency: 'VND',
        expiresAt: '2026-12-20T08:15:00+07:00',
      })
    },
  })
  assert.equal(quote.totalVnd, 8000000)
})
