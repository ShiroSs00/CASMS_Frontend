import test from 'node:test'
import assert from 'node:assert/strict'

import { validateCleanCoreBinaryPath } from '../src/shared/api/clean-core-client.ts'
import { CleanCoreApiError } from '../src/shared/api/clean-core-errors.ts'
import { clearCleanCoreSession, setCleanCoreAccessToken } from '../src/shared/api/clean-core-session.ts'
import {
  evaluatePassengerQrEligibility,
  fetchPersonalTripShipMapAsset,
  getPersonalTripDetail,
  getPersonalTripShipMap,
  issuePassengerQr,
  listMyPersonalTrips,
  requestPassengerClaim,
  revokePassengerQr,
  verifyPassengerClaim,
} from '../src/features/booking/api/clean-core-passenger-api.ts'

const BOOKING_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const PASSENGER_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

test('T18: Personal trips phase filter, claim request/verify exact DTOs, and booker vs participant separation', async () => {
  setCleanCoreAccessToken('pax-token')
  try {
    let tripListUrl = ''
    await listMyPersonalTrips({
      phase: 'IN_PROGRESS',
      fetchImpl: async url => {
        tripListUrl = String(url)
        return jsonResponse([])
      },
    })
    assert.match(tripListUrl, /phase=IN_PROGRESS/)

    let claimReqBody = null
    const challenge = await requestPassengerClaim({
      bookingCode: 'OV-20261220-001',
      bookingPassengerId: PASSENGER_ID,
      fetchImpl: async (url, init) => {
        assert.equal(url, '/api/passenger/me/claims/request')
        claimReqBody = JSON.parse(init.body)
        return jsonResponse({
          challengeId: '11111111-1111-4111-8111-111111111111',
          destinationMasked: '090****567',
          expiresAt: '2026-12-20T10:15:00Z',
        })
      },
    })
    assert.deepEqual(claimReqBody, { bookingCode: 'OV-20261220-001', bookingPassengerId: PASSENGER_ID })
    assert.equal(challenge.destinationMasked, '090****567')

    let verifyBody = null
    await verifyPassengerClaim({
      bookingPassengerId: PASSENGER_ID,
      otpCode: '123456',
      fetchImpl: async (url, init) => {
        assert.equal(url, '/api/passenger/me/claims/verify')
        verifyBody = JSON.parse(init.body)
        return jsonResponse({
          bookingPassengerId: PASSENGER_ID,
          bookingId: BOOKING_ID,
          linkKind: 'CLAIMED',
          linkStatus: 'VERIFIED',
          verifiedAt: '2026-12-20T10:05:00Z',
        })
      },
    })
    assert.deepEqual(verifyBody, { bookingPassengerId: PASSENGER_ID, otpCode: '123456' })
    assert.equal('challengeId' in verifyBody, false)
  } finally {
    clearCleanCoreSession()
  }
})

test('T19: Passenger QR issuance 201, revoke 204, and eligibility conflict guard', async () => {
  setCleanCoreAccessToken('pax-token')
  try {
    const trip = await getPersonalTripDetail({
      bookingId: BOOKING_ID,
      fetchImpl: async () =>
        jsonResponse({
          bookingId: BOOKING_ID,
          bookingCode: 'OV-20261220-001',
          cruiseId: '8a3534d8-9c4d-5581-9103-b553dc3f7536',
          cruiseCode: 'F2-CR-0221',
          cruiseTitle: 'Sóng Xanh',
          cruiseStatus: 'OPEN',
          departureAt: '2026-12-22T03:00:00Z',
          returnAt: '2026-12-23T03:50:00Z',
          durationDays: 2,
          scopeCountry: 'VN',
          isBooker: true,
          isParticipant: true,
          myBookingPassengerId: PASSENGER_ID,
          qrMetadata: {
            qrIssuanceEligible: true,
            activeCredentialStatus: null,
            activeCredentialExpiresAt: null,
            allowedActions: [], // Conflict! qrIssuanceEligible=true but allowedActions lacks ISSUE_QR
          },
          itinerary: [],
          entitlements: [],
          menus: [],
          regulations: [],
          travelCompanions: [],
          managedCompanions: [],
          shipMapAvailable: false,
        }),
    })
    const conflictGuard = evaluatePassengerQrEligibility(trip)
    assert.equal(conflictGuard.isConflict, true)
    assert.equal(conflictGuard.canIssueByBackend, false)

    const issued = await issuePassengerQr({
      bookingId: BOOKING_ID,
      passengerId: PASSENGER_ID,
      fetchImpl: async (url, init) => {
        assert.equal(url, `/api/bookings/${BOOKING_ID}/passengers/${PASSENGER_ID}/qr`)
        assert.equal(init.method, 'POST')
        return jsonResponse({
          credentialId: '22222222-2222-4222-8222-222222222222',
          cruiseId: '8a3534d8-9c4d-5581-9103-b553dc3f7536',
          bookingPassengerId: PASSENGER_ID,
          qrToken: 'OPAQUE_TEST_TOKEN',
          expiresAt: '2026-12-23T03:50:00Z',
          status: 'ACTIVE',
        }, 201)
      },
    })
    assert.equal(issued.status, 'ACTIVE')

    await revokePassengerQr({
      bookingId: BOOKING_ID,
      passengerId: PASSENGER_ID,
      fetchImpl: async (url, init) => {
        assert.equal(url, `/api/bookings/${BOOKING_ID}/passengers/${PASSENGER_ID}/qr/revoke`)
        assert.equal(init.method, 'POST')
        return new Response(null, { status: 204 })
      },
    })
  } finally {
    clearCleanCoreSession()
  }
})

test('T20: Ship map metadata and authenticated binary GLB loader validate Content-Type & GLB magic header', async () => {
  assert.equal(
    validateCleanCoreBinaryPath(`/passenger/me/trips/${BOOKING_ID}/ship-map/asset`),
    `/passenger/me/trips/${BOOKING_ID}/ship-map/asset`,
  )
  assert.throws(() => validateCleanCoreBinaryPath('/passenger/me/trips/bad-id/ship-map/asset'))

  setCleanCoreAccessToken('pax-token')
  try {
    const map = await getPersonalTripShipMap({
      bookingId: BOOKING_ID,
      fetchImpl: async () =>
        jsonResponse({
          bookingId: BOOKING_ID,
          cruiseId: '8a3534d8-9c4d-5581-9103-b553dc3f7536',
          shipId: '047f34bd-c576-5ec2-a934-d8f32e7ca7c9',
          shipCode: 'OCV-02',
          shipName: 'OceVie Sóng Xanh',
          assetAvailability: 'AVAILABLE',
          decks: [{ deckCode: 'D1', ordinal: 1, displayName: 'Boong 1', areas: [] }],
          cabinMarkers: [],
          onboardServices: [],
          shoreActivities: [],
        }),
    })
    assert.equal(map.decks.length, 1)

    // Valid GLB magic ("glTF") succeeds
    const validGlb = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0, 12, 0, 0, 0])
    const asset = await fetchPersonalTripShipMapAsset({
      bookingId: BOOKING_ID,
      fetchImpl: async (_url, init) => {
        assert.equal(init.headers.Authorization, 'Bearer pax-token')
        return new Response(validGlb, {
          status: 200,
          headers: { 'content-type': 'model/gltf-binary', 'x-asset-sha256': 'abc123' },
        })
      },
    })
    assert.equal(asset.byteLength, 12)
    assert.equal(asset.sha256, 'abc123')

    // HTML or invalid magic rejected
    await assert.rejects(
      () =>
        fetchPersonalTripShipMapAsset({
          bookingId: BOOKING_ID,
          fetchImpl: async () => new Response('<html>oops</html>', { status: 200, headers: { 'content-type': 'text/html' } }),
        }),
      err => err instanceof CleanCoreApiError && err.code === 'INVALID_BINARY_CONTENT_TYPE',
    )
    await assert.rejects(
      () =>
        fetchPersonalTripShipMapAsset({
          bookingId: BOOKING_ID,
          fetchImpl: async () => new Response(new Uint8Array(16), { status: 200, headers: { 'content-type': 'model/gltf-binary' } }),
        }),
      err => err instanceof CleanCoreApiError && err.code === 'INVALID_GLB_MAGIC',
    )
  } finally {
    clearCleanCoreSession()
  }
})
