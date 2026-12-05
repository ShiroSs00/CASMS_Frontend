import type { PlanView } from '../api/mainflow-api'
import { crmV3Stages } from './crm-v3-workflow'

export type SaleScope = 'WHOLE_CRUISE' | 'CABIN_ONLY'

export const saleScopeLabels: Record<SaleScope, string> = {
  WHOLE_CRUISE: 'Bán theo gói du thuyền',
  CABIN_ONLY: 'Bán phòng độc lập',
}

export function isInitialPlanSubmission(status: PlanView['planStatus']) {
  return status === 'DRAFT' || status === 'WITHDRAWN' || status === 'REVISION_REQUESTED'
}

export function supportsCommercialScope(plan: PlanView | null) {
  const request = plan?.staffingApproval
  return !!plan?.unifiedPackageReview && request?.workflowVersion === 'V3'
    && request.revision != null && (request.status === 'OPS_APPROVED' || crmV3Stages.some(([status]) => status === request.status))
}

export function submittedSaleScope(snapshot: unknown): SaleScope | null {
  if (!snapshot || typeof snapshot !== 'object' || !('plannedSaleScope' in snapshot)) return null
  const scope = snapshot.plannedSaleScope
  return scope === 'CABIN_ONLY' || scope === 'WHOLE_CRUISE' ? scope : null
}

export type CrmCommercialEvidence = {
  scope: SaleScope
  fareCount: number | null
  currency: string | null
  current: boolean
}

export function commercialSubmission(plan: PlanView, evidence?: CrmCommercialEvidence) {
  const blockers = plan.planBlockers
  if (!evidence || !isInitialPlanSubmission(plan.planStatus)) return { blockers, saleScope: undefined }
  const supported = supportsCommercialScope(plan)
  if (evidence.scope === 'WHOLE_CRUISE') return { blockers, saleScope: supported ? evidence.scope : undefined }
  if (!evidence.current || evidence.fareCount == null || evidence.currency == null) {
    return { blockers: [...blockers, 'CRM_COMMERCIAL_REFRESH_REQUIRED'], saleScope: undefined }
  }
  if (!supported || evidence.currency !== 'VND') return { blockers: [...blockers, 'CABIN_ONLY_V3_VND_REQUIRED'], saleScope: undefined }
  if (evidence.fareCount !== 0) return { blockers: [...blockers, 'CABIN_ONLY_FARE_SELECTION_NOT_ALLOWED'], saleScope: undefined }
  return { blockers: blockers.filter(code => code !== 'FARE_PLAN_SELECTION_REQUIRED'), saleScope: evidence.scope }
}
