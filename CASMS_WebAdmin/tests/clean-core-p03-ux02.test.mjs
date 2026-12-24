import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildCreateCruisePreviewKey,
  evaluateCreateCruiseEligibility,
  getActiveReturnedPlanEvent,
  isReturnedReviewDecision,
  parseStrictIctDateTimeLocal,
  sanitizeInternalReturnPath,
  validateCreateCruiseDateWindow,
} from '../src/features/planning-clean-core/planning-integrity.ts'

test('U221 DT01..DT15: parseStrictIctDateTimeLocal and validateCreateCruiseDateWindow handle leap years, impossible dates, cross-month/year, and ICT offset', () => {
  // DT01: Valid standard datetime-local -> normalized +07:00
  assert.equal(parseStrictIctDateTimeLocal('2027-04-01T09:00'), '2027-04-01T09:00:00+07:00')
  // DT02: With seconds
  assert.equal(parseStrictIctDateTimeLocal('2027-04-01T09:00:30'), '2027-04-01T09:00:30+07:00')
  // DT03: Leap year 2028-02-29 valid
  assert.equal(parseStrictIctDateTimeLocal('2028-02-29T08:30'), '2028-02-29T08:30:00+07:00')
  // DT04: Non-leap year 2026-02-29 impossible -> null
  assert.equal(parseStrictIctDateTimeLocal('2026-02-29T08:30'), null)
  // DT05: Impossible date 2027-04-31 -> null
  assert.equal(parseStrictIctDateTimeLocal('2027-04-31T10:00'), null)
  // DT06: Invalid hour 24:00 or minute 60 -> null
  assert.equal(parseStrictIctDateTimeLocal('2027-04-01T24:00'), null)
  assert.equal(parseStrictIctDateTimeLocal('2027-04-01T10:60'), null)
  // DT07: Empty / null / malformed -> null
  assert.equal(parseStrictIctDateTimeLocal(''), null)
  assert.equal(parseStrictIctDateTimeLocal(null), null)
  assert.equal(parseStrictIctDateTimeLocal('2027/04/01 09:00'), null)

  // DT08: Valid cross-month selling window
  const dt08 = validateCreateCruiseDateWindow({
    departureIso: parseStrictIctDateTimeLocal('2027-05-02T09:00'),
    saleOpenIso: parseStrictIctDateTimeLocal('2027-03-15T08:00'),
    saleCloseIso: parseStrictIctDateTimeLocal('2027-04-30T23:59'),
  })
  assert.deepEqual(dt08, { valid: true, field: null, error: null })

  // DT09: Valid cross-year selling window (Dec -> Jan)
  const dt09 = validateCreateCruiseDateWindow({
    departureIso: parseStrictIctDateTimeLocal('2028-01-05T09:00'),
    saleOpenIso: parseStrictIctDateTimeLocal('2027-11-20T08:00'),
    saleCloseIso: parseStrictIctDateTimeLocal('2028-01-04T18:00'),
  })
  assert.deepEqual(dt09, { valid: true, field: null, error: null })

  // DT10: Valid boundary where saleClose == departure
  const dt10 = validateCreateCruiseDateWindow({
    departureIso: parseStrictIctDateTimeLocal('2027-06-10T09:00'),
    saleOpenIso: parseStrictIctDateTimeLocal('2027-05-01T09:00'),
    saleCloseIso: parseStrictIctDateTimeLocal('2027-06-10T09:00'),
  })
  assert.deepEqual(dt10, { valid: true, field: null, error: null })

  // DT11: Equal saleOpen and saleClose -> rejected
  const dt11 = validateCreateCruiseDateWindow({
    departureIso: parseStrictIctDateTimeLocal('2027-06-10T09:00'),
    saleOpenIso: parseStrictIctDateTimeLocal('2027-05-01T09:00'),
    saleCloseIso: parseStrictIctDateTimeLocal('2027-05-01T09:00'),
  })
  assert.equal(dt11.valid, false)
  assert.equal(dt11.field, 'saleClose')

  // DT12: Reversed saleOpen > saleClose -> rejected
  const dt12 = validateCreateCruiseDateWindow({
    departureIso: parseStrictIctDateTimeLocal('2027-06-10T09:00'),
    saleOpenIso: parseStrictIctDateTimeLocal('2027-05-10T09:00'),
    saleCloseIso: parseStrictIctDateTimeLocal('2027-05-01T09:00'),
  })
  assert.equal(dt12.valid, false)
  assert.equal(dt12.field, 'saleClose')

  // DT13: saleClose > departure -> rejected
  const dt13 = validateCreateCruiseDateWindow({
    departureIso: parseStrictIctDateTimeLocal('2027-06-10T09:00'),
    saleOpenIso: parseStrictIctDateTimeLocal('2027-05-01T09:00'),
    saleCloseIso: parseStrictIctDateTimeLocal('2027-06-10T09:01'),
  })
  assert.equal(dt13.valid, false)
  assert.equal(dt13.field, 'saleClose')

  // DT14: Missing/invalid departure -> rejected
  const dt14 = validateCreateCruiseDateWindow({
    departureIso: null,
    saleOpenIso: parseStrictIctDateTimeLocal('2027-05-01T09:00'),
    saleCloseIso: parseStrictIctDateTimeLocal('2027-06-01T09:00'),
  })
  assert.equal(dt14.valid, false)
  assert.equal(dt14.field, 'departure')

  // DT15: Cross-day same month with +07:00 preservation
  const dt15Open = parseStrictIctDateTimeLocal('2027-06-01T23:30')
  const dt15Close = parseStrictIctDateTimeLocal('2027-06-02T00:15')
  const dt15Dep = parseStrictIctDateTimeLocal('2027-06-02T08:00')
  assert.equal(dt15Open?.endsWith('+07:00'), true)
  assert.deepEqual(
    validateCreateCruiseDateWindow({ departureIso: dt15Dep, saleOpenIso: dt15Open, saleCloseIso: dt15Close }),
    { valid: true, field: null, error: null },
  )
})

test('U203 C25..C26: createUncertain blocks accidental re-submission until explicit acknowledgement', () => {
  const sel = {
    templateId: 'tpl-1',
    templateVersionId: 'ver-1',
    shipId: 'ship-1',
    departureIso: '2027-04-01T09:00:00+07:00',
    scopeCountry: 'VN',
  }
  const base = {
    ...sel,
    hasValidActiveVersion: true,
    preview: {
      templateId: 'tpl-1',
      templateVersionId: 'ver-1',
      shipId: 'ship-1',
      departureAt: '2027-04-01T09:00:00+07:00',
      computedReturnAt: '2027-04-03T09:00:00+07:00',
      durationDays: 3,
      durationNights: 2,
      overallStatus: 'FEASIBLE',
      stops: [],
      legs: [],
      issues: [],
    },
    previewSelectionKey: buildCreateCruisePreviewKey(sel),
    availabilityError: null,
    selectedAvailability: {
      shipId: 'ship-1',
      available: true,
      feasibleGuestUpperBound: 40,
      shipOperatingCapacity: 40,
      unavailabilityReasons: [],
    },
    code: 'OV-2027-99',
    title: 'Chuyến kiểm tra timeout',
    maxPassengersRaw: '30',
    saleOpenIso: '2027-02-01T09:00:00+07:00',
    saleCloseIso: '2027-03-25T09:00:00+07:00',
    creating: false,
  }

  const blocked = evaluateCreateCruiseEligibility({ ...base, createUncertain: true })
  assert.equal(blocked.canSubmit, false)
  assert.ok(blocked.blockingReasons.some(r => r.includes('Chưa xác nhận được kết quả tạo chuyến')))

  const unblocked = evaluateCreateCruiseEligibility({ ...base, createUncertain: false })
  assert.equal(unblocked.canSubmit, true)
  assert.equal(unblocked.blockingReasons.length, 0)
})

test('U217: sanitizeInternalReturnPath permits /cm/templates/<id> while rejecting external, traversal, cross-role, and sensitive params', () => {
  assert.equal(
    sanitizeInternalReturnPath('/cm/templates/tpl-001', '/cm/cruises', ['/cm/templates']),
    '/cm/templates/tpl-001',
  )
  assert.equal(
    sanitizeInternalReturnPath('/cm/templates/tpl-001?q=halong&token=secret123', '/cm/cruises', ['/cm/templates']),
    '/cm/templates/tpl-001?q=halong',
  )
  assert.equal(
    sanitizeInternalReturnPath('/ops/cruises?status=PENDING_APPROVAL', '/cm/cruises', ['/cm/templates']),
    '/cm/cruises',
  )
  assert.equal(
    sanitizeInternalReturnPath('https://evil.example/cm/templates/1', '/cm/cruises', ['/cm/templates']),
    '/cm/cruises',
  )
  assert.equal(
    sanitizeInternalReturnPath('//evil.example/cm/templates/1', '/cm/cruises', ['/cm/templates']),
    '/cm/cruises',
  )
  assert.equal(
    sanitizeInternalReturnPath('/cm/templates/../ops/cruises', '/cm/cruises', ['/cm/templates']),
    '/cm/cruises',
  )
})

test('U210: returned plan review semantics distinguish DRAFT+RETURNED/REJECTED from APPROVED or empty reason', () => {
  assert.equal(isReturnedReviewDecision('RETURNED'), true)
  assert.equal(isReturnedReviewDecision('REJECTED'), true)
  assert.equal(isReturnedReviewDecision('APPROVED'), false)

  const returnedEvent = {
    id: 'ev-1',
    decision: 'RETURNED',
    reason: 'Cần bổ sung giá phòng hạng Suite',
    actorUsername: 'ops_user',
    decidedAt: '2027-01-10T10:00:00+07:00',
  }
  assert.deepEqual(
    getActiveReturnedPlanEvent({ status: 'DRAFT', latestReviewEvent: returnedEvent }),
    returnedEvent,
  )
  assert.equal(
    getActiveReturnedPlanEvent({ status: 'APPROVED', latestReviewEvent: returnedEvent }),
    null,
  )
  assert.equal(
    getActiveReturnedPlanEvent({ status: 'DRAFT', latestReviewEvent: { ...returnedEvent, reason: '   ' } }),
    null,
  )
})
