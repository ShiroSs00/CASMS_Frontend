import assert from 'node:assert/strict'
import { test } from 'node:test'
import { apiPermissionRequirement, hasPermissions } from '../src/shared/auth/permission-policy.ts'
import { cancellationStatus } from '../src/features/booking/api/cancellation-api.ts'

test('a signed-in customer can submit and withdraw an owned case while guests need to sign in', () => {
  const passenger = { status: 'ready', roles: ['PASSENGER'], permissions: [] }
  const guest = { status: 'guest', roles: [], permissions: [] }
  for (const route of ['/booking/booking-1/cancellations', '/cancellations/case-1/withdraw']) {
    const permission = apiPermissionRequirement(route, 'POST')
    assert.ok(permission)
    assert.equal(hasPermissions(passenger, permission), true)
    assert.equal(hasPermissions(guest, permission), false)
  }
})

test('pending and completed case copy distinguishes when the booking has been cancelled', () => {
  assert.equal(cancellationStatus.PENDING_FINANCE, 'Chờ tài chính duyệt')
  assert.equal(cancellationStatus.COMPLETED, 'Đã hủy đặt chỗ')
})
