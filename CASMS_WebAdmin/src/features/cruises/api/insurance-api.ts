import { decodeInsurancePlanOptions, type InsurancePlanOption, type InsurancePlanPurpose } from '../model/insurance-plan-options'
import type { InsuranceRiskLevel } from '../model/insurance-contract'
import { ApiError, apiRequest } from '@/shared/api'
import {
  canonicalDecimalKey,
  isValidFingerprint,
  isValidIsoOffsetDateTime,
  isValidRiskLevel,
  isValidUuid,
  matchesBaselineIntent,
  matchesOptionalAddonPayload,
  validateInsuranceDraft,
  validateOptionalAddonDraft,
  type FinanceInsuranceInboxItem,
  type InsuranceCapabilities,
  type InsuranceConfirmInput,
  type InsuranceCruiseContext,
  type InsuranceView,
  type OptionalAddonDraftInput,
  type OptionalInsuranceAddonView,
} from '../model/insurance-contract'

import {
  decodeEligibleInsuranceSuppliers,
  type InsuranceSupplierOption,
} from '../model/finance-insurance-workflow'

const basePath = (cruiseId: string) => `/cruise-plans/${encodeURIComponent(cruiseId)}/insurance`

const financeInboxListeners = new Set<() => void>()

export function subscribeFinanceInboxRefresh(listener: () => void): () => void {
  financeInboxListeners.add(listener)
  return () => {
    financeInboxListeners.delete(listener)
  }
}

export function notifyFinanceInboxChanged(): void {
  financeInboxListeners.forEach(listener => listener())
}

function decodeStringList(raw: unknown, fieldName: string): string[] {
  if (!Array.isArray(raw) || !raw.every(item => typeof item === 'string' && item.trim().length > 0)) {
    throw new ApiError(`Danh sách ${fieldName} bảo hiểm trả về không hợp lệ.`, 502, 'INSURANCE_RESPONSE_INVALID')
  }
  return raw.map(item => item.trim())
}

function decodeStrictNullableString(raw: unknown, fieldName: string): string | null {
  if (raw === null) return null
  if (typeof raw === 'string') return raw.trim() || null
  throw new ApiError(`Trường ${fieldName} trả về không hợp lệ.`, 502, 'INSURANCE_RESPONSE_INVALID')
}

function decodeStrictNullableIsoDateTime(raw: unknown, fieldName: string): string | null {
  if (raw === null) return null
  if (isValidIsoOffsetDateTime(raw)) return raw
  throw new ApiError(`Thời điểm ${fieldName} trả về không hợp lệ.`, 502, 'INSURANCE_RESPONSE_INVALID')
}

function decodeStrictNullableUuid(raw: unknown, fieldName: string): string | null {
  if (raw === null) return null
  if (isValidUuid(raw)) return raw
  throw new ApiError(`Mã định danh ${fieldName} trả về không hợp lệ.`, 502, 'INSURANCE_RESPONSE_INVALID')
}

function decodeStrictNullableNonNegativeInt(raw: unknown, fieldName: string): number | null {
  if (raw === null) return null
  if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0) return raw
  throw new ApiError(`Phiên bản ${fieldName} trả về không hợp lệ.`, 502, 'INSURANCE_RESPONSE_INVALID')
}

export function decodeInsuranceCruiseContext(raw: unknown): InsuranceCruiseContext | null {
  if (raw === undefined || raw === null) return null
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError('Ngữ cảnh chuyến bảo hiểm trả về không hợp lệ.', 502, 'INSURANCE_RESPONSE_INVALID')
  }
  const r = raw as Record<string, unknown>
  if (
    !isValidUuid(r.cruiseId)
    || typeof r.cruiseCode !== 'string' || !r.cruiseCode.trim()
    || typeof r.cruiseName !== 'string' || !r.cruiseName.trim()
    || typeof r.cruiseStatus !== 'string' || !r.cruiseStatus.trim()
  ) {
    throw new ApiError('Ngữ cảnh chuyến bảo hiểm thiếu thông tin định danh hợp lệ.', 502, 'INSURANCE_RESPONSE_INVALID')
  }
  return {
    cruiseId: r.cruiseId,
    cruiseCode: r.cruiseCode.trim(),
    cruiseName: r.cruiseName.trim(),
    plannedScope: decodeStrictNullableString(r.plannedScope ?? null, 'plannedScope'),
    cruiseStatus: r.cruiseStatus.trim().toUpperCase(),
    departureAt: decodeStrictNullableIsoDateTime(r.departureAt ?? null, 'departureAt'),
    returnAt: decodeStrictNullableIsoDateTime(r.returnAt ?? null, 'returnAt'),
    staffingRequestId: decodeStrictNullableUuid(r.staffingRequestId ?? null, 'staffingRequestId'),
    workflowVersion: decodeStrictNullableString(r.workflowVersion ?? null, 'workflowVersion'),
    workflowStatus: decodeStrictNullableString(r.workflowStatus ?? null, 'workflowStatus'),
    workflowRevision: decodeStrictNullableNonNegativeInt(r.workflowRevision ?? null, 'workflowRevision'),
    asmHandoffStatus: decodeStrictNullableString(r.asmHandoffStatus ?? null, 'asmHandoffStatus'),
  }
}

export function decodeInsuranceCapabilities(raw: unknown): InsuranceCapabilities | null {
  if (raw === undefined || raw === null) return null
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError('Quyền thao tác bảo hiểm trả về không hợp lệ.', 502, 'INSURANCE_RESPONSE_INVALID')
  }
  const r = raw as Record<string, unknown>
  if (typeof r.canConfirmBaseline !== 'boolean' || typeof r.canCreateOptionalAddon !== 'boolean') {
    throw new ApiError('Trạng thái quyền thao tác bảo hiểm trả về không hợp lệ.', 502, 'INSURANCE_RESPONSE_INVALID')
  }
  return {
    canConfirmBaseline: r.canConfirmBaseline,
    baselineBlockers: decodeStringList(r.baselineBlockers, 'baselineBlockers'),
    canCreateOptionalAddon: r.canCreateOptionalAddon,
    optionalAddonBlockers: decodeStringList(r.optionalAddonBlockers, 'optionalAddonBlockers'),
  }
}

export function decodeFinanceInsuranceInboxItem(raw: unknown): FinanceInsuranceInboxItem {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError('Bản ghi hộp thư bảo hiểm trả về không hợp lệ.', 502, 'INSURANCE_RESPONSE_INVALID')
  }
  const r = raw as Record<string, unknown>
  if (
    !isValidUuid(r.cruiseId)
    || typeof r.cruiseCode !== 'string' || !r.cruiseCode.trim()
    || typeof r.cruiseName !== 'string' || !r.cruiseName.trim()
    || typeof r.cruiseStatus !== 'string' || !r.cruiseStatus.trim()
    || typeof r.baselineCurrent !== 'boolean'
    || typeof r.baselineRevision !== 'number' || !Number.isSafeInteger(r.baselineRevision) || r.baselineRevision < 0
    || typeof r.activeOptionalAddonCount !== 'number' || !Number.isSafeInteger(r.activeOptionalAddonCount) || r.activeOptionalAddonCount < 0
    || typeof r.canConfirmBaseline !== 'boolean'
    || typeof r.canCreateOptionalAddon !== 'boolean'
    || typeof r.readOnly !== 'boolean'
  ) {
    throw new ApiError('Bản ghi hộp thư bảo hiểm thiếu định danh hoặc siêu dữ liệu khả năng thao tác hợp lệ.', 502, 'INSURANCE_RESPONSE_INVALID')
  }
  let baselineRiskLevel: InsuranceRiskLevel | null = null
  if (r.baselineRiskLevel !== null && r.baselineRiskLevel !== undefined) {
    if (!isValidRiskLevel(r.baselineRiskLevel)) {
      throw new ApiError('Mức rủi ro bảo hiểm cơ sở trong hộp thư không hợp lệ.', 502, 'INSURANCE_RESPONSE_INVALID')
    }
    baselineRiskLevel = r.baselineRiskLevel
  }
  return {
    cruiseId: r.cruiseId,
    cruiseCode: r.cruiseCode.trim(),
    cruiseName: r.cruiseName.trim(),
    plannedScope: decodeStrictNullableString(r.plannedScope ?? null, 'plannedScope'),
    cruiseStatus: r.cruiseStatus.trim().toUpperCase(),
    departureAt: decodeStrictNullableIsoDateTime(r.departureAt ?? null, 'departureAt'),
    returnAt: decodeStrictNullableIsoDateTime(r.returnAt ?? null, 'returnAt'),
    staffingRequestId: decodeStrictNullableUuid(r.staffingRequestId ?? null, 'staffingRequestId'),
    workflowVersion: decodeStrictNullableString(r.workflowVersion ?? null, 'workflowVersion'),
    workflowStatus: decodeStrictNullableString(r.workflowStatus ?? null, 'workflowStatus'),
    workflowRevision: decodeStrictNullableNonNegativeInt(r.workflowRevision ?? null, 'workflowRevision'),
    asmHandoffStatus: decodeStrictNullableString(r.asmHandoffStatus ?? null, 'asmHandoffStatus'),
    baselineSelectionId: decodeStrictNullableUuid(r.baselineSelectionId ?? null, 'baselineSelectionId'),
    baselineStatus: decodeStrictNullableString(r.baselineStatus ?? null, 'baselineStatus'),
    baselineCurrent: r.baselineCurrent,
    baselineRevision: r.baselineRevision,
    baselineRiskLevel,
    baselinePlanCode: decodeStrictNullableString(r.baselinePlanCode ?? null, 'baselinePlanCode'),
    activeOptionalAddonCount: r.activeOptionalAddonCount,
    canConfirmBaseline: r.canConfirmBaseline,
    canCreateOptionalAddon: r.canCreateOptionalAddon,
    readOnly: r.readOnly,
    blockers: decodeStringList(r.blockers, 'blockers'),
  }
}

export async function getFinanceInsuranceInbox(
  signal?: AbortSignal,
): Promise<FinanceInsuranceInboxItem[]> {
  const raw = await apiRequest<unknown>('/cruise-plans/insurance/inbox', { signal })
  if (!Array.isArray(raw)) {
    throw new ApiError('Danh sách hộp thư bảo hiểm trả về không hợp lệ.', 502, 'INSURANCE_RESPONSE_INVALID')
  }
  const items = raw.map(decodeFinanceInsuranceInboxItem)
  if (new Set(items.map(item => item.cruiseId)).size !== items.length) {
    throw new ApiError('Danh sách hộp thư bảo hiểm chứa mã chuyến bị trùng lặp.', 502, 'INSURANCE_RESPONSE_INVALID')
  }
  return items
}

/**
 * Fetches eligible insurance suppliers via GET /suppliers/classifications?capability=INSURANCE.
 * Caller MUST verify SUPPLIER_READ permission before invoking; never call with an unauthorized role.
 */
export async function getEligibleInsuranceSuppliers(
  signal?: AbortSignal,
): Promise<InsuranceSupplierOption[]> {
  const raw = await apiRequest<unknown>('/suppliers/classifications?capability=INSURANCE', { signal })
  return decodeEligibleInsuranceSuppliers(raw)
}

export function decodeOptionalAddon(raw: unknown): OptionalInsuranceAddonView {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError('Dữ liệu gói bảo hiểm tùy chọn trả về không hợp lệ.', 502, 'INSURANCE_RESPONSE_INVALID')
  }
  const r = raw as Record<string, unknown>
  if (
    !isValidUuid(r.selectionId)
    || !isValidUuid(r.cruiseId)
    || !isValidUuid(r.supplierId)
    || typeof r.planCode !== 'string'
    || !r.planCode.trim()
    || typeof r.status !== 'string'
    || !r.status.trim()
  ) {
    throw new ApiError('Dữ liệu gói bảo hiểm tùy chọn trả về thiếu định danh hoặc trạng thái hợp lệ.', 502, 'INSURANCE_RESPONSE_INVALID')
  }
  const premium = decodeNullableDecimal(r.premiumPerPersonDayVnd)
  const sumInsured = decodeNullableDecimal(r.sumInsuredVnd)
  const validFrom = isValidIsoOffsetDateTime(r.validFrom) ? r.validFrom : null
  const validTo = isValidIsoOffsetDateTime(r.validTo) ? r.validTo : null
  const policyReference = typeof r.policyReference === 'string' ? r.policyReference : ''
  const coverageTerms = typeof r.coverageTerms === 'string' ? r.coverageTerms : ''
  const exclusions = typeof r.exclusions === 'string' ? r.exclusions : ''
  const revision = typeof r.revision === 'number' && Number.isSafeInteger(r.revision) && r.revision > 0
    ? r.revision
    : 0
  const premKey = canonicalDecimalKey(premium)
  const sumKey = canonicalDecimalKey(sumInsured)
  const detailComplete = Boolean(
    revision > 0
    && premium !== null && premKey !== null && premKey !== '0'
    && sumInsured !== null && sumKey !== null && sumKey !== '0'
    && validFrom !== null
    && validTo !== null
    && Date.parse(validTo) > Date.parse(validFrom)
    && policyReference.trim().length > 0
    && coverageTerms.trim().length > 0,
  )
  const hasCapabilityFields = r.canUpdate !== undefined || r.canRetire !== undefined || r.blockers !== undefined
  let canUpdate = false
  let canRetire = false
  let blockers: string[] = []
  let capabilitiesAvailable = false
  if (hasCapabilityFields) {
    if (typeof r.canUpdate !== 'boolean' || typeof r.canRetire !== 'boolean') {
      throw new ApiError('Quyền thao tác gói bảo hiểm tùy chọn trả về không hợp lệ.', 502, 'INSURANCE_RESPONSE_INVALID')
    }
    canUpdate = r.canUpdate
    canRetire = r.canRetire
    blockers = decodeStringList(r.blockers, 'blockers')
    capabilitiesAvailable = true
  }
  return {
    selectionId: r.selectionId,
    cruiseId: r.cruiseId,
    supplierId: r.supplierId,
    planCode: r.planCode.trim(),
    premiumPerPersonDayVnd: premium ?? '',
    sumInsuredVnd: sumInsured ?? '',
    validFrom,
    validTo,
    policyReference,
    coverageTerms,
    exclusions,
    status: r.status.trim().toUpperCase(),
    revision,
    detailComplete,
    canUpdate,
    canRetire,
    blockers,
    capabilitiesAvailable,
  }
}

function decodeNullableDecimal(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0 || raw > Number.MAX_SAFE_INTEGER) return null
    if (!Number.isInteger(raw) && String(raw).replace(/[^0-9]/g, '').replace(/^0+/, '').length > 15) return null
    const str = String(raw)
    return canonicalDecimalKey(str) !== null ? str : null
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    return canonicalDecimalKey(trimmed) !== null ? trimmed : null
  }
  return null
}

function decodeNullableString(raw: unknown): string | null {
  return typeof raw === 'string' ? raw : null
}

export function decodeInsuranceView(value: unknown): InsuranceView {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ApiError('Dữ liệu trạng thái bảo hiểm trả về không hợp lệ.', 502, 'INSURANCE_RESPONSE_INVALID')
  }
  const row = value as Record<string, unknown>
  if (!isValidFingerprint(row.programFingerprint)) {
    throw new ApiError('Dấu vân tay chương trình bảo hiểm trả về không hợp lệ.', 502, 'INSURANCE_RESPONSE_INVALID')
  }
  if (row.selectionId !== null && !isValidUuid(row.selectionId)) {
    throw new ApiError('Mã lựa chọn bảo hiểm trả về không hợp lệ.', 502, 'INSURANCE_RESPONSE_INVALID')
  }
  if (typeof row.current !== 'boolean') {
    throw new ApiError('Trạng thái hiệu lực bảo hiểm trả về không hợp lệ.', 502, 'INSURANCE_RESPONSE_INVALID')
  }
  if (typeof row.revision !== 'number' || !Number.isSafeInteger(row.revision) || row.revision < 0) {
    throw new ApiError('Phiên bản bảo hiểm trả về không hợp lệ.', 502, 'INSURANCE_RESPONSE_INVALID')
  }
  const optionalAddons = Array.isArray(row.optionalAddons)
    ? row.optionalAddons.map(decodeOptionalAddon)
    : undefined
  const context = decodeInsuranceCruiseContext(row.context)
  const capabilities = decodeInsuranceCapabilities(row.capabilities)

  // Legitimate empty baseline state (selectionId=null, revision=0)
  if (row.selectionId === null) {
    return {
      programFingerprint: row.programFingerprint,
      selectionId: null,
      current: row.current,
      revision: row.revision,
      supplierId: null,
      supplierName: null,
      planCode: null,
      riskLevel: null,
      assessmentNote: null,
      premiumPerPersonDayVnd: null,
      sumInsuredVnd: null,
      validFrom: null,
      validTo: null,
      policyReference: null,
      coverageTerms: null,
      exclusions: null,
      status: null,
      detailComplete: false,
      ...(optionalAddons ? { optionalAddons } : {}),
      context,
      capabilities,
    }
  }

  const supplierId = isValidUuid(row.supplierId) ? row.supplierId : null
  const supplierName = typeof row.supplierName === 'string' && row.supplierName.trim()
    ? row.supplierName.trim()
    : null
  const riskLevel = isValidRiskLevel(row.riskLevel) ? row.riskLevel : null
  const assessmentNote = decodeNullableString(row.assessmentNote)
  const premiumPerPersonDayVnd = decodeNullableDecimal(row.premiumPerPersonDayVnd)
  const sumInsuredVnd = decodeNullableDecimal(row.sumInsuredVnd)
  const validFrom = isValidIsoOffsetDateTime(row.validFrom) ? row.validFrom : null
  const validTo = isValidIsoOffsetDateTime(row.validTo) ? row.validTo : null
  const policyReference = decodeNullableString(row.policyReference)
  const coverageTerms = decodeNullableString(row.coverageTerms)
  const exclusions = decodeNullableString(row.exclusions)
  const status = typeof row.status === 'string' && row.status.trim() ? row.status.trim().toUpperCase() : null

  const sumKey = canonicalDecimalKey(sumInsuredVnd)
  const detailComplete = Boolean(
    row.revision > 0
    && supplierId
    && riskLevel
    && assessmentNote !== null && assessmentNote.trim().length > 0
    && premiumPerPersonDayVnd !== null
    && sumInsuredVnd !== null && sumKey !== null && sumKey !== '0'
    && validFrom !== null
    && validTo !== null
    && Date.parse(validTo) > Date.parse(validFrom)
    && policyReference !== null && policyReference.trim().length > 0
    && coverageTerms !== null && coverageTerms.trim().length > 0
    && exclusions !== null
    && status !== null,
  )

  return {
    programFingerprint: row.programFingerprint,
    selectionId: row.selectionId,
    current: row.current,
    revision: row.revision,
    supplierId,
    supplierName,
    planCode: typeof row.planCode === 'string' && row.planCode.trim() ? row.planCode.trim() : null,
    riskLevel,
    assessmentNote,
    premiumPerPersonDayVnd,
    sumInsuredVnd,
    validFrom,
    validTo,
    policyReference,
    coverageTerms,
    exclusions,
    status,
    detailComplete,
    ...(optionalAddons ? { optionalAddons } : {}),
    context,
    capabilities,
  }
}

export async function getInsurance(
  cruiseId: string,
  signal?: AbortSignal,
): Promise<InsuranceView> {
  if (!isValidUuid(cruiseId)) {
    throw new ApiError('Mã chuyến khởi hành không hợp lệ.', 400, 'INVALID_CRUISE_ID')
  }
  const raw = await apiRequest<unknown>(basePath(cruiseId), { signal })
  const view = decodeInsuranceView(raw)
  if (view.context && view.context.cruiseId !== cruiseId) {
    throw new ApiError('Ngữ cảnh chuyến bảo hiểm trả về không khớp mã chuyến đang mở.', 502, 'INSURANCE_RESPONSE_INVALID')
  }
  return view
}

/**
 * Single PUT /cruise-plans/{cruiseId}/insurance/baseline mutation.
 * Never retries automatically, never mutates expectedFingerprint/expectedRevision,
 * and never triggers a separate staffing transition (BE promotes PENDING_FINANCE -> PENDING_SHIP_REVIEW atomically).
 * Supports non-sequential revision jumps (revision > expectedRevision) while verifying full persisted payload equality.
 */
export async function confirmBaselineInsurance(
  cruiseId: string,
  input: InsuranceConfirmInput,
  beforeSelectionId: string | null = null,
): Promise<InsuranceView> {
  if (!isValidUuid(cruiseId)) {
    throw new ApiError('Mã chuyến khởi hành không hợp lệ.', 400, 'INVALID_CRUISE_ID')
  }
  const errors = validateInsuranceDraft(input)
  const firstError = Object.values(errors).find(Boolean)
  if (firstError) {
    throw new ApiError(firstError, 422, 'INSURANCE_COVERAGE_INVALID')
  }
  const raw = await apiRequest<unknown>(`${basePath(cruiseId)}/baseline`, {
    method: 'PUT',
    body: {
      expectedFingerprint: input.expectedFingerprint,
      expectedRevision: input.expectedRevision,
      supplierId: input.supplierId,
      expectedPlanRevision: input.expectedPlanRevision,
      planCode: input.planCode,
      riskLevel: input.riskLevel,
      assessmentNote: input.assessmentNote,
      validFrom: input.validFrom,
      validTo: input.validTo,
      policyReference: input.policyReference,
    },
  })
  const view = decodeInsuranceView(raw)
  if (view.context && view.context.cruiseId !== cruiseId) {
    throw new ApiError('Ngữ cảnh chuyến bảo hiểm trả về không khớp mã chuyến đang xác nhận.', 502, 'INSURANCE_RESPONSE_INVALID')
  }
  if (!matchesBaselineIntent(view, { ...input, beforeSelectionId })) {
    throw new ApiError(
      'Phản hồi xác nhận bảo hiểm từ máy chủ chưa khớp đầy đủ dữ liệu đã gửi.',
      502,
      'INSURANCE_RESPONSE_INVALID',
    )
  }
  return view
}

export type OptionalInsuranceAddon = OptionalInsuranceAddonView

export type OptionalInsuranceAddonInput = OptionalAddonDraftInput

export async function listOptionalInsuranceAddons(
  cruiseId: string,
  signal?: AbortSignal,
): Promise<OptionalInsuranceAddon[]> {
  if (!isValidUuid(cruiseId)) {
    throw new ApiError('Mã chuyến khởi hành không hợp lệ.', 400, 'INVALID_CRUISE_ID')
  }
  const raw = await apiRequest<unknown>(`${basePath(cruiseId)}/optional-addons`, { signal })
  if (!Array.isArray(raw)) {
    throw new ApiError('Danh sách gói bảo hiểm tùy chọn trả về không hợp lệ.', 502, 'INSURANCE_RESPONSE_INVALID')
  }
  const decoded = raw.map(decodeOptionalAddon)
  if (decoded.some(a => a.cruiseId !== cruiseId) || new Set(decoded.map(a => a.selectionId)).size !== decoded.length) throw new ApiError('Danh sách bảo hiểm không khớp chuyến.',502,'INSURANCE_RESPONSE_INVALID')
  return decoded
}

export async function createOptionalInsuranceAddon(
  cruiseId: string,
  input: OptionalInsuranceAddonInput,
): Promise<OptionalInsuranceAddon> {
  if (!isValidUuid(cruiseId)) {
    throw new ApiError('Mã chuyến khởi hành không hợp lệ.', 400, 'INVALID_CRUISE_ID')
  }
  const errors = validateOptionalAddonDraft(input)
  const firstError = Object.values(errors).find(Boolean)
  if (firstError) {
    throw new ApiError(firstError, 422, 'OPTIONAL_INSURANCE_INVALID')
  }
  const raw = await apiRequest<unknown>(`${basePath(cruiseId)}/optional-addons`, {
    method: 'POST',
    body: {
      supplierId: input.supplierId,
      expectedPlanRevision: input.expectedPlanRevision,
      planCode: input.planCode.trim(),
      validFrom: input.validFrom,
      validTo: input.validTo,
      policyReference: input.policyReference.trim(),
    },
  })
  const created = decodeOptionalAddon(raw)
  if (created.cruiseId !== cruiseId || created.status !== 'CONFIRMED' || !matchesOptionalAddonPayload(created, input)) {
    throw new ApiError('Phản hồi tạo gói bảo hiểm tùy chọn chưa khớp dữ liệu đã gửi.', 502, 'INSURANCE_RESPONSE_INVALID')
  }
  return created
}

export async function updateOptionalInsuranceAddon(
  cruiseId: string,
  selectionId: string,
  expectedRevision: number,
  input: OptionalInsuranceAddonInput,
): Promise<OptionalInsuranceAddon> {
  if (!isValidUuid(cruiseId) || !isValidUuid(selectionId)) {
    throw new ApiError('Mã chuyến hoặc mã gói bảo hiểm không hợp lệ.', 400, 'INVALID_ID')
  }
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision <= 0) {
    throw new ApiError('Phiên bản gói bảo hiểm không hợp lệ.', 400, 'INVALID_REVISION')
  }
  const errors = validateOptionalAddonDraft(input)
  const firstError = Object.values(errors).find(Boolean)
  if (firstError) {
    throw new ApiError(firstError, 422, 'OPTIONAL_INSURANCE_INVALID')
  }
  const raw = await apiRequest<unknown>(`${basePath(cruiseId)}/optional-addons/${encodeURIComponent(selectionId)}`, {
    method: 'PUT',
    body: {
      expectedRevision,
      supplierId: input.supplierId,
      expectedPlanRevision: input.expectedPlanRevision,
      planCode: input.planCode.trim(),
      validFrom: input.validFrom,
      validTo: input.validTo,
      policyReference: input.policyReference.trim(),
    },
  })
  const updated = decodeOptionalAddon(raw)
  if (
    updated.cruiseId !== cruiseId
    || updated.selectionId === selectionId
    || updated.status !== 'CONFIRMED'
    || updated.revision <= expectedRevision
    || !matchesOptionalAddonPayload(updated, input)
  ) {
    throw new ApiError('Phản hồi cập nhật gói bảo hiểm tùy chọn chưa khớp dữ liệu đã gửi.', 502, 'INSURANCE_RESPONSE_INVALID')
  }
  return updated
}

export async function retireOptionalInsuranceAddon(
  cruiseId: string,
  selectionId: string,
  expectedRevision: number,
): Promise<OptionalInsuranceAddon> {
  if (!isValidUuid(cruiseId) || !isValidUuid(selectionId)) {
    throw new ApiError('Mã chuyến hoặc mã gói bảo hiểm không hợp lệ.', 400, 'INVALID_ID')
  }
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision <= 0) {
    throw new ApiError('Phiên bản gói bảo hiểm không hợp lệ.', 400, 'INVALID_REVISION')
  }
  const raw = await apiRequest<unknown>(`${basePath(cruiseId)}/optional-addons/${encodeURIComponent(selectionId)}/retire`, {
    method: 'POST',
    body: { expectedRevision },
  })
  const retired = decodeOptionalAddon(raw)
  if (retired.cruiseId !== cruiseId || retired.selectionId !== selectionId || retired.status !== 'SUPERSEDED' || retired.revision !== expectedRevision) {
    throw new ApiError('Phản hồi ngừng bán gói bảo hiểm tùy chọn chưa xác nhận trạng thái mới.', 502, 'INSURANCE_RESPONSE_INVALID')
  }
  return retired
}

export async function getInsurancePlanOptions(cruiseId: string, supplierId: string, coverageKind: InsurancePlanPurpose, riskLevel: InsuranceRiskLevel, signal?: AbortSignal): Promise<InsurancePlanOption[]> {
  if (!isValidUuid(cruiseId) || !isValidUuid(supplierId) || !isValidRiskLevel(riskLevel) || !['BASELINE', 'OPTIONAL_ADDON'].includes(coverageKind)) throw new ApiError('Bối cảnh chọn gói bảo hiểm không hợp lệ.', 422, 'INSURANCE_PLAN_FILTER_INVALID')
  const params = new URLSearchParams({ supplierId, coverageKind, riskLevel })
  const raw = await apiRequest<unknown>(`${basePath(cruiseId)}/plan-options?${params}`, { signal })
  return decodeInsurancePlanOptions(raw, { supplierId, coverageKind, riskLevel })
}
