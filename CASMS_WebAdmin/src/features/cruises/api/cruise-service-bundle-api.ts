import { ApiError, apiRequest } from '@/shared/api'
import type { Decimal } from './crm-v3-api'

export type BundleComponentKind = 'SERVICE' | 'ONBOARD_ACTIVITY'
export type BundleVoucherType = 'FIXED_AMOUNT' | 'PERCENTAGE' | string

export type BundleComponent = {
  componentKey: string
  kind: BundleComponentKind | string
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
  status: string
  commercialRevision: number
  currency: string
  grossPrice: Decimal | null
  netPrice?: Decimal | null
  discountAmount?: Decimal | null
  voucherType: BundleVoucherType | null
  voucherValue: Decimal | null
  voucherCode: string | null
  voucherMaxDiscount: Decimal | null
  voucherValidFrom: string | null
  voucherValidTo: string | null
  maxSaleQuantity: number | null
  startDate: string | null
  endDate: string | null
  components: BundleComponent[]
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
  maxSaleQuantity?: number | null
  startDate?: string | null
  endDate?: string | null
  status?: string | null
  voucherType?: BundleVoucherType | null
  voucherValue?: string | number | null
  voucherCode?: string | null
  voucherMaxDiscount?: string | number | null
  voucherValidFrom?: string | null
  voucherValidTo?: string | null
  expectedRevision?: number | null
  components: ServiceBundleComponentInput[]
}

const basePath = (cruiseId: string) =>
  `/cruise-plans/${encodeURIComponent(cruiseId)}/service-packages`

const isRecord = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === 'object' && !Array.isArray(v)

function decodeBundle(raw: unknown): ServiceBundle {
  if (!isRecord(raw) || typeof raw.packageId !== 'string' || typeof raw.packageName !== 'string' || !Array.isArray(raw.components)) {
    throw new ApiError('Chưa xác minh được dữ liệu gói dịch vụ của chuyến.', 502)
  }
  return raw as ServiceBundle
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
}
