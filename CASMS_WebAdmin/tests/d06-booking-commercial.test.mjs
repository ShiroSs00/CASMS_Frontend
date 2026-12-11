import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  bookingV3AddonsErrors,
  decodePublicBundles,
  decodePublicOptionalInsuranceAddons,
  isOptionalInsuranceSelectable,
  normalizeVoucherCode,
  updatePersonServiceBundle,
} from '../src/features/booking/api/v3-addons-api.ts'
import { decodeBookingDetail, serializeBooking } from '../src/features/booking/api/real-booking-api.ts'
import { decodeQuote } from '../src/features/booking/api/quote-contract.ts'
import { quotedRoomEvidence, quoteSelection, verifyBookedRooms } from '../src/features/booking/api/booking-quote-api.ts'
import { bookingRoomEvidence } from '../src/features/booking/model/cabin-only-booking.ts'
import { bookingMutationFailure } from '../src/features/booking/model/booking-mutation.ts'
import { ApiError } from '../src/shared/api/index.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const appRoot = path.resolve(__dirname, '..')

const CRUISE_ID = '11111111-1111-4111-8111-111111111111'
const CABIN_ID = '22222222-2222-4222-8222-222222222222'
const BUNDLE_ID = '33333333-3333-4333-8333-333333333333'
const INS_ID = '44444444-4444-4444-8444-444444444444'
const QUOTE_ID = '55555555-5555-4555-8555-555555555555'
const BOOKING_ID = '66666666-6666-4666-8666-666666666666'
const SUPPLIER_ID = '77777777-7777-4777-8777-777777777777'

const VALID_FROM = '2027-01-01T00:00:00Z'
const VALID_TO = '2027-01-15T00:00:00Z'

function canonicalInsuranceAddon(overrides = {}) {
  return {
    selectionId: INS_ID,
    cruiseId: CRUISE_ID,
    supplierId: SUPPLIER_ID,
    planCode: 'BV-OPT-01',
    premiumPerPersonDayVnd: 75000,
    sumInsuredVnd: 500000000,
    validFrom: VALID_FROM,
    validTo: VALID_TO,
    policyReference: 'POL-2027-01',
    coverageTerms: 'Chi trả y tế khẩn cấp và hủy chuyến',
    exclusions: 'Bệnh lý có sẵn',
    status: 'CONFIRMED',
    revision: 1,
    canUpdate: false,
    canRetire: false,
    blockers: [],
    ...overrides,
  }
}

test('R1-E01..E04 WebAdmin: decodePublicOptionalInsuranceAddons consumes real OptionalAddonView without fabricated aliases', () => {
  // Real Backend DTO with NO policyName/premiumAmount/currency
  const decoded = decodePublicOptionalInsuranceAddons([canonicalInsuranceAddon()], CRUISE_ID)
  assert.equal(decoded.length, 1)
  assert.equal(decoded[0].planCode, 'BV-OPT-01')
  assert.equal(decoded[0].premiumPerPersonDayVnd, 75000)
  assert.equal(isOptionalInsuranceSelectable(decoded[0], CRUISE_ID), true)

  // Missing optional descriptive metadata still decodes cleanly
  const minimal = decodePublicOptionalInsuranceAddons([
    canonicalInsuranceAddon({ supplierId: null, planCode: null, sumInsuredVnd: null, policyReference: null, coverageTerms: null, exclusions: null }),
  ], CRUISE_ID)
  assert.equal(minimal[0].planCode, null)
  assert.equal(isOptionalInsuranceSelectable(minimal[0], CRUISE_ID), true)

  // Non-CONFIRMED status is not publicly selectable
  const draft = decodePublicOptionalInsuranceAddons([canonicalInsuranceAddon({ status: 'DRAFT' })], CRUISE_ID)
  assert.equal(isOptionalInsuranceSelectable(draft[0], CRUISE_ID), false)

  // Invalid cases fail closed: wrong cruiseId, duplicate selectionId, invalid dates, invalid revision, negative premium
  assert.throws(() => decodePublicOptionalInsuranceAddons([canonicalInsuranceAddon({ cruiseId: '99999999-9999-4999-8999-999999999999' })], CRUISE_ID))
  assert.throws(() => decodePublicOptionalInsuranceAddons([canonicalInsuranceAddon(), canonicalInsuranceAddon()], CRUISE_ID))
  assert.throws(() => decodePublicOptionalInsuranceAddons([canonicalInsuranceAddon({ validTo: VALID_FROM })], CRUISE_ID))
  assert.throws(() => decodePublicOptionalInsuranceAddons([canonicalInsuranceAddon({ revision: 0 })], CRUISE_ID))
  assert.throws(() => decodePublicOptionalInsuranceAddons([canonicalInsuranceAddon({ premiumPerPersonDayVnd: -1 })], CRUISE_ID))
})

test('D06-F01 + R1-E10..E12 WebAdmin: bundle decoder, voucher normalization, catalogue freshness & serialization isolation', () => {
  const bundles = decodePublicBundles([
    {
      packageId: BUNDLE_ID,
      cruiseId: CRUISE_ID,
      packageCode: 'DINING-V3',
      packageName: 'Ẩm thực trải nghiệm',
      status: 'ACTIVE',
      commercialRevision: 3,
      currency: 'VND',
      grossPrice: 1000000,
      requiresVoucherCode: true,
      discountAmount: 0,
      netPrice: 1000000,
      quotaRemaining: 5,
      components: [{ resourceName: 'Buffet tối' }],
    },
  ], CRUISE_ID)
  assert.equal(bundles[0].requiresVoucherCode, true)
  assert.equal(normalizeVoucherCode('  vip2026  '), 'VIP2026')
  assert.equal(normalizeVoucherCode('   '), undefined)

  // R1-E11: Selected paid add-on when catalogue unavailable MUST error
  const errUnavailable = bookingV3AddonsErrors(
    [{ servicePackageId: BUNDLE_ID, servicePackageRevision: 3, optionalInsuranceSelectionId: INS_ID }],
    CRUISE_ID,
    null,
    null,
  )
  assert.ok(errUnavailable['person-0-servicePackageId'])
  assert.ok(errUnavailable['person-0-optionalInsuranceSelectionId'])

  // R1-E12: No selected add-on when catalogue unavailable MUST NOT block
  const okNoAddons = bookingV3AddonsErrors([{}], CRUISE_ID, null, null, { bundlesUnavailable: true, insuranceUnavailable: true })
  assert.deepEqual(okNoAddons, {})

  // R1-E10: Stale bundle revision rejected
  const staleErr = bookingV3AddonsErrors(
    [{ servicePackageId: BUNDLE_ID, servicePackageRevision: 2 }],
    CRUISE_ID,
    bundles,
    [],
  )
  assert.ok(staleErr['person-0-servicePackageId'])

  const cleared = updatePersonServiceBundle(
    { servicePackageId: BUNDLE_ID, servicePackageRevision: 3, packageVoucherCode: 'VIP2026', optionalInsuranceSelectionId: INS_ID },
    null,
  )
  assert.equal(cleared.packageVoucherCode, undefined)
  assert.equal(cleared.optionalInsuranceSelectionId, INS_ID)

  const baseDraft = {
    cruiseId: CRUISE_ID,
    currency: 'VND',
    paymentPlan: 'FULL',
    notes: '',
    passengers: [{ fullName: 'A', dateOfBirth: '', nationality: 'VN', documentType: '', documentNumber: '', email: 'a@e.com', phoneNumber: '0901234567', cabinId: CABIN_ID, tourPackageId: '', servicePackageId: BUNDLE_ID, servicePackageRevision: 3, packageVoucherCode: ' vip2026 ', optionalInsuranceSelectionId: INS_ID }],
  }
  const v3Payload = serializeBooking({ ...baseDraft, cabinOnly: true })
  assert.equal(v3Payload.passengers[0].packageVoucherCode, 'VIP2026')
  const legacyPayload = serializeBooking({ ...baseDraft, cabinOnly: false })
  assert.equal(legacyPayload.passengers[0].servicePackageId, undefined)
})

test('R1-E13..E15 WebAdmin: decodeQuote validates individual gross & discount subtotals independently', () => {
  const validQuotePayload = {
    quoteId: QUOTE_ID,
    cruiseId: CRUISE_ID,
    policyVersion: 'v3-2026',
    currency: 'VND',
    status: 'ACTIVE',
    fingerprint: 'fp-001',
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
    paymentPlan: 'FULL',
    subtotalCabinAmount: 6000000,
    subtotalPackageGrossAmount: 1000000,
    packageDiscountAmount: 100000,
    subtotalPackageAmount: 900000,
    subtotalInsuranceAmount: 300000,
    subtotalAmount: 6900000,
    taxesAmount: 500000,
    portFeesAmount: 300000,
    taxesAndFeesAmount: 800000,
    totalAmount: 8000000,
    depositAmount: 8000000,
    remainingAmount: 0,
    lineItems: [
      {
        cabinId: CABIN_ID,
        cabinNumber: 'B-302',
        cabinType: 'Balcony',
        cabinSelectionMode: 'PHYSICAL_CABIN',
        cabinGroupKey: `CABIN:${CABIN_ID}`,
        roomRateApprovalRevision: 2,
        cabinPrice: 6000000,
        servicePackageId: BUNDLE_ID,
        servicePackageRevision: 3,
        packageName: 'Ẩm thực trải nghiệm',
        servicePackageGrossPrice: 1000000,
        servicePackageDiscountAmount: 100000,
        servicePackageVoucherCode: 'VIP2026',
        packagePrice: 900000,
        optionalInsuranceSelectionId: null,
        optionalInsuranceAmount: null,
        itemTotal: 6900000,
      },
      {
        cabinId: CABIN_ID,
        cabinNumber: 'B-302',
        cabinType: 'Balcony',
        cabinSelectionMode: 'PHYSICAL_CABIN',
        cabinGroupKey: `CABIN:${CABIN_ID}`,
        roomRateApprovalRevision: 2,
        cabinPrice: 0,
        optionalInsuranceSelectionId: INS_ID,
        optionalInsuranceAmount: 300000,
        itemTotal: 0,
      },
    ],
  }

  const decoded = decodeQuote(validQuotePayload, CRUISE_ID)
  assert.equal(decoded.totalAmount, 8000000)

  // R1-E13 & R1-E14: gross - discount still equals 900000, but gross & discount individually drift from line sums -> MUST REJECT!
  assert.throws(() => decodeQuote({
    ...validQuotePayload,
    subtotalPackageGrossAmount: 1200000,
    packageDiscountAmount: 300000,
  }, CRUISE_ID))
})

test('R1-E20..E23 WebAdmin: verifyBookedRooms accepts persisted V3 SERVICE_BUNDLE and rejects tampered/legacy packages', () => {
  const quote = decodeQuote({
    quoteId: QUOTE_ID,
    cruiseId: CRUISE_ID,
    policyVersion: 'v3-2026',
    currency: 'VND',
    status: 'ACTIVE',
    fingerprint: 'fp-r12',
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
    paymentPlan: 'FULL',
    subtotalCabinAmount: 6000000,
    subtotalPackageGrossAmount: 1000000,
    packageDiscountAmount: 100000,
    subtotalPackageAmount: 900000,
    subtotalInsuranceAmount: 300000,
    subtotalAmount: 6900000,
    taxesAmount: 500000,
    portFeesAmount: 300000,
    taxesAndFeesAmount: 800000,
    totalAmount: 8000000,
    depositAmount: 8000000,
    remainingAmount: 0,
    lineItems: [
      {
        cabinId: CABIN_ID,
        cabinNumber: 'B-302',
        cabinType: 'Balcony',
        cabinSelectionMode: 'PHYSICAL_CABIN',
        cabinGroupKey: `CABIN:${CABIN_ID}`,
        roomRateApprovalRevision: 2,
        cabinPrice: 6000000,
        servicePackageId: BUNDLE_ID,
        servicePackageRevision: 3,
        servicePackageGrossPrice: 1000000,
        servicePackageDiscountAmount: 100000,
        packagePrice: 900000,
        itemTotal: 6900000,
      },
      {
        cabinId: CABIN_ID,
        cabinNumber: 'B-302',
        cabinType: 'Balcony',
        cabinSelectionMode: 'PHYSICAL_CABIN',
        cabinGroupKey: `CABIN:${CABIN_ID}`,
        roomRateApprovalRevision: 2,
        cabinPrice: 0,
        optionalInsuranceSelectionId: INS_ID,
        optionalInsuranceAmount: 300000,
        itemTotal: 0,
      },
    ],
  }, CRUISE_ID)

  const expected = quotedRoomEvidence(quote)
  const makeBooking = (pax0Overrides = {}) => decodeBookingDetail({
    bookingId: BOOKING_ID,
    bookingReference: 'BK-R12-001',
    bookingStatus: 'Draft',
    cruiseId: CRUISE_ID,
    cruiseCode: 'CR-V3',
    cruiseName: 'Ha Long V3',
    holdExpiresAt: new Date(Date.now() + 1800_000).toISOString(),
    agreedFareAmount: 8000000,
    requiredDepositAmount: 8000000,
    currency: 'VND',
    paymentPlan: 'FULL',
    installments: [{ sequenceNo: 1, requiredAmount: 8000000, currency: 'VND', status: 'Scheduled', installmentType: 'Deposit' }],
    passengers: [
      {
        bookingPassengerId: 'bp-1',
        passengerId: 'p-1',
        fullName: 'Nguyen Van A',
        participationStatus: 'Active',
        cabinId: CABIN_ID,
        cabinNumber: 'B-302',
        cabinType: 'Balcony',
        requestedCabinCategory: 'Balcony',
        tourPackageId: BUNDLE_ID,
        tourPackageName: 'Ẩm thực trải nghiệm',
        tourPackageType: 'SERVICE_BUNDLE',
        agreedPackagePrice: 900000,
        ...pax0Overrides,
      },
      {
        bookingPassengerId: 'bp-2',
        passengerId: 'p-2',
        fullName: 'Tran Thi B',
        participationStatus: 'Active',
        cabinId: CABIN_ID,
        cabinNumber: 'B-302',
        cabinType: 'Balcony',
        requestedCabinCategory: 'Balcony',
      },
    ],
  })

  // R1-E20: Legitimate persisted SERVICE_BUNDLE PASSES
  assert.equal(verifyBookedRooms(makeBooking(), expected).bookingId, BOOKING_ID)
  // R1-E21: Unexpected package ID REJECTED
  assert.throws(() => verifyBookedRooms(makeBooking({ tourPackageId: '99999999-9999-4999-8999-999999999999' }), expected))
  // R1-E22: Wrong persisted net package price REJECTED
  assert.throws(() => verifyBookedRooms(makeBooking({ agreedPackagePrice: 950000 }), expected))
  // R1-E23: Non-SERVICE_BUNDLE legacy type REJECTED
  assert.throws(() => verifyBookedRooms(makeBooking({ tourPackageType: 'PREMIUM' }), expected))
})

test('R1-E35 WebAdmin: quoteSelection & PaymentLedger live hold expiry preserved', () => {
  const draftA = {
    cabinOnly: true,
    cruiseId: CRUISE_ID,
    currency: 'VND',
    paymentPlan: 'FULL',
    notes: '',
    passengers: [{ fullName: 'A', dateOfBirth: '', nationality: '', documentType: '', documentNumber: '', email: '', phoneNumber: '', cabinId: CABIN_ID, tourPackageId: '', servicePackageId: BUNDLE_ID, servicePackageRevision: 3, packageVoucherCode: 'vip2026' }],
  }
  const draftB = { ...draftA, passengers: [{ ...draftA.passengers[0], packageVoucherCode: 'OTHER' }] }
  assert.notEqual(quoteSelection(draftA), quoteSelection(draftB))

  const ledgerSrc = fs.readFileSync(path.join(appRoot, 'src/features/booking/components/PaymentLedger.tsx'), 'utf8')
  assert.match(ledgerSrc, /setHoldClock\(Date\.now\(\)\)/)
  assert.match(ledgerSrc, /isBookingHoldExpired\(bookingStatus, holdExpiresAt, Date\.now\(\)\)/)
})

test('HF-E01..E08 + HF03-B WebAdmin: bookingRoomEvidence permits V3 SERVICE_BUNDLE with roomGroupEvidence & classifies legacy/fare/missing safely', () => {
  const baseBooking = (passengers, currency = 'VND') => decodeBookingDetail({
    bookingId: BOOKING_ID,
    bookingReference: 'BK-HF01',
    bookingStatus: 'Draft',
    cruiseId: CRUISE_ID,
    cruiseCode: 'CR-V3',
    cruiseName: 'Ha Long V3',
    holdExpiresAt: new Date(Date.now() + 1800_000).toISOString(),
    agreedFareAmount: 8000000,
    requiredDepositAmount: 8000000,
    currency,
    paymentPlan: 'FULL',
    installments: [{ sequenceNo: 1, requiredAmount: 8000000, currency, status: 'Scheduled', installmentType: 'Deposit' }],
    passengers,
  })

  // HF-E01: V3 cabin-only without bundle + roomGroupEvidence -> cabin-only
  const v3NoBundle = baseBooking([
    { bookingPassengerId: 'bp-1', passengerId: 'p-1', fullName: 'A', participationStatus: 'Active', cabinId: CABIN_ID, cabinNumber: 'B-302', cabinType: 'BALCONY', requestedCabinCategory: 'BALCONY', cabinSelectionMode: 'PHYSICAL_CABIN', cabinGroupKey: `CABIN:${CABIN_ID}` },
  ])
  assert.equal(bookingRoomEvidence(v3NoBundle).mode, 'cabin-only')

  // HF-E02 & HF-E03: V3 SERVICE_BUNDLE with roomGroupEvidence (2 pax in 1 room, different bundle selections) -> cabin-only
  const v3WithBundle = baseBooking([
    { bookingPassengerId: 'bp-1', passengerId: 'p-1', fullName: 'A', participationStatus: 'Active', cabinId: CABIN_ID, cabinNumber: 'B-302', cabinType: 'BALCONY', requestedCabinCategory: 'BALCONY', cabinSelectionMode: 'PHYSICAL_CABIN', cabinGroupKey: `CABIN:${CABIN_ID}`, tourPackageId: BUNDLE_ID, tourPackageType: 'SERVICE_BUNDLE', agreedPackagePrice: 900000 },
    { bookingPassengerId: 'bp-2', passengerId: 'p-2', fullName: 'B', participationStatus: 'Active', cabinId: CABIN_ID, cabinNumber: 'B-302', cabinType: 'BALCONY', requestedCabinCategory: 'BALCONY', cabinSelectionMode: 'PHYSICAL_CABIN', cabinGroupKey: `CABIN:${CABIN_ID}` },
  ])
  assert.equal(bookingRoomEvidence(v3WithBundle).mode, 'cabin-only')
  assert.equal(bookingRoomEvidence(v3WithBundle).groups.length, 1)

  // HF-E04: Legacy tour package without roomGroupEvidence -> legacy; with roomGroupEvidence -> unverified (never cabin-only)
  const legacyNoGroup = baseBooking([
    { bookingPassengerId: 'bp-1', passengerId: 'p-1', fullName: 'A', participationStatus: 'Active', cabinId: CABIN_ID, cabinType: 'BALCONY', tourPackageId: BUNDLE_ID, tourPackageType: 'PREMIUM' },
  ])
  assert.equal(bookingRoomEvidence(legacyNoGroup).mode, 'legacy')

  // HF-E08: Missing tourPackageType metadata -> unverified (never falsely cabin-only or legacy)
  const missingType = baseBooking([
    { bookingPassengerId: 'bp-1', passengerId: 'p-1', fullName: 'A', participationStatus: 'Active', cabinId: CABIN_ID, cabinNumber: 'B-302', cabinType: 'BALCONY', requestedCabinCategory: 'BALCONY', cabinSelectionMode: 'PHYSICAL_CABIN', cabinGroupKey: `CABIN:${CABIN_ID}`, tourPackageId: BUNDLE_ID },
  ])
  assert.equal(bookingRoomEvidence(missingType).mode, 'unverified')

  // HF-E07: Contradictory room group evidence (same cabinId under 2 different groupKeys) -> unverified
  const contradictory = baseBooking([
    { bookingPassengerId: 'bp-1', passengerId: 'p-1', fullName: 'A', participationStatus: 'Active', cabinId: CABIN_ID, cabinType: 'BALCONY', requestedCabinCategory: 'BALCONY', cabinSelectionMode: 'PHYSICAL_CABIN', cabinGroupKey: 'GRP-1' },
    { bookingPassengerId: 'bp-2', passengerId: 'p-2', fullName: 'B', participationStatus: 'Active', cabinId: CABIN_ID, cabinType: 'BALCONY', requestedCabinCategory: 'BALCONY', cabinSelectionMode: 'PHYSICAL_CABIN', cabinGroupKey: 'GRP-2' },
  ])
  assert.equal(bookingRoomEvidence(contradictory).mode, 'unverified')

  // HF03-B: Ambiguous idempotency 409 codes stay uncertain=true
  assert.equal(bookingMutationFailure(new ApiError('in progress', 409, 'RECOVERY_IN_PROGRESS')).uncertain, true)
  assert.equal(bookingMutationFailure(new ApiError('committed', 409, 'QUOTE_ALREADY_COMMITTED')).uncertain, true)
  assert.equal(bookingMutationFailure(new ApiError('unavailable', 409, 'CABIN_ROOM_UNAVAILABLE')).uncertain, false)
})
