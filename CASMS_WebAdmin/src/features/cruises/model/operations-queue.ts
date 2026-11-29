import type { PlanView } from '../api/mainflow-api'
import { uniqueConditionCodes } from './operations-issues'

export type QueueMode = 'tour-dossiers' | 'section-groups' | 'port-fees' | 'planning-tasks'
export type QueueFilter = 'pending' | 'reviewed' | 'returned'
export function queueSelection(params: URLSearchParams) {
  const mode = params.get('mode'), filter = params.get('filter')
  return {
    mode: (['tour-dossiers', 'section-groups', 'port-fees', 'planning-tasks'].includes(mode ?? '') ? mode : 'tour-dossiers') as QueueMode,
    filter: (['pending', 'reviewed', 'returned'].includes(filter ?? '') ? filter : 'pending') as QueueFilter,
  }
}

/** Null means the queue has never been read; zero is reserved for a completed read. */
export function queueCount(data: readonly unknown[] | null, loading: boolean, error: Error | null, pending: number, unit: string) {
  if (error) return 'Chưa tải được'
  if (loading) return 'Đang tải…'
  if (data === null) return ''
  return `${pending} ${unit}`
}

/** Program issues add detail to plan blockers, rather than another count of the same rule. */
export function planQueueConditions(plan: Pick<PlanView, 'planBlockers' | 'programIssues'>) {
  return uniqueConditionCodes([...plan.planBlockers, ...(plan.programIssues ?? []).map(issue => issue.code)])
}
