import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  decodePublicBundles,
  normalizeVoucherCode,
  updatePersonServiceBundle,
} from '../src/features/booking/api/v3-addons-api.ts'
import { serializeBooking } from '../src/features/booking/api/real-booking-api.ts'
import { decodeQuote } from '../src/features/booking/api/quote-contract.ts'
import { quoteSelection } from '../src/features/booking/api/booking-quote-api.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const appRoot = path.resolve(__dirname, '..')

const CRUISE_ID = '11111111-1111-4111-8111-111111111111'
const CABIN_ID = '22222222-2222-4222-8222-222222222222'
const BUNDLE_ID = '33333333-3333-4333-8333-333333333333'
const INS_ID = '44444444-4444-4444-8444-444444444444'
const QUOTE_ID = '55555555-5555-4555-8555-555555555555'

test('D06-F01 WebAdmin: decodePublicBundles uses canonical requiresVoucherCode and validates identity', () => {
  const valid = decodePublicBundles([
    {
      packageId: BUNDLE_ID,
      cruiseId: CRUISE_ID,
      packageCode: 'DINING-V3',
      packageName: 'Ẩm thực trải nghiệm',
      description: 'Buffet và đồ uống',
      status: 'ACTIVE',
      commercialRevision: 3,
      currency: 'VND',
      grossPrice: 1000000,
      voucherType: 'FIXED',
      voucherValue: 100000,
      requiresVoucherCode: true,
      discountAmount: 0,
      netPrice: 1000000,
      quotaRemaining: 5,
      components: [{ resourceName: 'Buffet tối' }],
    },
  ], CRUISE_ID)
  assert.equal(valid.length, 1)
  assert.equal(valid[0].requiresVoucherCode, true)
  assert.equal(valid[0].commercialRevision, 3)

  // Missing requiresVoucherCode boolean must fail closed
  assert.throws(() => decodePublicBundles([{
    packageId: BUNDLE_ID,
    cruiseId: CRUISE_ID,
    packageName: 'No Flag',
    status: 'ACTIVE',
    commercialRevision: 1,
    currency: 'VND',
    grossPrice: 500000,
    netPrice: 500000,
  }], CRUISE_ID))

  // Wrong cruiseId must fail closed
  assert.throws(() => decodePublicBundles([{
    packageId: BUNDLE_ID,
    cruiseId: '99999999-9999-4999-8999-999999999999',
    packageName: 'Wrong Cruise',
    status: 'ACTIVE',
    commercialRevision: 1,
    currency: 'VND',
    grossPrice: 500000,
    netPrice: 500000,
    requiresVoucherCode: false,
  }], CRUISE_ID))
})

test('D06-F01 WebAdmin: normalizeVoucherCode, bundle reset and serializeBooking isolation', () => {
  assert.equal(normalizeVoucherCode('  vip2026  '), 'VIP2026')
  assert.equal(normalizeVoucherCode('   '), undefined)

  const cleared = updatePersonServiceBundle(
    { servicePackageId: BUNDLE_ID, servicePackageRevision: 3, packageVoucherCode: 'VIP2026', optionalInsuranceSelectionId: INS_ID },
    null,
  )
  assert.equal(cleared.servicePackageId, undefined)
  assert.equal(cleared.servicePackageRevision, undefined)
  assert.equal(cleared.packageVoucherCode, undefined)
  assert.equal(cleared.optionalInsuranceSelectionId, INS_ID)

  const baseDraft = {
    cruiseId: CRUISE_ID,
    currency: 'VND',
    paymentPlan: 'FULL',
    notes: '',
    passengers: [
      {
        fullName: 'Nguyen Van A',
        dateOfBirth: '',
        nationality: 'VN',
        documentType: '',
        documentNumber: '',
        email: 'a@example.com',
        phoneNumber: '0901234567',
        cabinId: CABIN_ID,
        tourPackageId: '',
        servicePackageId: BUNDLE_ID,
        servicePackageRevision: 3,
        packageVoucherCode: ' vip2026 ',
        optionalInsuranceSelectionId: INS_ID,
      },
    ],
  }

  // V3 cabinOnly mode emits canonical V3 add-ons
  const v3Payload = serializeBooking({ ...baseDraft, cabinOnly: true })
  assert.equal(v3Payload.passengers[0].servicePackageId, BUNDLE_ID)
  assert.equal(v3Payload.passengers[0].servicePackageRevision, 3)
  assert.equal(v3Payload.passengers[0].packageVoucherCode, 'VIP2026')
  assert.equal(v3Payload.passengers[0].optionalInsuranceSelectionId, INS_ID)

  // Legacy mode must NEVER leak V3 add-on fields
  const legacyPayload = serializeBooking({ ...baseDraft, cabinOnly: false })
  assert.equal(legacyPayload.passengers[0].servicePackageId, undefined)
  assert.equal(legacyPayload.passengers[0].optionalInsuranceSelectionId, undefined)
})

test('D06-F02 WebAdmin: decodeQuote validates V3 room + bundle + voucher + optional insurance arithmetic', () => {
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
        servicePackageId: null,
        servicePackageRevision: null,
        packagePrice: null,
        optionalInsuranceSelectionId: INS_ID,
        optionalInsuranceAmount: 300000,
        itemTotal: 0,
      },
    ],
  }

  const decoded = decodeQuote(validQuotePayload, CRUISE_ID)
  assert.equal(decoded.subtotalCabinAmount, 6000000)
  assert.equal(decoded.subtotalPackageAmount, 900000)
  assert.equal(decoded.subtotalInsuranceAmount, 300000)
  assert.equal(decoded.totalAmount, 8000000)

  // Tampered total excluding insurance must throw
  assert.throws(() => decodeQuote({ ...validQuotePayload, totalAmount: 7700000, depositAmount: 7700000 }, CRUISE_ID))

  // Passenger #2 having cabinPrice=0 and packagePrice > 0 must PASS
  const pax2Bundle = {
    ...validQuotePayload,
    lineItems: [
      { ...validQuotePayload.lineItems[0], servicePackageId: null, servicePackageRevision: null, packageName: null, servicePackageGrossPrice: null, servicePackageDiscountAmount: null, servicePackageVoucherCode: null, packagePrice: null, itemTotal: 6000000 },
      { ...validQuotePayload.lineItems[1], servicePackageId: BUNDLE_ID, servicePackageRevision: 3, packageName: 'Ẩm thực trải nghiệm', servicePackageGrossPrice: 1000000, servicePackageDiscountAmount: 100000, servicePackageVoucherCode: 'VIP2026', packagePrice: 900000, itemTotal: 900000 },
    ],
  }
  const decodedPax2 = decodeQuote(pax2Bundle, CRUISE_ID)
  assert.equal(decodedPax2.totalAmount, 8000000)
})

test('D06-BE-01 WebAdmin: quoteSelection captures V3 add-ons and PaymentLedger enforces live hold expiry', () => {
  const draftA = {
    cabinOnly: true,
    cruiseId: CRUISE_ID,
    currency: 'VND',
    paymentPlan: 'FULL',
    notes: '',
    passengers: [{ fullName: 'A', dateOfBirth: '', nationality: '', documentType: '', documentNumber: '', email: '', phoneNumber: '', cabinId: CABIN_ID, tourPackageId: '', servicePackageId: BUNDLE_ID, servicePackageRevision: 3, packageVoucherCode: 'vip2026' }],
  }
  const draftB = {
    ...draftA,
    passengers: [{ ...draftA.passengers[0], packageVoucherCode: 'OTHER' }],
  }
  assert.notEqual(quoteSelection(draftA), quoteSelection(draftB))

  // Verify PaymentLedger has live hold expiry timer and pre-submit guard
  const ledgerSrc = fs.readFileSync(path.join(appRoot, 'src/features/booking/components/PaymentLedger.tsx'), 'utf8')
  assert.match(ledgerSrc, /setHoldClock\(Date\.now\(\)\)/)
  assert.match(ledgerSrc, /isBookingHoldExpired\(bookingStatus, holdExpiresAt, Date\.now\(\)\)/)
})
