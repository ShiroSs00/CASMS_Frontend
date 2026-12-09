import { useCallback } from 'react'
import { useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { getInsurancePlanOptions } from '../api/insurance-api'
import { isValidRiskLevel, isValidUuid, type InsuranceRiskLevel } from '../model/insurance-contract'
import type { InsurancePlanPurpose } from '../model/insurance-plan-options'
export function useInsurancePlanOptions(cruiseId: string, supplierId: string, purpose: InsurancePlanPurpose, risk: '' | InsuranceRiskLevel, context: string, enabled: boolean) {
  const access = useSessionAccess()
  const canRead = enabled && access.status === 'ready' && access.roles.includes('FINANCE_OFFICER') && access.canDo('SUPPLIER_READ') && isValidUuid(supplierId) && isValidRiskLevel(risk)
  const contextKey = JSON.stringify([access.userId,cruiseId,supplierId,purpose,risk,context,canRead])
  const query = useReadQuery(contextKey, useCallback(signal => canRead ? getInsurancePlanOptions(cruiseId,supplierId,purpose,risk as InsuranceRiskLevel,signal) : Promise.resolve(null),[canRead,cruiseId,supplierId,purpose,risk]))
  const verified = canRead && !query.loading && !query.refreshing && !query.stale && !query.error && Array.isArray(query.data)
  return { ...query, contextKey, canRead, verified, options: verified ? query.data ?? [] : [] }
}
