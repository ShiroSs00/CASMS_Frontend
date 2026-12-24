import test from 'node:test'
import assert from 'node:assert/strict'
import {
  deriveStudioReadinessPresentation,
  formatAffectedEntityTypeVi,
  formatImpactKindVi,
  formatItineraryRouteSummary,
  formatVietnamDateTimeConfirmation,
  verifyCommittedItineraryMatchesSnapshot,
} from '../src/features/planning-clean-core/planning-integrity.ts'

function makeReadiness(overrides = {}) {
  return {
    cruiseId: 'cruise-1',
    planningReady: true,
    approvalReady: true,
    transactionReady: false,
    saleOpen: false,
    saleControl: 'NOT_OPEN',
    saleState: 'NOT_OPEN',
    blockers: [],
    issues: [],
    checks: [],
    ...overrides,
  }
}

test('U401/U402 RD01: loading state never claims ready', () => {
  const res = deriveStudioReadinessPresentation({ readiness: null, loading: true, error: null })
  assert.equal(res.state, 'loading')
  assert.equal(res.blockerCount, 0)
  assert.match(res.shortLabel, /Đang kiểm tra/)
})

test('U401/U402 RD02: error state maps to unavailable and never ready', () => {
  const res = deriveStudioReadinessPresentation({ readiness: null, loading: false, error: 'HTTP 500' })
  assert.equal(res.state, 'unavailable')
  assert.equal(res.shortLabel, 'Chưa xác định')
})

test('U401/U402 RD03: null readiness without loading or error maps to unavailable', () => {
  const res = deriveStudioReadinessPresentation({ readiness: null, loading: false, error: null })
  assert.equal(res.state, 'unavailable')
  assert.equal(res.shortLabel, 'Chưa xác định')
})

test('U401/U402 RD04: planningReady=false with blocker reports needs-attention and exact count', () => {
  const res = deriveStudioReadinessPresentation({
    readiness: makeReadiness({
      planningReady: false,
      approvalReady: false,
      blockers: ['Chưa thiết lập giá cho hạng phòng Suite Ban Công.'],
    }),
    loading: false,
    error: null,
  })
  assert.equal(res.state, 'needs-attention')
  assert.equal(res.blockerCount, 1)
  assert.equal(res.shortLabel, '1 điểm chặn')
})

test('U401/U402 RD05: fail-closed when planningReady=false and both lists are empty', () => {
  const res = deriveStudioReadinessPresentation({
    readiness: makeReadiness({ planningReady: false, approvalReady: false, blockers: [], issues: [] }),
    loading: false,
    error: null,
  })
  assert.equal(res.state, 'needs-attention')
  assert.equal(res.blockerCount, 0)
  assert.equal(res.shortLabel, 'Cần kiểm tra điều kiện')
})

test('U401/U402 RD06 (V13 bug fix): issues has BLOCKER while blockers[] is empty -> detects blocker & inconsistent if planningReady=true', () => {
  const resNeedsAttention = deriveStudioReadinessPresentation({
    readiness: makeReadiness({
      planningReady: false,
      approvalReady: false,
      blockers: [],
      issues: [{ code: 'CABIN_PRICE_MISSING', severity: 'BLOCKER', entityId: 'ct-suite', message: 'Chưa thiết lập giá cho hạng phòng Suite Ban Công.' }],
    }),
    loading: false,
    error: null,
  })
  assert.equal(resNeedsAttention.state, 'needs-attention')
  assert.equal(resNeedsAttention.blockerCount, 1)
  assert.equal(resNeedsAttention.shortLabel, '1 điểm chặn')

  const resInconsistent = deriveStudioReadinessPresentation({
    readiness: makeReadiness({
      planningReady: true,
      approvalReady: false,
      blockers: [],
      issues: [{ code: 'CABIN_PRICE_MISSING', severity: 'BLOCKER', entityId: 'ct-suite', message: 'Chưa thiết lập giá cho hạng phòng Suite Ban Công.' }],
    }),
    loading: false,
    error: null,
  })
  assert.equal(resInconsistent.state, 'inconsistent')
  assert.equal(resInconsistent.blockerCount, 1)
  assert.equal(resInconsistent.shortLabel, '1 điểm chặn')
})

test('U401/U402 RD07: blockers has entry while issues only has WARNING -> preserves both', () => {
  const res = deriveStudioReadinessPresentation({
    readiness: makeReadiness({
      planningReady: false,
      approvalReady: false,
      blockers: ['Thiếu đội vận hành tàu'],
      issues: [{ code: 'WEATHER_PENDING', severity: 'WARNING', entityId: null, message: 'Chưa cập nhật bản tin thời tiết' }],
    }),
    loading: false,
    error: null,
  })
  assert.equal(res.state, 'needs-attention')
  assert.equal(res.blockerCount, 1)
  assert.equal(res.warningCount, 1)
})

test('U401/U402 RD08: deduplicates identical blocker present in both issues and blockers', () => {
  const msg = 'Chưa thiết lập giá cho hạng phòng Suite Ban Công.'
  const res = deriveStudioReadinessPresentation({
    readiness: makeReadiness({
      planningReady: false,
      approvalReady: false,
      blockers: [msg],
      issues: [{ code: 'CABIN_PRICE_MISSING', severity: 'BLOCKER', entityId: null, message: msg }],
    }),
    loading: false,
    error: null,
  })
  assert.equal(res.blockerCount, 1)
})

test('U401/U402 RD09: preserves two blockers with same code but different entityId', () => {
  const res = deriveStudioReadinessPresentation({
    readiness: makeReadiness({
      planningReady: false,
      approvalReady: false,
      blockers: [],
      issues: [
        { code: 'CABIN_PRICE_MISSING', severity: 'BLOCKER', entityId: 'ct-deluxe', message: 'Chưa thiết lập giá phòng Deluxe' },
        { code: 'CABIN_PRICE_MISSING', severity: 'BLOCKER', entityId: 'ct-suite', message: 'Chưa thiết lập giá phòng Suite' },
      ],
    }),
    loading: false,
    error: null,
  })
  assert.equal(res.blockerCount, 2)
  assert.equal(res.shortLabel, '2 điểm chặn')
})

test('U401/U402 RD11: warnings only with planningReady=true yields ready-with-warnings', () => {
  const res = deriveStudioReadinessPresentation({
    readiness: makeReadiness({
      planningReady: true,
      approvalReady: true,
      blockers: [],
      issues: [{ code: 'WEATHER_ADVISORY', severity: 'WARNING', entityId: null, message: 'Cần theo dõi gió mùa' }],
    }),
    loading: false,
    error: null,
  })
  assert.equal(res.state, 'ready-with-warnings')
  assert.equal(res.blockerCount, 0)
  assert.equal(res.warningCount, 1)
  assert.match(res.shortLabel, /Đạt điều kiện/)
  assert.match(res.shortLabel, /1 lưu ý/)
})

test('U401/U402 RD12/RD13: clean planningReady=true yields ready without hiding separate approval/transaction flags', () => {
  const res = deriveStudioReadinessPresentation({
    readiness: makeReadiness({ planningReady: true, approvalReady: false, transactionReady: false }),
    loading: false,
    error: null,
  })
  assert.equal(res.state, 'ready')
  assert.equal(res.shortLabel, 'Đạt điều kiện')
})

test('U405/U411: formatItineraryRouteSummary renders human-readable round-trip instead of VNHLG -> VNHLG', () => {
  const portById = new Map([
    ['p1', { name: 'Cảng Tuần Châu Hạ Long', code: 'VNHLG' }],
    ['p2', { name: 'Cảng Cát Bà', code: 'VNCBA' }],
  ])
  const stops = [
    { portId: 'p1', portCode: 'VNHLG' },
    { portId: 'p2', portCode: 'VNCBA' },
    { portId: 'p1', portCode: 'VNHLG' },
  ]
  const summary = formatItineraryRouteSummary(stops, portById)
  assert.equal(summary.headline, 'Cảng Tuần Châu Hạ Long → Cảng Cát Bà → Cảng Tuần Châu Hạ Long')
  assert.equal(summary.detail, '3 điểm dừng · 2 chặng')
  assert.ok(!summary.headline.includes('VNHLG'))
})

test('U405/U411: formatItineraryRouteSummary truncates long itineraries (>4 stops) cleanly', () => {
  const portById = new Map([
    ['p1', { name: 'Hạ Long' }],
    ['p2', { name: 'Cát Bà' }],
    ['p3', { name: 'Lan Hạ' }],
    ['p4', { name: 'Bái Tử Long' }],
  ])
  const stops = [
    { portId: 'p1', portCode: 'VNHLG' },
    { portId: 'p2', portCode: 'VNCBA' },
    { portId: 'p3', portCode: 'VNLHA' },
    { portId: 'p4', portCode: 'VNBTL' },
    { portId: 'p1', portCode: 'VNHLG' },
  ]
  const summary = formatItineraryRouteSummary(stops, portById)
  assert.equal(summary.headline, 'Hạ Long → Cát Bà → … (+2) → Hạ Long')
  assert.equal(summary.detail, '5 điểm dừng · 4 chặng')
})

test('U406: formatVietnamDateTimeConfirmation formats 24h VN date/time and rejects invalid dates', () => {
  assert.equal(
    formatVietnamDateTimeConfirmation('2027-04-01T09:00'),
    '01/04/2027 09:00 (Giờ Việt Nam, 24h)',
  )
  assert.equal(
    formatVietnamDateTimeConfirmation('2027-12-31T23:45'),
    '31/12/2027 23:45 (Giờ Việt Nam, 24h)',
  )
  assert.equal(formatVietnamDateTimeConfirmation('2026-02-29T10:00'), null)
  assert.equal(formatVietnamDateTimeConfirmation(''), null)
})

test('R403/R404: verifyCommittedItineraryMatchesSnapshot confirms only when cruiseId, stops, and revision prove the submitted write', () => {
  const snap = {
    cruiseId: 'c-1',
    actorKey: 'cm',
    submittedRevision: 2,
    stops: [
      { portId: 'p1', arrivalAt: '2027-03-01T01:00:00Z', departureAt: '2027-03-01T02:00:00Z' },
      { portId: 'p2', arrivalAt: '2027-03-01T06:30:00Z', departureAt: '2027-03-02T01:00:00Z' },
    ],
  }
  // Exact match with revision > submittedRevision -> confirmed
  assert.equal(
    verifyCommittedItineraryMatchesSnapshot({ cruiseId: 'c-1', revision: 3, stops: snap.stops }, snap),
    'confirmed',
  )
  // Same revision (timeout before commit) -> not-applied
  assert.equal(
    verifyCommittedItineraryMatchesSnapshot({
      cruiseId: 'c-1',
      revision: 2,
      stops: [
        snap.stops[0],
        { portId: 'p2', arrivalAt: '2027-03-01T06:00:00Z', departureAt: '2027-03-02T01:00:00Z' },
      ],
    }, snap),
    'not-applied',
  )
  // Revision incremented by someone else with different stop time -> diverged (GET 200 + rev++ alone is NOT confirmed!)
  assert.equal(
    verifyCommittedItineraryMatchesSnapshot({
      cruiseId: 'c-1',
      revision: 3,
      stops: [
        snap.stops[0],
        { portId: 'p2', arrivalAt: '2027-03-01T07:00:00Z', departureAt: '2027-03-02T01:00:00Z' },
      ],
    }, snap),
    'diverged',
  )
  // Wrong cruise ID -> mismatched-cruise
  assert.equal(
    verifyCommittedItineraryMatchesSnapshot({ cruiseId: 'c-other', revision: 3, stops: snap.stops }, snap),
    'mismatched-cruise',
  )
})

test('R405: formatVietnamDateTimeConfirmation distinguishes 01/03 vs 03/01 and leap year 29/02', () => {
  assert.equal(formatVietnamDateTimeConfirmation('2027-03-01T08:00'), '01/03/2027 08:00 (Giờ Việt Nam, 24h)')
  assert.equal(formatVietnamDateTimeConfirmation('2027-01-03T08:00'), '03/01/2027 08:00 (Giờ Việt Nam, 24h)')
  assert.equal(formatVietnamDateTimeConfirmation('2028-02-29T23:59'), '29/02/2028 23:59 (Giờ Việt Nam, 24h)')
  assert.equal(formatVietnamDateTimeConfirmation('2027-02-29T10:00'), null)
})

test('R409: formatAffectedEntityTypeVi and formatImpactKindVi map known enums to Vietnamese and safely handle unknown enums', () => {
  assert.equal(formatAffectedEntityTypeVi('OFFERING_WINDOW'), 'Khung giờ phục vụ')
  assert.equal(formatImpactKindVi('SHIFTED'), 'Thay đổi thời gian')
  assert.equal(formatAffectedEntityTypeVi('UNKNOWN_BE_ENUM'), 'Đối tượng liên quan')
  assert.equal(formatImpactKindVi('FUTURE_IMPACT'), 'Cần kiểm tra')
})

test('P03 Recovery P0-1 & P1-1: formatPlanningSourceVi/formatWeatherDecisionVi/formatUnavailabilityReason never leak raw enum codes', async () => {
  const api = await import('../src/features/planning-clean-core/planning-api.ts')
  assert.equal(api.formatPlanningSourceVi('CONFIRMED_ROUTE').label, 'Tuyến hàng hải đã xác nhận')
  assert.equal(api.formatPlanningSourceVi('CONFIRMED_ROUTE').isSimulated, false)
  assert.equal(api.formatPlanningSourceVi('DEMO_ESTIMATE').isSimulated, true)
  assert.equal(api.formatPlanningSourceVi('UNKNOWN_FUTURE_CODE').label, 'Nguồn dữ liệu vận hành đã ghi nhận')
  assert.equal(api.formatWeatherDecisionVi('MONITOR'), 'Theo dõi thêm')
  assert.equal(api.formatWeatherDecisionVi('PROCEED'), 'Giữ nguyên kế hoạch')
  assert.equal(api.formatWeatherDecisionVi('ADJUST_SCHEDULE'), 'Cần điều chỉnh lịch trình')
  assert.ok(!api.formatUnavailabilityReason('NEW_BE_REASON_CODE').includes('NEW_BE_REASON_CODE'))
})
