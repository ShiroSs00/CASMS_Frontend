import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cruiseApi } from '../src/features/cruises/api/cruise-api'
import { businessErrorMessage } from '../src/shared/api/business-errors'
import { setApiAccessToken } from '../src/shared/api/client'
import { getSessionAccess, setSessionAccess } from '../src/shared/auth/session-access'

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify({ success: status < 400, data }), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

test('CRM-01: createCruise preserves explicit departurePortId on v2 and v3 SEA_DAY source payloads', async () => {
  const prevFetch = globalThis.fetch
  const prevAccess = getSessionAccess()
  const bodies = []
  setApiAccessToken('test-token')
  setSessionAccess({
    status: 'ready',
    userId: 'crm-1',
    roles: ['CRUISE_MANAGER'],
    permissions: ['CRUISE_CREATE', 'CRUISE_ASSIGN_SHIP', 'SHIP_READ'],
    error: '',
  })
  globalThis.fetch = async (_url, init) => {
    const parsed = JSON.parse(String(init?.body ?? '{}'))
    bodies.push(parsed)
    return jsonResponse({
      cruiseId: 'cruise-1',
      cruiseCode: 'CR-0001',
      cruiseName: parsed.cruiseName,
      shipId: parsed.shipId ?? null,
      expectedPassengerCount: parsed.expectedPassengerCount ?? 20,
      cruiseType: 'MULTI_DAYS',
      departureDatetime: parsed.departureDatetime,
      returnDatetime: '2026-12-22T10:00:00Z',
      departurePortId: parsed.departurePortId ?? 'port-sea-1',
      returnPortId: 'port-ret-1',
      status: 'DRAFT',
      revision: 1,
      sourceVersionId: parsed.sourceVersionId,
      createdAt: '2026-11-30T00:00:00Z',
      updatedAt: '2026-11-30T00:00:00Z',
    })
  }
  try {
    await cruiseApi.createCruise({
      itineraryMode: 'FIXED',
      cruiseCode: '',
      cruiseName: 'Sea Day V3',
      cruiseType: 'MULTI_DAYS',
      departureDatetime: '2026-12-20T08:00',
      returnDatetime: '2026-12-22T10:00',
      departurePortId: 'port-sea-1',
      returnPortId: 'port-ret-1',
      sourceVersionId: 'ver-1',
      expectedSourceVersionRevision: 2,
      creationPayloadVersion: 3,
      expectedPassengerCount: 25,
      shipId: 'ship-1',
    }, 'idem-v3')

    await cruiseApi.createCruise({
      itineraryMode: 'FIXED',
      cruiseCode: '',
      cruiseName: 'Sea Day V2',
      cruiseType: 'MULTI_DAYS',
      departureDatetime: '2026-12-20T08:00',
      returnDatetime: '2026-12-22T10:00',
      departurePortId: 'port-sea-2',
      returnPortId: 'port-ret-1',
      sourceVersionId: 'ver-1',
      expectedSourceVersionRevision: 2,
      creationPayloadVersion: 2,
      expectedPassengerCount: 25,
    }, 'idem-v2')

    assert.equal(bodies[0].departurePortId, 'port-sea-1')
    assert.equal(bodies[0].creationPayloadVersion, 3)
    assert.equal(bodies[0].expectedPassengerCount, 25)
    assert.equal(bodies[1].departurePortId, 'port-sea-2')
  } finally {
    globalThis.fetch = prevFetch
    setApiAccessToken(null)
    setSessionAccess(prevAccess)
  }
})

test('CRM-02: updateCruise never bypasses ship assignment via PATCH /draft, while assign/change/unassign verify server state', async () => {
  const prevFetch = globalThis.fetch
  const prevAccess = getSessionAccess()
  const calls = []
  setApiAccessToken('test-token')
  setSessionAccess({
    status: 'ready',
    userId: 'crm-1',
    roles: ['CRUISE_MANAGER'],
    permissions: ['CRUISE_UPDATE_DRAFT', 'CRUISE_ASSIGN_SHIP', 'CRUISE_CHANGE_SHIP', 'CRUISE_UNASSIGN_SHIP'],
    error: '',
  })
  globalThis.fetch = async (url, init) => {
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ url: String(url), method, body })
    if (String(url).includes('/draft')) {
      return jsonResponse({
        cruiseId: 'cruise-1', cruiseCode: 'CR-0001', cruiseName: body.cruiseName,
        itineraryMode: 'FIXED',
        shipId: 'ship-a', expectedPassengerCount: 25, cruiseType: 'MULTI_DAYS',
        departureDatetime: '2026-12-20T01:00:00Z', returnDatetime: '2026-12-22T03:00:00Z',
        departurePortId: 'port-1', returnPortId: 'port-2', status: 'DRAFT', revision: 2,
        createdAt: '2026-11-30T00:00:00Z', updatedAt: '2026-11-30T00:00:00Z',
      })
    }
    if (String(url).includes('/assign-ship')) {
      return jsonResponse({
        cruiseId: 'cruise-1', cruiseCode: 'CR-0001', cruiseName: 'Updated',
        shipId: 'ship-b', expectedPassengerCount: 25, cruiseType: 'MULTI_DAYS',
        departureDatetime: '2026-12-20T01:00:00Z', returnDatetime: '2026-12-22T03:00:00Z',
        departurePortId: 'port-1', returnPortId: 'port-2', status: 'DRAFT', revision: 3,
        createdAt: '2026-11-30T00:00:00Z', updatedAt: '2026-11-30T00:00:00Z',
      })
    }
    if (String(url).includes('/unassign-ship')) {
      return jsonResponse({
        cruiseId: 'cruise-1', cruiseCode: 'CR-0001', cruiseName: 'Updated',
        shipId: null, expectedPassengerCount: 25, cruiseType: 'MULTI_DAYS',
        departureDatetime: '2026-12-20T01:00:00Z', returnDatetime: '2026-12-22T03:00:00Z',
        departurePortId: 'port-1', returnPortId: 'port-2', status: 'DRAFT', revision: 4,
        createdAt: '2026-11-30T00:00:00Z', updatedAt: '2026-11-30T00:00:00Z',
      })
    }
    return jsonResponse({ cruiseId: 'cruise-1', afterShipId: 'ship-c', revision: 5 })
  }
  try {
    await cruiseApi.updateCruise('cruise-1', {
      itineraryMode: 'FIXED', cruiseCode: 'CR-0001', cruiseName: 'Updated',
      cruiseType: 'MULTI_DAYS', departureDatetime: '2026-12-20T08:00', returnDatetime: '2026-12-22T10:00',
      departurePortId: 'port-1', returnPortId: 'port-2', shipId: 'ship-b', revision: 1,
    }, {
      cruiseId: 'cruise-1', cruiseCode: 'CR-0001', cruiseName: 'Old',
      cruiseType: 'MULTI_DAYS', departureDatetime: '2026-12-20T01:00:00Z', returnDatetime: '2026-12-22T03:00:00Z',
      departurePortId: 'port-1', returnPortId: 'port-2', shipId: 'ship-a', status: 'DRAFT', revision: 1,
      createdAt: '2026-11-30T00:00:00Z', updatedAt: '2026-11-30T00:00:00Z', expectedPassengerCount: 25,
    })
    assert.equal('shipId' in calls[0].body, false, 'PATCH /draft must not send shipId')

    const assigned = await cruiseApi.assignShip('cruise-1', 'ship-b')
    assert.equal(assigned.shipId, 'ship-b')
    const unassigned = await cruiseApi.unassignShip('cruise-1')
    assert.equal(unassigned.shipId, null)
    const changed = await cruiseApi.changeShip('cruise-1', 'ship-c', 4, 'Đổi tàu')
    assert.equal(changed.afterShipId, 'ship-c')
  } finally {
    globalThis.fetch = prevFetch
    setApiAccessToken(null)
    setSessionAccess(prevAccess)
  }
})

test('CRM-04 & CRM-03/02 copy: CRUISE_CREATE without CRUISE_ASSIGN_SHIP/SHIP_READ sends expectedPassengerCount without shipId', async () => {
  const prevFetch = globalThis.fetch
  const prevAccess = getSessionAccess()
  const bodies = []
  setApiAccessToken('test-token')
  setSessionAccess({
    status: 'ready',
    userId: 'crm-no-ship',
    roles: ['CRUISE_MANAGER'],
    permissions: ['CRUISE_CREATE'],
    error: '',
  })
  globalThis.fetch = async (_url, init) => {
    const parsed = JSON.parse(String(init?.body ?? '{}'))
    bodies.push(parsed)
    return jsonResponse({
      cruiseId: 'cruise-2',
      cruiseCode: 'CR-0002',
      cruiseName: parsed.cruiseName,
      shipId: null,
      expectedPassengerCount: parsed.expectedPassengerCount,
      cruiseType: 'MULTI_DAYS',
      departureDatetime: parsed.departureDatetime,
      returnDatetime: '2026-12-22T10:00:00Z',
      departurePortId: 'port-1',
      returnPortId: 'port-2',
      status: 'DRAFT',
      revision: 1,
      sourceVersionId: parsed.sourceVersionId,
      createdAt: '2026-11-30T00:00:00Z',
      updatedAt: '2026-11-30T00:00:00Z',
    })
  }
  try {
    const created = await cruiseApi.createCruise({
      itineraryMode: 'FIXED',
      cruiseCode: '',
      cruiseName: 'No Ship Perm Cruise',
      cruiseType: 'MULTI_DAYS',
      departureDatetime: '2026-12-20T08:00',
      returnDatetime: '2026-12-22T10:00',
      departurePortId: 'port-1',
      returnPortId: 'port-2',
      sourceVersionId: 'ver-1',
      expectedSourceVersionRevision: 1,
      creationPayloadVersion: 3,
      expectedPassengerCount: 40,
      shipId: '',
    }, 'idem-crm04')

    assert.equal(bodies[0].expectedPassengerCount, 40)
    assert.equal(bodies[0].creationPayloadVersion, 3)
    assert.equal('shipId' in bodies[0], false)
    assert.equal(created.expectedPassengerCount, 40)

    const shipBypassMsg = businessErrorMessage('SHIP_ASSIGNMENT_ENDPOINT_REQUIRED', 'raw')
    assert.match(shipBypassMsg, /tàu/i)
    const winInvalidMsg = businessErrorMessage('WINDOWS_INVALID_FOR_NEW_DEPARTURE', 'raw')
    assert.match(winInvalidMsg, /khung thời gian/i)
  } finally {
    globalThis.fetch = prevFetch
    setApiAccessToken(null)
    setSessionAccess(prevAccess)
  }
})
