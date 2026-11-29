import { storedAssetPath } from '@/shared/lib/stored-design-asset'
export { storedAssetPath } from '@/shared/lib/stored-design-asset'
import { shipModelErrorMessage } from '@/shared/api/ship-model-errors'
import { apiRequest, ApiError } from '@/shared/api'
import type { ShipDto } from '../api/dto'
import type { ShipDesignMetadata } from '../model/types'

export type TypeStatus = 'ACTIVE' | 'INACTIVE'
export type StoredDesign = { modelKey: string; assetVersion: string }
export type ShipType = StoredDesign & {
  shipTypeId: string
  code: string
  name: string
  status: TypeStatus
  manufacturerName: string
  engineType: string
  totalCapacity: number
  totalDecks: number
  lengthMeters: number
  beamMeters: number
  shipCount: number
  manufacturingMetadata?: ShipDesignMetadata | null
}
export type Page<T> = { content: T[]; number: number; size: number; totalElements: number; totalPages: number }
export type EditableProfile = {
  imoNumber?: string
  deliveryDate?: string
  registrationCountry?: string
  registrationNumber?: string
  classificationSociety?: string
  classificationDate?: string
  classificationExpiryDate?: string
  certificateReferences?: string[]
  warrantyReferences?: string[]
  maintenanceReferences?: string[]
}
export type OperationalProfile = EditableProfile & ShipDesignMetadata
export type ProvisionPayload = { shipName: string; profile: EditableProfile | null }
export type PendingProvision = { typeId: string; key: string; payload: ProvisionPayload }
export type MaintenanceDraft = { work: string; performedOn: string; result: string; notes: string; documentReferences: string[] }
export type MaintenanceRecord = { recordId: string; data: MaintenanceDraft; recordedAt: string; recordedBy: string }
export type ProfileChange = { revision: number; previousProfile: OperationalProfile | null; profile: OperationalProfile | null; changedAt: string; changedBy: string | null }
export type DesignManifest = {
  modelId: string; name?: string; shipManufacturerName?: string; engineType?: string
  passengerCapacity?: number; deckCount?: number; length?: number; beam?: number
  manufacturerShipCode?: unknown; shipyard?: unknown; buildCountry?: unknown; buildYear?: unknown
  shipTypeManufacturingIssues?: string[]
  assets: { full?: string; exterior?: string }; decks: unknown[]; cabins: unknown[]
}

const part = encodeURIComponent
const typePath = (id: string) => '/ship-types/' + part(id)
const profilePath = (id: string) => '/ships/' + part(id) + '/operational-profile'
const bundlePath = (key: string) => '/ship-model-assets/' + part(key)
const designBody = ({ modelKey, assetVersion }: StoredDesign): StoredDesign => ({ modelKey, assetVersion })

export const shipTypesApi = {
  list: (page: number, q: string, status: TypeStatus | undefined, signal?: AbortSignal) =>
    apiRequest<Page<ShipType>>('/ship-types', { query: { page, size: 20, q: q || undefined, status, sort: 'code,asc' }, signal }),
  detail: (id: string, signal?: AbortSignal) => apiRequest<ShipType>(typePath(id), { signal }),
  ships: (id: string, page: number, signal?: AbortSignal) =>
    apiRequest<Page<ShipDto>>(typePath(id) + '/ships', { query: { page, size: 20 }, signal }),
  async upload(modelKey: string, bundle: File) {
    const form = new FormData()
    form.append('modelKey', modelKey)
    form.append('bundle', bundle)
    const stored = await apiRequest<StoredDesign>('/ship-model-assets', { method: 'POST', body: form, timeoutMs: 180000 })
    if (stored?.modelKey !== modelKey || !stored.assetVersion) {
      throw new Error('Backend chưa trả phiên bản gói. Kiểm tra kết nối và tải lại cùng tệp ZIP.')
    }
    return designBody(stored)
  },
  async preview(design: StoredDesign, signal?: AbortSignal) {
    const manifest = await apiRequest<DesignManifest>(bundlePath(design.modelKey) + '/preview', {
      query: { assetVersion: design.assetVersion }, signal,
    })
    if (manifest?.modelId !== design.modelKey || !manifest.assets?.full
      || !Array.isArray(manifest.decks) || !Array.isArray(manifest.cabins)) {
      throw new Error('Manifest không khớp gói mô hình đã chọn.')
    }
    storedAssetPath(design, manifest.assets.full)
    return manifest
  },
  create: (design: StoredDesign) => apiRequest<ShipType>('/ship-types/from-stored', { method: 'POST', body: designBody(design) }),
  replace: (id: string, design: StoredDesign) => apiRequest<ShipType>(typePath(id) + '/model', { method: 'PUT', body: designBody(design) }),
  setStatus: (id: string, status: TypeStatus) => apiRequest<ShipType>(typePath(id) + '/status', { method: 'PATCH', query: { status } }),
  remove: (id: string) => apiRequest<void>(typePath(id), { method: 'DELETE' }),
  provision: (attempt: PendingProvision) => apiRequest<ShipDto>(typePath(attempt.typeId) + '/ships', {
    method: 'POST', body: attempt.payload, idempotencyKey: attempt.key, timeoutMs: 180000,
  }),
  result: (attempt: PendingProvision) =>
    apiRequest<ShipDto>(typePath(attempt.typeId) + '/ships/provisioning/' + part(attempt.key)),
  profile: (id: string, signal?: AbortSignal) => apiRequest<OperationalProfile | null>(profilePath(id), { signal }),
  saveProfile: (id: string, profile: EditableProfile) =>
    apiRequest<OperationalProfile>(profilePath(id), { method: 'PUT', body: profile }),
  rename: (id: string, shipName: string) =>
    apiRequest<ShipDto>('/ships/' + part(id) + '/name', { method: 'PATCH', body: { shipName } }),
  history: (id: string, before?: number, signal?: AbortSignal) => apiRequest<ProfileChange[]>(profilePath(id) + '/history', { query: { before }, signal }),
  maintenance: (id: string, before?: string, signal?: AbortSignal) => apiRequest<MaintenanceRecord[]>('/ships/' + part(id) + '/maintenance-records', { query: { before }, signal }),
  recordMaintenance: (id: string, recordId: string, data: MaintenanceDraft) =>
    apiRequest<MaintenanceRecord>('/ships/' + part(id) + '/maintenance-records/' + part(recordId), { method: 'PUT', body: data }),
}

export function unknownOutcome(error: unknown) {
  return !(error instanceof ApiError) || error.status === 0 || error.status === 408 || error.status >= 500
}

export function missingProvisionResult(error: unknown, key: string) {
  return error instanceof ApiError && error.status === 404 && error.code === 'RESOURCE_NOT_FOUND'
    && error.serverMessage === 'Ship provisioning result not found with id: ' + key
}

export function provisionedShipId(ship: ShipDto) {
  if (!ship?.shipId || !ship.shipCode) throw new Error('Phản hồi chưa có mã và ID tàu. Kiểm tra lại kết quả tạo tàu.')
  return ship.shipId
}

export function shipError(error: unknown): string {
  if (!(error instanceof ApiError)) return error instanceof Error ? error.message : 'Không thực hiện được yêu cầu.'
  const fallback = shipModelErrorMessage('/ship-types', error.serverMessage || error.message) || error.message
  switch (error.code) {
    case 'SHIP_TYPE_INACTIVE': return 'Loại tàu đã ngừng sử dụng. Chọn một loại đang hoạt động.'
    case 'SHIP_TYPE_CODE_CONFLICT': return 'Mã loại này đã có phiên bản khác. Mở chi tiết loại tàu để cập nhật phiên bản.'
    case 'SHIP_TYPE_DESIGN_MISMATCH': return 'Gói thay thế phải có cùng mã thiết kế.'
    case 'SHIP_TYPE_IN_USE': return 'Loại tàu đang được sử dụng. Có thể ngừng sử dụng loại trong trang chi tiết.'
    case 'IDEMPOTENCY_CONFLICT': return 'Mã xác nhận đã được dùng cho dữ liệu khác. Kiểm tra tàu đã tạo trước khi bắt đầu thao tác mới.'
    case 'DUPLICATE_RESOURCE': return 'Số IMO hoặc số đăng ký đã được sử dụng. Kiểm tra thông tin hồ sơ.'
    case 'DATA_INTEGRITY_VIOLATION': return 'Dữ liệu xung đột với ràng buộc hệ thống. Kiểm tra mã đối tượng trong thiết kế, số IMO và số đăng ký.'
    case 'VALIDATION_FAILED': {
      const messages = error.details && typeof error.details === 'object' ? Object.values(error.details).filter(value => typeof value === 'string') : []
      return messages.length ? messages.join(' · ') : 'Thông tin chưa hợp lệ. Kiểm tra các trường và thử lại.'
    }
    case 'INVALID_DELIVERY_DATE': return 'Ngày bàn giao không hợp lệ (không được trước ngày đưa tàu vào sử dụng).'
    case 'DELIVERY_DATE_LOCKED': return 'Không thể thay đổi ngày bàn giao khi tàu đã phát sinh hoạt động.'
    case 'IMO_LOCKED': return 'Không thể thay đổi số IMO khi tàu đã được xác minh đưa vào khai thác.'
    case 'SHIP_CLASSIFICATION_EXPIRED': return 'Đăng kiểm tàu đã hết hạn. Vui lòng gia hạn hồ sơ đăng kiểm trước khi đưa tàu vào khai thác.'
    case 'SHIP_OPERATIONAL_PROFILE_INCOMPLETE': return 'Nhập đầy đủ ngày bàn giao, thông tin đăng ký và đăng kiểm. Tài liệu tham chiếu không bắt buộc.'
    case 'SHIP_OPERATIONAL_PROFILE_INVALID': return 'Hồ sơ vận hành không hợp lệ. Kiểm tra số IMO, quốc gia, ngày và thông tin đăng kiểm.'
    case 'SHIP_TYPE_FIELD_INVALID': return 'Thiết kế thiếu thông tin hoặc có giá trị không hợp lệ: ' + ((error.details as { field?: string })?.field ?? 'manifest.json') + '.'
    case 'SHIP_CLASSIFICATION_EXPIRES_BEFORE_CRUISE_END': return fallback
    case 'SHIP_MODEL_IMPORT_REJECTED': return 'Thiết kế có dữ liệu chưa hợp lệ. Kiểm tra các lỗi bên dưới.'
  }
  if (error.status === 403) return 'Tài khoản của bạn không có quyền thực hiện thao tác này.'
  if (error.status === 410) return 'Thao tác này đã được thay thế. Mở luồng quản lý loại tàu để tiếp tục.'
  if (error.status >= 500) return 'Hệ thống chưa xử lý được yêu cầu. Kiểm tra kết quả trước khi gửi lại.'
  return fallback
}

export function importIssues(error: unknown): { objectIdentifier?: string; message: string }[] {
  if (!(error instanceof ApiError) || error.code !== 'SHIP_MODEL_IMPORT_REJECTED') return []
  const issues = (error.details as { issues?: unknown } | undefined)?.issues
  const labels: Record<string, string> = {
    INVALID_DECK_ID: 'Mã boong bị thiếu hoặc trùng.', INVALID_DECK_NUMBER: 'Số boong không hợp lệ.',
    INVALID_CABIN_ID: 'Mã cabin bị thiếu hoặc trùng.', UNKNOWN_DECK: 'Cabin tham chiếu boong chưa được nhập.',
    MANIFEST_GLB_MISMATCH: 'Thông tin đối tượng trong GLB không khớp manifest.json.',
    INVALID_CABIN_TYPE: 'Hạng cabin bị thiếu hoặc chưa được hỗ trợ.', INVALID_CAPACITY: 'Sức chứa cabin phải lớn hơn 0.',
    INVALID_CABINTYPE: 'Thiếu hạng cabin trong manifest.json.', INVALID_CABINNUMBER: 'Thiếu số cabin trong manifest.json.',
    INVALID_DECKID: 'Thiếu mã boong trong manifest.json.', INVALID_DECKNUMBER: 'Số boong trong GLB bị thiếu hoặc không hợp lệ.',
    INVALID_SIZE: 'Kích thước cabin phải gồm ba số lớn hơn 0.', INVALID_TRANSLATION: 'Tọa độ cabin phải gồm ba số hợp lệ.',
    INVALID_NAME: 'Thiếu tên đối tượng trong manifest.json.', INVALID_KIND: 'Thiếu loại khu vực trong manifest.json.',
    MISSING_ACCESSIBILITY: 'Cabin thiếu thông tin hỗ trợ tiếp cận.', INVALID_AREA_NAME: 'Tên khu vực vượt quá 200 ký tự.',
    INVALID_AREA_SIZE: 'Kích thước khu vực phải lớn hơn 0.', INVALID_AREA_TRANSFORM: 'Tọa độ khu vực không hợp lệ.',
  }
  return Array.isArray(issues) ? issues.filter(item => item && typeof item.message === 'string').map(item => ({
    objectIdentifier: item.objectIdentifier,
    message: labels[item.errorCode] || shipModelErrorMessage('/ship-model-assets', item.message) || item.message,
  })) : []
}
