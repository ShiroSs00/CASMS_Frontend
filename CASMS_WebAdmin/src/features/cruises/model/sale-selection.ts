import { submittedSaleScope } from './crm-commercial-scope'
import type { SaleScope } from './sale-reconciliation'

export function approvedUnifiedSaleScope(snapshot: unknown): SaleScope | null {
  const scope = submittedSaleScope(snapshot)
  if (scope) return scope
  if (!snapshot || typeof snapshot !== 'object' || 'plannedSaleScope' in snapshot) return null
  return 'packageEvidence' in snapshot && Array.isArray(snapshot.packageEvidence) && snapshot.packageEvidence.length > 0
    ? 'WHOLE_CRUISE' : null
}

export function requiresCruisePackages(unified: boolean | undefined, scope: string, cabinOnlyPermitted: boolean | null | undefined) {
  if (unified === true) return scope !== 'CABIN_ONLY'
  return !(unified === false && scope === 'CABIN_ONLY' && cabinOnlyPermitted === true)
}
