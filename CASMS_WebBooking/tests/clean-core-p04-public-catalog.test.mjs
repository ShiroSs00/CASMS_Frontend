import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'

import { CleanCoreApiError } from '../src/shared/api/clean-core-errors.ts'
import {
  decodePublicCruiseDetail,
  decodePublicCruiseQuote,
  decodePublicCruiseSummary,
  getPublicCruiseAvailableCabins,
  listPublicCruises,
  requestPublicCruiseQuote,
  resolvePublicCruiseAvailabilityView,
  resolvePublicCruiseCta,
  validatePublicCruiseFilters,
} from '../src/features/booking/api/clean-core-public-booking-api.ts'
import {
  computeDurationNightsIct,
  formatCheckinStatusLabel,
  formatDurationLabel,
  formatOperationalStatusLabel,
  formatTimingStatusLabel,
  formatVnd,
  localizeVenueSummary,
  sanitizeCustomerFacingCopy,
} from '../src/features/booking/lib/clean-core-format.ts'
import {
  COMMON_VN_DESTINATION_PORTS,
  FEATURED_VN_DESTINATIONS,
  resolveCabinTypeImage,
  resolveCabinTypeVietnameseDescription,
  resolvePackageExperienceImage,
  resolveVoyageHeroImage,
} from '../src/features/booking/lib/ocevie-media.ts'

const fixtures = JSON.parse(
  readFileSync(new URL('./fixtures/p04-public-api-fixtures.json', import.meta.url), 'utf8'),
)

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

test('T02: Filter validation catches reversed dates/prices/days and zero passengers; listPublicCruises omits empty params', async () => {
  const bad = validatePublicCruiseFilters({
    departureFrom: '2026-12-25',
    departureTo: '2026-12-20',
    minDays: 5,
    maxDays: 2,
    minPriceVnd: 5000000,
    maxPriceVnd: 2000000,
    passengers: 0,
  })
  assert.ok(bad.departureRange)
  assert.ok(bad.daysRange)
  assert.ok(bad.priceRange)
  assert.ok(bad.passengers)

  let capturedUrl = ''
  await listPublicCruises({
    q: '  Hạ Long ',
    originPortCode: 'F1-HL-QT',
    departureFrom: '2026-12-22',
    passengers: 3,
    sort: 'PRICE_ASC',
    page: 0,
    size: 12,
    destinationPortCode: '',
    fetchImpl: async url => {
      capturedUrl = String(url)
      return jsonResponse(fixtures.cases.catalog.response)
    },
  })
  const parsed = new URL(capturedUrl, 'https://ocevie.invalid')
  assert.equal(parsed.pathname, '/api/public/cruises')
  assert.equal(parsed.searchParams.get('q'), 'Hạ Long')
  assert.equal(parsed.searchParams.get('originPortCode'), 'F1-HL-QT')
  assert.equal(parsed.searchParams.get('passengers'), '3')
  assert.equal(parsed.searchParams.get('sort'), 'PRICE_ASC')
  assert.equal(parsed.searchParams.has('destinationPortCode'), false)
})

test('T03 & R01: Full F2-CR-0221 fixture maps 9 cruises, 4 stops, 5 cabin types, 9 cabins, 3 packages x 2 benefits, 4 regulations & handles empty/missing benefits', () => {
  assert.equal(fixtures.cases.catalog.response.length, 9)
  const detail = decodePublicCruiseDetail(fixtures.cases.detail.response)
  assert.equal(detail.shipSummary?.name, 'OceVie Sóng Xanh')
  assert.equal(detail.itinerary.length, 4)
  assert.equal(detail.itinerary[0].allAboardDeadlineAt, null)
  assert.equal(detail.itinerary[1].allAboardDeadlineAt, '2026-12-22T10:17:00Z')
  assert.equal(detail.cabinTypes.length, 5)
  assert.equal(detail.cabinTypes[0].code, 'F1-BALCONY')
  assert.equal(detail.cabinTypes[0].name, 'Balcony')
  assert.equal(detail.packages.length, 3)
  assert.equal(detail.packages[0].packageId, 'd28fdef3-e1c3-5d24-acdf-d6682f6c3921')
  assert.equal(detail.packages[0].benefits?.length, 2)
  // Verify DINNER & LUNCH benefits are decoded independently (never empty or shared)
  const dinner = detail.packages.find(p => p.code === 'DINNER')
  const lunch = detail.packages.find(p => p.code === 'LUNCH')
  assert.equal(dinner?.benefits?.length, 2)
  assert.ok(dinner?.benefits?.some(b => b.name === 'Trò chơi gia đình'))
  assert.ok(dinner?.benefits?.some(b => b.name === 'Set tối hải sản vịnh Bắc'))
  assert.equal(lunch?.benefits?.length, 2)
  assert.ok(lunch?.benefits?.some(b => b.name === 'Bữa trưa hải sản miền Bắc'))
  assert.ok(lunch?.benefits?.some(b => b.name === 'Vẽ tranh biển'))
  assert.equal(detail.shipIncludedBenefits.length, 2)
  assert.equal(detail.regulations.length, 4)

  // Missing benefits vs explicit empty array distinction
  const edgeDetail = decodePublicCruiseDetail({
    ...fixtures.cases.detail.response,
    packages: [
      { packageId: '11111111-1111-4111-8111-111111111111', code: 'P1', name: 'Gói A', unitPriceVnd: 100000, benefits: [] },
      { packageId: '22222222-2222-4222-8222-222222222222', code: 'P2', name: 'Gói B', unitPriceVnd: 200000 },
    ],
  })
  assert.deepEqual(edgeDetail.packages[0].benefits, [])
  assert.equal(edgeDetail.packages[1].benefits, null)

  // Duration nights derived in Asia/Ho_Chi_Minh without defaulting to 0
  assert.equal(computeDurationNightsIct(detail.departureAt, detail.returnAt), 1)
  assert.equal(formatDurationLabel(detail.durationDays, detail.departureAt, detail.returnAt), '2 ngày 1 đêm')
  assert.equal(computeDurationNightsIct('2026-12-22T03:00:00Z', '2026-12-22T10:00:00Z'), null)
  assert.equal(formatDurationLabel(1, '2026-12-22T03:00:00Z', '2026-12-22T10:00:00Z'), '1 ngày')

  // R1-04 Vietnamese enum translations (zero raw enums)
  assert.equal(formatCheckinStatusLabel('NOT_CHECKED_IN'), 'Chưa làm thủ tục')
  assert.equal(formatTimingStatusLabel('ON_TIME'), 'Đúng giờ')
  assert.equal(formatOperationalStatusLabel('COMPLETED'), 'Hoàn tất')
  assert.equal(formatOperationalStatusLabel('UNKNOWN_FUTURE_CODE'), 'Đang cập nhật')
})

test('T04 & R1-02: Strict boolean guard & unified customer availability badge ("Tôi đặt được ngay không?")', () => {
  assert.throws(
    () => decodePublicCruiseSummary({ ...fixtures.cases.catalog.response[0], sellable: 'false' }),
    err => err instanceof CleanCoreApiError && err.kind === 'malformed',
  )
  assert.throws(
    () => decodePublicCruiseDetail({ ...fixtures.cases.detail.response, transactionReady: 'true' }),
    err => err instanceof CleanCoreApiError && err.kind === 'malformed',
  )

  const quoteOnlyBadge = resolvePublicCruiseAvailabilityView({ sellable: true, transactionReady: false, saleState: 'OPEN' })
  assert.equal(quoteOnlyBadge.label, 'Chỉ xem giá · Chưa nhận đặt chỗ')
  assert.equal(quoteOnlyBadge.canRequestQuote, true)
  assert.equal(quoteOnlyBadge.canProceedBooking, false)

  const openBadge = resolvePublicCruiseAvailabilityView({ sellable: true, transactionReady: true, saleState: 'OPEN' })
  assert.equal(openBadge.label, 'Đang mở bán')
  assert.equal(openBadge.canProceedBooking, true)

  const badBadge = resolvePublicCruiseAvailabilityView({ sellable: 'true', transactionReady: false, saleState: 'OPEN' })
  assert.equal(badBadge.label, 'Chưa xác định khả năng đặt chỗ')
  assert.equal(badBadge.canRequestQuote, false)

  const notOpen = resolvePublicCruiseCta({ sellable: false, transactionReady: false, saleState: 'NOT_YET_OPEN' })
  const soldOut = resolvePublicCruiseCta({ sellable: false, transactionReady: false, saleState: 'SOLD_OUT' })
  const quoteOnly = resolvePublicCruiseCta({ sellable: true, transactionReady: false, saleState: 'OPEN' })
  const openFull = resolvePublicCruiseCta({ sellable: true, transactionReady: true, saleState: 'OPEN' })

  assert.equal(notOpen.canRequestQuote, false)
  assert.equal(soldOut.canRequestQuote, false)
  assert.equal(quoteOnly.canRequestQuote, true)
  assert.equal(quoteOnly.canProceedBooking, false)
  assert.equal(openFull.canRequestQuote, true)
  assert.equal(openFull.canProceedBooking, true)
})

test('T05: GET available-cabins forwards cabinTypeId & single-room requestedOccupancy, decodes cruiseCabinId', async () => {
  const cruiseId = fixtures.cases.detail.response.id
  const cabinTypeId = '00be47b6-67e0-5bf6-ab85-2bcda4941d1d'
  let capturedUrl = ''
  const res = await getPublicCruiseAvailableCabins({
    cruiseId,
    cabinTypeId,
    requestedOccupancy: 2,
    fetchImpl: async url => {
      capturedUrl = String(url)
      return jsonResponse(fixtures.cases.available.response)
    },
  })
  const parsed = new URL(capturedUrl, 'https://ocevie.invalid')
  assert.equal(parsed.pathname, `/api/public/cruises/${cruiseId}/available-cabins`)
  assert.equal(parsed.searchParams.get('cabinTypeId'), cabinTypeId)
  assert.equal(parsed.searchParams.get('requestedOccupancy'), '2')
  assert.equal(res.cabins.length, 9)
  assert.deepEqual(res.cabins.map(c => c.cabinCode), ['202', '106', '204', '209', '110', '205', '103', '108', '203'])
  assert.equal(res.cabins[0].cruiseCabinId, '18fb733c-0cf8-5c26-8bac-53f17c5c6eb7')
  assert.equal(res.cabins[0].deckCode, null)
  assert.equal(res.cabins[0].deckName, null)

  // BE-H07 optional deckCode & deckName support
  const withDeck = await getPublicCruiseAvailableCabins({
    cruiseId,
    fetchImpl: async () =>
      jsonResponse({
        ...fixtures.cases.available.response,
        cabins: [
          {
            ...fixtures.cases.available.response.cabins[0],
            deckCode: 'DECK-2',
            deckName: 'Boong 2',
          },
        ],
      }),
  })
  assert.equal(withDeck.cabins[0].deckCode, 'DECK-2')
  assert.equal(withDeck.cabins[0].deckName, 'Boong 2')
})

test('T07 & T08: Quote positive fixture returns 3.959.000 ₫; negative missing/null totalAmountVnd throws instead of showing 0 ₫', async () => {
  const cruiseId = fixtures.cases.detail.response.id
  const quote = await requestPublicCruiseQuote({
    cruiseId,
    body: fixtures.cases.quote.request,
    fetchImpl: async (_url, init) => {
      assert.deepEqual(JSON.parse(init.body), fixtures.cases.quote.request)
      return jsonResponse(fixtures.cases.quote.response)
    },
  })
  assert.equal(quote.totalAmountVnd, 3959000)
  assert.equal(formatVnd(quote.totalAmountVnd), '3.959.000 ₫')

  // Missing totalAmountVnd or null MUST throw malformed error (never coerce to 0)
  assert.throws(
    () =>
      decodePublicCruiseQuote(
        { ...fixtures.cases.quote.response, totalAmountVnd: null },
        cruiseId,
        fixtures.cases.quote.request.servicePackageId,
      ),
    err => err instanceof CleanCoreApiError && err.kind === 'malformed',
  )
  assert.throws(
    () =>
      decodePublicCruiseQuote(
        { ...fixtures.cases.quote.response, totalAmountVnd: -100 },
        cruiseId,
        fixtures.cases.quote.request.servicePackageId,
      ),
    err => err instanceof CleanCoreApiError && err.kind === 'malformed',
  )

  // Duplicate cabin ID rejected before network call
  await assert.rejects(
    () =>
      requestPublicCruiseQuote({
        cruiseId,
        body: {
          servicePackageId: fixtures.cases.quote.request.servicePackageId,
          rooms: [
            { cruiseCabinId: fixtures.cases.quote.request.rooms[0].cruiseCabinId, passengerCount: 1 },
            { cruiseCabinId: fixtures.cases.quote.request.rooms[0].cruiseCabinId, passengerCount: 1 },
          ],
        },
        fetchImpl: async () => {
          throw new Error('Should not reach network')
        },
      }),
    err => err instanceof CleanCoreApiError && err.code === 'DUPLICATE_CRUISE_CABIN_ID',
  )
})

test('UX-P04-4: Unknown or missing saleState fails closed with INVALID_SALE_STATE instead of coercing to NOT_OPEN', async () => {
  await assert.rejects(
    () =>
      listPublicCruises({
        fetchImpl: async () =>
          jsonResponse([
            {
              ...fixtures.cases.catalog.response[0],
              saleState: 'UNKNOWN_FUTURE_STATE',
            },
          ]),
      }),
    err => err instanceof CleanCoreApiError && err.code === 'INVALID_SALE_STATE' && err.kind === 'malformed',
  )
})

test('OceVie luxury media resolver maps real VN ports, cabin types & packages to existing local assets', () => {
  const publicDir = new URL('../public', import.meta.url)
  const verifyExists = asset => {
    assert.ok(asset.src.startsWith('/images/'), `Expected /images/ path, got ${asset.src}`)
    const diskPath = new URL(`../public${asset.src}`, import.meta.url)
    assert.equal(existsSync(diskPath), true, `Missing image asset on disk: ${asset.src} (publicDir=${publicDir.pathname})`)
    assert.ok(asset.alt.length > 0)
  }

  const halong = resolveVoyageHeroImage({ originPortCode: 'VNHLG', originPortName: 'Cảng Tuần Châu Hạ Long', title: 'Vịnh Hạ Long 2N1Đ' })
  assert.equal(halong.src, '/images/ports/ha-long-bay.webp')
  verifyExists(halong)

  const lanha = resolveVoyageHeroImage({ originPortCode: 'VNHLG', originPortName: 'Cảng Tuần Châu', title: 'Hạ Long – Cát Bà 3N2Đ' })
  assert.equal(lanha.src, '/images/ports/ha-long-editorial.jpg')
  verifyExists(lanha)

  const danang = resolveVoyageHeroImage({ originPortCode: 'VNDAD', originPortName: 'Cảng Tiên Sa Đà Nẵng' })
  assert.equal(danang.src, '/images/ports/da-nang-panorama.webp')
  verifyExists(danang)

  const nhatrang = resolveVoyageHeroImage({ originPortCode: 'VNNHA', title: 'Nha Trang – Hòn Tằm' })
  assert.equal(nhatrang.src, '/images/ports/coastal-excursion.jpg')
  verifyExists(nhatrang)

  const condao = resolveVoyageHeroImage({ originPortCode: 'VNCDO', title: 'Côn Đảo Bình Minh' })
  assert.equal(condao.src, '/images/ports/con-dao-boutique-yacht.jpg')
  verifyExists(condao)

  const fallback = resolveVoyageHeroImage({ originPortCode: null, title: 'Hải trình đặc biệt' })
  verifyExists(fallback)

  const premiumSuite = resolveCabinTypeImage({ code: 'PREMIUM_SUITE', name: 'Premium suite' })
  assert.equal(premiumSuite.src, '/images/cabins/premium-suite.jpg')
  verifyExists(premiumSuite)

  const suite = resolveCabinTypeImage({ code: 'SUITE', name: 'Suite' })
  assert.equal(suite.src, '/images/cabins/suite.jpg')
  assert.notEqual(premiumSuite.src, suite.src)
  verifyExists(suite)

  const familyTwin = resolveCabinTypeImage({ code: 'FAMILY_TWIN', name: 'Family twin' })
  assert.equal(familyTwin.src, '/images/cabins/family-twin.jpg')
  verifyExists(familyTwin)

  const balcony = resolveCabinTypeImage({ code: 'F1-BALCONY', name: 'Phòng Ban Công' })
  assert.equal(balcony.src, '/images/cabins/balcony.jpg')
  verifyExists(balcony)

  const ocean = resolveCabinTypeImage({ code: 'DELUXE_SEA', name: 'Deluxe Hướng Biển' })
  assert.equal(ocean.src, '/images/cabins/oceanview.jpg')
  verifyExists(ocean)

  const interior = resolveCabinTypeImage({ code: 'STD', name: 'Phòng Tiêu Chuẩn' })
  assert.equal(interior.src, '/images/cabins/interior.jpg')
  verifyExists(interior)

  // Differentiated Suite tiers (live production audit) & South Phu Quoc coastal photo
  const phuQuocSouth = resolveVoyageHeroImage({ title: 'An Thới – Hòn Thơm – Hòn Mây Rút 3 ngày 2 đêm', shipName: 'Sắc Biển' })
  assert.equal(phuQuocSouth.src, '/images/ports/coastal-excursion.jpg')
  verifyExists(phuQuocSouth)

  const horizonSuite = resolveCabinTypeImage({ name: 'Horizon Suite' })
  const signatureSuite = resolveCabinTypeImage({ name: 'Signature Suite' })
  const symphonySuite = resolveCabinTypeImage({ name: 'Symphony Suite' })
  const legacySuite = resolveCabinTypeImage({ name: 'Soul Legacy Suite' })
  assert.equal(new Set([horizonSuite.src, signatureSuite.src, symphonySuite.src, legacySuite.src]).size, 4)
  verifyExists(horizonSuite)
  verifyExists(signatureSuite)
  verifyExists(symphonySuite)
  verifyExists(legacySuite)
  assert.equal(resolveCabinTypeVietnameseDescription({ name: 'Horizon Suite' }), 'Phòng Suite tầm nhìn chân trời biển')
  assert.equal(resolveCabinTypeVietnameseDescription({ name: 'Signature Suite' }), 'Phòng Suite đặc trưng ban công riêng')
  assert.equal(resolveCabinTypeVietnameseDescription({ name: 'Symphony Suite' }), 'Phòng Suite cao cấp không gian rộng')
  assert.equal(resolveCabinTypeVietnameseDescription({ name: 'Soul Legacy Suite' }), 'Phòng Suite thượng hạng toàn cảnh vịnh')

  assert.equal(resolveCabinTypeVietnameseDescription({ name: 'Balcony' }), 'Phòng ban công riêng hướng biển')
  assert.equal(resolveCabinTypeVietnameseDescription({ name: 'Deluxe' }), 'Phòng tiêu chuẩn cao cấp hướng biển')
  assert.equal(resolveCabinTypeVietnameseDescription({ name: 'Family twin' }), 'Phòng gia đình 2 giường đơn')
  assert.equal(resolveCabinTypeVietnameseDescription({ name: 'Suite' }), 'Phòng Suite rộng rãi hướng vịnh')
  assert.equal(resolveCabinTypeVietnameseDescription({ name: 'Premium suite' }), 'Phòng Suite thượng hạng toàn cảnh vịnh')
  assert.equal(resolveCabinTypeVietnameseDescription({ name: 'Phòng Ban Công' }), null)

  const dining = resolvePackageExperienceImage({ code: 'DINNER', name: 'Set ẩm thực duyên hải + Lớp cuốn nem' })
  assert.equal(dining.src, '/images/experiences/dining.jpg')
  verifyExists(dining)

  const excursion = resolvePackageExperienceImage({ code: 'BREAKFAST', name: 'Bữa sáng miền Trung + Tham quan Hòn Tằm' })
  assert.equal(excursion.src, '/images/ports/coastal-excursion.jpg')
  verifyExists(excursion)

  const spa = resolvePackageExperienceImage({ code: 'VIP_SPA', name: 'Gói Trọn Gói Thư Giãn' })
  assert.equal(spa.src, '/images/experiences/spa-wellness.jpg')
  verifyExists(spa)

  const entertain = resolvePackageExperienceImage({ code: 'LUNCH', name: 'Buffet duyên hải + Giao lưu văn hóa' })
  assert.equal(entertain.src, '/images/experiences/entertainment.jpg')
  verifyExists(entertain)

  assert.ok(COMMON_VN_DESTINATION_PORTS.length >= 5)
  assert.equal(FEATURED_VN_DESTINATIONS.length, 4)
  for (const dest of FEATURED_VN_DESTINATIONS) {
    verifyExists(dest.image)
    assert.ok(dest.searchQuery.length > 0)
  }

  // Live audit copy hygiene: strip internal ship model template clause & localize English venue names
  assert.equal(
    sanitizeCustomerFacingCopy('Buổi thiền và thư giãn nhẹ tại khu vực quan sát của mẫu Bhaya Soul.'),
    'Buổi thiền và thư giãn nhẹ tại khu vực quan sát trên tàu.',
  )
  assert.equal(
    localizeVenueSummary('Observation Deck · Terrace Restaurant · Indoor Lounge Bar'),
    'Boong quan sát · Nhà hàng sân hiên · Quầy bar phòng chờ',
  )
})
