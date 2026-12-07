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
  SERVICE_PACKAGE_STALE_REVISION: 'Gói dịch vụ đã được cập nhật ở phiên bản mới hơn. Đối chiếu dữ liệu hiện hành trước khi lưu lại.',
  PROGRAM_PRICE_NOT_APPROVED: 'Thành phần trong gói chưa có giá bán chính thức được OPS duyệt. Chỉ mở bán (ACTIVE) sau khi có giá đã duyệt.',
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
  key: string
  kind: BundleComponentKind
  resourceId: string
  occurrenceId: string
  label: string
  quantityLimit: string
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
      key: `${c.kind}:${c.occurrenceId ?? c.resourceId}`,
      kind: c.kind,
      resourceId: c.resourceId,
      occurrenceId: c.occurrenceId ?? c.resourceId,
      label: c.resourceName,
      quantityLimit: String(c.quantityLimit),
      unitCode: c.unitCode,
    })),
  }
}

export function validateBundleDraft(
  draft: BundleDraft,
  existing?: Pick<BundleView, 'soldOrHeldCount'> | null,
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
      const k = `${comp.kind}:${comp.occurrenceId || comp.resourceId}`
      if (seen.has(k)) {
        errors.components = 'Không chọn trùng cùng một dịch vụ hoặc hoạt động trong gói.'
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

  return errors
}

export function buildBundleInput(draft: BundleDraft, expectedRevision?: number | null): BundleInput {
  const components: BundleComponentInput[] = draft.components.map(comp => ({
    kind: comp.kind,
    resourceId: comp.resourceId,
    occurrenceId: comp.occurrenceId || comp.resourceId,
    quantityLimit: Number(comp.quantityLimit.trim()),
    unitCode: comp.unitCode.trim() || (comp.kind === 'ACTIVITY' ? 'PERSON' : null),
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
