import { useCallback, useState } from 'react'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { businessCopy } from '@/shared/i18n/business-copy'
import { Badge, Button, Notice, Panel } from '@/shared/ui'
import { type DepartureSection } from '../model/preparation'
import { CruisePlanReview } from './CruisePlanReview'
import { DeparturePricingPolicy } from './DeparturePricingPolicy'
import { useSessionAccess } from '@/shared/auth'
import { StaffingPreparation } from '../staffing/StaffingPreparation'
import { OperatingBudget } from './OperatingBudget'
import { CruiseWorkHandoff, type Work } from './CruiseWorkHandoff'
import { staffingApi, staffingStatusLabel } from '../staffing/staffing-api'
import { preparationApi, type OperatingBudget as Budget } from '../api/preparation-api'
import { usePlanQuery } from '../hooks/usePlanQuery'
import { CruiseManagerTasks } from './CruiseManagerTasks'
import { PreparationReviewSummary } from './PreparationReviewSummary'
import { resolveSourceState, type CoreCruiseFacts } from '../model/preparation-review-model'
import styles from './ManagerWorkspace.module.css'

function budgetStatusMeta(budget: Budget | null | undefined, loading: boolean, error: Error | null) {
  if (loading) return { label: 'Đang kiểm tra…', tone: 'neutral' as const }
  if (error) return { label: 'Chưa tải được', tone: 'error' as const }
  if (!budget?.amountVnd) return { label: 'Chưa nhập dự kiến', tone: 'warning' as const }
  switch (budget.status) {
    case 'APPROVED':
      return { label: 'Hồ sơ đã duyệt', tone: 'success' as const }
    case 'SUBMITTED':
      return { label: 'Hồ sơ chờ duyệt', tone: 'warning' as const }
    case 'REJECTED':
      return { label: 'Hồ sơ cần chỉnh sửa', tone: 'error' as const }
    default:
      return { label: 'Đã lưu dự kiến', tone: 'neutral' as const }
  }
}

function coordinationStatusMeta(
  staffingData: ReturnType<typeof staffingApi.preparation> extends Promise<infer T> ? T | null : never,
  loading: boolean,
  error: Error | null,
) {
  if (loading) return { label: 'Đang kiểm tra…', tone: 'neutral' as const }
  if (error) return { label: 'Chưa tải được', tone: 'error' as const }
  const req = staffingData?.request
  if (!req || ['RETURNED', 'CANCELLED'].includes(req.status)) {
    return staffingData?.requiresReplanning
      ? { label: 'Cần lập lại phương án', tone: 'warning' as const }
      : { label: 'Chưa bắt đầu', tone: 'neutral' as const }
  }
  const tone = req.status === 'OPS_APPROVED'
    ? 'success' as const
    : ['SHIP_REVIEWED', 'HR_SUBMITTED', 'SHIP_CONFIRMED'].includes(req.status) || (req.shipPlanStale && req.status === 'PLANNER_CONFIRMED')
      ? 'warning' as const
      : 'neutral' as const
  return { label: staffingStatusLabel(req), tone }
}

/** Task workspace: CRM's plan inputs and cross-team coordination have separate outcomes. */
export function CruisePlanWorkspace({
  cruiseId,
  coreCruise,
  refreshKey,
  onChanged,
  onSection,
  sections,
  itineraryMode,
  coordinator,
}: {
  cruiseId: string
  coreCruise?: CoreCruiseFacts | null
  refreshKey: string
  onChanged: () => void
  onSection: (section: DepartureSection) => void
  sections: readonly DepartureSection[]
  itineraryMode?: 'FIXED' | 'CUSTOM'
  coordinator: boolean
}) {
  const access = useSessionAccess()
  const [budgetChanges, setBudgetChanges] = useState(0)
  const [handoffChanges, setHandoffChanges] = useState(0)
  const canPrepare = coordinator && access.canDo('CRUISE_PREPARATION_SUBMIT')
  const plan = usePlanQuery(cruiseId, refreshKey, coordinator && access.has('CRUISE_READ'))
  const budget = useReadQuery(
    `operating-budget:${access.userId}:${cruiseId}:${refreshKey}:${canPrepare}`,
    useCallback(
      signal => (canPrepare ? preparationApi.operatingBudget(cruiseId, signal) : Promise.resolve(null)),
      [cruiseId, canPrepare],
    ),
  )

  const staffing = useReadQuery(
    `crm-preparation:${access.userId}:${cruiseId}:${refreshKey}:${budgetChanges}:${canPrepare}`,
    useCallback(signal => (canPrepare ? staffingApi.preparation(cruiseId, signal) : Promise.resolve(null)), [canPrepare, cruiseId]),
  )
  const work = useReadQuery(
    `crm-work:${access.userId}:${cruiseId}:${refreshKey}:${handoffChanges}:${canPrepare}`,
    useCallback(
      signal => (canPrepare ? apiRequest<Work>(`/cruise-work/${encodeURIComponent(cruiseId)}`, { signal }) : Promise.resolve(null)),
      [canPrepare, cruiseId],
    ),
  )

  const refreshCoordination = useCallback(() => {
    // The parent advances refreshKey for all four queries in one render.
    onChanged()
  }, [onChanged])


  if (coordinator) {
    const budgetBadge = budgetStatusMeta(budget.data, budget.loading, budget.error)
    const coordBadge = coordinationStatusMeta(staffing.data, staffing.loading, staffing.error)
    const is403 = (err: unknown) => err instanceof ApiError && err.status === 403
    const coordinatorScopeForbidden = canPrepare && (is403(budget.error) || is403(staffing.error) || is403(work.error))
    const coordBlockers: string[] = []
    if (work.data && !work.data.shipAssigned) {
      coordBlockers.push('Quản lý nhân sự chưa phân công Quản lý tàu cho chuyến.')
    }

    return (
      <section className={styles.planWorkspace} aria-label="Danh sách việc chuẩn bị chuyến">
        <PreparationReviewSummary
          audience="crm"
          cruiseId={cruiseId}
          core={coreCruise}
          refreshKey={`${refreshKey}:${budgetChanges}:${handoffChanges}`}
          plan={plan.data}
          planState={resolveSourceState({
            loading: plan.loading,
            refreshing: plan.refreshing,
            error: plan.error,
            hasData: Boolean(plan.data),
          })}
          planError={plan.error}
          workData={work.data}
          workState={canPrepare ? resolveSourceState({
            loading: work.loading,
            refreshing: work.refreshing,
            error: work.error,
            hasData: Boolean(work.data),
          }) : 'denied'}
          staffingData={staffing.data}
          staffingState={canPrepare ? resolveSourceState({
            loading: staffing.loading,
            refreshing: staffing.refreshing,
            error: staffing.error,
            hasData: Boolean(staffing.data),
            isEmpty: Boolean(staffing.data && !staffing.data.request),
          }) : 'denied'}
          onSection={onSection}
          onRefresh={() => {
            plan.retry()
            staffing.retry()
            work.retry()
            onChanged()
          }}
        />
        <div className={styles.prepTaskList}>
          {coordinatorScopeForbidden && (
            <Notice tone="warning" title="Chuyến thuộc phạm vi điều phối viên khác">
              Ngân sách vận hành và điều phối chuẩn bị liên phòng ban chỉ cho phép Quản lý lịch trình được phân công điều phối chuyến này thao tác.
            </Notice>
          )}
          {canPrepare && !is403(budget.error) && (
            <section
              className={`${styles.prepTaskRow} ${budget.data && !budget.data.amountVnd ? styles.prepTaskRowPriority : ''}`}
              aria-labelledby="prep-budget-heading"
            >
              <header className={styles.prepTaskHead}>
                <div className={styles.prepTaskIdentity}>
                  <h2 id="prep-budget-heading">Ngân sách vận hành</h2>
                  <span className={styles.prepTaskOwner}>Phụ trách: Quản lý lịch trình · Gửi cùng hồ sơ chuyến</span>
                </div>
                <Badge label={budgetBadge.label} tone={budgetBadge.tone} />
              </header>
              <div className={styles.prepTaskBody}>
                <OperatingBudget
                  key={cruiseId}
                  cruiseId={cruiseId}
                  budget={budget.data}
                  loading={budget.loading || budget.refreshing}
                  loadError={budget.error}
                  retry={budget.retry}
                  prioritizeEntry
                  onSaved={() => {
                    budget.retry()
                    setBudgetChanges(count => count + 1)
                    onChanged()
                  }}
                />
              </div>
            </section>
          )}

          {canPrepare && !(is403(staffing.error) && is403(work.error)) && (
            <section className={styles.prepTaskRow} aria-labelledby="department-work-heading">
              <header className={styles.prepTaskHead}>
                <div className={styles.prepTaskIdentity}>
                  <h2 id="department-work-heading">Phối hợp Dịch vụ, Tàu và Nhân sự</h2>
                  <span className={styles.prepTaskOwner}>Phụ trách: Dịch vụ · Tàu · Nhân sự</span>
                </div>
                <Badge label={coordBadge.label} tone={coordBadge.tone} />
              </header>
              {coordBlockers.length > 0 && (
                <p className={styles.prepTaskBlocker}>{coordBlockers.join(' ')}</p>
              )}
              <div className={styles.prepTaskBody}>
                <div className={styles.departmentGrid}>
                  <StaffingPreparation
                    providedQuery={staffing}
                    key={cruiseId}
                    cruiseId={cruiseId}
                    refreshKey={`${refreshKey}:${budgetChanges}`}
                    onStarted={() => {
                      staffing.retry()
                      work.retry()
                      setHandoffChanges(count => count + 1)
                      onChanged()
                    }}
                    onBudgetRequired={budget.retry}
                    onRefresh={refreshCoordination}
                  />
                  <CruiseWorkHandoff
                    providedQuery={work}
                    coordinated
                    key={`handoff:${cruiseId}:${handoffChanges}`}
                    cruiseId={cruiseId}
                    budgetAmount={budget.data?.amountVnd ?? null}
                    budgetLoading={budget.loading || budget.refreshing}
                    budgetUnavailable={Boolean(budget.error)}
                  />
                </div>
              </div>
            </section>
          )}

          <CruiseManagerTasks plan={plan} onSection={onSection} canOpenDossier={sections.includes('preparation')} />
        </div>
      </section>
    )
  }

  return (
    <Panel title={businessCopy('cruise.plan.workspace.title')}>
      <nav className={styles.workspaceNav} aria-label={businessCopy('cruise.plan.workspace.inputs')}>
        {(
          [
            ['schedule', 'cruise.plan.workspace.schedule'],
            ['resources', 'cruise.plan.workspace.ship'],
            ['program', 'cruise.plan.workspace.program'],
          ] as const
        )
          .filter(([section]) => sections.includes(section))
          .map(([section, key]) => (
            <Button key={section} tone="secondary" onClick={() => onSection(section)}>
              {businessCopy(key)}
            </Button>
          ))}
      </nav>
      <CruisePlanReview itineraryMode={itineraryMode} cruiseId={cruiseId} refreshKey={refreshKey} onChanged={onChanged} mode="prepare" />
      <DeparturePricingPolicy readOnly cruiseId={cruiseId} onChanged={onChanged} />
    </Panel>
  )
}
