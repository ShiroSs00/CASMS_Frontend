import {
  decodeSaleTermsResolution,
  type Blocker,
  type Charge,
  type ChargeEvent,
  type CurrentSaleTerms,
  type CurrentTerms,
  type FeeLine,
  type HistoricalSaleTerms,
  type PassengerScope,
  type Resolution,
  type SourceKind,
  type Terms,
  type TrafficScope,
} from '../api/sale-terms'
import type { PlanView } from '../api/mainflow-api'
import { isInitialPlanSubmission } from './crm-commercial-scope'
import { opsChargeCatalogTarget } from './ops-v3-review'
import { evidenceNumber, evidenceRow, evidenceText } from './plan-evidence'

export type CommercialEvidenceContext = 'current' | 'submitted' | 'approved' | 'historical'

export const COMMERCIAL_CONTEXT_TITLES: Record<CommercialEvidenceContext, string> = {
  current: 'Thuế và phí cảng hiện hành',
  submitted: 'Thuế và phí cảng trong hồ sơ đã trình',
  approved: 'Thuế và phí cảng đã chốt',
  historical: 'Điều khoản thương mại lịch sử',
}

export const COMMERCIAL_STATUS_LABELS: Record<'READY' | 'MISSING' | 'APPROVED', string> = {
  READY: 'Đủ dữ liệu danh mục',
  MISSING: 'Thiếu cấu hình',
  APPROVED: 'Đã chốt theo hồ sơ',
}

export const COMMERCIAL_STATUS_TONES: Record<'READY' | 'MISSING' | 'APPROVED', 'info' | 'warning' | 'success'> = {
  READY: 'info',
  MISSING: 'warning',
  APPROVED: 'success',
}

export const COMMERCIAL_SOURCE_LABELS: Record<SourceKind, string> = {
  PUBLISHED: 'Nguồn công bố',
  CONTRACT: 'Theo hợp đồng',
  INTERNAL_POLICY: 'Quy ước nội bộ CASMS',
}

export const COMMERCIAL_EVENT_LABELS: Record<ChargeEvent, string> = {
  ARRIVAL: 'Đến cảng',
  DEPARTURE: 'Rời cảng',
}

export const COMMERCIAL_TRAFFIC_LABELS: Record<TrafficScope, string> = {
  DOMESTIC: 'Nội địa',
  INTERNATIONAL: 'Quốc tế',
}

export const COMMERCIAL_PASSENGER_LABELS: Record<PassengerScope, string> = {
  CRUISE_PASSENGER: 'Khách du thuyền',
  LOCAL_TOURIST_PASSAGE: 'Khách du lịch qua cảng',
}

export type CommercialEvidenceState =
  | {
      kind: 'catalog'
      context: CommercialEvidenceContext
      catalog: Resolution
      status: 'READY' | 'MISSING' | 'APPROVED'
      currency: string
      revision?: number | null
      recordedAt?: string | null
      cabinMappingPresent?: boolean
    }
  | {
      kind: 'legacy'
      context: CommercialEvidenceContext
      terms: CurrentTerms | Terms
      currency?: string | null
      status?: string
      revision?: number | null
      recordedAt?: string | null
    }
  | {
      kind: 'malformed'
      context: CommercialEvidenceContext
      message: string
      revision?: number | null
      recordedAt?: string | null
    }
  | {
      kind: 'missing'
      context: CommercialEvidenceContext
      message: string
      currency?: string | null
      status?: string
      revision?: number | null
      recordedAt?: string | null
    }

function shiftFractionToPercent(rate: number): string {
  // Convert up to 6-decimal fraction to percentage string without float drift (e.g. 0.08125 -> "8.125")
  const fixed = rate.toFixed(6).replace(/0+$/, '').replace(/\.$/, '')
  const [wholeRaw, fracRaw = ''] = fixed.split('.')
  const digits = `${wholeRaw}${fracRaw.padEnd(2, '0')}`
  const splitAt = wholeRaw.length + 2
  const pctWhole = digits.slice(0, splitAt).replace(/^0+(?=\d)/, '') || '0'
  const pctFrac = digits.slice(splitAt).replace(/0+$/, '')
  return pctFrac ? `${pctWhole}.${pctFrac}` : pctWhole
}

export function formatTaxRatePercent(rate: number | null | undefined): string {
  if (rate == null || !Number.isFinite(rate)) return 'Chưa có dữ liệu thuế suất'
  const scaled = shiftFractionToPercent(rate)
  const [whole, frac] = scaled.split('.')
  const formattedWhole = BigInt(whole || '0').toLocaleString('vi-VN')
  return `${formattedWhole}${frac ? ',' + frac : ''}%`
}

export function formatCommercialMoney(amount: number | null | undefined, currency?: string | null): string {
  if (amount == null || !Number.isFinite(amount)) return 'Chưa đủ dữ liệu'
  const formatted = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 4 }).format(amount)
  if (typeof currency === 'string' && /^[A-Z]{3}$/.test(currency)) {
    return `${formatted} ${currency}`
  }
  return `${formatted} · Chưa xác định tiền tệ`
}

export function formatCatalogDate(iso: string | null | undefined): string {
  if (!iso) return 'Không giới hạn'
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim())
  if (!match) return iso
  return `${match[3]}/${match[2]}/${match[1]}`
}

export function safeSourceUrl(value: string | null | undefined): string | undefined {
  if (!value || !/^https?:\/\/[^\s]+$/i.test(value)) return undefined
  try {
    return new URL(value).href
  } catch {
    return undefined
  }
}

export function feeLineStableKey(line: FeeLine, index: number): string {
  return `${line.stopId ?? 'boundary'}:${line.portId}:${line.event}:${line.effectiveOn}:${line.tariff.id}:${index}`
}

const BLOCKER_TITLES: Record<string, string> = {
  TAX_CATALOG_POLICY_MISSING: 'Thiếu chính sách thuế giá vé',
  INTERNAL_PORT_FEE_TAX_POLICY_MISSING: 'Thiếu chính sách thuế VAT chuẩn cho phí nội bộ',
  PORT_PASSENGER_FEE_MISSING: 'Thiếu biểu phí hành khách tại cảng',
  PORT_PASSENGER_FEE_AMBIGUOUS: 'Trùng nhiều biểu phí cảng cùng hiệu lực',
  PORT_FEE_CURRENCY_UNSUPPORTED: 'Biểu phí cảng khác đơn vị tiền tệ của chuyến',
  PORT_FEE_VAT_UNSUPPORTED: 'Biểu phí chưa gồm VAT cần cấu hình thuế riêng',
}

export function blockerSummary(blocker: Blocker, allowOpsCatalogLinks: boolean) {
  const target = allowOpsCatalogLinks ? opsChargeCatalogTarget(blocker.code) : null
  return {
    title: BLOCKER_TITLES[blocker.code] ?? 'Cần bổ sung cấu hình thương mại',
    target,
    actionLabel: target === '/operations/tax-rates'
      ? 'Mở danh mục thuế'
      : target === '/operations/port-passenger-fees'
        ? 'Mở biểu phí cảng'
        : null,
  }
}

function decodeLegacyCharge(raw: unknown, isTaxCharge: boolean): Charge | null {
  const row = evidenceRow(raw)
  if (row.applicability === 'NOT_APPLICABLE') {
    const reason = evidenceText(row.reason)
    if (!reason) return null
    return {
      applicability: 'NOT_APPLICABLE',
      value: null,
      reason,
      evidence: evidenceText(row.evidence),
    }
  }
  if (row.applicability === 'APPLICABLE') {
    const value = evidenceNumber(row.value)
    if (value == null || value < 0 || (isTaxCharge && value > 1)) return null
    return {
      applicability: 'APPLICABLE',
      value,
      reason: evidenceText(row.reason),
      evidence: evidenceText(row.evidence),
    }
  }
  return null
}

function extractLegacyTerms(raw: unknown): CurrentTerms | null {
  const row = evidenceRow(raw)
  const tax = decodeLegacyCharge(row.tax, true)
  const portFee = decodeLegacyCharge(row.portFee, false)
  if (!tax && !portFee) return null
  return { tax, portFee }
}

export function resolveCommercialFromCurrent(
  data: CurrentSaleTerms | HistoricalSaleTerms | null | undefined,
  options?: { context?: CommercialEvidenceContext },
): CommercialEvidenceState {
  const context = options?.context ?? (data?.status === 'APPROVED' ? 'approved' : 'current')
  if (!data) {
    return {
      kind: 'missing',
      context,
      message: 'Chưa có dữ liệu thuế và phí cảng để đối chiếu.',
    }
  }
  if (data.catalog != null) {
    const status: 'READY' | 'MISSING' | 'APPROVED' =
      data.status === 'APPROVED'
        ? 'APPROVED'
        : data.status === 'READY' || data.catalog.blockers.length === 0
          ? 'READY'
          : 'MISSING'
    return {
      kind: 'catalog',
      context,
      catalog: data.catalog,
      status,
      currency: data.catalog.currency || data.currency || '',
      revision: data.revision,
      recordedAt: data.reviewedAt ?? data.submittedAt ?? null,
    }
  }
  if (data.terms != null && (data.terms.tax != null || data.terms.portFee != null)) {
    return {
      kind: 'legacy',
      context: context === 'current' ? 'historical' : context,
      terms: data.terms,
      currency: data.currency ?? null,
      status: data.status,
      revision: data.revision,
      recordedAt: data.reviewedAt ?? data.submittedAt ?? null,
    }
  }
  return {
    kind: 'missing',
    context,
    currency: data.currency ?? null,
    status: data.status,
    revision: data.revision,
    recordedAt: data.reviewedAt ?? data.submittedAt ?? null,
    message: 'Bản này chưa có dữ liệu danh mục thuế hoặc phí cảng để đối chiếu.',
  }
}

export function resolveCommercialFromSnapshot(
  snapshot: unknown,
  options: {
    context: 'submitted' | 'approved' | 'historical'
    revision?: number | null
    recordedAt?: string | null
  },
): CommercialEvidenceState {
  const source = evidenceRow(snapshot)
  const cruiseCurrency = evidenceText(evidenceRow(source.cruise).sale_currency)
  const hasCatalogField = Object.hasOwn(source, 'saleTermsCatalog') && source.saleTermsCatalog !== null && source.saleTermsCatalog !== undefined

  if (hasCatalogField) {
    try {
      const catalog = decodeSaleTermsResolution(source.saleTermsCatalog)
      const status: 'READY' | 'MISSING' | 'APPROVED' =
        options.context === 'approved'
          ? 'APPROVED'
          : catalog.blockers.length === 0
            ? 'READY'
            : 'MISSING'
      return {
        kind: 'catalog',
        context: options.context,
        catalog,
        status,
        currency: catalog.currency,
        revision: options.revision ?? null,
        recordedAt: options.recordedAt ?? null,
        cabinMappingPresent: source.cabinMappingEvidence != null,
      }
    } catch {
      // TR02-AC16: NEVER treat a malformed V3 catalog as valid legacy evidence
      return {
        kind: 'malformed',
        context: options.context,
        revision: options.revision ?? null,
        recordedAt: options.recordedAt ?? null,
        message: 'Chưa xác minh được cấu trúc danh mục thuế và phí cảng trong bản đã gửi. Không sử dụng dữ liệu cũ để thay thế — hãy tải lại hồ sơ trước khi rà soát.',
      }
    }
  }

  const legacyTerms = extractLegacyTerms(source.saleTerms)
  if (legacyTerms) {
    return {
      kind: 'legacy',
      context: options.context === 'submitted' ? 'submitted' : 'historical',
      terms: legacyTerms,
      currency: cruiseCurrency,
      revision: options.revision ?? null,
      recordedAt: options.recordedAt ?? null,
    }
  }

  return {
    kind: 'missing',
    context: options.context,
    currency: cruiseCurrency,
    revision: options.revision ?? null,
    recordedAt: options.recordedAt ?? null,
    message: 'Chưa có dữ liệu thuế và phí cảng trong hồ sơ đã gửi.',
  }
}

export function selectCrmCommercialSource({
  planStatus,
  historical,
  currentTerms,
  submittedSnapshot,
  submittedRevision,
  submittedAt,
}: {
  planStatus: PlanView['planStatus']
  historical: boolean
  currentTerms: CurrentSaleTerms | null | undefined
  submittedSnapshot: unknown
  submittedRevision?: number | null
  submittedAt?: string | null
}): { primary: CommercialEvidenceState; previousSubmitted?: CommercialEvidenceState } {
  if (historical) {
    if (submittedSnapshot != null) {
      return {
        primary: resolveCommercialFromSnapshot(submittedSnapshot, {
          context: 'historical',
          revision: submittedRevision,
          recordedAt: submittedAt,
        }),
      }
    }
    return { primary: resolveCommercialFromCurrent(currentTerms, { context: 'historical' }) }
  }

  if (planStatus === 'SUBMITTED') {
    return {
      primary: resolveCommercialFromSnapshot(submittedSnapshot, {
        context: 'submitted',
        revision: submittedRevision,
        recordedAt: submittedAt,
      }),
    }
  }

  if (planStatus === 'APPROVED') {
    if (currentTerms?.status === 'APPROVED') {
      return { primary: resolveCommercialFromCurrent(currentTerms, { context: 'approved' }) }
    }
    if (submittedSnapshot != null) {
      return {
        primary: resolveCommercialFromSnapshot(submittedSnapshot, {
          context: 'submitted',
          revision: submittedRevision,
          recordedAt: submittedAt,
        }),
      }
    }
    return { primary: resolveCommercialFromCurrent(currentTerms, { context: 'approved' }) }
  }

  if (planStatus === 'REVISION_REQUESTED') {
    return {
      primary: resolveCommercialFromCurrent(currentTerms, { context: 'current' }),
      previousSubmitted: submittedSnapshot != null
        ? resolveCommercialFromSnapshot(submittedSnapshot, {
            context: 'submitted',
            revision: submittedRevision,
            recordedAt: submittedAt,
          })
        : undefined,
    }
  }

  if (isInitialPlanSubmission(planStatus)) {
    return { primary: resolveCommercialFromCurrent(currentTerms, { context: 'current' }) }
  }

  return {
    primary: submittedSnapshot != null
      ? resolveCommercialFromSnapshot(submittedSnapshot, {
          context: 'submitted',
          revision: submittedRevision,
          recordedAt: submittedAt,
        })
      : resolveCommercialFromCurrent(currentTerms, { context: 'current' }),
  }
}
