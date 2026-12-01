import assert from 'node:assert/strict'
import { test } from 'node:test'
import { apiPermissionRequirement, hasPermissions } from '../src/shared/auth/permission-policy.ts'
import { cancellationStatus } from '../src/shared/cancellation/api.ts'

const access = (role, permissions = []) => ({ status: 'ready', roles: [role], permissions })
const allowed = (role, permissions, method, path) =>
  hasPermissions(access(role, permissions), apiPermissionRequirement(path, method))

test('OPS verification and Finance approval use distinct guards', () => {
  assert.equal(allowed('OPERATIONS_MANAGER', [], 'POST', '/cancellations/case-1/verify'), true)
  assert.equal(allowed('OPERATIONS_MANAGER', ['PAYMENT_REFUND'], 'POST', '/cancellations/case-1/approve'), false)
  assert.equal(allowed('FINANCE_OFFICER', ['PAYMENT_REFUND'], 'POST', '/cancellations/case-1/approve'), true)
  assert.equal(allowed('FINANCE_OFFICER', ['PAYMENT_REFUND'], 'POST', '/cancellations/case-1/verify'), false)
})

test('refund export requires an additional report permission', () => {
  const path = '/refunds/report/export'
  assert.equal(allowed('FINANCE_OFFICER', ['PAYMENT_REFUND'], 'POST', path), false)
  assert.equal(allowed('FINANCE_OFFICER', ['PAYMENT_REFUND', 'REPORT_GENERATE'], 'POST', path), true)
  assert.equal(allowed('POS', ['PAYMENT_REFUND', 'REPORT_GENERATE'], 'POST', path), false)
  assert.notEqual(cancellationStatus.PENDING_FINANCE, cancellationStatus.COMPLETED)
})

test('compliance export is limited to OPS with regulation and report permissions', () => {
  const path = '/operational-regulations/compliance-summary/export'
  assert.equal(allowed('OPERATIONS_MANAGER', ['REGULATION_READ'], 'POST', path), false)
  assert.equal(allowed('OPERATIONS_MANAGER', ['REGULATION_READ', 'REPORT_GENERATE'], 'POST', path), true)
  assert.equal(allowed('FINANCE_OFFICER', ['REGULATION_READ', 'REPORT_GENERATE'], 'POST', path), false)
})
