import { ApiError, apiRequest } from '@/shared/api'

export type BundleComponentKind = 'SERVICE' | 'ACTIVITY'
export type BundleVoucherType = 'NONE' | 'PERCENT' | 'FIXED'
export type BundleStatus = 'ACTIVE' | 'INACTIVE' | 'ARCHIVED'

export type BundleComponentInput = {
  kind: BundleComponentKind
  resourceId: string
  occurrenceId: string | null
  quantityLimit: number
  unitCode?: string | null
}

export type BundleInput = {
  packageCode: string
  packageName: string
  description: string | null
  maxSaleQuantity: number
  startDate: string | null
  endDate: string | null
  status: BundleStatus
  voucherType: BundleVoucherType
  voucherValue: string | number | null
  voucherCode: string | null
  voucherMaxDiscount: string | number | null
  voucherValidFrom: string | null
  voucherValidTo: string | null
  expectedRevision?: number | null
  components: BundleComponentInput[]
}

export type BundleComponentView = {
  componentKey: string
  kind: BundleComponentKind
  resourceId: string
  occurrenceId: string | null
  resourceName: string
  quantityLimit: number
  unitCode: string
  unitPrice: string | number
  currency: string
  lineGrossAmount: string | number
}

export type BundleView = {
  packageId: string
  cruiseId: string
  packageCode: string
  packageName: string
  description: string | null
  status: BundleStatus
  commercialRevision: number
  currency: string
  grossPrice: string | number
  voucherType: BundleVoucherType
  voucherValue: string | number
  voucherCode: string | null
  voucherMaxDiscount: string | number | null
  voucherValidFrom: string | null
  voucherValidTo: string | null
  discountAmount: string | number
  netPrice: string | number
  maxSaleQuantity: number
  soldOrHeldCount: number
  quotaRemaining: number
  startDate: string | null
  endDate: string | null
  components: BundleComponentView[]
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v)
const isNonEmptyString = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0
const isNullableString = (v: unknown): v is string | null => v === null || typeof v === 'string'
const isNonNegativeDecimal = (v: unknown): v is string | number =>
  (typeof v === 'number' && Number.isFinite(v) && v >= 0)
  || (typeof v === 'string' && /^\d+(?:\.\d+)?$/.test(v.trim()))
const isNullableNonNegativeDecimal = (v: unknown): v is string | number | null =>
  v === null || isNonNegativeDecimal(v)
const isNonNegativeInt = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
const isPositiveInt = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 1

const BUNDLE_STATUSES = new Set<string>(['ACTIVE', 'INACTIVE', 'ARCHIVED'])
const VOUCHER_TYPES = new Set<string>(['NONE', 'PERCENT', 'FIXED'])
const COMPONENT_KINDS = new Set<string>(['SERVICE', 'ACTIVITY'])

function decodeComponent(value: unknown): BundleComponentView {
  if (!isRecord(value)) {
    throw new ApiError('Dữ liệu thành phần gói dịch vụ không đúng định dạng.', 502)
  }
  if (
    !isNonEmptyString(value.componentKey)
    || !isNonEmptyString(value.kind) || !COMPONENT_KINDS.has(value.kind)
    || !isNonEmptyString(value.resourceId)
    || !isNullableString(value.occurrenceId)
    || !isNonEmptyString(value.resourceName)
    || !isPositiveInt(value.quantityLimit)
    || !isNonEmptyString(value.unitCode)
    || !isNonNegativeDecimal(value.unitPrice)
    || !isNonEmptyString(value.currency)
    || !isNonNegativeDecimal(value.lineGrossAmount)
  ) {
    throw new ApiError('Dữ liệu thành phần gói dịch vụ từ máy chủ không hợp lệ.', 502)
  }
  return {
    componentKey: value.componentKey,
    kind: value.kind as BundleComponentKind,
    resourceId: value.resourceId,
    occurrenceId: value.occurrenceId,
    resourceName: value.resourceName,
    quantityLimit: value.quantityLimit,
    unitCode: value.unitCode,
    unitPrice: value.unitPrice,
    currency: value.currency,
    lineGrossAmount: value.lineGrossAmount,
  }
}

export function decodeBundleView(value: unknown, expectedCruiseId?: string, expectedPackageId?: string): BundleView {
  if (!isRecord(value)) {
    throw new ApiError('Dữ liệu gói dịch vụ từ máy chủ không đúng định dạng.', 502)
  }
  if (
    !isNonEmptyString(value.packageId)
    || (expectedPackageId && value.packageId !== expectedPackageId)
    || !isNonEmptyString(value.cruiseId)
    || (expectedCruiseId && value.cruiseId !== expectedCruiseId)
    || !isNonEmptyString(value.packageCode)
    || !isNonEmptyString(value.packageName)
    || !isNullableString(value.description)
    || !isNonEmptyString(value.status) || !BUNDLE_STATUSES.has(value.status)
    || !isPositiveInt(value.commercialRevision)
    || !isNonEmptyString(value.currency)
    || !isNonNegativeDecimal(value.grossPrice)
    || !isNonEmptyString(value.voucherType) || !VOUCHER_TYPES.has(value.voucherType)
    || !isNonNegativeDecimal(value.voucherValue)
    || !isNullableString(value.voucherCode)
    || !isNullableNonNegativeDecimal(value.voucherMaxDiscount)
    || !isNullableString(value.voucherValidFrom)
    || !isNullableString(value.voucherValidTo)
    || !isNonNegativeDecimal(value.discountAmount)
    || !isNonNegativeDecimal(value.netPrice)
    || !isPositiveInt(value.maxSaleQuantity)
    || !isNonNegativeInt(value.soldOrHeldCount)
    || !isNonNegativeInt(value.quotaRemaining)
    || !isNullableString(value.startDate)
    || !isNullableString(value.endDate)
    || !Array.isArray(value.components)
  ) {
    throw new ApiError('Dữ liệu gói dịch vụ từ máy chủ không hợp lệ hoặc không khớp chuyến.', 502)
  }
  return {
    packageId: value.packageId,
    cruiseId: value.cruiseId,
    packageCode: value.packageCode,
    packageName: value.packageName,
    description: value.description,
    status: value.status as BundleStatus,
    commercialRevision: value.commercialRevision,
    currency: value.currency,
    grossPrice: value.grossPrice,
    voucherType: value.voucherType as BundleVoucherType,
    voucherValue: value.voucherValue,
    voucherCode: value.voucherCode,
    voucherMaxDiscount: value.voucherMaxDiscount,
    voucherValidFrom: value.voucherValidFrom,
    voucherValidTo: value.voucherValidTo,
    discountAmount: value.discountAmount,
    netPrice: value.netPrice,
    maxSaleQuantity: value.maxSaleQuantity,
    soldOrHeldCount: value.soldOrHeldCount,
    quotaRemaining: value.quotaRemaining,
    startDate: value.startDate,
    endDate: value.endDate,
    components: value.components.map(decodeComponent),
  }
}

export function decodeBundleList(value: unknown, expectedCruiseId?: string): BundleView[] {
  if (!Array.isArray(value)) {
    throw new ApiError('Danh sách gói dịch vụ từ máy chủ không đúng định dạng.', 502)
  }
  return value.map(item => decodeBundleView(item, expectedCruiseId))
}

const basePath = (cruiseId: string) => `/cruise-plans/${encodeURIComponent(cruiseId)}/service-packages`

export const serviceBundleApi = {
  async list(cruiseId: string, signal?: AbortSignal): Promise<BundleView[]> {
    return decodeBundleList(await apiRequest<unknown>(basePath(cruiseId), { signal }), cruiseId)
  },
  async get(cruiseId: string, packageId: string, signal?: AbortSignal): Promise<BundleView> {
    return decodeBundleView(
      await apiRequest<unknown>(`${basePath(cruiseId)}/${encodeURIComponent(packageId)}`, { signal }),
      cruiseId,
      packageId,
    )
  },
  async create(cruiseId: string, input: BundleInput): Promise<BundleView> {
    const saved = decodeBundleView(
      await apiRequest<unknown>(basePath(cruiseId), { method: 'POST', body: input }),
      cruiseId,
    )
    if (saved.commercialRevision < 1) {
      throw new ApiError('Chưa xác minh được phiên bản thương mại sau khi tạo gói.', 502)
    }
    return saved
  },
  async update(cruiseId: string, packageId: string, input: BundleInput): Promise<BundleView> {
    const saved = decodeBundleView(
      await apiRequest<unknown>(`${basePath(cruiseId)}/${encodeURIComponent(packageId)}`, { method: 'PUT', body: input }),
      cruiseId,
      packageId,
    )
    if (input.expectedRevision != null && saved.commercialRevision !== input.expectedRevision + 1) {
      throw new ApiError('Chưa xác minh được phiên bản thương mại mới sau khi cập nhật gói.', 502)
    }
    return saved
  },
  async listAvailablePublic(cruiseId: string, signal?: AbortSignal): Promise<BundleView[]> {
    return decodeBundleList(
      await apiRequest<unknown>(`/cruise/${encodeURIComponent(cruiseId)}/service-packages/available`, { signal }),
      cruiseId,
    )
  },
}
