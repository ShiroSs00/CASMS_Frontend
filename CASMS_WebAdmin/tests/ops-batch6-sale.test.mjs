import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mainflowApi } from '../src/features/cruises/api/mainflow-api'
import {
  executeOpenSale,
  reconcilePendingOpenSale,
} from '../src/features/cruises/model/sale-reconciliation'
import { setApiAccessToken } from '../src/shared/api/client'
import { getSessionAccess, setSessionAccess } from '../src/shared/auth/session-access'

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify({ success: status < 400, data }), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function withOpsSession(fn) {
  return async () => {
    const prevFetch = globalThis.fetch
    const prevAccess = getSessionAccess()
    setApiAccessToken('tok-ops6')
    setSessionAccess({
      status: 'ready',
      userId: 'ops-1',
      roles: ['OPERATIONS_MANAGER'],
      permissions: [
        'CRUISE_READ',
        'CRUISE_VALIDATE',
        'CRUISE_OPEN_SALE',
        'CRUISE_STOP_SALE',
        'CRUISE_RESUME_SALE',
        'ITINERARY_APPROVE',
      ],
      error: '',
    })
    try {
      await fn()
    } finally {
      globalThis.fetch = prevFetch
      setApiAccessToken(null)
      setSessionAccess(prevAccess)
    }
  }
}

const CRUISE_ID = 'cruise-ops-6'
const EVENT_ID = 'evt-open-sale-001'
const OPENED_AT = '2026-12-01T01:00:00Z'

function makeSaleRecord(overrides = {}) {
  return {
    cruiseId: CRUISE_ID,
    revision: 6,
    status: 'PUBLISHED',
    saleScope: 'WHOLE_CRUISE',
    openedForSaleAt: OPENED_AT,
    saleEventIdentity: EVENT_ID,
    stoppedAt: null,
    stopReason: null,
    ...overrides,
  }
}

test('OPS-05: ready action marks readbackUnverified when GET readback fails so UI blocks readiness-dependent next step', withOpsSession(async () => {
  const planBefore = {
    cruiseId: CRUISE_ID,
    revision: 5,
    submittedRevision: 5,
    cruiseCode: 'CR-006',
    submittedByName: 'CRM',
    planStatus: 'APPROVED',
    submittedBy: 'crm-1',
    submittedAt: '2026-12-01T00:00:00Z',
    reviewedBy: 'ops-1',
    reviewedAt: '2026-12-01T00:10:00Z',
    reason: null,
    submittedSnapshot: null,
    fingerprint: 'fp-ops',
    readyStatus: 'NOT_READY',
    readyBy: null,
    readyAt: null,
    planBlockers: [],
    readyBlockers: [],
    allowedActions: ['SET_READY'],
    windows: {
      expectedRevision: 5,
      bookingOpensAt: '2026-12-01T00:00:00Z',
      bookingClosesAt: '2027-01-10T00:00:00Z',
      guidanceOpensAt: '2027-01-11T00:00:00Z',
      guidanceClosesAt: '2027-01-14T00:00:00Z',
    },
  }
  const planReady = { ...planBefore, revision: 6, readyStatus: 'READY', readyAt: OPENED_AT }

  globalThis.fetch = async (url, init) => {
    const s = String(url)
    const method = init?.method ?? 'GET'
    if (method === 'POST' && s.endsWith(`/cruise-plans/${CRUISE_ID}/ready`)) return jsonResponse(planReady)
    if (method === 'GET' && s.endsWith(`/cruise-plans/${CRUISE_ID}`)) return new Response('Down', { status: 503 })
    throw new Error(`Unexpected fetch: ${method} ${s}`)
  }

  const result = await mainflowApi.action(planBefore, 'ready', '')
  assert.equal(result.readyStatus, 'READY')
  assert.equal(result.readbackUnverified, true)
}))

test('OPS-06 (1): POST succeeds and GET readback matches exactly', withOpsSession(async () => {
  const saved = makeSaleRecord({ revision: 6 })
  globalThis.fetch = async (url, init) => {
    const s = String(url)
    const method = init?.method ?? 'GET'
    if (method === 'POST' && s.endsWith(`/cruise/${CRUISE_ID}/open-sale`)) return jsonResponse(saved)
    if (method === 'GET' && s.endsWith(`/cruise/${CRUISE_ID}`)) return jsonResponse(saved)
    throw new Error(`Unexpected fetch: ${method} ${s}`)
  }

  const res = await executeOpenSale({
    cruiseId: CRUISE_ID,
    expectedRevision: 5,
    saleScope: 'WHOLE_CRUISE',
    packageIds: [],
    cruisePackageOfferIds: [],
    needsFares: false,
    fingerprint: 'fp-1',
    eventIdentity: EVENT_ID,
  })
  assert.equal(res.outcome, 'CONFIRMED')
  assert.equal(res.record.revision, 6)
}))

test('OPS-06 (2a): POST succeeds and another actor legitimately updates revision while sale decision remains intact', withOpsSession(async () => {
  const saved = makeSaleRecord({ revision: 6 })
  const newer = makeSaleRecord({ revision: 7 })
  globalThis.fetch = async (url, init) => {
    const s = String(url)
    const method = init?.method ?? 'GET'
    if (method === 'POST' && s.endsWith(`/cruise/${CRUISE_ID}/open-sale`)) return jsonResponse(saved)
    if (method === 'GET' && s.endsWith(`/cruise/${CRUISE_ID}`)) return jsonResponse(newer)
    throw new Error(`Unexpected fetch: ${method} ${s}`)
  }

  const res = await executeOpenSale({
    cruiseId: CRUISE_ID,
    expectedRevision: 5,
    saleScope: 'WHOLE_CRUISE',
    packageIds: [],
    cruisePackageOfferIds: [],
    needsFares: false,
    fingerprint: 'fp-1',
    eventIdentity: EVENT_ID,
  })
  assert.equal(res.outcome, 'CONFIRMED_WITH_NEWER_REVISION')
  assert.equal(res.record.revision, 7)
}))

test('OPS-06 (2b): higher revision with stoppedAt reports SUBSEQUENTLY_STOPPED and never claims open sale', withOpsSession(async () => {
  const saved = makeSaleRecord({ revision: 6 })
  const stopped = makeSaleRecord({
    revision: 7,
    stoppedAt: '2026-12-01T01:00:05Z',
    stopReason: 'Weather advisory',
  })
  globalThis.fetch = async (url, init) => {
    const s = String(url)
    const method = init?.method ?? 'GET'
    if (method === 'POST' && s.endsWith(`/cruise/${CRUISE_ID}/open-sale`)) return jsonResponse(saved)
    if (method === 'GET' && s.endsWith(`/cruise/${CRUISE_ID}`)) return jsonResponse(stopped)
    throw new Error(`Unexpected fetch: ${method} ${s}`)
  }

  const res = await executeOpenSale({
    cruiseId: CRUISE_ID,
    expectedRevision: 5,
    saleScope: 'WHOLE_CRUISE',
    packageIds: [],
    cruisePackageOfferIds: [],
    needsFares: false,
    fingerprint: 'fp-1',
    eventIdentity: EVENT_ID,
  })
  assert.equal(res.outcome, 'SUBSEQUENTLY_STOPPED')
  assert.equal(res.record.stoppedAt, '2026-12-01T01:00:05Z')
}))

test('OPS-06 (3): POST succeeds but GET readback fails returns READBACK_UNVERIFIED instead of false 502', withOpsSession(async () => {
  const saved = makeSaleRecord({ revision: 6 })
  globalThis.fetch = async (url, init) => {
    const s = String(url)
    const method = init?.method ?? 'GET'
    if (method === 'POST' && s.endsWith(`/cruise/${CRUISE_ID}/open-sale`)) return jsonResponse(saved)
    if (method === 'GET' && s.endsWith(`/cruise/${CRUISE_ID}`)) return new Response('Timeout', { status: 504 })
    throw new Error(`Unexpected fetch: ${method} ${s}`)
  }

  const res = await executeOpenSale({
    cruiseId: CRUISE_ID,
    expectedRevision: 5,
    saleScope: 'WHOLE_CRUISE',
    packageIds: [],
    cruisePackageOfferIds: [],
    needsFares: false,
    fingerprint: 'fp-1',
    eventIdentity: EVENT_ID,
  })
  assert.equal(res.outcome, 'READBACK_UNVERIFIED')
  assert.equal(res.record.revision, 6)
}))

test('OPS-06 (4): POST lost response but server committed is reconciled via persisted eventIdentity', withOpsSession(async () => {
  const committed = makeSaleRecord({ revision: 6 })
  globalThis.fetch = async (url, init) => {
    const s = String(url)
    const method = init?.method ?? 'GET'
    if (method === 'GET' && s.endsWith(`/cruise/${CRUISE_ID}`)) return jsonResponse(committed)
    throw new Error(`Unexpected fetch: ${method} ${s}`)
  }

  const res = await reconcilePendingOpenSale({
    cruiseId: CRUISE_ID,
    eventIdentity: EVENT_ID,
    saleScope: 'WHOLE_CRUISE',
  })
  assert.equal(res.outcome, 'CONFIRMED')
  assert.equal(res.record.saleEventIdentity, EVENT_ID)
}))

test('OPS-06 (5): readback contradicting eventIdentity or saleScope still throws 502', withOpsSession(async () => {
  const saved = makeSaleRecord({ revision: 6 })
  const conflicting = makeSaleRecord({
    revision: 7,
    saleEventIdentity: 'evt-other-actor',
    saleScope: 'CABIN_ONLY',
  })
  globalThis.fetch = async (url, init) => {
    const s = String(url)
    const method = init?.method ?? 'GET'
    if (method === 'POST' && s.endsWith(`/cruise/${CRUISE_ID}/open-sale`)) return jsonResponse(saved)
    if (method === 'GET' && s.endsWith(`/cruise/${CRUISE_ID}`)) return jsonResponse(conflicting)
    throw new Error(`Unexpected fetch: ${method} ${s}`)
  }

  await assert.rejects(
    () =>
      executeOpenSale({
        cruiseId: CRUISE_ID,
        expectedRevision: 5,
        saleScope: 'WHOLE_CRUISE',
        packageIds: [],
        cruisePackageOfferIds: [],
        needsFares: false,
        fingerprint: 'fp-1',
        eventIdentity: EVENT_ID,
      }),
    (err) => err?.status === 502,
  )
}))

test('OPS-06 (6): retry with same eventIdentity succeeds idempotently', withOpsSession(async () => {
  const sentIdentities = []
  const saved = makeSaleRecord({ revision: 6 })
  let calls = 0
  globalThis.fetch = async (url, init) => {
    const s = String(url)
    const method = init?.method ?? 'GET'
    if (method === 'POST' && s.endsWith(`/cruise/${CRUISE_ID}/open-sale`)) {
      calls += 1
      const body = JSON.parse(String(init?.body ?? '{}'))
      sentIdentities.push(body.eventIdentity)
      if (calls === 1) return new Response('Gateway Timeout', { status: 504 })
      return jsonResponse(saved)
    }
    if (method === 'GET' && s.endsWith(`/cruise/${CRUISE_ID}`)) return jsonResponse(saved)
    throw new Error(`Unexpected fetch: ${method} ${s}`)
  }

  await assert.rejects(() =>
    executeOpenSale({
      cruiseId: CRUISE_ID,
      expectedRevision: 5,
      saleScope: 'WHOLE_CRUISE',
      packageIds: [],
      cruisePackageOfferIds: [],
      needsFares: false,
      fingerprint: 'fp-1',
      eventIdentity: EVENT_ID,
    }),
  )

  const retryResult = await executeOpenSale({
    cruiseId: CRUISE_ID,
    expectedRevision: 5,
    saleScope: 'WHOLE_CRUISE',
    packageIds: [],
    cruisePackageOfferIds: [],
    needsFares: false,
    fingerprint: 'fp-1',
    eventIdentity: EVENT_ID,
  })
  assert.equal(retryResult.outcome, 'CONFIRMED')
  assert.deepEqual(sentIdentities, [EVENT_ID, EVENT_ID])
}))
