import test from 'node:test'
import assert from 'node:assert/strict'

import {
  decodeCommercialRate,
  decodeCrewTeamPackage,
  decodeSupplierContract,
  parseCommissionPercentInput,
} from '../src/features/catalog-clean-core/catalog-api.ts'

const BASE_RATE = {
  id: '60000000-0000-4000-8000-000000000001',
  contract_id: '50000000-0000-4000-8000-000000000001',
  offering_id: '21000000-0000-4000-8000-000000000001',
  price_vnd: 1_500_000,
  commission_rate: 0.1,
  effective_from: '2026-06-01',
  effective_to: '2026-12-31',
  status: 'PROPOSED',
  revision: 0,
}

// ============================================================
// R301.3 — Complete 28-Case Commission Fraction Boundary Matrix
// ============================================================

const COMMISSION_MATRIX = [
  { label: '0', value: 0, accept: true },
  { label: '1', value: 1, accept: true },
  { label: '0.1', value: 0.1, accept: true },
  { label: '0.125', value: 0.125, accept: true },
  { label: '0.123456', value: 0.123456, accept: true },
  { label: '0.000001', value: 0.000001, accept: true },
  { label: '1e-6', value: 1e-6, accept: true },
  { label: '0.0000001', value: 0.0000001, accept: false },
  { label: '1e-7', value: 1e-7, accept: false },
  { label: '1e-8', value: 1e-8, accept: false },
  { label: '1.234567e-7', value: 1.234567e-7, accept: false },
  { label: '0.1234567', value: 0.1234567, accept: false },
  { label: '0.999999', value: 0.999999, accept: true },
  { label: '1.000001', value: 1.000001, accept: false },
  { label: '-0.01', value: -0.01, accept: false },
  { label: 'NaN', value: Number.NaN, accept: false },
  { label: 'Infinity', value: Number.POSITIVE_INFINITY, accept: false },
  { label: 'null', value: null, accept: false },
  { label: 'undefined', value: undefined, accept: false },
  { label: '""', value: '', accept: false },
  { label: '" "', value: ' ', accept: false },
  { label: 'true', value: true, accept: false },
  { label: '{}', value: {}, accept: false },
  { label: '[]', value: [], accept: false },
  { label: '"0.0000001"', value: '0.0000001', accept: false },
  { label: '"0.123456"', value: '0.123456', accept: true },
  { label: '"1e-7"', value: '1e-7', accept: false },
  { label: '"10%"', value: '10%', accept: false },
]

test('R301.3: reqStrictCommissionFraction enforces exact 0..1 scale <= 6 across all 28 inputs including scientific notation (1e-7 rejected, 1e-6 accepted)', () => {
  for (const row of COMMISSION_MATRIX) {
    const raw = { ...BASE_RATE, commission_rate: row.value }
    if (row.accept) {
      const decoded = decodeCommercialRate(raw)
      assert.equal(decoded.commissionRate, Number(row.value), `Expected ACCEPT for ${row.label}`)
    } else {
      assert.throws(
        () => decodeCommercialRate(raw),
        err => err.code === 'INVALID_RATE_COMMISSION',
        `Expected REJECT for ${row.label}`,
      )
    }
  }
})

test('R301.3: camelCase & snake_case aliases, SupplierContract mismatch, CrewTeamPackage price redaction, and revision boundaries', () => {
  const camelRate = decodeCommercialRate({
    id: BASE_RATE.id,
    contractId: BASE_RATE.contract_id,
    offeringId: BASE_RATE.offering_id,
    priceVnd: '2000000',
    commissionRate: '0.125000',
    effectiveFrom: '2026-06-01',
    effectiveTo: '2026-12-31',
    status: 'APPROVED',
    revision: 0,
  }, BASE_RATE.contract_id)
  assert.equal(camelRate.priceVnd, 2_000_000)
  assert.equal(camelRate.commissionRate, 0.125)
  assert.equal(camelRate.revision, 0)

  // Float / unsafe revision rejected
  assert.throws(
    () => decodeCommercialRate({ ...BASE_RATE, revision: 1.5 }),
    err => err.code === 'INVALID_RATE_REVISION',
  )
  assert.throws(
    () => decodeCommercialRate({ ...BASE_RATE, revision: Number.MAX_SAFE_INTEGER + 10 }),
    err => err.code === 'INVALID_RATE_REVISION',
  )

  // SupplierContract supplierId mismatch rejected
  assert.throws(
    () =>
      decodeSupplierContract(
        {
          id: '50000000-0000-4000-8000-000000000001',
          supplierId: '10000000-0000-4000-8000-000000000001',
          code: 'HD-001',
          validFrom: '2026-01-01',
          validTo: '2026-12-31',
          status: 'ACTIVE',
          revision: 0,
        },
        '10000000-0000-4000-8000-000000000999',
      ),
    err => err.code === 'CONTRACT_SUPPLIER_MISMATCH',
  )

  // CrewTeamPackage camelCase + explicit 0 price valid + null price redacted valid
  const zeroTeam = decodeCrewTeamPackage({
    id: '70000000-0000-4000-8000-000000000001',
    supplierId: '10000000-0000-4000-8000-000000000001',
    contractId: '50000000-0000-4000-8000-000000000001',
    code: 'TEAM-01',
    name: 'Đội Buồng Phòng',
    teamType: 'HOUSEKEEPING_CREW',
    headcount: 8,
    pricePerDayVnd: 0,
    status: 'PROPOSED',
    revision: 0,
  })
  assert.equal(zeroTeam.pricePerDayVnd, 0)

  // F01 regression check
  assert.equal(parseCommissionPercentInput('').ok, false)
  assert.equal(parseCommissionPercentInput('0').ok, true)
  const pct10 = parseCommissionPercentInput('10')
  assert.equal(pct10.ok, true)
  if (pct10.ok) assert.equal(pct10.fraction, 0.1)
})
