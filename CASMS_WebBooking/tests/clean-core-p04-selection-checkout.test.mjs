import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { CleanCoreApiError, parseCleanCoreHttpError } from '../src/shared/api/clean-core-errors.ts'
import {
  bookingSelectionReducer,
  createEmptyBookingSelection,
  suggestCabinAllocation,
  validateCheckoutForm,
  validatePassengerSlot,
  validateSelectionForQuote,
} from '../src/features/booking/lib/booking-selection.ts'
import {
  activateCleanCorePassengerByPhone,
  changeCleanCorePassword,
  registerCleanCorePassengerByPhone,
  requestCleanCoreForgotPassword,
  resetCleanCorePassword,
  safeCleanCoreCustomerNextPath,
} from '../src/features/customer-auth/clean-core/clean-core-customer-iam.ts'
import { clearCleanCoreSession, setCleanCoreAccessToken } from '../src/shared/api/clean-core-session.ts'
import { updatePassengerProfile } from '../src/features/booking/api/clean-core-passenger-api.ts'
import { isoDateToVnDisplay, parseVnDisplayToIso } from '../src/shared/lib/clean-core-date-input.ts'
import { CLEAN_CORE_COUNTRIES, getCleanCoreCountryLabel } from '../src/shared/lib/clean-core-countries.ts'

const fixtures = JSON.parse(
  readFileSync(new URL('./fixtures/p04-public-api-fixtures.json', import.meta.url), 'utf8'),
)

const CRUISE_ID = fixtures.cases.detail.response.id
const PKG_ID = fixtures.cases.quote.request.servicePackageId
const CABINS = fixtures.cases.available.response.cabins

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

test('T06 & T08: Multi-cabin 2+1 allocation, move passenger between rooms, stale quote discarded, inventory reconcile', () => {
  let state = createEmptyBookingSelection(CRUISE_ID)
  state = bookingSelectionReducer(state, { type: 'SET_TOTAL_PASSENGERS', totalPassengers: 3 })
  state = bookingSelectionReducer(state, { type: 'SET_PACKAGE', servicePackageId: PKG_ID })
  state = bookingSelectionReducer(state, { type: 'ADD_CABIN', cabin: CABINS[0], passengerCount: 2 })
  state = bookingSelectionReducer(state, { type: 'ADD_CABIN', cabin: CABINS[1], passengerCount: 1 })

  const check = validateSelectionForQuote(state, 19)
  assert.equal(check.valid, true)
  assert.equal(check.assignedCount, 3)

  // Stale quote with older selectionVersion MUST be discarded
  const oldVersion = state.selectionVersion
  state = bookingSelectionReducer(state, { type: 'SET_PACKAGE', servicePackageId: 'f0d57b10-b60f-5ddb-b230-8fcc165e29b2' })
  const afterStale = bookingSelectionReducer(state, {
    type: 'SET_QUOTE',
    quote: fixtures.cases.quote.response,
    forVersion: oldVersion,
  })
  assert.equal(afterStale.quote, null)

  // Move passenger from room 0 (2 pax) to room 1 (1 pax -> 2 pax) preserves entered name & invalidates quote
  const firstSlotId = state.passengers[0].slotId
  state = bookingSelectionReducer(state, {
    type: 'UPDATE_PASSENGER',
    slotId: firstSlotId,
    patch: { fullName: 'Nguyễn Văn A', dateOfBirth: '1990-05-12', nationality: 'VN' },
  })
  state = bookingSelectionReducer(state, {
    type: 'MOVE_PASSENGER_TO_ROOM',
    slotId: firstSlotId,
    targetCabinId: CABINS[1].cruiseCabinId,
  })
  const movedSlot = state.passengers.find(p => p.slotId === firstSlotId)
  assert.equal(movedSlot?.fullName, 'Nguyễn Văn A')
  assert.equal(movedSlot?.cruiseCabinId, CABINS[1].cruiseCabinId)
  assert.equal(state.rooms.find(r => r.cruiseCabinId === CABINS[0].cruiseCabinId)?.passengerCount, 1)
  assert.equal(state.rooms.find(r => r.cruiseCabinId === CABINS[1].cruiseCabinId)?.passengerCount, 2)

  // Suggestion proposes valid split for 3 passengers
  const proposal = suggestCabinAllocation(CABINS, 3, 19)
  assert.ok(proposal && proposal.reduce((s, r) => s + r.passengerCount, 0) === 3)

  // Reconcile removes unavailable cabin while preserving entered passenger data in unassignedPassengers
  state = bookingSelectionReducer(state, {
    type: 'RECONCILE_INVENTORY',
    availableCabins: [CABINS[0]], // CABINS[1] disappeared
  })
  assert.equal(state.rooms.length, 1)
  assert.ok(state.unassignedPassengers.some(p => p.fullName === 'Nguyễn Văn A'))
})

test('T09: safeCleanCoreCustomerNextPath allows valid internal UUID routes and blocks open redirects/sensitive params', () => {
  assert.equal(safeCleanCoreCustomerNextPath(`/cruises/${CRUISE_ID}/checkout`), `/cruises/${CRUISE_ID}/checkout`)
  assert.equal(safeCleanCoreCustomerNextPath(`/cruises/${CRUISE_ID}`), `/cruises/${CRUISE_ID}`)
  assert.equal(safeCleanCoreCustomerNextPath(`/my-bookings/${CRUISE_ID}`), `/my-bookings/${CRUISE_ID}`)
  assert.equal(safeCleanCoreCustomerNextPath(`/my-trips/${CRUISE_ID}`), `/my-trips/${CRUISE_ID}`)
  assert.equal(safeCleanCoreCustomerNextPath('/profile'), '/profile')
  assert.equal(safeCleanCoreCustomerNextPath('/cruises?passengers=3&sort=PRICE_ASC'), '/cruises?passengers=3&sort=PRICE_ASC')

  // Reject unsafe paths
  assert.equal(safeCleanCoreCustomerNextPath('https://evil.example/cruises'), '/my-bookings')
  assert.equal(safeCleanCoreCustomerNextPath('//evil.example/cruises'), '/my-bookings')
  assert.equal(safeCleanCoreCustomerNextPath('/cruises/not-a-uuid/checkout'), '/my-bookings')
  assert.equal(safeCleanCoreCustomerNextPath('/cruises?email=a@b.com'), '/my-bookings')
  assert.equal(safeCleanCoreCustomerNextPath('/my-bookings?next=/profile'), '/my-bookings')
  assert.equal(safeCleanCoreCustomerNextPath('/cruises#frag'), '/my-bookings')
})

test('T10: Phone registration 201, phone activation 204, forgot/reset/change password & profile revision 409', async () => {
  const reg = await registerCleanCorePassengerByPhone({
    phone: '0901234567',
    password: 'StrongPassword123!',
    fetchImpl: async (url, init) => {
      assert.equal(url, '/api/auth/register-phone')
      assert.equal(init.method, 'POST')
      return jsonResponse({
        userId: '11111111-1111-4111-8111-111111111111',
        username: '84901234567',
        normalizedPhone: '+84901234567',
        phoneVerified: false,
      }, 201)
    },
  })
  assert.equal(reg.phoneVerified, false)

  await activateCleanCorePassengerByPhone({
    phone: '0901234567',
    otpCode: '123456',
    password: 'NewStrongPassword123!',
    fetchImpl: async (url, init) => {
      assert.equal(url, '/api/auth/activate-passenger')
      assert.deepEqual(JSON.parse(init.body), {
        phone: '0901234567',
        otpCode: '123456',
        password: 'NewStrongPassword123!',
      })
      return new Response(null, { status: 204 })
    },
  })

  const forgot = await requestCleanCoreForgotPassword({
    phone: '0901234567',
    fetchImpl: async () => jsonResponse({ accepted: true, message: 'Nếu tài khoản tồn tại, mã đã được gửi.' }),
  })
  assert.equal(forgot.accepted, true)

  await resetCleanCorePassword({
    phone: '0901234567',
    code: '654321',
    newPassword: 'ResetPassword123!',
    fetchImpl: async (url, init) => {
      assert.equal(url, '/api/auth/reset-password')
      assert.deepEqual(JSON.parse(init.body), {
        phone: '0901234567',
        code: '654321',
        newPassword: 'ResetPassword123!',
      })
      return new Response(null, { status: 204 })
    },
  })

  setCleanCoreAccessToken('test-token')
  try {
    await changeCleanCorePassword({
      currentPassword: 'ResetPassword123!',
      newPassword: 'ChangedPassword123!',
      fetchImpl: async (url, init) => {
        assert.equal(url, '/api/auth/change-password')
        assert.equal(init.headers.Authorization, 'Bearer test-token')
        return new Response(null, { status: 204 })
      },
    })

    // Stale profile revision returns 409
    await assert.rejects(
      () =>
        updatePassengerProfile({
          body: { revision: 1, fullName: 'Nguyễn Thị B' },
          fetchImpl: async () => jsonResponse({ status: 409, error: 'Conflict' }, 409),
        }),
      err => err instanceof CleanCoreApiError && err.status === 409,
    )
  } finally {
    clearCleanCoreSession()
  }
})

test('T11: Passenger validation rejects future/non-existent DOB and bad nationality, keeps CCCD/phone optional', () => {
  const futureErr = validatePassengerSlot(
    { fullName: 'Khách A', dateOfBirth: '2099-01-01', nationality: 'VN' },
    '2026-12-20',
  )
  assert.ok(futureErr.dateOfBirth)

  const invalidCalendarErr = validatePassengerSlot(
    { fullName: 'Khách A', dateOfBirth: '2024-02-30', nationality: 'VN' },
    '2026-12-20',
  )
  assert.ok(invalidCalendarErr.dateOfBirth)

  const okMinimal = validatePassengerSlot(
    { fullName: 'Khách A', dateOfBirth: '1995-04-10', nationality: 'VN' },
    '2026-12-20',
  )
  assert.deepEqual(okMinimal, {})

  let state = createEmptyBookingSelection(CRUISE_ID)
  state = bookingSelectionReducer(state, { type: 'SET_TOTAL_PASSENGERS', totalPassengers: 1 })
  state = bookingSelectionReducer(state, { type: 'SET_PACKAGE', servicePackageId: PKG_ID })
  state = bookingSelectionReducer(state, { type: 'ADD_CABIN', cabin: CABINS[0], passengerCount: 1 })
  state = bookingSelectionReducer(state, {
    type: 'UPDATE_PASSENGER',
    slotId: state.passengers[0].slotId,
    patch: { fullName: 'Khách kiểm thử', dateOfBirth: '1995-04-10', nationality: 'VN' },
  })
  const checkoutResult = validateCheckoutForm(state, '2026-12-20')
  assert.equal(checkoutResult.valid, true)

  // R2-03: APPLY_PROFILE_TO_PASSENGER fills empty fields only and NEVER overwrites user-entered name
  const withProfile = bookingSelectionReducer(state, {
    type: 'APPLY_PROFILE_TO_PASSENGER',
    slotId: state.passengers[0].slotId,
    profile: {
      userId: '11111111-1111-4111-8111-111111111111',
      username: 'pax_demo',
      normalizedPhone: '+84901234567',
      phoneVerified: true,
      fullName: 'Tên Từ Hồ Sơ',
      dateOfBirth: '1988-01-01',
      nationality: 'VN',
      personalEmail: 'profile@example.invalid',
      emailVerified: false,
      revision: 1,
    },
  })
  assert.equal(withProfile.passengers[0].fullName, 'Khách kiểm thử')
  assert.equal(withProfile.passengers[0].contactPhone, '+84901234567')

  // R13: dd/MM/yyyy conversion is timezone-independent and rejects invalid calendar dates
  assert.equal(isoDateToVnDisplay('1995-04-10'), '10/04/1995')
  assert.equal(parseVnDisplayToIso('10/04/1995'), '1995-04-10')
  assert.equal(parseVnDisplayToIso('30/02/2024'), null)
  assert.equal(getCleanCoreCountryLabel('VN'), 'Việt Nam')
  assert.ok(CLEAN_CORE_COUNTRIES.length >= 10)
})

test('BE-H07 & BE-H03 sync: deckCode/deckName propagate through selection, suggestion, reconcile & shared conflict codes map cleanly', () => {
  const withDeck = {
    ...CABINS[0],
    deckCode: 'D1',
    deckName: 'Boong 1',
  }
  const s0 = createEmptyBookingSelection(CRUISE_ID)
  const s1 = bookingSelectionReducer(s0, { type: 'ADD_CABIN', cabin: withDeck, passengerCount: 2 })
  assert.equal(s1.rooms[0].deckCode, 'D1')
  assert.equal(s1.rooms[0].deckName, 'Boong 1')

  const suggested = suggestCabinAllocation([withDeck], 2, 10)
  assert.ok(suggested && suggested.length === 1)
  assert.equal(suggested[0].deckCode, 'D1')
  assert.equal(suggested[0].deckName, 'Boong 1')

  const s2 = bookingSelectionReducer(s1, {
    type: 'RECONCILE_INVENTORY',
    availableCabins: [{ ...withDeck, deckCode: 'D2', deckName: 'Boong 2', approvedRoomPriceVnd: withDeck.approvedRoomPriceVnd + 100000 }],
  })
  assert.equal(s2.rooms[0].deckCode, 'D2')
  assert.equal(s2.rooms[0].deckName, 'Boong 2')

  const revErr = parseCleanCoreHttpError(
    409,
    JSON.stringify({ status: 409, error: 'Conflict', code: 'REVISION_CONFLICT', field: 'revision' }),
    'application/json',
  )
  assert.equal(revErr.code, 'REVISION_CONFLICT')
  assert.match(revErr.message, /tải lại thông tin mới nhất/i)

  const stateErr = parseCleanCoreHttpError(
    409,
    JSON.stringify({ status: 409, error: 'Conflict', code: 'INVALID_STATE_TRANSITION', field: 'status' }),
    'application/json',
  )
  assert.equal(stateErr.code, 'INVALID_STATE_TRANSITION')
  assert.match(stateErr.message, /trạng thái hiện tại không cho phép/i)
})
