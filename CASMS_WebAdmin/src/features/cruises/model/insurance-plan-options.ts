import { ApiError } from '@/shared/api'
import { canonicalDecimalKey, isValidIsoOffsetDateTime, isValidPlanCode, isValidUuid, type InsuranceRiskLevel } from './insurance-contract'

export type InsurancePlanPurpose = 'BASELINE' | 'OPTIONAL_ADDON'
export type InsurancePlanOption = {
  planCode: string; supplierId: string; nameVi: string; nameEn: string
  scope: 'DOMESTIC' | 'INTERNATIONAL'; riskLevel: InsuranceRiskLevel
  coverageKind: InsurancePlanPurpose | 'BOTH'; premiumPerPersonDayVnd: string
  targetSumInsuredVnd: string; effectiveFrom: string; effectiveTo: string | null
  sourceUrl: string | null; coverageNote: string; exclusions: string
  status: 'ESTIMATE'; revision: number; updatedAt: string
}
function dateOnly(v: unknown): v is string {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v
}
function money(v: unknown): string | null {
  if (typeof v !== 'string' && typeof v !== 'number') return null
  if (typeof v === 'number' && (!Number.isFinite(v) || Math.abs(v) > Number.MAX_SAFE_INTEGER)) return null
  if (typeof v === 'number' && !Number.isInteger(v) && String(v).replace(/[^0-9]/g, '').replace(/^0+/, '').length > 15) return null
  return canonicalDecimalKey(String(v))
}
export function decodeInsurancePlanOptions(raw: unknown, context: { supplierId: string; riskLevel: InsuranceRiskLevel; coverageKind: InsurancePlanPurpose }): InsurancePlanOption[] {
  const invalid = () => new ApiError('Danh mục gói bảo hiểm chưa đủ dữ liệu để lựa chọn. Vui lòng tải lại.', 502, 'INSURANCE_PLAN_OPTIONS_INVALID')
  if (!Array.isArray(raw)) throw invalid()
  const seen = new Set<string>()
  return raw.map(value => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid()
    const r = value as Record<string, unknown>
    const premium = money(r.premiumPerPersonDayVnd), insured = money(r.targetSumInsuredVnd)
    if (!isValidPlanCode(r.planCode) || seen.has(r.planCode) || !isValidUuid(r.supplierId) || r.supplierId !== context.supplierId
      || r.riskLevel !== context.riskLevel || ![context.coverageKind, 'BOTH'].includes(String(r.coverageKind))
      || !['DOMESTIC', 'INTERNATIONAL'].includes(String(r.scope)) || r.status !== 'ESTIMATE'
      || typeof r.revision !== 'number' || !Number.isSafeInteger(r.revision) || r.revision < 1
      || premium === null || (r.coverageKind !== 'BASELINE' && premium === '0') || (context.coverageKind === 'OPTIONAL_ADDON' && premium === '0')
      || insured === null || insured === '0'
      || !dateOnly(r.effectiveFrom) || (r.effectiveTo !== null && (!dateOnly(r.effectiveTo) || r.effectiveTo < r.effectiveFrom))
      || !isValidIsoOffsetDateTime(r.updatedAt) || (r.sourceUrl !== null && typeof r.sourceUrl !== 'string')
      || ['nameVi', 'nameEn', 'coverageNote', 'exclusions'].some(k => typeof r[k] !== 'string' || !(r[k] as string).trim())) throw invalid()
    seen.add(r.planCode)
    return { ...r, premiumPerPersonDayVnd: premium, targetSumInsuredVnd: insured } as InsurancePlanOption
  })
}
/** Review identity includes every returned term; decimal serialization differences are normalized by the decoder. */
export function insurancePlanReviewKey(p: InsurancePlanOption): string {
  return JSON.stringify([p.planCode,p.supplierId,p.nameVi,p.nameEn,p.scope,p.riskLevel,p.coverageKind,p.premiumPerPersonDayVnd,p.targetSumInsuredVnd,p.effectiveFrom,p.effectiveTo,p.sourceUrl,p.coverageNote,p.exclusions,p.status,p.revision,p.updatedAt])
}
