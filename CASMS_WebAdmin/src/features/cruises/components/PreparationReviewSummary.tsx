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
  type WorkHandoffSummary,
} from '../model/preparation-review-model'
import {
  staffingApi,
  staffingShipStatusLabels,
  type Preparation,
} from '../staffing/staffing-api'
import styles from './ManagerWorkspace.module.css'

const roleLabels: Record<string, string> = {
  OPERATIONS_MANAGER: 'Quản lý vận hành',
  CAPTAIN: 'Thuyền trưởng',
  SHIP_MANAGER: 'Quản lý tàu',
  ONBOARD_STAFF: 'Nhân viên phục vụ trên tàu',
  FINANCE_OFFICER: 'Nhân viên tài chính',
}

export function PreparationReviewSummary({
  audience,
  cruiseId,
  refreshKey,
  plan,
  workData,
  staffingData,
  onRefresh,
}: {
  audience: 'crm' | 'ops'
  cruiseId: string
  refreshKey: string | number
  plan?: PlanView | null
  workData?: WorkHandoffSummary | null
  staffingData?: Preparation | null
  onRefresh?: () => void
}) {
  const access = useSessionAccess()
  const canReadCoverage = access.has('CRUISE_READ') || access.has('TOUR_PACKAGE_MANAGE')
  const shouldFetchStaffing = staffingData === undefined && access.has('CRUISE_READ')
  const shouldFetchWork = workData === undefined && access.has('CRUISE_READ')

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

  const model = buildPreparationReviewModel({
    plan: plan ?? null,
    work: effectiveWork ?? null,
    staffing: effectiveStaffing ?? null,
    reviewDetails: detailsQuery.data ?? null,
    coverage: coverageQuery.data ?? null,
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

  const is403 = (err: unknown) => err instanceof ApiError && err.status === 403
  const detailsError = detailsQuery.error && !is403(detailsQuery.error) ? detailsQuery.error : null
  const coverageError = coverageQuery.error && !is403(coverageQuery.error) ? coverageQuery.error : null

  const title = audience === 'ops'
    ? 'Tổng hợp hồ sơ chuẩn bị trước khi Quản lý vận hành phê duyệt'
    : 'Tổng quan rà soát cuối của Quản lý lịch trình'

  const stageCards = [
    {
      label: 'Quản lý dịch vụ và hoạt động',
      value: model.asm.status === 'COMPLETED' ? 'Đã hoàn tất' : model.asm.status === 'PENDING' ? 'Đang chuẩn bị' : 'Chưa xác minh',
      tone: model.asm.status === 'COMPLETED' ? 'success' as const : model.asm.status === 'PENDING' ? 'warning' as const : 'neutral' as const,
      meta: model.asm.coverageAvailable
        ? `${model.asm.plannedPackageServices}/${model.asm.requiredPackageServices} dịch vụ gói bắt buộc`
        : `${model.asm.plannedServiceCount} dịch vụ · ${model.asm.activityCount} hoạt động`,
    },
    {
      label: 'Quản lý tàu (Khu vực & POS)',
      value: model.ship.shipPlanStale ? 'Cần rà soát lại (lỗi thời)' : model.ship.stageCompleted ? 'Đã cấu hình' : 'Chưa hoàn tất',
      tone: model.ship.shipPlanStale ? 'error' as const : model.ship.stageCompleted ? 'success' as const : 'warning' as const,
      meta: `${model.ship.posCoveredCount}/${model.ship.activeAreaCount} khu vực có POS · ${model.ship.placedServiceCount}/${model.ship.totalPlannedServices} dịch vụ`,
    },
    {
      label: 'Quản lý nhân sự',
      value: model.hr.status === 'OPS_APPROVED'
        ? 'Quản lý vận hành đã duyệt'
        : model.hr.stageCompleted
          ? (model.hr.status === 'HR_SUBMITTED' ? 'Chờ Quản lý tàu xác nhận' : 'Đã phân công')
          : 'Chưa hoàn tất',
      tone: model.hr.status === 'OPS_APPROVED'
        ? 'success' as const
        : model.hr.stageCompleted
          ? (model.hr.status === 'HR_SUBMITTED' ? 'warning' as const : 'info' as const)
          : 'warning' as const,
      meta: `Quản lý vận hành: ${model.hr.hasOperationsManager ? 'Đã có' : 'Chưa có'} · Định biên: ${model.hr.totalAssigned}/${model.hr.totalRequired}`,
    },
    {
      label: 'Thương mại & điều khoản',
      value: plan
        ? (plan.planBlockers.length === 0 ? 'Đủ điều kiện trình' : `Còn ${plan.planBlockers.length} điều kiện chặn`)
        : 'Chưa tải được',
      tone: plan
        ? (plan.planBlockers.length === 0 ? 'success' as const : 'warning' as const)
        : 'neutral' as const,
      meta: plan ? `Bản kế hoạch #${plan.revision} · ${domainStatus('cruise.plan', plan.planStatus)}` : '—',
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
      {detailsError && (
        <Notice tone="error" title="Chưa tải đầy đủ chi tiết tàu và nhân sự">
          <p>{detailsError.message}</p>
          <Button tone="secondary" size="compact" autoWidth onClick={detailsQuery.retry}>Tải lại chi tiết</Button>
        </Notice>
      )}
      {coverageError && (
        <Notice tone="warning" title="Chưa tải được dữ liệu phủ dịch vụ gói">
          <p>{coverageError.message}</p>
        </Notice>
      )}

      {/* 1. Cruise Preparation Summary */}
      <RecordFacts
        entries={[
          ['Chuyến khởi hành', model.cruise.cruiseName ? `${model.cruise.cruiseName} (${model.cruise.cruiseCode})` : model.cruise.cruiseCode],
          ['Tàu phụ trách', model.cruise.shipName ?? 'Chưa gán tàu'],
          ['Khởi hành (UTC+7)', model.cruise.departureDatetime ? journeyTime(model.cruise.departureDatetime, SHIP_TIME_ZONE) : '—'],
          ['Trạng thái kế hoạch', model.cruise.planStatus ? `${domainStatus('cruise.plan', model.cruise.planStatus)} · Bản #${model.cruise.planRevision ?? 0}` : 'Chưa tải được'],
          ['Trạng thái nhân sự', model.cruise.staffingStatus ? `${model.cruise.staffingStatusText}${model.cruise.staffingRevision != null ? ` · Bản #${model.cruise.staffingRevision}` : ''}` : 'Chưa khởi tạo'],
          ['Sẵn sàng mở bán (tách biệt)', model.cruise.readyStatus ? domainStatus('cruise.ready', model.cruise.readyStatus) : '—'],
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

      {model.hr.status === 'HR_SUBMITTED' && !model.ship.shipPlanStale && (
        <Notice tone="info" title="Sẵn sàng cho Quản lý lịch trình rà soát và trình duyệt">
          Quản lý nhân sự đã hoàn tất phân công và chuyển trực tiếp về Quản lý lịch trình rà soát trước khi trình Quản lý vận hành phê duyệt.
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
        <summary>Chi tiết bằng chứng chuẩn bị (Quản lý dịch vụ và hoạt động · Quản lý tàu · Quản lý nhân sự)</summary>
        <div className={styles.preDepartureDisclosureBody} style={{ display: 'grid', gap: '12px' }}>
          <section aria-label="Chi tiết chuẩn bị của Quản lý dịch vụ và hoạt động">
            <h4>1. Chuẩn bị của Quản lý dịch vụ và hoạt động</h4>
            <RecordFacts
              entries={[
                ['Trạng thái bàn giao Quản lý dịch vụ và hoạt động', model.asm.status === 'COMPLETED' ? 'Đã hoàn tất' : model.asm.status === 'PENDING' ? 'Đang thực hiện' : 'Chưa xác minh'],
                ['Dịch vụ trong chương trình', String(model.asm.plannedServiceCount)],
                ['Hoạt động & tour bờ', String(model.asm.activityCount)],
                ['Độ phủ dịch vụ gói bắt buộc', model.asm.coverageAvailable ? `${model.asm.plannedPackageServices}/${model.asm.requiredPackageServices} (Thiếu: ${model.asm.missingPackageServices})` : 'Chưa có dữ liệu phủ gói'],
                ['Khung giờ vận hành dịch vụ', model.asm.operationalWindowTotal > 0 ? `${model.asm.operationalWindowTotal} khung giờ (${model.asm.uncoveredWindowTotal} khung thiếu người)` : 'Theo định biên dịch vụ'],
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
                ['Tàu & trạng thái', model.ship.shipName ? `${model.ship.shipName}${model.ship.shipStatus ? ` (${staffingShipStatusLabels[model.ship.shipStatus] ?? model.ship.shipStatus})` : ''}` : 'Chưa gán tàu'],
                ['Mô hình 3D tàu', model.ship.hasModel ? 'Đã có mô hình' : 'Chưa xác minh / chưa gắn'],
                ['Khu vực mở & POS', `${model.ship.posCoveredCount}/${model.ship.activeAreaCount} khu vực đã gắn POS`],
                ['Bố trí dịch vụ', `${model.ship.placedServiceCount}/${model.ship.totalPlannedServices} dịch vụ đã đặt khu vực`],
                ['Lỗi bố trí tồn đọng', model.ship.placementBlockerCount > 0 ? `${model.ship.placementBlockerCount} dịch vụ bị chặn` : 'Không có'],
                ['Hiệu lực phương án tàu', model.ship.shipPlanStale ? 'Lỗi thời — cần rà soát lại' : model.ship.shipPlanReady === true ? 'Hợp lệ' : 'Chưa sẵn sàng'],
              ]}
            />
          </section>

          <section aria-label="Chi tiết chuẩn bị của Quản lý nhân sự và Lãnh đạo vận hành">
            <h4>3. Chuẩn bị của Quản lý nhân sự & Lãnh đạo vận hành</h4>
            <RecordFacts
              entries={[
                ['Trạng thái yêu cầu nhân sự', model.hr.statusText],
                ['Quản lý vận hành chuyến', model.hr.hasOperationsManager ? model.hr.operationsManagers.map(m => `${m.primary}${m.secondary ? ` (${m.secondary})` : ''}`).join(', ') : 'Chưa phân công (bắt buộc)'],
                ['Thuyền trưởng (tách biệt với Quản lý vận hành)', model.hr.hasCaptain ? model.hr.captains.map(m => `${m.primary}${m.secondary ? ` (${m.secondary})` : ''}`).join(', ') : 'Chưa ghi nhận'],
                ['Định biên dịch vụ & khu vực', `${model.hr.totalAssigned}/${model.hr.totalRequired}${model.hr.shortfallCount > 0 ? ` (Thiếu ${model.hr.shortfallCount})` : ' (Đủ người)'}`],
                ['Phân ca hoạt động & tour bờ', model.hr.totalActivities > 0 ? `${model.hr.activitiesCoveredCount}/${model.hr.totalActivities} ca đủ người` : 'Không có ca yêu cầu'],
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
