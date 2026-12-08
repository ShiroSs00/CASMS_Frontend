import { ApiError, apiRequest } from '@/shared/api'
import type { Decimal } from './crm-v3-api'

export type CruiseMenuContext = { kind: 'SERVICE' | 'ACTIVITY'; occurrenceId: string; definitionId?: string }

export type CruiseMenuDataOrigin = 'OPERATIONAL' | 'ESTIMATE'

export type CruiseMenuOptionItem = {
  menuItemId: string
  productId: string
  productCode: string
  itemCode: string
  displayName: string
  portionDescription: string | null
  unitCode: string
  unitCostVnd: Decimal
  referenceSalePriceVnd: Decimal | null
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
  planningReady: boolean
  operationalReady: boolean
  dataOrigin: CruiseMenuDataOrigin
  operationalBlockers: string[]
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
  portionDescription: string | null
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
  context: CruiseMenuContext
  // Backend compatibility names: activity endpoint returns activity occurrence/source IDs here.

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
  allowPlanningEstimate?: true
}

export type ActivitySupplyReadback = {
  activityId: string
  internalGuidanceAllowed: boolean
  internalGuidanceSource: boolean
  responsibleUserId: string | null
  responsibleUserName: string | null
  supplierId: string | null
  offeringId: string | null
  assignmentId: string | null
  salePrice: Decimal | null
  currencyCode: string
  eligible: boolean
  eligibilityBlocker: string | null
  canEdit: boolean
}

export type InternalGuidanceResult = {
  activityId: string
  internalGuidanceSource: boolean
  responsibleUserId: string
  price: Decimal
  currencyCode: string
}

const basePath = (cruiseId: string) =>
  `/cruise-plans/${encodeURIComponent(cruiseId)}/service-supply`

const isRecord = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === 'object' && !Array.isArray(v)

const nonEmptyText = (v: unknown): v is string =>
  typeof v === 'string' && v.trim().length > 0

const text = (v: unknown): v is string => typeof v === 'string'

const nullableText = (v: unknown): v is string | null =>
  v === null || v === undefined || typeof v === 'string'

const nonNegativeInt = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0

const nullableNonNegativeInt = (v: unknown): v is number | null =>
  v === null || v === undefined || nonNegativeInt(v)

const decimal = (v: unknown): v is Decimal =>
  (typeof v === 'number' || (typeof v === 'string' && /^\d+(?:\.\d+)?$/.test(v.trim())))
  && Number.isFinite(Number(v))
  && Number(v) >= 0

const nullableDecimal = (v: unknown): v is Decimal | null =>
  v === null || v === undefined || decimal(v)

const invalidOptions = () =>
  new ApiError('Chưa xác minh được tùy chọn thực đơn nhà cung cấp.', 502)

const invalidSelections = () =>
  new ApiError('Chưa xác minh được danh sách món thực đơn từ máy chủ.', 502)

function isMenuOptionItem(value: unknown): value is CruiseMenuOptionItem {
  return isRecord(value)
    && nonEmptyText(value.menuItemId)
    && nonEmptyText(value.productId)
    && text(value.productCode)
    && text(value.itemCode)
    && nonEmptyText(value.displayName)
    && nullableText(value.portionDescription)
    && text(value.unitCode)
    && decimal(value.unitCostVnd)
    && nullableDecimal(value.referenceSalePriceVnd)
    && text(value.currency)
    && nullableText(value.taxCode)
    && typeof value.taxIncluded === 'boolean'
    && typeof value.enabled === 'boolean'
}

function isMenuOption(value: unknown): value is CruiseMenuOption {
  return isRecord(value)
    && nonEmptyText(value.menuId)
    && nonEmptyText(value.menuCode)
    && nonEmptyText(value.menuName)
    && nonNegativeInt(value.version)
    && nonEmptyText(value.status)
    && nonEmptyText(value.effectiveFrom)
    && nullableText(value.effectiveTo)
    && typeof value.planningReady === 'boolean'
    && typeof value.operationalReady === 'boolean'
    && (value.dataOrigin === 'OPERATIONAL' || value.dataOrigin === 'ESTIMATE')
    && Array.isArray(value.operationalBlockers)
    && value.operationalBlockers.every(text)
    && Array.isArray(value.items)
    && value.items.every(isMenuOptionItem)
}

function isSelectedMenuItem(value: unknown): value is SelectedCruiseMenuItem {
  return isRecord(value)
    && nonEmptyText(value.selectionId)
    && nonEmptyText(value.supplyAssignmentId)
    && nonEmptyText(value.scheduleId)
    && nonEmptyText(value.serviceId)
    && nonEmptyText(value.supplierId)
    && text(value.supplierName)
    && nonEmptyText(value.offeringId)
    && nonEmptyText(value.menuId)
    && text(value.menuCode)
    && nonNegativeInt(value.menuVersionSnapshot)
    && nonEmptyText(value.menuItemId)
    && nonEmptyText(value.productId)
    && text(value.productCode)
    && text(value.itemCode)
    && nonEmptyText(value.displayName)
    && nullableText(value.portionDescription)
    && text(value.unitCode)
    && decimal(value.unitCostSnapshotVnd)
    && nullableDecimal(value.proposedSaleAmountVnd)
    && nullableText(value.proposedSaleReason)
    && nullableNonNegativeInt(value.plannedQuantity)
    && nullableNonNegativeInt(value.stockLimit)
    && nullableText(value.taxCode)
    && typeof value.taxIncluded === 'boolean'
    && nonNegativeInt(value.revision)
    && nonEmptyText(value.status)
    && nullableText(value.areaId)
    && nullableText(value.terminalId)
}

export function decodeSelectedMenuItems(value: unknown): SelectedCruiseMenuItem[] {
  if (!Array.isArray(value) || !value.every(isSelectedMenuItem)) {
    throw invalidSelections()
  }
  return value
}

export function decodeMenuOptionsView(
  value: unknown,
  expected?: { cruiseId: string; scheduleId: string; kind?: CruiseMenuContext['kind'] },
): CruiseMenuOptionsView {
  if (
    !isRecord(value)
    || !nonEmptyText(value.cruiseId)
    || !nonEmptyText(value.scheduleId)
    || !nonEmptyText(value.serviceId)
    || !nonEmptyText(value.assignmentId)
    || !nonNegativeInt(value.assignmentRevision)
    || !nonEmptyText(value.supplierId)
    || !text(value.supplierName)
    || !nonEmptyText(value.offeringId)
    || !nonEmptyText(value.fulfillmentMode)
    || !Array.isArray(value.menus)
    || !value.menus.every(isMenuOption)
    || !Array.isArray(value.selectedItems)
    || !value.selectedItems.every(isSelectedMenuItem)
  ) {
    throw invalidOptions()
  }
  if (expected && (value.cruiseId !== expected.cruiseId || value.scheduleId !== expected.scheduleId)) {
    throw invalidOptions()
  }
  if (value.selectedItems.some(item => item.supplyAssignmentId !== value.assignmentId || item.scheduleId !== value.scheduleId)) throw invalidOptions()
  return { ...value, context: { kind: expected?.kind ?? 'SERVICE', occurrenceId: value.scheduleId, definitionId: value.serviceId }, currentSelections: value.selectedItems } as CruiseMenuOptionsView
}

const UUID_RE = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i

const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v)

const nullableUuid = (v: unknown): v is string | null =>
  v === null || v === undefined || isUuid(v)

const invalidReadback = () =>
  new ApiError('Chưa xác minh được trạng thái nguồn cung và hướng dẫn của hoạt động.', 502)

export function decodeActivitySupplyReadback(
  value: unknown,
  expectedActivityId?: string,
): ActivitySupplyReadback {
  if (
    !isRecord(value)
    || !isUuid(value.activityId)
    || (expectedActivityId && value.activityId !== expectedActivityId)
    || typeof value.internalGuidanceAllowed !== 'boolean'
    || typeof value.internalGuidanceSource !== 'boolean'
    || !nullableUuid(value.responsibleUserId)
    || !nullableText(value.responsibleUserName)
    || !nullableUuid(value.supplierId)
    || !nullableUuid(value.offeringId)
    || !nullableUuid(value.assignmentId)
    || !nullableDecimal(value.salePrice)
    || !nonEmptyText(value.currencyCode)
    || typeof value.eligible !== 'boolean'
    || !nullableText(value.eligibilityBlocker)
    || typeof value.canEdit !== 'boolean'
  ) {
    throw invalidReadback()
  }
  return {
    activityId: value.activityId,
    internalGuidanceAllowed: value.internalGuidanceAllowed,
    internalGuidanceSource: value.internalGuidanceSource,
    responsibleUserId: value.responsibleUserId ?? null,
    responsibleUserName: value.responsibleUserName ?? null,
    supplierId: value.supplierId ?? null,
    offeringId: value.offeringId ?? null,
    assignmentId: value.assignmentId ?? null,
    salePrice: value.salePrice ?? null,
    currencyCode: value.currencyCode,
    eligible: value.eligible,
    eligibilityBlocker: value.eligibilityBlocker ?? null,
    canEdit: value.canEdit,
  }
}

export function decodeInternalGuidanceResult(
  value: unknown,
  expected?: { activityId: string; responsibleUserId: string },
): InternalGuidanceResult {
  if (
    !isRecord(value)
    || !isUuid(value.activityId)
    || value.internalGuidanceSource !== true
    || !isUuid(value.responsibleUserId)
    || !decimal(value.price)
    || !nonEmptyText(value.currencyCode)
  ) {
    throw new ApiError('Chưa xác nhận được kết quả cấu hình hướng dẫn nội bộ từ máy chủ.', 502)
  }
  if (expected && (value.activityId !== expected.activityId || value.responsibleUserId !== expected.responsibleUserId)) {
    throw new ApiError('Phản hồi cấu hình hướng dẫn nội bộ không khớp hoạt động hoặc nhân sự đã chọn.', 502)
  }
  return {
    activityId: value.activityId,
    internalGuidanceSource: true,
    responsibleUserId: value.responsibleUserId,
    price: value.price,
    currencyCode: value.currencyCode,
  }
}

export const cruiseMenuApi = {
  async occurrenceNames(cruiseId: string, signal?: AbortSignal) {
    const root = `/cruise-plans/${encodeURIComponent(cruiseId)}`
    const sources = await Promise.allSettled(['serving-windows', 'activities'].map(kind => apiRequest<Array<{ id: string; name: string }>>(`${root}/${kind}`, { signal })))
    const read = (result: PromiseSettledResult<Array<{ id: string; name: string }>>) => result.status === 'fulfilled' && Array.isArray(result.value) && result.value.every(r => r && nonEmptyText(r.id) && nonEmptyText(r.name)) ? result.value : null
    return { services: read(sources[0]), activities: read(sources[1]) }
  },
  async activityMenuOptions(cruiseId: string, activityId: string, signal?: AbortSignal, includePlanning = false): Promise<CruiseMenuOptionsView> {
    const raw = await apiRequest<unknown>(`${basePath(cruiseId)}/programs/ACTIVITY/${encodeURIComponent(activityId)}/menu-options`, { query: includePlanning ? { includePlanning: true } : undefined, signal })
    return decodeMenuOptionsView(raw, { cruiseId, scheduleId: activityId, kind: 'ACTIVITY' })
  },
  async saveActivityMenu(cruiseId: string, activityId: string, body: SelectCruiseMenuInput): Promise<SelectedCruiseMenuItem[]> {
    const raw = await apiRequest<unknown>(`${basePath(cruiseId)}/programs/ACTIVITY/${encodeURIComponent(activityId)}/menu`, { method: 'PUT', body })
    const rows = decodeSelectedMenuItems(raw)
    if (rows.some(row => row.supplyAssignmentId !== body.assignmentId || row.scheduleId !== activityId)) throw invalidSelections()
    return rows
  },
  async listMenus(cruiseId: string, signal?: AbortSignal): Promise<SelectedCruiseMenuItem[]> {
    const raw = await apiRequest<unknown>(`${basePath(cruiseId)}/menus`, { signal })
    return decodeSelectedMenuItems(raw)
  },

  async menuOptions(
    cruiseId: string,
    scheduleId: string,
    signal?: AbortSignal,
    includePlanning = false,
  ): Promise<CruiseMenuOptionsView> {
    const query = includePlanning ? '?includePlanning=true' : ''
    const raw = await apiRequest<unknown>(
      `${basePath(cruiseId)}/${encodeURIComponent(scheduleId)}/menu-options${query}`,
      { signal },
    )
    return decodeMenuOptionsView(raw, { cruiseId, scheduleId })
  },

  async saveMenu(
    cruiseId: string,
    scheduleId: string,
    body: SelectCruiseMenuInput,
  ): Promise<SelectedCruiseMenuItem[]> {
    const payload: SelectCruiseMenuInput = body.allowPlanningEstimate === true
      ? {
          assignmentId: body.assignmentId,
          menuId: body.menuId,
          expectedMenuVersion: body.expectedMenuVersion,
          expectedAssignmentRevision: body.expectedAssignmentRevision,
          items: body.items,
          allowPlanningEstimate: true,
        }
      : {
          assignmentId: body.assignmentId,
          menuId: body.menuId,
          expectedMenuVersion: body.expectedMenuVersion,
          expectedAssignmentRevision: body.expectedAssignmentRevision,
          items: body.items,
        }
    const raw = await apiRequest<unknown>(
      `${basePath(cruiseId)}/${encodeURIComponent(scheduleId)}/menu`,
      { method: 'PUT', body: payload },
    )
    const items = decodeSelectedMenuItems(raw)
    if (items.some(item => item.supplyAssignmentId !== body.assignmentId || item.scheduleId !== scheduleId)) {
      throw invalidSelections()
    }
    return items
  },

  async activitySupplyReadback(
    cruiseId: string,
    activityId: string,
    signal?: AbortSignal,
  ): Promise<ActivitySupplyReadback> {
    const raw = await apiRequest<unknown>(
      `${basePath(cruiseId)}/programs/ACTIVITY/${encodeURIComponent(activityId)}`,
      { signal },
    )
    return decodeActivitySupplyReadback(raw, activityId)
  },

  async configureInternalGuidance(
    cruiseId: string,
    activityId: string,
    responsibleUserId: string,
  ): Promise<InternalGuidanceResult> {
    const raw = await apiRequest<unknown>(
      `${basePath(cruiseId)}/programs/ACTIVITY/${encodeURIComponent(activityId)}/internal-guidance`,
      { method: 'PUT', body: { responsibleUserId } },
    )
    return decodeInternalGuidanceResult(raw, { activityId, responsibleUserId })
  },
}
