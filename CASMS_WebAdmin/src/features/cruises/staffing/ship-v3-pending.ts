import {
  detachedPos,
  movedPos,
  placedPos,
  placedService,
  sameAreas,
  type ShipV3Action,
} from './ship-v3-review-model'
import type { ReviewDetails, StaffingRequest } from './staffing-api'

export type ShipV3PlanTarget =
  | { op: 'SAVE_AREAS'; activeAreaIds: string[] }
  | { op: 'ASSIGN_POS'; areaId: string; terminalId: string }
  | { op: 'MOVE_POS'; areaId: string; terminalId: string; previousAreaId: string | null }
  | { op: 'DETACH_POS'; areaId: string; terminalId: string }
  | { op: 'PLACE_SERVICE'; serviceId: string; areaId: string; terminalId: string | null; supplyAssignmentId?: string | null }

export type ShipV3PendingBase = {
  operationId: string
  actorId: string
  cruiseId: string
  requestId: string
  workflowVersion: 'V3'
  expectedRevision: number
  beforeStatus: string
  completedSteps: string[]
  unresolvedLabel: string
  acknowledged: boolean
  createdAt: string
}

export type ShipV3PendingIntent =
  | (ShipV3PendingBase & {
    kind: 'plan'
    target: ShipV3PlanTarget
  })
  | (ShipV3PendingBase & {
    kind: 'transition'
    action: ShipV3Action
    reason?: string
  })

export type ShipV3PendingLoadResult =
  | { status: 'NONE' }
  | { status: 'FOUND'; intent: ShipV3PendingIntent }
  | { status: 'CORRUPT'; reason: string }

export type ShipV3PendingPersistResult =
  | { ok: true }
  | { ok: false; reason: string }

const STORAGE_PREFIX = 'casms:ship-v3-pending'
const VALID_ACTIONS = new Set<ShipV3Action>(['SHIP_CHECKED', 'SHIP_RETURN_FINANCE', 'SHIP_RETURN_ASM'])

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function validTarget(raw: unknown): raw is ShipV3PlanTarget {
  if (!raw || typeof raw !== 'object') return false
  const target = raw as Partial<ShipV3PlanTarget> & Record<string, unknown>
  switch (target.op) {
    case 'SAVE_AREAS':
      return Array.isArray(target.activeAreaIds) && target.activeAreaIds.every(nonEmptyString)
    case 'ASSIGN_POS':
    case 'DETACH_POS':
      return nonEmptyString(target.areaId) && nonEmptyString(target.terminalId)
    case 'MOVE_POS':
      return nonEmptyString(target.areaId)
        && nonEmptyString(target.terminalId)
        && (target.previousAreaId === null || nonEmptyString(target.previousAreaId))
    case 'PLACE_SERVICE':
      return nonEmptyString(target.serviceId)
        && nonEmptyString(target.areaId)
        && (target.terminalId === null || nonEmptyString(target.terminalId))
        && (target.supplyAssignmentId === undefined || target.supplyAssignmentId === null || nonEmptyString(target.supplyAssignmentId))
    default:
      return false
  }
}

export function shipV3PendingKey(actorId: string, cruiseId: string, requestId: string): string {
  return `${STORAGE_PREFIX}:${actorId}:${cruiseId}:${requestId}`
}

export function parseShipV3Pending(
  raw: string,
  expected: { actorId: string; cruiseId: string; requestId: string },
): ShipV3PendingLoadResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { status: 'CORRUPT', reason: 'Dữ liệu trạng thái chờ đối chiếu bị hỏng. Hệ thống giữ khóa ghi cho đến khi đối chiếu xong với máy chủ.' }
  }
  if (!parsed || typeof parsed !== 'object') {
    return { status: 'CORRUPT', reason: 'Dữ liệu trạng thái chờ đối chiếu không đúng định dạng.' }
  }
  const value = parsed as Partial<ShipV3PendingIntent> & Record<string, unknown>
  const baseValid =
    nonEmptyString(value.operationId)
    && value.actorId === expected.actorId
    && value.cruiseId === expected.cruiseId
    && value.requestId === expected.requestId
    && value.workflowVersion === 'V3'
    && Number.isSafeInteger(value.expectedRevision)
    && (value.expectedRevision as number) >= 0
    && nonEmptyString(value.beforeStatus)
    && Array.isArray(value.completedSteps)
    && value.completedSteps.every(step => typeof step === 'string')
    && nonEmptyString(value.unresolvedLabel)
    && typeof value.acknowledged === 'boolean'
    && nonEmptyString(value.createdAt)
  if (!baseValid) {
    return { status: 'CORRUPT', reason: 'Bằng chứng thao tác chưa hoàn tất không khớp phiên làm việc hoặc yêu cầu hiện hành.' }
  }
  if (value.kind === 'plan' && validTarget(value.target)) {
    return { status: 'FOUND', intent: value as ShipV3PendingIntent }
  }
  if (
    value.kind === 'transition'
    && typeof value.action === 'string'
    && VALID_ACTIONS.has(value.action as ShipV3Action)
    && (value.reason === undefined || typeof value.reason === 'string')
  ) {
    return { status: 'FOUND', intent: value as ShipV3PendingIntent }
  }
  return { status: 'CORRUPT', reason: 'Loại thao tác trong trạng thái chờ đối chiếu không hợp lệ.' }
}

export function loadShipV3Pending(
  actorId: string | null | undefined,
  cruiseId: string,
  requestId: string,
  storage?: Pick<Storage, 'getItem'>,
): ShipV3PendingLoadResult {
  if (!nonEmptyString(actorId) || !nonEmptyString(cruiseId) || !nonEmptyString(requestId)) {
    return { status: 'NONE' }
  }
  const store = storage ?? (typeof globalThis !== 'undefined' ? globalThis.localStorage : undefined)
  if (!store) {
    return { status: 'CORRUPT', reason: 'Trình duyệt không hỗ trợ bộ nhớ cục bộ để khôi phục thao tác an toàn.' }
  }
  try {
    const raw = store.getItem(shipV3PendingKey(actorId, cruiseId, requestId))
    if (raw === null) return { status: 'NONE' }
    return parseShipV3Pending(raw, { actorId, cruiseId, requestId })
  } catch {
    return { status: 'CORRUPT', reason: 'Không thể đọc bộ nhớ khôi phục thao tác. Hệ thống tạm khóa ghi để đảm bảo an toàn.' }
  }
}

export function persistShipV3Pending(
  intent: ShipV3PendingIntent,
  options?: { allowUpdateSameOperation?: boolean; storage?: Pick<Storage, 'getItem' | 'setItem'> },
): ShipV3PendingPersistResult {
  const store = options?.storage ?? (typeof globalThis !== 'undefined' ? globalThis.localStorage : undefined)
  if (!store) {
    return { ok: false, reason: 'Bộ nhớ cục bộ không khả dụng — không thể lưu bằng chứng trước khi gửi yêu cầu.' }
  }
  const key = shipV3PendingKey(intent.actorId, intent.cruiseId, intent.requestId)
  try {
    const existingRaw = store.getItem(key)
    if (existingRaw !== null) {
      const existing = parseShipV3Pending(existingRaw, {
        actorId: intent.actorId,
        cruiseId: intent.cruiseId,
        requestId: intent.requestId,
      })
      if (existing.status === 'CORRUPT') {
        return { ok: false, reason: existing.reason }
      }
      if (existing.status === 'FOUND') {
        const sameOp = options?.allowUpdateSameOperation && existing.intent.operationId === intent.operationId
        if (!sameOp) {
          return {
            ok: false,
            reason: 'Đang có một thao tác phương án tàu chưa đối chiếu xong. Hãy đối chiếu với máy chủ trước khi gửi thao tác khác.',
          }
        }
      }
    }
    const serialized = JSON.stringify(intent)
    store.setItem(key, serialized)
    const verify = store.getItem(key)
    if (verify !== serialized) {
      return { ok: false, reason: 'Không xác minh được việc lưu bằng chứng thao tác trước khi gửi.' }
    }
    return { ok: true }
  } catch {
    return { ok: false, reason: 'Bộ nhớ cục bộ không ghi được — hệ thống chặn gửi thao tác để tránh mất khả năng đối chiếu.' }
  }
}

export function clearShipV3Pending(
  actorId: string | null | undefined,
  cruiseId: string,
  requestId: string,
  storage?: Pick<Storage, 'removeItem'>,
): void {
  if (!nonEmptyString(actorId) || !nonEmptyString(cruiseId) || !nonEmptyString(requestId)) return
  const store = storage ?? (typeof globalThis !== 'undefined' ? globalThis.localStorage : undefined)
  if (!store) return
  try {
    store.removeItem(shipV3PendingKey(actorId, cruiseId, requestId))
  } catch {
    // Ignore storage removal errors on cleanup
  }
}

export function matchesShipV3PendingTarget(
  details: ReviewDetails,
  before: Pick<StaffingRequest, 'id' | 'cruiseId'>,
  target: ShipV3PlanTarget,
): boolean {
  const beforeRef = before as StaffingRequest
  switch (target.op) {
    case 'SAVE_AREAS':
      return sameAreas(details, target.activeAreaIds)
    case 'ASSIGN_POS':
      return placedPos(details, target.areaId, target.terminalId)
    case 'MOVE_POS':
      return movedPos(details, beforeRef, target.areaId, target.terminalId, target.previousAreaId)
    case 'DETACH_POS':
      return detachedPos(details, beforeRef, target.areaId, target.terminalId)
    case 'PLACE_SERVICE':
      return placedService(
        details,
        target.serviceId,
        { areaId: target.areaId, terminalId: target.terminalId },
        target.supplyAssignmentId,
      )
  }
}

export function buildBeforeSnapshotFromPending(intent: ShipV3PendingIntent): StaffingRequest {
  return {
    id: intent.requestId,
    cruiseId: intent.cruiseId,
    workflowVersion: 'V3',
    status: intent.beforeStatus,
    revision: intent.expectedRevision,
  } as StaffingRequest
}
