import assert from 'node:assert/strict'
import { test } from 'node:test'
import { tripView } from '../../src/features/trip-planning/api/mappers'
import { failure } from '../../src/features/trip-planning/api/live'
import { planningSources } from '../../src/features/trip-planning/api/catalogs'
import { ApiError } from '../../src/shared/api'
import { setApiAccessToken } from '../../src/shared/api/client.ts'
import { getSessionAccess, setSessionAccess } from '../../src/shared/auth/session-access.ts'
import { businessErrorMessage } from '../../src/shared/api/business-errors'
import { emptyInfo, infoErrors } from '../../src/features/trip-planning/model/plan'
import { violationTarget } from '../../src/features/trip-planning/model/violation-target'
import {
  departureWindowIncludes,
  departureWindowInputs,
  departureWindowLabel,
  departureWindowValues,
} from '../../src/domain/trip-departure-window'
import { templateDepartureSummary } from '../../src/domain/itinerary-day/roles'

test('departure window round-trips canonical HH:mm and converts legacy offset timestamps', () => {
  const input = { earliestDeparture: '08:00', latestDeparture: '10:30' }
  const wire = departureWindowValues(input)
  assert.deepEqual(wire, { earliestDeparture: '08:00', latestDeparture: '10:30' })
  assert.deepEqual(departureWindowInputs(wire), input)
  assert.equal(departureWindowLabel(wire), '08:00 – 10:30 (giờ Việt Nam)')
  assert.deepEqual(
    departureWindowInputs({ earliestDeparture: '2026-11-17T18:30:00Z', latestDeparture: '2026-11-18T01:30:00Z' }),
    { earliestDeparture: '01:30', latestDeparture: '08:30' },
  )
})

test('bounds are inclusive in ship-local minutes on any date and null pairs allow all', () => {
  const bounds = { earliestDeparture: '08:00', latestDeparture: '10:30' }
  assert.equal(departureWindowIncludes(bounds, '2026-12-01T08:00'), true)
  assert.equal(departureWindowIncludes(bounds, '2026-12-01T10:30'), true)
  assert.equal(departureWindowIncludes(bounds, '2026-12-01T07:59'), false)
  assert.equal(departureWindowIncludes(bounds, '2026-12-01T10:31'), false)
  assert.equal(departureWindowIncludes({ earliestDeparture: '08:30', latestDeparture: '08:30' }, '2026-11-18T08:30'), true)
  assert.equal(departureWindowIncludes({}, '2026-11-18T08:30'), true)
  assert.deepEqual(departureWindowValues(departureWindowInputs({})), {
    earliestDeparture: null, latestDeparture: null,
  })
})

test('invalid, reversed, and incomplete bounds are rejected', () => {
  assert.throws(() => departureWindowInputs({ earliestDeparture: '08:00' }))
  assert.throws(() => departureWindowInputs({ earliestDeparture: '10:30', latestDeparture: '08:00' }))
  assert.throws(() => departureWindowInputs({ earliestDeparture: '25:00', latestDeparture: '26:00' }))
  assert.throws(() => departureWindowValues({ earliestDeparture: 'not-a-time', latestDeparture: '' }))
})

test('Trip forms read BE HH:mm windows and validate clock-order pairs', () => {
  const raw = {
    tripId: 'trip-1', name: 'Trip', revision: 1, durationDays: 3,
    durationGroup: 'LONG', status: 'DRAFT',
    earliestDeparture: '08:00',
    latestDeparture: '10:30',
  }
  const { info } = tripView(raw)
  assert.equal(info.earliestDeparture, '08:00')
  assert.equal(info.latestDeparture, '10:30')
  assert.ok(infoErrors(emptyInfo(), true).earliestDeparture)
  assert.equal(infoErrors(emptyInfo()).earliestDeparture, undefined)
  assert.ok(infoErrors({ ...info, latestDeparture: '' }).latestDeparture)
  assert.ok(infoErrors({ ...info, latestDeparture: '07:59' }).latestDeparture)
  assert.equal(infoErrors({ ...info, earliestDeparture: '08:30', latestDeparture: '10:30' }).latestDeparture, undefined)
})

test('excursion destination error codes map to specific Vietnamese guidance and target fields', () => {
  for (const code of [
    'EXCURSION_DESTINATION_NOT_PLANNED',
    'EXCURSION_DESTINATION_NOT_SERVED',
    'EXCURSION_SOURCE_DESTINATION_MISMATCH',
  ]) {
    const msg = businessErrorMessage(code, 'fallback')
    assert.notEqual(msg, 'fallback')
    const fault = failure(new ApiError('raw', 422, code, {
      clientKey: 'entry-1', field: 'sourceExcursionId', entityType: 'ENTRY',
    }))
    assert.equal(fault.violations[0].message, msg)
  }
  assert.equal(violationTarget({ code: 'EXCURSION_DESTINATION_NOT_PLANNED', severity: 'ERROR', message: '', entityType: 'ENTRY', field: 'destinationId' }).fieldId, 'entry-destination')
})

test('planningSources forwards destinationId for excursions and decodes destinationName and servedDestinationIds', async () => {
  const previousFetch = globalThis.fetch
  const previousAccess = getSessionAccess()
  const requestedUrls = []
  const permissions = ['TRIP_READ']
  setSessionAccess({
    status: 'ready',
    userId: 'crm',
    roles: ['CRUISE_MANAGER'],
    permissions,
    has: permission => permissions.includes(permission),
    canDo: permission => permissions.includes(permission),
    can: () => true,
  })
  setApiAccessToken('fixture-token')
  globalThis.fetch = async (url) => {
    const str = String(url)
    requestedUrls.push(str)
    if (str.includes('/sources/excursions')) {
      return Response.json({
        success: true,
        data: [{
          sourceExcursionId: 'exc-1',
          excursionCode: 'EX-01',
          excursionName: 'Phố cổ Hội An',
          portId: 'port-1',
          portName: 'Cảng Tiên Sa',
          destinationId: 'dest-1',
          destinationName: 'Hội An',
          supplierName: 'VietTravel',
        }],
      })
    }
    return Response.json({
      success: true,
      data: [{
        portId: 'port-1',
        portCode: 'VNDAD',
        portName: 'Cảng Tiên Sa',
        countryCode: 'VN',
        destinationId: 'dest-1',
        servedDestinationIds: ['dest-1', 'dest-2'],
      }],
    })
  }
  try {
    const controller = new AbortController()
    const excursions = await planningSources('excursions', controller.signal, { portId: 'port-1', destinationId: 'dest-1' })
    assert.match(requestedUrls[0], /portId=port-1/)
    assert.match(requestedUrls[0], /destinationId=dest-1/)
    assert.match(excursions[0].label, /Hội An/)
    assert.equal(excursions[0].destinationId, 'dest-1')
    assert.equal(excursions[0].destinationName, 'Hội An')

    const ports = await planningSources('ports', controller.signal, { tripId: 'trip-1' })
    assert.deepEqual(ports[0].servedDestinationIds, ['dest-1', 'dest-2'])
  } finally {
    globalThis.fetch = previousFetch
    setApiAccessToken(null)
    setSessionAccess(previousAccess)
  }
})

test('duplicate visit errors locate the exact stop in the schedule editor', () => {
  const error = failure(new ApiError('duplicate visit', 422, 'DUPLICATE_DESTINATION_VISIT', {
    stopClientKey: 'stop-2', destinationId: 'destination-1', fieldPath: 'stops[1].visits', entityType: 'STOP',
  }))
  assert.equal(error.violations[0].clientKey, 'stop-2')
  assert.equal(error.violations[0].entityType, 'STOP')
  assert.match(error.violations[0].message, /lần ghé cảng/)
})

test('template preview shows departure window instead of Chưa có giờ when exact time is absent', () => {
  assert.equal(
    templateDepartureSummary({ plannedDepartureTime: null }, { earliestDeparture: '07:00', latestDeparture: '10:00' }),
    'Khung khởi hành 07:00 – 10:00 (giờ Việt Nam)',
  )
  assert.equal(
    templateDepartureSummary({ plannedDepartureTime: '08:30:00' }, { earliestDeparture: '07:00', latestDeparture: '10:00' }),
    '08:30 · Giờ Việt Nam',
  )
  assert.equal(
    templateDepartureSummary({ plannedDepartureTime: null }, { earliestDeparture: null, latestDeparture: null }),
    'Chưa có giờ · Giờ Việt Nam',
  )
})
