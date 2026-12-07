import { ApiError, apiRequest } from '@/shared/api'
import type { Decimal } from './crm-v3-api'

export type CruiseMenuOptionItem = {
  menuItemId: string
  productId: string
  productCode: string
  itemCode: string
  displayName: string
  portionDescription: string
  unitCode: string
  unitCostVnd: Decimal
  referenceSalePriceVnd: Decimal
  currency: string
  taxCode: string | null
  taxIncluded: boolean
  enabled: boolean
}

export type CruiseMenuOption = {
  menuId: string
  menuCode: string
  menuName: string
  version: number
  status: string
  effectiveFrom: string
  effectiveTo: string | null
  items: CruiseMenuOptionItem[]
}

export type SelectedCruiseMenuItem = {
  selectionId: string
  supplyAssignmentId: string
  scheduleId: string
  serviceId: string
  supplierId: string
  supplierName: string
  offeringId: string
  menuId: string
  menuCode: string
  menuVersionSnapshot: number
  menuItemId: string
  productId: string
  productCode: string
  itemCode: string
  displayName: string
  portionDescription: string
  unitCode: string
  unitCostSnapshotVnd: Decimal
  proposedSaleAmountVnd: Decimal | null
  proposedSaleReason: string | null
  plannedQuantity: number | null
  stockLimit: number | null
  taxCode: string | null
  taxIncluded: boolean
  revision: number
  status: string
  areaId: string | null
  terminalId: string | null
}

export type CruiseMenuOptionsView = {
  cruiseId: string
  scheduleId: string
  serviceId: string
  assignmentId: string
  assignmentRevision: number
  supplierId: string
  supplierName: string
  offeringId: string
  fulfillmentMode: string
  menus: CruiseMenuOption[]
  currentSelections: SelectedCruiseMenuItem[]
}

export type SelectCruiseMenuItemInput = {
  menuItemId: string
  proposedSaleAmountVnd: string | null
  proposedSaleReason: string | null
  plannedQuantity: number | null
  stockLimit: number | null
}

export type SelectCruiseMenuInput = {
  assignmentId: string
  menuId: string
  expectedMenuVersion: number
  expectedAssignmentRevision: number
  items: SelectCruiseMenuItemInput[]
}

const basePath = (cruiseId: string) =>
  `/cruise-plans/${encodeURIComponent(cruiseId)}/service-supply`

const isRecord = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === 'object' && !Array.isArray(v)

export const cruiseMenuApi = {
  async listMenus(cruiseId: string, signal?: AbortSignal): Promise<SelectedCruiseMenuItem[]> {
    const raw = await apiRequest<unknown>(`${basePath(cruiseId)}/menus`, { signal })
    if (!Array.isArray(raw)) throw new ApiError('Chưa xác minh được danh sách thực đơn của chuyến.', 502)
    return raw as SelectedCruiseMenuItem[]
  },

  async menuOptions(cruiseId: string, scheduleId: string, signal?: AbortSignal): Promise<CruiseMenuOptionsView> {
    const raw = await apiRequest<unknown>(`${basePath(cruiseId)}/${encodeURIComponent(scheduleId)}/menu-options`, { signal })
    if (!isRecord(raw) || typeof raw.assignmentId !== 'string' || !Array.isArray(raw.menus) || !Array.isArray(raw.currentSelections)) {
      throw new ApiError('Chưa xác minh được tùy chọn thực đơn nhà cung cấp.', 502)
    }
    return raw as CruiseMenuOptionsView
  },

  async saveMenu(cruiseId: string, scheduleId: string, body: SelectCruiseMenuInput): Promise<SelectedCruiseMenuItem[]> {
    const raw = await apiRequest<unknown>(`${basePath(cruiseId)}/${encodeURIComponent(scheduleId)}/menu`, {
      method: 'PUT',
      body,
    })
    if (!Array.isArray(raw)) throw new ApiError('Chưa xác nhận được danh sách món đã lưu.', 502)
    return raw as SelectedCruiseMenuItem[]
  },

  async configureInternalGuidance(cruiseId: string, activityId: string, responsibleUserId: string) {
    return apiRequest<unknown>(
      `${basePath(cruiseId)}/programs/ACTIVITY/${encodeURIComponent(activityId)}/internal-guidance`,
      { method: 'PUT', body: { responsibleUserId } },
    )
  },
}
