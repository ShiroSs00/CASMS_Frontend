import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import {
  addMinutesToVnDatetimeLocal,
  computeCommissionBreakdownVnd,
  dayHourMinToOffsetMinutes,
  formatDurationHmVi,
  formatRelativeDayClockVi,
  hoursAndMinutesToMinutes,
  minutesToHoursAndMinutes,
  offsetMinutesToDayHourMin,
  PRODUCT_UNIT_SUGGESTIONS,
  suggestBusinessCode,
} from '../src/shared/lib/smart-data-entry.ts'
import { listRegulations } from '../src/features/planning-clean-core/planning-api.ts'
import {
  buildPreservedShoreTermsUpsert,
  getOfferingShoreTerms,
  putOfferingShoreTerms,
} from '../src/features/catalog-clean-core/catalog-api.ts'
import { clearCleanCoreSession, setCleanCoreAccessToken } from '../src/shared/api/clean-core-session.ts'

describe('SC-FE Smart Data Entry helpers', () => {
  it('converts integer minutes <-> hours & minutes cleanly', () => {
    assert.deepEqual(minutesToHoursAndMinutes(0), { hours: 0, minutes: 0 })
    assert.deepEqual(minutesToHoursAndMinutes(150), { hours: 2, minutes: 30 })
    assert.equal(hoursAndMinutesToMinutes(2, 30), 150)
    assert.equal(formatDurationHmVi(150), '2 giờ 30 phút')
    assert.equal(formatDurationHmVi(120), '2 giờ')
    assert.equal(formatDurationHmVi(45), '45 phút')
  })

  it('round-trips relative Day + HH:mm <-> offset minutes without drift', () => {
    const off1 = dayHourMinToOffsetMinutes(1, 0, 0)
    assert.equal(off1, 0)
    assert.deepEqual(offsetMinutesToDayHourMin(off1), { day: 1, hours: 0, minutes: 0 })

    const off2 = dayHourMinToOffsetMinutes(2, 14, 30)
    assert.equal(off2, 1440 + 14 * 60 + 30)
    assert.deepEqual(offsetMinutesToDayHourMin(off2), { day: 2, hours: 14, minutes: 30 })
    assert.equal(formatRelativeDayClockVi(off2), 'Ngày 2 · +14:30')

    const off3 = dayHourMinToOffsetMinutes(3, 0, 0)
    assert.equal(off3, 2880)
    assert.deepEqual(offsetMinutesToDayHourMin(off3), { day: 3, hours: 0, minutes: 0 })
  })

  it('adds minutes to Asia/Ho_Chi_Minh datetime-local safely across midnight and month-end', () => {
    assert.equal(addMinutesToVnDatetimeLocal('2026-07-10T09:00', 150), '2026-07-10T11:30')
    assert.equal(addMinutesToVnDatetimeLocal('2026-07-31T23:00', 120), '2026-08-01T01:00')
    assert.equal(addMinutesToVnDatetimeLocal('invalid', 60), '')
  })

  it('computes decimal-safe BigInt HALF_UP CF-04 commission breakdown (commission + payable === gross)', () => {
    const b1 = computeCommissionBreakdownVnd(1_000_000, 15)
    assert.ok(b1)
    assert.equal(b1.grossPriceVnd, 1_000_000)
    assert.equal(b1.companyCommissionVnd, 150_000)
    assert.equal(b1.supplierPayableVnd, 850_000)
    assert.equal(b1.companyCommissionVnd + b1.supplierPayableVnd, b1.grossPriceVnd)

    // Exact fractional percent with HALF_UP rounding (e.g., 12.55% of 1001 = 125.6255 -> 126)
    const b2 = computeCommissionBreakdownVnd(1001, 12.55)
    assert.ok(b2)
    assert.equal(b2.companyCommissionVnd, 126)
    assert.equal(b2.supplierPayableVnd, 875)
    assert.equal(b2.companyCommissionVnd + b2.supplierPayableVnd, 1001)

    // Out-of-range commission returns null
    assert.equal(computeCommissionBreakdownVnd(1_000_000, 101), null)
    assert.equal(computeCommissionBreakdownVnd(-100, 10), null)
  })

  it('generates clean uppercase diacritic-stripped business code suggestions without timestamps', () => {
    const code = suggestBusinessCode('Hạ Long 3 ngày 2 đêm', 'TPL')
    assert.equal(code, 'TPL-HA-LONG-3-NGAY-2-DEM')
    assert.ok(PRODUCT_UNIT_SUGGESTIONS.includes('Phần'))
    assert.ok(PRODUCT_UNIT_SUGGESTIONS.includes('Suất'))
  })

  it('decodes GET /api/regulations for template version standard regulations', async () => {
    setCleanCoreAccessToken('test-token')
    const fakeFetch = async (input) => {
      const url = typeof input === 'string' ? input : input.url
      assert.ok(url.endsWith('/api/regulations'))
      return new Response(
        JSON.stringify([
          {
            regulationId: 'reg-01',
            code: 'REG-SAFETY-2026',
            version: 1,
            scopeKind: 'STANDARD',
            title: 'Quy định an toàn hàng hải nội địa',
            body: 'Tuân thủ áo phao và kiểm đếm hành khách trước khi rời cảng.',
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    try {
      const items = await listRegulations({ fetchImpl: fakeFetch })
      assert.equal(items.length, 1)
      assert.equal(items[0].code, 'REG-SAFETY-2026')
      assert.equal(items[0].title, 'Quy định an toàn hàng hải nội địa')
    } finally {
      clearCleanCoreSession()
    }
  })

  it('preserves canonical Shore Terms fields across GET -> edit duration -> PUT -> GET readback', async () => {
    setCleanCoreAccessToken('test-token')
    let serverRecord = {
      id: '69000000-0000-4000-8000-000000000001',
      offeringId: '60000000-0000-4000-8000-000000000002',
      durationBasis: 'TOTAL_INCLUSIVE',
      outboundTransferMinutes: null,
      activityDurationMinutes: null,
      returnTransferMinutes: null,
      tourBufferMinutes: 10,
      totalDurationMinutes: 145,
      availabilityWindows: [{ start: '08:00', end: '16:30' }],
      tripSpecificConfirmed: true,
      confirmedCapacity: 24,
      effectiveFrom: '2026-12-01',
      effectiveTo: '2027-12-31',
      sourceReference: 'Xác nhận đối tác 2026',
      confirmedByExternal: 'Đại diện đối tác Hạ Long',
      confirmedAt: '2026-12-05T02:00:00Z',
    }
    const fakeFetch = async (input, init) => {
      const method = init?.method ?? 'GET'
      if (method === 'GET') {
        return new Response(JSON.stringify(serverRecord), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      const body = JSON.parse(String(init?.body ?? '{}'))
      serverRecord = { ...serverRecord, ...body }
      return new Response(JSON.stringify(serverRecord), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }
    try {
      const before = await getOfferingShoreTerms({ offeringId: serverRecord.offeringId, fetchImpl: fakeFetch })
      const payload = buildPreservedShoreTermsUpsert(before, {
        durationBasis: 'TOTAL_INCLUSIVE',
        totalDurationMinutes: 165,
        sourceReference: before.sourceReference,
      })
      assert.deepEqual(payload.availabilityWindows, [{ start: '08:00', end: '16:30' }])
      assert.equal(payload.tripSpecificConfirmed, true)
      assert.equal(payload.confirmedCapacity, 24)
      assert.equal(payload.effectiveFrom, '2026-12-01')
      assert.equal(payload.effectiveTo, '2027-12-31')
      assert.equal(payload.confirmedByExternal, 'Đại diện đối tác Hạ Long')
      assert.equal(payload.confirmedAt, '2026-12-05T02:00:00Z')
      assert.equal(payload.totalDurationMinutes, 165)

      await putOfferingShoreTerms({ offeringId: serverRecord.offeringId, body: payload, fetchImpl: fakeFetch })
      const after = await getOfferingShoreTerms({ offeringId: serverRecord.offeringId, fetchImpl: fakeFetch })
      assert.equal(after.totalDurationMinutes, 165)
      assert.deepEqual(after.availabilityWindows, [{ start: '08:00', end: '16:30' }])
      assert.equal(after.tripSpecificConfirmed, true)
      assert.equal(after.confirmedCapacity, 24)
      assert.equal(after.effectiveFrom, '2026-12-01')
      assert.equal(after.effectiveTo, '2027-12-31')
    } finally {
      clearCleanCoreSession()
    }
  })
})
