import type { CompletionIssue } from '../api/asm-v3-api'
import type { AsmWorkspaceTab } from '../components/AsmCruiseOverview'

type ProgramTab = 'serving-windows' | 'activities' | 'excursions'
export type AsmTaskLink = {
  offerId?: string
  programKind?: ProgramTab
  occurrenceId?: string
  programAction?: 'supply' | 'price'
  resourceId?: string
  resourceKind?: 'ACTIVITY' | 'SERVICE' | 'SERVICE_COVERAGE' | 'SHORE'
  programCheck?: '1'
  locations?: '1'
  coverage?: '1'
}

const programTypes: Record<string, ProgramTab> = {
  SERVICE: 'serving-windows',
  SERVICE_WINDOW: 'serving-windows',
  SERVING_WINDOW: 'serving-windows',
  ACTIVITY: 'activities',
  SHORE: 'excursions',
  EXCURSION: 'excursions',
}
const programLabels = {
  'serving-windows': 'Mở dịch vụ',
  activities: 'Mở hoạt động',
  excursions: 'Mở tour bờ',
}

export function resolveIssueTarget(issue: CompletionIssue): { tab: AsmWorkspaceTab; label: string; extra?: AsmTaskLink } | null {
  const id = issue.id || undefined
  if (issue.code === 'SERVICE_PACKAGE_PROGRAM_MISSING') {
    return { tab: 'packages', label: 'Rà soát gói dịch vụ', extra: { resourceKind: issue.kind === 'ACTIVITY' || issue.kind === 'SERVICE' ? issue.kind : undefined, resourceId: id } }
  }
  if (issue.code === 'PACKAGE_COVERAGE_INCOMPLETE') {
    return { tab: 'program', label: 'Đối chiếu dịch vụ thuộc gói', extra: { programKind: 'serving-windows', resourceKind: 'SERVICE_COVERAGE', resourceId: id } }
  }
  if (issue.code === 'PACKAGE_PROGRAM_COMPONENT_MISSING') {
    const resourceKind = issue.kind === 'ACTIVITY' || issue.kind === 'SERVICE' ? issue.kind : undefined
    return { tab: 'program', label: 'Đối chiếu thành phần gói', extra: { programCheck: '1', resourceKind, resourceId: resourceKind ? id : undefined } }
  }
  if (issue.code === 'PACKAGE_SHORE_TOUR_MISSING') return { tab: 'packages', label: 'Rà soát quyền lợi tour', extra: { resourceKind: 'SHORE', resourceId: id } }
  if (['OFFER', 'PACKAGE_OFFER', 'FARE_OFFER'].includes(issue.kind)) {
    return { tab: 'packages', label: 'Mở Gói và giá', extra: { offerId: id } }
  }
  if (issue.kind === 'PACKAGE' || issue.code === 'BENEFIT_OCCURRENCE_UNBOUND' || issue.code === 'INCLUDED_BENEFIT_UNAVAILABLE') {
    return { tab: 'packages', label: 'Rà soát quyền lợi gói', extra: { coverage: '1' } }
  }
  if (['LOCATION', 'SERVICE_LOCATION', 'DECK'].includes(issue.kind) ||
      ['SERVICE_LOCATION_REQUIRED', 'SERVICE_DECK_REQUIRED'].includes(issue.code)) {
    return { tab: 'locations', label: 'Mở Đề nghị bố trí' }
  }
  const programKind = programTypes[issue.kind]
  if (programKind) return { tab: 'program', label: programLabels[programKind], extra: { programKind, occurrenceId: id, ...(id && (issue.code === 'V3_PROGRAM_SUPPLY_REQUIRED' || issue.code === 'V3_PROGRAM_PRICE_REQUIRED') ? { programAction: issue.code === 'V3_PROGRAM_SUPPLY_REQUIRED' ? 'supply' as const : 'price' as const } : {}) } }
  return null
}

export function asmIssueText(issue: CompletionIssue) {
  if (issue.code === 'V3_PROGRAM_PRICE_REQUIRED') return 'Chương trình chưa có giá bán hợp lệ.'
  if (issue.code === 'V3_PROGRAM_SUPPLY_REQUIRED') return 'Chương trình chưa có nguồn cung phù hợp.'
  return issue.message
}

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
