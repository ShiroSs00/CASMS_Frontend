import type { AggregateMenuRequest } from '../model/supply-catalog'
import { ApiError, apiRequest } from '@/shared/api/client'

export type SupplierMenuItem = {
  menuItemId: string
  menuId: string
  productId: string
  productCode: string
  itemCode: string
  displayName: string
  portionDescription: string
  unitCode: string
  unitCostVnd: number | string
  referenceSalePriceVnd: number | string
  currency: string
  taxCode: string | null
  taxIncluded: boolean
  enabled: boolean
  evidence: string
}

export type SupplierMenu = {
  menuId: string
  supplierId: string
  supplierName: string
  offeringId: string | null
  serviceId: string | null
  activityId: string | null
  activityCode: string | null
  activityName: string | null
  programItems: Array<{ offeringId: string; offeringCode: string; serviceId: string | null; activityId: string | null; fulfillmentMode: string; unitCost: string | number; currency: string; unit: string; sortOrder: number }>
  planningReady: boolean
  operationalReady: boolean
  dataOrigin: string
  operationalBlockers: string[]
  serviceCode: string | null
  serviceName: string | null
  menuCode: string
  menuName: string
  version: number
  status: 'DRAFT' | 'ACTIVE' | 'RETIRED' | string
  effectiveFrom: string
  effectiveTo: string | null
  evidence: string
  createdAt: string | null
  items: SupplierMenuItem[]
}

export type SupplierMenuInput = {
  offeringId?: string | null
  serviceId?: string | null
  activityId?: string | null
  menuCode?: string | null
  menuName: string
  effectiveFrom: string
  effectiveTo?: string | null
  evidence: string
  expectedVersion?: number | null
}

export type SupplierMenuItemInput = {
  productId: string
  itemCode: string
  displayName: string
  portionDescription: string
  unitCode: string
  unitCostVnd: string | number
  referenceSalePriceVnd: string | number
  taxCode?: string | null
  taxIncluded: boolean
  enabled: boolean
  evidence: string
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === 'object' && !Array.isArray(v)

function decodeMenu(raw: unknown): SupplierMenu {
  if (!isRecord(raw)
    || typeof raw.menuId !== 'string' || !raw.menuId
    || typeof raw.menuName !== 'string'
    || typeof raw.version !== 'number' || !Number.isSafeInteger(raw.version) || raw.version < 1
    || !Array.isArray(raw.items)) {
    throw new ApiError('Dữ liệu thực đơn nhà cung cấp từ máy chủ không hợp lệ.', 502)
  }
  return raw as SupplierMenu
}

const menuPath = (supplierId: string) =>
  `/suppliers/${encodeURIComponent(supplierId)}/menus`

export const supplierMenuApi = {
  async saveAggregate(supplierId: string, body: AggregateMenuRequest, idempotencyKey: string): Promise<SupplierMenu> {
    return decodeMenu(await apiRequest<unknown>(`${menuPath(supplierId)}/aggregate`, { method: 'POST', body, idempotencyKey }))
  },
  async list(
    supplierId: string,
    filters?: { activityId?: string; serviceId?: string; menuCode?: string; status?: string },
    signal?: AbortSignal,
  ): Promise<SupplierMenu[]> {
    const query: Record<string, string | undefined> = {}
    if (filters?.activityId) query.activityId = filters.activityId
    if (filters?.serviceId) query.serviceId = filters.serviceId
    if (filters?.menuCode) query.menuCode = filters.menuCode
    if (filters?.status) query.status = filters.status
    const raw = await apiRequest<unknown>(menuPath(supplierId), { query, signal })
    if (!Array.isArray(raw)) throw new ApiError('Danh sách thực đơn nhà cung cấp không hợp lệ.', 502)
    return raw.map(decodeMenu)
  },

  async get(supplierId: string, menuId: string, signal?: AbortSignal): Promise<SupplierMenu> {
    return decodeMenu(await apiRequest<unknown>(`${menuPath(supplierId)}/${encodeURIComponent(menuId)}`, { signal }))
  },

  async create(supplierId: string, body: SupplierMenuInput): Promise<SupplierMenu> {
    return decodeMenu(await apiRequest<unknown>(menuPath(supplierId), { method: 'POST', body }))
  },

  async update(supplierId: string, menuId: string, body: SupplierMenuInput): Promise<SupplierMenu> {
    return decodeMenu(await apiRequest<unknown>(`${menuPath(supplierId)}/${encodeURIComponent(menuId)}`, { method: 'PUT', body }))
  },

  async replaceItems(
    supplierId: string,
    menuId: string,
    expectedVersion: number,
    items: SupplierMenuItemInput[],
  ): Promise<SupplierMenu> {
    return decodeMenu(await apiRequest<unknown>(`${menuPath(supplierId)}/${encodeURIComponent(menuId)}/items`, {
      method: 'PUT',
      body: { expectedVersion, items },
    }))
  },

  async createNewVersion(supplierId: string, menuId: string): Promise<SupplierMenu> {
    return decodeMenu(await apiRequest<unknown>(`${menuPath(supplierId)}/${encodeURIComponent(menuId)}/new-version`, {
      method: 'POST',
    }))
  },

  async activate(supplierId: string, menuId: string, expectedVersion?: number): Promise<SupplierMenu> {
    return decodeMenu(await apiRequest<unknown>(`${menuPath(supplierId)}/${encodeURIComponent(menuId)}/activate`, {
      method: 'POST',
      body: expectedVersion != null ? { expectedVersion } : {},
    }))
  },

  async retire(supplierId: string, menuId: string): Promise<SupplierMenu> {
    return decodeMenu(await apiRequest<unknown>(`${menuPath(supplierId)}/${encodeURIComponent(menuId)}/retire`, {
      method: 'POST',
    }))
  },
}
