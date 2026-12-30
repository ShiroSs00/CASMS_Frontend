/**
 * Clean Core Admin Account Management API & runtime decoders (P01-C).
 * Verified against BE CoreApi.java, RbacAdminApi.java, AccountService.java @ 9d2cbd76 (V25 RBAC-R2).
 */

import { cleanCoreRequest } from '@/shared/api/clean-core-client'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  CLEAN_CORE_HUMAN_ROLES,
  type CleanCoreHumanRole,
} from '@/shared/api/clean-core-roles'

export const ADMIN_USER_STATUSES = ['PENDING', 'ACTIVE', 'DISABLED'] as const
export type AdminUserStatus = (typeof ADMIN_USER_STATUSES)[number]

export const ADMIN_USER_SORTS = [
  'username,asc',
  'username,desc',
  'role,asc',
  'role,desc',
  'status,asc',
  'status,desc',
] as const
export type AdminUserSort = (typeof ADMIN_USER_SORTS)[number]

export const ADMIN_USER_STATUS_LABELS: Readonly<Record<AdminUserStatus, string>> = {
  PENDING: 'Chờ kích hoạt',
  ACTIVE: 'Đang hoạt động',
  DISABLED: 'Đã vô hiệu hóa',
}

export type AdminEmailDeliveryStatus = 'SENT' | 'SKIPPED' | 'FAILED'

export type AdminUserSummary = {
  id: string
  username: string
  role: CleanCoreHumanRole
  status: AdminUserStatus
  supplierId: string | null
  supplierStatus: string | null
  activeShipAssignmentCount: number
  activeCruiseAssignmentCount: number
  email: string | null
  fleetCapabilities?: readonly string[]
  /** BE-G6-03 (PR #157–158): true when password_hash IS NULL (never completed initial activation). */
  neverActivated?: boolean
  hasPassword?: boolean
}

export type AdminUserPage = {
  items: readonly AdminUserSummary[]
  total: number
  page: number
  size: number
}

export type AdminUserInvitation = {
  userId: string
  token: string
  expiresAt: string
  emailDeliveryStatus: AdminEmailDeliveryStatus | null
  recipientEmailMasked: string | null
}

export type AdminUserStatusView = {
  id: string
  username: string
  role: CleanCoreHumanRole
  status: AdminUserStatus
  supplierId: string | null
}

export type AdminUserRoleChangeResult = {
  id: string
  username: string
  role: CleanCoreHumanRole
  supplierId: string | null
}

export type ListAdminUsersParams = {
  q?: string
  role?: CleanCoreHumanRole | ''
  status?: AdminUserStatus | ''
  page?: number
  size?: number
  sort?: AdminUserSort
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}

const STRICT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const USERNAME_REGEX = /^[A-Za-z0-9][A-Za-z0-9_.@-]{2,99}$/
const ADMIN_EMAIL_REGEX = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/
const VALID_EMAIL_DELIVERY_STATUSES = new Set<AdminEmailDeliveryStatus>(['SENT', 'SKIPPED', 'FAILED'])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function assertUuid(value: unknown, code: string, message: string): string {
  if (typeof value !== 'string' || !STRICT_UUID.test(value)) {
    throw new CleanCoreApiError({ message, status: 502, kind: 'malformed', code })
  }
  return value
}

function assertRole(value: unknown): CleanCoreHumanRole {
  if (typeof value !== 'string' || !(CLEAN_CORE_HUMAN_ROLES as readonly string[]).includes(value)) {
    throw new CleanCoreApiError({
      message: 'Vai trò tài khoản trả về không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_ADMIN_USER_ROLE',
    })
  }
  return value as CleanCoreHumanRole
}

function assertStatus(value: unknown): AdminUserStatus {
  if (typeof value !== 'string' || !(ADMIN_USER_STATUSES as readonly string[]).includes(value)) {
    throw new CleanCoreApiError({
      message: 'Trạng thái tài khoản trả về không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_ADMIN_USER_STATUS',
    })
  }
  return value as AdminUserStatus
}

function assertOptionalUuid(value: unknown, code: string): string | null {
  if (value === null || value === undefined) return null
  return assertUuid(value, code, 'Mã định danh liên kết trả về không hợp lệ.')
}

function assertNonNegativeInt(value: unknown, code: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || (code === 'INVALID_ADMIN_USER_PAGE_SIZE' && value === 0)) {
    throw new CleanCoreApiError({
      message: code === 'INVALID_ACTIVE_SHIP_COUNT' || code === 'INVALID_ACTIVE_CRUISE_COUNT'
        ? 'Chưa xác minh được thông tin phân công. Hãy thử tải lại danh sách.'
        : 'Chưa xác minh được thông tin phân trang. Hãy thử tải lại danh sách.',
      status: 502,
      kind: 'malformed',
      code,
    })
  }
  return value
}

export function decodeAdminUserSummary(raw: unknown): AdminUserSummary {
  if (!isRecord(raw)) {
    throw new CleanCoreApiError({
      message: 'Dữ liệu tài khoản không đúng định dạng.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_ADMIN_USER_ITEM',
    })
  }
  const id = assertUuid(raw.id, 'INVALID_ADMIN_USER_ID', 'Mã tài khoản không hợp lệ.')
  if (typeof raw.username !== 'string' || !raw.username.trim()) {
    throw new CleanCoreApiError({
      message: 'Tên đăng nhập trong danh sách tài khoản không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_ADMIN_USER_USERNAME',
    })
  }
  const role = assertRole(raw.role)
  const status = assertStatus(raw.status)
  const supplierId = assertOptionalUuid(raw.supplierId, 'INVALID_ADMIN_USER_SUPPLIER_ID')
  const supplierStatus = typeof raw.supplierStatus === 'string' && raw.supplierStatus.trim()
    ? raw.supplierStatus.trim()
    : null
  const activeShipAssignmentCount = assertNonNegativeInt(
    raw.activeShipAssignmentCount,
    'INVALID_ACTIVE_SHIP_COUNT',
  )
  const activeCruiseAssignmentCount = assertNonNegativeInt(
    raw.activeCruiseAssignmentCount,
    'INVALID_ACTIVE_CRUISE_COUNT',
  )
  const email = typeof raw.email === 'string' && raw.email.trim() ? raw.email.trim() : null
  const fleetCapabilities = Array.isArray(raw.fleetCapabilities)
    ? raw.fleetCapabilities.filter((c): c is string => typeof c === 'string' && c.trim().length > 0).map(c => c.trim())
    : []
  const neverActivated = typeof raw.neverActivated === 'boolean' ? raw.neverActivated : undefined
  const hasPassword = typeof raw.hasPassword === 'boolean' ? raw.hasPassword : undefined
  return {
    id,
    username: raw.username.trim(),
    role,
    status,
    supplierId,
    supplierStatus,
    activeShipAssignmentCount,
    activeCruiseAssignmentCount,
    email,
    fleetCapabilities,
    ...(neverActivated !== undefined ? { neverActivated } : {}),
    ...(hasPassword !== undefined ? { hasPassword } : {}),
  }
}

export function decodeAdminUserPage(raw: unknown): AdminUserPage {
  if (!isRecord(raw) || !Array.isArray(raw.items)) {
    throw new CleanCoreApiError({
      message: 'Phản hồi danh sách tài khoản không đúng cấu trúc.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_ADMIN_USER_PAGE',
    })
  }
  const total = assertNonNegativeInt(raw.total, 'INVALID_ADMIN_USER_TOTAL')
  const page = assertNonNegativeInt(raw.page, 'INVALID_ADMIN_USER_PAGE_INDEX')
  const size = assertNonNegativeInt(raw.size, 'INVALID_ADMIN_USER_PAGE_SIZE')
  return {
    items: raw.items.map(decodeAdminUserSummary),
    total,
    page,
    size,
  }
}

export function decodeAdminUserInvitation(raw: unknown): AdminUserInvitation {
  if (!isRecord(raw)) {
    throw new CleanCoreApiError({
      message: 'Phản hồi mã kích hoạt không đúng cấu trúc.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_INVITATION_DTO',
    })
  }
  const userId = assertUuid(raw.userId, 'INVALID_INVITATION_USER_ID', 'Mã tài khoản kích hoạt không hợp lệ.')
  if (typeof raw.token !== 'string' || !raw.token.trim()) {
    throw new CleanCoreApiError({
      message: 'Mã kích hoạt trả về không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_INVITATION_TOKEN',
    })
  }
  if (typeof raw.expiresAt !== 'string' || !raw.expiresAt.trim()) {
    throw new CleanCoreApiError({
      message: 'Thời điểm hết hạn mã kích hoạt không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_INVITATION_EXPIRES_AT',
    })
  }
  const rawDelivery = typeof raw.emailDeliveryStatus === 'string' ? raw.emailDeliveryStatus.trim().toUpperCase() : ''
  const emailDeliveryStatus = VALID_EMAIL_DELIVERY_STATUSES.has(rawDelivery as AdminEmailDeliveryStatus)
    ? (rawDelivery as AdminEmailDeliveryStatus)
    : null
  const recipientEmailMasked = typeof raw.recipientEmailMasked === 'string' && raw.recipientEmailMasked.trim()
    ? raw.recipientEmailMasked.trim()
    : null
  return {
    userId,
    token: raw.token.trim(),
    expiresAt: raw.expiresAt.trim(),
    emailDeliveryStatus,
    recipientEmailMasked,
  }
}

export function decodeAdminUserStatusView(raw: unknown): AdminUserStatusView {
  if (!isRecord(raw)) {
    throw new CleanCoreApiError({
      message: 'Phản hồi trạng thái tài khoản không đúng cấu trúc.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_STATUS_VIEW_DTO',
    })
  }
  return {
    id: assertUuid(raw.id, 'INVALID_STATUS_VIEW_ID', 'Mã tài khoản không hợp lệ.'),
    username: typeof raw.username === 'string' && raw.username.trim()
      ? raw.username.trim()
      : (() => {
          throw new CleanCoreApiError({
            message: 'Tên đăng nhập không hợp lệ.',
            status: 502,
            kind: 'malformed',
            code: 'INVALID_STATUS_VIEW_USERNAME',
          })
        })(),
    role: assertRole(raw.role),
    status: assertStatus(raw.status),
    supplierId: assertOptionalUuid(raw.supplierId, 'INVALID_STATUS_VIEW_SUPPLIER_ID'),
  }
}

export function decodeAdminUserRoleChangeResult(raw: unknown): AdminUserRoleChangeResult {
  if (!isRecord(raw)) {
    throw new CleanCoreApiError({
      message: 'Phản hồi cập nhật vai trò không đúng cấu trúc.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_ROLE_CHANGE_DTO',
    })
  }
  return {
    id: assertUuid(raw.id, 'INVALID_ROLE_CHANGE_ID', 'Mã tài khoản không hợp lệ.'),
    username: typeof raw.username === 'string' && raw.username.trim()
      ? raw.username.trim()
      : (() => {
          throw new CleanCoreApiError({
            message: 'Tên đăng nhập không hợp lệ.',
            status: 502,
            kind: 'malformed',
            code: 'INVALID_ROLE_CHANGE_USERNAME',
          })
        })(),
    role: assertRole(raw.role),
    supplierId: assertOptionalUuid(raw.supplierId, 'INVALID_ROLE_CHANGE_SUPPLIER_ID'),
  }
}

export function validateOptionalAdminEmail(raw?: string | null): string | undefined {
  if (!raw || !raw.trim()) return undefined
  const normalized = raw.trim().toLowerCase()
  if (normalized.length > 255 || !ADMIN_EMAIL_REGEX.test(normalized)) {
    return 'Địa chỉ email không đúng định dạng hợp lệ (ví dụ: ten@ocevie.vn).'
  }
  return undefined
}

export function validateInviteAccountInput(params: {
  username: string
  role: CleanCoreHumanRole | ''
  supplierId: string
  email?: string
}): { username?: string; role?: string; supplierId?: string; email?: string } {
  const errors: { username?: string; role?: string; supplierId?: string; email?: string } = {}
  const trimmedUsername = params.username.trim()
  if (!trimmedUsername) {
    errors.username = 'Vui lòng nhập tên đăng nhập.'
  } else if (!USERNAME_REGEX.test(trimmedUsername)) {
    errors.username = 'Tên đăng nhập cần từ 3–100 ký tự, bắt đầu bằng chữ hoặc số (chỉ gồm chữ, số, ., _, @, -).'
  }
  if (!params.role) {
    errors.role = 'Vui lòng chọn vai trò cho tài khoản.'
  }
  const emailError = validateOptionalAdminEmail(params.email)
  if (emailError) {
    errors.email = emailError
  }
  const trimmedSupplierId = params.supplierId.trim()
  if (params.role === 'SUPPLIER') {
    if (!trimmedSupplierId) {
      errors.supplierId = 'Tài khoản Đối tác cung ứng bắt buộc có mã đơn vị cung ứng đang hoạt động.'
    } else if (!STRICT_UUID.test(trimmedSupplierId)) {
      errors.supplierId = 'Mã đơn vị cung ứng chưa đúng định dạng.'
    }
  } else if (trimmedSupplierId) {
    errors.supplierId = 'Chỉ vai trò Đối tác cung ứng mới được phép gắn mã đơn vị cung ứng.'
  }
  return errors
}

export function validateChangeRoleInput(params: {
  role: CleanCoreHumanRole | ''
  supplierId: string
  currentRole?: CleanCoreHumanRole
}): { role?: string; supplierId?: string } {
  const errors: { role?: string; supplierId?: string } = {}
  if (params.currentRole === 'PASSENGER' || params.role === 'PASSENGER') {
    errors.role = 'Vai trò Hành khách là cố định và không thể chuyển đổi qua lại với vai trò nội bộ hoặc đối tác cung ứng.'
  } else if (!params.role) {
    errors.role = 'Vui lòng chọn vai trò mới.'
  }
  const trimmedSupplierId = params.supplierId.trim()
  if (params.role === 'SUPPLIER') {
    if (!trimmedSupplierId) {
      errors.supplierId = 'Chuyển sang vai trò Đối tác cung ứng bắt buộc có mã đơn vị cung ứng đang hoạt động.'
    } else if (!STRICT_UUID.test(trimmedSupplierId)) {
      errors.supplierId = 'Mã đơn vị cung ứng chưa đúng định dạng.'
    }
  } else if (trimmedSupplierId) {
    errors.supplierId = 'Vai trò này không được gắn mã đơn vị cung ứng.'
  }
  return errors
}

export async function listAdminUsers(params: ListAdminUsersParams = {}): Promise<AdminUserPage> {
  const query: Record<string, string | number | undefined> = {
    page: params.page ?? 0,
    size: params.size ?? 20,
    sort: params.sort ?? 'username,asc',
  }
  if (params.q && params.q.trim()) query.q = params.q.trim()
  if (params.role) query.role = params.role
  if (params.status) query.status = params.status

  return cleanCoreRequest({
    method: 'GET',
    path: '/admin/users',
    auth: 'required',
    context: 'admin-users',
    query,
    signal: params.signal,
    decode: raw => decodeAdminUserPage(raw),
    fetchImpl: params.fetchImpl,
  })
}

export async function inviteAdminUser(params: {
  username: string
  role: CleanCoreHumanRole
  supplierId: string | null
  email?: string | null
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<AdminUserInvitation> {
  const normalizedEmail = params.email?.trim() ? params.email.trim().toLowerCase() : null
  const body: Record<string, string | null> = {
    username: params.username.trim(),
    role: params.role,
    supplierId: params.role === 'SUPPLIER' ? params.supplierId?.trim() || null : null,
  }
  if (normalizedEmail) {
    body.email = normalizedEmail
  }
  return cleanCoreRequest({
    method: 'POST',
    path: '/admin/users',
    auth: 'required',
    context: 'admin-users',
    body,
    signal: params.signal,
    decode: raw => decodeAdminUserInvitation(raw),
    fetchImpl: params.fetchImpl,
  })
}

export async function resetAdminUserActivation(params: {
  userId: string
  email?: string | null
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<AdminUserInvitation> {
  const normalizedEmail = params.email?.trim() ? params.email.trim().toLowerCase() : null
  return cleanCoreRequest({
    method: 'POST',
    path: `/admin/users/${params.userId}/reset`,
    auth: 'required',
    context: 'admin-users',
    ...(normalizedEmail ? { body: { email: normalizedEmail } } : {}),
    signal: params.signal,
    decode: raw => decodeAdminUserInvitation(raw),
    fetchImpl: params.fetchImpl,
  })
}

export async function changeAdminUserRole(params: {
  userId: string
  role: CleanCoreHumanRole
  supplierId: string | null
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<AdminUserRoleChangeResult> {
  return cleanCoreRequest({
    method: 'PUT',
    path: `/admin/users/${params.userId}/role`,
    auth: 'required',
    context: 'admin-users',
    body: {
      role: params.role,
      supplierId: params.role === 'SUPPLIER' ? params.supplierId?.trim() || null : null,
    },
    signal: params.signal,
    decode: raw => decodeAdminUserRoleChangeResult(raw),
    fetchImpl: params.fetchImpl,
  })
}

export async function disableAdminUser(params: {
  userId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<AdminUserStatusView> {
  return cleanCoreRequest({
    method: 'POST',
    path: `/admin/users/${params.userId}/disable`,
    auth: 'required',
    context: 'admin-users',
    signal: params.signal,
    decode: raw => decodeAdminUserStatusView(raw),
    fetchImpl: params.fetchImpl,
  })
}

export type AdminSupplierLookupItem = {
  id: string
  code: string
  name: string
  kind: string
  status: string
}

export type AdminSupplierLookupPage = {
  items: readonly AdminSupplierLookupItem[]
  total: number
  page: number
  size: number
}

export async function lookupAdminSuppliers(params: {
  q?: string
  status?: string
  kind?: string
  page?: number
  size?: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
} = {}): Promise<AdminSupplierLookupPage> {
  return cleanCoreRequest({
    method: 'GET',
    path: '/admin/suppliers/lookup',
    auth: 'required',
    context: 'admin-users',
    query: {
      ...(params.q?.trim() ? { q: params.q.trim() } : {}),
      ...(params.status ? { status: params.status } : {}),
      ...(params.kind ? { kind: params.kind } : {}),
      page: params.page ?? 0,
      size: params.size ?? 50,
    },
    signal: params.signal,
    decode: (raw): AdminSupplierLookupPage => {
      if (!isRecord(raw) || !Array.isArray(raw.items)) {
        throw new CleanCoreApiError({
          message: 'Danh sách tra cứu đối tác cung ứng không hợp lệ.',
          status: 502,
          kind: 'malformed',
          code: 'INVALID_ADMIN_SUPPLIER_LOOKUP',
        })
      }
      const items: AdminSupplierLookupItem[] = []
      for (const item of raw.items) {
        if (!isRecord(item) || typeof item.id !== 'string' || !STRICT_UUID.test(item.id)) continue
        items.push({
          id: item.id,
          code: typeof item.code === 'string' ? item.code : '',
          name: typeof item.name === 'string' ? item.name : item.id,
          kind: typeof item.kind === 'string' ? item.kind : '',
          status: typeof item.status === 'string' ? item.status : 'ACTIVE',
        })
      }
      return {
        items,
        total: typeof raw.total === 'number' ? raw.total : items.length,
        page: typeof raw.page === 'number' ? raw.page : 0,
        size: typeof raw.size === 'number' ? raw.size : 50,
      }
    },
    fetchImpl: params.fetchImpl,
  })
}

export async function enableAdminUser(params: {
  userId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<AdminUserStatusView> {
  return cleanCoreRequest({
    method: 'POST',
    path: `/admin/users/${params.userId}/enable`,
    auth: 'required',
    context: 'admin-users',
    signal: params.signal,
    decode: raw => decodeAdminUserStatusView(raw),
    fetchImpl: params.fetchImpl,
  })
}
