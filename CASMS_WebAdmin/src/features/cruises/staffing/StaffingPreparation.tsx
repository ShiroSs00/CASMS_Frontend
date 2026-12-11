import { useCallback } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { Badge, Button, Loading, Notice } from '@/shared/ui'
import { staffingApi, staffingError, staffingStatusLabel, type Preparation } from './staffing-api'
import workspaceStyles from '../components/ManagerWorkspace.module.css'

export function StaffingPreparation({
  cruiseId,
  refreshKey,
  providedQuery,
}: {
  presentation?: 'full' | 'coordination' | 'actions'
  readOnly?: boolean
  canStart?: boolean
  cruiseId: string
  refreshKey: string
  onStarted?: () => void
  onBudgetRequired?: () => void
  onRefresh?: () => void
  providedQuery?: { data: Preparation | null; loading: boolean; refreshing?: boolean; error: Error | null; retry: () => void }
}) {
  const provided = Boolean(providedQuery)
  const fallback = useReadQuery(
    `staffing-preparation:${cruiseId}:${refreshKey}`,
    useCallback(signal => (provided ? Promise.resolve(null) : staffingApi.preparation(cruiseId, signal)), [cruiseId, provided]),
  )
  const query = providedQuery ?? fallback
  const data = query.data
  if (query.error instanceof ApiError && query.error.status === 403) return null
  if (query.loading && !data) return <Loading label="Đang tải tiến độ chuẩn bị chuyến…" />
  if (!data) {
    return (
      <Notice tone="error" title="Chưa tải được tiến độ chuẩn bị">
        <p>{staffingError(query.error)}</p>
        <Button tone="secondary" size="compact" autoWidth onClick={query.retry}>Thử lại</Button>
      </Notice>
    )
  }
  const current = data.request
  return (
    <section className={workspaceStyles.deptUnitBox} aria-label="Tiến độ chuẩn bị chuyến">
      <div className={workspaceStyles.deptUnitTitle}>
        <h4>Trạng thái chuẩn bị chuyến</h4>
        <Badge
          label={current ? staffingStatusLabel(current) : 'Chưa bắt đầu'}
          tone={current?.status === 'OPS_APPROVED' ? 'success' : 'info'}
        />
      </div>
      {current?.returnReason && <Notice title="Nội dung cần bổ sung" tone="warning">{current.returnReason}</Notice>}
    </section>
  )
}
