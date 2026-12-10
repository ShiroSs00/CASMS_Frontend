import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Field } from '../src/shared/ui/AdminUI.tsx'
import { Time24Field } from '../src/shared/components/Time24Field.tsx'
import { VietnameseDateField, DateTime24Field } from '../src/shared/components/DateTime24Field.tsx'

test('PUX-04 FieldContext: connects custom Time24Field and VietnameseDateField inside outer Field', () => {
  const html = renderToStaticMarkup(
    React.createElement(
      Field,
      { htmlFor: 'custom-time', label: 'Giờ tùy chỉnh *', hint: 'Nhập giờ 24h', error: 'Giờ chưa hợp lệ' },
      React.createElement(Time24Field, { id: 'custom-time', value: '08:00', error: 'Giờ chưa hợp lệ' }),
    ),
  )
  assert.match(html, /<label[^>]*id="custom-time-label"[^>]*for="custom-time"/)
  assert.match(html, /id="custom-time-hint"/)
  assert.match(html, /id="custom-time-error"/)
  assert.match(html, /id="custom-time"[^>]*aria-describedby="custom-time-hint custom-time-error"/)
  assert.match(html, /id="custom-time"[^>]*aria-errormessage="custom-time-error"/)
  assert.match(html, /id="custom-time"[^>]*aria-required="true"/)
  assert.match(html, /id="custom-time"[^>]*aria-invalid="true"/)
})

test('PUX-04 DateTime24Field: distinct accessible names, hint/error IDs, aria-required, and unique IDs across instances', () => {
  const html = renderToStaticMarkup(
    React.createElement(
      React.Fragment,
      null,
      React.createElement(DateTime24Field, {
        id: 'dep-1',
        label: 'Ngày giờ khởi hành *',
        value: '2026-12-20T08:00:30',
        required: true,
        hint: 'Giờ Việt Nam',
        error: 'Thời điểm khởi hành không hợp lệ.',
      }),
      React.createElement(DateTime24Field, {
        id: 'dep-2',
        label: 'Ngày giờ kết thúc *',
        value: '2026-12-21T16:00',
        required: true,
      }),
    ),
  )

  // Instance 1: outer label, hint, error nodes exist with unique IDs
  assert.match(html, /<label[^>]*id="dep-1-date-label"[^>]*for="dep-1-date"/)
  assert.match(html, /id="dep-1-date-hint"/)
  assert.match(html, /id="dep-1-date-error"/)

  // Instance 1: distinct accessible names without trailing asterisk noise
  assert.match(html, /id="dep-1-date"[^>]*aria-label="Ngày giờ khởi hành — Ngày \(dd\/MM\/yyyy\)"/)
  assert.match(html, /id="dep-1-time"[^>]*aria-label="Ngày giờ khởi hành — Giờ \(24 giờ HH:mm\)"/)

  // Instance 1: both date and time inputs reference hint + error IDs and aria-invalid/required
  assert.match(html, /id="dep-1-date"[^>]*aria-describedby="dep-1-date-hint dep-1-date-error"/)
  assert.match(html, /id="dep-1-date"[^>]*aria-errormessage="dep-1-date-error"/)
  assert.match(html, /id="dep-1-date"[^>]*aria-required="true"/)
  assert.match(html, /id="dep-1-date"[^>]*aria-invalid="true"/)

  assert.match(html, /id="dep-1-time"[^>]*aria-describedby="dep-1-date-hint dep-1-date-error"/)
  assert.match(html, /id="dep-1-time"[^>]*aria-errormessage="dep-1-date-error"/)
  assert.match(html, /id="dep-1-time"[^>]*aria-required="true"/)
  assert.match(html, /id="dep-1-time"[^>]*aria-invalid="true"/)

  // Instance 2: separate unique IDs and valid state
  assert.match(html, /<label[^>]*id="dep-2-date-label"[^>]*for="dep-2-date"/)
  assert.match(html, /id="dep-2-date"[^>]*aria-describedby="dep-2-date-hint"/)
  assert.match(html, /id="dep-2-time"[^>]*aria-describedby="dep-2-date-hint"/)
  assert.match(html, /id="dep-2-date"[^>]*aria-invalid="false"/)
  assert.match(html, /id="dep-2-time"[^>]*aria-invalid="false"/)
})

test('PUX-04 VietnameseDateField calendar grid: roving tabIndex on focused date and aria-disabled on out-of-range dates', () => {
  const html = renderToStaticMarkup(
    React.createElement(VietnameseDateField, {
      id: 'cal-1',
      label: 'Hiệu lực từ *',
      value: '2026-12-15',
      minDate: '2026-12-10',
      maxDate: '2026-12-20',
      required: true,
    }),
  )
  // Exactly one day button has tabindex="0" (the selected/focused date 15/12/2026)
  const tabZeroMatches = html.match(/tabindex="0"/gi) ?? []
  assert.equal(tabZeroMatches.length, 1)
  assert.match(html, /tabindex="0"[^>]*aria-label="15\/12\/2026"/i)
  // Out-of-range date uses aria-disabled="true" rather than native disabled so focus navigation is not trapped
  assert.match(html, /aria-disabled="true"[^>]*aria-label="09\/12\/2026"/)
  assert.match(html, /aria-disabled="true"[^>]*aria-label="21\/12\/2026"/)
})
