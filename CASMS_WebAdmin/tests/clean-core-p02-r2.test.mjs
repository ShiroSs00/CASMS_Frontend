import test from 'node:test'
import assert from 'node:assert/strict'

import {
  decodeCommercialRate,
  decodeCrewTeamPackage,
  decodeSupplierContract,
  isStrictLocalDate,
  listContractRates,
  parseCommissionPercentInput,
  parseExactVnd,
  percentToCommissionFraction,
} from '../src/features/catalog-clean-core/catalog-api.ts'
import { computeCommissionBreakdownVnd, todayVnLocalDate } from '../src/shared/lib/smart-data-entry.ts'
import { setCleanCoreAccessToken, clearCleanCoreSession } from '../src/shared/api/clean-core-session.ts'

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

// ============================================================
// F01 — Blank Commission Integrity (F01-01 .. F01-12)
// ============================================================

test('F01-01..F01-02: blank and whitespace commission return null/empty error (NEVER coerced to 0)', () => {
  assert.equal(percentToCommissionFraction(''), null)
  assert.equal(percentToCommissionFraction('   '), null)
  assert.equal(percentToCommissionFraction('\t\n'), null)

  const emptyRes = parseCommissionPercentInput('')
  assert.equal(emptyRes.ok, false)
  if (!emptyRes.ok) {
    assert.equal(emptyRes.reason, 'empty')
    assert.equal(emptyRes.message, 'Vui lòng nhập tỷ lệ hoa hồng.')
  }
})

test('F01-03..F01-08: explicit zero, 10%, valid decimals, boundaries 0 & 100, reject negative & >100', () => {
  assert.equal(percentToCommissionFraction('0'), 0)
  assert.equal(percentToCommissionFraction('10'), 0.1)
  assert.equal(percentToCommissionFraction('12.5'), 0.125)
  assert.equal(percentToCommissionFraction('12.3456'), 0.123456)
  assert.equal(percentToCommissionFraction('100'), 1)
  assert.equal(percentToCommissionFraction('-0.01'), null)
  assert.equal(percentToCommissionFraction('-10'), null)
  assert.equal(percentToCommissionFraction('100.0001'), null)
  assert.equal(percentToCommissionFraction('101'), null)
})

test('F01-09..F01-12: reject precision > 4 decimals, scientific notation, garbage; preview & payload match', () => {
  const overPrec = parseCommissionPercentInput('12.34567')
  assert.equal(overPrec.ok, false)
  if (!overPrec.ok) assert.equal(overPrec.reason, 'precision')

  assert.equal(percentToCommissionFraction('1e2'), null)
  assert.equal(percentToCommissionFraction('1E-1'), null)
  assert.equal(percentToCommissionFraction('NaN'), null)
  assert.equal(percentToCommissionFraction('Infinity'), null)
  assert.equal(percentToCommissionFraction('10%'), null)

  // F01-12: 2,000,000 VND @ 10% -> payload 0.1, commission 200,000, payable 1,800,000
  const gross = parseExactVnd('2.000.000')
  const parsed = parseCommissionPercentInput('10')
  assert.equal(gross, 2_000_000)
  assert.equal(parsed.ok, true)
  if (parsed.ok) {
    assert.equal(parsed.fraction, 0.1)
    const bd = computeCommissionBreakdownVnd(gross, parsed.percent)
    assert.equal(bd.companyCommissionVnd, 200_000)
    assert.equal(bd.supplierPayableVnd, 1_800_000)
  }
})

// ============================================================
// F02 — Strict Financial DTO Decoding (F02-01 .. F02-16)
// ============================================================

const VALID_RATE = {
  id: '60000000-0000-4000-8000-000000000001',
  contract_id: '50000000-0000-4000-8000-000000000001',
  offering_id: '21000000-0000-4000-8000-000000000001',
  price_vnd: 1250000,
  commission_rate: 0.125,
  effective_from: '2026-06-01',
  effective_to: '2026-12-31',
  status: 'PROPOSED',
  revision: 0,
}

test('F02-01..F02-15: decodeCommercialRate strictly rejects missing/null/malformed financial fields & accepts explicit 0', () => {
  // Valid explicit revision 0 and explicit price 0
  const okZero = decodeCommercialRate({ ...VALID_RATE, price_vnd: 0, commission_rate: 0, revision: 0 }, VALID_RATE.contract_id)
  assert.equal(okZero.priceVnd, 0)
  assert.equal(okZero.commissionRate, 0)
  assert.equal(okZero.revision, 0)

  // Missing price_vnd / null price_vnd / wrong type / negative / unsafe
  const noPrice = { ...VALID_RATE }
  delete noPrice.price_vnd
  assert.throws(() => decodeCommercialRate(noPrice), err => err.code === 'INVALID_RATE_PRICE')
  assert.throws(() => decodeCommercialRate({ ...VALID_RATE, price_vnd: null }), err => err.code === 'INVALID_RATE_PRICE')
  assert.throws(() => decodeCommercialRate({ ...VALID_RATE, price_vnd: 'abc' }), err => err.code === 'INVALID_RATE_PRICE')
  assert.throws(() => decodeCommercialRate({ ...VALID_RATE, price_vnd: -100 }), err => err.code === 'INVALID_RATE_PRICE')
  assert.throws(() => decodeCommercialRate({ ...VALID_RATE, price_vnd: '9999999999999999999' }), err => err.code === 'INVALID_RATE_PRICE')

  // Missing / invalid commission_rate
  const noComm = { ...VALID_RATE }
  delete noComm.commission_rate
  assert.throws(() => decodeCommercialRate(noComm), err => err.code === 'INVALID_RATE_COMMISSION')
  assert.throws(() => decodeCommercialRate({ ...VALID_RATE, commission_rate: 1.5 }), err => err.code === 'INVALID_RATE_COMMISSION')
  assert.throws(() => decodeCommercialRate({ ...VALID_RATE, commission_rate: -0.1 }), err => err.code === 'INVALID_RATE_COMMISSION')

  // Missing / negative revision
  const noRev = { ...VALID_RATE }
  delete noRev.revision
  assert.throws(() => decodeCommercialRate(noRev), err => err.code === 'INVALID_RATE_REVISION')
  assert.throws(() => decodeCommercialRate({ ...VALID_RATE, revision: -1 }), err => err.code === 'INVALID_RATE_REVISION')

  // ContractId mismatch, missing offeringId, unknown status, invalid date
  assert.throws(
    () => decodeCommercialRate(VALID_RATE, '50000000-0000-4000-8000-000000000999'),
    err => err.code === 'RATE_CONTRACT_MISMATCH',
  )
  assert.throws(() => decodeCommercialRate({ ...VALID_RATE, offering_id: '' }), err => err.code === 'INVALID_RATE_OFFERING_ID')
  assert.throws(() => decodeCommercialRate({ ...VALID_RATE, status: 'UNKNOWN_STATUS' }), err => err.code === 'INVALID_RATE_STATUS')
  assert.throws(() => decodeCommercialRate({ ...VALID_RATE, effective_from: '2026-02-30' }), err => err.code === 'INVALID_RATE_DATES')
  assert.throws(() => decodeCommercialRate({ id: 'x', status: 'PROPOSED' }), err => err.code === 'INVALID_RATE_CONTRACT_ID')
})

test('F02-12/F02-16: listContractRates rejects mismatched contractId; decodeSupplierContract & decodeCrewTeamPackage enforce strict fields while allowing permission-redacted team price', async () => {
  setCleanCoreAccessToken('test-token')
  try {
    await assert.rejects(
      () =>
        listContractRates({
          supplierId: '10000000-0000-4000-8000-000000000001',
          contractId: '50000000-0000-4000-8000-000000000999',
          fetchImpl: async () => jsonResponse({ items: [VALID_RATE], total: 1, page: 0, size: 20 }),
        }),
      err => err.code === 'RATE_CONTRACT_MISMATCH',
    )
  } finally {
    clearCleanCoreSession()
  }

  assert.throws(
    () => decodeSupplierContract({ id: 'c1', status: 'DRAFT' }),
    err => err.code === 'INVALID_CONTRACT_SUPPLIER_ID',
  )

  const redactedTeam = decodeCrewTeamPackage({
    id: '70000000-0000-4000-8000-000000000001',
    supplier_id: '10000000-0000-4000-8000-000000000001',
    contract_id: '50000000-0000-4000-8000-000000000001',
    code: 'TEAM-01',
    name: 'Đội thủy thủ',
    team_type: 'SHIP_CREW',
    headcount: 10,
    price_per_day_vnd: null,
    status: 'APPROVED',
    revision: 0,
  })
  assert.equal(redactedTeam.pricePerDayVnd, null)
  assert.equal(redactedTeam.revision, 0)
})

// ============================================================
// F04 — Calendar Date & ICT Business Time (F04-01 .. F04-12)
// ============================================================

test('F04-03/F04-04/F04-11/F04-12: isStrictLocalDate validates leap/non-leap dates & todayVnLocalDate handles 00:30 and 23:59 VN time', () => {
  assert.equal(isStrictLocalDate('2028-02-29'), true)
  assert.equal(isStrictLocalDate('2026-02-29'), false)
  assert.equal(isStrictLocalDate('2026-02-30'), false)
  assert.equal(isStrictLocalDate('2026-04-31'), false)
  assert.equal(isStrictLocalDate('not-a-date'), false)

  // 2026-12-22 00:30 ICT === 2026-12-21T17:30:00Z
  assert.equal(todayVnLocalDate(new Date('2026-12-21T17:30:00Z')), '2026-12-22')
  // 2026-12-22 23:59 ICT === 2026-12-22T16:59:00Z
  assert.equal(todayVnLocalDate(new Date('2026-12-22T16:59:00Z')), '2026-12-22')
})
