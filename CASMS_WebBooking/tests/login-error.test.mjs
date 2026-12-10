import test from 'node:test'
import assert from 'node:assert/strict'
import './helpers/booking-loader.mjs'
const { ApiError } = await import('../src/shared/api/client.ts')
const { customerLoginError } = await import('../src/features/customer-auth/login-error.ts')

test('login connectivity errors are retryable without financial mutation copy', () => {
  assert.equal(customerLoginError(new ApiError('mutation outcome unknown', 0)), 'Chưa kết nối được hệ thống. Vui lòng thử lại.')
})
test('credential, permission, session and role errors retain their actual meaning', () => {
  for (const error of [new ApiError('Sai tài khoản', 401), new ApiError('Không có quyền', 403), new ApiError('Phiên đã thay đổi', 0, 'SESSION_CHANGED'), new Error('Tài khoản nhân viên')]) {
    assert.equal(customerLoginError(error), error.message)
  }
})
