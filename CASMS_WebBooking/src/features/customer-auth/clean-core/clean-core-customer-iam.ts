/**
 * Clean Core Passenger IAM DTOs, decoders, validation & adapters for WebBooking (CC-FE-01D -> P01-A V25).
 * Verified against BE CoreApi.java, AccountService.java, HumanRole.java @ 9d2cbd76 (V25 RBAC-R2).
 * - Recognizes all 9 V25 HumanRole values; admits PASSENGER ONLY (rejects all 8 internal/partner roles cleanly).
 * - Self-registration sends explicit { username, password, role: 'PASSENGER' } ONLY (no extra fields).
 */

import { canonicalRevision, cleanCoreRequest } from '../../../shared/api/clean-core-client.ts'
import { CleanCoreApiError } from '../../../shared/api/clean-core-errors.ts'
import {
  beginCleanCoreAuthAttempt,
  beginCleanCoreSessionRestore,
  clearCleanCoreSession,
  decodeJwtExpMs,
  getCleanCoreAccessToken,
  getCleanCoreSessionGeneration,
  readPersistedCleanCoreAccessToken,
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
  if (!trimmedUser) errors.username = 'Vui lòng nhập tên đăng nhập hoặc số điện thoại.'
  else if (trimmedUser.length > 100) errors.username = 'Tên đăng nhập hoặc số điện thoại không vượt quá 100 ký tự.'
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
  else if (!password.trim()) errors.password = 'Mật khẩu không được chỉ gồm khoảng trắng.'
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
  else if (!password.trim()) errors.password = 'Mật khẩu mới không được chỉ gồm khoảng trắng.'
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

export async function restoreCleanCoreCustomerSession(params: {
  signal?: AbortSignal
  fetchImpl?: typeof fetch
} = {}): Promise<CleanCoreCustomerSession | null> {
  const storedToken = getCleanCoreAccessToken() ?? readPersistedCleanCoreAccessToken()
  if (!storedToken) return null

  const generation = beginCleanCoreSessionRestore()
  let identity: ReturnType<typeof decodeCleanCoreCustomerIdentity>
  try {
    identity = await cleanCoreRequest({
      method: 'GET',
      path: '/auth/me',
      auth: 'required',
      context: 'me',
      bearerOverride: storedToken,
      signal: params.signal,
      expectedGeneration: generation,
      decode: raw => decodeCleanCoreCustomerIdentity(raw),
      fetchImpl: params.fetchImpl,
    })
  } catch (err) {
    if (params.signal?.aborted) {
      throw err
    }
    if (generation === getCleanCoreSessionGeneration()) {
      clearCleanCoreSession()
    }
    return null
  }

  if (generation !== getCleanCoreSessionGeneration()) {
    return null
  }

  if (identity.role !== 'PASSENGER') {
    clearCleanCoreSession()
    return null
  }

  setCleanCoreAccessToken(storedToken, generation)
  return {
    identity: { id: identity.id, username: identity.username, role: 'PASSENGER', supplierId: null },
    expiresAtMs: decodeJwtExpMs(storedToken),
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

const UUID_PATH_SEG = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const ALLOWED_NEXT_PATH_PATTERNS: readonly RegExp[] = [
  /^\/$/,
  /^\/cruises$/,
  new RegExp(`^/cruises/${UUID_PATH_SEG}$`, 'i'),
  new RegExp(`^/cruises/${UUID_PATH_SEG}/checkout$`, 'i'),
  /^\/my-bookings$/,
  new RegExp(`^/my-bookings/${UUID_PATH_SEG}$`, 'i'),
  /^\/my-trips$/,
  new RegExp(`^/my-trips/${UUID_PATH_SEG}$`, 'i'),
  /^\/profile$/,
]

export function safeCleanCoreCustomerNextPath(raw: string | null | undefined): string {
  const fallback = '/my-bookings'
  if (typeof raw !== 'string') return fallback
  const trimmed = raw.trim()
  if (!trimmed || trimmed !== raw || !trimmed.startsWith('/') || trimmed.startsWith('//')) return fallback
  if (/%2f|%5c|%00|%0a|%0d|\.\./i.test(trimmed) || /^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return fallback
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
  for (const [key, val] of parsed.searchParams.entries()) {
    const lower = key.toLowerCase()
    if (
      SENSITIVE_QUERY_KEYS.has(lower)
      || lower === 'next'
      || lower === 'returnto'
      || lower === 'otp'
      || lower === 'code'
      || (lower === 'passengers' && !/^\d+$/.test(val))
    ) {
      return fallback
    }
  }
  if (!ALLOWED_NEXT_PATH_PATTERNS.some(pattern => pattern.test(parsed.pathname))) {
    return fallback
  }
  if (parsed.pathname === '/cruises' && parsed.search) {
    return `${parsed.pathname}${parsed.search}`
  }
  if (new RegExp(`^/cruises/${UUID_PATH_SEG}$`, 'i').test(parsed.pathname) && parsed.searchParams.has('passengers')) {
    return `${parsed.pathname}?passengers=${parsed.searchParams.get('passengers')}`
  }
  return parsed.pathname
}

export type PhoneRegistrationResponse = {
  userId: string
  username: string
  normalizedPhone: string
  phoneVerified: boolean
}

export type GenericRecoveryResponse = {
  accepted: boolean
  message: string
}

export function validatePhoneInput(phone: string): string | undefined {
  const trimmed = phone.trim()
  if (!trimmed) return 'Vui lòng nhập số điện thoại.'
  if (trimmed.length < 8 || trimmed.length > 40 || !/^[0-9+\s().-]+$/.test(trimmed)) {
    return 'Số điện thoại chứa ký tự không hợp lệ.'
  }
  const compact = trimmed.replace(/[\s().-]/g, '')
  // Align with BE PhoneNormalizer.tryNormalize: VN mobile 0[35789]xxxxxxxx / 84[35789]xxxxxxxx or E.164 +[1-9]xxxxxxx..15
  if (/^0[35789]\d{8}$/.test(compact) || /^84[35789]\d{8}$/.test(compact)) {
    return undefined
  }
  if (/^\+[1-9]\d{7,14}$/.test(compact) || /^00[1-9]\d{7,14}$/.test(compact)) {
    return undefined
  }
  return 'Số điện thoại chưa đúng định dạng (di động VN 10 số bắt đầu 03/05/07/08/09 hoặc mã quốc tế +...).'
}

export function validatePasswordStrength(password: string, label = 'Mật khẩu'): string | undefined {
  if (!password) return `Vui lòng nhập ${label.toLowerCase()}.`
  if (!password.trim()) return `${label} không được chỉ gồm khoảng trắng.`
  if (password.length < 12) return `${label} cần tối thiểu 12 ký tự.`
  if (utf8ByteLength(password) > 72) return `${label} quá dài. Vui lòng sử dụng mật khẩu ngắn hơn.`
  return undefined
}

export async function registerCleanCorePassengerByPhone(params: {
  phone: string
  password: string
  fullName?: string
  dateOfBirth?: string
  nationality?: string
  personalEmail?: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<PhoneRegistrationResponse> {
  const body: Record<string, unknown> = {
    phone: params.phone.trim(),
    password: params.password,
  }
  if (params.fullName?.trim()) body.fullName = params.fullName.trim()
  if (params.dateOfBirth?.trim()) body.dateOfBirth = params.dateOfBirth.trim()
  if (params.nationality?.trim()) body.nationality = params.nationality.trim().toUpperCase()
  if (params.personalEmail?.trim()) body.personalEmail = params.personalEmail.trim()

  return cleanCoreRequest({
    method: 'POST',
    path: '/auth/register-phone',
    auth: 'public',
    context: 'phone-auth',
    body,
    signal: params.signal,
    decode: (raw, status): PhoneRegistrationResponse => {
      if (status !== 201 || !isRecord(raw) || typeof raw.userId !== 'string' || !STRICT_UUID.test(raw.userId)) {
        throw new CleanCoreApiError({
          message: 'Phản hồi đăng ký bằng số điện thoại không hợp lệ.',
          status: status === 201 ? 502 : status,
          kind: 'malformed',
          code: 'INVALID_PHONE_REGISTER_DTO',
        })
      }
      return {
        userId: raw.userId,
        username: typeof raw.username === 'string' ? raw.username : '',
        normalizedPhone: typeof raw.normalizedPhone === 'string' ? raw.normalizedPhone : params.phone.trim(),
        phoneVerified: raw.phoneVerified === true,
      }
    },
    fetchImpl: params.fetchImpl,
  })
}

export async function activateCleanCorePassengerByPhone(params: {
  phone: string
  otpCode: string
  password: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<void> {
  await cleanCoreRequest({
    method: 'POST',
    path: '/auth/activate-passenger',
    auth: 'public',
    context: 'phone-auth',
    body: {
      phone: params.phone.trim(),
      otpCode: params.otpCode.trim(),
      password: params.password,
    },
    signal: params.signal,
    decode: (_raw, status) => {
      if (status !== 204) {
        throw new CleanCoreApiError({
          message: 'Phản hồi kích hoạt tài khoản qua OTP không đúng định dạng mong đợi.',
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

export async function resendCleanCorePassengerActivation(params: {
  phone: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<GenericRecoveryResponse> {
  return cleanCoreRequest({
    method: 'POST',
    path: '/auth/activate-passenger/resend',
    auth: 'public',
    context: 'phone-auth',
    body: { phone: params.phone.trim() },
    signal: params.signal,
    decode: (raw): GenericRecoveryResponse => {
      if (!isRecord(raw)) {
        return { accepted: true, message: 'Nếu số điện thoại hợp lệ, mã xác minh sẽ được gửi.' }
      }
      return {
        accepted: raw.accepted === true,
        message: typeof raw.message === 'string' && raw.message.trim()
          ? raw.message.trim()
          : 'Nếu số điện thoại hợp lệ, mã xác minh sẽ được gửi.',
      }
    },
    fetchImpl: params.fetchImpl,
  })
}

export async function requestCleanCoreForgotPassword(params: {
  phone: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<GenericRecoveryResponse> {
  return cleanCoreRequest({
    method: 'POST',
    path: '/auth/forgot-password',
    auth: 'public',
    context: 'phone-auth',
    body: { phone: params.phone.trim() },
    signal: params.signal,
    decode: (raw): GenericRecoveryResponse => {
      if (!isRecord(raw)) {
        return { accepted: true, message: 'Nếu tài khoản tồn tại, hướng dẫn khôi phục đã được tiếp nhận.' }
      }
      return {
        accepted: raw.accepted === true,
        message: typeof raw.message === 'string' && raw.message.trim()
          ? raw.message.trim()
          : 'Nếu tài khoản tồn tại, hướng dẫn khôi phục đã được tiếp nhận.',
      }
    },
    fetchImpl: params.fetchImpl,
  })
}

export async function resetCleanCorePassword(params: {
  phone: string
  code: string
  newPassword: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<void> {
  await cleanCoreRequest({
    method: 'POST',
    path: '/auth/reset-password',
    auth: 'public',
    context: 'phone-auth',
    body: {
      phone: params.phone.trim(),
      code: params.code.trim(),
      newPassword: params.newPassword,
    },
    signal: params.signal,
    decode: (_raw, status) => {
      if (status !== 204) {
        throw new CleanCoreApiError({
          message: 'Phản hồi đặt lại mật khẩu không đúng định dạng mong đợi.',
          status,
          kind: 'malformed',
          code: 'UNEXPECTED_RESET_STATUS',
        })
      }
      return undefined
    },
    fetchImpl: params.fetchImpl,
  })
}

export async function changeCleanCorePassword(params: {
  currentPassword: string
  newPassword: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<void> {
  if (!params.currentPassword || utf8ByteLength(params.currentPassword) > 72) {
    throw new CleanCoreApiError({
      message: 'Mật khẩu hiện tại không đúng định dạng.',
      status: 400,
      kind: 'http',
      code: 'INVALID_CURRENT_PASSWORD',
    })
  }
  if (!params.newPassword || params.newPassword.length < 12 || utf8ByteLength(params.newPassword) > 72) {
    throw new CleanCoreApiError({
      message: 'Mật khẩu mới cần tối thiểu 12 ký tự và không vượt quá giới hạn bảo mật.',
      status: 400,
      kind: 'http',
      code: 'INVALID_NEW_PASSWORD',
    })
  }
  if (params.currentPassword === params.newPassword) {
    throw new CleanCoreApiError({
      message: 'Mật khẩu mới phải khác mật khẩu hiện tại.',
      status: 400,
      kind: 'http',
      code: 'PASSWORD_UNCHANGED',
    })
  }
  await cleanCoreRequest({
    method: 'POST',
    path: '/auth/change-password',
    auth: 'required',
    context: 'change-password',
    body: {
      currentPassword: params.currentPassword,
      newPassword: params.newPassword,
    },
    signal: params.signal,
    decode: (_raw, status) => {
      if (status !== 204) {
        throw new CleanCoreApiError({
          message: 'Phản hồi đổi mật khẩu không đúng định dạng mong đợi.',
          status,
          kind: 'malformed',
          code: 'UNEXPECTED_CHANGE_PASSWORD_STATUS',
        })
      }
      return undefined
    },
    fetchImpl: params.fetchImpl,
  })
}

export type CustomerProfileView = {
  userId: string
  username: string
  normalizedPhone: string | null
  phoneVerified: boolean
  fullName: string | null
  dateOfBirth: string | null
  nationality: string | null
  personalEmail: string | null
  emailVerified: boolean
  revision: number
}

function decodeCustomerProfile(raw: unknown): CustomerProfileView {
  if (!isRecord(raw) || typeof raw.userId !== 'string' || !STRICT_UUID.test(raw.userId)) {
    throw new CleanCoreApiError({
      message: 'Dữ liệu hồ sơ hành khách không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_PASSENGER_PROFILE',
    })
  }
  return {
    userId: raw.userId,
    username: typeof raw.username === 'string' ? raw.username : '',
    normalizedPhone: typeof raw.normalizedPhone === 'string' && raw.normalizedPhone.trim() ? raw.normalizedPhone.trim() : null,
    phoneVerified: raw.phoneVerified === true,
    fullName: typeof raw.fullName === 'string' && raw.fullName.trim() ? raw.fullName.trim() : null,
    dateOfBirth: typeof raw.dateOfBirth === 'string' && raw.dateOfBirth.trim() ? raw.dateOfBirth.trim() : null,
    nationality: typeof raw.nationality === 'string' && raw.nationality.trim() ? raw.nationality.trim() : null,
    personalEmail: typeof raw.personalEmail === 'string' && raw.personalEmail.trim() ? raw.personalEmail.trim() : null,
    emailVerified: raw.emailVerified === true,
    revision: typeof raw.revision === 'number' && Number.isFinite(raw.revision) ? raw.revision : 0,
  }
}

export function getCleanCoreCustomerProfile(params: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {}) {
  return cleanCoreRequest({
    method: 'GET',
    path: '/passenger/me/profile',
    auth: 'required',
    context: 'profile',
    signal: params.signal,
    decode: decodeCustomerProfile,
    fetchImpl: params.fetchImpl,
  })
}

export function updateCleanCoreCustomerProfile(params: {
  body: {
    revision: number
    fullName?: string | null
    dateOfBirth?: string | null
    nationality?: string | null
    personalEmail?: string | null
  }
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const rev = canonicalRevision(params.body.revision)
  const payload: Record<string, unknown> = { revision: rev }
  if (params.body.fullName !== undefined) payload.fullName = params.body.fullName?.trim() || null
  if (params.body.dateOfBirth !== undefined) payload.dateOfBirth = params.body.dateOfBirth?.trim() || null
  if (params.body.nationality !== undefined) payload.nationality = params.body.nationality?.trim().toUpperCase() || null
  if (params.body.personalEmail !== undefined) payload.personalEmail = params.body.personalEmail?.trim() || null

  return cleanCoreRequest({
    method: 'PATCH',
    path: '/passenger/me/profile',
    auth: 'required',
    context: 'profile',
    body: payload,
    signal: params.signal,
    decode: decodeCustomerProfile,
    fetchImpl: params.fetchImpl,
  })
}

export function peekCleanCorePassengerActivationToken(browser: Pick<Window, 'location'>): string | null {
  const query = new URLSearchParams(browser.location.search)
  if (query.has('token')) return null
  const fragment = browser.location.hash.startsWith('#') ? browser.location.hash.slice(1) : ''
  const hashParams = new URLSearchParams(fragment)
  const values = hashParams.getAll('token')
  if (values.length === 1 && /^[A-Za-z0-9_-]{1,64}$/.test(values[0])) {
    return values[0]
  }
  return null
}

export function scrubCleanCorePassengerActivationUrl(browser: Pick<Window, 'location' | 'history'>): void {
  const query = new URLSearchParams(browser.location.search)
  const hadQueryToken = query.has('token')
  const hadHash = Boolean(browser.location.hash)
  if (!hadQueryToken && !hadHash) return
  query.delete('token')
  try {
    browser.history.replaceState(
      browser.history.state,
      '',
      browser.location.pathname + (query.size ? `?${query}` : ''),
    )
  } catch {
    // Ignore history API restrictions
  }
}

export function captureCleanCorePassengerActivationToken(browser: Pick<Window, 'location' | 'history'>): string | null {
  const token = peekCleanCorePassengerActivationToken(browser)
  const query = new URLSearchParams(browser.location.search)
  query.delete('token')
  try {
    browser.history.replaceState(
      browser.history.state,
      '',
      browser.location.pathname + (query.size ? `?${query}` : ''),
    )
    return token
  } catch {
    return null
  }
}
