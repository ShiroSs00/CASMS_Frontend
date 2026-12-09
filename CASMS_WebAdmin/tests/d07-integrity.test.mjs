import test from 'node:test'
import assert from 'node:assert/strict'
import { decodeFolioBalance, decodeFolioTransactions, decodeSettlement, decodeSettlementAccount, settlementApi } from '../src/features/booking/api/settlement-api.ts'
import { checkinApi } from '../src/features/booking/api/checkin-api.ts'
import { ApiError, setApiAccessToken } from '../src/shared/api/index.ts'
import { setSessionAccess } from '../src/shared/auth/index.ts'

const account = { onboardAccountId: 'account-a', bookingId: 'booking-a', cruiseId: 'cruise-a', accountStatus: 'ACTIVE', currency: 'VND', settlementStatus: null }
const statement = { settlementId: 'settlement-a', accountId: 'account-a', baseCurrency: 'VND', totalCharges: '9007199254740993.1234', totalRefunds: '0', totalPayments: '0', outstandingBalance: '9007199254740993.1234', refundDue: '0', settlementStatus: 'Pending', accountStatus: 'ACTIVE', startedAt: '2026-12-09T00:00:00Z', completedAt: null, items: [{ settlementItemId: 'item-a', description: 'Hoàn tác', amount: '12.3400', currency: 'VND', occurredAt: '2026-12-09T00:00:00Z', itemType: 'REVERSAL', sourceTransactionId: 'tx-a', sourcePaymentId: null }] }
test('D07 canonical decimal text and reversal history are preserved exactly', () => {
  const result = decodeSettlement(statement, 'account-a')
  assert.equal(result.outstandingBalance, '9007199254740993.1234')
  assert.equal(result.items[0].sourceTransactionId, 'tx-a')
  assert.equal(result.items[0].itemType, 'REVERSAL')
})
test('D07 rejects wrong account, null money, duplicate items, invalid time and unknown state', () => {
  for (const change of [{ accountId: 'account-b' }, { outstandingBalance: null }, { totalCharges: NaN }, { accountStatus: 'invented' }, { startedAt: 'invalid' }, { items: [statement.items[0], statement.items[0]] }, { items: [null] }]) {
    assert.throws(() => decodeSettlement({ ...statement, ...change }, 'account-a'), ApiError)
  }
})
test('D07 account discovery fails closed on wrong booking, missing cruise/currency or invalid lifecycle', () => {
  assert.deepEqual(decodeSettlementAccount(account, 'booking-a'), account)
  for (const change of [{ bookingId: 'booking-b' }, { cruiseId: null }, { currency: null }, { accountStatus: 'invented' }, { settlementStatus: undefined }]) assert.throws(() => decodeSettlementAccount({ ...account, ...change }, 'booking-a'), ApiError)
})
test('D07 only explicit backend absence is empty; missing passenger/booking/account stays an error', async () => {
  setSessionAccess({ status: 'ready', userId: 'finance', roles: ['FINANCE_OFFICER'], permissions: ['PAYMENT_READ', 'SETTLEMENT_PROCESS', 'CHECKIN_READ'], error: '' })
  setApiAccessToken('fixture-only')
  const original = globalThis.fetch
  let code = 'RESOURCE_NOT_FOUND', message = 'Onboard account not available'
  globalThis.fetch = async () => new Response(JSON.stringify({ success: false, code, message }), { status: 404 })
  try {
    assert.equal(await settlementApi.account('booking-a'), null)
    message = 'Booking not found with id: booking-a'
    await assert.rejects(settlementApi.account('booking-a'), ApiError)
    message = 'FinalSettlement for account not found with id: account-a'
    assert.equal(await settlementApi.current('account-a'), null)
    message = 'OnboardAccount not found with id: account-a'
    await assert.rejects(settlementApi.current('account-a'), ApiError)
    code = 'CHECKIN_RECORD_NOT_FOUND'
    assert.equal(await checkinApi.status('passenger-a'), null)
    code = 'RESOURCE_NOT_FOUND'
    await assert.rejects(checkinApi.status('passenger-a'), ApiError)
    code = undefined
    await assert.rejects(checkinApi.status('passenger-a'), ApiError)
  } finally { globalThis.fetch = original; setApiAccessToken(null) }
})

test('D07 live folio preserves zero, decimal amounts and original/reversal transaction history', () => {
  const balance = { accountId: 'account-a', cruiseId: 'cruise-a', baseCurrency: 'VND', accountStatus: 'ACTIVE', totalCharges: '0', totalRefunds: '0', totalPayments: '0', outstandingBalance: '0' }
  assert.equal(decodeFolioBalance(balance, account).outstandingBalance, '0')
  assert.throws(() => decodeFolioBalance({ ...balance, outstandingBalance: null }, account))
  assert.throws(() => decodeFolioBalance({ ...balance, cruiseId: 'cruise-b' }, account))
  assert.deepEqual(decodeFolioTransactions([], account), [])
  const tx = { transactionId: 'tx-original', accountId: 'account-a', amount: '123.4500', currency: 'VND', transactionType: 'CHARGE', status: 'VOIDED', description: 'Khoản gốc', transactionTimestamp: '2026-12-09T00:00:00Z', originalTransactionId: null }
  const reversal = { ...tx, transactionId: 'tx-reversal', transactionType: 'REVERSAL', status: 'POSTED', originalTransactionId: 'tx-original' }
  assert.deepEqual(decodeFolioTransactions([tx, reversal], account), [tx, reversal])
  assert.throws(() => decodeFolioTransactions([{ ...tx, accountId: 'account-b' }], account))
  assert.throws(() => decodeFolioTransactions([tx, tx], account))
})
