import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Field } from '../src/shared/ui/AdminUI.tsx'
import { planReviewActions } from '../src/features/cruises/model/plan-review.ts'
import { saleStateLabel } from '../src/features/cruises/model/sale-state.ts'
import { CruisePreparationOverview } from '../src/features/cruises/components/CruisePreparationOverview.tsx'
import { PlanSnapshot } from '../src/features/cruises/components/PlanSnapshot.tsx'

const view = overrides => ({
  planStatus: 'SUBMITTED', submittedBy: 'maker', allowedActions: ['APPROVE', 'REJECT', 'REQUEST_REVISION'],
  planBlockers: [], readyBlockers: [], ...overrides,
})
const access = (userId, roles, permissions) => ({
  userId, roles, status: 'ready',
  has: permission => permissions.includes(permission),
  canDo: permission => permissions.includes(permission),
})

test('the submitter cannot approve, reject or request revision of their own plan', () => {
  const actor = access('maker', ['OPERATIONS_MANAGER'], ['ITINERARY_APPROVE'])
  assert.deepEqual(planReviewActions(view(), actor), [])
  assert.deepEqual(planReviewActions(view(), { ...actor, userId: 'checker' }), ['approve', 'reject', 'request-revision'])
})

test('plan actions require both the authority and the Backend action', () => {
  assert.deepEqual(planReviewActions(view(), access('checker', ['OPERATIONS_MANAGER'], [])), [])
  assert.deepEqual(planReviewActions(view({ allowedActions: [] }), access('checker', ['OPERATIONS_MANAGER'], ['ITINERARY_APPROVE'])), [])
  assert.deepEqual(planReviewActions(view(), access(null, ['OPERATIONS_MANAGER'], ['ITINERARY_APPROVE'])), [])
})

test('blocking plan content prevents approval while keeping the valid return decisions', () => {
  const actor = access('checker', ['OPERATIONS_MANAGER'], ['ITINERARY_APPROVE'])
  assert.deepEqual(planReviewActions(view({ planBlockers: ['ITINERARY_REQUIRED'] }), actor), ['reject', 'request-revision'])
})

test('commercial readiness needs its own permission and an explicit unblocked action', () => {
  const actor = access('checker', ['OPERATIONS_MANAGER'], ['ITINERARY_APPROVE'])
  const ready = view({ allowedActions: ['SET_READY'] })
  assert.deepEqual(planReviewActions(ready, actor), [])
  assert.deepEqual(planReviewActions(ready, { ...actor, canDo: p => p === 'CRUISE_VALIDATE' }), ['ready'])
  assert.deepEqual(planReviewActions({ ...ready, readyBlockers: ['PLAN_APPROVAL_REQUIRED'] }, { ...actor, canDo: () => true }), [])
})

test('the sale labels distinguish open, stopped, sold out, departed and unavailable data', () => {
  assert.equal(saleStateLabel('OPEN_FOR_SALE'), 'Đang nhận đặt chỗ')
  for (const state of ['DRAFT', 'NOT_YET_OPEN', 'STOPPED', 'SOLD_OUT', 'DEPARTED', 'CANCELLED', null]) {
    assert.notEqual(saleStateLabel(state), saleStateLabel('OPEN_FOR_SALE'), String(state))
  }
  assert.equal(saleStateLabel('UNRECOGNIZED_STATE'), 'Chưa xác định')
})

test('a published cruise with an earlier sale event does not imply it is receiving bookings', () => {
  const props = {
    detail: { cruise: { status: 'PUBLISHED', openedForSaleAt: '2026-01-01T00:00:00Z', departureDatetime: '2026-12-12T03:00:00Z', returnDatetime: '2026-12-13T03:00:00Z' } },
    plan: view({ planStatus: 'APPROVED' }), loading: false, onRetry() {}, saleState: 'SOLD_OUT',
  }
  const html = renderToStaticMarkup(createElement(CruisePreparationOverview, props))
  assert.match(html, /Hết chỗ/)
  assert.doesNotMatch(html, /Đang mở bán|Đang nhận đặt chỗ/)
})

test('field labels target an existing control ID and keep hint and error associations', () => {
  const html = renderToStaticMarkup(createElement(Field, { htmlFor: 'amount', label: 'Ngân sách', hint: 'VND', error: 'Nhập số tiền.' },
    createElement('div', null, createElement('input', { id: 'budget-input', required: true }))))
  assert.match(html, /for="budget-input"/)
  assert.match(html, /aria-describedby="amount-hint amount-error"/)
  assert.match(html, /aria-errormessage="amount-error"/)
  assert.match(html, /aria-invalid="true"/)
})

test('the submitted program is rendered as document tables using the submitted names and values', () => {
  const html = renderToStaticMarkup(createElement(PlanSnapshot, { includePricing: false, snapshot: {
    cruise: { cruise_code: 'CR-SUBMITTED', cruise_name: 'Bản đã gửi' },
    activities: [{ onboard_activity_id: 'activity', activity_name: 'Hoạt động trong bản gửi', capacity: 12, price: 0, currency_code: 'VND' }],
    services: [{ service_id: 'service', service_name: 'Dịch vụ trong bản gửi' }],
    servingWindows: [{ service_schedule_id: 'window', service_id: 'service', location: 'Boong 2', capacity: 0 }],
  } }))
  assert.match(html, /Hoạt động trong bản gửi/)
  assert.match(html, /Dịch vụ trong bản gửi/)
  assert.match(html, /Boong 2/)
  assert.match(html, /<td>0<\/td>/)
  assert.match(html, /<table/)
  assert.doesNotMatch(html, /<details/)
})
