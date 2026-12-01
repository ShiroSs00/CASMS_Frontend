import test from 'node:test'
import assert from 'node:assert/strict'
import {
  decodeCancellationCase as decodeAdminCase,
  decodeCancellationHistory as decodeAdminHistory,
  decodeCancellationPage as decodeAdminPage,
} from '../src/shared/cancellation/api.ts'
import {
  decodeCancellationCase as decodeBookingCase,
  decodeCancellationHistory as decodeBookingHistory,
} from '../../CASMS_WebBooking/src/features/booking/api/cancellation-api.ts'

const validCase = {
  caseId: '11111111-1111-1111-1111-111111111111',
  bookingId: '22222222-2222-2222-2222-222222222222',
  scenario: 'CUSTOMER',
  status: 'PENDING_FINANCE',
  reason: 'Thay đổi kế hoạch cá nhân',
  requestedAt: '2026-12-01T10:00:00Z',
  departureAt: '2026-12-10T10:00:00Z',
  revision: 0,
  allowedActions: ['withdraw'],
}

test('E01-T22: valid cancellation case decodes cleanly in WebAdmin and WebBooking', () => {
  const adminDecoded = decodeAdminCase(validCase)
  const bookingDecoded = decodeBookingCase(validCase)
  assert.equal(adminDecoded.caseId, validCase.caseId)
  assert.equal(bookingDecoded.bookingId, validCase.bookingId)
  assert.deepEqual(adminDecoded.allowedActions, ['withdraw'])
  assert.deepEqual(bookingDecoded.allowedActions, ['withdraw'])
})

test('E01-T22: malformed status, scenario, revision, timestamp, or allowedActions rejected', () => {
  for (const decode of [decodeAdminCase, decodeBookingCase]) {
    assert.throws(() => decode({ ...validCase, status: 'UNKNOWN_STATUS' }))
    assert.throws(() => decode({ ...validCase, scenario: 'BAD_SCENARIO' }))
    assert.throws(() => decode({ ...validCase, revision: -1 }))
    assert.throws(() => decode({ ...validCase, requestedAt: 'not-a-date' }))
    assert.throws(() => decode({ ...validCase, allowedActions: ['force_delete'] }))
    assert.throws(() => decode({ ...validCase, caseId: '' }))
  }
})

test('E01-T22: history rejects wrong-booking rows and duplicate caseIds', () => {
  for (const decodeHistory of [decodeAdminHistory, decodeBookingHistory]) {
    assert.throws(() =>
      decodeHistory([validCase], '99999999-9999-9999-9999-999999999999'),
    )
    assert.throws(() =>
      decodeHistory([validCase, validCase], validCase.bookingId),
    )
    const ok = decodeHistory([validCase], validCase.bookingId)
    assert.equal(ok.length, 1)
  }
})

test('E01-T22: WebAdmin queue page rejects malformed pagination and duplicate caseIds', () => {
  assert.throws(() => decodeAdminPage({ content: [validCase], totalElements: -1, totalPages: 1 }))
  assert.throws(() => decodeAdminPage({ content: [validCase, validCase], totalElements: 2, totalPages: 1 }))
  const page = decodeAdminPage({ content: [validCase], totalElements: 1, totalPages: 1 })
  assert.equal(page.content.length, 1)
  assert.equal(page.totalElements, 1)
})
