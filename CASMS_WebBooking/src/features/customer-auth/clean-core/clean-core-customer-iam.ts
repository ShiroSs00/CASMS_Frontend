/**
 * Clean Core Passenger IAM DTOs, decoders, validation & adapters for WebBooking (CC-FE-01D -> P01-A V25).
 * Verified against BE CoreApi.java, AccountService.java, HumanRole.java @ 9d2cbd76 (V25 RBAC-R2).
 * - Recognizes all 9 V25 HumanRole values; admits PASSENGER ONLY (rejects all 8 internal/partner roles cleanly).
 * - Self-registration sends explicit { username, password, role: 'PASSENGER' } ONLY (no extra fields).
 */

import { cleanCoreRequest } from '../../../shared/api/clean-core-client.ts'
import { CleanCoreApiError } from '../../../shared/api/clean-core-errors.ts'
import {
  beginCleanCoreAuthAttempt,
  clearCleanCoreSession,
  decodeJwtExpMs,
  getCleanCoreSessionGeneration,
  setCleanCoreAccessToken,
} from '../../../shared/api/clean-core-session.ts'

export const CLEAN_CORE_HUMAN_ROLES = [
  'ADMIN',
  'CRUISE_MANAGER',
  'OPERATIONS_MANAGER',
  'ACTIVITY_SERVICE_MANAGER',
  'SHIP_MANAGER',
  'STAFF_MANAGER',
  'FINANCE_OFFICER',
  'SUPPLIER',
  'PASSENGER',
] as const

export type CleanCoreHumanRole = (typeof CLEAN_CORE_HUMAN_ROLES)[number]

export type CleanCoreCustomerIdentity = {
  id: string
  username: string
  role: 'PASSENGER'
  supplierId: null
}

export type CleanCoreCustomerSession = {
  identity: CleanCoreCustomerIdentity
  expiresAtMs: number | null
  generation: number
}

const STRICT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const USERNAME_REGEX = /^[A-Za-z0-9][A-Za-z0-9_.@-]{2,99}$/
const SENSITIVE_QUERY_KEYS = new Set([
  'token', 'access_token', 'accesstoken', 'password', 'temp_password',
  'activationtoken', 'activation_token', 'guesttoken', 'guest_token',
  'secret', 'email', 'phone', 'phonenumber', 'phone_number',
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length
}

export function decodeCleanCoreLoginResponse(raw: unknown): { accessToken: string } {
  if (!isRecord(raw) || typeof raw.accessToken !== 'string' || !raw.accessToken.trim()) {
    throw new CleanCoreApiError({
      message: 'Không thể xác thực thông tin đăng nhập từ hệ thống. Vui lòng thử lại.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_LOGIN_DTO',
    })
  }
  return { accessToken: raw.accessToken.trim() }
}

export function decodeCleanCoreRegisterResponse(raw: unknown): { id: string } {
  if (!isRecord(raw) || typeof raw.id !== 'string' || !STRICT_UUID.test(raw.id)) {
    throw new CleanCoreApiError({
      message: 'Phản hồi đăng ký tài khoản không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_REGISTER_DTO',
    })
  }
  return { id: raw.id }
}

export function decodeCleanCoreCustomerIdentity(raw: unknown): {
  id: string
  username: string
  role: CleanCoreHumanRole
  supplierId: string | null
} {
  if (!isRecord(raw)) {
    throw new CleanCoreApiError({
      message: 'Phản hồi hồ sơ hành khách không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_IDENTITY_DTO',
    })
  }
  const { id, username, role, supplierId } = raw
  if (typeof id !== 'string' || !STRICT_UUID.test(id)) {
    throw new CleanCoreApiError({
      message: 'Mã tài khoản hành khách không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_IDENTITY_ID',
    })
  }
  if (typeof username !== 'string' || !username.trim()) {
    throw new CleanCoreApiError({
      message: 'Tên đăng nhập không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_IDENTITY_USERNAME',
    })
  }
  if (typeof role !== 'string' || !(CLEAN_CORE_HUMAN_ROLES as readonly string[]).includes(role)) {
    throw new CleanCoreApiError({
      message: 'Vai trò tài khoản chưa được hỗ trợ trên hệ thống.',
      status: 403,
      kind: 'malformed',
      code: 'UNKNOWN_CLEAN_CORE_ROLE',
    })
  }
  const normalizedSupplier = typeof supplierId === 'string' && STRICT_UUID.test(supplierId) ? supplierId : null
  return { id, username: username.trim(), role: role as CleanCoreHumanRole, supplierId: normalizedSupplier }
}

export function validateCustomerLoginInput(username: string, password: string): { username?: string; password?: string } {
  const errors: { username?: string; password?: string } = {}
  const trimmedUser = username.trim()
  if (!trimmedUser) errors.username = 'Vui lòng nhập tên đăng nhập.'
  else if (trimmedUser.length > 100) errors.username = 'Tên đăng nhập không vượt quá 100 ký tự.'
  if (!password) errors.password = 'Vui lòng nhập mật khẩu.'
  else if (utf8ByteLength(password) > 72) errors.password = 'Mật khẩu quá dài. Vui lòng sử dụng mật khẩu ngắn hơn.'
  return errors
}

export function validateCustomerRegisterInput(
  username: string,
  password: string,
  confirmation: string,
): { username?: string; password?: string; confirmation?: string } {
  const errors: { username?: string; password?: string; confirmation?: string } = {}
  const trimmedUser = username.trim()
  if (!trimmedUser) errors.username = 'Vui lòng nhập tên đăng nhập.'
  else if (!USERNAME_REGEX.test(trimmedUser)) {
    errors.username = 'Tên đăng nhập cần từ 3 đến 100 ký tự, bắt đầu bằng chữ hoặc số (chỉ gồm chữ, số, _, ., @, -).'
  }
  if (!password) errors.password = 'Vui lòng nhập mật khẩu.'
  else if (password.length < 12) errors.password = 'Mật khẩu cần tối thiểu 12 ký tự.'
  else if (utf8ByteLength(password) > 72) errors.password = 'Mật khẩu quá dài. Vui lòng sử dụng mật khẩu ngắn hơn.'
  if (!confirmation) errors.confirmation = 'Vui lòng nhập lại mật khẩu.'
  else if (confirmation !== password) errors.confirmation = 'Mật khẩu xác nhận chưa khớp.'
  return errors
}

export function validateCustomerActivationInput(
  token: string,
  password: string,
  confirmation: string,
): { token?: string; password?: string; confirmation?: string } {
  const errors: { token?: string; password?: string; confirmation?: string } = {}
  const trimmedToken = token.trim()
  if (!trimmedToken) errors.token = 'Thiếu mã kích hoạt hợp lệ.'
  else if (trimmedToken.length > 64) errors.token = 'Mã kích hoạt không vượt quá 64 ký tự.'
  if (!password) errors.password = 'Vui lòng nhập mật khẩu mới.'
  else if (password.length < 12) errors.password = 'Mật khẩu mới cần tối thiểu 12 ký tự.'
  else if (utf8ByteLength(password) > 72) errors.password = 'Mật khẩu quá dài. Vui lòng sử dụng mật khẩu ngắn hơn.'
  if (!confirmation) errors.confirmation = 'Vui lòng nhập lại mật khẩu mới.'
  else if (confirmation !== password) errors.confirmation = 'Mật khẩu xác nhận chưa khớp.'
  return errors
}

export async function registerCleanCorePassenger(params: {
  username: string
  password: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<{ id: string }> {
  return cleanCoreRequest({
    method: 'POST',
    path: '/auth/register',
    auth: 'public',
    context: 'register',
    // Strictly canonical Registration DTO: { username, password, role: 'PASSENGER' }
    body: {
      username: params.username.trim(),
      password: params.password,
      role: 'PASSENGER',
    },
    signal: params.signal,
    decode: raw => decodeCleanCoreRegisterResponse(raw),
    fetchImpl: params.fetchImpl,
  })
}

export async function loginCleanCorePassenger(params: {
  username: string
  password: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<CleanCoreCustomerSession> {
  const generation = beginCleanCoreAuthAttempt()

  const { accessToken } = await cleanCoreRequest({
    method: 'POST',
    path: '/auth/login',
    auth: 'public',
    context: 'login',
    body: { username: params.username.trim(), password: params.password },
    signal: params.signal,
    expectedGeneration: generation,
    decode: raw => decodeCleanCoreLoginResponse(raw),
    fetchImpl: params.fetchImpl,
  })

  if (generation !== getCleanCoreSessionGeneration()) {
    throw new CleanCoreApiError({
      message: 'Phiên đăng nhập đã thay đổi. Vui lòng thử lại.',
      status: 0,
      kind: 'abort',
      code: 'SESSION_CHANGED',
    })
  }

  let identity: ReturnType<typeof decodeCleanCoreCustomerIdentity>
  try {
    identity = await cleanCoreRequest({
      method: 'GET',
      path: '/auth/me',
      auth: 'required',
      context: 'me',
      bearerOverride: accessToken,
      signal: params.signal,
      expectedGeneration: generation,
      decode: raw => decodeCleanCoreCustomerIdentity(raw),
      fetchImpl: params.fetchImpl,
    })
  } catch (err) {
    if (generation === getCleanCoreSessionGeneration()) {
      clearCleanCoreSession()
    }
    throw err
  }

  if (generation !== getCleanCoreSessionGeneration()) {
    throw new CleanCoreApiError({
      message: 'Phiên đăng nhập đã thay đổi. Vui lòng thử lại.',
      status: 0,
      kind: 'abort',
      code: 'SESSION_CHANGED',
    })
  }

  if (identity.role !== 'PASSENGER') {
    clearCleanCoreSession()
    throw new CleanCoreApiError({
      message: 'Tài khoản vận hành hoặc đối tác không thể đăng nhập tại trang dành cho hành khách. Vui lòng sử dụng cổng vận hành OceVie.',
      status: 403,
      kind: 'http',
      code: 'CROSS_APP_ROLE_DENIED',
    })
  }

  setCleanCoreAccessToken(accessToken, generation)
  return {
    identity: { id: identity.id, username: identity.username, role: 'PASSENGER', supplierId: null },
    expiresAtMs: decodeJwtExpMs(accessToken),
    generation,
  }
}

export async function activateCleanCorePassenger(params: {
  token: string
  password: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<void> {
  await cleanCoreRequest({
    method: 'POST',
    path: '/auth/activate',
    auth: 'public',
    context: 'activate',
    body: { token: params.token.trim(), password: params.password },
    signal: params.signal,
    decode: (_raw, status) => {
      if (status !== 204) {
        throw new CleanCoreApiError({
          message: 'Phản hồi kích hoạt tài khoản không đúng định dạng mong đợi.',
          status,
          kind: 'malformed',
          code: 'UNEXPECTED_ACTIVATION_STATUS',
        })
      }
      return undefined
    },
    fetchImpl: params.fetchImpl,
  })
}

export function safeCleanCoreCustomerNextPath(raw: string | null | undefined): string {
  const fallback = '/my-bookings'
  if (typeof raw !== 'string') return fallback
  const trimmed = raw.trim()
  if (!trimmed || trimmed !== raw || !trimmed.startsWith('/') || trimmed.startsWith('//')) return fallback
  if (/%2f|%5c|%00|%0a|%0d/i.test(trimmed) || /^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return fallback
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i)
    if (code < 0x20 || code === 0x7f || code === 0x5c) return fallback
  }

  let parsed: URL
  try {
    parsed = new URL(trimmed, 'https://ocevie.invalid')
  } catch {
    return fallback
  }
  if (parsed.origin !== 'https://ocevie.invalid' || parsed.username || parsed.password || parsed.hash) {
    return fallback
  }
  for (const key of parsed.searchParams.keys()) {
    if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase()) || key.toLowerCase() === 'next' || key.toLowerCase() === 'returnto') {
      return fallback
    }
  }
  if (parsed.pathname === '/my-bookings' || parsed.pathname === '/') {
    return parsed.pathname
  }
  return fallback
}

export function captureCleanCorePassengerActivationToken(browser: Pick<Window, 'location' | 'history'>): string | null {
  const fragment = browser.location.hash.startsWith('#') ? browser.location.hash.slice(1) : ''
  const hashParams = new URLSearchParams(fragment)
  const values = hashParams.getAll('token')
  const query = new URLSearchParams(browser.location.search)
  const hadQueryToken = query.has('token')
  query.delete('token')
  try {
    browser.history.replaceState(
      browser.history.state,
      '',
      browser.location.pathname + (query.size ? `?${query}` : ''),
    )
    if (!hadQueryToken && values.length === 1 && /^[A-Za-z0-9_-]{1,64}$/.test(values[0])) {
      return values[0]
    }
  } catch {
    return null
  }
  return null
}
