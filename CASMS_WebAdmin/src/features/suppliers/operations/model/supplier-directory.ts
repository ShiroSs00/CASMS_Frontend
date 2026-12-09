import type { SupplierListItem, SupplierStatus, SupplierVerification } from '../../model/supplier-list'
import type { SupplierCapability, SupplierClassificationDto, SupplierEngagement } from './supplier-v3'

/** Exact external-supplier exclusion list matching Backend SupplierService.EXTERNAL_SUPPLIER. */
export const EXCLUDED_INTERNAL_SUPPLIER_TYPES = new Set([
  'UNRESOLVED_SOURCE',
  'INTERNAL_SHIP',
  'INTERNAL_FLEET',
  'CASMS_SIMULATION_ONLY',
])

export type SupplierDirectoryScope =
  | 'COMMERCIAL'
  | 'INTERNAL_SHIP'
  | 'INTERNAL_FLEET'
  | 'CASMS_SIMULATION_ONLY'
  | 'UNRESOLVED_SOURCE'

export const SUPPLIER_DIRECTORY_SCOPE_LABELS: Record<SupplierDirectoryScope, string> = {
  COMMERCIAL: 'Nhà cung ứng thương mại',
  INTERNAL_SHIP: 'Nguồn lực tàu nội bộ (INTERNAL_SHIP)',
  INTERNAL_FLEET: 'Đội tàu nội bộ (INTERNAL_FLEET)',
  CASMS_SIMULATION_ONLY: 'Dữ liệu mô phỏng (CASMS_SIMULATION_ONLY)',
  UNRESOLVED_SOURCE: 'Nguồn chưa xác định (UNRESOLVED_SOURCE)',
}

export function parseSupplierDirectoryScope(raw: string | null | undefined, allowInternal: boolean): SupplierDirectoryScope {
  if (!allowInternal) return 'COMMERCIAL'
  if (
    raw === 'INTERNAL_SHIP'
    || raw === 'INTERNAL_FLEET'
    || raw === 'CASMS_SIMULATION_ONLY'
    || raw === 'UNRESOLVED_SOURCE'
  ) {
    return raw
  }
  return 'COMMERCIAL'
}

export function buildScopedInternalSupplierRows(
  identities: readonly SupplierListItem[],
  scope: Exclude<SupplierDirectoryScope, 'COMMERCIAL'>,
): SupplierDirectoryRow[] {
  const rows: SupplierDirectoryRow[] = []
  for (const item of identities) {
    const normalizedType = item.supplierType?.trim().toUpperCase() ?? ''
    if (normalizedType !== scope) continue
    rows.push({
      supplierId: item.id,
      supplierName: item.supplierName,
      supplierType: normalizedType,
      contactName: item.contactName,
      contactPhone: item.contactPhone,
      contactEmail: item.contactEmail,
      status: item.status,
      verificationStatus: item.verificationStatus,
      updatedAt: item.updatedAt ?? null,
      engagementType: null,
      capabilities: [],
      classificationState: 'UNAVAILABLE',
      hasIdentityData: true,
    })
  }
  return rows
}

export type SupplierDeleteProbe =
  | { kind: 'FOUND'; supplierId: string }
  | { kind: 'NOT_FOUND' }
  | { kind: 'ERROR'; status?: number; message: string }

export type SupplierDeleteReconcileResult =
  | { outcome: 'VERIFIED_DELETED'; clearLock: true }
  | { outcome: 'STILL_EXISTS'; clearLock: false; message: string }
  | { outcome: 'KEEP_LOCK'; clearLock: false; message: string }

/**
 * ECO-R1.7: Identity-specific delete reconciliation via GET /api/suppliers/{supplierId}.
 * Absence from filtered commercial list NEVER proves deletion; only definitive authorized 404 does.
 */
export function reconcileSupplierDeleteProbe(
  expectedSupplierId: string,
  probe: SupplierDeleteProbe,
): SupplierDeleteReconcileResult {
  if (probe.kind === 'NOT_FOUND') {
    return { outcome: 'VERIFIED_DELETED', clearLock: true }
  }
  if (probe.kind === 'FOUND') {
    if (probe.supplierId !== expectedSupplierId) {
      return {
        outcome: 'KEEP_LOCK',
        clearLock: false,
        message: 'Định danh nhà cung ứng đọc lại không khớp bản ghi cần đối chiếu. Tiếp tục giữ khóa.',
      }
    }
    return {
      outcome: 'STILL_EXISTS',
      clearLock: false,
      message: 'Nhà cung ứng vẫn tồn tại trên máy chủ (theo truy vấn định danh trực tiếp). Chưa thể xác nhận thao tác xóa trước đó đã hoàn tất — tiếp tục giữ khóa.',
    }
  }
  return {
    outcome: 'KEEP_LOCK',
    clearLock: false,
    message: probe.status === 403
      ? 'Không đủ quyền đối chiếu trực tiếp bản ghi nhà cung ứng (403). Không thể kết luận đã xóa — tiếp tục giữ khóa.'
      : probe.message || 'Chưa đối chiếu được trạng thái xóa trực tiếp từ máy chủ. Tiếp tục giữ khóa.',
  }
}

export type ClassificationState = 'CLASSIFIED' | 'UNCLASSIFIED' | 'UNAVAILABLE'

export type SupplierDirectorySort = 'name_asc' | 'name_desc' | 'status' | 'updated_desc'

export type SupplierDirectoryPageSize = 10 | 20 | 50

export type SupplierDirectoryRow = {
  supplierId: string
  supplierName: string
  supplierType: string | null
  contactName: string | null
  contactPhone: string | null
  contactEmail: string | null
  status: SupplierStatus
  verificationStatus: SupplierVerification
  updatedAt: string | null
  engagementType: SupplierEngagement | null
  capabilities: SupplierCapability[]
  classificationState: ClassificationState
  hasIdentityData: boolean
}

export type SupplierDirectoryFilters = {
  keyword: string
  supplierType: string
  capability: SupplierCapability | ''
  engagementType: SupplierEngagement | ''
  status: SupplierStatus | ''
  verificationStatus: SupplierVerification | ''
  sortBy: SupplierDirectorySort
}

export type SupplierDirectorySummary = {
  total: number
  active: number
  inactive: number
  /** null when classification API failed — never falsely reported as 0. */
  unclassified: number | null
}

export type SupplierDirectoryPage = {
  items: SupplierDirectoryRow[]
  page: number
  pageSize: SupplierDirectoryPageSize
  totalItems: number
  totalPages: number
  startIndex: number
  endIndex: number
}

export const DEFAULT_DIRECTORY_FILTERS: SupplierDirectoryFilters = {
  keyword: '',
  supplierType: '',
  capability: '',
  engagementType: '',
  status: '',
  verificationStatus: '',
  sortBy: 'name_asc',
}

export function isExternalSupplierType(supplierType: string | null | undefined): boolean {
  const normalized = supplierType?.trim().toUpperCase() ?? ''
  return !EXCLUDED_INTERNAL_SUPPLIER_TYPES.has(normalized)
}

export function normalizeVietnameseSearch(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase('vi-VN')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
}

function classifyRowState(
  cls: SupplierClassificationDto | undefined,
  classificationFailed: boolean,
): { engagementType: SupplierEngagement | null; capabilities: SupplierCapability[]; state: ClassificationState } {
  if (classificationFailed) {
    return { engagementType: null, capabilities: [], state: 'UNAVAILABLE' }
  }
  if (!cls) {
    return { engagementType: null, capabilities: [], state: 'UNCLASSIFIED' }
  }
  const caps = cls.capabilities.filter((cap) => cap !== 'UNCLASSIFIED' && cap !== 'INTERNAL_SHIP')
  const classified = Boolean(cls.engagementType) && caps.length > 0
  return {
    engagementType: cls.engagementType ?? null,
    capabilities: caps,
    state: classified ? 'CLASSIFIED' : 'UNCLASSIFIED',
  }
}

/**
 * Canonical identity + classification reconciliation by supplierId (never by name).
 * Excludes INTERNAL_SHIP / internal fleet suppliers and preserves unclassified external suppliers.
 */
export function reconcileSupplierDirectory({
  identities,
  classifications,
  classificationFailed = false,
}: {
  identities: readonly SupplierListItem[]
  classifications: readonly SupplierClassificationDto[]
  classificationFailed?: boolean
}): SupplierDirectoryRow[] {
  const classMap = new Map<string, SupplierClassificationDto>()
  for (const cls of classifications) {
    if (cls.capabilities.includes('INTERNAL_SHIP')) continue
    classMap.set(cls.supplierId, cls)
  }

  const rows: SupplierDirectoryRow[] = []
  const seen = new Set<string>()

  for (const item of identities) {
    if (!isExternalSupplierType(item.supplierType)) continue
    const cls = classMap.get(item.id)
    if (cls?.capabilities.includes('INTERNAL_SHIP')) continue
    const resolved = classifyRowState(cls, classificationFailed)
    seen.add(item.id)
    rows.push({
      supplierId: item.id,
      supplierName: item.supplierName,
      supplierType: item.supplierType?.trim() || null,
      contactName: item.contactName,
      contactPhone: item.contactPhone,
      contactEmail: item.contactEmail,
      status: item.status,
      verificationStatus: item.verificationStatus,
      updatedAt: item.updatedAt ?? null,
      engagementType: resolved.engagementType,
      capabilities: resolved.capabilities,
      classificationState: resolved.state,
      hasIdentityData: true,
    })
  }

  // Include external classification rows even if identity list failed or omitted them.
  if (!classificationFailed) {
    for (const cls of classifications) {
      if (seen.has(cls.supplierId) || cls.capabilities.includes('INTERNAL_SHIP')) continue
      const resolved = classifyRowState(cls, false)
      rows.push({
        supplierId: cls.supplierId,
        supplierName: cls.supplierName,
        supplierType: null,
        contactName: null,
        contactPhone: null,
        contactEmail: null,
        status: cls.status === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE',
        verificationStatus:
          cls.verificationStatus === 'VERIFIED' || cls.verificationStatus === 'REJECTED'
            ? cls.verificationStatus
            : 'PENDING',
        updatedAt: null,
        engagementType: resolved.engagementType,
        capabilities: resolved.capabilities,
        classificationState: resolved.state,
        hasIdentityData: false,
      })
    }
  }

  return rows
}

export function distinctSupplierTypes(rows: readonly SupplierDirectoryRow[]): string[] {
  const set = new Set<string>()
  for (const row of rows) {
    if (row.supplierType) set.add(row.supplierType)
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi-VN'))
}

export function filterAndSortSupplierDirectory(
  rows: readonly SupplierDirectoryRow[],
  filters: SupplierDirectoryFilters,
): SupplierDirectoryRow[] {
  const normKeyword = normalizeVietnameseSearch(filters.keyword)
  const filtered = rows.filter((row) => {
    if (normKeyword) {
      const hay = normalizeVietnameseSearch(
        [row.supplierName, row.supplierType ?? '', row.contactName ?? '', row.contactEmail ?? '', row.contactPhone ?? ''].join(' '),
      )
      if (!hay.includes(normKeyword)) return false
    }
    if (filters.supplierType && row.supplierType !== filters.supplierType) return false
    if (filters.status && row.status !== filters.status) return false
    if (filters.verificationStatus && row.verificationStatus !== filters.verificationStatus) return false
    if (filters.engagementType && row.engagementType !== filters.engagementType) return false
    if (filters.capability && !row.capabilities.includes(filters.capability)) return false
    return true
  })

  return [...filtered].sort((a, b) => {
    let cmp = 0
    if (filters.sortBy === 'name_asc') {
      cmp = a.supplierName.localeCompare(b.supplierName, 'vi-VN')
    } else if (filters.sortBy === 'name_desc') {
      cmp = b.supplierName.localeCompare(a.supplierName, 'vi-VN')
    } else if (filters.sortBy === 'status') {
      cmp = (a.status === 'ACTIVE' ? 0 : 1) - (b.status === 'ACTIVE' ? 0 : 1)
      if (cmp === 0) cmp = a.supplierName.localeCompare(b.supplierName, 'vi-VN')
    } else if (filters.sortBy === 'updated_desc') {
      cmp = (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')
      if (cmp === 0) cmp = a.supplierName.localeCompare(b.supplierName, 'vi-VN')
    }
    return cmp !== 0 ? cmp : a.supplierId.localeCompare(b.supplierId)
  })
}

export function paginateSupplierDirectory(
  rows: readonly SupplierDirectoryRow[],
  requestedPage: number,
  pageSize: SupplierDirectoryPageSize,
): SupplierDirectoryPage {
  const totalItems = rows.length
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize))
  const page = Math.min(Math.max(1, Math.floor(requestedPage)), totalPages)
  const startOffset = (page - 1) * pageSize
  const items = rows.slice(startOffset, startOffset + pageSize)
  return {
    items,
    page,
    pageSize,
    totalItems,
    totalPages,
    startIndex: totalItems === 0 ? 0 : startOffset + 1,
    endIndex: startOffset + items.length,
  }
}

/**
 * Operational summary over the full external supplier population (invariant under search/filters).
 * Keeps unclassified as null when classification data is unavailable.
 */
export function computeDirectorySummary(
  allExternalRows: readonly SupplierDirectoryRow[],
  classificationUnavailable: boolean,
): SupplierDirectorySummary {
  let active = 0
  let inactive = 0
  let unclassified = 0
  for (const row of allExternalRows) {
    if (row.status === 'ACTIVE') active += 1
    else inactive += 1
    if (row.classificationState === 'UNCLASSIFIED') unclassified += 1
  }
  return {
    total: allExternalRows.length,
    active,
    inactive,
    unclassified: classificationUnavailable ? null : unclassified,
  }
}
