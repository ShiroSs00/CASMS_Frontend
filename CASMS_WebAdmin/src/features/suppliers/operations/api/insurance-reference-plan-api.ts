import { ApiError, apiRequest } from '@/shared/api/client'
import {
  decodeInsuranceReferencePlan,
  type InsuranceReferencePlan,
  type InsuranceReferencePlanInput,
} from '../model/insurance-reference-plan'

const encode = (value: string) => encodeURIComponent(value)
const basePath = (supplierId: string) => `/suppliers/${encode(supplierId)}/insurance-plans`

export const insuranceReferencePlanApi = {
  async list(supplierId: string, signal?: AbortSignal): Promise<InsuranceReferencePlan[]> {
    const raw = await apiRequest<unknown>(basePath(supplierId), { signal })
    if (!Array.isArray(raw)) {
      throw new ApiError('Danh sách gói bảo hiểm tham chiếu từ máy chủ không hợp lệ.', 502)
    }
    return raw.map((item) => decodeInsuranceReferencePlan(item, supplierId))
  },

  async detail(supplierId: string, planCode: string, signal?: AbortSignal): Promise<InsuranceReferencePlan> {
    const raw = await apiRequest<unknown>(`${basePath(supplierId)}/${encode(planCode)}`, { signal })
    return decodeInsuranceReferencePlan(raw, supplierId)
  },

  async create(supplierId: string, body: InsuranceReferencePlanInput): Promise<InsuranceReferencePlan> {
    const raw = await apiRequest<unknown>(basePath(supplierId), { method: 'POST', body })
    return decodeInsuranceReferencePlan(raw, supplierId)
  },

  async update(
    supplierId: string,
    planCode: string,
    body: InsuranceReferencePlanInput & { expectedRevision: number },
  ): Promise<InsuranceReferencePlan> {
    const raw = await apiRequest<unknown>(`${basePath(supplierId)}/${encode(planCode)}`, { method: 'PUT', body })
    return decodeInsuranceReferencePlan(raw, supplierId)
  },

  async retire(supplierId: string, planCode: string, expectedRevision: number): Promise<InsuranceReferencePlan> {
    const raw = await apiRequest<unknown>(`${basePath(supplierId)}/${encode(planCode)}/retire`, {
      method: 'POST',
      body: { expectedRevision },
    })
    return decodeInsuranceReferencePlan(raw, supplierId)
  },

  async deleteUnused(supplierId: string, planCode: string, expectedRevision: number): Promise<void> {
    await apiRequest<void>(`${basePath(supplierId)}/${encode(planCode)}`, {
      method: 'DELETE',
      query: { expectedRevision: String(expectedRevision) },
    })
  },
}
