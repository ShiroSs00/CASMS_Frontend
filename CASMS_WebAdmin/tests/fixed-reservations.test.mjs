import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decodeFixedReservations, decodeRosterPage, canRecordNoShow, rosterStatusLabel, reservationMessage, reservationSummary } from '../src/domain/service-reservations/model.ts'
import { emptyCatalogDraft, validateCatalogDraft, serializeCatalogDraft } from '../src/features/service-packages/model/catalog-editor.ts'
import { apiPermissionRequirement, hasPermissions } from '../src/shared/auth/permission-policy.ts'

const slot = { id:'slot-1', startsAt:'2030-12-18T02:00:00Z', endsAt:'2030-12-18T03:00:00Z', timeZoneId:'Asia/Ho_Chi_Minh', capacity:3, reserved:2, remaining:1, status:'OPEN', available:true, blocker:null, poolCapacity:5, poolAllocated:true }
test('admin accepts actual new contract without old serviceId/revision/location fields', () => {
  assert.equal(decodeFixedReservations([slot])[0].remaining, 1)
  for (const status of ['DRAFT','CLOSED']) assert.equal(decodeFixedReservations([{...slot,status,available:false,blocker:status}])[0].status,status)
})
test('preview allows null identity; saved list rejects it', () => {
  const preview = {...slot,id:null,status:'PREVIEW',reserved:0,remaining:3,available:false,blocker:'NOT_GENERATED'}
  assert.equal(decodeFixedReservations([preview],true)[0].id,null)
  assert.throws(()=>decodeFixedReservations([preview]))
})
test('bad timezone, capacity, remaining, duplicate identity and dates fail visibly', () => {
  for(const patch of [{timeZoneId:'not/a/zone'},{remaining:4},{capacity:-1},{reserved:1.5},{endsAt:'invalid'},{endsAt:slot.startsAt},{available:'yes'},{poolCapacity:0}]) assert.throws(()=>decodeFixedReservations([{...slot,...patch}]))
  assert.throws(()=>decodeFixedReservations([slot,slot]))
})
test('over-reserved legacy data is visible with zero remaining rather than hidden', () => {
  assert.equal(decodeFixedReservations([{...slot,reserved:4,remaining:0,available:false,blocker:'FULL'}])[0].reserved,4)
})
test('summary keeps held places separate from accepting slots', () => {
  assert.deepEqual(reservationSummary([slot,{...slot,id:'slot-2',status:'CLOSED',available:false}]), {slots:2,seats:6,reserved:4,accepting:1})
})
test('business copy directs action without exposing internal codes', () => {
  assert.match(reservationMessage('FIXED_SLOT_PLACEMENT_REQUIRED'),/Quản lý tàu/)
  assert.match(reservationMessage('FIXED_SLOT_SHARED_CAPACITY'),/khu vực.*POS.*trong khoảng giờ/)
  assert.doesNotMatch(reservationMessage('UNKNOWN_SERVER_CODE'),/UNKNOWN_SERVER_CODE/)
})
test('fixed-slot writes require OPS and validation permission; legacy ASM does not gain access', () => {
  const route='/cruise-plans/cruise/operational-windows/window/reservation-slots/slot/booking-status'
  const requirement=apiPermissionRequirement(route,'PUT')
  assert.equal(hasPermissions({status:'ready',roles:['OPERATIONS_MANAGER'],permissions:['CRUISE_VALIDATE']},requirement),true)
  assert.equal(hasPermissions({status:'ready',roles:['ACTIVITY_SERVICE_MANAGER'],permissions:['CRUISE_VALIDATE']},requirement),false)
  assert.equal(hasPermissions({status:'ready',roles:['OPERATIONS_MANAGER'],permissions:['CRUISE_READ']},requirement),false)
})
test('scheduled service cannot be saved without duration/capacity and zero notice is retained', () => {
  const draft={...emptyCatalogDraft,name:'Spa',type:'SPA',requiresSchedule:'true'}
  assert.ok(validateCatalogDraft('services',draft).durationMinutes)
  assert.ok(validateCatalogDraft('services',draft).capacity)
  const valid={...draft,durationMinutes:'60',capacity:'3',advanceNoticeMinutes:'0'}
  assert.equal(validateCatalogDraft('services',valid).durationMinutes,undefined)
  assert.equal(serializeCatalogDraft('services',valid).advanceNoticeMinutes,0)
  assert.ok(validateCatalogDraft('services',{...valid,advanceNoticeMinutes:'-1'}).advanceNoticeMinutes)
})

test('roster decoder accepts NO_SHOW with noShowAt and snapshot unit; status label is distinct', () => {
  const page = decodeRosterPage({
    content: [{
      id: 'req-1', passengerId: 'pax-1', serviceId: 'svc-1', scheduleId: 'slot-1',
      bookingId: 'bk-1', bookingPassengerId: 'bp-1', quantity: 2, unitPriceSnapshot: 500000,
      currencySnapshot: 'VND', note: null, status: 'NO_SHOW', assignedUserId: 'staff-1',
      requestTime: '2030-12-18T01:00:00Z', completedAt: null, noShowAt: '2030-12-18T03:05:00Z',
      usageMode: 'PRE_CRUISE', fareBenefitSnapshotId: 'grant-1', fulfilledQuantity: 2,
      fulfillmentUnitCode: 'SESSION_OLD', serviceName: 'Spa', passengerName: 'Nguyen Van A',
      bookingReference: 'BK-001', cruiseName: 'Cruise 1', shipName: 'Ship 1',
      scheduledStart: '2030-12-18T02:00:00Z', scheduledEnd: '2030-12-18T03:00:00Z',
      location: 'Deck 3', unitCode: 'SESSION_OLD',
    }],
    totalElements: 1, totalPages: 1, number: 0, size: 20,
  })
  assert.equal(page.content[0].status, 'NO_SHOW')
  assert.equal(page.content[0].noShowAt, '2030-12-18T03:05:00Z')
  assert.equal(page.content[0].fulfillmentUnitCode, 'SESSION_OLD')
  assert.equal(rosterStatusLabel('NO_SHOW'), 'Khách không đến · Đã tính quyền lợi')
  assert.notEqual(rosterStatusLabel('NO_SHOW'), rosterStatusLabel('COMPLETED'))
  assert.notEqual(rosterStatusLabel('NO_SHOW'), rosterStatusLabel('CANCELLED'))
})

test('canRecordNoShow only allows REQUESTED/ACCEPTED after slot end', () => {
  const endsAt = '2030-12-18T03:00:00Z'
  const before = Date.parse('2030-12-18T02:59:59Z')
  const after = Date.parse('2030-12-18T03:00:01Z')
  assert.equal(canRecordNoShow({ status: 'REQUESTED' }, endsAt, before), false)
  assert.equal(canRecordNoShow({ status: 'REQUESTED' }, endsAt, after), true)
  assert.equal(canRecordNoShow({ status: 'ACCEPTED' }, endsAt, after), true)
  for (const s of ['IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'REJECTED', 'NO_SHOW']) {
    assert.equal(canRecordNoShow({ status: s }, endsAt, after), false)
  }
})

test('Phase 05 roster and no-show permissions match BE contract without opening ASM/CRM', () => {
  const rosterReq = apiPermissionRequirement('/servicepackage/cruises/c1/schedules/s1/requests', 'GET')
  const noShowReq = apiPermissionRequirement('/servicepackage/cruises/c1/schedules/s1/requests/r1/no-show', 'POST')
  assert.equal(hasPermissions({ status: 'ready', roles: ['OPERATIONS_MANAGER'], permissions: ['SERVICE_REQUEST_READ'] }, rosterReq), true)
  assert.equal(hasPermissions({ status: 'ready', roles: ['ONBOARD_STAFF'], permissions: ['SERVICE_REQUEST_READ'] }, rosterReq), true)
  assert.equal(hasPermissions({ status: 'ready', roles: ['ACTIVITY_SERVICE_MANAGER'], permissions: ['SERVICE_REQUEST_READ'] }, rosterReq), false)
  assert.equal(hasPermissions({ status: 'ready', roles: ['OPERATIONS_MANAGER'], permissions: ['SERVICE_REQUEST_EXECUTE'] }, noShowReq), true)
  assert.equal(hasPermissions({ status: 'ready', roles: ['OPERATIONS_MANAGER'], permissions: ['SERVICE_REQUEST_READ'] }, noShowReq), false)
  assert.equal(hasPermissions({ status: 'ready', roles: ['CRUISE_MANAGER'], permissions: ['SERVICE_REQUEST_EXECUTE'] }, noShowReq), false)
})

test('Phase 05 business error codes map to actionable Vietnamese copy without exposing raw codes', () => {
  for (const code of [
    'SERVICE_BOOKING_NOT_OPEN', 'SERVICE_NO_SHOW_TOO_EARLY', 'SERVICE_NO_SHOW_INVALID_STATE',
    'SERVICE_ASSIGNEE_REQUIRED', 'SERVICE_ASSIGNEE_INELIGIBLE', 'SERVICE_START_NOT_ALLOWED', 'SERVICE_START_OUTSIDE_WINDOW',
  ]) {
    const copy = reservationMessage(code)
    assert.ok(copy.length > 20)
    assert.doesNotMatch(copy, new RegExp(code))
  }
})
