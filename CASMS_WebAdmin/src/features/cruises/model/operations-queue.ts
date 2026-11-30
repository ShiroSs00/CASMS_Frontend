import { ApiError } from '@/shared/api'
import type { PlanView } from '../api/mainflow-api'
import { uniqueConditionCodes } from './operations-issues'

export type QueueMode = 'tour-dossiers' | 'section-groups' | 'port-fees' | 'planning-tasks'
export type QueueFilter = 'pending' | 'reviewed' | 'returned'

export type SubmittedBudgetStatus = 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN' | 'REVISION_REQUESTED'
const submittedBudgetStatuses: readonly SubmittedBudgetStatus[] = [
  'DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'REVISION_REQUESTED',
]
export type SubmittedBudget = {
  cruiseId: string
  cruiseCode: string
  cruiseName: string
  amountVnd: string
  status: SubmittedBudgetStatus
  reviewRevision: number
  reason: string | null
  submittedByName: string | null
  canReview: boolean
}

/** Fail-closed decoder for GET /cruise-preparation-reviews/operating-budgets. */
export function decodeSubmittedBudgets(value: unknown): SubmittedBudget[] {
  if (!Array.isArray(value)) {
    throw new ApiError('Phản hồi hàng đợi ngân sách không hợp lệ.', 502, 'SUBMITTED_BUDGET_RESPONSE_INVALID')
  }
  return value.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new ApiError('Bản ghi ngân sách không hợp lệ.', 502, 'SUBMITTED_BUDGET_RESPONSE_INVALID')
    }
    const row = item as Record<string, unknown>
    const cruiseId = typeof row.cruiseId === 'string' && row.cruiseId.trim() ? row.cruiseId : null
    const cruiseCode = typeof row.cruiseCode === 'string' && row.cruiseCode.trim() ? row.cruiseCode : null
    const cruiseName = typeof row.cruiseName === 'string' && row.cruiseName.trim() ? row.cruiseName : null
    const amountVnd = typeof row.amountVnd === 'string' && /^[1-9][0-9]{0,17}$/.test(row.amountVnd) ? row.amountVnd : null
    const status = typeof row.status === 'string' && submittedBudgetStatuses.includes(row.status as SubmittedBudgetStatus)
      ? (row.status as SubmittedBudgetStatus)
      : null
    const reviewRevision = typeof row.reviewRevision === 'number' && Number.isSafeInteger(row.reviewRevision) && row.reviewRevision >= 1
      ? row.reviewRevision
      : null
    const canReview = typeof row.canReview === 'boolean' ? row.canReview : null
    const reason = row.reason == null ? null : typeof row.reason === 'string' ? row.reason : undefined
    const submittedByName = row.submittedByName == null ? null : typeof row.submittedByName === 'string' ? row.submittedByName : undefined
    if (!cruiseId || !cruiseCode || !cruiseName || !amountVnd || !status || reviewRevision === null || canReview === null || reason === undefined || submittedByName === undefined) {
      throw new ApiError('Bản ghi ngân sách thiếu dữ liệu bắt buộc hoặc quyền xét duyệt.', 502, 'SUBMITTED_BUDGET_RESPONSE_INVALID')
    }
    return { cruiseId, cruiseCode, cruiseName, amountVnd, status, reviewRevision, reason, submittedByName, canReview }
  })
}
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
