import assert from 'node:assert/strict'
import test from 'node:test'
import { invalidPackageChoices, packageSelectionState, bookingWindowsNeedAttention } from '../src/features/cruises/model/package-selection-state.ts'
import { showStandaloneHandoff } from '../src/features/cruises/model/handoff-presentation.ts'

const candidate = (eligible = true, priceId = 'current-price') => ({
  product: { offer: { id: 'package-1' } },
  eligiblePriceRevisionId: priceId,
  planEligibility: { eligible, blockers: [] },
})
const selection = offers => ({ cruiseId: 'cruise-1', selectionRevision: 2, selections: [], offers })
const choice = { offerId: 'package-1', priceRevisionId: 'current-price' }

test('no packages offers a handoff explanation rather than asking for an impossible selection', () => {
  const state = packageSelectionState(selection([]), [])
  assert.match(state.title, /Chưa có gói để chọn/)
  assert.match(state.description, /Quản lý dịch vụ/)
  assert.doesNotMatch(state.description, /Đã gửi|Đang chờ/)
})

test('server eligibility and eligible price are both required, independently', () => {
  for (const offer of [candidate(false), candidate(true, null)]) {
    assert.match(packageSelectionState(selection([offer]), []).title, /Chưa có gói đủ điều kiện/)
    assert.deepEqual(invalidPackageChoices(selection([offer]), [choice]), [choice])
  }
  assert.match(packageSelectionState(selection([candidate()]), []).title, /Chọn gói/)
  assert.deepEqual(invalidPackageChoices(selection([candidate()]), [choice]), [])
})

test('a removed package or changed price requires repair even when a selection was saved', () => {
  for (const data of [selection([]), selection([candidate(true, 'new-price')])]) {
    assert.deepEqual(invalidPackageChoices(data, [choice]), [choice])
    assert.match(packageSelectionState(data, [choice]).title, /cần cập nhật/)
  }
  const changed = selection([candidate(true, 'new-price')])
  assert.deepEqual(invalidPackageChoices(changed, [{ ...choice, priceRevisionId: 'new-price' }]), [])
  assert.deepEqual(invalidPackageChoices(changed, []), [])
})

test('window attention follows only relevant backend blockers', () => {
  for (const code of ['BOOKING_WINDOW_REQUIRED', 'GUIDANCE_WINDOW_REQUIRED', 'GUIDANCE_BEFORE_BOOKING_CLOSE']) {
    assert.equal(bookingWindowsNeedAttention([code]), true)
  }
  assert.equal(bookingWindowsNeedAttention(['SALE_TERMS_REQUIRED', 'FARE_PLAN_SELECTION_REQUIRED']), false)
})

test('coordinated preparation has a single start command and never exposes a parallel handoff', () => {
  assert.equal(showStandaloneHandoff(true, true, undefined), false)
  for (const status of ['PENDING', 'IN_PROGRESS', 'RETURNED', 'COMPLETED']) {
    assert.equal(showStandaloneHandoff(true, true, status, 'active-workflow'), false)
  }
})

test('returned standalone work can be corrected while server dispatch permission is still required', () => {
  assert.equal(showStandaloneHandoff(true, true, 'RETURNED', null), true)
  assert.equal(showStandaloneHandoff(false, true, 'RETURNED', null), false)
  assert.equal(showStandaloneHandoff(true, false, undefined), true)
  assert.equal(showStandaloneHandoff(true, false, 'IN_PROGRESS'), false)
})
