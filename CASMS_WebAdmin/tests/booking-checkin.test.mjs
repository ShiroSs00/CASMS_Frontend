import assert from 'node:assert/strict'
import test from 'node:test'
import { checkinApi, checkinFailureMessage, decodeCheckin } from '../src/features/booking/api/checkin-api.ts'
import { ApiError, setApiAccessToken } from '../src/shared/api/client.ts'
import { setSessionAccess } from '../src/shared/auth/session-access.ts'

const record = { bookingPassengerId: 'person-a', checkinStatus: 'Completed', completedAt: '2026-11-28T08:00:00Z', emergencyContactName: 'Liên hệ', emergencyContactPhone: '+84901234567' }
function setup(t) {
  const original = globalThis.fetch
  setApiAccessToken('test-only')
  setSessionAccess({ status: 'ready', userId: 'agent', roles: ['BOOKING_AGENT'], permissions: ['CHECKIN_READ', 'CHECKIN_CREATE', 'CHECKIN_UPDATE'], has: () => true, canDo: () => true })
  t.after(() => { globalThis.fetch = original; setApiAccessToken(null); setSessionAccess({ status: 'anonymous', roles: [], permissions: [], userId: null, has: () => false }) })
}
test('completed check-in is preserved separately from boarding readiness', () => {
  const result = decodeCheckin(record, 'person-a')
  assert.equal(result.checkinStatus, 'Completed')
  assert.equal(result.boardingReadyAt, null)
  assert.equal(result.emergencyContactPhone, '+84901234567')
  assert.ok(!Object.hasOwn(result, 'identityDocumentSnapshot'))
})
test('wrong passenger, unknown state and invalid timestamps reject before rendering', () => {
  assert.throws(() => decodeCheckin(record, 'person-b'))
  assert.throws(() => decodeCheckin({ ...record, checkinStatus: 'Boarded' }, 'person-a'))
  assert.throws(() => decodeCheckin({ ...record, completedAt: 'yesterday' }, 'person-a'))
})
test('blocked check-in points to the actual missing prerequisite and responsible handoff', () => {
  assert.match(checkinFailureMessage(new ApiError('technical', 409, 'PRE_DEPARTURE_PAYMENT_INCOMPLETE')), /bộ phận tài chính/)
  assert.match(checkinFailureMessage(new ApiError('technical', 409, 'CHECKIN_CONTRACT_REQUIRED')), /Hợp đồng/)
  assert.match(checkinFailureMessage(new ApiError('technical', 409, 'CHECKIN_EMERGENCY_CONTACT_REQUIRED')), /liên hệ khẩn cấp/)
  assert.match(checkinFailureMessage(new ApiError('technical', 403)), /phân công/)
})
test('missing check-in differs from forbidden or network failure', async t => {
  setup(t)
  globalThis.fetch = async () => Response.json({ success: false }, { status: 404 })
  assert.equal(await checkinApi.status('person-a'), null)
  globalThis.fetch = async () => Response.json({ success: false }, { status: 403 })
  await assert.rejects(checkinApi.status('person-a'), error => error instanceof ApiError && error.status === 403)
  globalThis.fetch = async () => { throw new TypeError('offline') }
  await assert.rejects(checkinApi.status('person-a'))
})
test('start and complete decode the same passenger without accepting an unrelated success', async t => {
  setup(t); const calls = []
  globalThis.fetch = async (url, options) => { calls.push({ url: String(url), method: options.method }); return Response.json({ success: true, data: { ...record, checkinStatus: String(url).includes('/start') ? 'InProgress' : 'BoardingReady' } }) }
  assert.equal((await checkinApi.start('person-a', ' Liên hệ ', '+84901234567')).checkinStatus, 'InProgress')
  assert.equal((await checkinApi.complete('person-a')).checkinStatus, 'BoardingReady')
  assert.ok(calls[0].url.includes('emergencyContactPhone=%2B84901234567'))
  assert.equal(calls[1].method, 'POST')
  globalThis.fetch = async () => Response.json({ success: true, data: { ...record, bookingPassengerId: 'person-b' } })
  await assert.rejects(checkinApi.complete('person-a'))
})
