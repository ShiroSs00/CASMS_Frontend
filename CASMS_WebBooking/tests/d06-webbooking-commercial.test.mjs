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
})
