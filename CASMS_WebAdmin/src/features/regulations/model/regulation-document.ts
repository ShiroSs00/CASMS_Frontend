import { ApiError } from '@/shared/api'

export const documentStatus = { DRAFT: 'Bản nháp', PUBLISHED: 'Đã phát hành', RETIRED: 'Đã ngừng áp dụng' } as const
export const documentStatusTones: Record<DocumentStatus, 'neutral' | 'info' | 'success' | 'warning' | 'error'> = {
  DRAFT: 'neutral',
  PUBLISHED: 'info',
  RETIRED: 'neutral',
}
export const documentScope = { ALL: 'Tất cả chuyến', DOMESTIC: 'Nội địa', INTERNATIONAL: 'Quốc tế' } as const
export type DocumentStatus = keyof typeof documentStatus
export type DocumentInput = {
  documentCode: string; titleVi: string; titleEn: string | null; scope: keyof typeof documentScope
  contentVi: string; contentEn: string | null; contentFormat: 'MARKDOWN'; effectiveFrom: string; effectiveTo: string | null
}
export type RegulationDocument = DocumentInput & {
  id: string; version: number; revision: number; status: DocumentStatus; publishedAt: string | null
}
export const documentRoot = '/operations/regulation-documents'
export const documentUrl = (id: string) => documentRoot + '/' + encodeURIComponent(id)
export const documentDate = (value: string | null) => value ? value.split('-').reverse().join('/') : 'Không giới hạn'

export function todayInVietnam(): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  return ['year', 'month', 'day'].map(key => parts.find(part => part.type === key)?.value).join('-')
}

export type EffectiveApplicabilityCode = 'ACTIVE' | 'UPCOMING' | 'EXPIRED' | 'NOT_APPLICABLE' | 'RETIRED'
export type EffectiveApplicability = {
  code: EffectiveApplicabilityCode
  label: string
  tone: 'success' | 'info' | 'warning' | 'neutral'
}

/**
 * Distinct from lifecycle status (DRAFT / PUBLISHED / RETIRED).
 * Uses Asia/Ho_Chi_Minh business date and exclusive effectiveTo.
 * Draft and Retired documents are NEVER labeled currently applicable.
 */
export function effectiveApplicability(
  doc: Pick<RegulationDocument, 'status' | 'effectiveFrom' | 'effectiveTo'>,
  today: string = todayInVietnam(),
): EffectiveApplicability {
  if (doc.status === 'DRAFT') {
    return { code: 'NOT_APPLICABLE', label: 'Chưa áp dụng', tone: 'neutral' }
  }
  if (doc.status === 'RETIRED') {
    return { code: 'RETIRED', label: 'Ngừng áp dụng', tone: 'neutral' }
  }
  if (today < doc.effectiveFrom) {
    return { code: 'UPCOMING', label: 'Sắp có hiệu lực', tone: 'info' }
  }
  if (doc.effectiveTo && today >= doc.effectiveTo) {
    return { code: 'EXPIRED', label: 'Hết hiệu lực', tone: 'warning' }
  }
  return { code: 'ACTIVE', label: 'Đang hiệu lực', tone: 'success' }
}

export function isoToVietnameseDate(iso: string | null | undefined): string {
  if (!iso) return ''
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim())
  if (!match) return ''
  return `${match[3]}/${match[2]}/${match[1]}`
}

export function parseVietnameseDateToIso(input: string): string | null {
  const trimmed = input.trim()
  if (!trimmed) return ''
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed)
  if (!match) return null
  const day = Number(match[1])
  const month = Number(match[2])
  const year = Number(match[3])
  if (month < 1 || month > 12 || year < 1900 || year > 9999) return null
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  if (day < 1 || day > daysInMonth) return null
  return `${match[3]}-${match[2]}-${match[1]}`
}

export const unsafeDocumentText = (value: string) =>
  /[<[&]/.test(value) || Array.from(value).some(char => {
    const code = char.charCodeAt(0)
    return (code < 32 || code >= 127 && code <= 159) && !['\n', '\r', '\t'].includes(char)
  })

export function sameDocumentInput(record: RegulationDocument, input: DocumentInput) {
  return record.documentCode === input.documentCode && record.titleVi === input.titleVi &&
    record.titleEn === input.titleEn && record.scope === input.scope && record.contentVi === input.contentVi &&
    record.contentEn === input.contentEn && record.effectiveFrom === input.effectiveFrom && record.effectiveTo === input.effectiveTo
}

export type DocumentReconcileVerdict = 'APPLIED' | 'STILL_ORIGINAL' | 'CONFLICT' | 'UNVERIFIED'
export type DocumentLifecycleAction = 'publish' | 'retire' | 'delete' | 'versions'

/**
 * Safe canonical reconciliation for uncertain policy-document lifecycle mutations.
 * Unchanged revision (STILL_ORIGINAL) NEVER unlocks an uncertain mutation because the in-flight request may still commit.
 */
export function reconcileDocumentAction(
  pending: { type: DocumentLifecycleAction; revision: number },
  current: RegulationDocument | null,
  notFound = false,
): { verdict: DocumentReconcileVerdict; message: string } {
  if (pending.type === 'versions') {
    return {
      verdict: 'UNVERIFIED',
      message: 'Kết quả tạo phiên bản mới chưa được xác minh tự động. Hãy kiểm tra Lịch sử phiên bản bên dưới trước khi thực hiện lại.',
    }
  }
  if (pending.type === 'delete') {
    if (notFound) {
      return { verdict: 'APPLIED', message: 'Bản nháp đã được xóa trên máy chủ.' }
    }
    if (current && current.revision === pending.revision) {
      return {
        verdict: 'STILL_ORIGINAL',
        message: 'Bản nháp vẫn ở phiên bản dữ liệu ban đầu trên máy chủ. Chưa thể xác nhận yêu cầu xóa trước đó đã dừng hoàn toàn — giữ khóa thao tác để tránh gửi trùng.',
      }
    }
    return {
      verdict: 'CONFLICT',
      message: 'Bản nháp đã thay đổi trên máy chủ bởi thao tác khác. Hãy kiểm tra dữ liệu mới nhất trước khi tiếp tục.',
    }
  }
  if (!current) {
    return {
      verdict: 'CONFLICT',
      message: 'Không còn tìm thấy phiên bản văn bản trên máy chủ. Hãy kiểm tra lại danh sách văn bản.',
    }
  }
  const expectedStatus: DocumentStatus = pending.type === 'publish' ? 'PUBLISHED' : 'RETIRED'
  if (current.revision > pending.revision && current.status === expectedStatus) {
    return { verdict: 'APPLIED', message: 'Đã xác minh trạng thái mới từ máy chủ.' }
  }
  if (current.revision === pending.revision) {
    return {
      verdict: 'STILL_ORIGINAL',
      message: 'Văn bản vẫn ở phiên bản dữ liệu ban đầu trên máy chủ. Chưa thể xác nhận yêu cầu trước đó đã dừng hoàn toàn — tiếp tục giữ khóa và đọc lại sau giây lát.',
    }
  }
  return {
    verdict: 'CONFLICT',
    message: `Văn bản đã chuyển sang phiên bản dữ liệu ${current.revision} (${documentStatus[current.status]}), không khớp với thao tác đang chờ. Không tự động gửi lại.`,
  }
}

/**
 * Safe canonical reconciliation for uncertain draft-save mutations.
 * Unchanged revision (STILL_ORIGINAL) retains the pending lock.
 */
export function reconcileDocumentDraftSave(
  pendingInput: DocumentInput,
  baseRevision: number,
  current: RegulationDocument,
): { verdict: DocumentReconcileVerdict; message: string } {
  if (current.revision > baseRevision && sameDocumentInput(current, pendingInput)) {
    return { verdict: 'APPLIED', message: 'Đã xác minh bản nháp đã được lưu trên máy chủ.' }
  }
  if (current.revision === baseRevision) {
    return {
      verdict: 'STILL_ORIGINAL',
      message: 'Bản nháp vẫn ở phiên bản dữ liệu ban đầu trên máy chủ. Chưa thể xác nhận lần lưu trước đã kết thúc — tiếp tục giữ khóa để tránh ghi đè trùng.',
    }
  }
  return {
    verdict: 'CONFLICT',
    message: 'Bản nháp trên máy chủ đã chuyển sang phiên bản dữ liệu mới với nội dung khác. Hãy đối chiếu dữ liệu mới nhất trước khi thao tác tiếp.',
  }
}

const REGULATION_ERROR_COPY: Record<string, string> = {
  STALE_REVISION: 'Phiên bản văn bản vừa được cập nhật ở nơi khác. Hệ thống đã tải lại dữ liệu mới nhất — hãy đối chiếu trước khi thao tác tiếp.',
  REGULATION_DOCUMENT_CODE_IMMUTABLE: 'Không thể thay đổi mã văn bản của bản nháp đã lưu.',
  REGULATION_DOCUMENT_IMMUTABLE: 'Phiên bản đã phát hành hoặc đã ngừng áp dụng chỉ được xem. Hãy dùng “Tạo phiên bản mới” để soạn bản nháp kế tiếp.',
  REGULATION_DOCUMENT_INVALID_PERIOD: 'Ngày hết hiệu lực phải sau ngày bắt đầu hiệu lực.',
  REGULATION_DOCUMENT_UNSAFE_CONTENT: 'Chỉ hỗ trợ Markdown văn bản thuần, không chứa thẻ HTML (<), ký tự &, hoặc liên kết Markdown ([).',
  REGULATION_DOCUMENT_EXPIRED: 'Không thể phát hành văn bản đã hết hiệu lực theo ngày hiện tại.',
  REGULATION_DOCUMENT_PERIOD_OVERLAP: 'Khoảng thời gian hiệu lực bị trùng với một phiên bản đã phát hành cùng mã văn bản. Hãy kiểm tra Lịch sử phiên bản và điều chỉnh ngày hiệu lực của bản nháp.',
  REGULATION_DOCUMENT_NOT_PUBLISHED: 'Chỉ có thể ngừng áp dụng đối với phiên bản đang ở trạng thái Đã phát hành.',
}

export function regulationDocumentErrorMessage(error: unknown, fallback = 'Chưa hoàn tất thao tác trên văn bản quy định.'): string {
  if (error instanceof ApiError && error.code && REGULATION_ERROR_COPY[error.code]) {
    return REGULATION_ERROR_COPY[error.code]
  }
  if (error instanceof Error && error.message.trim()) return error.message
  return fallback
}
