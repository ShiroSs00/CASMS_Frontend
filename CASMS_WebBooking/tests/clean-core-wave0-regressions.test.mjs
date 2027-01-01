import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import {
  clearCleanCoreSession,
  decodeJwtExpMs,
  getCleanCoreAccessToken,
  getCleanCoreServerNowMs,
  recordCleanCoreServerDate,
  setCleanCoreAccessToken,
  subscribeCleanCoreUnauthorized,
} from '../src/shared/api/clean-core-session.ts'
import { CleanCoreApiError, mapCleanCoreHttpMessage, parseCleanCoreHttpError } from '../src/shared/api/clean-core-errors.ts'
import { isDisplayableUnmaskedAccountNumber } from '../src/features/booking/api/clean-core-bookings-api.ts'
import {
  canonicalRevision,
  cleanCoreBinaryRequest,
  validateCleanCoreRelativePath,
} from '../src/shared/api/clean-core-client.ts'
import {
  changeCleanCorePassword,
  peekCleanCorePassengerActivationToken,
  registerCleanCorePassengerByPhone,
  safeCleanCoreCustomerNextPath,
  scrubCleanCorePassengerActivationUrl,
  validatePasswordStrength,
  validatePhoneInput,
} from '../src/features/customer-auth/clean-core/clean-core-customer-iam.ts'
import {
  normalizePassengerContactPhone,
  validateCheckoutForm,
  validatePassengerSlot,
} from '../src/features/booking/lib/booking-selection.ts'
import {
  getPersonalTripShipMap,
  requestPassengerClaim,
  verifyPassengerClaim,
} from '../src/features/booking/api/clean-core-passenger-api.ts'
import {
  buildPassengerEntitlementSummary,
  extractScheduledEntitlementHighlights,
  isPassengerEntitlementRevoked,
  passengerBenefitState,
  selectRelevantTripStop,
} from '../src/features/booking/lib/passenger-overview.ts'
import {
  classifyUsageSyncCompleteness,
  evaluateTripStopTiming,
  formatCruiseStatusCustomerBadge,
  formatDateTimeIct,
  formatDeckLabelVi,
  formatEntitlementSourceLabel,
  formatOperationalStatusLabel,
  formatTimeIct,
  formatTimingStatusLabel,
  localizeVenueSummary,
} from '../src/features/booking/lib/clean-core-format.ts'
import {
  FEATURED_VN_DESTINATIONS,
  matchFeaturedDestination,
} from '../src/features/booking/lib/ocevie-media.ts'
import { PUBLIC_SALE_STATE_LABELS } from '../src/features/booking/api/clean-core-public-booking-api.ts'
import { safeNextPath } from '../src/features/customer-auth/login-redirect.ts'
import {
  buildCalendarMonthGrid,
  isIncompleteOrInvalidDateSentinel,
} from '../src/shared/lib/clean-core-date-input.ts'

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

test('Live E2E 2026-12-29 WebBooking regressions: deck/venue vi-VN, Da Nang Tiên Sa match, SOLD_OUT consistency & /activate-passenger guard', () => {
  // BUG-FE-WB-01 & BUG-FE-WB-02: deck labels and technical codes
  assert.equal(formatDeckLabelVi('Main Deck', 'D01_MAIN'), 'Boong chính')
  assert.equal(formatDeckLabelVi('Upper Deck', 'D02_UPPER'), 'Boong trên')
  assert.equal(formatDeckLabelVi('Terrace Deck', 'D03_TERRACE'), 'Boong sân hiên')
  assert.equal(formatDeckLabelVi(null, 'D02_UPPER'), 'Boong trên')
  assert.equal(formatDeckLabelVi(null, 'D03_TERRACE'), 'Boong sân hiên')
  assert.equal(formatDeckLabelVi(null, 'D04_SUN'), 'Boong tắm nắng')
  assert.equal(formatDeckLabelVi(null, 'D02'), 'Boong 2')

  assert.equal(localizeVenueSummary('Reception'), 'Quầy lễ tân')
  assert.equal(localizeVenueSummary('Wellness Spa'), 'Khu Spa chăm sóc sức khỏe')
  assert.equal(localizeVenueSummary('Outdoor Bar'), 'Quầy bar ngoài trời')
  assert.equal(localizeVenueSummary('Pool Deck'), 'Boong hồ bơi')
  assert.equal(localizeVenueSummary('Terrace Restaurant (Terrace Deck)'), 'Nhà hàng sân hiên (Boong sân hiên)')

  // BUG-FE-WB-04: Da Nang destination card matches Duyên Hải cruises departing from Cảng Tiên Sa
  const daNang = FEATURED_VN_DESTINATIONS.find(d => d.id === 'da-nang')
  assert.ok(daNang)
  assert.equal(
    matchFeaturedDestination(daNang, {
      title: 'Hành trình Duyên Hải 2N1Đ',
      originPortName: 'Cảng Tiên Sa',
      originPortCode: 'VNDAD',
      shipName: 'Sông Xanh',
    }),
    true,
  )
  assert.equal(
    matchFeaturedDestination(daNang, {
      title: 'Hạ Long Kỳ Quan 3N2Đ',
      originPortName: 'Cảng Tuần Châu',
      originPortCode: 'VNHLG',
      shipName: 'Vịnh Ngọc',
    }),
    false,
  )

  // BUG-FE-WB-05: SOLD_OUT dropdown & filter chip share canonical label
  assert.equal(PUBLIC_SALE_STATE_LABELS.SOLD_OUT, 'Đã hết chỗ')

  // BUG-FE-WB-07: /activate-passenger blocked as login next redirect target
  assert.equal(safeNextPath('/activate-passenger'), '/my-bookings')
  assert.equal(safeNextPath('/activate'), '/my-bookings')
})

test('AUDIT-R2: WebBooking /my-trips scheduled entitlement highlights localize deckCode and English venue summary', () => {
  const now = Date.parse('2026-12-29T08:00:00Z')
  const highlights = extractScheduledEntitlementHighlights(
    {
      cruiseId: '00000000-0000-0000-0000-000000000001',
      cruiseCode: 'OC-HL-01',
      cruiseTitle: 'Hạ Long 3N2Đ',
      shipName: 'OceVie Pearl',
      cruiseStatus: 'IN_PROGRESS',
      departureAt: '2026-12-28T02:00:00Z',
      returnAt: '2026-12-30T08:00:00Z',
      myCabinCode: '201',
      myDeckCode: 'D02_UPPER',
      itinerary: [],
      regulations: [],
      companions: [],
      entitlements: [
        {
          entitlementId: '00000000-0000-0000-0000-000000000010',
          offeringId: '00000000-0000-0000-0000-000000000020',
          offeringName: 'Bữa tối ẩm thực vịnh',
          benefitCategory: 'DINING',
          status: 'ACTIVE',
          entitlementState: 'AVAILABLE',
          validFrom: '2026-12-28T00:00:00Z',
          validTo: '2026-12-30T12:00:00Z',
          currentlyScheduled: false,
          locationSummary: 'Terrace Restaurant',
          deckCode: 'D03_TERRACE',
          scheduledWindows: [
            {
              startsAt: '2026-12-29T11:00:00Z',
              endsAt: '2026-12-29T13:00:00Z',
            },
          ],
        },
      ],
    },
    now,
  )
  assert.equal(highlights.length, 1)
  assert.equal(highlights[0].meetingPoint, 'Nhà hàng sân hiên · Boong sân hiên')
  assert.doesNotMatch(highlights[0].meetingPoint ?? '', /D03_TERRACE|Terrace Restaurant/)
})

test('AUDIT-R4: WebBooking destination port select, Claim modal footer/reset, and zero raw enum fallbacks', () => {
  const readSrc = rel => readFileSync(resolve(process.cwd(), rel), 'utf8')

  // R4-P0-02: Destination port filter uses human Vietnamese <select>, never raw portCode <datalist> input
  const publicCruisesSrc = readSrc('src/features/booking/pages/CleanCorePublicCruisesPage.tsx')
  assert.doesNotMatch(publicCruisesSrc, /<datalist id="cc-dest-port-options">/)
  assert.match(publicCruisesSrc, /<select[\s\S]{0,120}id="cc-filter-dest"/)
  assert.doesNotMatch(publicCruisesSrc, /PUBLIC_SALE_STATE_LABELS\[[^\]]+\]\s*\?\?\s*draft\.saleState/)

  // R4-P0-03 & R4-P1-06: Claim modal resets cleanly via openClaimModal, has Cancel footer, and 2-col filter row
  const myTripsSrc = readSrc('src/features/booking/pages/CleanCoreMyTripsPage.tsx')
  assert.match(myTripsSrc, /function openClaimModal/)
  assert.match(myTripsSrc, /id="cc-claim-trip-form"/)
  assert.match(myTripsSrc, /data-overlay-dismiss/)
  assert.match(myTripsSrc, /filterTwoColRow/)
  assert.doesNotMatch(myTripsSrc, /PERSONAL_TRIP_PHASE_LABELS\[[^\]]+\]\s*\?\?\s*phase/)

  // R4-P0-07: Zero raw enum fallbacks on Cruise Detail & Personal Trip
  const detailSrc = readSrc('src/features/booking/pages/CleanCoreCruiseDetailPage.tsx')
  assert.doesNotMatch(detailSrc, /BENEFIT_CATEGORY_LABELS\[[^\]]+\]\s*\?\?\s*item\.benefitCategory/)
  assert.doesNotMatch(detailSrc, /COVERAGE_MODE_LABELS\[[^\]]+\]\s*\?\?\s*item\.coverageMode/)

  const personalSrc = readSrc('src/features/booking/pages/CleanCorePersonalTripPage.tsx')
  assert.doesNotMatch(personalSrc, /BENEFIT_CATEGORY_LABELS\[[^\]]+\]\s*\?\?\s*ent\.benefitCategory/)
})

test('AUDIT-GD1: WebBooking Auth/OTP, Profile unsaved guard, Layout titles, Footer & OceVie WCAG focus ring', () => {
  const readSrc = rel => readFileSync(resolve(process.cwd(), rel), 'utf8')

  // GĐ1-P0-08 & GĐ1-P0-09: Auth screens sanitize next, carry phone to reset, offer OTP resend, and guard Profile edits
  const screensSrc = readSrc('src/features/customer-auth/clean-core/CleanCoreCustomerScreens.tsx')
  assert.match(screensSrc, /handleResendOtp/, 'ResetPasswordPage must support resending recovery OTP')
  assert.match(screensSrc, /state=\{\{\s*phone:\s*phone\.trim\(\)\s*\}\}/, 'ForgotPasswordPage must carry phone to ResetPasswordPage')
  assert.match(screensSrc, /useBlocker/, 'ProfilePage must guard unsaved navigation')
  assert.match(screensSrc, /profileFieldErrors/, 'ProfilePage must render per-field inline validation errors')
  assert.match(screensSrc, /disabled=\{!isProfileDirty \|\| saving\}/, 'ProfilePage must prevent no-op PATCH submissions')

  // GĐ1-P1-03: CleanCoreBookingLayout avoids static React 19 <title> hoisting conflict
  const layoutSrc = readSrc('src/app/layouts/CleanCoreBookingLayout.tsx')
  assert.doesNotMatch(layoutSrc, /<title>/)
  assert.match(layoutSrc, /document\.title\s*=/)

  // GĐ1-P1-04: Footer hides recovery/reset links for authenticated passengers
  const footerSrc = readSrc('src/app/layouts/CleanCorePublicFooter.tsx')
  assert.match(footerSrc, /isAuthenticated\s*\?\s*\(\s*<Link to="\/profile">/)

  // GĐ1-P1-02: Header focus-visible uses accessible --focus-ring instead of low-contrast gold-only outline
  const headerCss = readSrc('src/app/layouts/PublicLayout.module.css')
  assert.doesNotMatch(headerCss, /\.header\s+:is\(a,button\):focus-visible\s*\{\s*outline:\s*3px\s+solid\s+var\(--brand-gold\)/)
  assert.match(headerCss, /box-shadow:\s*var\(--focus-ring\)/)

  // GĐ1-P1-06: WebBooking tokens.css stays synced on --surface-subtle and --surface-canvas
  const tokensCss = readSrc('src/styles/tokens.css')
  assert.match(tokensCss, /--surface-subtle:\s*#F4F6F8/i)
  assert.match(tokensCss, /--surface-canvas:\s*#F5F7F8/i)
})

test('AUDIT-GD5: WebBooking syncCompleteness, Checkout phone/doc validation, phone-register 409 & journey contracts', async () => {
  // GĐ5-P0-01: All 9 BE syncCompleteness values are classified without false "syncing" alerts
  assert.deepEqual(classifyUsageSyncCompleteness('NOT_STARTED', false), { showPanel: false, notice: null })
  assert.deepEqual(classifyUsageSyncCompleteness('SYNCHRONIZED_AND_CLOSED', true), { showPanel: true, notice: null })
  assert.deepEqual(classifyUsageSyncCompleteness('COMPLETED_VOYAGE', true), { showPanel: true, notice: null })
  assert.deepEqual(classifyUsageSyncCompleteness('COMPLETED_NO_RECORDED_EVENTS', false), { showPanel: false, notice: null })
  assert.equal(classifyUsageSyncCompleteness('UNDER_RECONCILIATION', false).notice?.tone, 'warning')
  assert.equal(classifyUsageSyncCompleteness('IN_PROGRESS_SYNC_INCOMPLETE', false).notice?.tone, 'info')
  assert.equal(classifyUsageSyncCompleteness('COMPLETED_AWAITING_POS_SYNC', false).notice?.tone, 'info')
  assert.equal(classifyUsageSyncCompleteness('COMPLETED_SYNC_STATUS_UNKNOWN', false).notice?.tone, 'info')
  assert.equal(classifyUsageSyncCompleteness('NO_RECORDED_EVENTS_SYNC_UNKNOWN', false).notice?.tone, 'info')

  // GĐ5-P0-07 & GĐ5-P1-01: Customer voyage status badges & entitlement sources never leak raw enums
  assert.deepEqual(formatCruiseStatusCustomerBadge('CANCELLED'), { label: 'Chuyến đã hủy', tone: 'error' })
  assert.deepEqual(formatCruiseStatusCustomerBadge('COMPLETED'), { label: 'Đã hoàn thành', tone: 'neutral' })
  assert.equal(formatEntitlementSourceLabel('PACKAGE'), 'Thuộc gói dịch vụ')
  assert.equal(formatEntitlementSourceLabel('SHIP_BASE'), 'Quyền lợi chung của tàu')
  assert.equal(formatEntitlementSourceLabel('UNKNOWN_INTERNAL_ENUM'), null)

  // GĐ5-P0-04: Phone normalization, invalid contactPhone, ID document pairing & duplicate phone blocking
  assert.equal(normalizePassengerContactPhone('0901 234 567'), '+84901234567')
  assert.equal(normalizePassengerContactPhone('84901234567'), '+84901234567')
  assert.equal(normalizePassengerContactPhone('+84901234567'), '+84901234567')
  assert.equal(normalizePassengerContactPhone('12345'), null)

  const badSlot = validatePassengerSlot({
    fullName: 'Nguyễn Văn A',
    dateOfBirth: '1990-01-01',
    nationality: 'VN',
    identityDocumentType: 'CCCD',
    identityDocumentNumber: '',
    contactPhone: '01234',
  }, '2026-12-30')
  assert.ok(badSlot.identityDocumentNumber, 'Selected doc type without number must fail validation')
  assert.ok(badSlot.contactPhone, 'Invalid contactPhone format must fail validation')

  const badDocOnly = validatePassengerSlot({
    fullName: 'Nguyễn Văn B',
    dateOfBirth: '1992-05-05',
    nationality: 'VN',
    identityDocumentType: '',
    identityDocumentNumber: '079092000123',
    contactPhone: '',
  }, '2026-12-30')
  assert.ok(badDocOnly.identityDocumentType, 'Entered doc number without type must fail validation')

  const dupValidation = validateCheckoutForm({
    cruiseId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    servicePackageId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    totalPassengers: 2,
    bookerIsPassenger: true,
    bookerContactEmail: '',
    quote: null,
    quoteSelectionKey: null,
    unassignedPassengers: [],
    rooms: [
      {
        cruiseCabinId: '11111111-1111-4111-8111-111111111111',
        cabinCode: '101',
        cabinTypeId: '22222222-2222-4222-8222-222222222222',
        cabinTypeName: 'Deluxe',
        deckCode: 'D01',
        deckName: 'Boong 1',
        minOccupancy: 1,
        maxOccupancy: 2,
        approvedRoomPriceVnd: 5_000_000,
        passengerCount: 2,
      },
    ],
    passengers: [
      {
        slotId: 'pax-slot-1',
        cruiseCabinId: '11111111-1111-4111-8111-111111111111',
        fullName: 'Nguyễn Văn A',
        dateOfBirth: '1990-01-01',
        nationality: 'VN',
        identityDocumentType: '',
        identityDocumentNumber: '',
        contactPhone: '0901234567',
      },
      {
        slotId: 'pax-slot-2',
        cruiseCabinId: '11111111-1111-4111-8111-111111111111',
        fullName: 'Trần Thị B',
        dateOfBirth: '1992-02-02',
        nationality: 'VN',
        identityDocumentType: '',
        identityDocumentNumber: '',
        contactPhone: '+84901234567',
      },
    ],
  }, '2026-12-30')
  assert.equal(dupValidation.valid, false)
  assert.match(dupValidation.passengerErrors['pax-slot-1']?.contactPhone ?? '', /trùng với hành khách khác/)
  assert.match(dupValidation.passengerErrors['pax-slot-2']?.contactPhone ?? '', /trùng với hành khách khác/)

  // GĐ5-P0-06: register-phone 409 uses phone-auth copy (never "Tên đăng nhập đã tồn tại")
  await assert.rejects(
    () => registerCleanCorePassengerByPhone({
      phone: '0901234567',
      password: 'ValidPassword1234!',
      fetchImpl: async () => jsonResponse({ status: 409, error: 'Conflict' }, 409),
    }),
    err => {
      assert.ok(err instanceof CleanCoreApiError)
      assert.equal(err.status, 409)
      assert.match(err.message, /Số điện thoại/)
      assert.doesNotMatch(err.message, /Tên đăng nhập đã tồn tại/)
      return true
    },
  )

  const readSrc = rel => readFileSync(resolve(process.cwd(), rel), 'utf8')

  // GĐ5-P0-02: Route wrappers isolate state per session and entity id
  const wrappersSrc = readSrc('src/app/CleanCoreRouteWrappers.tsx')
  assert.match(wrappersSrc, /CleanCoreBookingDetailPage[\s\S]{0,120}key=/)
  assert.match(wrappersSrc, /CleanCorePersonalTripPage[\s\S]{0,120}key=/)
  assert.match(wrappersSrc, /CleanCoreCheckoutPage[\s\S]{0,120}key=/)
  assert.match(wrappersSrc, /CleanCoreCruiseDetailPage[\s\S]{0,120}key=/)
  assert.match(wrappersSrc, /CleanCoreMyBookingsPage[\s\S]{0,120}key=/)

  // GĐ5-P0-01 & GĐ5-P0-02: Personal trip uses classifyUsageSyncCompleteness and checks CONFIRMED on companions
  const personalSrc = readSrc('src/features/booking/pages/CleanCorePersonalTripPage.tsx')
  assert.doesNotMatch(personalSrc, /syncCompleteness\s*!==\s*'COMPLETE'/)
  assert.match(personalSrc, /classifyUsageSyncCompleteness/)
  assert.match(personalSrc, /mc\.passengerStatus\.toUpperCase\(\)\s*===\s*'CONFIRMED'/)

  // GĐ5-P0-03, GĐ5-P0-07, GĐ5-P1-02 & GĐ5-P1-06: Booking detail handles cancelled cruises, reload-safe QR revoke & secondary errors
  const bookingDetailSrc = readSrc('src/features/booking/pages/CleanCoreBookingDetailPage.tsx')
  assert.match(bookingDetailSrc, /Chuyến du thuyền này đã bị hủy/)
  assert.match(bookingDetailSrc, /Thu hồi mã đang hiệu lực/)
  assert.match(bookingDetailSrc, /entitlementsError/)
  assert.match(bookingDetailSrc, /provisioningError/)

  // GĐ5-P0-05 & GĐ5-P1-04: Checkout guards SPA navigation with useBlocker and displays 3-step progress
  const checkoutSrc = readSrc('src/features/booking/pages/CleanCoreCheckoutPage.tsx')
  assert.match(checkoutSrc, /useBlocker/)
  assert.match(checkoutSrc, /checkoutSteps/)
  assert.match(checkoutSrc, /maxLength=\{200\}/)

  // GĐ5-P0-08, GĐ5-P0-10 & GĐ5-P1-05: Discovery decouples featured destinations, uses heroPrimaryBtn & aborts loadMore
  const publicCruisesSrc = readSrc('src/features/booking/pages/CleanCorePublicCruisesPage.tsx')
  assert.match(publicCruisesSrc, /homeFeaturedItems/)
  assert.match(publicCruisesSrc, /heroPrimaryBtn/)
  assert.match(publicCruisesSrc, /loadMoreControllerRef/)

  // GĐ5-P0-11: MyTrips blocks claim OTP for username-only accounts without normalizedPhone
  const myTripsSrc = readSrc('src/features/booking/pages/CleanCoreMyTripsPage.tsx')
  assert.match(myTripsSrc, /accountMissingPhone/)
  assert.match(myTripsSrc, /loadMoreControllerRef/)

  // GĐ5-P1-03 & GĐ5-P1-05: 3D canvas surfaces unmapped selection hint; RouteErrorPage hides raw 404 & inline <title>
  const canvasSrc = readSrc('src/features/ship-model-viewer/CleanCoreShipMapCanvas.tsx')
  assert.match(canvasSrc, /unmappedSelection/)
  assert.match(canvasSrc, /title="Phóng to"/)
  const routeErrorSrc = readSrc('src/app/RouteErrorPage.tsx')
  assert.doesNotMatch(routeErrorSrc, /404\s*·/)
  assert.doesNotMatch(routeErrorSrc, /<title>/)
})

test('AUDIT-GD5-R2: BE timingStatus ON_SCHEDULE/ACTUAL_RECORDED, overdue all-aboard, revoked entitlements, logout blocker & checkout quote checks', () => {
  // GĐ5-R2-P0-01: All 4 BE timingStatus codes are classified without false schedule-change warnings
  const onSched = evaluateTripStopTiming({
    timingStatus: 'ON_SCHEDULE',
    delayMinutes: 0,
    plannedArrivalAt: '2026-12-27T01:30:00Z',
    effectiveArrivalAt: '2026-12-27T01:30:00Z',
    plannedDepartureAt: '2026-12-27T09:00:00Z',
    effectiveDepartureAt: '2026-12-27T09:00:00Z',
    publicSafeMessage: null,
  })
  assert.equal(onSched.hasScheduleUpdate, false)
  assert.equal(onSched.badgeTone, 'neutral')

  const actualOnTime = evaluateTripStopTiming({
    timingStatus: 'ACTUAL_RECORDED',
    delayMinutes: 0,
    plannedArrivalAt: '2026-12-27T01:30:00Z',
    effectiveArrivalAt: '2026-12-27T01:30:00Z',
    plannedDepartureAt: '2026-12-27T09:00:00Z',
    effectiveDepartureAt: '2026-12-27T09:00:00Z',
    publicSafeMessage: null,
  })
  assert.equal(actualOnTime.hasScheduleUpdate, false)
  assert.equal(actualOnTime.badgeTone, 'success')

  const delayedEst = evaluateTripStopTiming({
    timingStatus: 'DELAYED_ESTIMATE',
    delayMinutes: 25,
    plannedArrivalAt: '2026-12-27T01:30:00Z',
    effectiveArrivalAt: '2026-12-27T01:55:00Z',
    plannedDepartureAt: '2026-12-27T09:00:00Z',
    effectiveDepartureAt: '2026-12-27T09:00:00Z',
    publicSafeMessage: 'Tàu neo tại Terrace Deck chờ thủy triều',
  })
  assert.equal(delayedEst.hasScheduleUpdate, true)
  assert.equal(delayedEst.badgeTone, 'warning')
  assert.equal(delayedEst.safeMessage, 'Tàu neo tại Boong sân hiên chờ thủy triều')

  const actualDelayed = evaluateTripStopTiming({
    timingStatus: 'ACTUAL_DELAYED',
    delayMinutes: 15,
    plannedArrivalAt: '2026-12-27T01:30:00Z',
    effectiveArrivalAt: '2026-12-27T01:45:00Z',
  })
  assert.equal(actualDelayed.hasScheduleUpdate, true)
  assert.equal(actualDelayed.badgeTone, 'warning')

  // GĐ5-R2-P0-02: Overdue all-aboard deadline stays visible while ship is ARRIVED and not yet departed
  const nowOverdue = Date.parse('2026-12-27T08:40:00Z')
  const relevant = selectRelevantTripStop(
    {
      itinerary: [
        {
          seq: 1,
          portCode: 'CB',
          portName: 'Cát Bà',
          countryCode: 'VN',
          plannedArrivalAt: '2026-12-27T01:30:00Z',
          plannedDepartureAt: '2026-12-27T09:00:00Z',
          earliestDisembarkAt: '2026-12-27T02:00:00Z',
          allAboardDeadlineAt: '2026-12-27T08:30:00Z',
          actualStatus: 'RECORDED',
          actualArrivedAt: '2026-12-27T01:35:00Z',
          actualDepartedAt: null,
          estimatedArrivalAt: null,
          estimatedDepartureAt: null,
          effectiveArrivalAt: '2026-12-27T01:35:00Z',
          effectiveDepartureAt: '2026-12-27T09:00:00Z',
          timingStatus: 'ACTUAL_RECORDED',
          delayMinutes: 5,
          publicSafeMessage: null,
          estimateUpdatedAt: null,
        },
      ],
    },
    nowOverdue,
  )
  assert.equal(relevant?.allAboardDeadlineAt, null)
  assert.equal(relevant?.overdueAllAboardDeadlineAt, '2026-12-27T08:30:00Z')

  // GĐ5-R2-P0-06: Revoked entitlements are separated from time-expired entitlements in summary
  const revokedItem = {
    entitlementId: '1',
    cruiseOfferingId: 'o1',
    benefitCategory: 'DINING',
    offeringName: 'Bữa tối VIP',
    status: 'REVOKED',
    entitlementState: 'REVOKED',
    validFrom: '2026-12-26T00:00:00Z',
    validTo: '2026-12-30T00:00:00Z',
    currentlyScheduled: false,
    scheduledWindows: [],
  }
  const expiredItem = {
    entitlementId: '2',
    cruiseOfferingId: 'o2',
    benefitCategory: 'SERVICE',
    offeringName: 'Spa sáng',
    status: 'ACTIVE',
    entitlementState: 'HAS_ENTITLEMENT',
    validFrom: '2026-12-26T00:00:00Z',
    validTo: '2026-12-27T01:00:00Z',
    currentlyScheduled: false,
    scheduledWindows: [],
  }
  assert.equal(isPassengerEntitlementRevoked(revokedItem), true)
  assert.equal(isPassengerEntitlementRevoked(expiredItem), false)
  const entSummary = buildPassengerEntitlementSummary(
    { entitlements: [revokedItem, expiredItem] },
    nowOverdue,
  )
  assert.equal(entSummary.revokedCount, 1)
  assert.equal(entSummary.expiredCount, 1)

  const readSrc = rel => readFileSync(resolve(process.cwd(), rel), 'utf8')

  // GĐ5-R2-P0-03: Logout bypasses useBlocker cleanly on Profile & Checkout via getCleanCoreAccessToken()
  const customerScreensSrc = readSrc('src/features/customer-auth/clean-core/CleanCoreCustomerScreens.tsx')
  assert.match(customerScreensSrc, /if\s*\(!getCleanCoreAccessToken\(\)\)\s*return\s+false/)
  const checkoutSrc = readSrc('src/features/booking/pages/CleanCoreCheckoutPage.tsx')
  assert.match(checkoutSrc, /if\s*\(!getCleanCoreAccessToken\(\)\)\s*return\s+false/)
  // GĐ5-R2-P0-04: handleGoToReview validates sellable/transactionReady, price delta, and uses AbortController
  assert.match(checkoutSrc, /if\s*\(!freshQuote\.sellable\s*\|\|\s*!freshQuote\.transactionReady\)/)
  assert.match(checkoutSrc, /previousTotalVnd\s*!==\s*null\s*&&\s*freshQuote\.totalAmountVnd\s*!==\s*previousTotalVnd/)
  assert.match(checkoutSrc, /quoteCheckAbortRef/)

  // GĐ5-R2-P0-05 & P1-04: Unified "Chuyến tôi tham gia" & no clobbering document.title cleanup on MyTrips/PersonalTrip
  const myTripsSrc = readSrc('src/features/booking/pages/CleanCoreMyTripsPage.tsx')
  assert.match(myTripsSrc, /<h1 className=\{styles\.pageHeading\}>Chuyến tôi tham gia<\/h1>/)
  assert.doesNotMatch(myTripsSrc, /document\.title\s*=\s*'Chuyến đi của tôi/)
  assert.match(myTripsSrc, /overdueAllAboardDeadlineAt/)

  const personalSrc = readSrc('src/features/booking/pages/CleanCorePersonalTripPage.tsx')
  assert.match(personalSrc, /evaluateTripStopTiming/)
  assert.doesNotMatch(personalSrc, /document\.title\s*=\s*prev/)
  assert.match(personalSrc, /aria-pressed=\{isCabinPicked\}/)

  const bookingDetailSrc = readSrc('src/features/booking/pages/CleanCoreBookingDetailPage.tsx')
  assert.match(bookingDetailSrc, /function closeCancelModal/)
  assert.match(bookingDetailSrc, /lastQrUrlRef/)

  const chartsSrc = readSrc('src/features/booking/components/PassengerOverviewCharts.tsx')
  assert.match(chartsSrc, /isPassengerEntitlementRevoked/)
  assert.match(chartsSrc, /Rời tàu sớm nhất/)
  assert.doesNotMatch(chartsSrc, /Lên bờ sớm nhất/)
})

test('SYNC-BE157-158 (839592bf): BE-G5-01 unmasked accountNumber copy in qr_ready & BE-G5-06 INVALID_DATE_OF_BIRTH error map', () => {
  assert.equal(isDisplayableUnmaskedAccountNumber('0123456789'), true)
  assert.equal(isDisplayableUnmaskedAccountNumber('******6789'), false)
  assert.equal(isDisplayableUnmaskedAccountNumber(null), false)

  const dobMsg = mapCleanCoreHttpMessage(400, 'profile', 'INVALID_DATE_OF_BIRTH')
  assert.match(dobMsg, /Ngày sinh không hợp lệ/)
  assert.ok(!dobMsg.includes('INVALID_DATE_OF_BIRTH'))

  const bookingDetailSrc = readFileSync(
    resolve(process.cwd(), 'src/features/booking/pages/CleanCoreBookingDetailPage.tsx'),
    'utf8',
  )
  assert.match(
    bookingDetailSrc,
    /isDisplayableUnmaskedAccountNumber\(instruction\.accountNumber\)/,
    'CleanCoreBookingDetailPage must display & allow copying full BE-G5-01 accountNumber in qr_ready mode',
  )
})

test('UI-V1 Item 3 (WebBooking): Picker-first OceVie calendar selector & leap-year grid', () => {
  const febLeap = buildCalendarMonthGrid(2028, 2)
  assert.equal(febLeap.length % 7, 0)
  assert.equal(febLeap.filter(c => c.inCurrentMonth).length, 29)
  assert.ok(febLeap.some(c => c.iso === '2028-02-29' && c.inCurrentMonth))
  assert.equal(isIncompleteOrInvalidDateSentinel('INVALID:31/02/2026'), true)
  assert.equal(isIncompleteOrInvalidDateSentinel('PARTIAL:12/05'), true)
  assert.equal(isIncompleteOrInvalidDateSentinel('2026-12-31'), false)

  const dateInputSrc = readFileSync(
    resolve(process.cwd(), 'src/shared/ui/CleanCoreDateInput.tsx'),
    'utf8',
  )
  assert.match(dateInputSrc, /createPortal/)
  assert.match(dateInputSrc, /closest\('dialog'\)/)
  assert.match(dateInputSrc, /allowManualInput\s*=\s*false/)
  assert.match(dateInputSrc, /readOnly=\{readOnly \|\| isPickerOnly\}/)
  assert.match(dateInputSrc, /1920/)
  assert.match(dateInputSrc, /Chọn ngày/)
})
