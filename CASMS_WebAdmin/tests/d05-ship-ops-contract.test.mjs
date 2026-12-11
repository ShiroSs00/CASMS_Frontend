import test from 'node:test'
import assert from 'node:assert/strict'
import { decodeResourceHealth } from '../src/features/cruises/staffing/staffing-api.ts'
import {
  clearShipV3Pending,
  loadShipV3Pending,
  matchesShipV3PendingTarget,
  persistShipV3Pending,
  shipV3PendingKey,
} from '../src/features/cruises/staffing/ship-v3-pending.ts'
import { evaluateDecisionEvidence } from '../src/features/cruises/api/mainflow-api.ts'
import { aggregateShipOperations } from '../src/features/cruises/staffing/ship-operations-model.ts'

function createMemoryStorage() {
  const map = new Map()
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)) },
    removeItem: key => { map.delete(key) },
    _map: map,
  }
}

test('D05.2-F: decodeResourceHealth accepts canonical payload and rejects mismatched identity', () => {
  const valid = decodeResourceHealth(
    {
      requestId: 'req-1',
      cruiseId: 'cruise-1',
      sharedPhysicalResources: [
        {
          physicalResourceId: 'area-1',
          areaName: 'Nhà hàng Ocean',
          serviceIds: ['svc-1', 'svc-2'],
          terminalIds: ['pos-1'],
          capacityPoolCount: 2,
        },
      ],
      historicalStaffConflicts: [
        { userId: 'user-staff-1', serviceIds: ['svc-1', 'svc-2'] },
      ],
    },
    'req-1',
    'cruise-1',
  )
  assert.equal(valid.sharedPhysicalResources.length, 1)
  assert.equal(valid.historicalStaffConflicts.length, 1)
  assert.equal(valid.sharedPhysicalResources[0].capacityPoolCount, 2)

  assert.throws(
    () => decodeResourceHealth({ ...valid, requestId: 'req-other' }, 'req-1', 'cruise-1'),
    /không khớp/i,
  )
  assert.throws(
    () => decodeResourceHealth({ ...valid, cruiseId: 'cruise-other' }, 'req-1', 'cruise-1'),
    /không khớp/i,
  )
  assert.throws(
    () => decodeResourceHealth({ requestId: 'req-1', cruiseId: 'cruise-1', sharedPhysicalResources: null, historicalStaffConflicts: [] }, 'req-1', 'cruise-1'),
    /không khớp/i,
  )
})

test('D05.3: serializable ShipV3 pending intent persists before send, blocks overwrite, and fails closed on corrupt/unavailable storage', () => {
  const storage = createMemoryStorage()
  const intentA = {
    operationId: 'op-a',
    actorId: 'ship-mgr-1',
    cruiseId: 'cruise-1',
    requestId: 'req-1',
    workflowVersion: 'V3',
    expectedRevision: 10,
    beforeStatus: 'PENDING_SHIP_REVIEW',
    completedSteps: [],
    unresolvedLabel: 'Đã mở Nhà hàng Ocean',
    acknowledged: false,
    createdAt: '2026-12-09T06:00:00.000Z',
    kind: 'plan',
    target: { op: 'SAVE_AREAS', activeAreaIds: ['area-1'] },
  }

  const savedA = persistShipV3Pending(intentA, { storage })
  assert.equal(savedA.ok, true)

  const raw = storage.getItem(shipV3PendingKey('ship-mgr-1', 'cruise-1', 'req-1'))
  assert.ok(raw)
  assert.equal(raw.includes('function'), false)

  // Must refuse overwriting an unresolved operation with a different operationId
  const intentB = { ...intentA, operationId: 'op-b', unresolvedLabel: 'Thao tác khác' }
  const savedB = persistShipV3Pending(intentB, { storage })
  assert.equal(savedB.ok, false)

  // Must allow updating checkpoint within the SAME multi-step operation
  const step2 = {
    ...intentA,
    completedSteps: ['Đã mở Nhà hàng Ocean'],
    unresolvedLabel: 'Đã bố trí Dịch vụ A',
    target: { op: 'PLACE_SERVICE', serviceId: 'svc-1', areaId: 'area-1', terminalId: null, supplyAssignmentId: null },
  }
  const savedStep2 = persistShipV3Pending(step2, { allowUpdateSameOperation: true, storage })
  assert.equal(savedStep2.ok, true)

  const loaded = loadShipV3Pending('ship-mgr-1', 'cruise-1', 'req-1', storage)
  assert.equal(loaded.status, 'FOUND')
  assert.deepEqual(loaded.intent.completedSteps, ['Đã mở Nhà hàng Ocean'])
  assert.equal(loaded.intent.target.op, 'PLACE_SERVICE')
  assert.equal(loaded.intent.target.terminalId, null)

  // Session isolation: another actor does not see ship-mgr-1's pending intent
  const otherActor = loadShipV3Pending('ship-mgr-2', 'cruise-1', 'req-1', storage)
  assert.equal(otherActor.status, 'NONE')

  // Corrupt storage fails closed
  storage.setItem(shipV3PendingKey('ship-mgr-1', 'cruise-1', 'req-1'), '{broken-json')
  const corrupt = loadShipV3Pending('ship-mgr-1', 'cruise-1', 'req-1', storage)
  assert.equal(corrupt.status, 'CORRUPT')
  const blockedWrite = persistShipV3Pending(intentA, { storage })
  assert.equal(blockedWrite.ok, false)

  // Clean clear
  clearShipV3Pending('ship-mgr-1', 'cruise-1', 'req-1', storage)
  assert.equal(loadShipV3Pending('ship-mgr-1', 'cruise-1', 'req-1', storage).status, 'NONE')

  // Unavailable storage fails closed
  const throwingStorage = {
    getItem: () => { throw new Error('QuotaExceededError') },
    setItem: () => { throw new Error('QuotaExceededError') },
  }
  assert.equal(persistShipV3Pending(intentA, { storage: throwingStorage }).ok, false)
})

test('D05.3: matchesShipV3PendingTarget verifies SAVE_AREAS, ASSIGN_POS, MOVE_POS, DETACH_POS, PLACE_SERVICE', () => {
  const baseDetails = {
    request: {
      id: 'req-1',
      cruiseId: 'cruise-1',
      workflowVersion: 'V3',
      status: 'PENDING_SHIP_REVIEW',
      revision: 12,
      activeAreaIds: ['area-1', 'area-2'],
      hrBeforeShip: true,
    },
    areas: [
      {
        areaId: 'area-1',
        name: 'Nhà hàng Ocean',
        terminals: [{ terminalId: 'pos-1', name: 'POS-01' }],
        eligibleTerminals: [{ terminalId: 'pos-1', name: 'POS-01' }],
      },
      {
        areaId: 'area-2',
        name: 'Quầy bar',
        terminals: [],
        eligibleTerminals: [{ terminalId: 'pos-1', name: 'POS-01' }],
      },
    ],
    terminalOptions: [
      { terminalId: 'pos-1', name: 'POS-01', enabled: true, areaId: 'area-1', placementStatus: 'ASSIGNED' },
      { terminalId: 'pos-2', name: 'POS-02', enabled: true, areaId: null, placementStatus: 'UNASSIGNED' },
    ],
    plannedServices: [
      {
        serviceId: 'svc-area-only',
        name: 'Dịch vụ không cần POS',
        requiresPos: false,
        eligibleAreaIds: ['area-1'],
        placements: [{ areaId: 'area-1', terminalId: null }],
      },
      {
        serviceId: 'svc-multi',
        name: 'Dịch vụ đa nhà cung cấp',
        requiresPos: true,
        eligibleAreaIds: ['area-1'],
        placements: [{ areaId: 'area-1', terminalId: 'pos-1' }],
        supplyAssignments: [
          {
            supplyAssignmentId: 'sa-1',
            effectiveAreaId: 'area-1',
            effectiveTerminalId: 'pos-1',
            placementValid: true,
          },
        ],
      },
    ],
    activities: [],
  }

  assert.equal(matchesShipV3PendingTarget(baseDetails, baseDetails.request, { op: 'SAVE_AREAS', activeAreaIds: ['area-1', 'area-2'] }), true)
  assert.equal(matchesShipV3PendingTarget(baseDetails, baseDetails.request, { op: 'ASSIGN_POS', areaId: 'area-1', terminalId: 'pos-1' }), true)
  assert.equal(matchesShipV3PendingTarget(baseDetails, baseDetails.request, { op: 'MOVE_POS', areaId: 'area-1', terminalId: 'pos-1', previousAreaId: 'area-2' }), true)
  assert.equal(matchesShipV3PendingTarget(baseDetails, baseDetails.request, { op: 'DETACH_POS', areaId: 'area-2', terminalId: 'pos-2' }), true)
  assert.equal(matchesShipV3PendingTarget(baseDetails, baseDetails.request, { op: 'PLACE_SERVICE', serviceId: 'svc-area-only', areaId: 'area-1', terminalId: null }), true)
  assert.equal(matchesShipV3PendingTarget(baseDetails, baseDetails.request, { op: 'PLACE_SERVICE', serviceId: 'svc-multi', areaId: 'area-1', terminalId: 'pos-1', supplyAssignmentId: 'sa-1' }), true)
})

test('D05.5: evaluateDecisionEvidence verifies linked V3 staffing OPS_APPROVED and rejects unverified staffing', () => {
  const intent = {
    cruiseId: 'cruise-1',
    userId: 'ops-1',
    action: 'approve',
    expectedPlanRevision: 5,
    submittedRevision: 5,
    fingerprint: 'fp-1',
    beforePlanStatus: 'SUBMITTED',
    beforeReadyStatus: 'NOT_READY',
    beforeStaffing: { requestId: 'req-v3-1', status: 'PLANNER_CONFIRMED', revision: 14, workflowVersion: 'V3' },
    reason: '',
    submissionMode: null,
    pendingPreparationCodes: [],
    preparationRevisions: {},
    recallPackages: false,
    recallSaleTerms: false,
  }

  const basePlan = {
    cruiseId: 'cruise-1',
    revision: 6,
    submittedRevision: 5,
    cruiseCode: 'CR-2026-001',
    submittedByName: 'CRM',
    planStatus: 'APPROVED',
    submittedBy: 'crm-1',
    submittedAt: '2026-12-09T01:00:00Z',
    reviewedBy: 'ops-1',
    reviewedAt: '2026-12-09T02:00:00Z',
    reason: null,
    submittedSnapshot: {},
    fingerprint: 'fp-1',
    readyStatus: 'NOT_READY',
    readyBy: null,
    readyAt: null,
    planBlockers: [],
    readyBlockers: [],
    allowedActions: ['ready'],
    windows: { expectedRevision: 1, bookingOpensAt: null, bookingClosesAt: null, guidanceOpensAt: null, guidanceClosesAt: null },
    recentEvents: [
      { eventId: 'ev-6', revision: 6, action: 'APPROVE', actorId: 'ops-1', reason: null, occurredAt: '2026-12-09T02:00:00Z' },
    ],
  }

  // Confirmed when linked staffing matches requestId and OPS_APPROVED
  const confirmed = evaluateDecisionEvidence(
    { ...basePlan, staffingApproval: { requestId: 'req-v3-1', status: 'OPS_APPROVED', revision: 15, workflowVersion: 'V3' } },
    intent,
  )
  assert.equal(confirmed.outcome, 'CONFIRMED')

  // Unresolved if linked staffing is still PLANNER_CONFIRMED
  const notApprovedStaffing = evaluateDecisionEvidence(
    { ...basePlan, staffingApproval: { requestId: 'req-v3-1', status: 'PLANNER_CONFIRMED', revision: 14, workflowVersion: 'V3' } },
    intent,
  )
  assert.equal(notApprovedStaffing.outcome, 'UNRESOLVED')

  // Unresolved if linked staffing has wrong requestId
  const wrongStaffingId = evaluateDecisionEvidence(
    { ...basePlan, staffingApproval: { requestId: 'req-other', status: 'OPS_APPROVED', revision: 15, workflowVersion: 'V3' } },
    intent,
  )
  assert.equal(wrongStaffingId.outcome, 'UNRESOLVED')
})

test('D05.1: aggregateShipOperations keeps PENDING_FINANCE non-actionable and prioritizes active V3 request', () => {
  const rows = aggregateShipOperations({
    handoffTasks: [],
    serviceLocations: [],
    staffingInbox: [
      {
        id: 'req-pending-fin',
        cruiseId: 'cruise-fin',
        cruiseCode: 'CR-FIN',
        cruiseName: 'Chuyến chờ tài chính',
        workflowVersion: 'V3',
        status: 'PENDING_FINANCE',
        revision: 3,
      },
      {
        id: 'req-active',
        cruiseId: 'cruise-ship',
        cruiseCode: 'CR-SHIP',
        cruiseName: 'Chuyến chờ tàu',
        workflowVersion: 'V3',
        status: 'PENDING_SHIP_REVIEW',
        revision: 5,
      },
    ],
    staffingPipeline: [
      {
        id: 'req-old',
        cruiseId: 'cruise-ship',
        cruiseCode: 'CR-SHIP',
        cruiseName: 'Chuyến chờ tàu',
        workflowVersion: 'V3',
        status: 'RETURNED',
        revision: 9,
      },
    ],
  })

  const finRow = rows.find(r => r.cruiseId === 'cruise-fin')
  assert.ok(finRow)
  assert.equal(finRow.hasActionableStaffing, false)
  assert.equal(finRow.bucket, 'TRACKING')

  const shipRow = rows.find(r => r.cruiseId === 'cruise-ship')
  assert.ok(shipRow)
  assert.equal(shipRow.primaryStaffing?.id, 'req-active')
  assert.equal(shipRow.hasActionableStaffing, true)
  assert.equal(shipRow.bucket, 'ACTIONABLE')
  assert.equal(shipRow.staffingRequests.length, 2)
})
