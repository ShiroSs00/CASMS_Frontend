import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const appRoot = path.resolve(__dirname, '..')

const CRUISE_ID = '11111111-1111-4111-8111-111111111111'
const CABIN_ID = '22222222-2222-4222-8222-222222222222'
const BUNDLE_ID = '33333333-3333-4333-8333-333333333333'
const INS_ID = '44444444-4444-4444-8444-444444444444'
const QUOTE_ID = '55555555-5555-4555-8555-555555555555'
const BOOKING_ID = '66666666-6666-4666-8666-666666666666'
const SUPPLIER_ID = '77777777-7777-4777-8777-777777777777'

let server
test.before(async () => {
  server = await createServer({
    root: appRoot,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  })
})

test.after(async () => {
  await server?.close()
})

test('R1-E01..E04 WebBooking: canonical OptionalAddonView decoder & catalogue freshness', async () => {
  const addons = await server.ssrLoadModule('/src/features/booking/api/v3-addons-api.ts')
  const realAddon = {
    selectionId: INS_ID,
    cruiseId: CRUISE_ID,
    supplierId: SUPPLIER_ID,
    planCode: 'BV-OPT-01',
    premiumPerPersonDayVnd: 75000,
    sumInsuredVnd: 500000000,
    validFrom: '2027-01-01T00:00:00Z',
    validTo: '2027-01-15T00:00:00Z',
    policyReference: 'POL-2027-01',
    coverageTerms: 'Y tế & hủy chuyến',
    exclusions: 'Bệnh lý có sẵn',
    status: 'CONFIRMED',
    revision: 1,
    canUpdate: false,
    canRetire: false,
    blockers: [],
  }
  const decoded = addons.decodePublicOptionalInsuranceAddons([realAddon], CRUISE_ID)
  assert.equal(decoded[0].planCode, 'BV-OPT-01')
  assert.equal(decoded[0].premiumPerPersonDayVnd, 75000)
  assert.equal(addons.isOptionalInsuranceSelectable(decoded[0], CRUISE_ID), true)

  // Non-CONFIRMED rejected
  const draft = addons.decodePublicOptionalInsuranceAddons([{ ...realAddon, status: 'RETIRED' }], CRUISE_ID)
  assert.equal(addons.isOptionalInsuranceSelectable(draft[0], CRUISE_ID), false)

  // R1-E11 & R1-E12: freshness guard
  const blocked = addons.bookingV3AddonsErrors([{ optionalInsuranceSelectionId: INS_ID }], CRUISE_ID, null, null)
  assert.ok(blocked['person-0-optionalInsuranceSelectionId'])
  const allowed = addons.bookingV3AddonsErrors([{}], CRUISE_ID, null, null, { bundlesUnavailable: true, insuranceUnavailable: true })
  assert.deepEqual(allowed, {})
})

test('R1-E13..E14 + R1-E20..E23 WebBooking: quote gross/discount validation & matchesBookedCabinRooms with persisted SERVICE_BUNDLE', async () => {
  const quoteMod = await server.ssrLoadModule('/src/features/booking/api/quote-contract.ts')
  const bookingApi = await server.ssrLoadModule('/src/features/booking/api/real-booking-api.ts')
  const quoteApi = await server.ssrLoadModule('/src/features/booking/api/booking-quote-api.ts')

  const payload = {
    quoteId: QUOTE_ID,
    cruiseId: CRUISE_ID,
    policyVersion: 'v3-2026',
    currency: 'VND',
    status: 'ACTIVE',
    fingerprint: 'fp-wb-r1',
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
    paymentPlan: 'FULL',
    subtotalCabinAmount: 6000000,
    subtotalPackageGrossAmount: 800000,
    packageDiscountAmount: 80000,
    subtotalPackageAmount: 720000,
    subtotalInsuranceAmount: 300000,
    subtotalAmount: 6720000,
    taxesAmount: 400000,
    portFeesAmount: 200000,
    taxesAndFeesAmount: 600000,
    totalAmount: 7620000,
    depositAmount: 7620000,
    remainingAmount: 0,
    installments: [{ sequenceNo: 1, installmentType: 'Deposit', label: 'Thanh toán toàn bộ', percentage: 100, amount: 7620000, dueAt: new Date(Date.now() + 1800_000).toISOString() }],
    eligiblePaymentPlans: ['FULL'],
    lineItems: [
      {
        cabinId: CABIN_ID,
        cabinNumber: 'B-302',
        cabinType: 'Balcony',
        cabinSelectionMode: 'PHYSICAL_CABIN',
        cabinGroupKey: `CABIN:${CABIN_ID}`,
        roomRateApprovalRevision: 1,
        cabinPrice: 6000000,
        itemTotal: 6000000,
      },
      {
        cabinId: CABIN_ID,
        cabinNumber: 'B-302',
        cabinType: 'Balcony',
        cabinSelectionMode: 'PHYSICAL_CABIN',
        cabinGroupKey: `CABIN:${CABIN_ID}`,
        roomRateApprovalRevision: 1,
        cabinPrice: 0,
        servicePackageId: BUNDLE_ID,
        servicePackageRevision: 2,
        packageName: 'Sức khỏe và thư giãn',
        servicePackageGrossPrice: 800000,
        servicePackageDiscountAmount: 80000,
        servicePackageVoucherCode: 'SPA10',
        packagePrice: 720000,
        optionalInsuranceSelectionId: INS_ID,
        optionalInsuranceAmount: 300000,
        itemTotal: 720000,
      },
    ],
  }

  const decoded = quoteMod.decodeQuote(payload, CRUISE_ID)
  assert.equal(decoded.totalAmount, 7620000)

  // R1-E13/E14: gross/discount drift despite same net MUST throw
  assert.throws(() => quoteMod.decodeQuote({
    ...payload,
    subtotalPackageGrossAmount: 900000,
    packageDiscountAmount: 180000,
  }, CRUISE_ID))

  const makeBooking = (pax1Overrides = {}) => bookingApi.decodeBookingDetail({
    bookingId: BOOKING_ID,
    bookingReference: 'BK-WB-R1',
    bookingStatus: 'Draft',
    cruiseId: CRUISE_ID,
    cruiseCode: 'CR-V3',
    cruiseName: 'Ha Long V3',
    agreedFareAmount: 7620000,
    requiredDepositAmount: 7620000,
    currency: 'VND',
    paymentPlan: 'FULL',
    installments: [{ sequenceNo: 1, requiredAmount: 7620000, currency: 'VND', status: 'Scheduled', installmentType: 'Deposit' }],
    passengers: [
      { bookingPassengerId: 'bp-1', passengerId: 'p-1', fullName: 'A', participationStatus: 'Active', cabinId: CABIN_ID, cabinType: 'Balcony', requestedCabinCategory: 'Balcony' },
      { bookingPassengerId: 'bp-2', passengerId: 'p-2', fullName: 'B', participationStatus: 'Active', cabinId: CABIN_ID, cabinType: 'Balcony', requestedCabinCategory: 'Balcony', tourPackageId: BUNDLE_ID, tourPackageType: 'SERVICE_BUNDLE', agreedPackagePrice: 720000, ...pax1Overrides },
    ],
  })

  // R1-E20: Valid persisted SERVICE_BUNDLE PASSES
  assert.equal(quoteApi.matchesBookedCabinRooms(decoded, makeBooking()), true)
  // R1-E21: Unexpected package ID REJECTED
  assert.equal(quoteApi.matchesBookedCabinRooms(decoded, makeBooking({ tourPackageId: '99999999-9999-4999-8999-999999999999' })), false)
  // R1-E22: Mismatched agreedPackagePrice REJECTED
  assert.equal(quoteApi.matchesBookedCabinRooms(decoded, makeBooking({ agreedPackagePrice: 700000 })), false)
  // R1-E23: Non-SERVICE_BUNDLE legacy type REJECTED
  assert.equal(quoteApi.matchesBookedCabinRooms(decoded, makeBooking({ tourPackageType: 'BASIC' })), false)
})

test('R1-E26..E33 WebBooking: durable pending persistence, owner isolation and fail-closed storage error', async () => {
  const rec = await server.ssrLoadModule('/src/features/booking/model/booking-recovery.ts')

  const map = new Map()
  const mockStorage = {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, v),
    removeItem: k => map.delete(k),
  }
  const failingStorage = {
    getItem: () => null,
    setItem: () => { throw new Error('QuotaExceededError') },
    removeItem: () => {},
  }

  const scopeA = rec.pendingOwnerScope('user-A')
  const scopeB = rec.pendingOwnerScope('user-B')
  const record = {
    ownerScope: scopeA,
    cruiseId: CRUISE_ID,
    idempotencyKey: 'idem-001',
    quoteId: QUOTE_ID,
    fingerprint: 'fp-1',
    cabinOnly: true,
    expectedCurrency: 'VND',
    expectedTotalAmount: 7620000,
    expectedRooms: [{ cabinId: CABIN_ID, passengerCount: 2, cabinType: 'Balcony', packages: [{ packageId: BUNDLE_ID, netPrice: 720000 }] }],
    hasOptionalInsurance: true,
    createdAt: new Date().toISOString(),
    state: 'PENDING_WRITE',
  }

  assert.equal(rec.writeDurableBookingPending(scopeA, record, mockStorage), true)
  assert.equal(rec.readDurableBookingPending(scopeA, mockStorage).record?.idempotencyKey, 'idem-001')
  // Account isolation: user-B cannot read user-A's pending record
  assert.equal(rec.readDurableBookingPending(scopeB, mockStorage).record, null)
  // Storage write failure returns false (blocks unsafe POST)
  assert.equal(rec.writeDurableBookingPending(scopeA, record, failingStorage), false)
  // Corrupted storage fails closed
  mockStorage.setItem('ocevie.webbooking.pending.v1:user:user-A', '{bad-json')
  assert.equal(rec.readDurableBookingPending(scopeA, mockStorage).storageError, true)

  // HF-E24: Malformed nested expectedRooms fails closed
  mockStorage.setItem('ocevie.webbooking.pending.v1:user:user-A', JSON.stringify({
    ...record,
    expectedRooms: [{ cabinId: CABIN_ID, passengerCount: 0 }],
  }))
  assert.equal(rec.readDurableBookingPending(scopeA, mockStorage).storageError, true)

  // HF-E25: Legacy v1 pending record without saleMode migrates safely without losing idempotencyKey
  mockStorage.setItem('ocevie.webbooking.pending.v1:user:user-A', JSON.stringify({
    ownerScope: scopeA,
    cruiseId: CRUISE_ID,
    idempotencyKey: 'idem-legacy-v1',
    quoteId: QUOTE_ID,
    fingerprint: 'fp-v1',
    cabinOnly: true,
    createdAt: new Date().toISOString(),
    state: 'UNCERTAIN',
  }))
  const migrated = rec.readDurableBookingPending(scopeA, mockStorage)
  assert.equal(migrated.storageError, false)
  assert.equal(migrated.record?.idempotencyKey, 'idem-legacy-v1')
  assert.equal(migrated.record?.saleMode, 'cabin-only')
  assert.equal(migrated.record?.legacySchema, true)
})

test('HF-E10..E17 + HF-E22..E23 + HF-E28..E29 WebBooking: mode-aware recovery, partial attribution & ambiguous 409 classification', async () => {
  const quoteApi = await server.ssrLoadModule('/src/features/booking/api/booking-quote-api.ts')
  const bookingApi = await server.ssrLoadModule('/src/features/booking/api/real-booking-api.ts')
  const mut = await server.ssrLoadModule('/src/features/booking/model/booking-mutation.ts')
  const sharedApi = await server.ssrLoadModule('/src/shared/api/index.ts')

  // HF-E22 & HF-E23: Ambiguous idempotency 409 stays uncertain=true; definitive pre-write 409 stays uncertain=false
  assert.equal(mut.bookingMutationFailure(new sharedApi.ApiError('', 409, 'RECOVERY_IN_PROGRESS')).uncertain, true)
  assert.equal(mut.bookingMutationFailure(new sharedApi.ApiError('', 409, 'IDEMPOTENCY_CONFLICT')).uncertain, true)
  assert.equal(mut.bookingMutationFailure(new sharedApi.ApiError('', 409, 'RECOVERY_UNAVAILABLE')).uncertain, true)
  assert.equal(mut.bookingMutationFailure(new sharedApi.ApiError('', 409, 'QUOTE_ALREADY_COMMITTED')).uncertain, true)
  assert.equal(mut.bookingMutationFailure(new sharedApi.ApiError('', 409, 'CABIN_ROOM_UNAVAILABLE')).uncertain, false)

  // HF-E10 + HF-E28 + HF-E29: V3 recovery with optional insurance or missing agreedPackagePrice returns partial=true
  const v3Booking = bookingApi.decodeBookingDetail({
    bookingId: BOOKING_ID,
    bookingReference: 'BK-V3-REC',
    bookingStatus: 'Draft',
    cruiseId: CRUISE_ID,
    cruiseCode: 'CR-V3',
    cruiseName: 'Ha Long V3',
    agreedFareAmount: 8000000,
    requiredDepositAmount: 8000000,
    currency: 'VND',
    paymentPlan: 'FULL',
    installments: [{ sequenceNo: 1, requiredAmount: 8000000, currency: 'VND', status: 'Scheduled', installmentType: 'Deposit' }],
    passengers: [
      { bookingPassengerId: 'bp-1', passengerId: 'p-1', fullName: 'A', participationStatus: 'Active', cabinId: CABIN_ID, cabinType: 'Balcony', requestedCabinCategory: 'Balcony', tourPackageId: BUNDLE_ID, tourPackageType: 'SERVICE_BUNDLE', agreedPackagePrice: null },
    ],
  })
  const v3Rec = quoteApi.reconcileRecoveredBooking({
    cruiseId: CRUISE_ID,
    idempotencyKey: 'idem-v3',
    saleMode: 'cabin-only',
    expectedCurrency: 'VND',
    expectedTotalAmount: 8000000,
    expectedPassengerCount: 1,
    expectedRooms: [{ cabinId: CABIN_ID, passengerCount: 1, cabinType: 'Balcony', packages: [{ packageId: BUNDLE_ID, netPrice: 900000 }] }],
    hasOptionalInsurance: true,
  }, v3Booking)
  assert.equal(v3Rec.partial, true)
  assert.equal(v3Rec.verified, false)
  assert.ok(v3Rec.missingAttributions.some(m => m.includes('agreedPackagePrice')))
  assert.ok(v3Rec.missingAttributions.some(m => m.includes('bảo hiểm bổ sung')))

  // HF-E11: Legacy package recovery succeeds without SERVICE_BUNDLE restriction
  const legacyBooking = bookingApi.decodeBookingDetail({
    bookingId: BOOKING_ID,
    bookingReference: 'BK-LEG-1',
    bookingStatus: 'Draft',
    cruiseId: CRUISE_ID,
    cruiseCode: 'CR-LEG',
    cruiseName: 'Legacy Cruise',
    agreedFareAmount: 500,
    requiredDepositAmount: 500,
    currency: 'USD',
    paymentPlan: 'FULL',
    installments: [{ sequenceNo: 1, requiredAmount: 500, currency: 'USD', status: 'Scheduled', installmentType: 'Deposit' }],
    passengers: [
      { bookingPassengerId: 'bp-1', passengerId: 'p-1', fullName: 'A', participationStatus: 'Active', cabinId: CABIN_ID, tourPackageId: BUNDLE_ID, tourPackageType: 'PREMIUM' },
    ],
  })
  const legRec = quoteApi.reconcileRecoveredBooking({
    cruiseId: CRUISE_ID,
    idempotencyKey: 'idem-leg',
    saleMode: 'legacy',
    expectedCurrency: 'USD',
    expectedTotalAmount: 500,
    expectedPassengerCount: 1,
    expectedRooms: [{ cabinId: CABIN_ID, passengerCount: 1 }],
    expectedLegacyPackages: [BUNDLE_ID],
  }, legacyBooking)
  assert.equal(legRec.verified, true)
  assert.equal(legRec.partial, false)

  // HF-E13: Unified fare CATEGORY_HOLD recovery WITHOUT physical cabinId succeeds!
  const OFFER_ID = '88888888-8888-4888-8888-888888888881'
  const REV_ID = '88888888-8888-4888-8888-888888888882'
  const CAT_ID = '88888888-8888-4888-8888-888888888883'
  const MAP_ID = '88888888-8888-4888-8888-888888888884'
  const TPL_ID = '88888888-8888-4888-8888-888888888885'
  const SHIP_ID = '88888888-8888-4888-8888-888888888886'
  const fareHoldBooking = bookingApi.decodeBookingDetail({
    bookingId: BOOKING_ID,
    bookingReference: 'BK-HOLD-1',
    bookingStatus: 'Draft',
    cruiseId: CRUISE_ID,
    cruiseCode: 'CR-FARE',
    cruiseName: 'Fare Cruise',
    agreedFareAmount: 1200,
    requiredDepositAmount: 1200,
    currency: 'USD',
    paymentPlan: 'FULL',
    installments: [{ sequenceNo: 1, requiredAmount: 1200, currency: 'USD', status: 'Scheduled', installmentType: 'Deposit' }],
    passengers: [
      {
        bookingPassengerId: 'bp-1',
        passengerId: 'p-1',
        fullName: 'A',
        participationStatus: 'Active',
        cabinId: null,
        cabinSelectionMode: 'CATEGORY_HOLD',
        cabinGroupKey: 'BOOKING_GROUP',
        farePackageOfferId: OFFER_ID,
        fareCabinCategory: 'BALCONY',
        canSelectFareCabin: true,
        selectedFare: {
          offerId: OFFER_ID,
          templateVersionId: TPL_ID,
          priceRevisionId: REV_ID,
          shipId: SHIP_ID,
          logicalCategoryId: CAT_ID,
          cabinMappingId: MAP_ID,
          logicalCategory: 'BALCONY',
          cabinType: 'BALCONY',
          amount: '1200.00',
          currencyCode: 'USD',
          templateName: 'Gói Chuẩn',
          templateDescription: null,
          templateVersionNumber: 1,
          priceRevisionNumber: 1,
          commercialRevision: 1,
          physicalCabinIds: [CABIN_ID],
          benefits: [],
        },
      },
    ],
  })
  const fareRec = quoteApi.reconcileRecoveredBooking({
    cruiseId: CRUISE_ID,
    idempotencyKey: 'idem-hold',
    saleMode: 'fare',
    expectedCurrency: 'USD',
    expectedTotalAmount: 1200,
    expectedPassengerCount: 1,
    expectedFares: [{ cabinId: null, cabinSelectionMode: 'CATEGORY_HOLD', cabinGroupKey: 'BOOKING_GROUP', offerId: OFFER_ID, priceRevisionId: REV_ID, cabinType: 'BALCONY' }],
  }, fareHoldBooking)
  assert.equal(fareRec.verified, true)
  assert.equal(fareRec.partial, false)

  // HF-E14: Wrong fare revision rejected
  const wrongRev = quoteApi.reconcileRecoveredBooking({
    cruiseId: CRUISE_ID,
    idempotencyKey: 'idem-hold',
    saleMode: 'fare',
    expectedCurrency: 'USD',
    expectedTotalAmount: 1200,
    expectedPassengerCount: 1,
    expectedFares: [{ cabinId: null, cabinSelectionMode: 'CATEGORY_HOLD', cabinGroupKey: 'BOOKING_GROUP', offerId: OFFER_ID, priceRevisionId: '99999999-9999-4999-8999-999999999999', cabinType: 'BALCONY' }],
  }, fareHoldBooking)
  assert.equal(wrongRev.verified, false)
  assert.ok(wrongRev.mismatchReason)

  // HF-E17: Missing sale mode returns partial=true
  const unverifiedMode = quoteApi.reconcileRecoveredBooking({
    cruiseId: CRUISE_ID,
    idempotencyKey: 'idem-unk',
    expectedCurrency: 'USD',
    expectedTotalAmount: 1200,
  }, fareHoldBooking)
  assert.equal(unverifiedMode.verified, false)
  assert.equal(unverifiedMode.partial, true)
})
