import assert from 'node:assert/strict'
import test from 'node:test'
import { describeRouteDays, projectRoute } from '../../src/features/trip-planning/model/route-order.ts'
import { callsAfterTerminal, consecutiveSamePortViolations, departureTimingViolations, linkedTourViolations, routeOrderViolations } from '../../src/features/trip-planning/model/port-rules.ts'

const first = { dayNumber: 1, departurePortId: 'origin', departurePortName: 'Cảng A' }
const call = (clientKey, stopOrder, plannedArrivalTime, extra = {}) => ({
  clientKey, stopOrder, plannedArrivalTime, arrivalDayNumber: 2, portId: clientKey, ...extra,
})

test('display includes the departure without creating a persisted stop', () => {
  const terminal = call('terminal', 1, '19:00', { isDisembarkation: true, portId: 'origin' })
  const late = call('late', 2, '13:00', { timeZoneId: 'Asia/Tokyo' })
  const early = call('early', 3, '09:00', { timeZoneId: 'Asia/Ho_Chi_Minh' })
  const route = projectRoute({ days: [first], stops: [terminal, late, early] })
  assert.deepEqual(route.stops.map(s => [s.clientKey, s.stopOrder]), [['early', 1], ['late', 2], ['terminal', 3]])
  assert.deepEqual(route.rows.map(r => [r.key, r.position]), [['departure', 1], ['early', 2], ['late', 3], ['terminal', 4]])
  assert.deepEqual(projectRoute({ days: [first], stops: [terminal, early] }).rows.map(r => r.position), [1, 2, 3])
})

test('an explicit legacy embarkation counts once, including one-day plans', () => {
  const embarkation = call('origin', 1, '07:00', { arrivalDayNumber: 1, isEmbarkation: true })
  const terminal = call('terminal', 2, '19:00', { arrivalDayNumber: 1, isDisembarkation: true })
  for (const day of [first, { dayNumber: 1 }]) {
    assert.deepEqual(projectRoute({ days: [day], stops: [terminal, embarkation] }).rows.map(r => r.key), ['origin', 'terminal'])
  }
})

test('missing and tied clocks retain deterministic order and keep the terminal last', () => {
  const stops = [call('b', 2, '10:00'), call('a', 2, '10:00'), call('missing', 1, null), call('end', 1, '08:00', { isDisembarkation: true })]
  assert.deepEqual(projectRoute({ days: [first], stops }).stops.map(s => s.clientKey), ['missing', 'a', 'b', 'end'])
})

test('moving an intermediate beyond the terminal leaves the terminal last for validation', () => {
  const terminal = call('end', 2, '10:00', { isDisembarkation: true })
  const intermediate = call('moved', 1, '11:00')
  const route = projectRoute({ days: [first], stops: [terminal, intermediate] })
  assert.deepEqual(route.rows.map(row => row.key), ['departure', 'moved', 'end'])
  assert.deepEqual(route.stops.map(stop => stop.plannedArrivalTime), ['11:00', '10:00'])
})

test('day navigation preserves each call at the same port and recomputes visible positions', () => {
  const days = [first, { dayNumber: 2 }, { dayNumber: 3 }]
  const early = call('early', 2, '09:00', { portName: 'Cảng B', departureDayNumber: 2 })
  const late = call('late', 1, '13:00', { portName: 'Cảng B', departureDayNumber: 3 })
  const end = call('end', 3, '09:00', { isDisembarkation: true, arrivalDayNumber: 3, departureDayNumber: 3 })
  assert.deepEqual(describeRouteDays({ days, stops: [late, early, end] }).map(day => day.points.map(point => point.key)),
    [['departure'], ['early', 'late'], ['end']])
  assert.deepEqual(describeRouteDays({ days, stops: [{ ...late, plannedArrivalTime: '08:00' }, early, end] })[1].points.map(point => point.key),
    ['late', 'early'])
  assert.equal(describeRouteDays({ days, stops: [late, end] })[2].points[0].position, 3)
})

test('terminal ordering compares only compatible clocks and handles crossing midnight', () => {
  const end = call('end', 2, '00:15', { isDisembarkation: true, arrivalDayNumber: 3, timeZoneId: 'Asia/Singapore' })
  const visit = call('visit', 1, '23:00', { departureDayNumber: 3, plannedDepartureTime: '00:30', timeZoneId: 'Asia/Kuala_Lumpur' })
  assert.deepEqual(callsAfterTerminal([visit, end]).map(({ clientKey, field }) => [clientKey, field]),
    [['end', 'plannedArrivalTime'], ['visit', 'plannedDepartureTime']])
  assert.deepEqual(callsAfterTerminal([{ ...visit, timeZoneId: 'Asia/Tokyo' }, end]), [])
  assert.deepEqual(callsAfterTerminal([{ ...visit, departureDayNumber: 2, plannedDepartureTime: '23:55' }, end]), [])
  // Distinct ports require positive transit time; highlight both editable boundaries.
  assert.deepEqual(callsAfterTerminal([{ ...visit, plannedDepartureTime: '00:15' }, end]).map(({ clientKey }) => clientKey), ['end', 'visit'])
})

test('shortening a port visit prevents a linked tour from running beyond the new departure', () => {
  const stop = call('port', 1, '08:00', {
    departureDayNumber: 2, plannedDepartureTime: '14:00', allAboardDayNumber: 2, allAboardTime: '16:00',
  })
  const tour = { clientKey:'tour',kind:'SHORE_EXCURSION',stopClientKey:'port',title:'Tour bờ',
    startDayNumber:2,endDayNumber:2,plannedStartTime:'10:00',plannedEndTime:'15:00' }
  assert.equal(linkedTourViolations(stop, {entries:[tour]})[0].field,'plannedEndTime')
  assert.deepEqual(linkedTourViolations(stop, {entries:[{ ...tour, plannedEndTime:'14:00' }]}), [])
})

test('validates Day 1 departure time against the first stop and consecutive same ports', () => {
  const day1Late = {
    dayNumber: 1,
    departurePortId: 'port-a',
    departurePortName: 'Cảng Hạ Long',
    plannedDepartureTime: '14:00',
    shipTimeZoneId: 'Asia/Ho_Chi_Minh',
  }
  const earlyArrivalStop = call('stop-1', 1, '10:00', {
    arrivalDayNumber: 1,
    departureDayNumber: 1,
    plannedDepartureTime: '12:00',
    portId: 'port-b',
    portName: 'Cảng Hải Phòng',
    timeZoneId: 'Asia/Ho_Chi_Minh',
    isDisembarkation: true,
  })
  assert.equal(routeOrderViolations({ days: [day1Late], stops: [earlyArrivalStop] })[0].code, 'CLIENT_STOP_ORDER_TIME')
  assert.equal(departureTimingViolations({ days: [day1Late], stops: [earlyArrivalStop] })[0].field, 'plannedDepartureTime')

  const equalTimeStop = { ...earlyArrivalStop, plannedArrivalTime: '14:00', plannedDepartureTime: '16:00' }
  assert.equal(routeOrderViolations({ days: [day1Late], stops: [equalTimeStop] })[0].code, 'CLIENT_STOP_ORDER_TIME')
  assert.equal(departureTimingViolations({ days: [day1Late], stops: [equalTimeStop] })[0].code, 'NON_POSITIVE_TRANSIT_TIME')

  const validStop = { ...earlyArrivalStop, plannedArrivalTime: '15:00', plannedDepartureTime: '17:00' }
  assert.deepEqual(routeOrderViolations({ days: [day1Late], stops: [validStop] }), [])
  assert.deepEqual(departureTimingViolations({ days: [day1Late], stops: [validStop] }), [])

  const dupA = call('s1', 1, '15:00', { portId: 'port-b', portName: 'Cảng Hải Phòng' })
  const dupB = call('s2', 2, '18:00', { portId: 'port-b', portName: 'Cảng Hải Phòng', isDisembarkation: true })
  assert.equal(consecutiveSamePortViolations({ stops: [dupA, dupB] })[0].code, 'CONSECUTIVE_SAME_PORT')
})
