import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveApiProxyTarget } from '../vite.config.ts'
import { decodePassengerScaleImpact } from '../src/features/cruises/api/cruise-api.ts'
import {
  clearPassengerScalePending,
  loadPassengerScalePending,
  parseExpectedPassengerInput,
  passengerScaleErrorMessage,
  passengerScalePendingKey,
  persistPassengerScalePending,
  reconcilePassengerScaleRevision,
} from '../src/features/cruises/model/passenger-scale.ts'
import { ApiError } from '../src/shared/api/index.ts'

test('ENV-E01/E02: resolveApiProxyTarget uses deployed origin in deploy mode and fails closed on missing or loopback target', () => {
  assert.equal(
    resolveApiProxyTarget('deploy', { CASMS_API_PROXY_TARGET: 'https://fcraft.io.vn' }),
    'https://fcraft.io.vn',
  )
  assert.throws(
    () => resolveApiProxyTarget('deploy', {}),
    /refusing silent fallback/i,
  )
  assert.throws(
    () => resolveApiProxyTarget('deploy', { CASMS_API_PROXY_TARGET: 'http://127.0.0.1:8080' }),
    /loopback/i,
  )
  assert.throws(
    () => resolveApiProxyTarget('deploy', { CASMS_API_PROXY_TARGET: 'http://localhost:8080' }),
    /loopback/i,
  )
  // backend-local mode enforces loopback and refuses remote origin
  assert.equal(resolveApiProxyTarget('backend-local', {}), 'http://127.0.0.1:8080')
  assert.equal(resolveApiProxyTarget('backend-local', { CASMS_API_PROXY_TARGET: 'http://127.0.0.1:8080' }), 'http://127.0.0.1:8080')
  assert.throws(
    () => resolveApiProxyTarget('backend-local', { CASMS_API_PROXY_TARGET: 'https://fcraft.io.vn' }),
    /refusing remote origin/i,
  )
  // Default development mode preserves explicit local fallback
  assert.equal(resolveApiProxyTarget('development', {}), 'http://127.0.0.1:8080')
})

test('HF03: reconcilePassengerScaleRevision preserves lock on lower/equal revision and distinguishes matching vs conflicting higher revision', () => {
  const intent = { cruiseId: 'cruise-1', expectedRevision: 12, proposedCount: 300 }
  assert.equal(reconcilePassengerScaleRevision(intent, { cruiseId: 'cruise-1', revision: 11, expectedPassengerCount: 300 }), 'STALE_LOWER_REVISION')
  assert.equal(reconcilePassengerScaleRevision(intent, { cruiseId: 'cruise-1', revision: 12, expectedPassengerCount: 600 }), 'STILL_ORIGINAL')
  assert.equal(reconcilePassengerScaleRevision(intent, { cruiseId: 'cruise-1', revision: 13, expectedPassengerCount: 300 }), 'OBSERVED_MATCHING')
  assert.equal(reconcilePassengerScaleRevision(intent, { cruiseId: 'cruise-1', revision: 13, expectedPassengerCount: 450 }), 'CONFLICTING')
  assert.equal(reconcilePassengerScaleRevision(intent, { cruiseId: 'cruise-other', revision: 13, expectedPassengerCount: 300 }), 'UNVERIFIED')
  assert.equal(reconcilePassengerScaleRevision(intent, { cruiseId: 'cruise-1', revision: null, expectedPassengerCount: 300 }), 'UNVERIFIED')
})

test('PAX-E15: passenger scale pending storage fails closed on corrupt/unreadable storage, blocks overwrite, and verifies removal', () => {
  const map = new Map()
  const storage = {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)) },
    removeItem: k => { map.delete(k) },
  }
  const intent = {
    userId: 'crm-1',
    cruiseId: 'cruise-1',
    previousCount: 600,
    proposedCount: 300,
    expectedRevision: 12,
    createdAt: '2026-12-09T07:00:00.000Z',
  }

  assert.equal(persistPassengerScalePending(intent, storage).ok, true)
  // Refuses overwriting existing unresolved intent
  assert.equal(persistPassengerScalePending({ ...intent, proposedCount: 250 }, storage).ok, false)

  // Corrupt JSON fails closed (CORRUPT, never NONE)
  storage.setItem(passengerScalePendingKey('crm-1', 'cruise-1'), '{corrupt')
  assert.equal(loadPassengerScalePending('crm-1', 'cruise-1', storage).status, 'CORRUPT')
  assert.equal(persistPassengerScalePending(intent, storage).ok, false)

  // Unreadable storage fails closed
  const throwingStorage = {
    getItem: () => { throw new Error('SecurityError') },
    setItem: () => { throw new Error('SecurityError') },
    removeItem: () => { throw new Error('SecurityError') },
  }
  assert.equal(loadPassengerScalePending('crm-1', 'cruise-1', throwingStorage).status, 'CORRUPT')
  assert.equal(clearPassengerScalePending('crm-1', 'cruise-1', throwingStorage).ok, false)

  // Removal verification detects sticky storage
  const stickyStorage = {
    getItem: () => 'still-here',
    removeItem: () => {},
  }
  assert.equal(clearPassengerScalePending('crm-1', 'cruise-1', stickyStorage).ok, false)

  // Clean clear succeeds
  assert.equal(clearPassengerScalePending('crm-1', 'cruise-1', storage).ok, true)
  assert.equal(loadPassengerScalePending('crm-1', 'cruise-1', storage).status, 'NONE')
})

test('PAX-E03: parseExpectedPassengerInput validates positive integers and rejects zero, negative, decimal, non-numeric', () => {
  assert.deepEqual(parseExpectedPassengerInput('300'), { ok: true, value: 300 })
  assert.equal(parseExpectedPassengerInput('').ok, false)
  assert.equal(parseExpectedPassengerInput('0').ok, false)
  assert.equal(parseExpectedPassengerInput('-50').ok, false)
  assert.equal(parseExpectedPassengerInput('300.5').ok, false)
  assert.equal(parseExpectedPassengerInput('300abc').ok, false)
})

test('PAX-E08..E13: decodePassengerScaleImpact decodes canonical BE impact including no-op, MISSING, and selective invalidation', () => {
  const impact = decodePassengerScaleImpact({
    previousExpectedPassengerCount: 600,
    currentExpectedPassengerCount: 300,
    changed: true,
    workforceRequirementStatus: 'MATCHED',
    workforceRequirementCode: 'WR-300',
    workforceRequirementMaxPassengers: 350,
    selectedWorkforceTeamCount: 2,
    selectedTeamsStillEligible: false,
    workforceBlockers: ['TEAM_CAPACITY_EXCEEDED'],
    invalidatedPreparationSections: ['SAFETY_CREW', 'HOTEL_CABIN'],
    reviewRequiredAreas: ['WORKFORCE_REQUIREMENTS', 'WORKFORCE_TEAMS', 'ECONOMICS_FORECAST', 'PREPARATION_SECTIONS'],
    blockers: ['TEAM_CAPACITY_EXCEEDED'],
  })
  assert.equal(impact.changed, true)
  assert.equal(impact.selectedTeamsStillEligible, false)
  assert.deepEqual(impact.invalidatedPreparationSections, ['SAFETY_CREW', 'HOTEL_CABIN'])

  const noOp = decodePassengerScaleImpact({
    previousExpectedPassengerCount: 300,
    currentExpectedPassengerCount: 300,
    changed: false,
    workforceRequirementStatus: 'MISSING',
    workforceRequirementCode: null,
    workforceRequirementMaxPassengers: null,
    selectedWorkforceTeamCount: 0,
    selectedTeamsStillEligible: true,
    workforceBlockers: [],
    invalidatedPreparationSections: [],
    reviewRequiredAreas: [],
    blockers: [],
  })
  assert.equal(noOp.changed, false)
  assert.equal(noOp.workforceRequirementStatus, 'MISSING')

  assert.throws(() => decodePassengerScaleImpact({ changed: 'yes' }), /không hợp lệ|thiếu trường/i)
})

test('PAX-E04..E07: passengerScaleErrorMessage maps all 8 canonical Backend error codes cleanly', () => {
  const codes = [
    'CRUISE_SCOPE_FORBIDDEN',
    'CRUISE_NOT_DRAFT',
    'CRUISE_PLAN_LOCKED',
    'CANNOT_MODIFY_COMMITTED_CRUISE_DIRECTLY',
    'EXPECTED_PASSENGER_COUNT_BELOW_COMMITTED',
    'SHIP_CAPACITY_INSUFFICIENT',
    'STALE_REVISION',
    'INVALID_EXPECTED_PASSENGER_COUNT',
  ]
  for (const code of codes) {
    const msg = passengerScaleErrorMessage(new ApiError('', 409, code))
    assert.ok(msg.length > 10, `Expected Vietnamese message for ${code}`)
  }
})
