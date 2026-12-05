export const documentStatus = { DRAFT: 'Bản nháp', PUBLISHED: 'Đã phát hành', RETIRED: 'Đã ngừng áp dụng' }
export const documentScope = { ALL: 'Tất cả chuyến', DOMESTIC: 'Nội địa', INTERNATIONAL: 'Quốc tế' }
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
