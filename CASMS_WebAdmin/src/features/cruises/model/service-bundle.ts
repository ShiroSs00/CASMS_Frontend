import type {
  BundleComponentInput,
  BundleComponentKind,
  BundleInput,
  BundleStatus,
  BundleView,
  BundleVoucherType,
} from '../api/service-bundle-api'
import { compareDecimal, decimalText, formatMoney, readDecimalInput, readNonNegativeIntegerInput } from './crm-v3-economics'

export const bundleStatusLabels: Record<BundleStatus, string> = {
  ACTIVE: 'Đang mở bán',
  INACTIVE: 'Nháp / Tạm ngừng',
  ARCHIVED: 'Đã lưu trữ',
}

export const bundleStatusTones: Record<BundleStatus, 'success' | 'neutral' | 'warning'> = {
  ACTIVE: 'success',
  INACTIVE: 'warning',
  ARCHIVED: 'neutral',
}

export const voucherTypeLabels: Record<BundleVoucherType, string> = {
  NONE: 'Không áp dụng ưu đãi',
  PERCENT: 'Giảm theo phần trăm (%)',
  FIXED: 'Giảm số tiền cố định (VND)',
}

export const bundleErrorMessages: Readonly<Record<string, string>> = {
  SERVICE_PACKAGE_STALE_REVISION: 'Gói dịch vụ đã được cập nhật ở phiên bản mới hơn. Đối chiếu thay đổi trên máy chủ trước khi lưu lại.',
  PROGRAM_PRICE_NOT_APPROVED: 'Thành phần trong gói chưa có giá bán chính thức được Điều hành duyệt. Chỉ mở bán sau khi có giá đã duyệt.',
  SERVICE_PACKAGE_CAPACITY_EXCEEDED: 'Tổng hạn mức bán gói vượt quá sức chứa chia sẻ của dịch vụ hoặc hoạt động trên chuyến.',
  SERVICE_PACKAGE_QUOTA_INVALID: 'Hạn mức bán gói phải là số nguyên dương.',
  SERVICE_PACKAGE_QUOTA_EXHAUSTED: 'Gói dịch vụ đã hết hạn mức mở bán.',
  PACKAGE_VOUCHER_INVALID: 'Cấu hình ưu đãi / voucher không hợp lệ (kiểm tra loại ưu đãi, giá trị, giới hạn giảm tối đa và thời gian hiệu lực).',
  V3_PROGRAM_PRICE_REQUIRED: 'Thành phần dịch vụ hoặc hoạt động trong gói chưa có giá bán hợp lệ.',
  SERVICE_PACKAGE_PROGRAM_MISSING: 'Thành phần được chọn không còn nằm trong chương trình hợp lệ của chuyến.',
  SERVICE_PACKAGE_COMPONENT_INVALID: 'Thành phần gói dịch vụ không hợp lệ (chỉ hỗ trợ dịch vụ trên tàu và hoạt động trên tàu).',
  SERVICE_PACKAGE_CODE_REQUIRED: 'Mã gói dịch vụ là bắt buộc.',
  SERVICE_PACKAGE_NAME_REQUIRED: 'Tên gói dịch vụ là bắt buộc.',
}

export type BundleComponentDraft = {
  /** Persistence identity: SERVICE:${serviceId} or ACTIVITY:${activityId} */
  key: string
  kind: BundleComponentKind
  resourceId: string
  occurrenceId: string
  label: string
  quantityLimit: string
  /** Canonical unitCode from server, or empty string (serialized as null so BE resolves canonical unit_code). */
  unitCode: string
}

export type BundleDraft = {
  packageCode: string
  packageName: string
  description: string
  maxSaleQuantity: string
  startDate: string
  endDate: string
  status: BundleStatus
  voucherType: BundleVoucherType
  voucherValue: string
  voucherCode: string
  voucherMaxDiscount: string
  voucherValidFrom: string
  voucherValidTo: string
  components: BundleComponentDraft[]
}

/** Persistence uniqueness key: SERVICE deduplicates by serviceId; ACTIVITY deduplicates by occurrence/activityId. */
export function bundleComponentIdentityKey(kind: BundleComponentKind, resourceId: string, occurrenceId: string | null): string {
  return kind === 'SERVICE' ? `SERVICE:${resourceId}` : `ACTIVITY:${occurrenceId || resourceId}`
}

export function emptyBundleDraft(): BundleDraft {
  return {
    packageCode: '',
    packageName: '',
    description: '',
    maxSaleQuantity: '20',
    startDate: '',
    endDate: '',
    status: 'INACTIVE',
    voucherType: 'NONE',
    voucherValue: '',
    voucherCode: '',
    voucherMaxDiscount: '',
    voucherValidFrom: '',
    voucherValidTo: '',
    components: [],
  }
}

function isoToLocalInput(iso: string | null): string {
  if (!iso) return ''
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return ''
  return new Date(ts).toISOString().slice(0, 16)
}

function localInputToIso(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const ts = Date.parse(trimmed.endsWith('Z') ? trimmed : `${trimmed}:00Z`)
  return Number.isFinite(ts) ? new Date(ts).toISOString() : null
}

export function bundleToDraft(bundle: BundleView): BundleDraft {
  return {
    packageCode: bundle.packageCode,
    packageName: bundle.packageName,
    description: bundle.description ?? '',
    maxSaleQuantity: String(bundle.maxSaleQuantity),
    startDate: bundle.startDate ?? '',
    endDate: bundle.endDate ?? '',
    status: bundle.status,
    voucherType: bundle.voucherType,
    voucherValue: bundle.voucherType === 'NONE' ? '' : decimalText(bundle.voucherValue),
    voucherCode: bundle.voucherCode ?? '',
    voucherMaxDiscount: decimalText(bundle.voucherMaxDiscount),
    voucherValidFrom: isoToLocalInput(bundle.voucherValidFrom),
    voucherValidTo: isoToLocalInput(bundle.voucherValidTo),
    components: bundle.components.map(c => ({
      key: bundleComponentIdentityKey(c.kind, c.resourceId, c.occurrenceId),
      kind: c.kind,
      resourceId: c.resourceId,
      occurrenceId: c.occurrenceId ?? c.resourceId,
      label: c.resourceName,
      quantityLimit: String(c.quantityLimit),
      unitCode: c.unitCode,
    })),
  }
}

export type BundleWriteEligibility = {
  canWrite: boolean
  mode: 'PREPARATION' | 'POST_APPROVAL' | 'READ_ONLY'
  reason: string | null
}

/**
 * Separates Service Bundle commercial write eligibility from ASM program preparation editability.
 * Backend POST/PUT /cruise-plans/{cruiseId}/service-packages requires ACTIVITY_SERVICE_MANAGER role;
 * ACTIVE status requires OPS-approved component prices (which only exist after ASM handoff + OPS approval).
 */
export function resolveBundleWriteEligibility(params: {
  roles: readonly string[]
  cruiseStatus: string
  asmTaskStatus: string | null
  asmTaskCanRespond: boolean
  taskFresh: boolean
}): BundleWriteEligibility {
  const isAsm = params.roles.includes('ACTIVITY_SERVICE_MANAGER')
  if (!isAsm) {
    return { canWrite: false, mode: 'READ_ONLY', reason: 'Chỉ Quản lý hoạt động và dịch vụ mới có quyền cấu hình gói dịch vụ.' }
  }
  if (params.cruiseStatus === 'COMPLETED' || params.cruiseStatus === 'CANCELLED') {
    return { canWrite: false, mode: 'READ_ONLY', reason: 'Chuyến khởi hành đã kết thúc hoặc đã hủy.' }
  }
  if (!params.taskFresh) {
    return { canWrite: false, mode: 'READ_ONLY', reason: 'Đang đối chiếu trạng thái phân công chuyến.' }
  }
  if (params.cruiseStatus === 'DRAFT' && params.asmTaskStatus === 'IN_PROGRESS' && params.asmTaskCanRespond) {
    return { canWrite: true, mode: 'PREPARATION', reason: null }
  }
  // Post-handoff / post-approval activation path: ASM who handled/owns this cruise can activate or manage bundles once OPS approves prices.
  if (params.asmTaskStatus === 'COMPLETED' || ['PUBLISHED', 'SCHEDULED'].includes(params.cruiseStatus)) {
    return { canWrite: true, mode: 'POST_APPROVAL', reason: null }
  }
  return { canWrite: false, mode: 'READ_ONLY', reason: 'Cần tiếp nhận yêu cầu chuẩn bị chuyến trước khi cấu hình gói dịch vụ.' }
}

function normalizedComponentSignature(components: readonly { kind: BundleComponentKind; resourceId: string; occurrenceId: string | null; quantityLimit: number }[]): string {
  return [...components]
    .map(c => `${bundleComponentIdentityKey(c.kind, c.resourceId, c.occurrenceId)}:${c.occurrenceId ?? c.resourceId}:${c.quantityLimit}`)
    .sort()
    .join('|')
}

export function validateBundleDraft(
  draft: BundleDraft,
  existing?: BundleView | null,
): Record<string, string> {
  const errors: Record<string, string> = {}
  if (!existing && !draft.packageCode.trim()) {
    errors.packageCode = 'Nhập mã gói dịch vụ.'
  } else if (draft.packageCode.trim().length > 50) {
    errors.packageCode = 'Mã gói tối đa 50 ký tự.'
  }
  if (!draft.packageName.trim()) {
    errors.packageName = 'Nhập tên gói dịch vụ.'
  } else if (draft.packageName.trim().length > 200) {
    errors.packageName = 'Tên gói tối đa 200 ký tự.'
  }

  const maxQty = readNonNegativeIntegerInput(draft.maxSaleQuantity)
  if (maxQty === 'INVALID' || maxQty == null || maxQty < 1) {
    errors.maxSaleQuantity = 'Nhập hạn mức bán nguyên dương (từ 1 trở lên).'
  } else if (existing && maxQty < existing.soldOrHeldCount) {
    errors.maxSaleQuantity = `Hạn mức bán (${maxQty}) không được thấp hơn số gói đã bán hoặc đang giữ chỗ (${existing.soldOrHeldCount}).`
  }

  if (draft.startDate && draft.endDate && draft.endDate < draft.startDate) {
    errors.endDate = 'Ngày kết thúc bán phải từ ngày bắt đầu trở đi.'
  }

  if (draft.components.length === 0) {
    errors.components = 'Chọn ít nhất 1 dịch vụ hoặc hoạt động trên tàu cho gói.'
  } else {
    const seen = new Set<string>()
    for (const comp of draft.components) {
      const k = bundleComponentIdentityKey(comp.kind, comp.resourceId, comp.occurrenceId)
      if (seen.has(k)) {
        errors.components = comp.kind === 'SERVICE'
          ? 'Không thể chọn trùng cùng một dịch vụ (kể cả khác khung giờ) trong cùng một gói.'
          : 'Không thể chọn trùng cùng một hoạt động trong gói.'
        break
      }
      seen.add(k)
      const q = readNonNegativeIntegerInput(comp.quantityLimit)
      if (q === 'INVALID' || q == null || q < 1) {
        errors.components = `Số lượt quyền lợi của "${comp.label}" phải là số nguyên dương.`
        break
      }
    }
  }

  if (draft.voucherType === 'PERCENT') {
    const val = readDecimalInput(draft.voucherValue, 3, 2)
    if (!val || compareDecimal(val, '0') !== 1 || compareDecimal(val, '100') === 1) {
      errors.voucherValue = 'Nhập tỷ lệ giảm lớn hơn 0 và tối đa 100%.'
    }
  } else if (draft.voucherType === 'FIXED') {
    const val = readDecimalInput(draft.voucherValue, 15, 0)
    if (!val || compareDecimal(val, '0') !== 1) {
      errors.voucherValue = 'Nhập số tiền giảm cố định lớn hơn 0 VND.'
    }
  }

  if (draft.voucherType !== 'NONE' && draft.voucherMaxDiscount.trim()) {
    const maxDisc = readDecimalInput(draft.voucherMaxDiscount, 15, 0)
    if (!maxDisc || compareDecimal(maxDisc, '0') === -1) {
      errors.voucherMaxDiscount = 'Giới hạn giảm tối đa phải là số nguyên không âm.'
    }
  }

  if (draft.voucherType !== 'NONE' && draft.voucherValidFrom.trim() && draft.voucherValidTo.trim()) {
    const fromIso = localInputToIso(draft.voucherValidFrom)
    const toIso = localInputToIso(draft.voucherValidTo)
    if (!fromIso || !toIso || Date.parse(toIso) <= Date.parse(fromIso)) {
      errors.voucherValidTo = 'Thời điểm hết hiệu lực ưu đãi phải sau thời điểm bắt đầu.'
    }
  }

  // R1-02: Conservative customer-rights protection when soldOrHeldCount > 0.
  // Backend captureConfirmedBundles reloads current components when draft holds confirm;
  // block destructive component/quantity and commercial-term mutations until snapshot isolation is guaranteed.
  if (existing && existing.soldOrHeldCount > 0) {
    const existingSig = normalizedComponentSignature(existing.components)
    const draftSig = normalizedComponentSignature(
      draft.components.map(c => ({
        kind: c.kind,
        resourceId: c.resourceId,
        occurrenceId: c.occurrenceId || c.resourceId,
        quantityLimit: Number(c.quantityLimit) || 0,
      })),
    )
    if (draftSig !== existingSig) {
      errors.components = `Gói đang có ${existing.soldOrHeldCount} lượt đã bán hoặc giữ chỗ. Không được thay đổi thành phần hoặc số lượt quyền lợi.`
    }
    const existingDraft = bundleToDraft(existing)
    if (
      draft.voucherType !== existingDraft.voucherType
      || draft.voucherValue.trim() !== existingDraft.voucherValue.trim()
      || draft.voucherCode.trim().toUpperCase() !== existingDraft.voucherCode.trim().toUpperCase()
      || draft.voucherMaxDiscount.trim() !== existingDraft.voucherMaxDiscount.trim()
      || draft.voucherValidFrom.trim() !== existingDraft.voucherValidFrom.trim()
      || draft.voucherValidTo.trim() !== existingDraft.voucherValidTo.trim()
    ) {
      errors.voucherValue = `Gói đang có ${existing.soldOrHeldCount} lượt đã bán hoặc giữ chỗ. Tạm khóa thay đổi điều kiện ưu đãi để bảo vệ các đơn đang giữ chỗ.`
    }
    if (draft.startDate !== existingDraft.startDate || draft.endDate !== existingDraft.endDate) {
      errors.endDate = `Gói đang có ${existing.soldOrHeldCount} lượt đã bán hoặc giữ chỗ. Tạm khóa thay đổi ngày mở bán.`
    }
  }

  return errors
}

export function buildBundleInput(draft: BundleDraft, expectedRevision?: number | null): BundleInput {
  const components: BundleComponentInput[] = draft.components.map(comp => ({
    kind: comp.kind,
    resourceId: comp.resourceId,
    occurrenceId: comp.occurrenceId || comp.resourceId,
    quantityLimit: Number(comp.quantityLimit.trim()),
    // Never invent unitCode (e.g., never hardcode 'SESSION'); send null so BE resolves canonical Service.unit_code.
    unitCode: comp.unitCode.trim() ? comp.unitCode.trim() : null,
  }))

  const isVoucher = draft.voucherType !== 'NONE'
  return {
    packageCode: draft.packageCode.trim().toUpperCase(),
    packageName: draft.packageName.trim(),
    description: draft.description.trim() || null,
    maxSaleQuantity: Number(draft.maxSaleQuantity.trim()),
    startDate: draft.startDate.trim() || null,
    endDate: draft.endDate.trim() || null,
    status: draft.status,
    voucherType: draft.voucherType,
    voucherValue: isVoucher ? draft.voucherValue.trim().replace(',', '.') : '0',
    voucherCode: isVoucher && draft.voucherCode.trim() ? draft.voucherCode.trim().toUpperCase() : null,
    voucherMaxDiscount: isVoucher && draft.voucherMaxDiscount.trim()
      ? draft.voucherMaxDiscount.trim().replace(',', '.')
      : null,
    voucherValidFrom: isVoucher ? localInputToIso(draft.voucherValidFrom) : null,
    voucherValidTo: isVoucher ? localInputToIso(draft.voucherValidTo) : null,
    ...(expectedRevision != null ? { expectedRevision } : {}),
    components,
  }
}

export function bundleMatchesInput(bundle: BundleView, input: BundleInput): boolean {
  if (bundle.packageCode.toUpperCase() !== input.packageCode.toUpperCase()) return false
  if (bundle.packageName.trim() !== input.packageName.trim()) return false
  if (bundle.status !== input.status) return false
  if (bundle.maxSaleQuantity !== input.maxSaleQuantity) return false
  if (bundle.voucherType !== input.voucherType) return false
  const normCode = (v: string | null) => (v && v.trim() ? v.trim().toUpperCase() : null)
  if (normCode(bundle.voucherCode) !== normCode(input.voucherCode)) return false
  if ((bundle.startDate ?? null) !== (input.startDate ?? null)) return false
  if ((bundle.endDate ?? null) !== (input.endDate ?? null)) return false
  return normalizedComponentSignature(bundle.components) === normalizedComponentSignature(input.components)
}

export type BundleDiffRow = {
  field: string
  yours: string
  server: string
}

export function diffBundleDraftVsServer(draft: BundleDraft, server: BundleView): BundleDiffRow[] {
  const serverDraft = bundleToDraft(server)
  const diffs: BundleDiffRow[] = []
  if (draft.packageName.trim() !== serverDraft.packageName.trim()) {
    diffs.push({ field: 'Tên gói', yours: draft.packageName.trim() || '—', server: serverDraft.packageName.trim() || '—' })
  }
  if (draft.status !== serverDraft.status) {
    diffs.push({ field: 'Trạng thái', yours: bundleStatusLabels[draft.status], server: bundleStatusLabels[serverDraft.status] })
  }
  if (draft.maxSaleQuantity.trim() !== serverDraft.maxSaleQuantity.trim()) {
    diffs.push({ field: 'Hạn mức bán', yours: draft.maxSaleQuantity.trim(), server: serverDraft.maxSaleQuantity.trim() })
  }
  if (draft.startDate !== serverDraft.startDate || draft.endDate !== serverDraft.endDate) {
    diffs.push({
      field: 'Ngày mở bán',
      yours: `${draft.startDate || '—'} → ${draft.endDate || '—'}`,
      server: `${serverDraft.startDate || '—'} → ${serverDraft.endDate || '—'}`,
    })
  }
  const yoursVoucher = `${voucherTypeLabels[draft.voucherType]}${draft.voucherType !== 'NONE' ? ` · ${draft.voucherValue || '0'}${draft.voucherCode.trim() ? ` · Mã ${draft.voucherCode.trim().toUpperCase()}` : ' · Tự động'}` : ''}`
  const serverVoucher = `${voucherTypeLabels[serverDraft.voucherType]}${serverDraft.voucherType !== 'NONE' ? ` · ${serverDraft.voucherValue || '0'}${serverDraft.voucherCode.trim() ? ` · Mã ${serverDraft.voucherCode.trim().toUpperCase()}` : ' · Tự động'}` : ''}`
  if (
    draft.voucherType !== serverDraft.voucherType
    || draft.voucherValue.trim() !== serverDraft.voucherValue.trim()
    || draft.voucherCode.trim().toUpperCase() !== serverDraft.voucherCode.trim().toUpperCase()
    || draft.voucherMaxDiscount.trim() !== serverDraft.voucherMaxDiscount.trim()
    || draft.voucherValidFrom.trim() !== serverDraft.voucherValidFrom.trim()
    || draft.voucherValidTo.trim() !== serverDraft.voucherValidTo.trim()
  ) {
    diffs.push({ field: 'Ưu đãi / Voucher', yours: yoursVoucher, server: serverVoucher })
  }
  const draftSig = normalizedComponentSignature(
    draft.components.map(c => ({ kind: c.kind, resourceId: c.resourceId, occurrenceId: c.occurrenceId || c.resourceId, quantityLimit: Number(c.quantityLimit) || 0 })),
  )
  const serverSig = normalizedComponentSignature(server.components)
  if (draftSig !== serverSig) {
    diffs.push({
      field: 'Thành phần & số lượt',
      yours: draft.components.map(c => `${c.label} (${c.quantityLimit})`).join(', ') || 'Trống',
      server: server.components.map(c => `${c.resourceName} (${c.quantityLimit})`).join(', ') || 'Trống',
    })
  }
  return diffs
}

export function formatBundleVoucherSummary(bundle: BundleView): string {
  if (bundle.voucherType === 'NONE') return 'Không có ưu đãi'
  const mode = bundle.voucherCode ? `Mã nhập tay: ${bundle.voucherCode}` : 'Ưu đãi tự động'
  const value = bundle.voucherType === 'PERCENT'
    ? `Giảm ${decimalText(bundle.voucherValue)}%`
    : `Giảm ${formatMoney(bundle.voucherValue, bundle.currency)}`
  const cap = bundle.voucherMaxDiscount != null
    ? ` (tối đa ${formatMoney(bundle.voucherMaxDiscount, bundle.currency)})`
    : ''
  return `${mode} · ${value}${cap}`
}

export function bundleQuotaSummary(bundle: BundleView) {
  return {
    soldOrHeldCount: bundle.soldOrHeldCount,
    maxSaleQuantity: bundle.maxSaleQuantity,
    quotaRemaining: bundle.quotaRemaining,
    soldOut: bundle.quotaRemaining <= 0,
    hasSoldOrHeldRights: bundle.soldOrHeldCount > 0,
  }
}

export function bundlePriceProvenanceLabel(bundle: Pick<BundleView, 'status'>): string {
  return bundle.status === 'ACTIVE'
    ? 'Giá chính thức (đã duyệt khi mở bán)'
    : 'Giá tạm tính (chưa xác minh duyệt chính thức)'
}

export function plannedRequiredUnits(quantityLimit: number, maxSaleQuantity: number): number {
  return Math.max(0, quantityLimit * maxSaleQuantity)
}
