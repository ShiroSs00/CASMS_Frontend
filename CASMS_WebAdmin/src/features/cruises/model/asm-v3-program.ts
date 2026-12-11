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

export {
  createPendingProgramRemoval,
  evaluateProgramRemovalReadback,
  extractAffectedPackages,
  formatProgramRemovalError,
  listPendingProgramRemovals,
  loadPendingProgramRemoval,
  pendingProgramRemovalKey,
  pendingProgramRemovalLegacyV2Key,
  PROGRAM_REMOVAL_ERROR_MESSAGES,
  savePendingProgramRemoval,
  type AffectedPackage,
  type PendingProgramRemoval,
  type PendingProgramRemovalKind,
  type ProgramRemovalReadbackResult,
} from '@/shared/lib/program-removal'
