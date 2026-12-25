import { useCallback } from 'react'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { domainStatus } from '@/shared/i18n/business-copy'
import { journeyTime, SHIP_TIME_ZONE } from '@/shared/lib/journey-time'
import { Badge, Button, DataTable, Loading, Notice, Panel, RecordFacts } from '@/shared/ui'
import type { PlanView } from '../api/mainflow-api'
import { packageCoverage } from '../api/plan-packages'
import {
  buildPreparationReviewModel,
  resolveSourceState,
  type CoreCruiseFacts,
  type SourceLoadState,
  type WorkHandoffSummary,
} from '../model/preparation-review-model'
import type { DepartureSection } from '../model/preparation'
import {
  staffingApi,
  staffingShipStatusLabels,
  type Preparation,
} from '../staffing/staffing-api'
import { CLEAN_CORE_ROLE_LABELS } from '@/shared/api/clean-core-roles'
import styles from './ManagerWorkspace.module.css'

const roleLabels: Record<string, string> = {
  OPERATIONS_MANAGER: CLEAN_CORE_ROLE_LABELS.OPERATIONS_MANAGER,
  CAPTAIN: 'Thuyền trưởng',
  SHIP_MANAGER: CLEAN_CORE_ROLE_LABELS.SHIP_MANAGER,
  ONBOARD_STAFF: 'Nhân viên phục vụ trên tàu',
  FINANCE_OFFICER: CLEAN_CORE_ROLE_LABELS.FINANCE_OFFICER,
  CRUISE_MANAGER: CLEAN_CORE_ROLE_LABELS.CRUISE_MANAGER,
  ACTIVITY_SERVICE_MANAGER: CLEAN_CORE_ROLE_LABELS.ACTIVITY_SERVICE_MANAGER,
}

function stateBadge(state: SourceLoadState): { label: string; tone: 'neutral' | 'warning' | 'error' } | null {
  switch (state) {
    case 'loading':
      return { label: 'Đang tải…', tone: 'neutral' }
    case 'denied':
      return { label: 'Chưa có quyền xác minh', tone: 'warning' }
    case 'error':
      return { label: 'Lỗi tải dữ liệu', tone: 'error' }
    default:
      return null
  }
}

export function PreparationReviewSummary({
  audience,
  cruiseId,
  refreshKey,
  core,
  plan,
  planState,
  planError,
  workData,
  workState,
  staffingData,
  staffingState,
  onSection,
  onRefresh,
}: {
  audience: 'crm' | 'ops'
  cruiseId: string
  refreshKey: string | number
  core?: CoreCruiseFacts | null
  plan?: PlanView | null
  planState?: SourceLoadState
  planError?: Error | null
  workData?: WorkHandoffSummary | null
  workState?: SourceLoadState
  staffingData?: Preparation | null
  staffingState?: SourceLoadState
  onSection?: (section: DepartureSection) => void
  onRefresh?: () => void
}) {
  const access = useSessionAccess()
  const canReadCoverage = access.has('CRUISE_READ') || access.has('TOUR_PACKAGE_MANAGE')
  const shouldFetchStaffing = staffingData === undefined && staffingState === undefined && access.has('CRUISE_READ')
  const shouldFetchWork = workData === undefined && workState === undefined && access.has('CRUISE_READ')

  const coverageQuery = useReadQuery(
    `prep-review-coverage:${access.userId}:${cruiseId}:${refreshKey}:${canReadCoverage}`,
    useCallback(
      signal => (canReadCoverage ? packageCoverage(cruiseId, signal) : Promise.resolve(null)),
      [canReadCoverage, cruiseId],
    ),
  )

  const fetchedStaffing = useReadQuery(
    `prep-review-staffing:${access.userId}:${cruiseId}:${refreshKey}:${shouldFetchStaffing}`,
    useCallback(
      signal => (shouldFetchStaffing ? staffingApi.preparation(cruiseId, signal) : Promise.resolve(null)),
      [shouldFetchStaffing, cruiseId],
    ),
  )

  const fetchedWork = useReadQuery(
    `prep-review-work:${access.userId}:${cruiseId}:${refreshKey}:${shouldFetchWork}`,
    useCallback(
      signal => (shouldFetchWork ? apiRequest<WorkHandoffSummary>(`/cruise-work/${encodeURIComponent(cruiseId)}`, { signal }) : Promise.resolve(null)),
      [shouldFetchWork, cruiseId],
    ),
  )

  const effectiveStaffing = staffingData !== undefined ? staffingData : fetchedStaffing.data
  const effectiveWork = workData !== undefined ? workData : fetchedWork.data
  const requestId = effectiveStaffing?.request?.id ?? plan?.staffingApproval?.requestId ?? null
  const requestRev = effectiveStaffing?.request?.revision ?? plan?.staffingApproval?.revision ?? 0

  const detailsQuery = useReadQuery(
    `prep-review-details:${access.userId}:${requestId ?? 'none'}:${requestRev}:${refreshKey}`,
    useCallback(
      signal => (requestId ? staffingApi.reviewDetails(requestId, signal) : Promise.resolve(null)),
      [requestId],
    ),
  )

  const effectivePlanState: SourceLoadState = planState ?? resolveSourceState({
    error: planError,
    hasData: Boolean(plan),
  })
  const effectiveWorkState: SourceLoadState = workState ?? resolveSourceState({
    loading: shouldFetchWork && fetchedWork.loading,
    refreshing: shouldFetchWork && fetchedWork.refreshing,
    error: shouldFetchWork ? fetchedWork.error : null,
    hasData: Boolean(effectiveWork),
  })
  const effectiveStaffingState: SourceLoadState = staffingState ?? resolveSourceState({
    loading: shouldFetchStaffing && fetchedStaffing.loading,
    refreshing: shouldFetchStaffing && fetchedStaffing.refreshing,
    error: shouldFetchStaffing ? fetchedStaffing.error : null,
    hasData: Boolean(effectiveStaffing),
    isEmpty: Boolean(effectiveStaffing && !effectiveStaffing.request),
  })
  const effectiveDetailsState: SourceLoadState = requestId
    ? resolveSourceState({
        loading: detailsQuery.loading,
        refreshing: detailsQuery.refreshing,
        error: detailsQuery.error,
        hasData: Boolean(detailsQuery.data),
      })
    : 'empty'
  const effectiveCoverageState: SourceLoadState = canReadCoverage
    ? resolveSourceState({
        loading: coverageQuery.loading,
        refreshing: coverageQuery.refreshing,
        error: coverageQuery.error,
        hasData: Boolean(coverageQuery.data),
        isEmpty: Boolean(coverageQuery.data && coverageQuery.data.summary.requiredCount === 0),
      })
    : 'denied'

  const model = buildPreparationReviewModel({
    core: core ?? null,
    plan: plan ?? null,
    work: effectiveWork ?? null,
    staffing: effectiveStaffing ?? null,
    reviewDetails: detailsQuery.data ?? null,
    coverage: coverageQuery.data ?? null,
    sources: {
      plan: effectivePlanState,
      work: effectiveWorkState,
      staffing: effectiveStaffingState,
      reviewDetails: effectiveDetailsState,
      coverage: effectiveCoverageState,
    },
  })

  const refreshAll = () => {
    coverageQuery.retry()
    if (shouldFetchStaffing) fetchedStaffing.retry()
    if (shouldFetchWork) fetchedWork.retry()
    if (requestId) detailsQuery.retry()
    onRefresh?.()
  }

  const isLoading = (shouldFetchStaffing && fetchedStaffing.loading)
    || (Boolean(requestId) && detailsQuery.loading && !detailsQuery.data)
    || effectivePlanState === 'loading'

  const is403 = (err: unknown) => err instanceof ApiError && err.status === 403
  const detailsError = detailsQuery.error && !is403(detailsQuery.error) ? detailsQuery.error : null
  const coverageError = coverageQuery.error && !is403(coverageQuery.error) ? coverageQuery.error : null

  const title = audience === 'ops'
    ? 'Tổng hợp hồ sơ chuẩn bị trước khi Quản lý vận hành phê duyệt'
    : `Tổng quan rà soát cuối của ${CLEAN_CORE_ROLE_LABELS.CRUISE_MANAGER}`

  const shipFactLabel = (() => {
    switch (model.cruise.shipAssignmentFact) {
      case 'ASSIGNED':
        return model.cruise.shipName ?? 'Đã gán tàu'
      case 'LOADING':
        return 'Đang tải thông tin tàu…'
      case 'UNVERIFIED':
        return 'Chưa xác minh được tàu (nguồn dữ liệu lỗi)'
      case 'UNASSIGNED':
        return 'Chưa gán tàu'
    }
  })()

  const planStatusFactLabel = (() => {
    if (effectivePlanState === 'loading') return 'Đang tải trạng thái kế hoạch…'
    if (effectivePlanState === 'denied') return 'Chưa có quyền xem hồ sơ kế hoạch'
    if (effectivePlanState === 'error') return 'Lỗi tải kế hoạch — thử lại để đối chiếu'
    if (!model.cruise.planStatus) return 'Chưa có dữ liệu kế hoạch'
    const base = `${domainStatus('cruise.plan', model.cruise.planStatus)} · Bản #${model.cruise.planRevision ?? 0}`
    return effectivePlanState === 'stale' ? `${base} (đang cập nhật)` : base
  })()

  const asmStateOverride = stateBadge(effectiveWorkState) ?? (effectiveCoverageState === 'error' || effectiveCoverageState === 'denied' ? stateBadge(effectiveCoverageState) : null)
  const shipStateOverride = stateBadge(effectiveDetailsState) ?? (effectiveStaffingState === 'error' || effectiveStaffingState === 'denied' || effectiveStaffingState === 'loading' ? stateBadge(effectiveStaffingState) : null)
  const hrStateOverride = stateBadge(effectiveDetailsState) ?? (effectiveStaffingState === 'error' || effectiveStaffingState === 'denied' || effectiveStaffingState === 'loading' ? stateBadge(effectiveStaffingState) : null)
  const commercialStateOverride = stateBadge(effectivePlanState)

  const stageCards = [
    {
      label: CLEAN_CORE_ROLE_LABELS.ACTIVITY_SERVICE_MANAGER,
      value: asmStateOverride
        ? asmStateOverride.label
        : model.asm.status === 'COMPLETED' ? 'Đã hoàn tất' : model.asm.status === 'PENDING' ? 'Đang chuẩn bị' : 'Chưa xác minh',
      tone: asmStateOverride
        ? asmStateOverride.tone
        : model.asm.status === 'COMPLETED' ? 'success' as const : model.asm.status === 'PENDING' ? 'warning' as const : 'neutral' as const,
      meta: asmStateOverride
        ? (effectiveWorkState === 'denied' || effectiveCoverageState === 'denied'
            ? 'Không có quyền đọc nguồn này'
            : 'Không hiển thị 0 giả khi nguồn chưa sẵn sàng')
        : model.asm.coverageAvailable
          ? `${model.asm.plannedPackageServices}/${model.asm.requiredPackageServices} dịch vụ gói bắt buộc`
          : `${model.asm.plannedServiceCount} dịch vụ · ${model.asm.activityCount} hoạt động`,
    },
    {
      label: 'Quản lý tàu (Khu vực & POS)',
      value: shipStateOverride
        ? shipStateOverride.label
        : model.ship.shipPlanStale ? 'Cần rà soát lại (lỗi thời)' : model.ship.stageCompleted ? 'Đã cấu hình' : 'Chưa hoàn tất',
      tone: shipStateOverride
        ? shipStateOverride.tone
        : model.ship.shipPlanStale ? 'error' as const : model.ship.stageCompleted ? 'success' as const : 'warning' as const,
      meta: shipStateOverride
        ? (effectiveDetailsState === 'denied' || effectiveStaffingState === 'denied'
            ? 'Chưa có quyền xác minh phương án tàu'
            : 'Chưa đối chiếu được dữ liệu khu vực & POS')
        : `${model.ship.posCoveredCount}/${model.ship.activeAreaCount} khu vực có POS · ${model.ship.placedServiceCount}/${model.ship.totalPlannedServices} dịch vụ`,
    },
    {
      label: 'Quản lý nhân sự',
      value: hrStateOverride
        ? hrStateOverride.label
        : model.hr.status === 'OPS_APPROVED'
          ? 'Quản lý vận hành đã duyệt'
          : model.hr.stageCompleted
            ? (model.hr.status === 'HR_SUBMITTED' ? `Chờ ${CLEAN_CORE_ROLE_LABELS.CRUISE_MANAGER} rà soát` : 'Đã phân công')
            : 'Chưa hoàn tất',
      tone: hrStateOverride
        ? hrStateOverride.tone
        : model.hr.status === 'OPS_APPROVED'
          ? 'success' as const
          : model.hr.stageCompleted
            ? (model.hr.status === 'HR_SUBMITTED' ? 'warning' as const : 'info' as const)
            : 'warning' as const,
      meta: hrStateOverride
        ? 'Chưa xác minh được định biên và lãnh đạo vận hành'
        : `Quản lý vận hành: ${model.hr.hasOperationsManager ? 'Đã có' : 'Chưa có'} · Định biên: ${model.hr.totalAssigned}/${model.hr.totalRequired}`,
    },
    {
      label: 'Thương mại & điều khoản',
      value: commercialStateOverride
        ? commercialStateOverride.label
        : plan
          ? (plan.planBlockers.length === 0 ? 'Đủ điều kiện trình' : `Còn ${plan.planBlockers.length} điều kiện chặn`)
          : 'Chưa có dữ liệu',
      tone: commercialStateOverride
        ? commercialStateOverride.tone
        : plan
          ? (plan.planBlockers.length === 0 ? 'success' as const : 'warning' as const)
          : 'neutral' as const,
      meta: commercialStateOverride
        ? (effectivePlanState === 'denied' ? 'Không có quyền đọc hồ sơ kế hoạch' : 'Lỗi tải hồ sơ kế hoạch — bấm Làm mới để đối chiếu')
        : plan ? `Bản kế hoạch #${plan.revision} · ${domainStatus('cruise.plan', plan.planStatus)}` : '—',
    },
  ]

  const hasValidationItems =
    model.validation.blocking.length > 0
    || model.validation.stale.length > 0
    || model.validation.returned.length > 0
    || model.validation.incomplete.length > 0
    || model.validation.pendingApproval.length > 0
    || model.validation.warnings.length > 0

  return (
    <Panel title={title}>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '8px' }}>
        <Button tone="secondary" size="compact" autoWidth onClick={refreshAll}>
          Làm mới dữ liệu đối chiếu
        </Button>
      </div>
      {isLoading && <Loading label="Đang tổng hợp dữ liệu chuẩn bị liên phòng ban…" />}
      {(effectivePlanState === 'error' || (effectivePlanState === 'stale' && Boolean(planError))) && (
        <Notice tone={effectivePlanState === 'error' ? 'error' : 'warning'} title="Chưa tải được trạng thái kế hoạch (Plan API lỗi)">
          <p>{planError?.message || 'Không thể xác minh trạng thái kế hoạch và điều kiện trình duyệt. Thông tin chuyến và tàu từ dữ liệu gốc vẫn được giữ nguyên.'}</p>
          <Button tone="secondary" size="compact" autoWidth onClick={refreshAll}>Tải lại kế hoạch</Button>
        </Notice>
      )}
      {effectivePlanState === 'denied' && (
        <Notice tone="warning" title="Chưa có quyền xem hồ sơ kế hoạch">
          <p>Tài khoản hiện tại không có quyền xác minh nguồn hồ sơ kế hoạch — mục này không được coi là đã hoàn tất.</p>
        </Notice>
      )}
      {detailsError && (
        <Notice tone="error" title="Chưa tải đầy đủ chi tiết tàu và nhân sự">
          <p>{detailsError.message}</p>
          <Button tone="secondary" size="compact" autoWidth onClick={detailsQuery.retry}>Tải lại chi tiết</Button>
        </Notice>
      )}
      {coverageError && (
        <Notice tone="warning" title="Chưa tải được dữ liệu phủ dịch vụ gói">
          <p>{coverageError.message}</p>
          <Button tone="secondary" size="compact" autoWidth onClick={coverageQuery.retry}>Tải lại phủ gói</Button>
        </Notice>
      )}

      {/* 1. Cruise Preparation Summary (Core verified facts never wiped by plan 500) */}
      <RecordFacts
        entries={[
          ['Chuyến khởi hành', model.cruise.cruiseName ? `${model.cruise.cruiseName} (${model.cruise.cruiseCode})` : model.cruise.cruiseCode],
          ['Tàu phụ trách', shipFactLabel],
          ['Khởi hành (UTC+7)', model.cruise.departureDatetime ? journeyTime(model.cruise.departureDatetime, SHIP_TIME_ZONE) : '—'],
          ['Trạng thái kế hoạch', planStatusFactLabel],
          ['Trạng thái nhân sự', model.cruise.staffingStatus ? `${model.cruise.staffingStatusText}${model.cruise.staffingRevision != null ? ` · Bản #${model.cruise.staffingRevision}` : ''}` : model.cruise.staffingStatusText],
          ['Sẵn sàng mở bán (tách biệt)', model.cruise.readyStatus ? domainStatus('cruise.ready', model.cruise.readyStatus) : (effectivePlanState === 'error' ? 'Chưa xác minh' : '—')],
        ]}
      />

      {/* 2. Stage Summary Matrix */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: '10px',
          marginTop: '12px',
        }}
      >
        {stageCards.map(card => (
          <div
            key={card.label}
            style={{
              border: '1px solid var(--border-soft, #D5E0E4)',
              borderRadius: '8px',
              padding: '10px 12px',
              display: 'grid',
              gap: '6px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <strong>{card.label}</strong>
              <Badge tone={card.tone} label={card.value} />
            </div>
            <span className={styles.subtle}>{card.meta}</span>
          </div>
        ))}
      </div>

      {/* 2b. Decision-oriented "Việc cần hoàn tất" action list */}
      {model.actionItems.length > 0 && (
        <section aria-label="Việc cần hoàn tất" style={{ marginTop: '14px', display: 'grid', gap: '8px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <h3 style={{ margin: 0, fontSize: '15px' }}>Việc cần hoàn tất ({model.actionItems.length})</h3>
            <span className={styles.subtle}>Xếp theo các hạng mục đang chặn hoàn tất chuẩn bị</span>
          </div>
          <DataTable
            label="Danh sách việc cần hoàn tất theo bộ phận phụ trách"
            headers={['Hạng mục', 'Còn thiếu', 'Phụ trách', 'Ảnh hưởng', 'Hành động']}
          >
            {model.actionItems.map(item => (
              <tr key={item.id}>
                <th scope="row">{item.itemName}</th>
                <td>{item.missingWhat}</td>
                <td><Badge tone={item.severity === 'blocking' ? 'warning' : 'info'} label={item.ownerRole} /></td>
                <td>{item.impact}</td>
                <td>
                  {onSection && item.targetSection ? (
                    <Button
                      tone="secondary"
                      size="compact"
                      autoWidth
                      onClick={() => onSection(item.targetSection!)}
                    >
                      {item.actionLabel ?? 'Xem chi tiết'}
                    </Button>
                  ) : (
                    <span className={styles.subtle}>Theo dõi tiến độ</span>
                  )}
                </td>
              </tr>
            ))}
          </DataTable>
        </section>
      )}

      {model.hr.status === 'HR_SUBMITTED' && !model.ship.shipPlanStale && (
        <Notice tone="info" title={`Sẵn sàng cho ${CLEAN_CORE_ROLE_LABELS.CRUISE_MANAGER} rà soát và trình duyệt`}>
          Quản lý nhân sự đã hoàn tất phân công và chuyển trực tiếp về {CLEAN_CORE_ROLE_LABELS.CRUISE_MANAGER} rà soát trước khi trình {CLEAN_CORE_ROLE_LABELS.OPERATIONS_MANAGER} phê duyệt.
        </Notice>
      )}

      {/* 3. Categorized Validation Summary */}
      {hasValidationItems && (
        <section aria-label="Phân loại điều kiện và cảnh báo" style={{ display: 'grid', gap: '8px', marginTop: '12px' }}>
          {model.validation.stale.length > 0 && (
            <Notice tone="error" title={`Dữ liệu lỗi thời (${model.validation.stale.length})`}>
              <ul style={{ margin: 0, paddingLeft: '18px' }}>
                {model.validation.stale.map(item => (
                  <li key={item.code}>
                    <strong>{item.label}</strong>
                    {item.detail ? ` — ${item.detail}` : ''}
                  </li>
                ))}
              </ul>
            </Notice>
          )}
          {model.validation.blocking.length > 0 && (
            <Notice tone="error" title={`Điều kiện chặn phê duyệt (${model.validation.blocking.length})`}>
              <ul style={{ margin: 0, paddingLeft: '18px' }}>
                {model.validation.blocking.map(item => (
                  <li key={item.code}>
                    <strong>{item.label}</strong>
                    {item.detail ? ` — ${item.detail}` : ''}
                  </li>
                ))}
              </ul>
            </Notice>
          )}
          {model.validation.returned.length > 0 && (
            <Notice tone="warning" title={`Hồ sơ bị trả bổ sung (${model.validation.returned.length})`}>
              <ul style={{ margin: 0, paddingLeft: '18px' }}>
                {model.validation.returned.map(item => (
                  <li key={item.code}>
                    <strong>{item.label}</strong>
                    {item.detail ? `: ${item.detail}` : ''}
                  </li>
                ))}
              </ul>
            </Notice>
          )}
          {model.validation.incomplete.length > 0 && (
            <Notice tone="warning" title={`Hạng mục chuẩn bị chưa hoàn tất (${model.validation.incomplete.length})`}>
              <ul style={{ margin: 0, paddingLeft: '18px' }}>
                {model.validation.incomplete.map(item => (
                  <li key={item.code}>{item.label}</li>
                ))}
              </ul>
            </Notice>
          )}
          {model.validation.pendingApproval.length > 0 && (
            <Notice tone="info" title="Đang chờ phê duyệt">
              <ul style={{ margin: 0, paddingLeft: '18px' }}>
                {model.validation.pendingApproval.map(item => (
                  <li key={item.code}>{item.label}</li>
                ))}
              </ul>
            </Notice>
          )}
          {model.validation.warnings.length > 0 && (
            <Notice tone="info" title={`Lưu ý không chặn duyệt (${model.validation.warnings.length})`}>
              <ul style={{ margin: 0, paddingLeft: '18px' }}>
                {model.validation.warnings.map(item => (
                  <li key={item.code}>{item.label}</li>
                ))}
              </ul>
            </Notice>
          )}
        </section>
      )}

      <details className={styles.preDepartureDisclosure} open={audience === 'ops'}>
        <summary>Chi tiết bằng chứng chuẩn bị ({CLEAN_CORE_ROLE_LABELS.ACTIVITY_SERVICE_MANAGER} · {CLEAN_CORE_ROLE_LABELS.SHIP_MANAGER} · Quản lý nhân sự)</summary>
        <div className={styles.preDepartureDisclosureBody} style={{ display: 'grid', gap: '12px' }}>
          <section aria-label={`Chi tiết chuẩn bị của ${CLEAN_CORE_ROLE_LABELS.ACTIVITY_SERVICE_MANAGER}`}>
            <h4>1. Chuẩn bị của {CLEAN_CORE_ROLE_LABELS.ACTIVITY_SERVICE_MANAGER}</h4>
            <RecordFacts
              entries={[
                [`Trạng thái bàn giao ${CLEAN_CORE_ROLE_LABELS.ACTIVITY_SERVICE_MANAGER}`, asmStateOverride ? asmStateOverride.label : (model.asm.status === 'COMPLETED' ? 'Đã hoàn tất' : model.asm.status === 'PENDING' ? 'Đang thực hiện' : 'Chưa xác minh')],
                ['Dịch vụ trong chương trình', shipStateOverride ? 'Chưa xác minh' : String(model.asm.plannedServiceCount)],
                ['Hoạt động & tour bờ', shipStateOverride ? 'Chưa xác minh' : String(model.asm.activityCount)],
                ['Độ phủ dịch vụ gói bắt buộc', effectiveCoverageState === 'loading' ? 'Đang tải…' : effectiveCoverageState === 'error' ? 'Lỗi tải dữ liệu phủ gói' : effectiveCoverageState === 'denied' ? 'Chưa có quyền xem phủ gói' : model.asm.coverageAvailable ? `${model.asm.plannedPackageServices}/${model.asm.requiredPackageServices} (Thiếu: ${model.asm.missingPackageServices})` : 'Không có dịch vụ gói bắt buộc'],
                ['Khung giờ vận hành dịch vụ', hrStateOverride ? 'Chưa xác minh' : (model.asm.operationalWindowTotal > 0 ? `${model.asm.operationalWindowTotal} khung giờ (${model.asm.uncoveredWindowTotal} khung thiếu người)` : 'Theo định biên dịch vụ')],
              ]}
            />
            {model.asm.missingServiceNames.length > 0 && (
              <p className={styles.prepTaskBlocker}>
                Dịch vụ bắt buộc chưa có trong chương trình: {model.asm.missingServiceNames.join(', ')}
              </p>
            )}
          </section>

          <section aria-label="Chi tiết chuẩn bị Quản lý tàu">
            <h4>2. Chuẩn bị của Quản lý tàu & POS</h4>
            <RecordFacts
              entries={[
                ['Tàu & trạng thái', model.ship.shipName ? `${model.ship.shipName}${model.ship.shipStatus ? ` (${staffingShipStatusLabels[model.ship.shipStatus] ?? model.ship.shipStatus})` : ''}` : shipFactLabel],
                ['Mô hình 3D tàu', shipStateOverride ? 'Chưa xác minh' : (model.ship.hasModel ? 'Đã có mô hình' : 'Chưa xác minh / chưa gắn')],
                ['Khu vực mở & POS', shipStateOverride ? 'Chưa xác minh' : `${model.ship.posCoveredCount}/${model.ship.activeAreaCount} khu vực đã gắn POS`],
                ['Bố trí dịch vụ', shipStateOverride ? 'Chưa xác minh' : `${model.ship.placedServiceCount}/${model.ship.totalPlannedServices} dịch vụ đã đặt khu vực`],
                ['Lỗi bố trí tồn đọng', shipStateOverride ? 'Chưa xác minh' : (model.ship.placementBlockerCount > 0 ? `${model.ship.placementBlockerCount} dịch vụ bị chặn` : 'Không có')],
                ['Hiệu lực phương án tàu', shipStateOverride ? shipStateOverride.label : (model.ship.shipPlanStale ? 'Lỗi thời — cần rà soát lại' : model.ship.shipPlanReady === true ? 'Hợp lệ' : 'Chưa sẵn sàng')],
              ]}
            />
          </section>

          <section aria-label="Chi tiết chuẩn bị của Quản lý nhân sự và Lãnh đạo vận hành">
            <h4>3. Chuẩn bị của Quản lý nhân sự & Lãnh đạo vận hành</h4>
            <RecordFacts
              entries={[
                ['Trạng thái yêu cầu nhân sự', hrStateOverride ? hrStateOverride.label : model.hr.statusText],
                ['Quản lý vận hành chuyến', hrStateOverride ? 'Chưa xác minh' : (model.hr.hasOperationsManager ? model.hr.operationsManagers.map(m => `${m.primary}${m.secondary ? ` (${m.secondary})` : ''}`).join(', ') : 'Chưa phân công (bắt buộc)')],
                ['Thuyền trưởng (tách biệt với Quản lý vận hành)', hrStateOverride ? 'Chưa xác minh' : (model.hr.hasCaptain ? model.hr.captains.map(m => `${m.primary}${m.secondary ? ` (${m.secondary})` : ''}`).join(', ') : 'Chưa ghi nhận')],
                ['Định biên dịch vụ & khu vực', hrStateOverride ? 'Chưa xác minh' : `${model.hr.totalAssigned}/${model.hr.totalRequired}${model.hr.shortfallCount > 0 ? ` (Thiếu ${model.hr.shortfallCount})` : ' (Đủ người)'}`],
                ['Phân ca hoạt động & tour bờ', hrStateOverride ? 'Chưa xác minh' : (model.hr.totalActivities > 0 ? `${model.hr.activitiesCoveredCount}/${model.hr.totalActivities} ca đủ người` : 'Không có ca yêu cầu')],
              ]}
            />
            {model.hr.staffRoster.length > 0 && (
              <DataTable
                label="Danh sách nhân sự đã phân công cho chuyến"
                headers={['Họ và tên', 'Tài khoản phụ', 'Vai trò trong chuyến']}
              >
                {model.hr.staffRoster.map(member => (
                  <tr key={`${member.userId}:${member.role}`}>
                    <th scope="row">{member.primary}</th>
                    <td>{member.secondary ?? '—'}</td>
                    <td>{roleLabels[member.role] ?? member.role}</td>
                  </tr>
                ))}
              </DataTable>
            )}
          </section>
        </div>
      </details>
    </Panel>
  )
}
