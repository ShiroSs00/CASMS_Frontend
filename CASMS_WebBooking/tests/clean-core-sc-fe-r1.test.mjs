import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { validateCleanCoreRelativePath } from '../src/shared/api/clean-core-client.ts'
import {
  decodePublicCruiseDetail,
  getPublicCruiseDetail,
  listPublicCruises,
  requestPublicCruiseQuote,
  resolvePublicCruiseCta,
} from '../src/features/booking/api/clean-core-public-booking-api.ts'

const fixtures = JSON.parse(
  readFileSync(new URL('./fixtures/p04-public-api-fixtures.json', import.meta.url), 'utf8'),
)

const CRUISE_ID = fixtures.cases.detail.response.id
const PKG_ID = fixtures.cases.quote.request.servicePackageId
const CABIN_ID = fixtures.cases.quote.request.rooms[0].cruiseCabinId

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

test('FE-09 / T14: WebBooking Clean Core allowlist, sellable vs visible distinction, exact BE quote contract & zero internalNote leak', async () => {
  assert.equal(validateCleanCoreRelativePath('/public/cruises'), '/public/cruises')
  assert.equal(validateCleanCoreRelativePath(`/public/cruises/${CRUISE_ID}`), `/public/cruises/${CRUISE_ID}`)
  assert.equal(validateCleanCoreRelativePath(`/public/cruises/${CRUISE_ID}/available-cabins`), `/public/cruises/${CRUISE_ID}/available-cabins`)
  assert.equal(validateCleanCoreRelativePath(`/public/cruises/${CRUISE_ID}/quote`), `/public/cruises/${CRUISE_ID}/quote`)
  assert.throws(() => validateCleanCoreRelativePath('/public/cruises/not-a-uuid'))
  assert.throws(() => validateCleanCoreRelativePath('/internal/bookings/expire-holds'))
  assert.throws(() => validateCleanCoreRelativePath('/payments/sepay/webhook'))

  // sellable=false stays viewable, CTA blocks quote & booking
  const notSellableCta = resolvePublicCruiseCta({
    sellable: false,
    transactionReady: false,
    saleState: 'NOT_YET_OPEN',
  })
  assert.equal(notSellableCta.canRequestQuote, false)
  assert.equal(notSellableCta.canProceedBooking, false)

  // sellable=true, transactionReady=false allows quote only
  const quoteOnlyCta = resolvePublicCruiseCta({
    sellable: true,
    transactionReady: false,
    saleState: 'OPEN',
  })
  assert.equal(quoteOnlyCta.canRequestQuote, true)
  assert.equal(quoteOnlyCta.canProceedBooking, false)
  assert.match(quoteOnlyCta.reason, /chưa nhận đặt chỗ/)

  // sellable=true, transactionReady=true allows quote & booking
  const fullCta = resolvePublicCruiseCta({
    sellable: true,
    transactionReady: true,
    saleState: 'OPEN',
  })
  assert.equal(fullCta.canRequestQuote, true)
  assert.equal(fullCta.canProceedBooking, true)

  // Public detail projection NEVER leaks internalNote and maps exact BE fields
  const rawWithSecret = {
    ...fixtures.cases.detail.response,
    internalNote: 'SECRET_OPS_NOTE_MUST_NOT_LEAK',
  }
  const projected = decodePublicCruiseDetail(rawWithSecret)
  assert.equal('internalNote' in projected, false, 'internalNote must never be exposed in public model')
  assert.equal(projected.shipSummary?.name, 'OceVie Sóng Xanh')
  assert.equal(projected.itinerary.length, 4)
  assert.equal(projected.cabinTypes.length, 5)
  assert.equal(projected.packages.length, 3)

  // Public endpoints never send Authorization header
  let listAuthHeader = 'UNSET'
  const list = await listPublicCruises({
    fetchImpl: async (_url, init) => {
      listAuthHeader = init.headers.Authorization ?? null
      return jsonResponse(fixtures.cases.catalog.response)
    },
  })
  assert.equal(listAuthHeader, null)
  assert.equal(list.length, 9)

  const detail = await getPublicCruiseDetail({
    cruiseId: CRUISE_ID,
    fetchImpl: async () => jsonResponse(rawWithSecret),
  })
  assert.equal(detail.sellable, true)
  assert.equal(detail.transactionReady, false)

  // Quote sends EXACT BE contract { servicePackageId, rooms: [{ cruiseCabinId, passengerCount }] }
  let sentBody = null
  let quoteAuthHeader = 'UNSET'
  const quote = await requestPublicCruiseQuote({
    cruiseId: CRUISE_ID,
    body: {
      servicePackageId: PKG_ID,
      rooms: [{ cruiseCabinId: CABIN_ID, passengerCount: 1 }],
    },
    fetchImpl: async (url, init) => {
      assert.equal(url, fixtures.cases.quote.path)
      assert.equal(init.method, 'POST')
      quoteAuthHeader = init.headers.Authorization ?? null
      sentBody = JSON.parse(init.body)
      return jsonResponse(fixtures.cases.quote.response)
    },
  })
  assert.equal(quoteAuthHeader, null)
  assert.deepEqual(sentBody, fixtures.cases.quote.request)
  assert.equal('packageId' in sentBody, false)
  assert.equal('cabinSelections' in sentBody, false)
  assert.equal(quote.totalAmountVnd, 3959000)
  assert.equal('totalVnd' in quote, false)
  assert.equal('expiresAt' in quote, false)
})
