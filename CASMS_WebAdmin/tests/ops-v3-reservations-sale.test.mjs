import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  decodeFixedReservations,
  reservationMessage,
} from '../src/domain/service-reservations/model.ts'
import { fixedReservationsApi } from '../src/domain/service-reservations/api.ts'
import { executeOpenSale } from '../src/features/cruises/model/sale-reconciliation.ts'
import { setApiAccessToken } from '../src/shared/api/client.ts'
import { getSessionAccess, setSessionAccess } from '../src/shared/auth/session-access.ts'

const CRUISE_ID = '11111111-1111-4111-8111-111111111111'
const WINDOW_ID = '22222222-2222-4222-8222-222222222222'
const SLOT_ID = '33333333-3333-4333-8333-333333333333'

const currentBeSlot = {
  id: SLOT_ID,
  startsAt: '2030-12-18T02:00:00Z',
  endsAt: '2030-12-18T03:00:00Z',
  timeZoneId: 'Asia/Ho_Chi_Minh',
  capacity: 6,
  reserved: 2,
  remaining: 4,
  status: 'OPEN',
  available: true,
  blocker: null,
}

test('OPS01-OPS05: SlotView without poolCapacity/poolAllocated decodes cleanly; malformed rejected; legacy compatible', () => {
  const [decoded] = decodeFixedReservations([currentBeSlot])
  assert.equal(decoded.id, SLOT_ID)
  assert.equal(decoded.capacity, 6)
  assert.equal(decoded.poolCapacity, null)
  assert.equal(decoded.poolAllocated, false)

  // Preview row without poolCapacity/poolAllocated and null id
  const [preview] = decodeFixedReservations(
    [{ ...currentBeSlot, id: null, reserved: 0, remaining: 6, status: 'PREVIEW', available: false, blocker: 'NOT_GENERATED' }],
    true,
  )
  assert.equal(preview.id, null)
  assert.equal(preview.poolCapacity, null)

  // Legacy response with valid poolCapacity still decodes
  const [legacy] = decodeFixedReservations([{ ...currentBeSlot, poolCapacity: 10, poolAllocated: true }])
  assert.equal(legacy.poolCapacity, 10)
  assert.equal(legacy.poolAllocated, true)

  // Malformed values still rejected
  assert.throws(() => decodeFixedReservations([{ ...currentBeSlot, capacity: 0 }]))
  assert.throws(() => decodeFixedReservations([{ ...currentBeSlot, endsAt: currentBeSlot.startsAt }]))
  assert.throws(() => decodeFixedReservations([{ ...currentBeSlot, poolCapacity: 0 }]))
  assert.throws(() => decodeFixedReservations([{ ...currentBeSlot, poolAllocated: 'yes' }]))
})

test('OPS06-OPS10: generate, regenerate, and setOpen send exact BE payloads and verify readback', async () => {
  const originalFetch = globalThis.fetch
  const previousAccess = getSessionAccess()
  const calls = []
  setApiAccessToken('ops-test-token')
  setSessionAccess({ status: 'ready', roles: ['OPERATIONS_MANAGER'], permissions: ['CRUISE_READ', 'CRUISE_VALIDATE'] })
  try {
    globalThis.fetch = async (url, init) => {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      calls.push({ url: String(url), method: init?.method ?? 'GET', body })
      if (String(url).endsWith('/booking-status')) {
        const nextStatus = body.open ? 'OPEN' : 'CLOSED'
        const nextCap = body.open && body.slotCapacity ? body.slotCapacity : currentBeSlot.capacity
        return new Response(JSON.stringify({
          success: true,
          data: { ...currentBeSlot, capacity: nextCap, remaining: nextCap - currentBeSlot.reserved, status: nextStatus, available: body.open },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      return new Response(JSON.stringify({
        success: true,
        data: [currentBeSlot],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }

    // Normal generate sends regenerate: false
    await fixedReservationsApi.generate(CRUISE_ID, WINDOW_ID, '  Spa tầng 3  ')
    assert.deepEqual(calls.at(-1).body, { location: 'Spa tầng 3', regenerate: false })

    // Regenerate sends regenerate: true
    const regenerated = await fixedReservationsApi.generate(CRUISE_ID, WINDOW_ID, 'Spa tầng 3', true)
    assert.deepEqual(calls.at(-1).body, { location: 'Spa tầng 3', regenerate: true })
    assert.equal(regenerated[0].id, SLOT_ID)

    // Invalid locations rejected before fetch
    await assert.rejects(() => fixedReservationsApi.generate(CRUISE_ID, WINDOW_ID, '   ', true))
    await assert.rejects(() => fixedReservationsApi.generate(CRUISE_ID, WINDOW_ID, 'a'.repeat(251), true))

    // Open sends slotCapacity without poolCapacity
    const opened = await fixedReservationsApi.setOpen(CRUISE_ID, WINDOW_ID, SLOT_ID, { open: true, slotCapacity: 8 })
    assert.deepEqual(calls.at(-1).body, { open: true, slotCapacity: 8 })
    assert.equal('poolCapacity' in calls.at(-1).body, false)
    assert.equal(opened.capacity, 8)
    assert.equal(opened.status, 'OPEN')

    // Close omits slotCapacity and poolCapacity
    const closed = await fixedReservationsApi.setOpen(CRUISE_ID, WINDOW_ID, SLOT_ID, { open: false, slotCapacity: 8 })
    assert.deepEqual(calls.at(-1).body, { open: false })
    assert.equal(closed.status, 'CLOSED')
  } finally {
    globalThis.fetch = originalFetch
    setApiAccessToken(null)
    setSessionAccess(previousAccess)
  }
})

test('OPS11-OPS24: FixedServiceReservations UI contract removes pool input, adds independent regenerate with confirmation, and updates shared-resource copy', () => {
  const ui = readFileSync(new URL('../src/domain/service-reservations/FixedServiceReservations.tsx', import.meta.url), 'utf8')

  // No poolCapacity write UI
  assert.equal(ui.includes('fixed-pool'), false)
  assert.equal(ui.includes('poolCapacity:'), false)

  // Independent regenerate trigger & confirmation modal
  assert.ok(ui.includes('Tái tạo lượt dịch vụ'))
  assert.ok(ui.includes('Xác nhận tái tạo lượt'))
  assert.ok(ui.includes('fixedReservationsApi.generate(cruiseId, window.id, regenerateLocation, true)'))
  assert.ok(ui.includes('Giữ nguyên các lượt đã qua') || ui.includes('giữ nguyên các lượt đã qua'))
  assert.ok(ui.includes('setRosterSlotId(null)'))

  // Updated shared-resource copy
  assert.match(reservationMessage('FIXED_SLOT_SHARED_CAPACITY'), /khu vực hoặc máy POS/)
  assert.doesNotMatch(reservationMessage('FIXED_SLOT_SHARED_CAPACITY'), /poolCapacity/i)
})

test('OPS25-OPS35: CruiseSale CABIN_ONLY copy fixed, CABIN_ONLY open-sale omits fares, and no separate OPS_APPROVED staffing call', async () => {
  const cruiseSale = readFileSync(new URL('../src/features/cruises/components/CruiseSale.tsx', import.meta.url), 'utf8')
  const planReview = readFileSync(new URL('../src/features/cruises/components/CruisePlanReview.tsx', import.meta.url), 'utf8')
  const resumeSale = readFileSync(new URL('../src/features/cruises/components/ResumeSale.tsx', import.meta.url), 'utf8')

  // OPS-04 fixed CABIN_ONLY copy
  assert.ok(cruiseSale.includes("CABIN_ONLY:'Chuyến mở bán phòng độc lập, không bán kèm gói du thuyền.'"))
  assert.equal(cruiseSale.includes("CABIN_ONLY:'Chuyến mở bán các gói du thuyền đã chọn ở trên.'"), false)

  // OPS approval does not make a separate staffingApi transition
  assert.equal(planReview.includes('staffingApi.transition'), false)

  // ResumeSale checks approvedScope and readyStatus === 'READY'
  assert.ok(resumeSale.includes("plan?.readyStatus === 'READY'"))
  assert.ok(resumeSale.includes("approvedUnifiedSaleScope"))

  // executeOpenSale for CABIN_ONLY omits farePackageOfferIds & cruisePackageOfferIds
  const originalFetch = globalThis.fetch
  const previousAccess = getSessionAccess()
  const bodies = []
  setApiAccessToken('ops-test-token')
  setSessionAccess({ status: 'ready', roles: ['OPERATIONS_MANAGER'], permissions: ['CRUISE_READ', 'CRUISE_OPEN_SALE'] })
  try {
    globalThis.fetch = async (url, init) => {
      if (init?.method === 'POST') {
        bodies.push(JSON.parse(String(init.body)))
        return new Response(JSON.stringify({
          success: true,
          data: {
            cruiseId: CRUISE_ID,
            revision: 8,
            status: 'PUBLISHED',
            saleScope: 'CABIN_ONLY',
            openedForSaleAt: '2027-05-10T08:00:00Z',
            saleEventIdentity: 'evt-1',
          },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      if (String(url).endsWith(`/cruise/${CRUISE_ID}`)) {
        return new Response(JSON.stringify({
          success: true,
          data: {
            cruiseId: CRUISE_ID,
            revision: 8,
            status: 'PUBLISHED',
            saleScope: 'CABIN_ONLY',
            openedForSaleAt: '2027-05-10T08:00:00Z',
            saleEventIdentity: 'evt-1',
            stoppedAt: null,
          },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      return new Response(JSON.stringify({ success: true, data: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }

    const res = await executeOpenSale({
      cruiseId: CRUISE_ID,
      expectedRevision: 7,
      saleScope: 'CABIN_ONLY',
      packageIds: [],
      cruisePackageOfferIds: [],
      needsFares: false,
      approvedCabinOnly: true,
      unified: true,
      fingerprint: 'fp-8',
      eventIdentity: 'evt-1',
    })
    assert.equal(res.outcome, 'CONFIRMED')
    assert.equal('farePackageOfferIds' in bodies[0], false)
    assert.equal('cruisePackageOfferIds' in bodies[0], false)
    assert.equal(bodies[0].saleScope, 'CABIN_ONLY')
  } finally {
    globalThis.fetch = originalFetch
    setApiAccessToken(null)
    setSessionAccess(previousAccess)
  }
})
