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

test('D06-F01 WebBooking: PublicBundleView decoder, voucher normalization & serializeBooking', async () => {
  const addons = await server.ssrLoadModule('/src/features/booking/api/v3-addons-api.ts')
  const booking = await server.ssrLoadModule('/src/features/booking/api/real-booking-api.ts')

  const bundles = addons.decodePublicBundles([
    {
      packageId: BUNDLE_ID,
      cruiseId: CRUISE_ID,
      packageCode: 'SPA-V3',
      packageName: 'Sức khỏe và thư giãn',
      status: 'ACTIVE',
      commercialRevision: 2,
      currency: 'VND',
      grossPrice: 800000,
      requiresVoucherCode: true,
      netPrice: 800000,
      quotaRemaining: 10,
      components: [{ resourceName: 'Spa 60 phút' }],
    },
  ], CRUISE_ID)
  assert.equal(bundles[0].requiresVoucherCode, true)

  const ins = addons.decodePublicOptionalInsuranceAddons([
    {
      selectionId: INS_ID,
      cruiseId: CRUISE_ID,
      policyName: 'Bảo hiểm bổ sung nâng cao',
      providerName: 'BaoViet',
      premiumAmount: 300000,
      currency: 'VND',
      sumInsuredAmount: 500000000,
      coverageSummary: 'Y tế & hủy chuyến',
      exclusionsSummary: 'Bệnh lý có sẵn',
      status: 'ACTIVE',
    },
  ], CRUISE_ID)
  assert.equal(ins[0].selectionId, INS_ID)

  const draft = {
    cruiseId: CRUISE_ID,
    currency: 'VND',
    paymentPlan: 'FULL',
    notes: '',
    passengers: [
      {
        fullName: 'Tran Thi B',
        dateOfBirth: '',
        nationality: 'VN',
        documentType: '',
        documentNumber: '',
        email: 'b@example.com',
        phoneNumber: '0907654321',
        cabinId: CABIN_ID,
        tourPackageId: '',
        servicePackageId: BUNDLE_ID,
        servicePackageRevision: 2,
        packageVoucherCode: ' spa10 ',
        optionalInsuranceSelectionId: INS_ID,
      },
    ],
  }

  const v3Body = booking.serializeBooking(draft, { cabinOnly: true })
  assert.equal(v3Body.passengers[0].servicePackageId, BUNDLE_ID)
  assert.equal(v3Body.passengers[0].servicePackageRevision, 2)
  assert.equal(v3Body.passengers[0].packageVoucherCode, 'SPA10')
  assert.equal(v3Body.passengers[0].optionalInsuranceSelectionId, INS_ID)

  const fareBody = booking.serializeBooking(draft, { cabinOnly: false })
  assert.equal(fareBody.passengers[0].servicePackageId, undefined)
  assert.equal(fareBody.passengers[0].optionalInsuranceSelectionId, undefined)
})

test('D06-F02 WebBooking: decodeQuote fixes passenger #2 cabinPrice=0 + packagePrice>0 bug & insurance total', async () => {
  const mod = await server.ssrLoadModule('/src/features/booking/api/quote-contract.ts')
  const payload = {
    quoteId: QUOTE_ID,
    cruiseId: CRUISE_ID,
    policyVersion: 'v3-2026',
    currency: 'VND',
    status: 'ACTIVE',
    fingerprint: 'fp-wb-01',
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
    installments: [
      { sequenceNo: 1, installmentType: 'Deposit', label: 'Thanh toán toàn bộ', percentage: 100, amount: 7620000, dueAt: new Date(Date.now() + 1800_000).toISOString() },
    ],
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

  const decoded = mod.decodeQuote(payload, CRUISE_ID)
  assert.equal(decoded.subtotalCabinAmount, 6000000)
  assert.equal(decoded.subtotalPackageAmount, 720000)
  assert.equal(decoded.subtotalInsuranceAmount, 300000)
  assert.equal(decoded.totalAmount, 7620000)

  // Rejects when both passengers in same room are charged cabinPrice > 0
  assert.throws(() => mod.decodeQuote({
    ...payload,
    lineItems: [
      payload.lineItems[0],
      { ...payload.lineItems[1], cabinPrice: 6000000, itemTotal: 6720000 },
    ],
  }, CRUISE_ID))

  // Rejects when totalAmount omits subtotalInsuranceAmount
  assert.throws(() => mod.decodeQuote({ ...payload, totalAmount: 7320000 }, CRUISE_ID))
})

test('D06-BE-01 WebBooking: quoteSelection invalidates when V3 bundle or insurance changes', async () => {
  const quoteApi = await server.ssrLoadModule('/src/features/booking/api/booking-quote-api.ts')
  const draft1 = {
    cruiseId: CRUISE_ID,
    currency: 'VND',
    paymentPlan: 'FULL',
    notes: '',
    passengers: [{ fullName: 'B', dateOfBirth: '', nationality: '', documentType: '', documentNumber: '', email: '', phoneNumber: '', cabinId: CABIN_ID, tourPackageId: '', servicePackageId: BUNDLE_ID, servicePackageRevision: 2 }],
  }
  const draft2 = {
    ...draft1,
    passengers: [{ ...draft1.passengers[0], optionalInsuranceSelectionId: INS_ID }],
  }
  assert.notEqual(
    quoteApi.quoteSelection(draft1, { cabinOnly: true }),
    quoteApi.quoteSelection(draft2, { cabinOnly: true }),
  )
})
