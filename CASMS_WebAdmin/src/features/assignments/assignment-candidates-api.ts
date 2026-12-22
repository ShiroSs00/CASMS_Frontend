/**
 * Clean Core Scoped Assignment Candidates API & runtime decoders (P01-D).
 * Verified against BE RbacAdminApi.java, AccountService.listAssignmentCandidates() @ 9d2cbd76 (V25 RBAC-R2).
 *
 * Scope rules enforced by BE:
 * - CRUISE_MANAGER -> ACTIVITY_SERVICE_MANAGER only.
 * - OPERATIONS_MANAGER -> CRUISE_MANAGER, SHIP_MANAGER, STAFF_MANAGER only.
 * - All other roles -> 403 Forbidden.
 */

import { cleanCoreRequest } from '@/shared/api/clean-core-client'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  CLEAN_CORE_HUMAN_ROLES,
  type CleanCoreHumanRole,
  type WebAdminCleanCoreRole,
} from '@/shared/api/clean-core-roles'

export type AssignmentTargetRole =
  | 'CRUISE_MANAGER'
  | 'SHIP_MANAGER'
  | 'STAFF_MANAGER'
  | 'ACTIVITY_SERVICE_MANAGER'

export type AssignmentCandidate = {
  id: string
  username: string
  role: CleanCoreHumanRole
  eligible: boolean
}

export type AssignmentCandidatePage = {
  items: readonly AssignmentCandidate[]
  total: number
  page: number
  size: number
}

export const ALLOWED_CANDIDATE_TARGET_ROLES: Readonly<
  Record<WebAdminCleanCoreRole, readonly AssignmentTargetRole[]>
> = {
  ADMIN: [],
  CRUISE_MANAGER: ['ACTIVITY_SERVICE_MANAGER'],
  OPERATIONS_MANAGER: ['CRUISE_MANAGER', 'SHIP_MANAGER', 'STAFF_MANAGER'],
  ACTIVITY_SERVICE_MANAGER: [],
  SHIP_MANAGER: [],
  STAFF_MANAGER: [],
  FINANCE_OFFICER: [],
  SUPPLIER: [],
}

const STRICT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function getAllowedCandidateRolesForActor(
  actorRole: WebAdminCleanCoreRole,
): readonly AssignmentTargetRole[] {
  return ALLOWED_CANDIDATE_TARGET_ROLES[actorRole]
}

export function isCandidateLookupAllowed(
  actorRole: WebAdminCleanCoreRole,
  targetRole: CleanCoreHumanRole,
): boolean {
  return (ALLOWED_CANDIDATE_TARGET_ROLES[actorRole] as readonly string[]).includes(targetRole)
}

export function decodeAssignmentCandidate(raw: unknown): AssignmentCandidate {
  if (!isRecord(raw)) {
    throw new CleanCoreApiError({
      message: 'Dữ liệu ứng viên phân công không đúng định dạng.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_CANDIDATE_ITEM',
    })
  }
  if (typeof raw.id !== 'string' || !STRICT_UUID.test(raw.id)) {
    throw new CleanCoreApiError({
      message: 'Mã ứng viên phân công không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_CANDIDATE_ID',
    })
  }
  if (typeof raw.username !== 'string' || !raw.username.trim()) {
    throw new CleanCoreApiError({
      message: 'Tên đăng nhập ứng viên không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_CANDIDATE_USERNAME',
    })
  }
  if (typeof raw.role !== 'string' || !(CLEAN_CORE_HUMAN_ROLES as readonly string[]).includes(raw.role)) {
    throw new CleanCoreApiError({
      message: 'Vai trò ứng viên không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_CANDIDATE_ROLE',
    })
  }
  if (typeof raw.eligible !== 'boolean') {
    throw new CleanCoreApiError({
      message: 'Trạng thái đủ điều kiện của ứng viên không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_CANDIDATE_ELIGIBLE',
    })
  }
  return {
    id: raw.id,
    username: raw.username.trim(),
    role: raw.role as CleanCoreHumanRole,
    eligible: raw.eligible,
  }
}

export function decodeAssignmentCandidatePage(
  raw: unknown,
  expectedRole?: AssignmentTargetRole,
): AssignmentCandidatePage {
  if (!isRecord(raw) || !Array.isArray(raw.items)) {
    throw new CleanCoreApiError({
      message: 'Phản hồi danh sách ứng viên không đúng cấu trúc.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_CANDIDATE_PAGE',
    })
  }
  if (
    typeof raw.total !== 'number'
    || !Number.isInteger(raw.total)
    || raw.total < 0
    || typeof raw.page !== 'number'
    || !Number.isInteger(raw.page)
    || raw.page < 0
    || typeof raw.size !== 'number'
    || !Number.isInteger(raw.size)
    || raw.size < 1
  ) {
    throw new CleanCoreApiError({
      message: 'Thông tin phân trang ứng viên không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_CANDIDATE_PAGINATION',
    })
  }
  const items = raw.items.map(decodeAssignmentCandidate)
  if (expectedRole && items.some(item => item.role !== expectedRole)) {
    throw new CleanCoreApiError({
      message: 'Danh sách nhân sự chưa khớp vai trò đã chọn. Vui lòng tải lại.',
      status: 502,
      kind: 'malformed',
      code: 'CANDIDATE_ROLE_MISMATCH',
    })
  }
  return {
    items,
    total: raw.total,
    page: raw.page,
    size: raw.size,
  }
}

export async function listAssignmentCandidates(params: {
  role: AssignmentTargetRole
  q?: string
  page?: number
  size?: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<AssignmentCandidatePage> {
  const query: Record<string, string | number | undefined> = {
    role: params.role,
    page: params.page ?? 0,
    size: params.size ?? 20,
  }
  if (params.q && params.q.trim()) {
    query.q = params.q.trim()
  }

  return cleanCoreRequest({
    method: 'GET',
    path: '/assignments/candidates',
    auth: 'required',
    context: 'assignments',
    query,
    signal: params.signal,
    decode: raw => decodeAssignmentCandidatePage(raw, params.role),
    fetchImpl: params.fetchImpl,
  })
}
