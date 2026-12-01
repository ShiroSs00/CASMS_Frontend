import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Routes, Route } from 'react-router'
import { AdminStaffFunctionPage } from '../src/app/pages/AdminStaffFunctionPage.tsx'
import { setSessionAccess } from '../src/shared/auth/session-access.ts'

test('Booking Agent without manifest rights can enter existing scoped check-in lookup', t => {
  setSessionAccess({ status: 'ready', userId: 'agent', roles: ['BOOKING_AGENT'], permissions: ['BOOKING_READ', 'CHECKIN_READ', 'CHECKIN_CREATE', 'CHECKIN_UPDATE'], error: '' })
  t.after(() => setSessionAccess({ status: 'anonymous', userId: null, roles: [], permissions: [], error: '' }))
  const html = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/admin/staff/checkin'] },
    createElement(Routes, null, createElement(Route, { path: '/admin/staff/:area', element: createElement(AdminStaffFunctionPage) }))))
  assert.ok(html.includes('desk-reference'))
  assert.ok(html.includes('desk-email'))
  assert.match(html, /<h1[^>]*>Check-in<\/h1>/)
  assert.ok(!html.includes('Chưa có quyền xem danh sách hành khách'))
})
