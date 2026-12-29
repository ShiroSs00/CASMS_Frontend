import test from 'node:test'
import assert from 'node:assert/strict'

import {
  clearCleanCoreSession,
  decodeJwtExpMs,
  getCleanCoreAccessToken,
  getCleanCoreServerNowMs,
  recordCleanCoreServerDate,
  setCleanCoreAccessToken,
  subscribeCleanCoreUnauthorized,
} from '../src/shared/api/clean-core-session.ts'
import { CleanCoreApiError, parseCleanCoreHttpError } from '../src/shared/api/clean-core-errors.ts'
import {
  canonicalRevision,
  cleanCoreBinaryRequest,
  validateCleanCoreRelativePath,
} from '../src/shared/api/clean-core-client.ts'
import {
  changeCleanCorePassword,
  peekCleanCorePassengerActivationToken,
  safeCleanCoreCustomerNextPath,
  scrubCleanCorePassengerActivationUrl,
  validatePasswordStrength,
  validatePhoneInput,
} from '../src/features/customer-auth/clean-core/clean-core-customer-iam.ts'
import {
  getPersonalTripShipMap,
  requestPassengerClaim,
  verifyPassengerClaim,
} from '../src/features/booking/api/clean-core-passenger-api.ts'
import { passengerBenefitState } from '../src/features/booking/lib/passenger-overview.ts'
import {
  formatDateTimeIct,
  formatOperationalStatusLabel,
  formatTimeIct,
  formatTimingStatusLabel,
} from '../src/features/booking/lib/clean-core-format.ts'

const PAX_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: {
      ...(status === 204 ? {} : { 'content-type': 'application/json' }),
      ...extraHeaders,
    },
  })
}

test('W0-B01: changeCleanCorePassword 401 preserves live session and 400 shows password copy (not OTP)', async () => {
  clearCleanCoreSession()
  setCleanCoreAccessToken('pax-live-token')
  let unauthorizedCount = 0
  const unsub = subscribeCleanCoreUnauthorized(() => { unauthorizedCount += 1 })
  try {
    // 401 wrong current password MUST NOT log out the passenger
    await assert.rejects(
      () => changeCleanCorePassword({
        currentPassword: 'WrongCurrentPassword1!',
        newPassword: 'BrandNewPassword123!',
        fetchImpl: async () => jsonResponse({ status: 401, error: 'Unauthorized' }, 401),
      }),
      err => {
        assert.ok(err instanceof CleanCoreApiError)
        assert.equal(err.status, 401)
        assert.match(err.message, /Mật khẩu hiện tại không đúng/i)
        return true
      },
    )
    assert.equal(unauthorizedCount, 0)
    assert.equal(getCleanCoreAccessToken(), 'pax-live-token')

    // 400 bad new password shows password validation message (never OTP)
    await assert.rejects(
      () => changeCleanCorePassword({
        currentPassword: 'CurrentPassword123!',
        newPassword: 'SamePassword123!',
        fetchImpl: async () => jsonResponse({ status: 400, error: 'Bad Request' }, 400),
      }),
      err => {
        assert.ok(err instanceof CleanCoreApiError)
        assert.equal(err.status, 400)
        assert.match(err.message, /Mật khẩu mới/i)
        assert.doesNotMatch(err.message, /OTP/i)
        return true
      },
    )

    // >72 UTF-8 bytes rejected client-side before fetch
    let fetched = false
    await assert.rejects(
      () => changeCleanCorePassword({
        currentPassword: 'CurrentPassword123!',
        newPassword: 'ệ'.repeat(25), // 75 UTF-8 bytes
        fetchImpl: async () => { fetched = true; return new Response(null, { status: 204 }) },
      }),
      err => err instanceof CleanCoreApiError && err.status === 400,
    )
    assert.equal(fetched, false)
  } finally {
    unsub()
    clearCleanCoreSession()
  }
})

test('W0-B02: StrictMode-safe passenger activation token peek & scrub', () => {
  let currentUrl = '/activate#token=PaxToken_9876'
  const mockBrowser = {
    location: {
      get pathname() { return currentUrl.split(/[?#]/)[0] },
      get search() {
        const qIdx = currentUrl.indexOf('?')
        if (qIdx < 0) return ''
        const hIdx = currentUrl.indexOf('#', qIdx)
        return hIdx < 0 ? currentUrl.slice(qIdx) : currentUrl.slice(qIdx, hIdx)
      },
      get hash() {
        const hIdx = currentUrl.indexOf('#')
        return hIdx < 0 ? '' : currentUrl.slice(hIdx)
      },
    },
    history: {
      state: null,
      replaceState(_s, _t, next) { currentUrl = String(next) },
    },
  }

  assert.equal(peekCleanCorePassengerActivationToken(mockBrowser), 'PaxToken_9876')
  assert.equal(peekCleanCorePassengerActivationToken(mockBrowser), 'PaxToken_9876')
  scrubCleanCorePassengerActivationUrl(mockBrowser)
  assert.equal(currentUrl, '/activate')
  assert.equal(peekCleanCorePassengerActivationToken(mockBrowser), null)

  // Query token is rejected & scrubbed
  currentUrl = '/activate?token=LeakToken#token=PaxToken_9876'
  assert.equal(peekCleanCorePassengerActivationToken(mockBrowser), null)
  scrubCleanCorePassengerActivationUrl(mockBrowser)
  assert.equal(currentUrl, '/activate')
})

test('W0-B03: Timing & Provisioning status formatters align with real BE enums', () => {
  for (const timing of ['ON_SCHEDULE', 'DELAYED_ESTIMATE', 'ACTUAL_RECORDED', 'ACTUAL_DELAYED']) {
    const label = formatTimingStatusLabel(timing)
    assert.ok(label.length > 0)
    assert.notEqual(label, 'Theo lịch công bố', `Missing BE timing mapping for ${timing}`)
  }

  for (const status of [
    'PENDING_VERIFICATION',
    'ACTIVE',
    'IDENTITY_CONFLICT',
    'PROVISIONED',
    'ALREADY_EXISTS',
    'VERIFICATION_REQUIRED',
    'MANAGED_COMPANION',
    'FAILED_RETRYABLE',
    'FAILED_PERMANENT',
  ]) {
    const label = formatOperationalStatusLabel(status)
    assert.ok(label.length > 0)
    assert.notEqual(label, 'Đang cập nhật', `Missing BE provisioning mapping for ${status}`)
  }
})

test('W0-B04: requestPassengerClaim supports optional bookingPassengerId & decodes returned bookingPassengerId', async () => {
  clearCleanCoreSession()
  setCleanCoreAccessToken('pax-claim-token')
  try {
    let bodySent = null
    const res = await requestPassengerClaim({
      bookingCode: 'OV-20261228-009',
      fetchImpl: async (_url, init) => {
        bodySent = JSON.parse(String(init.body))
        return jsonResponse({
          challengeId: '11111111-1111-4111-8111-111111111111',
          destinationMasked: '090****888',
          expiresAt: '2026-12-28T10:15:00Z',
          bookingPassengerId: PAX_ID,
        })
      },
    })
    assert.deepEqual(bodySent, { bookingCode: 'OV-20261228-009' })
    assert.equal(res.bookingPassengerId, PAX_ID)
  } finally {
    clearCleanCoreSession()
  }
})

test('W0-B05: Server clock calibration & UTF-8 JWT exp decoding', () => {
  const payloadJson = JSON.stringify({ sub: 'pax-1', name: 'Trần Thị Đẹp', exp: 1_910_000_000 })
  const payloadB64Url = Buffer.from(payloadJson, 'utf8').toString('base64url')
  assert.equal(decodeJwtExpMs(`hdr.${payloadB64Url}.sig`), 1_910_000_000_000)

  const serverAhead = new Date(Date.now() + 90_000).toUTCString()
  recordCleanCoreServerDate(serverAhead)
  const diff = getCleanCoreServerNowMs() - Date.now()
  assert.ok(diff >= 85_000 && diff <= 95_000)
  recordCleanCoreServerDate(new Date().toUTCString())
})

test('W1-B01: Wave 1 P1 regressions — phone validation, whitespace password, and ?passengers= preservation in next', () => {
  assert.ok(validatePhoneInput('--------'))
  assert.ok(validatePhoneInput('12345678')) // < 9 digits
  assert.equal(validatePhoneInput('0901234567'), undefined)
  assert.equal(validatePhoneInput('+84 901 234 567'), undefined)

  assert.ok(validatePasswordStrength('            '))
  assert.equal(validatePasswordStrength('StrongPass123!'), undefined)

  assert.equal(
    safeCleanCoreCustomerNextPath(`/cruises/${PAX_ID}?passengers=4`),
    `/cruises/${PAX_ID}?passengers=4`,
  )
  assert.equal(
    safeCleanCoreCustomerNextPath(`/cruises/${PAX_ID}?passengers=4&token=leak`),
    '/my-bookings',
  )
})

test('W2-B01: Wave 2 WebBooking h23 midnight formatting & P01-P07 client error hygiene', async () => {
  // h23 midnight (2026-12-20T17:05:00Z = 2026-12-21 00:05 ICT, never 24:05)
  assert.equal(formatTimeIct('2026-12-20T17:05:00Z'), '00:05')
  assert.match(formatDateTimeIct('2026-12-20T17:05:00Z'), /00:05/)
  assert.doesNotMatch(formatDateTimeIct('2026-12-20T17:05:00Z'), /24:05/)

  // P01-P07 client error hygiene (no API / Clean Core / Endpoint / GLB / revision jargon)
  assert.throws(
    () => validateCleanCoreRelativePath('https://evil.test/x'),
    err => err instanceof CleanCoreApiError
      && err.code === 'INVALID_CLEAN_CORE_PATH'
      && !/API|Clean Core|Endpoint/i.test(err.message),
  )
  assert.throws(
    () => validateCleanCoreRelativePath('/unregistered-path'),
    err => err instanceof CleanCoreApiError
      && err.code === 'UNAPPROVED_CLEAN_CORE_PATH'
      && !/API|Clean Core|Endpoint/i.test(err.message),
  )
  assert.throws(
    () => canonicalRevision(-1),
    err => err instanceof CleanCoreApiError
      && err.code === 'INVALID_REVISION'
      && !/revision/i.test(err.message),
  )

  clearCleanCoreSession()
  setCleanCoreAccessToken('pax-binary-token')
  try {
    await assert.rejects(
      () => cleanCoreBinaryRequest({
        path: `/passenger/me/trips/${PAX_ID}/ship-map/asset`,
        fetchImpl: async () => new Response('not-glb', { status: 200, headers: { 'content-type': 'text/plain' } }),
      }),
      err => err instanceof CleanCoreApiError
        && err.code === 'INVALID_BINARY_CONTENT_TYPE'
        && !/\bGLB\b/i.test(err.message),
    )
    await assert.rejects(
      () => cleanCoreBinaryRequest({
        path: `/passenger/me/trips/${PAX_ID}/ship-map/asset`,
        fetchImpl: async () => new Response(new Uint8Array(24), {
          status: 200,
          headers: { 'content-type': 'model/gltf-binary' },
        }),
      }),
      err => err instanceof CleanCoreApiError
        && err.code === 'INVALID_GLB_MAGIC'
        && !/\bGLB\b/i.test(err.message),
    )
  } finally {
    clearCleanCoreSession()
  }
})

test('W2-B-BE146: WebBooking sync with BE PR #146 (BE-04, BE-11, BE-23)', async () => {
  // BE-23: PAYMENT_EXCEPTION_REQUIRES_RECONCILIATION mapped cleanly
  const exErr = parseCleanCoreHttpError(
    409,
    JSON.stringify({ status: 409, error: 'Conflict', code: 'PAYMENT_EXCEPTION_REQUIRES_RECONCILIATION' }),
    'application/json',
    'cancel',
  )
  assert.equal(exErr.code, 'PAYMENT_EXCEPTION_REQUIRES_RECONCILIATION')
  assert.match(exErr.message, /đối soát/i)

  // BE-04: correlationId captured on 500 without leaking raw English message to user copy
  const err500 = parseCleanCoreHttpError(
    500,
    JSON.stringify({ status: 500, error: 'Internal Server Error', correlationId: 'pax-corr-99', message: 'RAW_BE_ERR' }),
    'application/json',
  )
  assert.equal(err500.correlationId, 'pax-corr-99')
  assert.doesNotMatch(err500.message, /RAW_BE_ERR|pax-corr-99/)

  // BE-11: Identical newPassword rejected client-side before fetch
  clearCleanCoreSession()
  setCleanCoreAccessToken('pax-pw-token')
  let fetched = false
  try {
    await assert.rejects(
      () => changeCleanCorePassword({
        currentPassword: 'SamePassword123!',
        newPassword: 'SamePassword123!',
        fetchImpl: async () => { fetched = true; return new Response(null, { status: 204 }) },
      }),
      err => err instanceof CleanCoreApiError && err.code === 'PASSWORD_UNCHANGED',
    )
    assert.equal(fetched, false)
  } finally {
    clearCleanCoreSession()
  }
})

test('FE-A: claim accepts the known passenger on older servers, never substitutes a challenge ID', async () => {
  clearCleanCoreSession()
  setCleanCoreAccessToken('claim-fixture')
  const response = {
    challengeId: '11111111-1111-4111-8111-111111111111',
    destinationMasked: '09****88', expiresAt: '2027-01-01T00:15:00Z',
  }
  const run = (id, fields) => requestPassengerClaim({
    bookingCode: 'OV-TEST', bookingPassengerId: id, fetchImpl: async () => jsonResponse({ ...response, ...fields }),
  })
  try {
    assert.equal((await run(PAX_ID)).bookingPassengerId, PAX_ID)
    assert.equal((await run(null)).bookingPassengerId, null)
    await assert.rejects(run(PAX_ID, { bookingPassengerId: response.challengeId }), { code: 'INVALID_CLAIM_REQUEST_RESPONSE' })
    await assert.rejects(run(null, { bookingPassengerId: 'bad' }), { code: 'INVALID_CLAIM_REQUEST_RESPONSE' })
    await assert.rejects(run(null, { expiresAt: 'invalid' }), { code: 'INVALID_CLAIM_REQUEST_RESPONSE' })
  } finally {
    clearCleanCoreSession()
  }
})

test('FE-A: claim verification rejects mismatched passengers and pending states', async () => {
  clearCleanCoreSession()
  setCleanCoreAccessToken('claim-fixture')
  const bookingId = '11111111-1111-4111-8111-111111111111'
  const verify = (id, status) => verifyPassengerClaim({
    bookingPassengerId: PAX_ID, otpCode: '123456',
    fetchImpl: async () => jsonResponse({ bookingId, bookingPassengerId: id, linkStatus: status }),
  })
  try {
    assert.equal((await verify(PAX_ID, 'ACTIVE')).linkStatus, 'ACTIVE')
    await assert.rejects(verify(bookingId, 'ACTIVE'), { code: 'INVALID_CLAIM_VERIFY_RESPONSE' })
    await assert.rejects(verify(PAX_ID, 'PENDING_VERIFICATION'), { code: 'INVALID_CLAIM_VERIFY_RESPONSE' })
  } finally {
    clearCleanCoreSession()
  }
})

test('BE-R3 Sync: ALREADY_LINKED, OTP_RESEND_COOLDOWN, ShipMap modelCabinCode & REVOKED/EXPIRED entitlementState', async () => {
  const linkedErr = parseCleanCoreHttpError(
    409,
    JSON.stringify({ status: 409, error: 'Conflict', code: 'ALREADY_LINKED' }),
    'application/json',
    'claim',
  )
  assert.equal(linkedErr.code, 'ALREADY_LINKED')
  assert.match(linkedErr.message, /đã được liên kết/i)

  const cooldownErr = parseCleanCoreHttpError(
    429,
    JSON.stringify({ status: 429, error: 'Too Many Requests', code: 'OTP_RESEND_COOLDOWN' }),
    'application/json',
    'claim',
  )
  assert.equal(cooldownErr.code, 'OTP_RESEND_COOLDOWN')
  assert.match(cooldownErr.message, /giãn cách/i)

  // BE-R3-18 / S5-12: ShipMap cabinMarkers[].modelCabinCode
  clearCleanCoreSession()
  setCleanCoreAccessToken('ship-map-r3')
  const bookingId = '11111111-1111-4111-8111-111111111111'
  try {
    const map = await getPersonalTripShipMap({
      bookingId,
      fetchImpl: async () =>
        jsonResponse({
          bookingId,
          cruiseId: '22222222-2222-4222-8222-222222222222',
          shipId: '33333333-3333-4333-8333-333333333333',
          shipCode: 'OV-01',
          shipName: 'Vịnh Ngọc',
          decks: [],
          cabinMarkers: [
            {
              bookingPassengerId: PAX_ID,
              label: 'Bạn',
              cabinCode: 'HOR-02',
              modelCabinCode: 'CAB_D02_02',
              cabinTypeName: 'Horizon Suite',
              deckCode: 'D02',
              managedCompanion: false,
            },
          ],
          onboardServices: [],
          shoreActivities: [],
        }),
    })
    assert.equal(map.cabinMarkers[0].modelCabinCode, 'CAB_D02_02')
  } finally {
    clearCleanCoreSession()
  }

  // BE-R3-18 / S5-12: derived entitlementState EXPIRED & REVOKED
  const now = Date.parse('2026-12-29T08:00:00Z')
  const baseEnt = {
    status: 'ACTIVE',
    validFrom: '2026-12-28T00:00:00Z',
    validTo: '2026-12-30T00:00:00Z',
    currentlyScheduled: false,
    scheduledWindows: [],
  }
  assert.equal(passengerBenefitState({ ...baseEnt, entitlementState: 'REVOKED' }, now), 'expired')
  assert.equal(passengerBenefitState({ ...baseEnt, entitlementState: 'EXPIRED' }, now), 'expired')
  assert.equal(passengerBenefitState({ ...baseEnt, entitlementState: 'USED' }, now), 'used')
  assert.equal(passengerBenefitState({ ...baseEnt, entitlementState: 'HAS_ENTITLEMENT' }, now), 'available')
})
