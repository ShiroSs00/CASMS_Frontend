import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pendingDetail, unverifiedDetail } from '../src/features/cruises/model/detail-presentation.ts'

const snapshot = () => ({
  cruise: { cruiseId: 'cruise-a', shipId: 'ship-a', sourceVersionId: 'version-a' },
  ship: { shipId: 'ship-a', shipName: 'Tàu đã đối chiếu' },
  itinerary: { itineraryId: 'itinerary-a', title: 'Lịch trình đã đối chiếu' },
  readiness: { state: 'READY', stale: false, checks: [{ state: 'PASS', reason: 'Đã kiểm tra' }] },
  assignmentCapabilities: { assign: { allowed: true }, change: { allowed: true }, unassign: { allowed: true } },
  shipAssignmentContext: { canAssign: true }, shipCompatibility: { compatible: true },
})

test('pending supplementary reads retain matching labels without restoring old write authority', () => {
  const previous = snapshot()
  const incoming = { ...unverifiedDetail(snapshot()), ship: null, itinerary: null }
  const result = pendingDetail(incoming, previous)
  assert.equal(result.ship.shipName, previous.ship.shipName)
  assert.equal(result.itinerary.itineraryId, previous.itinerary.itineraryId)
  assert.equal(result.assignmentCapabilities.change.allowed, false)
  assert.equal(result.readiness.state, 'UNKNOWN')
})

test('another cruise, ship or schedule version cannot inherit unrelated reference data', () => {
  const previous = snapshot()
  const incoming = { ...snapshot(), ship: null, itinerary: null }
  const otherCruise = { ...incoming, cruise: { ...incoming.cruise, cruiseId: 'cruise-b' } }
  assert.equal(pendingDetail(otherCruise, previous).ship, null)
  const changedReferences = { ...incoming, cruise: { ...incoming.cruise, shipId: 'ship-b', sourceVersionId: 'version-b' } }
  assert.equal(pendingDetail(changedReferences, previous).ship, null)
  assert.equal(pendingDetail(changedReferences, previous).itinerary, null)
})

test('failed refresh keeps readable facts but invalidates every retained readiness and ship assignment capability', () => {
  const previous = snapshot()
  const result = unverifiedDetail(previous)
  assert.equal(result.ship.shipName, previous.ship.shipName)
  assert.equal(result.readiness.stale, true)
  assert.equal(result.readiness.checks[0].state, 'UNKNOWN')
  for (const capability of Object.values(result.assignmentCapabilities)) assert.equal(capability.allowed, false)
  assert.equal(result.shipAssignmentContext, null)
  assert.equal(result.shipCompatibility, null)
  assert.equal(previous.readiness.state, 'READY')
})
