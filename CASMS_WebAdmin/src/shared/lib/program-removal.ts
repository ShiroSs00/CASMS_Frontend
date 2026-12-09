export type AffectedPackage = {
  packageId: string
  packageCode: string
  packageName: string
  status: string
}

export const PROGRAM_REMOVAL_ERROR_MESSAGES: Record<string, string> = {
  CRUISE_SERVICE_IN_USE_BY_PACKAGE: 'Dịch vụ này đang được sử dụng trong các gói sau. Cần điều chỉnh gói trước khi gỡ khỏi chuyến.',
  CRUISE_ACTIVITY_IN_USE_BY_PACKAGE: 'Hoạt động này đang được sử dụng trong các gói sau. Cần điều chỉnh gói trước khi gỡ khỏi chuyến.',
  CRUISE_EXCURSION_IN_USE_BY_PACKAGE: 'Tour trên bờ này đang được sử dụng trong các gói sau. Cần điều chỉnh gói trước khi gỡ khỏi chuyến.',
  CRUISE_SERVICE_HAS_PURCHASED_ENTITLEMENTS: 'Không thể gỡ dịch vụ vì đã có quyền lợi hành khách hoặc yêu cầu dịch vụ đang hiệu lực.',
  CRUISE_ACTIVITY_HAS_PURCHASED_ENTITLEMENTS: 'Không thể gỡ hoạt động vì đã có quyền lợi hoặc giao dịch hành khách.',
  CRUISE_EXCURSION_HAS_PURCHASED_ENTITLEMENTS: 'Không thể gỡ tour trên bờ vì đã có quyền lợi hoặc giao dịch hành khách.',
  CRUISE_SERVICE_HAS_STAFFING_DEPENDENCIES: 'Dịch vụ đang có bố trí vị trí hoặc phân công nhân sự đang xử lý. Cần xử lý nhân sự theo quy trình trước khi gỡ.',
  CRUISE_SERVICE_SUPPLY_CONFIRMED: 'Dịch vụ đã có phân công nhà cung cấp đã xác nhận (CONFIRMED). Không thể gỡ trực tiếp.',
  CRUISE_ACTIVITY_SUPPLY_CONFIRMED: 'Hoạt động đã có phân công nhà cung cấp đã xác nhận (CONFIRMED). Không thể gỡ trực tiếp.',
  CRUISE_EXCURSION_SUPPLY_CONFIRMED: 'Tour trên bờ đã có phân công nhà cung cấp đã xác nhận (CONFIRMED). Không thể gỡ trực tiếp.',
  STALE_REVISION: 'Hồ sơ chuyến khởi hành vừa được cập nhật ở nơi khác. Hệ thống đã cần tải lại phiên bản mới nhất trước khi xác nhận gỡ lại.',
}

export function extractAffectedPackages(details: unknown): AffectedPackage[] {
  if (!details || typeof details !== 'object' || Array.isArray(details)) return []
  const raw = (details as { affectedPackages?: unknown }).affectedPackages
  if (!Array.isArray(raw)) return []
  const out: AffectedPackage[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const row = item as Record<string, unknown>
    if (
      typeof row.packageId === 'string'
      && row.packageId.trim()
      && typeof row.packageCode === 'string'
      && typeof row.packageName === 'string'
      && typeof row.status === 'string'
    ) {
      out.push({
        packageId: row.packageId,
        packageCode: row.packageCode,
        packageName: row.packageName,
        status: row.status,
      })
    }
  }
  return out
}

export function formatProgramRemovalError(code: string | undefined, fallback: string): string {
  if (code && PROGRAM_REMOVAL_ERROR_MESSAGES[code]) return PROGRAM_REMOVAL_ERROR_MESSAGES[code]
  return fallback
}

export type PendingProgramRemovalKind = 'SERVICE' | 'ACTIVITY' | 'EXCURSION' | 'SERVING_WINDOW'

export type PendingProgramRemoval = {
  userId: string
  cruiseId: string
  kind: PendingProgramRemovalKind
  targetId: string
  targetName: string
  expectedRevision: number
  createdAtMs: number
  status: 'UNKNOWN' | 'STILL_PRESENT'
  observedRevision?: number | null
}

export type ProgramRemovalReadbackResult =
  | { outcome: 'CONFIRMED_REMOVED' }
  | { outcome: 'STILL_PRESENT'; observedRevision: number | null }
  | { outcome: 'INCONCLUSIVE'; reason: string }

export function createPendingProgramRemoval(params: {
  userId: string
  cruiseId: string
  kind: PendingProgramRemovalKind
  targetId: string
  targetName: string
  expectedRevision: number
}): PendingProgramRemoval {
  return {
    ...params,
    createdAtMs: Date.now(),
    status: 'UNKNOWN',
  }
}

export function pendingProgramRemovalLegacyV2Key(
  userId: string | null | undefined,
  cruiseId: string,
  kind: PendingProgramRemovalKind,
): string {
  return `casms:asm-program-remove-pending:v2:${userId || 'anon'}:${cruiseId}:${kind}`
}

export function pendingProgramRemovalKey(
  userId: string | null | undefined,
  cruiseId: string,
  kind: PendingProgramRemovalKind,
  targetId: string,
): string {
  return `casms:asm-program-remove-pending:v3:${userId || 'anon'}:${cruiseId}:${kind}:${targetId}`
}

function parsePendingProgramRemoval(
  raw: string | null,
  expectedUserId: string,
  expectedCruiseId: string,
  expectedKind: PendingProgramRemovalKind,
  expectedTargetId?: string,
): PendingProgramRemoval | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<PendingProgramRemoval>
    if (
      !parsed
      || typeof parsed !== 'object'
      || parsed.userId !== expectedUserId
      || parsed.cruiseId !== expectedCruiseId
      || parsed.kind !== expectedKind
      || typeof parsed.targetId !== 'string'
      || !parsed.targetId.trim()
      || (expectedTargetId && parsed.targetId !== expectedTargetId)
      || typeof parsed.targetName !== 'string'
      || typeof parsed.expectedRevision !== 'number'
      || !Number.isFinite(parsed.expectedRevision)
      || typeof parsed.createdAtMs !== 'number'
      || !Number.isFinite(parsed.createdAtMs)
      || parsed.createdAtMs <= 0
    ) {
      return null
    }
    const status = parsed.status === 'STILL_PRESENT' ? 'STILL_PRESENT' : 'UNKNOWN'
    return {
      userId: parsed.userId,
      cruiseId: parsed.cruiseId,
      kind: parsed.kind,
      targetId: parsed.targetId,
      targetName: parsed.targetName,
      expectedRevision: parsed.expectedRevision,
      createdAtMs: parsed.createdAtMs,
      status,
      observedRevision: typeof parsed.observedRevision === 'number' && Number.isFinite(parsed.observedRevision)
        ? parsed.observedRevision
        : null,
    }
  } catch {
    return null
  }
}

function migrateLegacyV2PendingRemoval(
  storage: Storage,
  userId: string,
  cruiseId: string,
  kind: PendingProgramRemovalKind,
): void {
  try {
    const v2Key = pendingProgramRemovalLegacyV2Key(userId, cruiseId, kind)
    const raw = storage.getItem(v2Key)
    if (!raw) return
    const parsed = parsePendingProgramRemoval(raw, userId, cruiseId, kind)
    if (!parsed) return
    const v3Key = pendingProgramRemovalKey(userId, cruiseId, kind, parsed.targetId)
    if (!storage.getItem(v3Key)) {
      storage.setItem(v3Key, JSON.stringify(parsed))
    }
    storage.removeItem(v2Key)
  } catch {
    // Ignore storage restrictions; preserve legacy entry rather than discarding it.
  }
}

export function loadPendingProgramRemoval(
  userId: string | null | undefined,
  cruiseId: string,
  kind: PendingProgramRemovalKind,
  targetId: string,
  storageOverride?: Storage,
): PendingProgramRemoval | null {
  const storage = storageOverride ?? (typeof window !== 'undefined' ? window.sessionStorage : undefined)
  if (!userId || !targetId || !storage) return null
  migrateLegacyV2PendingRemoval(storage, userId, cruiseId, kind)
  try {
    const raw = storage.getItem(pendingProgramRemovalKey(userId, cruiseId, kind, targetId))
    return parsePendingProgramRemoval(raw, userId, cruiseId, kind, targetId)
  } catch {
    return null
  }
}

export function listPendingProgramRemovals(
  userId: string | null | undefined,
  cruiseId: string,
  kind: PendingProgramRemovalKind,
  storageOverride?: Storage,
): PendingProgramRemoval[] {
  const storage = storageOverride ?? (typeof window !== 'undefined' ? window.sessionStorage : undefined)
  if (!userId || !storage) return []
  migrateLegacyV2PendingRemoval(storage, userId, cruiseId, kind)
  const prefix = `casms:asm-program-remove-pending:v3:${userId}:${cruiseId}:${kind}:`
  const out: PendingProgramRemoval[] = []
  try {
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i)
      if (!k || !k.startsWith(prefix)) continue
      const targetId = k.slice(prefix.length)
      const parsed = parsePendingProgramRemoval(storage.getItem(k), userId, cruiseId, kind, targetId)
      if (parsed) out.push(parsed)
    }
  } catch {
    return []
  }
  return out.sort((a, b) => a.createdAtMs - b.createdAtMs)
}

export function savePendingProgramRemoval(
  userId: string | null | undefined,
  cruiseId: string,
  kind: PendingProgramRemovalKind,
  targetId: string,
  intent: PendingProgramRemoval | null,
  storageOverride?: Storage,
): void {
  const storage = storageOverride ?? (typeof window !== 'undefined' ? window.sessionStorage : undefined)
  if (!userId || !targetId || !storage) return
  try {
    const key = pendingProgramRemovalKey(userId, cruiseId, kind, targetId)
    if (!intent) storage.removeItem(key)
    else storage.setItem(key, JSON.stringify(intent))
  } catch {
    // Ignore storage restrictions
  }
}

export function evaluateProgramRemovalReadback(
  intent: PendingProgramRemoval,
  payload: unknown,
): ProgramRemovalReadbackResult {
  if (intent.kind === 'SERVICE') {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { outcome: 'INCONCLUSIVE', reason: 'Phản hồi dữ liệu đề nghị bố trí không hợp lệ. Giữ trạng thái chưa xác định.' }
    }
    const view = payload as { requests?: unknown; cruiseRevision?: unknown }
    if (!Array.isArray(view.requests)) {
      return { outcome: 'INCONCLUSIVE', reason: 'Thiếu danh sách đề nghị bố trí hợp lệ từ máy chủ. Giữ trạng thái chưa xác định.' }
    }
    const observedRevision = typeof view.cruiseRevision === 'number' && Number.isFinite(view.cruiseRevision)
      ? view.cruiseRevision
      : null
    for (const item of view.requests) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        return { outcome: 'INCONCLUSIVE', reason: 'Dữ liệu phản hồi dịch vụ không đầy đủ. Giữ trạng thái chưa xác định.' }
      }
      const row = item as { serviceId?: unknown }
      if (typeof row.serviceId !== 'string' || !row.serviceId.trim()) {
        return { outcome: 'INCONCLUSIVE', reason: 'Thiếu mã định danh dịch vụ trong dữ liệu đọc lại. Giữ trạng thái chưa xác định.' }
      }
      if (row.serviceId === intent.targetId) {
        return { outcome: 'STILL_PRESENT', observedRevision }
      }
    }
    return {
      outcome: 'INCONCLUSIVE',
      reason: 'Không thấy dịch vụ trong danh sách đề nghị bố trí, nhưng máy chủ chưa có API xác nhận toàn bộ danh sách dịch vụ thuộc chuyến. Vui lòng kiểm tra lại chương trình và gói dịch vụ trước khi thao tác tiếp.',
    }
  }

  if (!Array.isArray(payload)) {
    return { outcome: 'INCONCLUSIVE', reason: 'Danh sách đọc lại từ máy chủ không hợp lệ. Giữ trạng thái chưa xác định.' }
  }
  for (const item of payload) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { outcome: 'INCONCLUSIVE', reason: 'Phần tử trong danh sách đọc lại không hợp lệ. Giữ trạng thái chưa xác định.' }
    }
    const row = item as { id?: unknown; shoreExcursionId?: unknown }
    const rowId = typeof row.id === 'string' && row.id.trim()
      ? row.id
      : typeof row.shoreExcursionId === 'string' && row.shoreExcursionId.trim()
        ? row.shoreExcursionId
        : null
    if (!rowId) {
      return { outcome: 'INCONCLUSIVE', reason: 'Thiếu mã định danh mục chương trình trong dữ liệu đọc lại. Giữ trạng thái chưa xác định.' }
    }
    if (rowId === intent.targetId) {
      return { outcome: 'STILL_PRESENT', observedRevision: null }
    }
  }
  return { outcome: 'CONFIRMED_REMOVED' }
}
