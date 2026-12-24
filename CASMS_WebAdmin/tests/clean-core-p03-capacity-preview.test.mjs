import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildCreateCruisePreviewKey,
  evaluateCreateCruiseEligibility,
  formatCruiseCapacitySummary,
  formatCruiseEffectiveCapacity,
  isCreatePreviewCurrent,
  resolveCruiseEffectiveCapacity,
  resolveDiscoveryDefaultHeadcount,
  resolveNonNegativeIntCapacity,
  resolveSuggestedMaxPassengers,
} from '../src/features/planning-clean-core/planning-integrity.ts'

test('B02 CAP-01..08: zero, null, negative, and invalid capacities never silently fall back', () => {
  // CAP-01: Configured 40 / effective 40
  assert.equal(
    formatCruiseCapacitySummary({ maxPassengers: 40, maxPassengersRaw: 40, effectiveMaxPassengers: 40, effectiveMaxPassengersRaw: 40 }),
    '40 khách',
  )
  // CAP-02: Configured 40 / effective 25
  assert.equal(
    formatCruiseCapacitySummary({ maxPassengers: 40, maxPassengersRaw: 40, effectiveMaxPassengers: 25, effectiveMaxPassengersRaw: 25 }),
    '25 khách (giới hạn đặt: 40 khách)',
  )
  // CAP-03: Configured 40 / effective 0 -> MUST remain 0, never 40
  assert.equal(
    formatCruiseEffectiveCapacity({ effectiveMaxPassengers: 0, effectiveMaxPassengersRaw: 0 }),
    '0 khách',
  )
  assert.equal(
    formatCruiseCapacitySummary({ maxPassengers: 40, maxPassengersRaw: 40, effectiveMaxPassengers: 0, effectiveMaxPassengersRaw: 0 }),
    '0 khách (giới hạn đặt: 40 khách)',
  )
  // CAP-04: Configured 40 / effective null -> MUST remain unavailable, never 0 or 40
  assert.equal(
    formatCruiseEffectiveCapacity({ effectiveMaxPassengers: 0, effectiveMaxPassengersRaw: null }),
    'Chưa có dữ liệu',
  )
  // CAP-05..07: Invalid type & negative capacity fail safely
  assert.deepEqual(resolveNonNegativeIntCapacity(-5), { kind: 'invalid' })
  assert.deepEqual(resolveNonNegativeIntCapacity('40'), { kind: 'invalid' })
  assert.deepEqual(resolveNonNegativeIntCapacity(Number.NaN), { kind: 'invalid' })
  assert.deepEqual(resolveCruiseEffectiveCapacity({ effectiveMaxPassengers: -1, effectiveMaxPassengersRaw: -1 }), { kind: 'invalid' })

  // CAP-08: Operating capacity 40 / feasible 0 -> NEVER auto-fill 40
  assert.equal(resolveSuggestedMaxPassengers({ available: true, feasibleGuestUpperBound: 0 }), null)
  assert.equal(resolveSuggestedMaxPassengers({ available: true, feasibleGuestUpperBound: null }), null)
  assert.equal(resolveSuggestedMaxPassengers({ available: false, feasibleGuestUpperBound: 40 }), null)
  assert.equal(resolveSuggestedMaxPassengers({ available: true, feasibleGuestUpperBound: 32 }), '32')

  // Discovery default headcount never masks real 0 as 20
  assert.equal(
    resolveDiscoveryDefaultHeadcount({ maxPassengers: 40, maxPassengersRaw: 40, effectiveMaxPassengers: 0, effectiveMaxPassengersRaw: 0 }),
    '',
  )
  assert.equal(
    resolveDiscoveryDefaultHeadcount({ maxPassengers: 40, maxPassengersRaw: 40, effectiveMaxPassengers: 25, effectiveMaxPassengersRaw: 25 }),
    '25',
  )
})

const BASE_PREVIEW = {
  templateId: 'tpl-1',
  templateVersionId: 'ver-1',
  shipId: 'ship-1',
  departureAt: '2027-04-01T02:00:00+07:00',
  computedReturnAt: '2027-04-03T02:00:00+07:00',
  durationDays: 3,
  durationNights: 2,
  overallStatus: 'FEASIBLE',
  stops: [],
  legs: [],
  issues: [],
}

function makeValidEligibilityInput(overrides = {}) {
  const sel = {
    templateId: 'tpl-1',
    templateVersionId: 'ver-1',
    shipId: 'ship-1',
    departureIso: '2027-04-01T02:00:00+07:00',
    scopeCountry: 'VN',
  }
  return {
    ...sel,
    hasValidActiveVersion: true,
    preview: BASE_PREVIEW,
    previewSelectionKey: buildCreateCruisePreviewKey(sel),
    availabilityError: null,
    selectedAvailability: {
      shipId: 'ship-1',
      available: true,
      feasibleGuestUpperBound: 40,
      shipOperatingCapacity: 40,
      unavailabilityReasons: [],
    },
    code: 'OV-2027-01',
    title: 'Hạ Long 2027',
    maxPassengersRaw: '30',
    saleOpenIso: '2027-02-01T02:00:00+07:00',
    saleCloseIso: '2027-03-25T02:00:00+07:00',
    creating: false,
    ...overrides,
  }
}

test('B03 PRE-01..12: isCreatePreviewCurrent detects stale selection after ship/template/version/departure change', () => {
  const sel = {
    templateId: 'tpl-1',
    templateVersionId: 'ver-1',
    shipId: 'ship-1',
    departureIso: '2027-04-01T02:00:00+07:00',
    scopeCountry: 'VN',
  }
  const key = buildCreateCruisePreviewKey(sel)
  assert.equal(isCreatePreviewCurrent(BASE_PREVIEW, key, sel), true)
  assert.equal(isCreatePreviewCurrent(BASE_PREVIEW, key, { ...sel, shipId: 'ship-2' }), false)
  assert.equal(isCreatePreviewCurrent(BASE_PREVIEW, key, { ...sel, templateId: 'tpl-2' }), false)
  assert.equal(isCreatePreviewCurrent(BASE_PREVIEW, key, { ...sel, templateVersionId: 'ver-2' }), false)
  assert.equal(isCreatePreviewCurrent(BASE_PREVIEW, key, { ...sel, departureIso: '2027-04-02T02:00:00+07:00' }), false)
  assert.equal(isCreatePreviewCurrent(BASE_PREVIEW, key, { ...sel, departureIso: null }), false)
})

test('B04 CREATE-01..12: evaluateCreateCruiseEligibility blocks all invalid prerequisites and allows WARNING', () => {
  // Valid
  assert.equal(evaluateCreateCruiseEligibility(makeValidEligibilityInput()).canSubmit, true)

  // Advisory WARNING is non-blocking
  const warnRes = evaluateCreateCruiseEligibility(
    makeValidEligibilityInput({ preview: { ...BASE_PREVIEW, overallStatus: 'WARNING' } }),
  )
  assert.equal(warnRes.canSubmit, true)
  assert.equal(warnRes.warnings.length, 1)

  // CREATE-04: Missing availability MUST block
  assert.equal(evaluateCreateCruiseEligibility(makeValidEligibilityInput({ selectedAvailability: null })).canSubmit, false)
  // CREATE-05: Unavailable ship MUST block
  assert.equal(
    evaluateCreateCruiseEligibility(
      makeValidEligibilityInput({
        selectedAvailability: { shipId: 'ship-1', available: false, feasibleGuestUpperBound: 40, shipOperatingCapacity: 40, unavailabilityReasons: ['SHIP_MAINTENANCE_OVERLAP'] },
      }),
    ).canSubmit,
    false,
  )
  // CREATE-06: Zero feasible passengers MUST block
  assert.equal(
    evaluateCreateCruiseEligibility(
      makeValidEligibilityInput({
        selectedAvailability: { shipId: 'ship-1', available: true, feasibleGuestUpperBound: 0, shipOperatingCapacity: 40, unavailabilityReasons: [] },
      }),
    ).canSubmit,
    false,
  )
  // CREATE-07: Invalid max passengers
  assert.equal(evaluateCreateCruiseEligibility(makeValidEligibilityInput({ maxPassengersRaw: '0' })).canSubmit, false)
  assert.equal(evaluateCreateCruiseEligibility(makeValidEligibilityInput({ maxPassengersRaw: '-3' })).canSubmit, false)
  // CREATE-08: Max passengers above verified capacity
  assert.equal(evaluateCreateCruiseEligibility(makeValidEligibilityInput({ maxPassengersRaw: '45' })).canSubmit, false)
  // CREATE-09: Invalid selling window (close <= open, or close > departure)
  assert.equal(
    evaluateCreateCruiseEligibility(
      makeValidEligibilityInput({ saleOpenIso: '2027-03-20T02:00:00+07:00', saleCloseIso: '2027-03-10T02:00:00+07:00' }),
    ).canSubmit,
    false,
  )
  assert.equal(
    evaluateCreateCruiseEligibility(
      makeValidEligibilityInput({ saleCloseIso: '2027-04-05T02:00:00+07:00' }),
    ).canSubmit,
    false,
  )
  // CREATE-10: Structural blocker
  assert.equal(
    evaluateCreateCruiseEligibility(makeValidEligibilityInput({ preview: { ...BASE_PREVIEW, overallStatus: 'BLOCKED' } })).canSubmit,
    false,
  )
  // CREATE-11: Stale preview
  assert.equal(
    evaluateCreateCruiseEligibility(makeValidEligibilityInput({ previewSelectionKey: 'stale-key' })).canSubmit,
    false,
  )
})
