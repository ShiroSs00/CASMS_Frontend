import test from 'node:test'
import assert from 'node:assert/strict'

import { validateCleanCoreBinaryPath } from '../src/shared/api/clean-core-client.ts'
import { CleanCoreApiError } from '../src/shared/api/clean-core-errors.ts'
import { clearCleanCoreSession, setCleanCoreAccessToken } from '../src/shared/api/clean-core-session.ts'
import {
  evaluateBookerPassengerQrEligibility,
  evaluatePassengerQrEligibility,
  fetchPersonalTripShipMapAsset,
  getPersonalTripDetail,
  getPersonalTripShipMap,
  issuePassengerQr,
  listMyPersonalTrips,
  LOCAL_QR_ENCODER_AVAILABLE,
  requestPassengerClaim,
  revokePassengerQr,
  verifyPassengerClaim,
} from '../src/features/booking/api/clean-core-passenger-api.ts'
import { buildLocalQrSvgSpec, encodeLocalQrMatrix } from '../src/features/booking/lib/local-qr-svg.ts'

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
          cruiseStatus: 'APPROVED',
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

test('R3 A10 & A11: Booker vs participant QR scope, dual-role, pending link, completed/cancelled voyages, 403 & 409 QR_UNAVAILABLE', async () => {
  assert.equal(LOCAL_QR_ENCODER_AVAILABLE, true)

  const baseTrip = {
    bookingId: BOOKING_ID,
    bookingCode: 'OV-20261220-001',
    cruiseId: '8a3534d8-9c4d-5581-9103-b553dc3f7536',
    cruiseCode: 'F2-CR-0221',
    cruiseTitle: 'Sóng Xanh – Hạ Long',
    cruiseStatus: 'APPROVED',
    departureAt: '2026-12-22T03:00:00Z',
    returnAt: '2026-12-23T03:50:00Z',
    durationDays: 2,
    isParticipant: true,
    isBooker: false,
    myBookingPassengerId: PASSENGER_ID,
    myFullName: 'Hành khách A',
    myCabinCode: '202',
    myCabinTypeName: 'Balcony',
    myDeckCode: 'D2',
    myCheckinStatus: 'NOT_CHECKED_IN',
    packageName: 'Bữa sáng vịnh Bắc',
    shipSummary: null,
    itinerary: [],
    entitlements: [],
    menus: [],
    regulations: [],
    usageHistory: null,
    travelCompanions: [],
    qrMetadata: { qrIssuanceEligible: true, activeCredentialStatus: null, activeCredentialExpiresAt: null, allowedActions: ['ISSUE_QR'] },
    shipMapAvailable: false,
    cacheMetadata: null,
  }

  // A10.1: Proxy booker has NO personal QR on /my-trips, but CAN manage eligible CONFIRMED passengers on /my-bookings
  const proxyTrip = { ...baseTrip, isBooker: true, isParticipant: false, myBookingPassengerId: null }
  assert.equal(evaluatePassengerQrEligibility(proxyTrip).canIssueByBackend, false)

  const bookerConfirmed = evaluateBookerPassengerQrEligibility(
    {
      bookingStatus: 'CONFIRMED',
      paymentStatus: 'PAID',
      cruiseStatus: 'APPROVED',
      qrIssuanceAvailable: true,
      allowedActions: ['VIEW_ENTITLEMENTS', 'ISSUE_QR'],
    },
    { passengerStatus: 'CONFIRMED' },
  )
  assert.equal(bookerConfirmed.canManageByBackend, true)
  assert.equal(bookerConfirmed.canRenderScannableQr, true)

  // A10.2: Linked participant on active voyage -> eligible by BE & local SVG renderer active
  const paxActive = evaluatePassengerQrEligibility(baseTrip)
  assert.equal(paxActive.canIssueByBackend, true)
  assert.equal(paxActive.canRenderScannableQr, true)
  assert.equal(paxActive.isConflict, false)

  // A10.3: Dual-role works in both scopes; ROTATE_QR recognized
  const dualRotate = evaluatePassengerQrEligibility({
    ...baseTrip,
    isBooker: true,
    cruiseStatus: 'IN_PROGRESS',
    qrMetadata: { qrIssuanceEligible: true, activeCredentialStatus: 'ACTIVE', activeCredentialExpiresAt: null, allowedActions: ['ROTATE_QR', 'REVOKE_QR'] },
  })
  assert.equal(dualRotate.canIssueByBackend, true)
  assert.equal(dualRotate.isConflict, false)

  // A10.4: Pending verification / unlinked passenger -> blocked
  assert.equal(evaluatePassengerQrEligibility({ ...baseTrip, myBookingPassengerId: null }).canIssueByBackend, false)

  // A10.5: Non-CONFIRMED passenger in booker view -> blocked
  assert.equal(
    evaluateBookerPassengerQrEligibility(
      { bookingStatus: 'CONFIRMED', paymentStatus: 'PAID', cruiseStatus: 'APPROVED', qrIssuanceAvailable: true, allowedActions: ['ISSUE_QR'] },
      { passengerStatus: 'ACTIVE' },
    ).canManageByBackend,
    false,
  )

  // A11.1: COMPLETED, CANCELLED, and OPEN voyages block both personal & booker QR issuance
  for (const endedStatus of ['COMPLETED', 'CANCELLED', 'OPEN']) {
    assert.equal(evaluatePassengerQrEligibility({ ...baseTrip, cruiseStatus: endedStatus }).canIssueByBackend, false)
    assert.equal(
      evaluateBookerPassengerQrEligibility(
        { bookingStatus: 'CONFIRMED', paymentStatus: 'PAID', cruiseStatus: endedStatus, qrIssuanceAvailable: true, allowedActions: ['ISSUE_QR'] },
        { passengerStatus: 'CONFIRMED' },
      ).canManageByBackend,
      false,
    )
  }

  // A11.2: 403 and 409 QR_UNAVAILABLE propagate exact status/code with zero auto-retry
  setCleanCoreAccessToken('pax-token')
  try {
    let calls403 = 0
    await assert.rejects(
      () =>
        issuePassengerQr({
          bookingId: BOOKING_ID,
          passengerId: PASSENGER_ID,
          fetchImpl: async () => {
            calls403 += 1
            return jsonResponse({ status: 403, error: 'Forbidden' }, 403)
          },
        }),
      err => err instanceof CleanCoreApiError && err.status === 403,
    )
    assert.equal(calls403, 1)

    let calls409 = 0
    await assert.rejects(
      () =>
        issuePassengerQr({
          bookingId: BOOKING_ID,
          passengerId: PASSENGER_ID,
          fetchImpl: async () => {
            calls409 += 1
            return jsonResponse({ status: 409, code: 'QR_UNAVAILABLE', error: 'Not active' }, 409)
          },
        }),
      err => err instanceof CleanCoreApiError && err.status === 409 && err.code === 'QR_UNAVAILABLE',
    )
    assert.equal(calls409, 1)
  } finally {
    clearCleanCoreSession()
  }
})

test('REM-02: Pure zero-dependency ISO/IEC 18004 QR SVG encoder handles short, standard, and long opaque tokens', () => {
  assert.throws(() => encodeLocalQrMatrix(''))

  for (const token of [
    'OV-QR-SHORT-1',
    'eyJhbGciOiJIUzI1NiJ9.opaque-boarding-token-example-2027-ocevie-halong-001',
    'A'.repeat(280),
  ]) {
    const mat = encodeLocalQrMatrix(token)
    assert.equal(mat.size, mat.version * 4 + 17)
    assert.equal(mat.modules.length, mat.size * mat.size)
    // Verify top-left, top-right, bottom-left 7x7 finder pattern outer corners are dark (1)
    assert.equal(mat.modules[0], 1)
    assert.equal(mat.modules[6], 1)
    assert.equal(mat.modules[6 * mat.size], 1)
    assert.equal(mat.modules[mat.size - 1], 1)
    assert.equal(mat.modules[(mat.size - 1) * mat.size], 1)
    // Verify quiet zone >= 4 and clean SVG path output (zero external URLs)
    const spec = buildLocalQrSvgSpec(token, 4)
    assert.equal(spec.viewBoxSize, mat.size + 8)
    assert.ok(spec.pathData.startsWith('M'))
    assert.equal(spec.pathData.includes('http'), false)
  }

  // BE-HANDOFF-04: Mathematical ISO/IEC 18004 round-trip decode + Reed-Solomon syndrome proof on exact BE 46-byte "QR-<43b64url>" token
  const beToken = 'QR-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde'
  assert.equal(beToken.length, 46)
  const mat = encodeLocalQrMatrix(beToken)
  assert.equal(mat.version, 4) // 46 bytes fits cleanly in compact Version 4-M (33x33, max 62 bytes)
  const size = mat.size
  assert.equal(size, 33)

  // 1. Read format bits (copy 1) and verify BCH(15,5) parity === 0 & EC Level === M (0b00)
  let fmtBits = 0
  const fmtCoords = [
    [0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8], [7, 8], [8, 8],
    [8, 7], [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
  ]
  for (let i = 0; i < 15; i += 1) {
    fmtBits |= (mat.modules[fmtCoords[i][0] * size + fmtCoords[i][1]] & 1) << i
  }
  const rawFmt = fmtBits ^ 0x5412
  let bchRem = rawFmt
  for (let bit = 14; bit >= 10; bit -= 1) {
    if ((bchRem >>> bit) & 1) bchRem ^= 0x537 << (bit - 10)
  }
  assert.equal(bchRem, 0)
  const ecLevel = (rawFmt >>> 13) & 0b11
  const mask = (rawFmt >>> 10) & 0b111
  assert.equal(ecLevel, 0b00) // EC Level M

  // 2. Build function-module mask for Version 4 (alignment center at (26,26)) & unmask zigzag bitstream
  const isFn = new Uint8Array(size * size)
  const mark = (r, c) => { if (r >= 0 && r < size && c >= 0 && c < size) isFn[r * size + c] = 1 }
  for (const [tr, lc] of [[0, 0], [0, size - 7], [size - 7, 0]]) {
    for (let dr = -1; dr <= 7; dr += 1) for (let dc = -1; dc <= 7; dc += 1) mark(tr + dr, lc + dc)
  }
  for (let i = 0; i < size; i += 1) { mark(6, i); mark(i, 6) }
  for (let dr = -2; dr <= 2; dr += 1) for (let dc = -2; dc <= 2; dc += 1) mark(26 + dr, 26 + dc)
  for (let i = 0; i <= 8; i += 1) { mark(8, i); mark(i, 8) }
  for (let i = size - 8; i < size; i += 1) { mark(8, i); mark(i, 8) }
  mark(4 * 4 + 9, 8)

  const maskFn = (m, r, c) => [
    (r + c) % 2 === 0, r % 2 === 0, c % 3 === 0, (r + c) % 3 === 0,
    (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    ((r * c) % 2) + ((r * c) % 3) === 0,
    (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
    (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
  ][m]

  const bits = []
  let upward = true
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let step = 0; step < size; step += 1) {
      const r = upward ? size - 1 - step : step
      for (let dx = 0; dx < 2; dx += 1) {
        const c = right - dx
        if (isFn[r * size + c]) continue
        const bit = mat.modules[r * size + c] ^ (maskFn(mask, r, c) ? 1 : 0)
        bits.push(bit)
      }
    }
    upward = !upward
  }
  const codewords = []
  for (let i = 0; i + 8 <= bits.length && codewords.length < 100; i += 8) {
    let cw = 0
    for (let j = 0; j < 8; j += 1) cw = (cw << 1) | bits[i + j]
    codewords.push(cw)
  }
  assert.equal(codewords.length, 100)

  // 3. De-interleave Version 4-M (2 blocks x 32 data + 18 ec) & verify ALL 18 RS syndromes === 0 on both blocks
  const gfExp = new Uint8Array(512)
  const gfLog = new Uint8Array(256)
  for (let i = 0, x = 1; i < 255; i += 1) {
    gfExp[i] = x; gfLog[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d
  }
  for (let i = 255; i < 512; i += 1) gfExp[i] = gfExp[i - 255]
  const gfMul = (a, b) => (a === 0 || b === 0 ? 0 : gfExp[gfLog[a] + gfLog[b]])

  const blk0 = [...Array(32).keys()].map(i => codewords[i * 2]).concat([...Array(18).keys()].map(i => codewords[64 + i * 2]))
  const blk1 = [...Array(32).keys()].map(i => codewords[i * 2 + 1]).concat([...Array(18).keys()].map(i => codewords[64 + i * 2 + 1]))
  for (const blk of [blk0, blk1]) {
    for (let s = 0; s < 18; s += 1) {
      let acc = 0
      for (const cw of blk) acc = gfMul(acc, gfExp[s]) ^ cw
      assert.equal(acc, 0)
    }
  }

  // 4. Decode Byte-mode bitstream back to exact 46-byte BE token
  const dataBits = [...blk0.slice(0, 32), ...blk1.slice(0, 32)].flatMap(b =>
    [7, 6, 5, 4, 3, 2, 1, 0].map(k => (b >>> k) & 1),
  )
  const readN = (off, n) => {
    let v = 0
    for (let i = 0; i < n; i += 1) v = (v << 1) | dataBits[off + i]
    return v
  }
  assert.equal(readN(0, 4), 0b0100) // Byte mode
  const byteLen = readN(4, 8)
  assert.equal(byteLen, 46)
  const decodedBytes = new Uint8Array(byteLen)
  for (let i = 0; i < byteLen; i += 1) decodedBytes[i] = readN(12 + i * 8, 8)
  assert.equal(new TextDecoder().decode(decodedBytes), beToken)
})

test('UX-P04-4: PersonalTrip menu item enabled uses strict === true (fail-closed)', async () => {
  setCleanCoreAccessToken('pax-token')
  try {
    const trip = await getPersonalTripDetail({
      bookingId: BOOKING_ID,
      fetchImpl: async () =>
        jsonResponse({
          bookingId: BOOKING_ID,
          bookingCode: 'OV-20261220-001',
          cruiseId: '8a3534d8-9c4d-5581-9103-b553dc3f7536',
          cruiseCode: 'OV-01',
          cruiseTitle: 'Hạ Long',
          cruiseStatus: 'APPROVED',
          departureAt: '2026-12-22T03:00:00Z',
          returnAt: '2026-12-23T03:50:00Z',
          durationDays: 2,
          scopeCountry: 'VN',
          isBooker: false,
          isParticipant: true,
          myBookingPassengerId: PASSENGER_ID,
          itinerary: [],
          entitlements: [],
          menus: [
            {
              menuId: '33333333-3333-4333-8333-333333333333',
              cruiseOfferingId: '44444444-4444-4444-8444-444444444444',
              offeringName: 'Tiệc tối',
              menuName: 'Thực đơn A',
              version: 1,
              items: [
                { menuItemId: '55555555-5555-4555-8555-555555555555', displayName: 'Món hợp lệ', sortOrder: 1, enabled: true },
                { menuItemId: '66666666-6666-4666-8666-666666666666', displayName: 'Món thiếu cờ enabled', sortOrder: 2 },
                { menuItemId: '77777777-7777-4777-8777-777777777777', displayName: 'Món bị tắt', sortOrder: 3, enabled: false },
              ],
            },
          ],
          regulations: [],
          travelCompanions: [],
          managedCompanions: [],
          shipMapAvailable: false,
        }),
    })
    assert.equal(trip.menus[0].items[0].enabled, true)
    assert.equal(trip.menus[0].items[1].enabled, false)
    assert.equal(trip.menus[0].items[2].enabled, false)
  } finally {
    clearCleanCoreSession()
  }
})
