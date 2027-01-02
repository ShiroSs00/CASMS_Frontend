import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  SHIP_TIME_ZONE,
  combineWallDateTime,
  formatDateTime24,
  formatTime24,
  formatTime24Display,
  isSameTime24Value,
  isValidTime24,
  normalizeTime24Input,
  parseDirectTime24Input,
  parseWallDateTime,
  wallTimeToInstant,
  zonedInput,
} from '../src/shared/lib/journey-time.ts'
import { Time24Field } from '../src/shared/components/Time24Field.tsx'
import { DateTime24Field } from '../src/shared/components/DateTime24Field.tsx'

test('PUX-02 parser: valid HH:mm, shorthand, zero-second, non-zero-second, and fractional values', () => {
  for (const [input, expected, subMinute] of [
    ['00:00', '00:00', false],
    ['00:01', '00:01', false],
    ['08:00', '08:00', false],
    ['12:30', '12:30', false],
    ['15:00', '15:00', false],
    ['23:59', '23:59', false],
    ['8:05', '08:05', false],
    ['0830', '08:30', false],
    ['00:00:00', '00:00', false],
    ['15:00:00', '15:00', false],
    ['23:59:00', '23:59', false],
    ['15:00:00.000', '15:00', false],
    ['00:00:30', '00:00:30', true],
    ['15:00:30', '15:00:30', true],
    ['23:59:59', '23:59:59', true],
    ['15:00:30.500', '15:00:30.5', true],
    ['15:00:00.250', '15:00:00.25', true],
    ['  08:00:00  ', '08:00', false],
    ['  15:00:30  ', '15:00:30', true],
  ]) {
    const parsed = parseDirectTime24Input(input)
    assert.equal(parsed.valid, true, `expected valid for ${input}`)
    assert.equal(parsed.empty, false)
    assert.equal(parsed.normalized, expected, `normalized mismatch for ${input}`)
    assert.equal(parsed.hasSubMinutePrecision, subMinute, `sub-minute mismatch for ${input}`)
  }
})

test('PUX-02 parser: empty, null, undefined, and invalid inputs including strict 24:00 rejection', () => {
  for (const emptyVal of ['', '   ', null, undefined]) {
    const parsed = parseDirectTime24Input(emptyVal)
    assert.equal(parsed.valid, true)
    assert.equal(parsed.empty, true)
    assert.equal(parsed.normalized, '')
  }

  for (const invalid of [
    '24:00',
    '24:00:00',
    '24:01',
    '25:00',
    '12:60',
    '12:00:60',
    '12:',
    '12:3',
    '1',
    'abc',
    '08:00 AM',
    '-01:00',
  ]) {
    const parsed = parseDirectTime24Input(invalid)
    assert.equal(parsed.valid, false, `expected invalid for ${invalid}`)
    assert.equal(parsed.empty, false)
    assert.equal(parsed.normalized, invalid.trim(), `must not mutate invalid ${invalid}`)
    assert.equal(isValidTime24(invalid), false, `isValidTime24 must reject ${invalid}`)
  }
})

test('PUX-02 normalizer: idempotency, no precision loss, no 24:00 rollover', () => {
  const cases = [
    ['08:00:00', '08:00'],
    ['15:00:00', '15:00'],
    ['15:00:30', '15:00:30'],
    ['15:00:30.500', '15:00:30.5'],
    ['23:59:59', '23:59:59'],
    ['00:00:30', '00:00:30'],
    ['8:05', '08:05'],
    ['0830', '08:30'],
    ['24:00', '24:00'],
    ['24:00:00', '24:00:00'],
    ['invalid', 'invalid'],
    ['', ''],
  ]
  for (const [raw, expected] of cases) {
    const once = normalizeTime24Input(raw)
    assert.equal(once, expected, `normalizeTime24Input(${raw})`)
    assert.equal(normalizeTime24Input(once), once, `idempotency failed for ${raw}`)
  }

  assert.equal(isSameTime24Value('15:00', '15:00:00'), true)
  assert.equal(isSameTime24Value('15:00', '15:00:30'), false)
  assert.equal(isSameTime24Value('15:00:30.5', '15:00:30.500'), true)
  assert.equal(isSameTime24Value('', '   '), true)
  assert.equal(formatTime24Display('15:00:00'), '15:00')
  assert.equal(formatTime24Display('15:00:30'), '15:00:30')
  assert.equal(formatTime24Display('', 'Chưa có giờ'), 'Chưa có giờ')
  assert.equal(formatTime24Display('24:00'), '24:00')
})

test('PUX-02 wall-clock and Asia/Ho_Chi_Minh timezone round-trip', () => {
  const instantMin = wallTimeToInstant('2026-12-20T08:00', SHIP_TIME_ZONE)
  assert.equal(instantMin, '2026-12-20T01:00:00.000Z')
  assert.equal(zonedInput(instantMin, SHIP_TIME_ZONE), '2026-12-20T08:00:00')
  assert.equal(formatTime24(instantMin, SHIP_TIME_ZONE), '08:00')
  assert.equal(formatDateTime24(instantMin, SHIP_TIME_ZONE), '20/12/2026 08:00')

  const instantSec = wallTimeToInstant('2026-12-20T15:00:30', SHIP_TIME_ZONE)
  assert.equal(instantSec, '2026-12-20T08:00:30.000Z')
  const wallReadback = zonedInput(instantSec, SHIP_TIME_ZONE)
  assert.equal(wallReadback, '2026-12-20T15:00:30')
  const parsedWall = parseWallDateTime(wallReadback)
  assert.deepEqual(parsedWall, { date: '2026-12-20', time: '15:00', seconds: '30' })
  assert.equal(combineWallDateTime(parsedWall.date, parsedWall.time, parsedWall.seconds), '2026-12-20T15:00:30')
  assert.equal(combineWallDateTime('2026-12-20', '15:00:30', '30'), '2026-12-20T15:00:30')

  const midnight = wallTimeToInstant('2026-12-20T00:00', SHIP_TIME_ZONE)
  assert.equal(zonedInput(midnight, SHIP_TIME_ZONE), '2026-12-20T00:00:00')
  assert.equal(formatTime24(midnight, SHIP_TIME_ZONE), '00:00')
  const endOfDay = wallTimeToInstant('2026-12-20T23:59:59', SHIP_TIME_ZONE)
  assert.equal(zonedInput(endOfDay, SHIP_TIME_ZONE), '2026-12-20T23:59:59')
})

test('PUX-02 Time24Field & DateTime24Field SSR presentation and precision preservation', () => {
  const zeroSecHtml = renderToStaticMarkup(
    React.createElement(Time24Field, { id: 't1', label: 'Giờ cập cảng', value: '15:00:00' }),
  )
  assert.match(zeroSecHtml, /value="15:00"/)
  assert.doesNotMatch(zeroSecHtml, /value="15:00:00"/)

  const nonZeroSecHtml = renderToStaticMarkup(
    React.createElement(Time24Field, { id: 't2', label: 'Giờ chính xác', value: '15:00:30' }),
  )
  assert.match(nonZeroSecHtml, /value="15:00:30"/)
  assert.match(nonZeroSecHtml, /aria-invalid="false"/)

  const fracSecHtml = renderToStaticMarkup(
    React.createElement(Time24Field, { id: 't3', label: 'Giờ vận hành', value: '15:00:30.500' }),
  )
  assert.match(fracSecHtml, /value="15:00:30\.5"/)
  assert.match(fracSecHtml, /maxLength="18"/)

  const uncontrolledHtml = renderToStaticMarkup(
    React.createElement(Time24Field, { id: 't4', name: 'start', defaultValue: '08:00:00' }),
  )
  assert.match(uncontrolledHtml, /value="08:00"/)

  const disabledHtml = renderToStaticMarkup(
    React.createElement(Time24Field, { id: 't5', label: 'Khóa', value: '09:00:00', disabled: true }),
  )
  assert.match(disabledHtml, /disabled=""/)
  assert.match(disabledHtml, /value="09:00"/)

  const dtZeroHtml = renderToStaticMarkup(
    React.createElement(DateTime24Field, { id: 'dt1', label: 'Khởi hành', value: '2026-12-20T15:00:00' }),
  )
  assert.match(dtZeroHtml, /value="20\/12\/2026"/)
  assert.match(dtZeroHtml, /value="15:00"/)

  const dtSecHtml = renderToStaticMarkup(
    React.createElement(DateTime24Field, { id: 'dt2', label: 'Khởi hành', value: '2026-12-20T15:00:30' }),
  )
  assert.match(dtSecHtml, /value="20\/12\/2026"/)
  assert.match(dtSecHtml, /value="15:00:30"/)
})
