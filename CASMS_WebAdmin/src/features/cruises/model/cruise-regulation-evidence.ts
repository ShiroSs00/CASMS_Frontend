import { ApiError } from '@/shared/api'
import type { RegulationDocument, RegulationDocuments } from '../api/crm-v3-api'

export type CruiseRegulationDocRecord = RegulationDocument

export type StructuredOperationalRule = {
  id: string
  name: string
  regulationType: string | null
  value: string | null
  unit: string | null
  scope: string | null
  owningCruiseId: string | null
  status: string | null
}

export type SubmittedPrivateRegulation =
  | { state: 'present'; revision: number; content: string | null }
  | { state: 'omitted' }
  | { state: 'malformed' }

export type SubmittedDocumentVersionRefs =
  | { state: 'present'; ids: string[] }
  | { state: 'omitted'; ids: [] }
  | { state: 'malformed'; ids: string[]; invalidCount: number }

export type SubmittedStructuredRules =
  | { state: 'present'; rows: StructuredOperationalRule[] }
  | { state: 'omitted'; rows: [] }
  | { state: 'malformed'; rows: [] }

export type SubmittedRegulationSnapshot = {
  valid: boolean
  privateRegulation: SubmittedPrivateRegulation
  documentVersions: SubmittedDocumentVersionRefs
  structuredRules: SubmittedStructuredRules
}

export type ResolvedDocumentVersions = {
  total: number
  resolved: CruiseRegulationDocRecord[]
  unresolvedIds: string[]
}

export type CruiseRegulationSourceKind =
  | 'preparing'
  | 'submitted'
  | 'approved'
  | 'historical'
  | 'unavailable'

export type CruiseRegulationEvidenceSelection = {
  mode: CruiseRegulationSourceKind
  heading: string
  badgeLabel: string
  badgeTone: 'neutral' | 'info' | 'success' | 'warning'
  contextNote: string
  readOnly: boolean
  current: RegulationDocuments | null
  submitted: SubmittedRegulationSnapshot | null
  submittedResolution: ResolvedDocumentVersions | null
  previousSubmitted: {
    snapshot: SubmittedRegulationSnapshot
    resolution: ResolvedDocumentVersions
    revision: number | null
  } | null
  submittedRevision: number | null
}

export const REGULATION_SCOPE_LABELS: Record<'ALL' | 'DOMESTIC' | 'INTERNATIONAL', string> = {
  ALL: 'Mọi chuyến',
  DOMESTIC: 'Chuyến nội địa',
  INTERNATIONAL: 'Chuyến quốc tế',
}

export const REGULATION_READ_ONLY_REASON_LABELS: Record<string, string> = {
  PLAN_LOCKED: 'Hồ sơ chuyến khởi hành hiện đang bị khóa chỉnh sửa theo trạng thái xét duyệt.',
  NOT_COORDINATOR: 'Chỉ người phụ trách chuẩn bị chuyến (Coordinator) mới được chỉnh sửa quy định riêng.',
}

export function formatRegulationReadOnlyReason(reason: string | null | undefined): string {
  if (!reason) return 'Quy định riêng hiện ở chế độ chỉ xem.'
  return REGULATION_READ_ONLY_REASON_LABELS[reason] ?? reason
}

export const REGULATION_BLOCKER_LABELS: Record<string, string> = {
  CRUISE_SCOPE_REQUIRED: 'Chuyến khởi hành chưa xác định phạm vi hành trình (nội địa/quốc tế) để đối chiếu văn bản chính sách chung.',
  CRUISE_DEPARTURE_DATE_REQUIRED: 'Chuyến khởi hành chưa có ngày khởi hành hợp lệ để xác định hiệu lực văn bản chính sách.',
  GENERAL_REGULATION_DOCUMENTS_MISSING: 'Chưa có văn bản chính sách chung nào đang có hiệu lực cho phạm vi và ngày khởi hành của chuyến.',
}

export function formatRegulationBlocker(code: string): string {
  return REGULATION_BLOCKER_LABELS[code] ?? code
}

export const HISTORICAL_UNAVAILABLE_CRM_COPY =
  'Một số phiên bản văn bản trong hồ sơ chưa thể tải lại từ máy chủ.'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value)
}

export function formatRegulationDate(value: string | null | undefined): string {
  if (!value) return 'Không giới hạn'
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim())
  if (isoMatch) return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`
  const parsed = Date.parse(value)
  if (!Number.isFinite(parsed)) return 'Chưa xác định'
  return new Intl.DateTimeFormat('vi-VN', { timeZone: 'UTC', dateStyle: 'short' }).format(parsed)
}

export function formatEffectivePeriod(effectiveFrom: string, effectiveTo: string | null): string {
  const from = formatRegulationDate(effectiveFrom)
  if (!effectiveTo) return `Từ ${from} · Không giới hạn`
  return `Từ ${from} đến trước ${formatRegulationDate(effectiveTo)}`
}

export function decodeSubmittedRegulationEvidence(snapshot: unknown): SubmittedRegulationSnapshot {
  if (!isRecord(snapshot)) {
    return {
      valid: false,
      privateRegulation: { state: 'malformed' },
      documentVersions: { state: 'malformed', ids: [], invalidCount: 0 },
      structuredRules: { state: 'malformed', rows: [] },
    }
  }

  let privateRegulation: SubmittedPrivateRegulation
  if (!Object.hasOwn(snapshot, 'privateRegulation') || snapshot.privateRegulation === undefined || snapshot.privateRegulation === null) {
    privateRegulation = { state: 'omitted' }
  } else if (isRecord(snapshot.privateRegulation)) {
    const rawRev = snapshot.privateRegulation.private_regulation_revision
    const rawContent = snapshot.privateRegulation.private_regulation_content
    const rev = typeof rawRev === 'number' && Number.isSafeInteger(rawRev) && rawRev >= 0 ? rawRev : null
    const contentOk = rawContent === null || rawContent === undefined || typeof rawContent === 'string'
    if (rev !== null && contentOk) {
      privateRegulation = {
        state: 'present',
        revision: rev,
        content: typeof rawContent === 'string' ? rawContent : null,
      }
    } else {
      privateRegulation = { state: 'malformed' }
    }
  } else {
    privateRegulation = { state: 'malformed' }
  }

  let documentVersions: SubmittedDocumentVersionRefs
  if (!Object.hasOwn(snapshot, 'regulationDocumentVersions') || snapshot.regulationDocumentVersions === undefined || snapshot.regulationDocumentVersions === null) {
    documentVersions = { state: 'omitted', ids: [] }
  } else if (Array.isArray(snapshot.regulationDocumentVersions)) {
    const ids: string[] = []
    let invalidCount = 0
    for (const item of snapshot.regulationDocumentVersions) {
      if (typeof item === 'string' && UUID_PATTERN.test(item.trim())) {
        const normalized = item.trim()
        if (!ids.includes(normalized)) ids.push(normalized)
      } else {
        invalidCount += 1
      }
    }
    documentVersions = invalidCount > 0
      ? { state: 'malformed', ids, invalidCount }
      : { state: 'present', ids }
  } else {
    documentVersions = { state: 'malformed', ids: [], invalidCount: 1 }
  }

  let structuredRules: SubmittedStructuredRules
  if (!Object.hasOwn(snapshot, 'regulations') || snapshot.regulations === undefined || snapshot.regulations === null) {
    structuredRules = { state: 'omitted', rows: [] }
  } else if (Array.isArray(snapshot.regulations)) {
    const rows: StructuredOperationalRule[] = []
    let malformed = false
    for (let i = 0; i < snapshot.regulations.length; i += 1) {
      const item = snapshot.regulations[i]
      if (!isRecord(item)) {
        malformed = true
        break
      }
      rows.push({
        id: typeof item.regulation_id === 'string' ? item.regulation_id : `rule-${i}`,
        name: typeof item.name === 'string' && item.name.trim() ? item.name : 'Chưa xác định',
        regulationType: typeof item.regulation_type === 'string' ? item.regulation_type : null,
        value: typeof item.value === 'string' ? item.value : typeof item.value === 'number' ? String(item.value) : null,
        unit: typeof item.unit === 'string' ? item.unit : null,
        scope: typeof item.scope === 'string' ? item.scope : null,
        owningCruiseId: typeof item.owning_cruise_id === 'string' ? item.owning_cruise_id : null,
        status: typeof item.status === 'string' ? item.status : null,
      })
    }
    structuredRules = malformed ? { state: 'malformed', rows: [] } : { state: 'present', rows }
  } else {
    structuredRules = { state: 'malformed', rows: [] }
  }

  const valid = privateRegulation.state !== 'malformed'
    && documentVersions.state !== 'malformed'
    && structuredRules.state !== 'malformed'

  return { valid, privateRegulation, documentVersions, structuredRules }
}

/**
 * Exact-ID resolution ONLY.
 * Never matches by documentCode, title, latest version, or effective date.
 */
export function resolveReferencedDocuments(
  ids: readonly string[],
  scopedDocuments: readonly CruiseRegulationDocRecord[] | null | undefined,
): ResolvedDocumentVersions {
  const byId = new Map<string, CruiseRegulationDocRecord>()
  for (const doc of scopedDocuments ?? []) {
    if (doc && typeof doc.id === 'string' && !byId.has(doc.id)) {
      byId.set(doc.id, doc)
    }
  }
  const resolved: CruiseRegulationDocRecord[] = []
  const unresolvedIds: string[] = []
  for (const id of ids) {
    const match = byId.get(id)
    if (match) resolved.push(match)
    else unresolvedIds.push(id)
  }
  return { total: ids.length, resolved, unresolvedIds }
}

export function selectCruiseRegulationSource(params: {
  planStatus?: string | null
  historical: boolean
  currentDocs: RegulationDocuments | null
  submittedSnapshot: unknown
  submittedRevision?: number | null
}): CruiseRegulationEvidenceSelection {
  const { planStatus, historical, currentDocs, submittedSnapshot, submittedRevision = null } = params
  const hasSnapshot = submittedSnapshot != null
  const decoded = hasSnapshot ? decodeSubmittedRegulationEvidence(submittedSnapshot) : null

  if (historical || planStatus === 'APPROVED' || planStatus === 'REJECTED') {
    if (!decoded || !decoded.valid) {
      return {
        mode: 'unavailable',
        heading: historical ? 'Bằng chứng quy định lịch sử' : 'Bằng chứng quy định trong hồ sơ đã lưu',
        badgeLabel: 'Chưa xác minh bằng chứng',
        badgeTone: 'warning',
        contextNote: 'Hồ sơ hiện không có bản chụp quy định hợp lệ để đối chiếu. Không thay thế bằng dữ liệu đang chuẩn bị.',
        readOnly: true,
        current: null,
        submitted: null,
        submittedResolution: null,
        previousSubmitted: null,
        submittedRevision,
      }
    }
    const resolution = resolveReferencedDocuments(decoded.documentVersions.ids, currentDocs?.documents)
    const isApproved = !historical && planStatus === 'APPROVED'
    return {
      mode: historical ? 'historical' : 'approved',
      heading: isApproved
        ? 'Bằng chứng quy định trong hồ sơ đã duyệt'
        : 'Bằng chứng quy định trong hồ sơ lịch sử',
      badgeLabel: isApproved ? 'Hồ sơ đã duyệt · Chỉ xem' : 'Bằng chứng lịch sử · Chỉ xem',
      badgeTone: isApproved ? 'success' : 'neutral',
      contextNote: submittedRevision != null
        ? `Hiển thị bằng chứng quy định từ bản hồ sơ #${submittedRevision} đã lưu. Nội dung ở chế độ chỉ xem.`
        : 'Hiển thị bằng chứng quy định từ bản hồ sơ đã lưu. Nội dung ở chế độ chỉ xem.',
      readOnly: true,
      current: null,
      submitted: decoded,
      submittedResolution: resolution,
      previousSubmitted: null,
      submittedRevision,
    }
  }

  if (planStatus === 'SUBMITTED') {
    if (!decoded || !decoded.valid) {
      return {
        mode: 'unavailable',
        heading: 'Quy định trong hồ sơ đã trình',
        badgeLabel: 'Chưa xác minh bản đã trình',
        badgeTone: 'warning',
        contextNote: 'Chưa đọc được dữ liệu quy định hợp lệ trong bản hồ sơ đã trình. Không hiển thị thay thế bằng dữ liệu đang chuẩn bị.',
        readOnly: true,
        current: null,
        submitted: null,
        submittedResolution: null,
        previousSubmitted: null,
        submittedRevision,
      }
    }
    const resolution = resolveReferencedDocuments(decoded.documentVersions.ids, currentDocs?.documents)
    return {
      mode: 'submitted',
      heading: 'Quy định trong hồ sơ đã trình',
      badgeLabel: submittedRevision != null ? `Bản đã trình #${submittedRevision} · Chỉ xem` : 'Đã trình duyệt · Chỉ xem',
      badgeTone: 'info',
      contextNote: 'Hiển thị đúng quy định đã ghi nhận tại thời điểm trình hồ sơ. Không thể chỉnh sửa khi hồ sơ đang chờ xét duyệt.',
      readOnly: true,
      current: null,
      submitted: decoded,
      submittedResolution: resolution,
      previousSubmitted: null,
      submittedRevision,
    }
  }

  const isRevisionRequested = planStatus === 'REVISION_REQUESTED'
  const previousSubmitted = isRevisionRequested && decoded && decoded.valid
    ? {
        snapshot: decoded,
        resolution: resolveReferencedDocuments(decoded.documentVersions.ids, currentDocs?.documents),
        revision: submittedRevision,
      }
    : null

  return {
    mode: 'preparing',
    heading: 'Quy định đang chuẩn bị',
    badgeLabel: isRevisionRequested ? 'Đang bổ sung sau yêu cầu chỉnh sửa' : 'Đang chuẩn bị',
    badgeTone: isRevisionRequested ? 'warning' : 'neutral',
    contextNote: isRevisionRequested
      ? 'Bản đang chuẩn bị có thể chỉnh sửa trước khi nộp lại. Bạn có thể đối chiếu với bản đã trình trước đó ngay bên dưới.'
      : 'Quy định đang được chuẩn bị cho chuyến khởi hành. Văn bản chính sách chung do Quản lý vận hành phát hành được ghi nhận theo phạm vi chuyến.',
    readOnly: false,
    current: currentDocs,
    submitted: null,
    submittedResolution: null,
    previousSubmitted,
    submittedRevision,
  }
}

export function validatePrivateRegulationContent(content: string): string {
  if (content.length > 100_000) return 'Nhập tối đa 100.000 ký tự.'
  for (const char of Array.from(content)) {
    if ('<[&'.includes(char) || (/\p{Cc}/u.test(char) && !'\n\r\t'.includes(char))) {
      return 'Chỉ hỗ trợ Markdown văn bản thuần. Bỏ thẻ HTML (<), ký tự &, liên kết Markdown ([) và ký tự điều khiển.'
    }
  }
  return ''
}

const CRUISE_REGULATION_ERRORS: Record<string, string> = {
  STALE_REVISION: 'Quy định riêng của chuyến vừa được cập nhật ở nơi khác. Hệ thống đã tải lại phiên bản mới nhất — nội dung bạn nhập vẫn được giữ.',
  CRUISE_REGULATION_SCOPE_FORBIDDEN: 'Chỉ người phụ trách chuyến đang chuẩn bị mới được chỉnh sửa quy định riêng.',
  REGULATION_DOCUMENT_CONTENT_UNSAFE: 'Quy định riêng chỉ hỗ trợ Markdown văn bản thuần, không chứa thẻ HTML, ký tự &, hoặc liên kết Markdown.',
}

export function cruiseRegulationErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.code && CRUISE_REGULATION_ERRORS[error.code]) {
    return CRUISE_REGULATION_ERRORS[error.code]
  }
  if (error instanceof Error && error.message.trim()) return error.message
  return 'Chưa lưu được quy định riêng của chuyến.'
}
