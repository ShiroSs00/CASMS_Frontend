import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ApiError } from '@/shared/api'
import { decodeCustomerServiceRequest } from '../src/features/booking/api/customer-extras-api.ts'
import {
  canCancelServiceRequest,
  canEditServiceRequest,
  SERVICE_REQUEST_STATUS_LABELS,
  serviceRequestErrorCopy,
} from '../src/features/booking/model/passenger-service-requests.ts'

test('WebBooking decoder accepts NO_SHOW with noShowAt and snapshot unit without breaking list', () => {
  const decoded = decodeCustomerServiceRequest({
    id: 'req-ns-1',
    passengerId: 'pax-1',
    serviceId: 'svc-1',
    scheduleId: 'slot-1',
    bookingId: 'bk-1',
    bookingPassengerId: 'bp-1',
    quantity: 2,
    unitPriceSnapshot: 500000,
    currencySnapshot: 'VND',
    note: null,
    status: 'NO_SHOW',
    assignedUserId: 'staff-1',
    requestTime: '2030-12-18T01:00:00Z',
    completedAt: null,
    noShowAt: '2030-12-18T03:05:00Z',
    usageMode: 'PRE_CRUISE',
    usagePolicySnapshot: 'PER_DAY',
    usageLimitSnapshot: 2,
    usageTimeZoneSnapshot: 'Asia/Ho_Chi_Minh',
    fareBenefitSnapshotId: 'grant-1',
    fulfilledQuantity: 2,
    fulfillmentUnitCode: 'SESSION_OLD',
    serviceName: 'Spa Wellness',
    location: 'Deck 3',
    unitCode: 'SESSION_OLD',
  })
  assert.equal(decoded.status, 'NO_SHOW')
  assert.equal(decoded.noShowAt, '2030-12-18T03:05:00Z')
  assert.equal(decoded.fulfillmentUnitCode, 'SESSION_OLD')
  assert.equal(decoded.unitCode, 'SESSION_OLD')
  assert.equal(decoded.serviceName, 'Spa Wellness')
  assert.equal(SERVICE_REQUEST_STATUS_LABELS.NO_SHOW.label, 'Khách không đến · Đã tính quyền lợi')
})

test('NO_SHOW cannot be edited or cancelled; REQUESTED and ACCEPTED can cancel', () => {
  assert.equal(canEditServiceRequest({ status: 'REQUESTED' }), true)
  assert.equal(canEditServiceRequest({ status: 'ACCEPTED' }), false)
  assert.equal(canEditServiceRequest({ status: 'NO_SHOW' }), false)
  assert.equal(canCancelServiceRequest({ status: 'REQUESTED' }), true)
  assert.equal(canCancelServiceRequest({ status: 'ACCEPTED' }), true)
  for (const s of ['IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'REJECTED', 'NO_SHOW']) {
    assert.equal(canCancelServiceRequest({ status: s }), false)
  }
})

test('WebBooking Phase 05 error copy is customer-friendly Vietnamese without internal codes', () => {
  for (const code of [
    'SERVICE_BOOKING_NOT_OPEN',
    'SERVICE_NO_SHOW_TOO_EARLY',
    'SERVICE_NO_SHOW_INVALID_STATE',
    'ADDON_PURCHASE_REQUIRED',
    'PREPAID_ENTITLEMENT_REQUIRED',
    'SERVICE_SCHEDULE_FULL',
  ]) {
    const msg = serviceRequestErrorCopy(new ApiError('raw', 409, code))
    assert.ok(msg.length > 20)
    assert.doesNotMatch(msg, new RegExp(code))
  }
})
