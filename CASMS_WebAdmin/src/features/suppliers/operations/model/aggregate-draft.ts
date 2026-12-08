import type { AggregateMenuRequest, AggregateProgramItem } from './supply-catalog'
import type { SupplierMenuItemInput } from '../api/supplier-menu-api'
import type { FulfillmentMode, SupplierCurrency, SupplierCostComponent, SupplierReferenceOptions } from './supplier-v3'
export type CatalogProgramDraft = {
  offeringId?: string; kind: 'SERVICE' | 'ACTIVITY'; contextId: string; name: string; code: string
  unit: string; unitCost: string; currency: SupplierCurrency; maxQuantity: string; costComponent: SupplierCostComponent
  fulfillmentMode: FulfillmentMode; menuGoodsIncludedInContract: boolean; shipId: string; areaId: string; terms: string
}
export type CatalogHeaderDraft = { menuCode: string; menuName: string; effectiveFrom: string; effectiveTo: string; evidence: string }
export function aggregateDraftPayload(header: CatalogHeaderDraft, programs: CatalogProgramDraft[], products: SupplierMenuItemInput[], contractId: string, references: SupplierReferenceOptions | null, existing?: { menuId: string; version: number }): AggregateMenuRequest {
  if (!header.menuName.trim() || !header.effectiveFrom || !header.evidence.trim()) throw new Error('Nhập tên danh mục, ngày bắt đầu và căn cứ áp dụng.')
  if (header.effectiveTo && header.effectiveTo <= header.effectiveFrom) throw new Error('Ngày kết thúc phải sau ngày bắt đầu hiệu lực.')
  const primary = programs[0]
  if (!primary) throw new Error('Chọn dịch vụ hoặc hoạt động làm ngữ cảnh danh mục.')
  if (programs.some(p => p.kind !== primary.kind)) throw new Error('Mỗi danh mục chỉ liên kết các mục cùng loại dịch vụ hoặc hoạt động với ngữ cảnh chính.')
  if (products.length && primary.fulfillmentMode === 'SERVICE_ONLY') throw new Error('Ngữ cảnh chỉ cung ứng dịch vụ không cho phép sản phẩm.')
  if (programs.some(p => p !== primary && p.fulfillmentMode === 'MENU_ONLY')) throw new Error('Mục chỉ cung ứng sản phẩm phải là ngữ cảnh chính, không phải dòng chương trình.')
  if (programs.some(p => p.fulfillmentMode === 'HYBRID' && (p.kind !== primary.kind || p.contextId !== primary.contextId))) throw new Error('Các mục kết hợp phải cùng dịch vụ hoặc hoạt động với ngữ cảnh chính.')
  const serialize = (p: CatalogProgramDraft, sortOrder: number): AggregateProgramItem => {
    if (p.offeringId) return { offeringId: p.offeringId, sortOrder }
    if (!p.code.trim() || !references?.units.includes(p.unit) || !p.unitCost.trim() || !Number.isFinite(Number(p.unitCost)) || Number(p.unitCost) < 0) throw new Error(`Kiểm tra mã, đơn vị và đơn giá không âm của ${p.name}.`)
    if (p.areaId && !p.shipId) throw new Error('Chọn tàu trước khi giới hạn khu vực.')
    const max = p.maxQuantity.trim() ? Number(p.maxQuantity) : null
    if (max !== null && (!Number.isSafeInteger(max) || max <= 0)) throw new Error('Hạn mức cung ứng phải là số nguyên dương.')
    return { ...(p.kind === 'SERVICE' ? { serviceId: p.contextId } : { activityId: p.contextId }), offeringCode: p.code.trim(), unit: p.unit, unitCost: p.unitCost, currency: p.currency, maxQuantity: max, costComponent: p.costComponent, fulfillmentMode: p.fulfillmentMode, menuGoodsIncludedInContract: p.fulfillmentMode !== 'SERVICE_ONLY' && p.menuGoodsIncludedInContract, shipId: p.shipId || null, areaId: p.areaId || null, terms: p.terms.trim() || null, sortOrder }
  }
  const programItems = programs.filter(p => p.fulfillmentMode !== 'MENU_ONLY').map(serialize)
  const seen = new Set<string>()
  for (const p of products) {
    if (!p.productId || !p.itemCode.trim() || !p.displayName.trim() || !p.portionDescription.trim() || !p.unitCode.trim() || !p.evidence.trim()) throw new Error('Mỗi sản phẩm cần mã, tên, quy cách, đơn vị và căn cứ áp dụng.')
    if (seen.has(p.itemCode.trim().toUpperCase())) throw new Error('Mã mục sản phẩm bị trùng. Chọn mã riêng cho từng mục.')
    seen.add(p.itemCode.trim().toUpperCase())
    if (String(p.unitCostVnd).trim() === '' || !Number.isFinite(Number(p.unitCostVnd)) || Number(p.unitCostVnd) < 0 || String(p.referenceSalePriceVnd).trim() === '' || !Number.isFinite(Number(p.referenceSalePriceVnd)) || Number(p.referenceSalePriceVnd) <= 0) throw new Error('Nhập giá vốn không âm và giá bán tham khảo lớn hơn 0 cho từng sản phẩm.')
  }
  // MENU_ONLY is primary product context; it must not be written as an independent programme item.
  const inlinePrimary = !primary.offeringId ? serialize(primary, 0) : null
  const { serviceId: _serviceId, activityId: _activityId, sortOrder: _sortOrder, ...primaryCommercial } = inlinePrimary ?? {}
  void _serviceId; void _activityId; void _sortOrder
  const payload = {
    contractId, offeringId: primary.offeringId ?? null,
    ...(primary.kind === 'SERVICE' ? { serviceId: primary.contextId } : { activityId: primary.contextId }),
    ...(!primary.offeringId && primary.fulfillmentMode === 'MENU_ONLY' ? { createDraftOffering: { ...primaryCommercial, contractId } } : {}),
    menuCode: header.menuCode.trim() || undefined, menuName: header.menuName.trim(), effectiveFrom: header.effectiveFrom,
    effectiveTo: header.effectiveTo || null, evidence: header.evidence.trim(), programItems, items: products.map(({productId,itemCode,displayName,portionDescription,unitCode,unitCostVnd,referenceSalePriceVnd,taxCode,taxIncluded,enabled,evidence}) => ({productId,itemCode,displayName,portionDescription,unitCode,unitCostVnd,referenceSalePriceVnd,taxCode,taxIncluded,enabled,evidence})), activate: false as const,
  }
  return existing ? { ...payload, menuId: existing.menuId, expectedVersion: existing.version } : payload
}
