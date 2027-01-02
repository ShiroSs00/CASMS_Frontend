import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  formatVietnameseDate,
  parseVietnameseDateInput,
  parseWallDateTime,
  combineWallDateTime,
} from '../src/shared/lib/journey-time.ts'
import { VietnameseDateField, DateTime24Field } from '../src/shared/components/DateTime24Field.tsx'

test('PUX-03 date parser: empty, valid dd/MM/yyyy, d/M/yyyy, dd-MM-yyyy, ISO, whitespace, and leap years', () => {
  for (const emptyVal of ['', '   ']) {
    const parsed = parseVietnameseDateInput(emptyVal)
    assert.equal(parsed.valid, true)
    assert.equal(parsed.empty, true)
    assert.equal(parsed.iso, '')
  }

  for (const [raw, expectedIso] of [
    ['10/12/2026', '2026-12-10'],
    ['1/2/2027', '2027-02-01'],
    ['10-12-2026', '2026-12-10'],
    ['2026-12-10', '2026-12-10'],
    ['  10/12/2026  ', '2026-12-10'],
    ['  2026-12-10  ', '2026-12-10'],
    ['29/02/2024', '2024-02-29'], // leap year
    ['29/02/2028', '2028-02-29'], // leap year
    ['01/01/1900', '1900-01-01'],
    ['31/12/2100', '2100-12-31'],
  ]) {
    const parsed = parseVietnameseDateInput(raw)
    assert.equal(parsed.valid, true, `expected valid for ${raw}`)
    assert.equal(parsed.empty, false)
    assert.equal(parsed.iso, expectedIso)
    // Idempotency via formatVietnameseDate round-trip
    const formatted = formatVietnameseDate(parsed.iso)
    const reparsed = parseVietnameseDateInput(formatted)
    assert.equal(reparsed.valid, true)
    assert.equal(reparsed.iso, expectedIso)
  }
})

test('PUX-03 date parser: rejects partial inputs, impossible calendar dates, non-leap Feb 29, and out-of-bounds years', () => {
  for (const invalid of [
    '1',
    '11',
    '11/',
    '11/1',
    '11/12/',
    '11/12/20',
    '31/02/2026',
    '29/02/2025',
    '29/02/2026',
    '32/12/2026',
    '15/13/2026',
    '00/12/2026',
    '10/00/2026',
    '10/12/1899',
    '10/12/2101',
    'abc',
  ]) {
    const parsed = parseVietnameseDateInput(invalid)
    assert.equal(parsed.valid, false, `expected invalid for ${invalid}`)
    assert.equal(parsed.empty, false)
    assert.equal(parsed.iso, '')
  }

  assert.equal(formatVietnameseDate('2026-02-31'), '')
  assert.equal(formatVietnameseDate(''), '')
  assert.equal(formatVietnameseDate(null), '')
  assert.equal(formatVietnameseDate(undefined), '')
})

test('PUX-03 DateTime wall-clock helpers preserve PUX-02 seconds across date updates', () => {
  const parsed = parseWallDateTime('2026-12-10T15:00:30')
  assert.deepEqual(parsed, { date: '2026-12-10', time: '15:00', seconds: '30' })
  assert.equal(combineWallDateTime('2026-12-11', '15:00:30'), '2026-12-11T15:00:30')
  assert.equal(combineWallDateTime('2026-12-11', '15:00', '30'), '2026-12-11T15:00:30')
  assert.equal(combineWallDateTime('2026-12-11', '15:00:00'), '2026-12-11T15:00')
})

test('PUX-03 VietnameseDateField & DateTime24Field SSR contract: dd/MM/yyyy display, hidden input, maxLength=20, PUX-02 seconds', () => {
  const dateHtml = renderToStaticMarkup(
    React.createElement(VietnameseDateField, {
      id: 'd1',
      name: 'effectiveFrom',
      label: 'Hiệu lực từ *',
      value: '2026-12-10',
      required: true,
    }),
  )
  assert.match(dateHtml, /type="hidden"[^>]*name="effectiveFrom"[^>]*value="2026-12-10"|type="hidden"[^>]*value="2026-12-10"[^>]*name="effectiveFrom"/)
  assert.match(dateHtml, /id="d1"[^>]*value="10\/12\/2026"/)
  assert.match(dateHtml, /maxLength="20"/)

  const uncontrolledDateHtml = renderToStaticMarkup(
    React.createElement(VietnameseDateField, {
      id: 'd2',
      name: 'startDate',
      defaultValue: '2027-02-01',
    }),
  )
  assert.match(uncontrolledDateHtml, /value="01\/02\/2027"/)
  assert.match(uncontrolledDateHtml, /type="hidden"[^>]*name="startDate"[^>]*value="2027-02-01"|type="hidden"[^>]*value="2027-02-01"[^>]*name="startDate"/)

  const dtHtml = renderToStaticMarkup(
    React.createElement(DateTime24Field, {
      id: 'dt1',
      name: 'departure',
      label: 'Khởi hành *',
      value: '2026-12-10T15:00:30',
      required: true,
    }),
  )
  assert.match(dtHtml, /type="hidden"[^>]*name="departure"[^>]*value="2026-12-10T15:00:30"|type="hidden"[^>]*value="2026-12-10T15:00:30"[^>]*name="departure"/)
  assert.match(dtHtml, /id="dt1-date"[^>]*value="10\/12\/2026"/)
  assert.match(dtHtml, /id="dt1-time"[^>]*value="15:00:30"/)
})
