import test from 'node:test'
import assert from 'node:assert/strict'

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

import {
  formatLocationContextLabel,
  formatOperationalStatusLabel,
  formatSaleOpenScheduleLabel,
  isPassengerVisibleShipArea,
  isUuid,
  sanitizeCustomerFacingCopy,
} from '../src/features/booking/lib/clean-core-format.ts'
import { FEATURED_VN_DESTINATIONS } from '../src/features/booking/lib/ocevie-media.ts'
import { validatePublicCruiseFilters } from '../src/features/booking/api/clean-core-public-booking-api.ts'
import { validateCheckoutForm } from '../src/features/booking/lib/booking-selection.ts'
import { validatePhoneInput } from '../src/features/customer-auth/clean-core/clean-core-customer-iam.ts'
import { mapCleanCoreHttpMessage } from '../src/shared/api/clean-core-errors.ts'

const __dirname = dirname(fileURLToPath(import.meta.url))

test('UI-SYNC-B01: isUuid strictly accepts UUIDs and rejects malformed paths before API call', () => {
  assert.equal(isUuid('11111111-2222-4333-8444-555555555555'), true)
  assert.equal(isUuid('nonexistent-id-check'), false)
  assert.equal(isUuid(''), false)
  assert.equal(isUuid(undefined), false)
})

test('UI-SYNC-B02: formatSaleOpenScheduleLabel never presents past saleOpenAt as a future timestamp', () => {
  const now = Date.parse('2026-12-28T08:00:00Z')
  const past = formatSaleOpenScheduleLabel('2026-12-21T00:00:00Z', now)
  assert.equal(past.isPast, true)
  assert.equal(past.text, 'Đang chờ kích hoạt mở bán')

  const future = formatSaleOpenScheduleLabel('2027-01-05T02:00:00Z', now)
  assert.equal(future.isPast, false)
  assert.match(future.text, /05\/01\/2027/)
})

test('UI-SYNC-B03: formatLocationContextLabel translates ONBOARD/ONSHORE and suppresses raw UPPER_SNAKE_CASE', () => {
  assert.equal(formatLocationContextLabel('ONBOARD'), 'Trên tàu')
  assert.equal(formatLocationContextLabel('ONSHORE'), 'Trên bờ')
  assert.equal(formatLocationContextLabel('UNKNOWN_INTERNAL_ENUM'), null)
  assert.equal(formatLocationContextLabel('Nhà hàng boong 2'), 'Nhà hàng boong 2')
})

test('UI-SYNC-B04: isPassengerVisibleShipArea hides TECH/crew-only/bridge areas from passenger ship map', () => {
  assert.equal(isPassengerVisibleShipArea({ areaType: 'TECH', areaCode: 'TECH', displayName: 'Khu kỹ thuật (không cho khách)' }), false)
  assert.equal(isPassengerVisibleShipArea({ areaType: 'CREW_ONLY', areaCode: 'C1', displayName: 'Khu thủy thủ' }), false)
  assert.equal(isPassengerVisibleShipArea({ areaType: 'OTHER', areaCode: 'CAPELLA_ZONE_D04_BRIDGE_EXT', displayName: 'Wheelhouse / Bridge Envelope' }), false)
  assert.equal(isPassengerVisibleShipArea({ areaType: 'SERVICE', areaCode: 'DINING-1', displayName: 'Nhà hàng Vịnh Ngọc' }), true)
})

test('UI-SYNC-B05: sanitizeCustomerFacingCopy suppresses trigger-frozen internal seed notes', () => {
  assert.equal(sanitizeCustomerFacingCopy('Gói mô phỏng nghiệp vụ; giá ước tính, không phải báo giá nhà cung cấp thật.'), null)
  assert.equal(sanitizeCustomerFacingCopy('Hoạt động miễn phí do tàu tổ chức; không có payable NCC'), null)
  assert.equal(sanitizeCustomerFacingCopy('Trải nghiệm trà chiều ngắm hoàng hôn trên vịnh.'), 'Trải nghiệm trà chiều ngắm hoàng hôn trên vịnh.')
})

test('UI-SYNC-B06: FEATURED_VN_DESTINATIONS ha-long uses BE-04 regional search query natively', () => {
  const haLong = FEATURED_VN_DESTINATIONS.find(d => d.id === 'ha-long')
  assert.ok(haLong)
  assert.equal(haLong.searchQuery, 'Hạ Long')
})

test('UI-SYNC-B07: FE-P2-02 & FE-P3-01 WebBooking 3D scene cleans up rAF/controls and MyBookings uses server clock', () => {
  const sceneSrc = readFileSync(resolve(__dirname, '../src/features/ship-model-viewer/scene.ts'), 'utf8')
  assert.match(sceneSrc, /cancelAnimationFrame\(rafId\)/)
  assert.match(sceneSrc, /controls\.removeEventListener\('change',render\)/)
  assert.match(sceneSrc, /if\(disposed\)return/)
  assert.match(sceneSrc, /onPick\(node\.name\)===true/)

  const myBookingsSrc = readFileSync(
    resolve(__dirname, '../src/features/booking/pages/CleanCoreMyBookingsPage.tsx'),
    'utf8',
  )
  assert.match(myBookingsSrc, /getCleanCoreServerNowMs/)
  assert.match(myBookingsSrc, /evaluatePaymentActionGuard\(b,\s*nowMs\)/)
})

test('FE-BOOK-01..05: post-planning booking filter validation, checkout sync, payment UX, next preservation & claim cooldown', () => {
  // FE-BOOK-02: invalid/partial date sentinels, negative prices, and non-integer days are rejected
  const badFilters = validatePublicCruiseFilters({
    departureFrom: 'INVALID:31/02/2027',
    departureTo: 'PARTIAL:12/05',
    minDays: 1.5,
    minPriceVnd: -100000,
  })
  assert.ok(badFilters.departureFrom)
  assert.ok(badFilters.departureTo)
  assert.ok(badFilters.daysRange)
  assert.ok(badFilters.priceRange)

  const okFilters = validatePublicCruiseFilters({
    departureFrom: '2027-02-10',
    departureTo: '2027-02-20',
    minDays: 1,
    maxDays: 5,
    minPriceVnd: 0,
    maxPriceVnd: 5000000,
    passengers: 2,
  })
  assert.deepEqual(okFilters, {})

  // FE-BOOK-01: Checkout clears stale reviewedQuote on MOVE_PASSENGER_TO_ROOM & resets profileApplied
  const checkoutSrc = readFileSync(resolve(__dirname, '../src/features/booking/pages/CleanCoreCheckoutPage.tsx'), 'utf8')
  assert.match(checkoutSrc, /MOVE_PASSENGER_TO_ROOM[\s\S]*?setReviewedQuote\(null\)/)
  assert.match(checkoutSrc, /if \(!checked\) setProfileApplied\(false\)/)

  // FE-BOOK-03: Booking detail notifies on auto-poll pause, keeps /my-trips CTA for CONFIRMED+PAID, and resets cancelError
  const bookingDetailSrc = readFileSync(resolve(__dirname, '../src/features/booking/pages/CleanCoreBookingDetailPage.tsx'), 'utf8')
  assert.match(bookingDetailSrc, /setAutoPollPaused\(true\)/)
  assert.match(bookingDetailSrc, /setCancelError\(null\)/)
  assert.doesNotMatch(bookingDetailSrc, /booking\.activeEntitlementCount > 0 && \(\s*<Button[\s\S]*?\/my-trips\//)

  // FE-BOOK-04: Register & Activate preserve ?next= and Profile validates future DOB & email
  const authScreensSrc = readFileSync(
    resolve(__dirname, '../src/features/customer-auth/clean-core/CleanCoreCustomerScreens.tsx'),
    'utf8',
  )
  assert.match(authScreensSrc, /\/login\?registered=1\$\{safeNextQuery\}/)
  assert.match(authScreensSrc, /\/login\?activated=1\$\{safeNextQuery\}/)
  assert.match(authScreensSrc, /trimmedDob > todayIctIsoDate\(\)/)

  // FE-BOOK-05: MyTrips Claim modal enforces resend cooldown & PersonalTrip updates document.title
  const myTripsSrc = readFileSync(resolve(__dirname, '../src/features/booking/pages/CleanCoreMyTripsPage.tsx'), 'utf8')
  assert.match(myTripsSrc, /claimResendCooldownSec/)
  const personalTripSrc = readFileSync(resolve(__dirname, '../src/features/booking/pages/CleanCorePersonalTripPage.tsx'), 'utf8')
  assert.match(personalTripSrc, /if \(trip\?\.cruiseTitle\)\s*\{\s*document\.title\s*=\s*`\$\{trip\.cruiseTitle\} — OceVie`/)
  assert.match(personalTripSrc, /passengerBenefitState\(ent,\s*nowMs\)/)
})

test('FE-STAGE5-PR150: phone/email validation, 429 lockout copy, unassigned-passenger block, claim/QR/3D & filter sync', () => {
  // S5-08: Phone validation aligns with BE PhoneNormalizer (VN mobile + E.164)
  assert.equal(validatePhoneInput('0912345678'), undefined)
  assert.equal(validatePhoneInput('84912345678'), undefined)
  assert.equal(validatePhoneInput('+84912345678'), undefined)
  assert.equal(validatePhoneInput('+14155552671'), undefined)
  assert.ok(validatePhoneInput('0123456789'))
  assert.ok(validatePhoneInput('12345'))
  assert.ok(validatePhoneInput('abc-phone'))

  // BE-W2-10: Login 429 progressive lockout copy
  const lockoutMsg = mapCleanCoreHttpMessage(429, 'login')
  assert.match(lockoutMsg, /đăng nhập sai quá nhiều lần/i)

  // S5-05 & S5-08: Checkout blocks unassigned passengers after inventory reconcile & rejects malformed email
  const baseCheckout = {
    cruiseId: '11111111-2222-4333-8444-555555555551',
    servicePackageId: '11111111-2222-4333-8444-555555555552',
    rooms: [{
      cruiseCabinId: '11111111-2222-4333-8444-555555555553',
      cabinCode: 'C101',
      cabinTypeId: '11111111-2222-4333-8444-555555555554',
      cabinTypeName: 'Deluxe',
      minOccupancy: 1,
      maxOccupancy: 2,
      priceVnd: 2000000,
      passengerCount: 1,
    }],
    passengers: [{
      slotId: 'slot-1',
      cruiseCabinId: '11111111-2222-4333-8444-555555555553',
      fullName: 'Nguyen Van A',
      dateOfBirth: '1995-05-15',
      nationality: 'VN',
      identityDocumentType: '',
      identityDocumentNumber: '',
      contactPhone: '',
      contactEmail: '',
    }],
    unassignedPassengers: [{
      slotId: 'slot-2',
      cruiseCabinId: '',
      fullName: 'Nguyen Van B',
      dateOfBirth: '1996-06-16',
      nationality: 'VN',
      identityDocumentType: '',
      identityDocumentNumber: '',
      contactPhone: '',
      contactEmail: '',
    }],
    bookerContactEmail: 'bad-email@nodot',
  }
  const resUnassigned = validateCheckoutForm(baseCheckout, '2026-12-29')
  assert.equal(resUnassigned.valid, false)
  assert.ok(resUnassigned.bookerEmailError)
  assert.match(resUnassigned.summaryError ?? '', /chưa được xếp vào phòng/)

  // S5-08: NOT_STARTED provisioning status copy
  assert.match(formatOperationalStatusLabel('NOT_STARTED'), /chờ thanh toán/i)
  assert.equal(formatOperationalStatusLabel('ACTIVE'), 'Đang hiệu lực')

  // S5-09, S5-10, S5-12 & S0-09 source guards
  const authScreensSrc = readFileSync(resolve(__dirname, '../src/features/customer-auth/clean-core/CleanCoreCustomerScreens.tsx'), 'utf8')
  assert.doesNotMatch(authScreensSrc, /Mã mời kích hoạt/)
  const myTripsSrc = readFileSync(resolve(__dirname, '../src/features/booking/pages/CleanCoreMyTripsPage.tsx'), 'utf8')
  assert.doesNotMatch(myTripsSrc, /setClaimChallenge\(null\)\s*\n\s*try\s*\{\s*\n\s*const res = await requestPassengerClaim/)
  const personalTripSrc = readFileSync(resolve(__dirname, '../src/features/booking/pages/CleanCorePersonalTripPage.tsx'), 'utf8')
  assert.match(personalTripSrc, /activeCredentialStatus\s*===\s*'ACTIVE'/)
  const shipMapCanvasSrc = readFileSync(resolve(__dirname, '../src/features/ship-model-viewer/CleanCoreShipMapCanvas.tsx'), 'utf8')
  assert.match(shipMapCanvasSrc, /sceneRef\.current\?\.select\(selectedNode \|\| '', Boolean\(selectedNode\)\)/)
})
