import { ApiError, apiRequest } from '@/shared/api'
import type { Decimal } from './crm-v3-api'

export type BundleComponentKind = 'SERVICE' | 'ACTIVITY'
export type BundleVoucherType = 'NONE' | 'PERCENT' | 'FIXED'
export type BundleStatus = 'ACTIVE' | 'INACTIVE' | 'ARCHIVED'

export const BUNDLE_COMPONENT_KIND_LABELS: Record<BundleComponentKind, string> = {
  SERVICE: 'Dịch vụ trên tàu',
  ACTIVITY: 'Hoạt động trên tàu',
}

export const BUNDLE_VOUCHER_TYPE_LABELS: Record<BundleVoucherType, string> = {
  NONE: 'Không áp dụng ưu đãi',
  FIXED: 'Giảm số tiền cố định (VND)',
  PERCENT: 'Giảm theo phần trăm (%)',
}

export const BUNDLE_STATUS_LABELS: Record<BundleStatus, string> = {
  INACTIVE: 'Nháp / Chưa kích hoạt',
  ACTIVE: 'Đang mở bán',
  ARCHIVED: 'Đã lưu trữ',
}

export type BundleComponent = {
  componentKey: string
  kind: BundleComponentKind
  resourceId: string
  occurrenceId: string | null
  resourceName: string
  quantityLimit: number
  unitCode: string | null
  unitPrice: Decimal | null
  currency: string | null
  lineGrossAmount: Decimal | null
}

export type ServiceBundle = {
  packageId: string
  cruiseId: string
  packageCode: string
  packageName: string
  description: string | null
  status: BundleStatus
  commercialRevision: number
  currency: string
  grossPrice: Decimal | null
  netPrice: Decimal | null
  discountAmount: Decimal | null
  voucherType: BundleVoucherType
  voucherValue: Decimal | null
  voucherCode: string | null
  voucherMaxDiscount: Decimal | null
  voucherValidFrom: string | null
  voucherValidTo: string | null
  maxSaleQuantity: number
  soldOrHeldCount: number
  quotaRemaining: number
  startDate: string | null
  endDate: string | null
  components: BundleComponent[]
  canEdit: boolean
  canActivate: boolean
  canArchive: boolean
}

export type ServiceBundleComponentInput = {
  kind: BundleComponentKind
  resourceId: string
  occurrenceId?: string | null
  quantityLimit: number
  unitCode?: string | null
}

export type ServiceBundleInput = {
  packageCode: string
  packageName: string
  description?: string | null
  maxSaleQuantity: number
  startDate?: string | null
  endDate?: string | null
  status: BundleStatus
  voucherType: BundleVoucherType
  voucherValue?: string | null
  voucherCode?: string | null
  voucherMaxDiscount?: string | null
  voucherValidFrom?: string | null
  voucherValidTo?: string | null
  expectedRevision?: number | null
  components: ServiceBundleComponentInput[]
}

const basePath = (cruiseId: string) =>
  `/cruise-plans/${encodeURIComponent(cruiseId)}/service-packages`

const isRecord = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === 'object' && !Array.isArray(v)

const VALID_KINDS = new Set<BundleComponentKind>(['SERVICE', 'ACTIVITY'])
const VALID_VOUCHERS = new Set<BundleVoucherType>(['NONE', 'PERCENT', 'FIXED'])
const VALID_STATUSES = new Set<BundleStatus>(['ACTIVE', 'INACTIVE', 'ARCHIVED'])

function decodeComponent(raw: unknown): BundleComponent {
  if (!isRecord(raw) || typeof raw.componentKey !== 'string' || typeof raw.resourceId !== 'string') {
    throw new ApiError('Thành phần gói dịch vụ trả về không hợp lệ.', 502)
  }
  const kind = raw.kind as BundleComponentKind
  if (!VALID_KINDS.has(kind)) {
    throw new ApiError(`Loại thành phần gói dịch vụ không được hỗ trợ: ${String(raw.kind)}`, 502)
  }
  return {
    componentKey: raw.componentKey,
    kind,
    resourceId: raw.resourceId,
    occurrenceId: typeof raw.occurrenceId === 'string' ? raw.occurrenceId : null,
    resourceName: typeof raw.resourceName === 'string' ? raw.resourceName : '',
    quantityLimit: typeof raw.quantityLimit === 'number' ? raw.quantityLimit : 0,
    unitCode: typeof raw.unitCode === 'string' ? raw.unitCode : null,
    unitPrice: (raw.unitPrice as Decimal | null) ?? null,
    currency: typeof raw.currency === 'string' ? raw.currency : null,
    lineGrossAmount: (raw.lineGrossAmount as Decimal | null) ?? null,
  }
}

function decodeBundle(raw: unknown): ServiceBundle {
  if (
    !isRecord(raw)
    || typeof raw.packageId !== 'string'
    || typeof raw.cruiseId !== 'string'
    || typeof raw.packageCode !== 'string'
    || typeof raw.packageName !== 'string'
    || !Array.isArray(raw.components)
  ) {
    throw new ApiError('Chưa xác minh được dữ liệu gói dịch vụ của chuyến.', 502)
  }
  const status = raw.status as BundleStatus
  if (!VALID_STATUSES.has(status)) {
    throw new ApiError(`Trạng thái gói dịch vụ không hợp lệ: ${String(raw.status)}`, 502)
  }
  const voucherType = (raw.voucherType ?? 'NONE') as BundleVoucherType
  if (!VALID_VOUCHERS.has(voucherType)) {
    throw new ApiError(`Loại ưu đãi gói dịch vụ không hợp lệ: ${String(raw.voucherType)}`, 502)
  }
  return {
    packageId: raw.packageId,
    cruiseId: raw.cruiseId,
    packageCode: raw.packageCode,
    packageName: raw.packageName,
    description: typeof raw.description === 'string' ? raw.description : null,
    status,
    commercialRevision: typeof raw.commercialRevision === 'number' ? raw.commercialRevision : 0,
    currency: typeof raw.currency === 'string' ? raw.currency : 'VND',
    grossPrice: (raw.grossPrice as Decimal | null) ?? null,
    netPrice: (raw.netPrice as Decimal | null) ?? null,
    discountAmount: (raw.discountAmount as Decimal | null) ?? null,
    voucherType,
    voucherValue: (raw.voucherValue as Decimal | null) ?? null,
    voucherCode: typeof raw.voucherCode === 'string' ? raw.voucherCode : null,
    voucherMaxDiscount: (raw.voucherMaxDiscount as Decimal | null) ?? null,
    voucherValidFrom: typeof raw.voucherValidFrom === 'string' ? raw.voucherValidFrom : null,
    voucherValidTo: typeof raw.voucherValidTo === 'string' ? raw.voucherValidTo : null,
    maxSaleQuantity: typeof raw.maxSaleQuantity === 'number' ? raw.maxSaleQuantity : 0,
    soldOrHeldCount: typeof raw.soldOrHeldCount === 'number' ? raw.soldOrHeldCount : 0,
    quotaRemaining: typeof raw.quotaRemaining === 'number' ? raw.quotaRemaining : 0,
    startDate: typeof raw.startDate === 'string' ? raw.startDate : null,
    endDate: typeof raw.endDate === 'string' ? raw.endDate : null,
    components: raw.components.map(decodeComponent),
    canEdit: raw.canEdit === true,
    canActivate: raw.canActivate === true,
    canArchive: raw.canArchive === true,
  }
}

export const cruiseServiceBundleApi = {
  async list(cruiseId: string, signal?: AbortSignal): Promise<ServiceBundle[]> {
    const raw = await apiRequest<unknown>(basePath(cruiseId), { signal })
    if (!Array.isArray(raw)) throw new ApiError('Danh sách gói dịch vụ không hợp lệ.', 502)
    return raw.map(decodeBundle)
  },

  async get(cruiseId: string, packageId: string, signal?: AbortSignal): Promise<ServiceBundle> {
    return decodeBundle(await apiRequest<unknown>(`${basePath(cruiseId)}/${encodeURIComponent(packageId)}`, { signal }))
  },

  async create(cruiseId: string, body: ServiceBundleInput): Promise<ServiceBundle> {
    return decodeBundle(await apiRequest<unknown>(basePath(cruiseId), { method: 'POST', body }))
  },

  async update(cruiseId: string, packageId: string, body: ServiceBundleInput): Promise<ServiceBundle> {
    return decodeBundle(
      await apiRequest<unknown>(`${basePath(cruiseId)}/${encodeURIComponent(packageId)}`, {
        method: 'PUT',
        body,
      }),
    )
  },

  async activate(cruiseId: string, packageId: string, expectedRevision: number): Promise<ServiceBundle> {
    return decodeBundle(
      await apiRequest<unknown>(`${basePath(cruiseId)}/${encodeURIComponent(packageId)}/activate`, {
        method: 'POST',
        body: { expectedRevision },
      }),
    )
  },

  async archive(cruiseId: string, packageId: string, expectedRevision: number): Promise<ServiceBundle> {
    return decodeBundle(
      await apiRequest<unknown>(`${basePath(cruiseId)}/${encodeURIComponent(packageId)}/archive`, {
        method: 'POST',
        body: { expectedRevision },
      }),
    )
  },
}
