import type { Decimal } from '../api/crm-v3-api'
import type {
  CruiseMenuContext,
  CruiseMenuOption,
  CruiseMenuOptionItem,
  CruiseMenuOptionsView,
  SelectCruiseMenuItemInput,
  SelectedCruiseMenuItem,
} from '../api/cruise-menu-api'

export type MenuOptionCategory = 'PLANNING' | 'OPERATIONAL' | 'INELIGIBLE'

export type MenuItemDraft = {
  selected: boolean
  proposedSaleAmountVnd: string
  proposedSaleReason: string
  plannedQuantity: string
  stockLimit: string
}

export type MenuItemFieldErrors = {
  proposedSaleAmountVnd?: string
  proposedSaleReason?: string
  plannedQuantity?: string
  stockLimit?: string
}

export type MenuValidationResult = {
  valid: boolean
  items: SelectCruiseMenuItemInput[]
  fieldErrors: Record<string, MenuItemFieldErrors>
  formError: string | null
  firstInvalidItemId: string | null
  firstInvalidField: keyof MenuItemFieldErrors | null
  isHybridClear: boolean
}

export type MenuSaveIntent = {
  cruiseId: string
  context: CruiseMenuContext
  assignmentId: string
  expectedAssignmentRevision: number
  menuId: string
  expectedMenuVersion: number
  allowPlanningEstimate: boolean
  items: SelectCruiseMenuItemInput[]
}

export const menuErrorMessages: Readonly<Record<string, string>> = {
  CRUISE_MENU_FORBIDDEN: 'Bạn không có quyền xử lý thực đơn trong phạm vi chuyến này.',
  MENU_OFFERING_RETIRED: 'Mục cung ứng đã ngừng áp dụng. Đối chiếu nguồn cung trước khi chọn thực đơn mới.',
  CRUISE_MENU_SCOPE_FORBIDDEN: 'Bạn không có quyền xem hoặc chỉnh sửa thực đơn của chuyến này.',
  MENU_ASSIGNMENT_NOT_DRAFT: 'Phân công nguồn cung không còn ở trạng thái nháp nên không thể chỉnh sửa thực đơn.',
  MENU_ASSIGNMENT_REVISION_STALE: 'Phiên bản phân công nguồn cung đã thay đổi. Đã tải lại dữ liệu mới nhất — vui lòng rà soát trước khi lưu.',
  MENU_VERSION_STALE: 'Phiên bản thực đơn nhà cung cấp đã thay đổi. Đã tải lại phiên bản mới nhất — vui lòng rà soát trước khi lưu.',
  MENU_ASSIGNMENT_MISMATCH: 'Thực đơn không khớp với nhà cung cấp, gói cung ứng hoặc dịch vụ hiện tại.',
  MENU_NOT_ALLOWED_FOR_SERVICE_ONLY: 'Dịch vụ này được cung ứng theo gói dịch vụ, không sử dụng thực đơn bán theo món.',
  MENU_NOT_ACTIVE: 'Thực đơn này chưa đủ điều kiện áp dụng cho ngữ cảnh hiện tại.',
  MENU_EFFECTIVE_DATES_INVALID: 'Thực đơn không còn hiệu lực trong khoảng thời gian chuyến đi.',
  MENU_ITEMS_REQUIRED: 'Gói cung ứng theo thực đơn (MENU_ONLY) bắt buộc chọn ít nhất 1 món.',
  MENU_ITEM_INVALID: 'Có món thực đơn không hợp lệ trong danh sách đã chọn.',
  MENU_ITEM_DUPLICATE: 'Danh sách món bị trùng lặp. Vui lòng kiểm tra lại.',
  MENU_ITEM_UNAVAILABLE: 'Có món không thuộc thực đơn này, đang tạm ngưng hoặc sản phẩm không còn hoạt động.',
  MENU_ITEM_PRICE_INVALID: 'Giá bán đề xuất cho mỗi món đã chọn bắt buộc lớn hơn 0.',
  MENU_ITEM_PRICE_REASON_REQUIRED: 'Cần nhập lý do điều chỉnh khi giá bán đề xuất khác giá bán tham chiếu.',
  MENU_ITEM_QUANTITY_INVALID: 'Số lượng dự kiến phải là số nguyên không âm (từ 0 trở lên).',
  MENU_ITEM_STOCK_INVALID: 'Giới hạn tồn kho phải là số nguyên không âm (từ 0 trở lên).',
}

export const menuBlockerLabels: Readonly<Record<string, string>> = {
  MENU_NOT_ACTIVE: 'Thực đơn chưa được kích hoạt chính thức cho vận hành.',
  SUPPLIER_NOT_VERIFIED: 'Nhà cung cấp chưa được xác minh.',
  SUPPLIER_CONTRACT_NOT_SIGNED: 'Hợp đồng nhà cung cấp chưa hoàn tất ký kết.',
}

export function formatMenuBlocker(code: string): string {
  return menuBlockerLabels[code] ?? 'Cần hoàn thiện điều kiện vận hành trước khi xác nhận chuyến.'
}

export function formatTaxDisplay(taxCode: string | null, taxIncluded: boolean): string {
  const base = taxIncluded ? 'Giá đã bao gồm thuế' : 'Giá chưa bao gồm thuế'
  return taxCode ? `${base} (${taxCode})` : base
}

/** Exact string-based non-negative decimal comparison without IEEE-754 rounding drift. */
export function normalizeDecimalString(value: Decimal | string | null | undefined): string | null {
  if (value === null || value === undefined) return null
  const raw = String(value).trim().replace(',', '.')
  if (!/^\d+(?:\.\d+)?$/.test(raw)) return null
  const [intRaw, fracRaw = ''] = raw.split('.')
  const intPart = intRaw.replace(/^0+(?=\d)/, '') || '0'
  const fracPart = fracRaw.replace(/0+$/, '')
  return fracPart ? `${intPart}.${fracPart}` : intPart
}

export function decimalsEqual(a: Decimal | string | null | undefined, b: Decimal | string | null | undefined): boolean {
  const na = normalizeDecimalString(a)
  const nb = normalizeDecimalString(b)
  return na !== null && nb !== null && na === nb
}

export function isDecimalPositive(value: string): boolean {
  const norm = normalizeDecimalString(value)
  if (!norm) return false
  const [intPart, fracPart = ''] = norm.split('.')
  if (intPart.length > 15 || fracPart.length > 4) return false
  return intPart !== '0' || fracPart.length > 0
}

export function isOperationalMenuSelectable(menu: CruiseMenuOption): boolean {
  return menu.operationalReady && menu.status === 'ACTIVE' && menu.dataOrigin === 'OPERATIONAL'
}

export function isPlanningMenuSelectable(menu: CruiseMenuOption, includePlanning: boolean): boolean {
  return includePlanning
    && menu.planningReady
    && !menu.operationalReady
    && menu.status === 'ESTIMATE'
    && menu.dataOrigin === 'ESTIMATE'
}

export function menuSelectable(menu: CruiseMenuOption, includePlanning: boolean): boolean {
  return isOperationalMenuSelectable(menu) || isPlanningMenuSelectable(menu, includePlanning)
}

export function needsMenuPlanningEstimateFlag(menu: CruiseMenuOption, includePlanning: boolean): boolean {
  return isPlanningMenuSelectable(menu, includePlanning)
}

export function classifyMenuOption(menu: CruiseMenuOption, includePlanning: boolean): MenuOptionCategory {
  if (isOperationalMenuSelectable(menu)) return 'OPERATIONAL'
  if (isPlanningMenuSelectable(menu, includePlanning)) return 'PLANNING'
  return 'INELIGIBLE'
}

export function requiresPriceReason(
  item: Pick<CruiseMenuOptionItem, 'referenceSalePriceVnd'>,
  proposedPriceText: string,
): boolean {
  if (item.referenceSalePriceVnd === null || item.referenceSalePriceVnd === undefined) return false
  if (!isDecimalPositive(proposedPriceText)) return false
  return !decimalsEqual(proposedPriceText, item.referenceSalePriceVnd)
}

export function validateMenuDrafts(
  menu: CruiseMenuOption,
  fulfillmentMode: string,
  drafts: Record<string, MenuItemDraft>,
  hasExistingSelections: boolean,
): MenuValidationResult {
  const fieldErrors: Record<string, MenuItemFieldErrors> = {}
  const items: SelectCruiseMenuItemInput[] = []
  const seenIds = new Set<string>()
  let firstInvalidItemId: string | null = null
  let firstInvalidField: keyof MenuItemFieldErrors | null = null

  const recordError = (itemId: string, field: keyof MenuItemFieldErrors, message: string) => {
    if (!fieldErrors[itemId]) fieldErrors[itemId] = {}
    if (!fieldErrors[itemId][field]) fieldErrors[itemId][field] = message
    if (!firstInvalidItemId) {
      firstInvalidItemId = itemId
      firstInvalidField = field
    }
  }

  for (const item of menu.items) {
    const d = drafts[item.menuItemId]
    if (!d?.selected) continue
    if (!item.enabled) {
      recordError(item.menuItemId, 'proposedSaleAmountVnd', 'Món này hiện không khả dụng trong thực đơn.')
      continue
    }
    if (seenIds.has(item.menuItemId)) {
      recordError(item.menuItemId, 'proposedSaleAmountVnd', 'Món bị trùng lặp trong danh sách chọn.')
      continue
    }
    seenIds.add(item.menuItemId)

    const priceRaw = d.proposedSaleAmountVnd.trim().replace(',', '.')
    if (!priceRaw) {
      recordError(item.menuItemId, 'proposedSaleAmountVnd', 'Nhập giá bán đề xuất lớn hơn 0.')
    } else if (!isDecimalPositive(priceRaw)) {
      recordError(item.menuItemId, 'proposedSaleAmountVnd', 'Giá bán đề xuất phải là số dương hợp lệ (> 0, tối đa 4 chữ số thập phân).')
    }

    const reasonTrimmed = d.proposedSaleReason.trim()
    if (requiresPriceReason(item, priceRaw) && !reasonTrimmed) {
      recordError(item.menuItemId, 'proposedSaleReason', 'Nhập lý do điều chỉnh vì giá khác giá bán tham chiếu.')
    }

    const qtyRaw = d.plannedQuantity.trim()
    let plannedQuantity: number | null = null
    if (qtyRaw !== '') {
      if (!/^\d+$/.test(qtyRaw) || !Number.isSafeInteger(Number(qtyRaw)) || Number(qtyRaw) < 0) {
        recordError(item.menuItemId, 'plannedQuantity', 'Số lượng dự kiến phải là số nguyên từ 0 trở lên.')
      } else {
        plannedQuantity = Number(qtyRaw)
      }
    }

    const stockRaw = d.stockLimit.trim()
    let stockLimit: number | null = null
    if (stockRaw !== '') {
      if (!/^\d+$/.test(stockRaw) || !Number.isSafeInteger(Number(stockRaw)) || Number(stockRaw) < 0) {
        recordError(item.menuItemId, 'stockLimit', 'Giới hạn tồn kho phải là số nguyên từ 0 trở lên.')
      } else {
        stockLimit = Number(stockRaw)
      }
    }

    if (plannedQuantity !== null && stockLimit !== null && plannedQuantity > stockLimit) {
      recordError(item.menuItemId, 'plannedQuantity', `Số lượng dự kiến không được vượt giới hạn tồn kho (${stockLimit}).`)
    }

    items.push({
      menuItemId: item.menuItemId,
      proposedSaleAmountVnd: normalizeDecimalString(priceRaw) ?? priceRaw,
      proposedSaleReason: reasonTrimmed || null,
      plannedQuantity,
      stockLimit,
    })
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      valid: false,
      items,
      fieldErrors,
      formError: 'Vui lòng kiểm tra và sửa các trường chưa hợp lệ trước khi lưu thực đơn.',
      firstInvalidItemId,
      firstInvalidField,
      isHybridClear: false,
    }
  }

  if (fulfillmentMode === 'SERVICE_ONLY') {
    return {
      valid: false,
      items: [],
      fieldErrors,
      formError: menuErrorMessages.MENU_NOT_ALLOWED_FOR_SERVICE_ONLY,
      firstInvalidItemId: null,
      firstInvalidField: null,
      isHybridClear: false,
    }
  }

  if (items.length === 0) {
    if (fulfillmentMode === 'HYBRID' && hasExistingSelections) {
      return {
        valid: true,
        items: [],
        fieldErrors,
        formError: null,
        firstInvalidItemId: null,
        firstInvalidField: null,
        isHybridClear: true,
      }
    }
    return {
      valid: false,
      items: [],
      fieldErrors,
      formError: fulfillmentMode === 'MENU_ONLY'
        ? menuErrorMessages.MENU_ITEMS_REQUIRED
        : 'Chọn ít nhất 1 món trong thực đơn trước khi lưu.',
      firstInvalidItemId: null,
      firstInvalidField: null,
      isHybridClear: false,
    }
  }

  return {
    valid: true,
    items,
    fieldErrors,
    formError: null,
    firstInvalidItemId: null,
    firstInvalidField: null,
    isHybridClear: false,
  }
}

export function matchesSavedMenuItems(
  actual: readonly SelectedCruiseMenuItem[],
  intent: MenuSaveIntent,
): boolean {
  const active = actual.filter(item => item.status !== 'CANCELLED')
  if (active.length !== intent.items.length) return false
  const byItemId = new Map(active.map(item => [item.menuItemId, item]))
  if (byItemId.size !== intent.items.length) return false
  for (const expected of intent.items) {
    const found = byItemId.get(expected.menuItemId)
    if (!found) return false
    if (found.supplyAssignmentId !== intent.assignmentId) return false
    if (found.scheduleId !== intent.context.occurrenceId) return false
    if (found.menuId !== intent.menuId) return false
    if (found.menuVersionSnapshot !== intent.expectedMenuVersion) return false
    if (!decimalsEqual(found.proposedSaleAmountVnd, expected.proposedSaleAmountVnd)) return false
    if ((found.proposedSaleReason ?? null) !== (expected.proposedSaleReason ?? null)) return false
    if ((found.plannedQuantity ?? null) !== (expected.plannedQuantity ?? null)) return false
    if ((found.stockLimit ?? null) !== (expected.stockLimit ?? null)) return false
  }
  return true
}

export function reconcileMenuOptionsView(
  view: CruiseMenuOptionsView,
  intent: MenuSaveIntent,
): 'confirmed' | 'unchanged' | 'changed' {
  if (
    view.cruiseId !== intent.cruiseId
    || view.scheduleId !== intent.context.occurrenceId
    || view.context.kind !== intent.context.kind
    || view.assignmentId !== intent.assignmentId
  ) {
    return 'changed'
  }
  if (
    view.assignmentRevision === intent.expectedAssignmentRevision + 1
    && matchesSavedMenuItems(view.currentSelections, intent)
  ) {
    return 'confirmed'
  }
  if (view.assignmentRevision === intent.expectedAssignmentRevision) {
    return 'unchanged'
  }
  return 'changed'
}
