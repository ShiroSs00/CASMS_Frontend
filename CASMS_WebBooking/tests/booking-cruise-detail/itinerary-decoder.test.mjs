import '../helpers/booking-loader.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decodePublicItinerary } from '../../src/features/booking/api/public-sale-contract.ts'
import { portRangeDates } from '../../src/features/booking/model/itinerary-time.ts'

test('disembarkation shows dates only as needed in the port timezone', () => {
  const zone = 'Asia/Ho_Chi_Minh'
  assert.deepEqual(portRangeDates('2028-04-26T03:10:00Z', '2028-04-26T03:50:00Z', zone, '2028-04-26'),
    { showStartDate: false, showEndDate: false })
  assert.deepEqual(portRangeDates('2028-04-26T17:10:00Z', '2028-04-26T17:50:00Z', zone, '2028-04-26'),
    { showStartDate: true, showEndDate: false })
  assert.deepEqual(portRangeDates('2028-04-26T16:50:00Z', '2028-04-26T17:10:00Z', zone, '2028-04-26'),
    { showStartDate: true, showEndDate: true })
})

const cruiseId = '10000000-0000-4000-8000-000000000001'

function createRawItinerary(portCalls) {
  return {
    cruiseId,
    departureDatetime: '2026-12-01T08:00:00Z',
    returnDatetime: '2026-12-05T18:00:00Z',
    durationDays: 5,
    durationNights: 4,
    days: [
      {
        dayNumber: 1,
        date: '2026-12-01',
        shipTimeZoneId: 'Asia/Ho_Chi_Minh',
        portCalls,
      },
    ],
  }
}

test('decodePublicItinerary preserves explicit isEmbarkation and isDisembarkation flags', () => {
  const raw = createRawItinerary([
    {
      sequence: 1,
      portName: 'Ha Long',
      countryCode: 'VN',
      portTimeZoneId: 'Asia/Ho_Chi_Minh',
      arrival: '2026-12-01T08:00:00Z',
      departure: '2026-12-01T12:00:00Z',
      isEmbarkation: true,
      isDisembarkation: false,
      destinationVisits: [],
    },
    {
      sequence: 2,
      portName: 'Da Nang',
      countryCode: 'VN',
      portTimeZoneId: 'Asia/Ho_Chi_Minh',
      arrival: '2026-12-01T14:00:00Z',
      departure: '2026-12-01T18:00:00Z',
      isEmbarkation: false,
      isDisembarkation: true,
      destinationVisits: [],
    },
  ])

  const decoded = decodePublicItinerary(raw, cruiseId)
  const ports = decoded.days[0].portCalls

  assert.equal(ports[0].isEmbarkation, true, 'isEmbarkation=true should be preserved')
  assert.equal(ports[0].isDisembarkation, false, 'isDisembarkation=false should be preserved')
  assert.equal(ports[1].isEmbarkation, false, 'isEmbarkation=false should be preserved')
  assert.equal(ports[1].isDisembarkation, true, 'isDisembarkation=true should be preserved')
})

test('decodePublicItinerary falls back safely when embarkation/disembarkation fields are missing', () => {
  const raw = createRawItinerary([
    {
      sequence: 1,
      portName: 'Ha Long',
      countryCode: 'VN',
      portTimeZoneId: 'Asia/Ho_Chi_Minh',
      arrival: '2026-12-01T08:00:00Z',
      departure: '2026-12-01T12:00:00Z',
      destinationVisits: [],
    },
    {
      sequence: 2,
      portName: 'Da Nang',
      countryCode: 'VN',
      portTimeZoneId: 'Asia/Ho_Chi_Minh',
      arrival: '2026-12-01T14:00:00Z',
      departure: '2026-12-01T18:00:00Z',
      destinationVisits: [],
    },
  ])

  const decoded = decodePublicItinerary(raw, cruiseId)
  const ports = decoded.days[0].portCalls

  assert.equal(ports[0].isEmbarkation, false, 'the first listed call can be a regular stop')
  assert.equal(ports[0].isDisembarkation, false, 'missing isDisembarkation falls back to false')
  assert.equal(ports[1].isEmbarkation, false)
  assert.equal(ports[1].isDisembarkation, false, 'missing isDisembarkation for seq 2 falls back to false')
})

test('decodePublicItinerary falls back safely when embarkation/disembarkation fields have invalid types', () => {
  const raw = createRawItinerary([
    {
      sequence: 1,
      portName: 'Ha Long',
      countryCode: 'VN',
      portTimeZoneId: 'Asia/Ho_Chi_Minh',
      arrival: '2026-12-01T08:00:00Z',
      departure: '2026-12-01T12:00:00Z',
      isEmbarkation: 'invalid-string',
      isDisembarkation: 12345,
      destinationVisits: [],
    },
    {
      sequence: 2,
      portName: 'Da Nang',
      countryCode: 'VN',
      portTimeZoneId: 'Asia/Ho_Chi_Minh',
      arrival: '2026-12-01T14:00:00Z',
      departure: '2026-12-01T18:00:00Z',
      isEmbarkation: null,
      isDisembarkation: { not: 'a boolean' },
      destinationVisits: [],
    },
  ])

  const decoded = decodePublicItinerary(raw, cruiseId)
  const ports = decoded.days[0].portCalls

  assert.equal(ports[0].isEmbarkation, false, 'an invalid flag cannot identify the departure')
  assert.equal(ports[0].isDisembarkation, false, 'non-boolean isDisembarkation safely falls back to false')
  assert.equal(ports[1].isEmbarkation, false)
  assert.equal(ports[1].isDisembarkation, false, 'object isDisembarkation safely falls back to false')
})

test('decodePublicItinerary decodes legacy itinerary fixture cleanly without regressions', () => {
  const legacyFixture = {
    cruiseId,
    departureDatetime: '2099-05-31T15:30:00Z',
    returnDatetime: '2099-06-02T12:00:00Z',
    durationDays: 3,
    durationNights: 2,
    days: [
      {
        dayNumber: 1,
        date: '2099-06-01',
        shipTimeZoneId: 'Asia/Ho_Chi_Minh',
        portCalls: [
          {
            sequence: 1,
            portName: 'Singapore',
            countryCode: 'SG',
            portTimeZoneId: 'Asia/Singapore',
            arrival: '2099-05-31T15:30:00Z',
            departure: '2099-06-01T03:00:00Z',
            destinationVisits: [{ sequence: 1, destinationName: 'Marina Bay' }],
          },
        ],
      },
      {
        dayNumber: 2,
        date: '2099-06-02',
        shipTimeZoneId: 'Asia/Ho_Chi_Minh',
        portCalls: [],
      },
    ],
  }

  const decoded = decodePublicItinerary(legacyFixture, cruiseId)
  assert.equal(decoded.cruiseId, cruiseId)
  assert.equal(decoded.days.length, 2)
  assert.equal(decoded.days[0].portCalls[0].isEmbarkation, false)
  assert.equal(decoded.days[0].portCalls[0].isDisembarkation, false)
  assert.equal(decoded.days[1].portCalls.length, 0)
})

test('decodePublicItinerary keeps the departure port when day one has no calls', () => {
  const raw = { ...createRawItinerary([]), departurePortName: 'Cảng Hạ Long' }
  const decoded = decodePublicItinerary(raw, cruiseId)
  assert.equal(decoded.departurePortName, 'Cảng Hạ Long')
  assert.equal(decoded.departureDatetime, raw.departureDatetime)
  assert.deepEqual(decoded.days[0].portCalls, [])
})

test('decodePublicItinerary fails closed on invalid inputs', () => {
  // Wrong cruise ID
  assert.throws(
    () => decodePublicItinerary(createRawItinerary([]), 'mismatch-id'),
    error => error.status === 502,
  )

  // Invalid ship timezone
  const badTz = createRawItinerary([])
  badTz.days[0].shipTimeZoneId = 'America/New_York'
  assert.throws(
    () => decodePublicItinerary(badTz, cruiseId),
    error => error.status === 502,
  )
})
