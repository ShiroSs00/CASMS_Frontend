import { ApiError, apiRequest } from '@/shared/api'
import { documentScope, documentStatus, sameDocumentInput, type DocumentInput, type DocumentStatus, type RegulationDocument } from '../model/regulation-document'

const root = '/regulation-documents'
const path = (id: string) => root + '/' + encodeURIComponent(id)
const invalid = () => new ApiError('Chưa xác minh được phiên bản văn bản.', 502)
function decode(value: unknown, id?: string): RegulationDocument {
  const doc = value as RegulationDocument
  if (!doc || typeof doc.id !== 'string' || id && doc.id !== id || typeof doc.documentCode !== 'string' ||
      !Number.isSafeInteger(doc.version) || doc.version < 1 || !Number.isSafeInteger(doc.revision) || doc.revision < 0 ||
      typeof doc.titleVi !== 'string' || typeof doc.contentVi !== 'string' || doc.contentFormat !== 'MARKDOWN' ||
      !Object.hasOwn(documentStatus, doc.status) || !Object.hasOwn(documentScope, doc.scope) || typeof doc.effectiveFrom !== 'string') throw invalid()
  return doc
}
async function get(id: string, signal?: AbortSignal) {
  return decode(await apiRequest<unknown>(path(id), { signal }), id)
}
export const regulationDocumentApi = {
  get,
  async list(query: { documentCode?: string; status?: DocumentStatus; page: number; size: number }, signal?: AbortSignal) {
    const value = await apiRequest<unknown>(root, { query, signal })
    if (!Array.isArray(value)) throw invalid()
    return value.map(row => decode(row))
  },
  async save(input: DocumentInput, before?: RegulationDocument) {
    const value = decode(await apiRequest<unknown>(before ? path(before.id) : root, {
      method: before ? 'PUT' : 'POST', ifMatch: before?.revision, body: input,
    }), before?.id)
    const actual = await get(value.id).catch(() => { throw invalid() })
    if (actual.status !== 'DRAFT' || !sameDocumentInput(actual, input) ||
        actual.revision !== value.revision || before && actual.revision !== before.revision + 1) throw invalid()
    return actual
  },
  async change(before: RegulationDocument, action: 'publish' | 'retire' | 'versions' | 'delete') {
    if (action === 'delete') {
      await apiRequest<void>(path(before.id), { method: 'DELETE', ifMatch: before.revision })
      try { await get(before.id) } catch (cause) { if (cause instanceof ApiError && cause.status === 404) return null; throw invalid() }
      throw invalid()
    }
    const cloning = action === 'versions'
    const answered = decode(await apiRequest<unknown>(path(before.id) + '/' + action,
      { method: 'POST', ifMatch: cloning ? undefined : before.revision }), cloning ? undefined : before.id)
    const actual = await get(answered.id).catch(() => { throw invalid() })
    if (actual.documentCode !== before.documentCode || actual.revision !== answered.revision ||
        (cloning ? actual.id === before.id || actual.version <= before.version || actual.status !== 'DRAFT'
          : actual.revision !== before.revision + 1 || actual.status !== (action === 'publish' ? 'PUBLISHED' : 'RETIRED'))) throw invalid()
    return actual
  },
}
