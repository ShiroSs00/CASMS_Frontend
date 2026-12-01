import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mainflowApi } from '../src/features/cruises/api/mainflow-api'
import { setApiAccessToken } from '../src/shared/api/client'
import { getSessionAccess, setSessionAccess } from '../src/shared/auth/session-access'

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify({ success: status < 400, data }), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function makePlan(overrides = {}) {
  return {
    cruiseId: 'cruise-crm2',
    revision: 4,
    submittedRevision: null,
    cruiseCode: 'CR-005',
    cruiseName: 'Ha Long Dossier',
    shipId: 'ship-1',
    shipName: 'OceVie 01',
    departureDatetime: '2027-01-15T01:00:00Z',
    submittedByName: null,
    planStatus: 'DRAFT',
    submittedBy: null,
    submittedAt: null,
    reviewedBy: null,
    reviewedAt: null,
    reason: null,
    submittedSnapshot: null,
    fingerprint: 'fp-123',
    readyStatus: 'NOT_READY',
    readyBy: null,
    readyAt: null,
    planBlockers: [],
    readyBlockers: [],
    allowedActions: ['SUBMIT'],
    windows: {
      expectedRevision: 4,
      bookingOpensAt: '2026-12-01T00:00:00Z',
      bookingClosesAt: '2027-01-10T00:00:00Z',
      guidanceOpensAt: '2027-01-11T00:00:00Z',
      guidanceClosesAt: '2027-01-14T00:00:00Z',
    },
    ...overrides,
  }
}

function withCrmSession(fn) {
  return async () => {
    const prevFetch = globalThis.fetch
    const prevAccess = getSessionAccess()
    setApiAccessToken('tok-crm2')
    setSessionAccess({
      status: 'ready',
      userId: 'crm-1',
      roles: ['CRUISE_MANAGER'],
      permissions: [
        'CRUISE_READ',
        'CRUISE_UPDATE_DRAFT',
        'CRUISE_PREPARATION_READ',
        'CRUISE_PREPARATION_SUBMIT',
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

test('CRM2-08: submit succeeds when another actor legitimately advances plan between POST and GET readback', withCrmSession(async () => {
  const draft = makePlan({ revision: 4, planStatus: 'DRAFT' })
  const submitted = makePlan({
    revision: 5,
    submittedRevision: 5,
    planStatus: 'SUBMITTED',
    submittedAt: '2026-12-01T00:00:00Z',
    allowedActions: ['WITHDRAW'],
  })
  const opsApproved = makePlan({
    revision: 6,
    submittedRevision: 5,
    planStatus: 'APPROVED',
    submittedAt: '2026-12-01T00:00:00Z',
    reviewedAt: '2026-12-01T00:00:02Z',
    allowedActions: ['SET_READY'],
  })

  globalThis.fetch = async (url, init) => {
    const s = String(url)
    const method = init?.method ?? 'GET'
    if (method === 'POST' && s.endsWith('/cruise-plans/cruise-crm2/submit')) {
      return jsonResponse(submitted)
    }
    if (method === 'GET' && s.endsWith('/cruise-plans/cruise-crm2')) {
      return jsonResponse(opsApproved)
    }
    if (method === 'GET' && s.includes('/preparation')) {
      return jsonResponse({
        cruiseId: 'cruise-crm2',
        coordinatorUserId: 'crm-1',
        sections: [
          {
            sectionCode: 'ITINERARY',
            sectionName: 'Lịch trình',
            ownerRole: 'CRUISE_MANAGER',
            status: 'CONFIRMED',
            revision: 2,
            evidence: 'OPS confirmed',
            allowedActions: [],
          },
        ],
      })
    }
    throw new Error(`Unexpected fetch: ${method} ${s}`)
  }

  const result = await mainflowApi.action(draft, 'submit', '', {
    preparationEvidence: 'CRM submitted',
    preparationRevisions: { ITINERARY: 1 },
    pendingPreparationCodes: ['ITINERARY'],
  })
  assert.equal(result.revision, 6)
  assert.equal(result.planStatus, 'APPROVED')
  assert.equal(result.subsequentlyUpdated, true)
}))

test('CRM2-08: readback regression (lower revision than POST response) still rejects with 502', withCrmSession(async () => {
  const draft = makePlan({ revision: 4, planStatus: 'DRAFT' })
  const submitted = makePlan({ revision: 5, submittedRevision: 5, planStatus: 'SUBMITTED' })
  const staleReadback = makePlan({ revision: 4, planStatus: 'DRAFT' })

  globalThis.fetch = async (url, init) => {
    const s = String(url)
    const method = init?.method ?? 'GET'
    if (method === 'POST' && s.endsWith('/cruise-plans/cruise-crm2/submit')) return jsonResponse(submitted)
    if (method === 'GET' && s.endsWith('/cruise-plans/cruise-crm2')) return jsonResponse(staleReadback)
    throw new Error(`Unexpected fetch: ${method} ${s}`)
  }

  await assert.rejects(
    () => mainflowApi.action(draft, 'submit', '', {
      preparationEvidence: 'CRM submitted',
      preparationRevisions: {},
      pendingPreparationCodes: [],
    }),
    err => err?.status === 502,
  )
}))

test('CRM2-08: confirmed POST returns saved plan when follow-up GET fails transiently', withCrmSession(async () => {
  const draft = makePlan({ revision: 4, planStatus: 'DRAFT' })
  const submitted = makePlan({
    revision: 5,
    submittedRevision: 5,
    planStatus: 'SUBMITTED',
    submittedAt: '2026-12-01T00:00:00Z',
    allowedActions: ['WITHDRAW'],
  })

  globalThis.fetch = async (url, init) => {
    const s = String(url)
    const method = init?.method ?? 'GET'
    if (method === 'POST' && s.endsWith('/cruise-plans/cruise-crm2/submit')) return jsonResponse(submitted)
    if (method === 'GET' && s.endsWith('/cruise-plans/cruise-crm2')) {
      return new Response('Service Unavailable', { status: 503 })
    }
    throw new Error(`Unexpected fetch: ${method} ${s}`)
  }

  const result = await mainflowApi.action(draft, 'submit', '', {
    preparationEvidence: 'CRM submitted',
    preparationRevisions: {},
    pendingPreparationCodes: [],
  })
  assert.equal(result.revision, 5)
  assert.equal(result.planStatus, 'SUBMITTED')
}))

test('CRM2-08: windows PUT succeeds when another actor advances revision before GET readback', withCrmSession(async () => {
  const draft = makePlan({ revision: 4 })
  const nextWindows = {
    expectedRevision: 4,
    bookingOpensAt: '2026-12-02T00:00:00Z',
    bookingClosesAt: '2027-01-10T00:00:00Z',
    guidanceOpensAt: '2027-01-11T00:00:00Z',
    guidanceClosesAt: '2027-01-14T00:00:00Z',
  }
  const saved = makePlan({ revision: 5, windows: { ...nextWindows, expectedRevision: 5 } })
  const newer = makePlan({ revision: 6, windows: { ...nextWindows, expectedRevision: 6 } })

  globalThis.fetch = async (url, init) => {
    const s = String(url)
    const method = init?.method ?? 'GET'
    if (method === 'PUT' && s.endsWith('/cruise-plans/cruise-crm2/windows')) return jsonResponse(saved)
    if (method === 'GET' && s.endsWith('/cruise-plans/cruise-crm2')) return jsonResponse(newer)
    throw new Error(`Unexpected fetch: ${method} ${s}`)
  }

  const result = await mainflowApi.windows(draft, nextWindows)
  assert.equal(result.revision, 6)
  assert.equal(result.subsequentlyUpdated, true)
}))
