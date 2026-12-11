import { ApiError } from '@/shared/api'
import type { BaselineInsuranceIntent, InsuranceView, OptionalAddonMutationIntent } from './insurance-contract'

export type PendingInsurance =
  | { kind: 'baseline'; intent: BaselineInsuranceIntent }
  | { kind: 'optional'; intent: OptionalAddonMutationIntent }

export type PendingWorkflowReadback = {
  readonly intent: BaselineInsuranceIntent
  readonly confirmedView: InsuranceView
  readonly message: string
}

const key = (scope: string) => `casms:d04:insurance-pending:v1:${scope}`
const readbackKey = (scope: string) => `casms:d04:insurance-workflow-readback:v1:${scope}`

export function readInsurancePending(scope: string): PendingInsurance | null {
  if (typeof window === 'undefined') return null
  const raw = window.localStorage.getItem(key(scope))
  if (!raw) return null
  const p = JSON.parse(raw) as PendingInsurance
  if (!p?.intent || `${p.intent.actorId}:${p.intent.cruiseId}` !== scope || !['baseline', 'optional'].includes(p.kind)) {
    throw new ApiError(
      'Không đọc được yêu cầu bảo hiểm đang chờ đối chiếu. Liên hệ hỗ trợ trước khi lưu mới.',
      409,
      'INSURANCE_PENDING_INVALID',
    )
  }
  return p
}

export function persistInsurancePending(scope: string, pending: PendingInsurance): void {
  if (readInsurancePending(scope)) {
    throw new ApiError('Yêu cầu trước chưa được đối chiếu. Không gửi thêm thay đổi.', 409, 'INSURANCE_PENDING_EXISTS')
  }
  window.localStorage.setItem(key(scope), JSON.stringify(pending))
  if (!readInsurancePending(scope)) {
    throw new ApiError(
      'Chưa lưu được yêu cầu để đối chiếu. Vui lòng kiểm tra bộ nhớ trình duyệt.',
      409,
      'INSURANCE_PENDING_UNAVAILABLE',
    )
  }
}

export function clearInsurancePending(scope: string): void {
  if (typeof window === 'undefined') return
  window.localStorage.removeItem(key(scope))
}

export function readWorkflowReadbackPending(scope: string): PendingWorkflowReadback | null {
  if (typeof window === 'undefined') return null
  const raw = window.localStorage.getItem(readbackKey(scope))
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as PendingWorkflowReadback
    if (
      !parsed?.intent
      || !parsed?.confirmedView
      || `${parsed.intent.actorId}:${parsed.intent.cruiseId}` !== scope
      || typeof parsed.message !== 'string'
    ) {
      return null
    }
    return parsed
  } catch {
    return null
  }
}

export function persistWorkflowReadbackPending(scope: string, pending: PendingWorkflowReadback): void {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(readbackKey(scope), JSON.stringify(pending))
}

export function clearWorkflowReadbackPending(scope: string): void {
  if (typeof window === 'undefined') return
  window.localStorage.removeItem(readbackKey(scope))
}
