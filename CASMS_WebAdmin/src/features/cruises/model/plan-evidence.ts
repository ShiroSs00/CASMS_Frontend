import { cabinTypeLabels } from '@/shared/i18n/business-copy'
import { decimalText } from './crm-v3-economics'
import { submittedSaleScope } from './crm-commercial-scope'
import { decodeSaleTermsResolution } from '../api/sale-terms'

/** Read-only projection of the submitted JSON. Never mutate or hash this projection. */
export type EvidenceRow = Record<string, unknown>
export const evidenceRow = (value: unknown): EvidenceRow => value && typeof value === 'object' && !Array.isArray(value) ? value as EvidenceRow : {}
export const evidenceRows = (value: unknown): EvidenceRow[] => Array.isArray(value) ? value.map(evidenceRow) : []
export const evidenceText = (value: unknown): string | null => typeof value === 'string' && value.trim() ? value : null
export const evidenceNumber = (value: unknown): number | null => (typeof value === 'number' || typeof value === 'string' && value.trim() !== '') && Number.isFinite(Number(value)) ? Number(value) : null
const id = (value: unknown): string | null => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value) ? value : null
export type FrozenPackage = { offerId: string | null; templateId: string | null; name: string | null; version: number | null; category: string | null; categoryId: string | null; priceId: string | null; priceRevision: number | null; amount: number | null; currency: string | null; priceUnit: string | null; maxSaleQuantity: number | null; maxCabins: number | null; makers: string[]; benefits: EvidenceRow[]; bindings: EvidenceRow[]; valid: boolean }
function positiveVnd(value: unknown) {
  const text = typeof value === 'number' || typeof value === 'string' ? decimalText(value) : ''
  const integer = text.replace(/\.0+$/, '')
  return /^\d+$/.test(integer) && BigInt(integer) > 0n ? BigInt(integer) : null
}

function validRoomRate(row: EvidenceRow) {
  const nights = row.nights
  const nightly = positiveVnd(row.nightly_reference_vnd)
  const amount = positiveVnd(row.room_amount_vnd)
  if (typeof row.cabin_type !== 'string' || !Object.hasOwn(cabinTypeLabels, row.cabin_type)
    || typeof nights !== 'number' || !Number.isSafeInteger(nights) || nights <= 0 || row.stale !== false
    || nightly === null || amount === null || (row.reason !== null && typeof row.reason !== 'string')) return false
  const reference = nightly * BigInt(nights)
  if (row.rate_source === 'REFERENCE') return row.proposal_revision === null && amount === reference
  return row.rate_source === 'PROPOSAL' && typeof row.proposal_revision === 'number'
    && Number.isSafeInteger(row.proposal_revision) && row.proposal_revision >= 0
    && (amount === reference || Boolean(evidenceText(row.reason)))
}

export function planEvidence(snapshot: unknown) {
  const source = evidenceRow(snapshot)
  const limit = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null
  const packages = evidenceRows(source.packageEvidence).map((item): FrozenPackage => {
    const offer = evidenceRow(item.offer), template = evidenceRow(item.template), price = evidenceRow(item.price)
    const offerId = id(offer.offer_id), templateId = id(template.template_version_id), priceId = id(price.price_revision_id)
    const amount = evidenceNumber(price.amount), priceRevision = evidenceNumber(price.revision_number)
    return { offerId, templateId, name: evidenceText(template.name), version: evidenceNumber(template.version_number), category: evidenceText(offer.logical_category), categoryId: id(offer.logical_category_id), priceId, priceRevision, amount, currency: evidenceText(price.currency_code), priceUnit: evidenceText(price.price_unit), maxSaleQuantity: limit(offer.max_sale_quantity), maxCabins: limit(offer.max_cabins), makers: [id(price.created_by), id(price.submitted_by)].filter((v): v is string => v !== null), benefits: evidenceRows(item.benefits), bindings: evidenceRows(item.bindings),
      valid: Boolean(offerId && templateId && priceId && evidenceText(template.name) && evidenceText(offer.logical_category) && Number.isSafeInteger(template.version_number) && Number(template.version_number)>0 && offer.cruise_id === evidenceRow(source.cruise).cruise_id && price.offer_id === offerId && offer.template_version_id === templateId && price.template_version_id === templateId && amount !== null && amount >= 0 && priceRevision !== null && Number.isSafeInteger(priceRevision) && priceRevision > 0 && ['USD','VND'].includes(String(price.currency_code)) && price.price_unit === 'PERSON') }
  })
  const terms = evidenceRow(source.saleTerms)
  const chargeValid = (value: unknown) => { const c = evidenceRow(value), n = evidenceNumber(c.value); return c.applicability === 'NOT_APPLICABLE' ? Boolean(evidenceText(c.reason)) : c.applicability === 'APPLICABLE' && n !== null && n >= 0 && Boolean(evidenceText(c.evidence)) }
  const saleScope = submittedSaleScope(snapshot)
  const hasPackages = Array.isArray(source.packageEvidence)
  const termsValid = chargeValid(terms.tax)
    && (evidenceRow(terms.tax).applicability !== 'APPLICABLE' || Number(evidenceRow(terms.tax).value) <= 1)
    && chargeValid(terms.portFee)
  const roomRates = evidenceRows(source.roomRatesV3)
  const roomsValid = roomRates.length > 0 && roomRates.every(validRoomRate)
    && new Set(roomRates.map(row => row.cabin_type)).size === roomRates.length
  let catalogValid = source.saleTermsCatalog == null
  if (!catalogValid && saleScope === 'CABIN_ONLY') {
    try {
      const catalog = decodeSaleTermsResolution(source.saleTermsCatalog)
      catalogValid = catalog.currency === 'VND' && catalog.blockers.length === 0
    } catch {
      catalogValid = false
    }
  }
  const scopeValid = !Object.hasOwn(source, 'plannedSaleScope') || saleScope !== null
  const valid = scopeValid && termsValid && (saleScope === 'CABIN_ONLY'
    ? hasPackages && packages.length === 0 && roomsValid && evidenceRow(source.cruise).sale_currency === 'VND' && catalogValid
    : hasPackages && packages.length > 0 && packages.every(p => p.valid))
  return { source, packages, terms, hasPackages, saleScope, roomsValid, mapping: evidenceText(source.cabinMappingEvidence), valid }
}
export function frozenResource(snapshot: unknown, reference: EvidenceRow): { id: string | null; kind: string; name: string | null; row: EvidenceRow } {
  const s = evidenceRow(snapshot)
  for (const [field, group, key, label] of [['onboard_activity_id','activities','activity_name','Hoạt động trên tàu'],['shore_excursion_id','excursions','excursion_name','Tour tham quan'],['service_id','services','service_name','Dịch vụ']] as const) {
    if (reference[field]) { const resource = evidenceRows(s[group]).find(r => r[field] === reference[field]); return { id: evidenceText(reference[field]), kind: label, name: evidenceText(resource?.[key]), row: resource ?? {} } }
  }
  return { id: null, kind: 'Quyền lợi', name: null, row: {} }
}
export function chargeText(value: unknown, tax: boolean, currency?: unknown) {
  const c = evidenceRow(value), amount = evidenceNumber(c.value)
  if (c.applicability === 'NOT_APPLICABLE') return 'Không áp dụng'
  if (c.applicability !== 'APPLICABLE' || amount === null) return 'Chưa có dữ liệu xác nhận'
  if (tax) return `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 4 }).format(amount * 100)}%`
  const formatted = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 4 }).format(amount)
  return typeof currency === 'string' && /^[A-Z]{3}$/.test(currency)
    ? `${formatted} ${currency}/người` : `${formatted} · Chưa xác định tiền tệ`
}
