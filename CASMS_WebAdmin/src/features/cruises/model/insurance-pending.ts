import { ApiError } from '@/shared/api'
import type { BaselineInsuranceIntent, OptionalAddonMutationIntent } from './insurance-contract'
export type PendingInsurance = { kind: 'baseline'; intent: BaselineInsuranceIntent } | { kind: 'optional'; intent: OptionalAddonMutationIntent }
const key = (scope: string) => `casms:d04:insurance-pending:v1:${scope}`
export function readInsurancePending(scope: string): PendingInsurance | null {
  if (typeof window === 'undefined') return null
  const raw = window.localStorage.getItem(key(scope))
  if (!raw) return null
  const p = JSON.parse(raw) as PendingInsurance
  if (!p?.intent || `${p.intent.actorId}:${p.intent.cruiseId}` !== scope || !['baseline','optional'].includes(p.kind)) throw new ApiError('Không đọc được yêu cầu bảo hiểm đang chờ đối chiếu. Liên hệ hỗ trợ trước khi lưu mới.',409,'INSURANCE_PENDING_INVALID')
  return p
}
export function persistInsurancePending(scope: string, pending: PendingInsurance): void {
  if (readInsurancePending(scope)) throw new ApiError('Yêu cầu trước chưa được đối chiếu. Không gửi thêm thay đổi.',409,'INSURANCE_PENDING_EXISTS')
  window.localStorage.setItem(key(scope), JSON.stringify(pending))
  if (!readInsurancePending(scope)) throw new ApiError('Chưa lưu được yêu cầu để đối chiếu. Vui lòng kiểm tra bộ nhớ trình duyệt.',409,'INSURANCE_PENDING_UNAVAILABLE')
}
export function clearInsurancePending(scope: string): void { window.localStorage.removeItem(key(scope)) }
