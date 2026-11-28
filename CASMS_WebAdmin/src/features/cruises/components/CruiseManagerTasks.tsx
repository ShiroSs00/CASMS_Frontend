import { Badge, Button, Loading, Notice } from '@/shared/ui'
import type { PlanQuery } from '../hooks/plan-workspace-context'
import { planReviewStates } from '../model/plan-review'
import type { DepartureSection } from '../model/preparation'
import styles from './ManagerWorkspace.module.css'

export function CruiseManagerTasks({ plan, onSection, canOpenDossier }: {
  plan: PlanQuery
  onSection: (section: DepartureSection) => void
  canOpenDossier: boolean
}) {
  if (plan.loading) return <Loading label="Đang đọc tiến độ hồ sơ xét duyệt…" />
  if (plan.error || !plan.data) {
    return (
      <Notice title="Chưa tải được tiến độ hồ sơ xét duyệt" tone="error">
        <Button onClick={plan.retry}>Tải lại</Button>
      </Notice>
    )
  }
  const data = plan.data
  const editable = ['DRAFT', 'WITHDRAWN', 'REVISION_REQUESTED'].includes(data.planStatus)
  const approvalStale = data.planStatus === 'APPROVED'
    && ((data.planBlockers?.length ?? 0) > 0 || data.readyBlockers?.includes('PLAN_APPROVAL_REQUIRED'))
  const statusMeta = approvalStale
    ? { title: 'Kế hoạch cần đối chiếu lại', tone: 'warning' as const }
    : planReviewStates[data.planStatus]
  const blockerCount = data.planBlockers?.length ?? 0
  const summaryText = data.planStatus === 'REVISION_REQUESTED' && data.reason
    ? `Yêu cầu bổ sung: ${data.reason}`
    : data.planStatus === 'SUBMITTED'
      ? 'Hồ sơ đã nộp, đang chờ Quản lý vận hành xét duyệt.'
      : blockerCount > 0
        ? `Còn ${blockerCount} điều kiện cần hoàn thiện trước khi nộp hồ sơ.`
        : editable
          ? 'Đã đủ điều kiện tối thiểu; kiểm tra và nộp hồ sơ xét duyệt.'
          : 'Theo dõi quyết định xét duyệt và phản hồi trong hồ sơ.'

  return (
    <section className={styles.prepTaskRow} aria-label="Tiến độ hồ sơ xét duyệt">
      <header className={styles.prepTaskHead}>
        <div className={styles.prepTaskIdentity}>
          <h2>Hồ sơ xét duyệt chuyến</h2>
          <span className={styles.prepTaskOwner}>Phụ trách: Quản lý lịch trình → Xét duyệt: Quản lý vận hành</span>
        </div>
        <div className={styles.prepTaskHeadActions}>
          <Badge label={statusMeta.title} tone={statusMeta.tone} />
          {canOpenDossier && (
            <Button tone="secondary" size="compact" autoWidth onClick={() => onSection('preparation')}>
              {editable ? 'Hoàn thiện & nộp hồ sơ' : 'Xem hồ sơ xét duyệt'}
            </Button>
          )}
        </div>
      </header>
      <p className={blockerCount > 0 || data.planStatus === 'REVISION_REQUESTED' ? styles.prepTaskBlocker : styles.sectionMeta}>
        {summaryText}
      </p>
    </section>
  )
}
