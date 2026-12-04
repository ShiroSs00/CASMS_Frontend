import { useCallback } from 'react'
import { useLocation } from 'react-router'
import { useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { workspaceFromPathname } from '@/shared/routing'
import { cruiseApi } from '../api/cruise-api'
import { usePlanQuery } from './usePlanQuery'

/** A presentation guard; the server still validates every write and revision. */
export function useCruiseRegulationWriteAccess(cruiseId: string, knownStatus?: string) {
  const access = useSessionAccess()
  const crm = workspaceFromPathname(useLocation().pathname) === 'cruise-management'
  const needsRead = crm && Boolean(cruiseId) && knownStatus === undefined
  const core = useReadQuery(`regulation-cruise:${cruiseId}:${needsRead}`, useCallback(signal => needsRead ? cruiseApi.readRecord(cruiseId, signal) : Promise.resolve(null), [cruiseId, needsRead]))
  const plan = usePlanQuery(cruiseId, 'regulations', crm && Boolean(cruiseId) && access.has('CRUISE_READ'))
  const status = knownStatus ?? core.data?.status
  return !crm || Boolean(status === 'DRAFT' && (!needsRead || !core.loading && !core.refreshing && !core.error) && plan.data && !plan.loading && !plan.refreshing && !plan.error && ['DRAFT', 'WITHDRAWN', 'REVISION_REQUESTED'].includes(plan.data.planStatus))
}
