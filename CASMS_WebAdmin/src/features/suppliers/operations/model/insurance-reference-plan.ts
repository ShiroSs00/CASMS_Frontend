import { ApiError } from '@/shared/api/client'

export type InsurancePlanScope = 'DOMESTIC' | 'INTERNATIONAL'
export type InsuranceRiskLevel = 'LOW' | 'MEDIUM' | 'HIGH'
export type InsuranceCoverageKind = 'BASELINE' | 'OPTIONAL_ADDON' | 'BOTH'
export type InsurancePlanStatus = 'ESTIMATE' | 'RETIRED'

export const INSURANCE_PLAN_SCOPES = ['DOMESTIC', 'INTERNATIONAL'] as const satisfies readonly InsurancePlanScope[]
export const INSURANCE_RISK_LEVELS = ['LOW', 'MEDIUM', 'HIGH'] as const satisfies readonly InsuranceRiskLevel[]
export const INSURANCE_COVERAGE_KINDS = ['BASELINE', 'OPTIONAL_ADDON', 'BOTH'] as const satisfies readonly InsuranceCoverageKind[]
export const INSURANCE_PLAN_STATUSES = ['ESTIMATE', 'RETIRED'] as const satisfies readonly InsurancePlanStatus[]

export type InsuranceReferencePlan = {
  planCode: string
  supplierId: string
  nameVi: string
  nameEn: string
  scope: InsurancePlanScope
  riskLevel: InsuranceRiskLevel
  coverageKind: InsuranceCoverageKind
  premiumPerPersonDayVnd: string | number
  targetSumInsuredVnd: string | number
  effectiveFrom: string
  effectiveTo: string | null
  sourceUrl: string | null
  coverageNote: string
  exclusions: string
  status: InsurancePlanStatus
  revision: number
  updatedAt: string | null
}

export type InsuranceReferencePlanInput = {
  planCode: string
  nameVi: string
  nameEn: string
  scope: InsurancePlanScope
  riskLevel: InsuranceRiskLevel
  coverageKind: InsuranceCoverageKind
  premiumPerPersonDayVnd: string | number
  targetSumInsuredVnd: string | number
  effectiveFrom: string
  effectiveTo?: string | null
  sourceUrl?: string | null
  coverageNote: string
  exclusions: string
  expectedRevision?: number
}

export const INSURANCE_SCOPE_LABELS: Readonly<Record<InsurancePlanScope, string>> = {
  DOMESTIC: 'Nội địa',
  INTERNATIONAL: 'Quốc tế',
}

export const INSURANCE_RISK_LABELS: Readonly<Record<InsuranceRiskLevel, string>> = {
  LOW: 'Rủi ro thấp',
  MEDIUM: 'Rủi ro trung bình',
  HIGH: 'Rủi ro cao',
}

export const INSURANCE_COVERAGE_LABELS: Readonly<Record<InsuranceCoverageKind, string>> = {
  BASELINE: 'Cơ sở',
  OPTIONAL_ADDON: 'Bổ sung',
  BOTH: 'Cơ sở và bổ sung',
}

export const INSURANCE_STATUS_LABELS: Readonly<Record<InsurancePlanStatus, string>> = {
  ESTIMATE: 'Gói tham chiếu',
  RETIRED: 'Ngừng áp dụng',
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const PLAN_CODE_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,59}$/
const DECIMAL_MONEY_RE = /^\d+(?:\.\d{1,4})?$/

const isRecord = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === 'object' && !Array.isArray(v)

const isMoneyValue = (v: unknown): v is string | number => {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0
  if (typeof v === 'string') return DECIMAL_MONEY_RE.test(v.trim())
  return false
}

export function decodeInsuranceReferencePlan(raw: unknown, expectedSupplierId?: string): InsuranceReferencePlan {
  if (!isRecord(raw)
    || typeof raw.planCode !== 'string' || !PLAN_CODE_RE.test(raw.planCode)
    || typeof raw.supplierId !== 'string' || !raw.supplierId.trim()
    || (expectedSupplierId && raw.supplierId !== expectedSupplierId)
    || typeof raw.nameVi !== 'string' || !raw.nameVi.trim()
    || typeof raw.nameEn !== 'string' || !raw.nameEn.trim()
    || !(INSURANCE_PLAN_SCOPES as readonly string[]).includes(String(raw.scope))
    || !(INSURANCE_RISK_LEVELS as readonly string[]).includes(String(raw.riskLevel))
    || !(INSURANCE_COVERAGE_KINDS as readonly string[]).includes(String(raw.coverageKind))
    || !isMoneyValue(raw.premiumPerPersonDayVnd)
    || !isMoneyValue(raw.targetSumInsuredVnd) || Number(raw.targetSumInsuredVnd) <= 0
    || (raw.coverageKind !== 'BASELINE' && Number(raw.premiumPerPersonDayVnd) <= 0)
    || typeof raw.effectiveFrom !== 'string' || !ISO_DATE_RE.test(raw.effectiveFrom)
    || (raw.effectiveTo != null && (typeof raw.effectiveTo !== 'string' || !ISO_DATE_RE.test(raw.effectiveTo)))
    || (raw.sourceUrl != null && typeof raw.sourceUrl !== 'string')
    || typeof raw.coverageNote !== 'string'
    || typeof raw.exclusions !== 'string'
    || !(INSURANCE_PLAN_STATUSES as readonly string[]).includes(String(raw.status))
    || typeof raw.revision !== 'number' || !Number.isSafeInteger(raw.revision) || raw.revision < 1) {
    throw new ApiError('Dữ liệu gói bảo hiểm tham chiếu từ máy chủ không hợp lệ.', 502)
  }
  return {
    planCode: raw.planCode.trim(),
    supplierId: raw.supplierId,
    nameVi: raw.nameVi,
    nameEn: raw.nameEn,
    scope: raw.scope as InsurancePlanScope,
    riskLevel: raw.riskLevel as InsuranceRiskLevel,
    coverageKind: raw.coverageKind as InsuranceCoverageKind,
    premiumPerPersonDayVnd: raw.premiumPerPersonDayVnd,
    targetSumInsuredVnd: raw.targetSumInsuredVnd,
    effectiveFrom: raw.effectiveFrom,
    effectiveTo: raw.effectiveTo ?? null,
    sourceUrl: raw.sourceUrl ?? null,
    coverageNote: raw.coverageNote,
    exclusions: raw.exclusions,
    status: raw.status as InsurancePlanStatus,
    revision: raw.revision,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
  }
}

export function formatVndReference(value: string | number | null | undefined): string {
  if (value == null) return '—'
  const raw = typeof value === 'number' ? value : Number(String(value).trim())
  if (!Number.isFinite(raw)) return 'Chưa xác định'
  return `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(raw)} đ`
}

export function normalizeMoneyInput(value: string): string {
  return value.trim().replaceAll(',', '').replaceAll(' ', '')
}

export type InsurancePlanFormDraft = {
  planCode: string
  nameVi: string
  nameEn: string
  scope: InsurancePlanScope
  riskLevel: InsuranceRiskLevel
  coverageKind: InsuranceCoverageKind
  premiumPerPersonDayVnd: string
  targetSumInsuredVnd: string
  effectiveFrom: string
  effectiveTo: string
  sourceUrl: string
  coverageNote: string
  exclusions: string
}

export type InsurancePlanFieldErrors = Partial<Record<keyof InsurancePlanFormDraft, string>>

export function validateInsurancePlanDraft(
  draft: InsurancePlanFormDraft,
  mode: 'create' | 'edit',
): InsurancePlanFieldErrors {
  const errors: InsurancePlanFieldErrors = {}
  const code = draft.planCode.trim()
  if (mode === 'create' && !PLAN_CODE_RE.test(code)) {
    errors.planCode = 'Mã gói cần dài 1–60 ký tự, chỉ gồm chữ cái, số, dấu gạch ngang hoặc gạch dưới.'
  }
  if (!draft.nameVi.trim()) errors.nameVi = 'Nhập tên gói bảo hiểm bằng tiếng Việt.'
  if (!draft.nameEn.trim()) errors.nameEn = 'Nhập tên gói bảo hiểm bằng tiếng Anh.'

  const premium = normalizeMoneyInput(draft.premiumPerPersonDayVnd)
  if (!DECIMAL_MONEY_RE.test(premium)) {
    errors.premiumPerPersonDayVnd = 'Nhập mức phí hợp lệ (số không âm, tối đa 4 chữ số thập phân).'
  } else if (draft.coverageKind !== 'BASELINE' && Number(premium) <= 0) {
    errors.premiumPerPersonDayVnd = 'Gói bảo hiểm bổ sung cần mức phí lớn hơn 0 VND.'
  }

  const sumInsured = normalizeMoneyInput(draft.targetSumInsuredVnd)
  if (!DECIMAL_MONEY_RE.test(sumInsured) || Number(sumInsured) <= 0) {
    errors.targetSumInsuredVnd = 'Nhập số tiền bảo hiểm tham chiếu lớn hơn 0 VND.'
  }

  if (!ISO_DATE_RE.test(draft.effectiveFrom.trim())) {
    errors.effectiveFrom = 'Chọn ngày bắt đầu hiệu lực hợp lệ.'
  }
  if (draft.effectiveTo.trim()) {
    if (!ISO_DATE_RE.test(draft.effectiveTo.trim())) {
      errors.effectiveTo = 'Ngày kết thúc hiệu lực chưa đúng định dạng.'
    } else if (ISO_DATE_RE.test(draft.effectiveFrom.trim()) && draft.effectiveTo.trim() < draft.effectiveFrom.trim()) {
      errors.effectiveTo = 'Ngày kết thúc hiệu lực không được trước ngày bắt đầu.'
    }
  }

  if (draft.sourceUrl.trim() && !/^https?:\/\/\S+$/i.test(draft.sourceUrl.trim())) {
    errors.sourceUrl = 'Đường dẫn tài liệu tham chiếu cần bắt đầu bằng http:// hoặc https://.'
  }

  if (!draft.coverageNote.trim()) errors.coverageNote = 'Nhập mô tả phạm vi quyền lợi bảo hiểm.'
  if (!draft.exclusions.trim()) errors.exclusions = 'Nhập điều khoản loại trừ của gói bảo hiểm.'

  return errors
}

export function buildInsurancePlanPayload(
  draft: InsurancePlanFormDraft,
  expectedRevision?: number,
): InsuranceReferencePlanInput {
  return {
    planCode: draft.planCode.trim().toUpperCase(),
    nameVi: draft.nameVi.trim(),
    nameEn: draft.nameEn.trim(),
    scope: draft.scope,
    riskLevel: draft.riskLevel,
    coverageKind: draft.coverageKind,
    premiumPerPersonDayVnd: normalizeMoneyInput(draft.premiumPerPersonDayVnd),
    targetSumInsuredVnd: normalizeMoneyInput(draft.targetSumInsuredVnd),
    effectiveFrom: draft.effectiveFrom.trim(),
    effectiveTo: draft.effectiveTo.trim() || null,
    sourceUrl: draft.sourceUrl.trim() || null,
    coverageNote: draft.coverageNote.trim(),
    exclusions: draft.exclusions.trim(),
    ...(expectedRevision != null ? { expectedRevision } : {}),
  }
}
