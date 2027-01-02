/**
 * Clean Core IAM DTOs, runtime decoders, validation & adapters for WebAdmin (CC-FE-01D -> P01-A V25).
 * Verified against BE CoreApi.java, AccountService.java, CoreTokens.java, HumanRole.java @ 9d2cbd76 (V25 RBAC-R2).
 * Technical 9-role recognition is required by BE V25; PO role ownership decision CF-01 remains OPEN.
 */

import { cleanCoreRequest } from '@/shared/api/clean-core-client'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  beginCleanCoreAuthAttempt,
  beginCleanCoreSessionRestore,
  clearCleanCoreSession,
  decodeJwtExpMs,
  getCleanCoreAccessToken,
  getCleanCoreSessionGeneration,
  readPersistedCleanCoreAccessToken,
  setCleanCoreAccessToken,
} from '@/shared/api/clean-core-session'

import {
  CLEAN_CORE_HUMAN_ROLES,
  CLEAN_CORE_ROLE_ALLOWED_PATHS,
  CLEAN_CORE_ROLE_HOME,
  CLEAN_CORE_ROLE_LABELS,
  WEBADMIN_CLEAN_CORE_ROLES,
  type CleanCoreHumanRole,
  type WebAdminCleanCoreRole,
} from '@/shared/api/clean-core-roles'

export {
  CLEAN_CORE_HUMAN_ROLES,
  CLEAN_CORE_ROLE_ALLOWED_PATHS,
  CLEAN_CORE_ROLE_HOME,
  CLEAN_CORE_ROLE_LABELS,
  WEBADMIN_CLEAN_CORE_ROLES,
  type CleanCoreHumanRole,
  type WebAdminCleanCoreRole,
}

export type CleanCoreIdentity = {
  id: string
  username: string
  role: CleanCoreHumanRole
  supplierId: string | null
  fleetCapabilities?: readonly string[]
  supplierKind?: 'SERVICE_ACTIVITY' | 'CREW' | 'COMBINED' | null
  supplierStatus?: string | null
  supplierCapabilities?: readonly string[]
  allowedTeamTypes?: readonly string[]
  canCreateTeam?: boolean
}

export type CleanCoreStaffSession = {
  identity: CleanCoreIdentity & { role: WebAdminCleanCoreRole }
  expiresAtMs: number | null
  generation: number
}

const STRICT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SENSITIVE_QUERY_KEYS = new Set([
  'token', 'access_token', 'accesstoken', 'password', 'temp_password',
  'activationtoken', 'activation_token', 'secret', 'email', 'phone',
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length
}

export function isWebAdminCleanCoreRole(role: CleanCoreHumanRole): role is WebAdminCleanCoreRole {
  return (WEBADMIN_CLEAN_CORE_ROLES as readonly string[]).includes(role)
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

export function decodeCleanCoreIdentity(raw: unknown): CleanCoreIdentity {
  if (!isRecord(raw)) {
    throw new CleanCoreApiError({
      message: 'Phản hồi danh tính tài khoản không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_IDENTITY_DTO',
    })
  }
  const { id, username, role, supplierId } = raw
  if (typeof id !== 'string' || !STRICT_UUID.test(id)) {
    throw new CleanCoreApiError({
      message: 'Mã định danh tài khoản không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_IDENTITY_ID',
    })
  }
  if (typeof username !== 'string' || !username.trim()) {
    throw new CleanCoreApiError({
      message: 'Tên đăng nhập trong hồ sơ danh tính không hợp lệ.',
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
  const typedRole = role as CleanCoreHumanRole
  if (supplierId !== null && supplierId !== undefined) {
    if (typeof supplierId !== 'string' || !STRICT_UUID.test(supplierId)) {
      throw new CleanCoreApiError({
        message: 'Mã đối tác cung ứng trong danh tính không hợp lệ.',
        status: 502,
        kind: 'malformed',
        code: 'INVALID_SUPPLIER_ID',
      })
    }
  }
  const normalizedSupplierId = typeof supplierId === 'string' ? supplierId : null
  if (typedRole === 'SUPPLIER' && !normalizedSupplierId) {
    throw new CleanCoreApiError({
      message: 'Tài khoản đối tác thiếu liên kết đơn vị cung ứng hợp lệ.',
      status: 403,
      kind: 'malformed',
      code: 'SUPPLIER_IDENTITY_MISSING_TENANT',
    })
  }
  const fleetCapabilities = Array.isArray(raw.fleetCapabilities)
    ? raw.fleetCapabilities.filter((c): c is string => typeof c === 'string' && c.trim().length > 0).map(c => c.trim())
    : []
  const rawSupplierKind = typeof raw.supplierKind === 'string' ? raw.supplierKind.trim().toUpperCase() : null
  const supplierKind: CleanCoreIdentity['supplierKind'] =
    rawSupplierKind === 'SERVICE_ACTIVITY' || rawSupplierKind === 'CREW' || rawSupplierKind === 'COMBINED'
      ? rawSupplierKind
      : null
  const supplierStatus = typeof raw.supplierStatus === 'string' && raw.supplierStatus.trim()
    ? raw.supplierStatus.trim()
    : null
  const supplierCapabilities = Array.isArray(raw.supplierCapabilities)
    ? raw.supplierCapabilities.filter((c): c is string => typeof c === 'string' && c.trim().length > 0).map(c => c.trim())
    : undefined
  const allowedTeamTypes = Array.isArray(raw.allowedTeamTypes)
    ? raw.allowedTeamTypes.filter((c): c is string => typeof c === 'string' && c.trim().length > 0).map(c => c.trim())
    : undefined
  const canCreateTeam = typeof raw.canCreateTeam === 'boolean' ? raw.canCreateTeam : undefined
  return {
    id,
    username: username.trim(),
    role: typedRole,
    supplierId: normalizedSupplierId,
    fleetCapabilities,
    ...(supplierKind !== null ? { supplierKind } : {}),
    ...(supplierStatus !== null ? { supplierStatus } : {}),
    ...(supplierCapabilities !== undefined ? { supplierCapabilities } : {}),
    ...(allowedTeamTypes !== undefined ? { allowedTeamTypes } : {}),
    ...(canCreateTeam !== undefined ? { canCreateTeam } : {}),
  }
}

export function validateCleanCoreLoginInput(username: string, password: string): { username?: string; password?: string } {
  const errors: { username?: string; password?: string } = {}
  const trimmedUser = username.trim()
  if (!trimmedUser) errors.username = 'Vui lòng nhập tên đăng nhập.'
  else if (trimmedUser.length > 100) errors.username = 'Tên đăng nhập không vượt quá 100 ký tự.'
  // Login does NOT enforce >= 12 chars (AccountService.validPasswordLength checks non-empty & <= 72 UTF-8 bytes)
  if (!password) errors.password = 'Vui lòng nhập mật khẩu.'
  else if (utf8ByteLength(password) > 72) errors.password = 'Mật khẩu quá dài. Vui lòng sử dụng mật khẩu ngắn hơn.'
  return errors
}

export function validateCleanCoreActivationInput(
  token: string,
  password: string,
  confirmation: string,
): { token?: string; password?: string; confirmation?: string } {
  const errors: { token?: string; password?: string; confirmation?: string } = {}
  const trimmedToken = token.trim()
  if (!trimmedToken) errors.token = 'Vui lòng nhập mã kích hoạt.'
  else if (trimmedToken.length > 64) errors.token = 'Mã kích hoạt không hợp lệ (vượt quá 64 ký tự).'

  // AccountService.passwordHash enforces length >= 12 and UTF-8 bytes <= 72
  if (!password) errors.password = 'Vui lòng nhập mật khẩu mới.'
  else if (!password.trim()) errors.password = 'Mật khẩu mới không được chỉ gồm khoảng trắng.'
  else if (password.length < 12) errors.password = 'Mật khẩu mới cần tối thiểu 12 ký tự.'
  else if (utf8ByteLength(password) > 72) errors.password = 'Mật khẩu quá dài. Vui lòng sử dụng mật khẩu ngắn hơn.'

  if (!confirmation) errors.confirmation = 'Vui lòng nhập lại mật khẩu mới.'
  else if (confirmation !== password) errors.confirmation = 'Mật khẩu xác nhận chưa khớp.'
  return errors
}

export async function loginCleanCoreStaff(params: {
  username: string
  password: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<CleanCoreStaffSession> {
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

  let identity: CleanCoreIdentity
  try {
    identity = await cleanCoreRequest({
      method: 'GET',
      path: '/auth/me',
      auth: 'required',
      context: 'me',
      bearerOverride: accessToken,
      signal: params.signal,
      expectedGeneration: generation,
      decode: raw => decodeCleanCoreIdentity(raw),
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

  if (!isWebAdminCleanCoreRole(identity.role)) {
    clearCleanCoreSession()
    throw new CleanCoreApiError({
      message: 'Tài khoản hành khách không thuộc cổng vận hành nội bộ. Vui lòng đăng nhập tại trang đặt chuyến OceVie.',
      status: 403,
      kind: 'http',
      code: 'CROSS_APP_ROLE_DENIED',
    })
  }

  setCleanCoreAccessToken(accessToken, generation)
  return {
    identity: identity as CleanCoreIdentity & { role: WebAdminCleanCoreRole },
    expiresAtMs: decodeJwtExpMs(accessToken),
    generation,
  }
}

export async function restoreCleanCoreStaffSession(params: {
  signal?: AbortSignal
  fetchImpl?: typeof fetch
} = {}): Promise<CleanCoreStaffSession | null> {
  const storedToken = getCleanCoreAccessToken() ?? readPersistedCleanCoreAccessToken()
  if (!storedToken) return null

  const generation = beginCleanCoreSessionRestore()
  let identity: CleanCoreIdentity
  try {
    identity = await cleanCoreRequest({
      method: 'GET',
      path: '/auth/me',
      auth: 'required',
      context: 'me',
      bearerOverride: storedToken,
      signal: params.signal,
      expectedGeneration: generation,
      decode: raw => decodeCleanCoreIdentity(raw),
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

  if (!isWebAdminCleanCoreRole(identity.role)) {
    clearCleanCoreSession()
    return null
  }

  setCleanCoreAccessToken(storedToken, generation)
  return {
    identity: identity as CleanCoreIdentity & { role: WebAdminCleanCoreRole },
    expiresAtMs: decodeJwtExpMs(storedToken),
    generation,
  }
}

export async function activateCleanCoreAccount(params: {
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

export function safeCleanCoreStaffReturnTo(raw: string | null | undefined, role: WebAdminCleanCoreRole): string {
  const fallback = CLEAN_CORE_ROLE_HOME[role]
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
    if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase()) || key.toLowerCase() === 'returnto') {
      return fallback
    }
  }
  // Allow mounted Clean Core paths permitted for this role, including UUID detail subpaths.
  const allowedBasePaths = CLEAN_CORE_ROLE_ALLOWED_PATHS[role]
  const isExactAllowed = allowedBasePaths.includes(parsed.pathname)
  const isUuidDetailAllowed = allowedBasePaths.some(base => {
    if (!parsed.pathname.startsWith(`${base}/`)) return false
    const tail = parsed.pathname.slice(base.length + 1)
    return STRICT_UUID.test(tail)
  })
  if (isExactAllowed || isUuidDetailAllowed) {
    return `${parsed.pathname}${parsed.search}`
  }
  return fallback
}

export function peekCleanCoreActivationToken(browser: Pick<Window, 'location'>): string | null {
  const fragment = browser.location.hash.startsWith('#') ? browser.location.hash.slice(1) : ''
  const hashParams = new URLSearchParams(fragment)
  const values = hashParams.getAll('token')
  const query = new URLSearchParams(browser.location.search)
  const hadQueryToken = query.has('token')
  if (!hadQueryToken && values.length === 1 && /^[A-Za-z0-9_-]{1,64}$/.test(values[0])) {
    return values[0]
  }
  return null
}

export function scrubCleanCoreActivationUrl(browser: Pick<Window, 'location' | 'history'>): void {
  const query = new URLSearchParams(browser.location.search)
  const hadQueryToken = query.has('token')
  const hasHash = Boolean(browser.location.hash)
  if (!hadQueryToken && !hasHash) return
  query.delete('token')
  try {
    browser.history.replaceState(
      browser.history.state,
      '',
      browser.location.pathname + (query.size ? `?${query}` : ''),
    )
  } catch {
    /* ignore history failures */
  }
}

export function captureCleanCoreActivationToken(browser: Pick<Window, 'location' | 'history'>): string | null {
  const token = peekCleanCoreActivationToken(browser)
  scrubCleanCoreActivationUrl(browser)
  return token
}

/**
 * Batch 03A (V37): Self-service password change for authenticated accounts.
 * Sends ONLY { currentPassword, newPassword } to POST /api/auth/change-password (HTTP 204).
 * Caller must invalidate local session immediately upon success so old JWT is never reused.
 */
export async function changeCleanCorePassword(params: {
  currentPassword: string
  newPassword: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<void> {
  if (!params.currentPassword) {
    throw new CleanCoreApiError({
      message: 'Vui lòng nhập mật khẩu hiện tại.',
      status: 400,
      kind: 'config',
      code: 'CURRENT_PASSWORD_REQUIRED',
    })
  }
  if (utf8ByteLength(params.currentPassword) > 72) {
    throw new CleanCoreApiError({
      message: 'Mật khẩu hiện tại quá dài (tối đa 72 byte UTF-8).',
      status: 400,
      kind: 'config',
      code: 'CURRENT_PASSWORD_TOO_LONG',
    })
  }
  if (!params.newPassword || !params.newPassword.trim()) {
    throw new CleanCoreApiError({
      message: 'Mật khẩu mới không được để trống hoặc chỉ gồm khoảng trắng.',
      status: 400,
      kind: 'config',
      code: 'NEW_PASSWORD_BLANK',
    })
  }
  if (params.newPassword.length < 12) {
    throw new CleanCoreApiError({
      message: 'Mật khẩu mới phải có ít nhất 12 ký tự.',
      status: 400,
      kind: 'config',
      code: 'NEW_PASSWORD_TOO_SHORT',
    })
  }
  if (utf8ByteLength(params.newPassword) > 72) {
    throw new CleanCoreApiError({
      message: 'Mật khẩu mới quá dài (tối đa 72 byte UTF-8). Vui lòng chọn mật khẩu ngắn hơn.',
      status: 400,
      kind: 'config',
      code: 'NEW_PASSWORD_TOO_LONG',
    })
  }
  if (params.currentPassword === params.newPassword) {
    throw new CleanCoreApiError({
      message: 'Mật khẩu mới phải khác mật khẩu hiện tại.',
      status: 400,
      kind: 'config',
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
    decode: () => undefined,
    fetchImpl: params.fetchImpl,
  })
}

export async function fetchOwnSupplierNavProfile(params: {
  supplierId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<{
  readonly kind: 'SERVICE_ACTIVITY' | 'CREW' | 'COMBINED'
  readonly capabilities: readonly string[]
  readonly canCreateTeam?: boolean
}> {
  if (!STRICT_UUID.test(params.supplierId)) {
    throw new CleanCoreApiError({
      message: 'Mã định danh nhà cung cấp không hợp lệ.',
      status: 400,
      kind: 'config',
      code: 'INVALID_SUPPLIER_ID',
    })
  }
  return cleanCoreRequest({
    method: 'GET',
    path: `/suppliers/${params.supplierId}`,
    auth: 'required',
    context: 'default',
    signal: params.signal,
    fetchImpl: params.fetchImpl,
    decode: raw => {
      if (!isRecord(raw) || (raw.kind !== 'SERVICE_ACTIVITY' && raw.kind !== 'CREW' && raw.kind !== 'COMBINED')) {
        throw new CleanCoreApiError({
          message: 'Hồ sơ đối tác cung ứng không hợp lệ.',
          status: 502,
          kind: 'malformed',
          code: 'INVALID_SUPPLIER_PROFILE',
        })
      }
      const rawCaps = Array.isArray(raw.capabilities) ? raw.capabilities : []
      const capabilities = rawCaps.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
      const rawCanCreate = raw.can_create_team !== undefined ? raw.can_create_team : raw.canCreateTeam
      return {
        kind: raw.kind,
        capabilities,
        canCreateTeam: typeof rawCanCreate === 'boolean' ? rawCanCreate : undefined,
      }
    },
  })
}
