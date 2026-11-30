import { ApiError, apiRequest, apiRequestRaw } from '@/shared/api'
import {
  isUuid,
  normalizeDefinition,
  normalizeExcursion,
  normalizeExcursions,
  type ExcursionDefinitionStatus,
  type ExcursionRequest,
  type ExcursionStatus,
  type LifecycleAction,
  type ScheduleFromDefinitionRequest,
  type ShoreExcursionDefinition,
  type ShoreExcursionDefinitionRequest,
} from '../model/shore-excursion'

export type ExcursionFilters = { cruiseStopId?: string; supplierId?: string; status?: ExcursionStatus }
export type ExcursionDefinitionFilters = {
  destinationId?: string
  portId?: string
  supplierId?: string
  status?: ExcursionDefinitionStatus
  keyword?: string
}
const base = '/shore-excursions'
const definitionsBase = `${base}/definitions`
function path(id: string) {
  if (!isUuid(id)) throw new ApiError('ID chuyến tham quan không hợp lệ.', 0)
  return `${base}/${encodeURIComponent(id)}`
}
function definitionPath(id: string) {
  if (!isUuid(id)) throw new ApiError('ID danh mục tour không hợp lệ.', 0)
  return `${definitionsBase}/${encodeURIComponent(id)}`
}
function decoder<T>(normalize: (payload: unknown) => T) {
  return (payload: unknown, status: number): T => {
    try { return normalize(payload) } catch (error) {
      throw new ApiError(error instanceof Error ? error.message : 'Dữ liệu không hợp lệ.', status)
    }
  }
}
const excursion = decoder(normalizeExcursion)
export const shoreExcursionApi = {
  list: (filters: ExcursionFilters, signal?: AbortSignal) => apiRequestRaw(base, decoder(normalizeExcursions), { query: filters, signal }),
  get: (id: string, signal?: AbortSignal) => apiRequestRaw(path(id), excursion, { signal }),
  create: (body: ExcursionRequest, signal?: AbortSignal) => apiRequestRaw(base, excursion, { method: 'POST', body, signal }),
  update: (id: string, body: ExcursionRequest, signal?: AbortSignal) => apiRequestRaw(path(id), excursion, { method: 'PUT', body, signal }),
  remove: (id: string, signal?: AbortSignal) => apiRequestRaw(path(id), (_payload, status) => {
    if (status !== 204) throw new ApiError('Phản hồi xóa chuyến tham quan không đúng định dạng.', status)
  }, { method: 'DELETE', signal }),
  transition: (id: string, action: LifecycleAction, reason?: string, signal?: AbortSignal) => apiRequestRaw(`${path(id)}/${action}`, excursion, {
    method: 'PATCH', body: action === 'cancel' ? { reason } : undefined, signal,
  }),
  refreshCapacity: (id: string, signal?: AbortSignal) => apiRequestRaw(`${path(id)}/refresh-capacity`, excursion, { method: 'PATCH', signal }),
  availability: (id: string, participants: number, signal?: AbortSignal) => apiRequestRaw(`${path(id)}/availability`, excursion, { query: { participants }, signal }),
  validate: (id: string, signal?: AbortSignal) => apiRequestRaw(`${path(id)}/validate`, decoder((payload) => {
    if (!payload || typeof payload !== 'object' || !('message' in payload) || typeof payload.message !== 'string') throw new Error('Kết quả kiểm tra không đúng định dạng.')
    return payload.message
  }), { method: 'POST', signal }),
  async listDefinitions(filters: ExcursionDefinitionFilters, signal?: AbortSignal): Promise<ShoreExcursionDefinition[]> {
    const items: ShoreExcursionDefinition[] = []
    for (let page = 0, totalPages = 1; page < totalPages; page++) {
      const data = await apiRequest<{ content: unknown[]; totalPages: number }>(definitionsBase, {
        query: { ...filters, page, size: 100 },
        signal,
      })
      if (!data || !Array.isArray(data.content) || !Number.isSafeInteger(data.totalPages)) {
        throw new ApiError('Danh sách danh mục tour trên bờ không đúng định dạng.', 502)
      }
      items.push(...data.content.map(normalizeDefinition))
      totalPages = data.totalPages
    }
    return items
  },
  async getDefinition(id: string, signal?: AbortSignal): Promise<ShoreExcursionDefinition> {
    const data = await apiRequest<unknown>(definitionPath(id), { signal })
    return normalizeDefinition(data)
  },
  async createDefinition(body: ShoreExcursionDefinitionRequest, signal?: AbortSignal): Promise<ShoreExcursionDefinition> {
    const data = await apiRequest<unknown>(definitionsBase, { method: 'POST', body, signal })
    return normalizeDefinition(data)
  },
  async updateDefinition(id: string, body: ShoreExcursionDefinitionRequest, signal?: AbortSignal): Promise<ShoreExcursionDefinition> {
    const data = await apiRequest<unknown>(definitionPath(id), { method: 'PUT', body, signal })
    return normalizeDefinition(data)
  },
  async changeDefinitionStatus(id: string, status: ExcursionDefinitionStatus, signal?: AbortSignal): Promise<ShoreExcursionDefinition> {
    const data = await apiRequest<unknown>(`${definitionPath(id)}/status`, { method: 'PATCH', body: { status }, signal })
    return normalizeDefinition(data)
  },
  createFromDefinition: (body: ScheduleFromDefinitionRequest, signal?: AbortSignal) =>
    apiRequestRaw(`${base}/from-definition`, excursion, { method: 'POST', body, signal }),
  linkDefinitionDestination: (id: string, destinationId: string, signal?: AbortSignal) =>
    apiRequestRaw(
      `${definitionsBase}/${encodeURIComponent(id)}/destination`,
      (payload, status) => {
        if (status >= 400) throw new ApiError('Chưa cập nhật được điểm đến.', status)
        return payload
      },
      { method: 'PATCH', body: { destinationId }, signal },
    ),
}
