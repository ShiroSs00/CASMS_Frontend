import type { FulfillmentMode, SupplierCostComponent, SupplierCurrency } from './supplier-v3'
import type { SupplierMenuItemInput } from '../api/supplier-menu-api'
export type SupplyCatalogProgramEntry = {
  offeringId: string; contractId: string; contractCode: string; contractStatus: string
  contextType: string; contextId: string; contextCode: string; contextName: string; offeringCode: string
  fulfillmentMode: FulfillmentMode; unitCost: string | number; currency: string; unit: string
  maxQuantity: number | null; costComponent: string; menuGoodsIncludedInContract: boolean; menuIds: string[]; blockers: string[]
}
export type SupplyCatalogProductEntry = {
  menuItemId: string; menuId: string; menuCode: string; menuVersion: number; menuStatus: string
  offeringId: string | null; contractId: string | null; contextType: string; contextId: string
  productId: string; productCode: string; itemCode: string; displayName: string; portionDescription: string
  unitCode: string; unitCostVnd: number | string; referenceSalePriceVnd: number | string
  taxCode: string | null; taxIncluded: boolean; enabled: boolean; blockers: string[]
}
export type SupplyCatalogExcursionEntry = {
  offeringId: string; offeringCode: string; contractId: string; contractCode: string; contractStatus: string
  excursionId: string; excursionCode: string | null; excursionName: string; definitionStatus: string
  destinationId: string | null; destinationName: string | null; portId: string | null
  unit: string; unitCost: string | number; currency: string; maxQuantity: number | null
  costComponent: string | null; planningReady: boolean; operationalReady: boolean; blockers: string[]
}
export type SupplyCatalogView = {
  supplierId: string
  contractId: string | null
  services: SupplyCatalogProgramEntry[]
  activities: SupplyCatalogProgramEntry[]
  products: SupplyCatalogProductEntry[]
  excursions: SupplyCatalogExcursionEntry[]
}
export type AggregateProgramItem = {
  offeringId?: string; serviceId?: string; activityId?: string; offeringCode?: string
  shipId?: string | null; areaId?: string | null; unit?: string; unitCost?: string | number
  currency?: SupplierCurrency; maxQuantity?: number | null; costComponent?: SupplierCostComponent
  fulfillmentMode?: FulfillmentMode; menuGoodsIncludedInContract?: boolean; terms?: string | null; sortOrder?: number
}
export type AggregateDraftOffering = Omit<AggregateProgramItem, 'offeringId' | 'serviceId' | 'activityId' | 'sortOrder'> & { contractId?: string }
type AggregateFields = {
  contractId?: string; offeringId?: string | null; serviceId?: string | null; activityId?: string | null
  menuCode?: string; menuName: string; effectiveFrom: string; effectiveTo?: string | null; evidence: string
  createDraftOffering?: AggregateDraftOffering; programItems: AggregateProgramItem[]; items: SupplierMenuItemInput[]; activate?: boolean
}
export type AggregateMenuRequest = (AggregateFields & { menuId?: never; expectedVersion?: never; retire?: false })
  | (AggregateFields & { menuId: string; expectedVersion: number; retire?: false })
  | { menuId: string; expectedVersion: number; retire: true }

export const CATALOG_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  SUPPLIER_MENU_ESTIMATE_NOT_ACTIVATABLE: 'Hoàn thiện danh mục thành bản nháp có căn cứ hợp lệ trước khi kích hoạt.',
  SUPPLIER_MENU_RETIRED: 'Danh mục đã ngừng áp dụng và không thể kích hoạt lại. Tạo phiên bản mới nếu cần.',
  SUPPLIER_MENU_PRODUCT_NOT_FOUND: 'Sản phẩm không còn trong thư viện hiện hành. Đối chiếu trước khi lưu.',
  SUPPLIER_MENU_ITEM_FIELDS_REQUIRED: 'Bổ sung tên, quy cách, đơn vị và căn cứ cho từng sản phẩm.',
  SUPPLIER_MENU_ITEM_CODE_DUPLICATE: 'Mã mục sản phẩm bị trùng trong danh mục.',
  SUPPLIER_MENU_TAX_CODE_INVALID: 'Thuế đã chọn không còn hiệu lực. Tải lại dữ liệu thuế và đối chiếu.',
  SUPPLIER_MENU_ITEM_PRICE_INVALID: 'Kiểm tra giá vốn không âm và giá bán tham khảo lớn hơn 0.',
  SUPPLIER_MENU_PRODUCT_INACTIVE: 'Có sản phẩm chưa được áp dụng. Kiểm tra trạng thái sản phẩm trước khi kích hoạt.',
  SUPPLIER_MENU_NO_ENABLED_ITEMS: 'Danh mục cần ít nhất một mục phù hợp đang được cho phép sử dụng.',
  SUPPLIER_MENU_PROGRAM_ITEMS_REQUIRED: 'Danh mục chỉ dịch vụ cần ít nhất một mục chương trình hợp lệ.',
  SUPPLIER_MENU_PROGRAM_ITEM_INVALID: 'Kiểm tra mục cung ứng trong danh mục chương trình.',
  SUPPLIER_MENU_OFFERING_CONTEXT_INVALID: 'Mục cung ứng cần liên kết đúng một dịch vụ hoặc hoạt động.',
  SUPPLIER_MENU_OFFERING_NOT_FOUND: 'Không tìm thấy mục cung ứng đã liên kết. Tải lại dữ liệu để đối chiếu.',
  SUPPLIER_MENU_OFFERING_SUPPLIER_MISMATCH: 'Mục cung ứng không thuộc nhà cung ứng này.',
  SUPPLIER_MENU_CONTRACT_INVALID: 'Hợp đồng đã hết hiệu lực hoặc bị hủy. Chọn phiên bản hợp đồng phù hợp.',
  SUPPLIER_MENU_CONTRACT_NOT_ACTIVE: 'Hợp đồng của mục cung ứng cần có hiệu lực trước khi kích hoạt danh mục.',
  SUPPLIER_MENU_OFFERING_ACTIVITY_MISMATCH: 'Danh mục hoạt động chỉ được liên kết các mục cung ứng hoạt động.',
  SUPPLIER_MENU_OFFERING_SERVICE_MISMATCH: 'Danh mục dịch vụ chỉ được liên kết các mục cung ứng dịch vụ.',
  SUPPLIER_MENU_SUPPLIER_NOT_VERIFIED: 'Nhà cung ứng cần được xác minh và đang hoạt động trước khi kích hoạt danh mục.',
  SUPPLIER_MENU_CAPABILITY_MISSING: 'Nhà cung ứng chưa có năng lực phù hợp với ngữ cảnh đã chọn.',
  SUPPLIER_OFFERING_COMMERCIAL_CONFLICT: 'Mục cung ứng cùng mã đã có điều kiện thương mại khác. Dùng đúng đơn giá, đơn vị và giới hạn hiện có hoặc chọn mã mới.',
  SUPPLIER_MENU_PROGRAM_CONTRACT_MISMATCH: 'Các mục trong danh mục phải thuộc cùng hợp đồng.',
  SUPPLIER_MENU_PROGRAM_ITEM_MENU_ONLY_INVALID: 'Mục chỉ cung ứng sản phẩm được dùng làm ngữ cảnh sản phẩm, không phải dòng dịch vụ độc lập.',
  SUPPLIER_MENU_PROGRAM_CONTEXT_CONFLICT: 'Mục kết hợp phải cùng dịch vụ hoặc hoạt động với ngữ cảnh sản phẩm.',
  SUPPLIER_MENU_PRODUCT_NOT_ALLOWED_FOR_SERVICE_ONLY: 'Ngữ cảnh chỉ cung ứng dịch vụ không cho phép chọn sản phẩm.',
  SUPPLIER_MENU_OFFERING_RETIRED: 'Mục cung ứng đã ngừng áp dụng. Tải lại danh mục và chọn nguồn khác.',
  SUPPLIER_MENU_VERSION_STALE: 'Phiên bản đã thay đổi. Bản nhập được giữ lại; tải phiên bản mới và đối chiếu trước khi lưu.',
  SUPPLIER_MENU_IMMUTABLE: 'Danh mục đã ban hành hoặc ngừng áp dụng. Tạo phiên bản mới để chỉnh sửa.',
  SUPPLIER_MENU_CONTRACT_MISMATCH: 'Hợp đồng không khớp mục cung ứng đã chọn.',
  SUPPLIER_MENU_CONTEXT_INVALID: 'Chọn đúng một dịch vụ hoặc hoạt động làm ngữ cảnh.',
  SUPPLIER_MENU_CAPABILITY_REQUIRED: 'Nhà cung ứng chưa có năng lực phù hợp với dịch vụ hoặc hoạt động.',
  SUPPLIER_MENU_DATES_INVALID: 'Ngày kết thúc phải sau ngày bắt đầu hiệu lực.',
  SUPPLIER_MENU_DUPLICATE: 'Mã danh mục hoặc phiên bản đã tồn tại. Tải lại để đối chiếu.',
  IDEMPOTENCY_CONFLICT: 'Mã yêu cầu đã được dùng với nội dung khác. Giữ yêu cầu đang chờ và liên hệ hỗ trợ để đối chiếu.',
  IDEMPOTENCY_IN_PROGRESS: 'Máy chủ đang xử lý yêu cầu. Chờ rồi kiểm tra lại bằng cùng yêu cầu.',
}

export function formatCatalogMoney(value: string | number, currency: string): string {
  const amount=Number(value)
  if(String(value).trim()===''||!Number.isFinite(amount))return 'Chưa xác định giá'
  return new Intl.NumberFormat('vi-VN',{style:'currency',currency,currencyDisplay:'narrowSymbol',maximumFractionDigits:currency==='VND'?0:2}).format(amount)
}
/** Menu product units are free text in the canonical DTO; localize known business codes without restricting input. */
export function formatProductUnit(value:string):string { return ({GLASS:'Ly',BOTTLE:'Chai',CAN:'Lon',CUP:'Cốc',PORTION:'Phần',ITEM:'Sản phẩm',MEAL:'Bữa ăn'} as Record<string,string>)[value.toUpperCase()]??value }
