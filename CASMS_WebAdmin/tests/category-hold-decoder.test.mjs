import test from 'node:test'
import assert from 'node:assert/strict'
import { decodeCruisePackageBookingFields as decodeAdmin } from '../src/domain/cruise-package/purchase-contract.ts'
import { decodeCruisePackageBookingFields as decodeBooking } from '../../CASMS_WebBooking/src/domain/cruise-package/purchase-contract.ts'
import { departureWindowTemplateViolations } from '../src/features/trip-planning/model/port-rules.ts'

const IDS = {
  bookingId: '11111111-1111-4111-8111-111111111111',
  passengerId: '22222222-2222-4222-8222-222222222222',
  offerId: '33333333-3333-4333-8333-333333333333',
  templateVersionId: '44444444-4444-4444-8444-444444444444',
  priceRevisionId: '55555555-5555-4555-8555-555555555555',
  shipId: '66666666-6666-4666-8666-666666666666',
  cabinId: '77777777-7777-4777-8777-777777777777',
}

function sampleRow({ cabinId = null, withPurchased = false, participationStatus = 'Active' } = {}) {
  const selectedFare = {
    logicalCategoryId: null,
    cabinMappingId: null,
    physicalCabinIds: [],
    offerId: IDS.offerId,
    templateVersionId: IDS.templateVersionId,
    priceRevisionId: IDS.priceRevisionId,
    shipId: IDS.shipId,
    logicalCategory: 'Suite',
    cabinType: 'SUITE',
    amount: '9500000',
    currencyCode: 'VND',
    templateName: 'Gói Suite',
    templateDescription: null,
    templateVersionNumber: 1,
    priceRevisionNumber: 1,
    commercialRevision: 1,
    benefits: [],
  }
  return {
    cabinId,
    cabinSelectionMode: 'CATEGORY_HOLD',
    cabinGroupKey: 'grp-suite-1',
    farePackageOfferId: IDS.offerId,
    fareCabinCategory: 'SUITE',
    canSelectFareCabin: false,
    participationStatus,
    selectedFare,
    purchasedFare: withPurchased
      ? {
          fare: {
            bookingPassengerId: IDS.passengerId,
            bookingId: IDS.bookingId,
            offerId: IDS.offerId,
            templateVersionId: IDS.templateVersionId,
            priceRevisionId: IDS.priceRevisionId,
            shipId: IDS.shipId,
            logicalCategory: 'Suite',
            cabinType: 'SUITE',
            amount: '9500000',
            currencyCode: 'VND',
            priceUnit: 'PERSON',
            templateName: 'Gói Suite',
            purchasedAt: '2026-12-01T09:00:00Z',
          },
          benefits: [],
        }
      : null,
  }
}

for (const [label, decode] of [['WebAdmin', decodeAdmin], ['WebBooking', decodeBooking]]) {
  test(`${label}: CATEGORY_HOLD Pending without cabinId decodes cleanly`, () => {
    const out = decode(sampleRow({ cabinId: null }), IDS.passengerId, IDS.bookingId, 'Pending')
    assert.equal(out.cabinSelectionMode, 'CATEGORY_HOLD')
    assert.equal(out.cabinGroupKey, 'grp-suite-1')
  })

  test(`${label}: CATEGORY_HOLD Pending with non-null cabinId is rejected`, () => {
    assert.throws(() => decode(sampleRow({ cabinId: IDS.cabinId }), IDS.passengerId, IDS.bookingId, 'Pending'))
  })

  test(`${label}: CATEGORY_HOLD Confirmed without cabinId (pre-allocation) decodes cleanly`, () => {
    const out = decode(sampleRow({ cabinId: null, withPurchased: true }), IDS.passengerId, IDS.bookingId, 'Confirmed')
    assert.equal(out.cabinSelectionMode, 'CATEGORY_HOLD')
    assert.ok(out.purchasedFare)
  })

  test(`${label}: CATEGORY_HOLD Confirmed WITH allocated physical cabinId (BK-04) decodes cleanly`, () => {
    const out = decode(sampleRow({ cabinId: IDS.cabinId, withPurchased: true }), IDS.passengerId, IDS.bookingId, 'Confirmed')
    assert.equal(out.cabinSelectionMode, 'CATEGORY_HOLD')
    assert.ok(out.purchasedFare)
  })

  test(`${label}: CATEGORY_HOLD Cancelled without cabinId decodes cleanly`, () => {
    const out = decode(sampleRow({ cabinId: null, participationStatus: 'Cancelled' }), IDS.passengerId, IDS.bookingId, 'Cancelled')
    assert.equal(out.cabinSelectionMode, 'CATEGORY_HOLD')
  })
}

test('TR-1005 intermediate port shore excursion: cutoff 17:00 allows max 16:00, 16:50 exceeds 50m', () => {
  const content = {
    days: [
      { dayNumber: 1, dayType: 'PORT_DAY', plannedDepartureTime: '08:00', shipTimeZoneId: 'Asia/Ho_Chi_Minh', title: 'Ngày 1', description: '' },
      { dayNumber: 2, dayType: 'PORT_DAY', shipTimeZoneId: 'Asia/Ho_Chi_Minh', title: 'Ngày 2', description: '' },
    ],
    stops: [
      {
        clientKey: 'mid-stop', portId: 'p1', portName: 'Cảng trung gian', stopOrder: 1,
        arrivalDayNumber: 1, plannedArrivalTime: '10:00',
        departureDayNumber: 1, plannedDepartureTime: '18:00',
        allAboardDayNumber: 1, allAboardTime: '17:00',
        callType: 'NORMAL', arrivalMethod: 'BERTH', isEmbarkation: false, isDisembarkation: false,
        timeZoneId: 'Asia/Ho_Chi_Minh', visits: [],
      },
      {
        clientKey: 'end-stop', portId: 'p2', portName: 'Cảng cuối', stopOrder: 2,
        arrivalDayNumber: 2, plannedArrivalTime: '08:00',
        departureDayNumber: 2, plannedDepartureTime: '16:00',
        callType: 'NORMAL', arrivalMethod: 'BERTH', isEmbarkation: false, isDisembarkation: true,
        timeZoneId: 'Asia/Ho_Chi_Minh', visits: [],
      },
    ],
    entries: [
      {
        clientKey: 'ex-1', kind: 'SHORE_EXCURSION', stopClientKey: 'mid-stop', title: 'Tour TR-1005',
        startDayNumber: 1, plannedStartTime: '14:00', endDayNumber: 1, plannedEndTime: '16:50',
      },
    ],
  }
  const issues = departureWindowTemplateViolations(content, '08:00', '10:00')
  assert.ok(issues.some(i => i.code === 'ACTIVITY_TIME_WINDOW_TOO_SHORT' && i.message.includes('16:00') && i.message.includes('50 phút')))
})

test('Latest departure window rollover into a new calendar day is flagged', () => {
  const content = {
    days: [
      { dayNumber: 1, dayType: 'PORT_DAY', plannedDepartureTime: '08:00', shipTimeZoneId: 'Asia/Ho_Chi_Minh', title: 'Ngày 1', description: '' },
      { dayNumber: 2, dayType: 'PORT_DAY', shipTimeZoneId: 'Asia/Ho_Chi_Minh', title: 'Ngày 2', description: '' },
    ],
    stops: [
      {
        clientKey: 'end-stop', portId: 'p2', portName: 'Cảng cuối', stopOrder: 1,
        arrivalDayNumber: 2, plannedArrivalTime: '18:00',
        departureDayNumber: 2, plannedDepartureTime: '22:30',
        callType: 'NORMAL', arrivalMethod: 'BERTH', isEmbarkation: false, isDisembarkation: true,
        timeZoneId: 'Asia/Ho_Chi_Minh', visits: [],
      },
    ],
    entries: [],
  }
  // Shift = 11:00 - 08:00 = 3h -> 22:30 + 3h = 01:30 next day -> rollover!
  const issues = departureWindowTemplateViolations(content, '08:00', '11:00')
  assert.ok(issues.some(i => i.code === 'LATEST_DEPARTURE_DAY_ROLLOVER'))
})
