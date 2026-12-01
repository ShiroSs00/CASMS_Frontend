import assert from 'node:assert/strict'
import test from 'node:test'
import { settlementApi, decodeSettlement } from '../src/features/booking/api/settlement-api.ts'
import { setApiAccessToken } from '../src/shared/api/client.ts'
import { setSessionAccess } from '../src/shared/auth/session-access.ts'

const account = { onboardAccountId: 'account-other-id', bookingId: 'booking-id', cruiseId: 'cruise-id', accountStatus: 'ACTIVE', currency: 'VND', settlementStatus: null }
const statement = { settlementId: 'settlement-id', accountId: account.onboardAccountId, baseCurrency: 'VND', totalCharges: '100000.0000', totalRefunds: '0', totalPayments: '25000', outstandingBalance: '75000', refundDue: '0', settlementStatus: 'Pending', accountStatus: 'ACTIVE', startedAt: '2026-11-28T08:00:00Z', completedAt: null, items: [] }
function setup(t) {
  const original = globalThis.fetch
  setApiAccessToken('test-only')
  setSessionAccess({ status: 'ready', userId: 'finance-test', roles: ['FINANCE_OFFICER'], permissions: ['PAYMENT_READ', 'SETTLEMENT_PROCESS'], has: () => true, canDo: () => true })
  t.after(() => { globalThis.fetch = original; setApiAccessToken(null); setSessionAccess({ status: 'anonymous', roles: [], permissions: [], userId: null, has: () => false }) })
}
test('settlement resolves a different onboard account ID before initiation', async t => {
  setup(t); const calls = []
  globalThis.fetch = async (url, options) => { calls.push({ url: String(url), body: options.body && JSON.parse(options.body) }); return Response.json({ success: true, data: String(url).includes('/folio/account') ? account : statement }) }
  const resolved = await settlementApi.account('booking-id')
  await settlementApi.initiate(resolved)
  assert.ok(calls[0].url.includes('bookingId=booking-id'))
  assert.deepEqual(calls[1].body, { accountId: 'account-other-id' })
  assert.ok(!Object.hasOwn(calls[1].body, 'bookingId'))
})
test('account resolution rejects an unrelated booking', async t => {
  setup(t); globalThis.fetch = async () => Response.json({ success: true, data: { ...account, bookingId: 'someone-else' } })
  await assert.rejects(settlementApi.account('booking-id'), /đúng đặt chỗ/)
})
test('missing account differs from forbidden and disconnected account', async t => {
  setup(t)
  globalThis.fetch = async () => Response.json({ success: false }, { status: 404 })
  assert.equal(await settlementApi.account('booking-id'), null)
  globalThis.fetch = async () => Response.json({ success: false }, { status: 403 })
  await assert.rejects(settlementApi.account('booking-id'), error => error.status === 403)
  globalThis.fetch = async () => { throw new TypeError('offline') }
  await assert.rejects(settlementApi.account('booking-id'))
})
test('settlement preserves exact decimal text and rejects missing totals or wrong account', () => {
  const large = { ...statement, totalCharges: '9007199254740993.1250' }
  assert.equal(decodeSettlement(large, account.onboardAccountId).totalCharges, '9007199254740993.1250')
  assert.throws(() => decodeSettlement({ ...statement, totalCharges: undefined }, account.onboardAccountId))
  assert.throws(() => decodeSettlement(statement, 'wrong-account'))
})
