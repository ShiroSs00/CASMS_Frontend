import { validOperatingWindows } from '../model/service-hours'
import { decodeEntitlement } from '@/domain/cruise-package'
import { ApiError, apiRequestRaw } from '@/shared/api'
import type { Benefits, CatalogItem, CatalogKind, ServiceRequest } from '../model/catalog'
import { serializeCatalogDraft, type CatalogDraft } from '../model/catalog-editor'
import { decodePackageComponents, validateEntitlements, type PackageComponent } from '../model/catalog-contract'
function data(value: unknown, status: number): unknown {
  if (!value || typeof value !== 'object' || !('success' in value) || value.success !== true || !('data' in value)) throw new ApiError('Dữ liệu dịch vụ không đúng định dạng.', status)
  return value.data
}
function record<T extends { id: string }>(value: unknown, status: number, request = false): T {
  if (!value || typeof value !== 'object' || !('id' in value) || typeof value.id !== 'string' || !('status' in value) || typeof value.status !== 'string'
    || (!request && (!('name' in value) || typeof value.name !== 'string' || !('code' in value) || typeof value.code !== 'string' || !('type' in value) || typeof value.type !== 'string' || !('price' in value) || (value.price !== null && (typeof value.price !== 'number' || !Number.isFinite(value.price)))))
    || (request && (!('serviceId' in value) || typeof value.serviceId !== 'string' || !('quantity' in value) || !Number.isSafeInteger(value.quantity) || (value.quantity as number) < 1
      || ('scheduleId' in value && value.scheduleId != null && (typeof value.scheduleId !== 'string' || !value.scheduleId))
      || ('unitPriceSnapshot' in value && value.unitPriceSnapshot != null && (typeof value.unitPriceSnapshot !== 'number' || !Number.isFinite(value.unitPriceSnapshot) || value.unitPriceSnapshot < 0))
      || ('currencySnapshot' in value && value.currencySnapshot != null && (typeof value.currencySnapshot !== 'string' || !/^[A-Z]{3}$/.test(value.currencySnapshot)))))) throw new ApiError('Không đọc được thông tin dịch vụ.', status)
  if (!request && (
    ['durationMinutes','advanceNoticeMinutes'].some(key => { const number = (value as Record<string, unknown>)[key]; return number != null && (!Number.isSafeInteger(number) || Number(number) < (key === 'durationMinutes' ? 1 : 0)) })
    || !validOperatingWindows((value as Record<string,unknown>).operatingWindows)
    || ((value as Record<string,unknown>).operatingPeriods != null && (!Array.isArray((value as Record<string,unknown>).operatingPeriods) || !((value as Record<string,unknown>).operatingPeriods as unknown[]).every(period=>['DAYTIME','EVENING','NIGHTTIME'].includes(String(period)))))
    ||
    ['canBuyPreCruise', 'canBuyOnboard', 'canSellIndependently', 'requiresSchedule'].some(key => {
      const flag = (value as Record<string, unknown>)[key]
      return flag != null && typeof flag !== 'boolean'
    })
    || ('unitCode' in value && value.unitCode != null && typeof value.unitCode !== 'string')
    || ('preCruiseUsagePolicy' in value && value.preCruiseUsagePolicy != null && !['UNLIMITED', 'PER_DAY', 'PER_CRUISE'].includes(String(value.preCruiseUsagePolicy)))
    || ('preCruiseUsageLimit' in value && value.preCruiseUsageLimit != null && (!Number.isSafeInteger(value.preCruiseUsageLimit) || Number(value.preCruiseUsageLimit) < 1))
    || ('usageTimeZone' in value && value.usageTimeZone != null && typeof value.usageTimeZone !== 'string')
  )) throw new ApiError('Cấu hình dịch vụ không hợp lệ.', status)
  if (request && (
    ('fareBenefitSnapshotId' in value && value.fareBenefitSnapshotId != null && typeof value.fareBenefitSnapshotId !== 'string')
    || ('fulfillmentUnitCode' in value && value.fulfillmentUnitCode != null && typeof value.fulfillmentUnitCode !== 'string')
    || ('fulfilledQuantity' in value && value.fulfilledQuantity != null && (!Number.isSafeInteger(value.fulfilledQuantity) || Number(value.fulfilledQuantity) < 0))
    || ('usageMode' in value && value.usageMode != null && !['LEGACY', 'PRE_CRUISE', 'ONBOARD'].includes(String(value.usageMode)))
    || ('usagePolicySnapshot' in value && value.usagePolicySnapshot != null && !['UNLIMITED', 'PER_DAY', 'PER_CRUISE'].includes(String(value.usagePolicySnapshot)))
    || ('usageLimitSnapshot' in value && value.usageLimitSnapshot != null && (!Number.isSafeInteger(value.usageLimitSnapshot) || Number(value.usageLimitSnapshot) < 1))
    || ('usageTimeZoneSnapshot' in value && value.usageTimeZoneSnapshot != null && typeof value.usageTimeZoneSnapshot !== 'string')
  )) throw new ApiError('Dữ liệu thực hiện dịch vụ không hợp lệ.', status)
  const row=value as Record<string,unknown>
  if (request && (['serviceName', 'passengerName', 'bookingReference', 'cruiseName', 'shipName', 'location', 'unitCode'].some(key => row[key] != null && typeof row[key] !== 'string')
    || ['scheduledStart', 'scheduledEnd', 'noShowAt'].some(key => row[key] != null && (typeof row[key] !== 'string' || !Number.isFinite(Date.parse(row[key] as string))))))
    throw new ApiError('Chưa đọc được thời gian hoặc nội dung công việc phục vụ.', status)
  if(!request&&(row.requiresSchedule!=null&&typeof row.requiresSchedule!=='boolean'||['categoryId','categoryName','unitCode','applicabilityScope'].some(key=>row[key]!=null&&typeof row[key]!=='string')))throw new ApiError('Cấu hình lịch, nhóm hoặc đơn vị dịch vụ không hợp lệ.',status)
  return value as T
}
function list<T extends { id: string }>(value: unknown, status: number, request = false): T[] {
  const rows = data(value, status)
  if (!Array.isArray(rows)) throw new ApiError('Danh sách dịch vụ không đúng định dạng.', status)
  return rows.map(row => record<T>(row, status, request))
}
const endpoint = (kind: string, id?: string) => '/servicepackage/' + kind + (id ? '/' + encodeURIComponent(id) : '')
export type BenefitKind = 'services' | 'activities' | 'excursions'
export type BenefitRow = PackageComponent
export type PackageAssignment = { bookingPassengerId: string; packageId: string; agreedPrice: number; currency: string; assignedAt: string }
function assignment(value: unknown, status: number): PackageAssignment {
  if (!value || typeof value !== 'object' || !('bookingPassengerId' in value) || typeof value.bookingPassengerId !== 'string' || !('packageId' in value) || typeof value.packageId !== 'string' || !('agreedPrice' in value) || typeof value.agreedPrice !== 'number' || !Number.isFinite(value.agreedPrice) || !('currency' in value) || typeof value.currency !== 'string' || !('assignedAt' in value) || typeof value.assignedAt !== 'string') throw new ApiError('Không đọc được phân bổ gói.', status)
  return value as PackageAssignment
}
export const servicePackageApi = {
  assignments: (bookingId?: string, signal?: AbortSignal): Promise<PackageAssignment[]> => apiRequestRaw(endpoint('package-assignments'), (value, status) => {
    const rows = data(value, status); if (!Array.isArray(rows)) throw new ApiError('Danh sách phân bổ gói không đúng định dạng.', status)
    return rows.map(row => assignment(row, status))
  }, { query: { bookingId }, signal }),
  assignment: (bookingPassengerId: string, signal?: AbortSignal) => apiRequestRaw(endpoint('package-assignments', bookingPassengerId), (value, status) => {
    const row = assignment(data(value, status), status)
    if (row.bookingPassengerId !== bookingPassengerId) throw new ApiError('Phân bổ không thuộc hành khách đã chọn.', status)
    return row
  }, { signal }),
  changeAssignment: (bookingPassengerId: string, tourPackageId: string, method: 'POST' | 'PUT' | 'DELETE') => apiRequestRaw(endpoint('package-assignments', bookingPassengerId), (value, status) => {
    if (method === 'DELETE') { if (status !== 204) throw new ApiError('Chưa xác nhận được kết quả gỡ gói.', status); return }
    const row = assignment(data(value, status), status)
    if (row.bookingPassengerId !== bookingPassengerId || row.packageId !== tourPackageId) throw new ApiError('Phản hồi phân bổ không khớp yêu cầu.', status)
    return row
  }, { method, body: method === 'DELETE' ? undefined : { tourPackageId } }),
  saveRequest: (draft: { serviceId: string; bookingPassengerId?: string; serviceScheduleId?: string; idempotencyKey?: string; quantity: number; note: string }, id?: string) => apiRequestRaw(endpoint('requests', id), (value, status) => record<ServiceRequest>(data(value, status), status, true), { method: id ? 'PUT' : 'POST', body: id ? { quantity: draft.quantity, note: draft.note.trim() || null } : { serviceId: draft.serviceId, bookingPassengerId: draft.bookingPassengerId || null, serviceScheduleId: draft.serviceScheduleId || undefined, idempotencyKey: draft.idempotencyKey, quantity: draft.quantity, note: draft.note.trim() || null } }),
  requestEntitlement:(id:string,signal?:AbortSignal)=>apiRequestRaw(endpoint('requests',id)+'/fare-entitlement',(value,status)=>{const result=data(value,status);if(!result||typeof result!=='object'||!('operationId'in result)||result.operationId!==id||!('entitlement'in result))throw new ApiError('Quyền lợi không khớp yêu cầu.',status);return result.entitlement==null?null:decodeEntitlement(result.entitlement)},{signal}),
  requestAction: (id: string, action: 'assign' | 'accept' | 'reject' | 'start' | 'complete' | 'cancel', payload?: { fulfilledQuantity?: number; unitCode?: string; assignedUserId?: string }) => apiRequestRaw(endpoint('requests', id) + (action === 'cancel' ? '/cancel' : '/actions/' + action), (value, status) => {const result=record<ServiceRequest>(data(value,status),status,true);if(result.id!==id||action==='complete'&&(result.status!=='COMPLETED'||payload?.fulfilledQuantity!=null&&(result.fulfilledQuantity!==payload.fulfilledQuantity||result.fulfillmentUnitCode!==payload.unitCode))||action==='assign'&&payload?.assignedUserId&&result.assignedUserId!==payload.assignedUserId)throw new ApiError('Chưa xác nhận đúng kết quả thao tác yêu cầu.',status);return result}, { method: 'POST', body: payload }),
  components: (id: string, kind: BenefitKind, signal?: AbortSignal): Promise<BenefitRow[]> => apiRequestRaw(endpoint('packages', id) + '/' + kind, (value, status) => {
    return decodePackageComponents(data(value, status), kind)
  }, { signal }),
  benefitOptions: (kind: BenefitKind, signal?: AbortSignal): Promise<{ id: string; name: string }[]> => apiRequestRaw(kind === 'excursions' ? '/shore-excursions' : kind === 'activities' ? '/activities' : endpoint('services'), (value, status) => {
    const rows = kind === 'excursions' ? value : data(value, status)
    const id = kind === 'excursions' ? 'shoreExcursionId' : 'id', name = kind === 'excursions' ? 'excursionName' : 'name'
    if (!Array.isArray(rows) || rows.some(row => !row || typeof row[id] !== 'string' || !row[id] || typeof row[name] !== 'string' || !row[name])) throw new ApiError('Không đọc được danh mục thành phần.', status)
    return rows.map(row => ({ id: row[id], name: row[name] }))
  }, { signal }),
  changeBenefit: (id: string, kind: BenefitKind, entityId: string, method: 'POST' | 'PUT' | 'DELETE', benefitType: 'INCLUDED' | 'OPTIONAL') => apiRequestRaw(endpoint('packages', id) + '/' + kind + '/' + encodeURIComponent(entityId), (value, status) => {
    if (method === 'DELETE') { if (status !== 204) throw new ApiError('Chưa xác nhận được kết quả gỡ quyền lợi.', status); return }
    const row = data(value, status)
    if (!row || typeof row !== 'object' || !('packageId' in row) || row.packageId !== id || !('benefitType' in row) || row.benefitType !== benefitType) throw new ApiError('Phản hồi quyền lợi không khớp yêu cầu.', status)
  }, { method, body: method === 'DELETE' ? undefined : { benefitType } }),
  save: (kind: CatalogKind, draft: CatalogDraft, id?: string) => apiRequestRaw(endpoint(kind, id), (value, status) => record<CatalogItem>(data(value, status), status), { method: id ? 'PUT' : 'POST', body: serializeCatalogDraft(kind, draft) }),
  remove: (kind: CatalogKind, id: string) => apiRequestRaw(endpoint(kind, id), (_value, status) => { if (status !== 204) throw new ApiError('Chưa xác nhận được kết quả xóa.', status) }, { method: 'DELETE' }),
  status: (kind: CatalogKind, id: string, action: 'activate' | 'suspend' | 'deactivate' | 'discontinue') => apiRequestRaw(endpoint(kind, id) + (kind === 'products' ? '/status/' : '/') + action, (value, status) => record<CatalogItem>(data(value, status), status), { method: 'POST' }),
  list: (kind: CatalogKind, signal?: AbortSignal) => apiRequestRaw(endpoint(kind), (value, status) => list<CatalogItem>(value, status), { signal }),
  get: (kind: CatalogKind, id: string, signal?: AbortSignal) => apiRequestRaw(endpoint(kind, id), (value, status) => {const row=record<CatalogItem>(data(value,status),status);if(row.id!==id)throw new ApiError('Phản hồi không đúng danh mục đang xem.',status);return row}, { signal }),
  requests: (signal?: AbortSignal) => apiRequestRaw(endpoint('requests'), (value, status) => list<ServiceRequest>(value, status, true), { signal }),
  request: (id: string, signal?: AbortSignal) => apiRequestRaw(endpoint('requests', id), (value, status) => {const row=record<ServiceRequest>(data(value,status),status,true);if(row.id!==id)throw new ApiError('Phản hồi không đúng yêu cầu dịch vụ.',status);return row}, { signal }),
  availability: (id: string, signal?: AbortSignal) => apiRequestRaw(endpoint('services', id) + '/availability', (value, status) => {
    const dto = data(value, status)
    if (!dto || typeof dto !== 'object' || !('available' in dto) || typeof dto.available !== 'boolean') throw new ApiError('Không đọc được khả năng đáp ứng dịch vụ.', status)
    return dto as { serviceId: string; requestedQuantity: number; available: boolean }
  }, { query: { quantity: 1 }, signal }),
  benefits: (id: string, signal?: AbortSignal) => apiRequestRaw(endpoint('packages', id) + '/benefits', (value, status) => {
    const dto = data(value, status)
    if (!dto || typeof dto !== 'object' || !('packageInfo' in dto) || !('services' in dto) || !Array.isArray(dto.services) || !('activities' in dto) || !Array.isArray(dto.activities) || !('excursions' in dto) || !Array.isArray(dto.excursions)) throw new ApiError('Không đọc được quyền lợi gói dịch vụ.', status)
    if (record<CatalogItem>(dto.packageInfo, status).id !== id) throw new ApiError('Quyền lợi không thuộc gói đã chọn.', status)
    for (const kind of ['services', 'activities', 'excursions'] as const) decodePackageComponents(dto[kind], kind)
    validateEntitlements('entitlements' in dto ? dto.entitlements : null)
    return dto as Benefits
  }, { signal }),
}
