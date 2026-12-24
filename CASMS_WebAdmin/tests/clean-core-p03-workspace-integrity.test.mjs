import test from 'node:test'
import assert from 'node:assert/strict'
import { clearCleanCoreSession, setCleanCoreAccessToken } from '../src/shared/api/clean-core-session.ts'
import { listAllAuthorizedShips } from '../src/features/fleet-clean-core/fleet-api.ts'
import {
  getActiveReturnedPlanEvent,
  isReturnedReviewDecision,
} from '../src/features/planning-clean-core/planning-integrity.ts'

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function makeShip(i) {
  const id = `10000000-0000-4000-8000-${String(1000 + i).padStart(12, '0')}`
  return {
    id,
    code: `OV-SH-${String(i).padStart(3, '0')}`,
    name: `OceVie Ship ${i}`,
    modelVersionId: '10000000-0000-4000-8000-000000009001',
    registrationNumber: `VN-${i}`,
    registrationCountry: 'VN',
    operatingCapacity: 40,
    status: 'ACTIVE',
    revision: 1,
    decommissionReason: null,
  }
}

test('B01 SHIP-01..04: listAllAuthorizedShips paginates beyond page 1 and returns all 63 ships in stable order', async () => {
  setCleanCoreAccessToken('tok-b01')
  try {
    const all63 = Array.from({ length: 63 }, (_, idx) => makeShip(idx + 1))
    const pagesRequested = []
    const loaded = await listAllAuthorizedShips({
      fetchImpl: async url => {
        const u = new URL(String(url), 'http://localhost')
        const page = Number(u.searchParams.get('page') ?? 0)
        const size = Number(u.searchParams.get('size') ?? 50)
        pagesRequested.push(`${page}:${size}`)
        const slice = all63.slice(page * size, page * size + size)
        return jsonResponse({ items: slice, total: 63, page, size })
      },
    })
    assert.deepEqual(pagesRequested, ['0:50', '1:50'])
    assert.equal(loaded.length, 63)
    assert.equal(loaded[0].code, 'OV-SH-001')
    assert.equal(loaded[49].code, 'OV-SH-050')
    assert.equal(loaded[50].code, 'OV-SH-051')
    assert.equal(loaded[62].code, 'OV-SH-063')
  } finally {
    clearCleanCoreSession()
  }
})

test('B01 SHIP-07..09: listAllAuthorizedShips handles empty fleet and throws explicit error on page-2 failure', async () => {
  setCleanCoreAccessToken('tok-b01-err')
  try {
    const empty = await listAllAuthorizedShips({
      fetchImpl: async () => jsonResponse({ items: [], total: 0, page: 0, size: 50 }),
    })
    assert.equal(empty.length, 0)

    const all63 = Array.from({ length: 63 }, (_, idx) => makeShip(idx + 1))
    await assert.rejects(
      () =>
        listAllAuthorizedShips({
          fetchImpl: async url => {
            const u = new URL(String(url), 'http://localhost')
            const page = Number(u.searchParams.get('page') ?? 0)
            if (page === 1) return jsonResponse({ code: 'INTERNAL_ERROR', message: 'Page 2 failed' }, 500)
            return jsonResponse({ items: all63.slice(0, 50), total: 63, page: 0, size: 50 })
          },
        }),
      err => err.status === 500,
    )
  } finally {
    clearCleanCoreSession()
  }
})

test('B10 RET-01..10: getActiveReturnedPlanEvent recognizes RETURNED & legacy REJECTED only on DRAFT with non-blank reason', () => {
  assert.equal(isReturnedReviewDecision('RETURNED'), true)
  assert.equal(isReturnedReviewDecision('REJECTED'), true)
  assert.equal(isReturnedReviewDecision('APPROVED'), false)
  assert.equal(isReturnedReviewDecision('SUBMITTED'), false)

  const returnedEv = {
    id: 'ev-1',
    cruiseId: 'c-1',
    decision: 'RETURNED',
    actorUserId: 'u-ops',
    reviewedRevision: 1,
    reason: 'Cần bổ sung chi phí nhiên liệu.',
    createdAt: '2026-12-22T03:00:00Z',
  }
  assert.deepEqual(
    getActiveReturnedPlanEvent({ status: 'DRAFT', latestReviewEvent: returnedEv }),
    returnedEv,
  )

  // Legacy REJECTED still supported on DRAFT
  const legacyEv = { ...returnedEv, decision: 'REJECTED' }
  assert.deepEqual(
    getActiveReturnedPlanEvent({ status: 'DRAFT', latestReviewEvent: legacyEv }),
    legacyEv,
  )

  // After resubmission (PENDING_APPROVAL or APPROVED), old return reason must NOT show as active banner
  assert.equal(
    getActiveReturnedPlanEvent({ status: 'PENDING_APPROVAL', latestReviewEvent: returnedEv }),
    null,
  )
  assert.equal(
    getActiveReturnedPlanEvent({ status: 'APPROVED', latestReviewEvent: returnedEv }),
    null,
  )

  // Blank/whitespace reason is ignored
  assert.equal(
    getActiveReturnedPlanEvent({ status: 'DRAFT', latestReviewEvent: { ...returnedEv, reason: '   ' } }),
    null,
  )
})
