import { useCallback, useMemo, useRef, useState } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, DataTable, Empty, Loading, Notice, Panel } from '@/shared/ui'
import { supplierWorkforceApi } from '../api/supplier-workforce-api'
import { crmV3StatusLabel } from '../model/crm-v3-workflow'
import type { SourceLoadState } from '../model/preparation-review-model'
import {
  formatWorkforceBlocker,
  formatWorkforceMoney,
  groupWorkforceRolesByDepartment,
  pricingUnitLabel,
  resolveAssignmentProvenance,
  resolveRequirementLifecycle,
  roleLabel,
  trafficScopeLabel,
  WORKFORCE_DUTY_LABELS,
  type AssignmentDetail,
  type ResolvedRequirement,
} from '../model/supplier-workforce'
import { staffingApi, staffingError, type Preparation } from '../staffing/staffing-api'
import { CrmAssignedManagers } from './CrmAssignedManagers'
import { CrmWorkforceTeamPicker } from './CrmWorkforceTeamPicker'
import styles from './CrmWorkforceWorkspace.module.css'

function readErrorCopy(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
    if (error.status === 403) return 'Tài khoản không có quyền hoặc không thuộc phạm vi phụ trách chuyến này.'
    return error.message || fallback
  }
  return error instanceof Error ? error.message : fallback
}

function formatCredentialEntries(raw: Record<string, unknown>): string[] {
  const entries: string[] = []
  for (const [key, val] of Object.entries(raw)) {
    if (val === null || val === undefined || val === false) continue
    if (val === true) {
      entries.push(`${roleLabel(key)}: Bắt buộc`)
    } else if (typeof val === 'string' || typeof val === 'number') {
      entries.push(`${roleLabel(key)}: ${String(val)}`)
    } else if (Array.isArray(val) && val.length > 0) {
      entries.push(`${roleLabel(key)}: ${val.map(item => String(item)).join(', ')}`)
    }
  }
  return entries
}

function sumAuthoritativeTotals(assignments: AssignmentDetail[]): { currency: string; total: number }[] {
  const totals = new Map<string, number>()
  for (const item of assignments) {
    if (item.status === 'CANCELLED') continue
    if (item.totalCostVnd == null || item.totalCostVnd === '') continue
    const amount = typeof item.totalCostVnd === 'number' ? item.totalCostVnd : Number(item.totalCostVnd)
    if (!Number.isFinite(amount)) continue
    const currency = item.currency || 'VND'
    totals.set(currency, (totals.get(currency) ?? 0) + amount)
  }
  return Array.from(totals.entries()).map(([currency, total]) => ({ currency, total }))
}

function RequirementSummary({
  approvedRequirement,
  planningRequirement,
  blockers,
}: {
  approvedRequirement: ResolvedRequirement | null
  planningRequirement: ResolvedRequirement | null
  blockers: string[]
}) {
  const requirement = approvedRequirement ?? planningRequirement
  const isAmbiguous = blockers.includes('WORKFORCE_REQUIREMENT_AMBIGUOUS')
  const lifecycle = useMemo(
    () =>
      requirement
        ? resolveRequirementLifecycle({
            operationalReady: requirement.operationalReady,
            planningReady: requirement.planningReady,
            dataOrigin: requirement.dataOrigin,
          })
        : null,
    [requirement],
  )
  const roleBreakdown = useMemo(
    () => groupWorkforceRolesByDepartment(requirement?.minimumRoleCounts),
    [requirement],
  )
  const credentialEntries = useMemo(
    () => formatCredentialEntries(requirement?.credentialRequirements ?? {}),
    [requirement],
  )

  if (!requirement || !lifecycle) {
    return (
      <Notice title="Chưa có định biên nhân lực đã duyệt cho chuyến" tone="warning">
        <p>Quản lý vận hành cần thiết lập và phê duyệt định biên nhân lực phù hợp với tàu hoặc loại tàu của chuyến trước khi gửi yêu cầu chuẩn bị chuyến.</p>
        {blockers.length > 0 && (
          <ul className={styles.blockerList}>
            {blockers.map(code => <li key={code}>{formatWorkforceBlocker(code)}</li>)}
          </ul>
        )}
      </Notice>
    )
  }

  return (
    <div className={styles.sectionGrid}>
      <div className={styles.requirementStatusRow}>
        <div>
          <strong className={styles.requirementCodeHeading}>
            {requirement.requirementCode} · {requirement.businessVersion != null ? `Phiên bản ${requirement.businessVersion}` : `Lần cập nhật ${requirement.revision}`}
          </strong>
        </div>
        <Badge label={lifecycle.badgeLabel} tone={lifecycle.badgeTone} />
      </div>

      {isAmbiguous && (
        <Notice title="Định biên nhân lực bị trùng khớp — cần Quản lý vận hành rà soát" tone="error">
          <p>{formatWorkforceBlocker('WORKFORCE_REQUIREMENT_AMBIGUOUS')}</p>
        </Notice>
      )}
      {!isAmbiguous && (lifecycle.validityTitle || blockers.length > 0) && (
        <Notice
          title={lifecycle.validityTitle || 'Điều kiện hiệu lực cần Quản lý vận hành hoàn thiện'}
          tone="warning"
        >
          {lifecycle.validityMessage && <p>{lifecycle.validityMessage}</p>}
          {blockers.length > 0 && (
            <ul className={styles.blockerList}>
              {blockers.map(code => <li key={code}>{formatWorkforceBlocker(code)}</li>)}
            </ul>
          )}
          {requirement.evidence && (
            <p className={styles.validityEvidence}>
              <strong>Căn cứ hồ sơ:</strong> {requirement.evidence}
            </p>
          )}
        </Notice>
      )}

      <dl className={styles.facts}>
        <div>
          <dt>Phạm vi áp dụng</dt>
          <dd>{requirement.shipId ? 'Theo tàu thực tế' : requirement.shipTypeId ? 'Theo loại tàu' : 'Chung'}</dd>
        </div>
        <div>
          <dt>Phạm vi tuyến</dt>
          <dd>{trafficScopeLabel(requirement.trafficScope)}</dd>
        </div>
        <div>
          <dt>Hành khách phục vụ tối đa</dt>
          <dd>{requirement.maxServicePassengers > 0 ? `${requirement.maxServicePassengers} khách` : 'Không giới hạn'}</dd>
        </div>
        <div>
          <dt>Thuyền viên tối thiểu</dt>
          <dd>{requirement.minCrew} người</dd>
        </div>
        <div>
          <dt>Buồng phòng tối thiểu</dt>
          <dd>{requirement.minHousekeeping} người</dd>
        </div>
        <div>
          <dt>Tổng định biên theo chức danh</dt>
          <dd><strong>{roleBreakdown.totalHeadcount} người</strong></dd>
        </div>
      </dl>

      {roleBreakdown.groups.length > 0 && (
        <div className={styles.sectionGrid}>
          <div className={styles.roleTotalBar}>
            <span>Cơ cấu chức danh theo bộ phận nghiệp vụ ({roleBreakdown.groups.length} bộ phận · {roleBreakdown.roleCount} chức danh)</span>
            <strong>Tổng nhân lực: {roleBreakdown.totalHeadcount} người</strong>
          </div>
          <div className={styles.roleDepartmentGrid}>
            {roleBreakdown.groups.map(group => (
              <section key={group.id} className={styles.roleDepartmentCard} aria-label={group.label}>
                <div className={styles.roleDepartmentHeader}>
                  <h4>{group.label}</h4>
                  <span className={styles.roleDepartmentSubtotal}>{group.subtotal} người</span>
                </div>
                <dl className={styles.roleDepartmentList}>
                  {group.items.map(item => (
                    <div key={item.code}>
                      <dt>{item.label}</dt>
                      <dd>{item.count} người</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        </div>
      )}

      {credentialEntries.length > 0 && (
        <div className={styles.sectionGrid}>
          <p className={styles.muted}>Yêu cầu chứng chỉ áp dụng</p>
          <div className={styles.chipList}>
            {credentialEntries.map(label => (
              <span key={label} className={styles.chip}>{label}</span>
            ))}
          </div>
        </div>
      )}
      {requirement.evidence && !lifecycle.validityTitle && (
        <p className={styles.muted}>Căn cứ định biên: {requirement.evidence}</p>
      )}
    </div>
  )
}

export function CrmWorkforceWorkspace({
  cruiseId,
  refreshKey,
  preparation,
  preparationSource,
  canDispatch,
  onReload,
  onBudget,
}: {
  cruiseId: string
  refreshKey: string
  preparation: Preparation | null
  preparationSource: SourceLoadState
  canDispatch: boolean
  onReload: () => void
  onBudget: () => void
}) {
  const access = useSessionAccess()
  const [localTick, setLocalTick] = useState(0)
  const [dispatching, setDispatching] = useState(false)
  const [reconciling, setReconciling] = useState(false)
  const [dispatchError, setDispatchError] = useState('')
  const [dispatchSuccess, setDispatchSuccess] = useState('')
  const [dispatchUncertain, setDispatchUncertain] = useState(false)
  const dispatchLock = useRef(false)

  const canReadOptions = access.roles.includes('CRUISE_MANAGER') && access.has('CRUISE_PREPARATION_SUBMIT')
  const canReadSummary =
    access.has('CRUISE_PREPARATION_SUBMIT')
    || access.roles.includes('OPERATIONS_MANAGER')
    || access.roles.includes('SHIP_MANAGER')
    || access.roles.includes('FINANCE_OFFICER')

  const request = preparation?.request?.workflowVersion === 'V3' ? preparation.request : null
  const waiting = !request || ['RETURNED', 'CANCELLED'].includes(request.status)
  const canEditWorkforce = canDispatch && canReadOptions && waiting
  const includePlanning = canEditWorkforce
  const shouldFetchOptions = canReadOptions && preparationSource !== 'loading'

  const optionsQuery = useReadQuery(
    `crm-workforce-options:${cruiseId}:${refreshKey}:${localTick}:${shouldFetchOptions}:${includePlanning}`,
    useCallback(
      signal => (shouldFetchOptions ? supplierWorkforceApi.options(cruiseId, signal, { includePlanning }) : Promise.resolve(null)),
      [cruiseId, shouldFetchOptions, includePlanning],
    ),
    `crm-workforce-options:${cruiseId}:${includePlanning}`,
  )

  const summaryQuery = useReadQuery(
    `crm-workforce-summary:${cruiseId}:${refreshKey}:${localTick}:${canReadSummary}`,
    useCallback(
      signal => (canReadSummary ? supplierWorkforceApi.summary(cruiseId, signal) : Promise.resolve(null)),
      [cruiseId, canReadSummary],
    ),
    `crm-workforce-summary:${cruiseId}`,
  )

  const summary = summaryQuery.data
  const options = optionsQuery.data

  const approvedRequirement = summary?.requirement?.operationalReady
    ? summary.requirement
    : options?.requirement?.operationalReady
      ? options.requirement
      : null

  const planningRequirement = !approvedRequirement && options?.requirement && !options.requirement.operationalReady
    ? options.requirement
    : null

  const requirementBlockers = useMemo(() => {
    const set = new Set<string>(options?.requirementBlockers ?? [])
    for (const code of summary?.blockers ?? []) {
      if (code.includes('REQUIREMENT')) set.add(code)
    }
    return Array.from(set)
  }, [options?.requirementBlockers, summary?.blockers])

  const activeAssignments = useMemo(
    () => (summary?.assignments ?? []).filter(item => item.status !== 'CANCELLED'),
    [summary?.assignments],
  )

  const hasPlanningAssignments = useMemo(
    () => activeAssignments.some(item => resolveAssignmentProvenance(item, options?.teams ?? []) === 'PLANNING_ESTIMATE'),
    [activeAssignments, options?.teams],
  )

  const supplierNameById = useMemo(() => {
    const map = new Map<string, string>()
    for (const team of options?.teams ?? []) {
      if (team.supplierId && team.supplierName) map.set(team.supplierId, team.supplierName)
    }
    for (const offering of options?.offerings ?? []) {
      if (offering.supplierId && offering.supplierName) map.set(offering.supplierId, offering.supplierName)
    }
    return map
  }, [options?.teams, options?.offerings])

  const authoritativeTotals = useMemo(
    () => sumAuthoritativeTotals(activeAssignments),
    [activeAssignments],
  )
  const missingCostCount = activeAssignments.filter(row =>
    row.totalCostVnd == null || row.totalCostVnd === '' || !Number.isFinite(Number(row.totalCostVnd)),
  ).length

  const confirmedManagers = summary?.managers ?? {
    financeOfficerId: null,
    shipManagerId: null,
    operationsManagerId: null,
  }
  const managersKey = `${confirmedManagers.financeOfficerId ?? ''}|${confirmedManagers.shipManagerId ?? ''}|${confirmedManagers.operationsManagerId ?? ''}`

  const managersComplete = Boolean(
    confirmedManagers.financeOfficerId
    && confirmedManagers.shipManagerId
    && confirmedManagers.operationsManagerId
    && new Set([
      confirmedManagers.financeOfficerId,
      confirmedManagers.shipManagerId,
      confirmedManagers.operationsManagerId,
    ]).size === 3,
  )

  const summaryBlockers = useMemo(() => {
    const set = new Set<string>([
      ...requirementBlockers,
      ...(summary?.blockers ?? []),
    ])
    return Array.from(set)
  }, [requirementBlockers, summary?.blockers])

  const preparationVerified = preparationSource === 'ready' || preparationSource === 'empty'
  const summaryVerified = Boolean(summary) && !summaryQuery.error && !summaryQuery.refreshing
  const hasBudget = preparation?.hasOperatingBudget === true
  const hasScheduleRevision = preparation != null && Number.isSafeInteger(preparation.scheduleRevision) && preparation.scheduleRevision >= 0

  const canSubmitV3 =
    canEditWorkforce
    && preparationVerified
    && summaryVerified
    && hasBudget
    && hasScheduleRevision
    && managersComplete
    && summaryBlockers.length === 0
    && !dispatching
    && !dispatchUncertain

  const refreshAll = useCallback(() => {
    setLocalTick(tick => tick + 1)
    onReload()
  }, [onReload])

  async function reconcileDispatch() {
    if (reconciling || dispatchLock.current) return
    setReconciling(true)
    setDispatchError('')
    try {
      const latest = await staffingApi.preparation(cruiseId)
      const latestReq = latest.request?.workflowVersion === 'V3' ? latest.request : null
      if (latestReq && !['RETURNED', 'CANCELLED'].includes(latestReq.status)) {
        setDispatchUncertain(false)
        setDispatchSuccess(`Đã xác minh yêu cầu chuẩn bị đã được tạo. Trạng thái hiện tại: ${crmV3StatusLabel(latestReq.status)}.`)
      } else {
        setDispatchUncertain(false)
        setDispatchSuccess('Hệ thống xác nhận yêu cầu chuẩn bị chưa được tạo. Bạn có thể kiểm tra lại điều kiện và gửi lại.')
      }
      setLocalTick(tick => tick + 1)
      onReload()
    } catch (cause) {
      setDispatchError(staffingError(cause))
      // Keep dispatchUncertain = true when canonical readback fails; never allow blind POST retry.
    } finally {
      setReconciling(false)
    }
  }

  async function handleDispatchV3() {
    if (!canSubmitV3 || !preparation || dispatchLock.current) return
    dispatchLock.current = true
    setDispatching(true)
    setDispatchError('')
    setDispatchSuccess('')
    setDispatchUncertain(false)
    try {
      const created = await staffingApi.send(cruiseId, {
        workflowVersion: 'V3',
        assignedManagersConfirmed: true,
        expectedScheduleRevision: preparation.scheduleRevision,
      })
      setDispatchSuccess(`Đã gửi yêu cầu chuẩn bị chuyến. Trạng thái hiện tại: ${crmV3StatusLabel(created.status)}.`)
      setLocalTick(tick => tick + 1)
      onReload()
    } catch (cause) {
      if (mutationOutcomeUnknown(cause)) {
        setDispatchUncertain(true)
      } else {
        setDispatchError(staffingError(cause))
        if (cause instanceof ApiError && cause.code === 'PREPARATION_BUDGET_REQUIRED') {
          onBudget()
        }
        if (cause instanceof ApiError && cause.status === 409) {
          setLocalTick(tick => tick + 1)
          onReload()
        }
      }
    } finally {
      dispatchLock.current = false
      setDispatching(false)
    }
  }

  const activeRequirement = approvedRequirement ?? planningRequirement
  const sectionRequirementLifecycle = activeRequirement
    ? resolveRequirementLifecycle({
        operationalReady: activeRequirement.operationalReady,
        planningReady: activeRequirement.planningReady,
        dataOrigin: activeRequirement.dataOrigin,
      })
    : null

  return (
    <div className={styles.workspace}>
      {/* Section 1: Workforce Requirement */}
      <Panel
        id="crm-coordination-needs"
        title={
          sectionRequirementLifecycle
            ? `1. ${sectionRequirementLifecycle.sectionTitle}`
            : '1. Định biên nhân lực'
        }
        subtitle={
          sectionRequirementLifecycle?.kind === 'APPROVED'
            ? 'Hồ sơ định biên đã được Quản lý vận hành phê duyệt và có hiệu lực vận hành.'
            : sectionRequirementLifecycle
              ? 'Đang hiển thị hồ sơ tham khảo chưa duyệt vận hành — không thay thế định biên an toàn đã duyệt.'
              : 'Yêu cầu tối thiểu về thuyền viên, buồng phòng và chứng chỉ theo tàu hoặc loại tàu.'
        }
      >
        <div className={styles.sectionGrid}>
          <div className={styles.groupHeader}>
            <span className={styles.muted}>
              {summaryQuery.refreshing || optionsQuery.refreshing
                ? 'Đang đối chiếu định biên và phân công…'
                : sectionRequirementLifecycle?.kind === 'APPROVED'
                  ? 'Hồ sơ định biên có hiệu lực vận hành do Quản lý vận hành phê duyệt.'
                  : 'Trạng thái hồ sơ định biên được đối chiếu trực tiếp từ máy chủ.'}
            </span>
            <Button tone="text" size="compact" autoWidth busy={summaryQuery.refreshing || optionsQuery.refreshing} onClick={refreshAll}>
              Tải lại dữ liệu
            </Button>
          </div>
          {!canReadSummary ? (
            <Notice title="Chưa có quyền xem định biên nhân lực" tone="neutral">
              <p>Tài khoản hiện tại không có quyền tra cứu thông tin nhân lực của chuyến này.</p>
            </Notice>
          ) : summaryQuery.loading && !summary && optionsQuery.loading && !options ? (
            <Loading label="Đang tải định biên nhân lực…" />
          ) : summaryQuery.error && !summary && optionsQuery.error && !options ? (
            <Notice title="Chưa tải được định biên nhân lực" tone="error">
              <p>{readErrorCopy(summaryQuery.error, 'Không thể tải dữ liệu nhân lực của chuyến.')}</p>
              <Button tone="secondary" size="compact" autoWidth onClick={refreshAll}>Thử lại</Button>
            </Notice>
          ) : (
            <RequirementSummary
              approvedRequirement={approvedRequirement}
              planningRequirement={planningRequirement}
              blockers={requirementBlockers}
            />
          )}
        </div>
      </Panel>

      {/* Section 2: Outsourced Workforce Assignment */}
      <Panel
        id="crm-coordination-teams"
        title="2. Phân công đội nhân lực thuê ngoài"
        subtitle="Ưu tiên chọn đội vận hành tàu và đội buồng phòng đã duyệt từ nhà cung cấp."
      >
        {!canReadOptions && !canReadSummary ? (
          <Notice title="Không có quyền xem phân công nhân lực thuê ngoài" tone="neutral">
            <p>Chỉ Quản lý lịch trình phụ trách chuyến hoặc bộ phận liên quan mới xem được danh sách này.</p>
          </Notice>
        ) : optionsQuery.loading && !options && canReadOptions ? (
          <Loading label="Đang tải danh sách đội nhân lực khả dụng…" />
        ) : optionsQuery.error && !options && canReadOptions ? (
          <Notice title="Chưa tải được danh sách đội nhân lực khả dụng" tone="error">
            <p>{readErrorCopy(optionsQuery.error, 'Không thể tải danh sách đội nhân lực thuê ngoài.')}</p>
            <Button tone="secondary" size="compact" autoWidth onClick={optionsQuery.retry}>Thử lại</Button>
          </Notice>
        ) : (
          <CrmWorkforceTeamPicker
            cruiseId={cruiseId}
            teams={options?.teams ?? []}
            offerings={options?.offerings ?? []}
            assignments={summary?.assignments ?? []}
            editable={canEditWorkforce}
            allowPlanningContext={includePlanning}
            refreshing={Boolean(optionsQuery.refreshing || summaryQuery.refreshing)}
            onMutated={refreshAll}
          />
        )}
      </Panel>

      {/* Section 3: Managers and Company Staff */}
      <Panel
        id="crm-coordination-managers"
        title="3. Người phụ trách và nhân sự nội bộ"
        subtitle="Xác nhận 3 người phụ trách riêng biệt (Tài chính, Quản lý tàu, Quản lý vận hành) và tùy chọn nhân sự nội bộ."
      >
        {!canReadOptions && !summary ? (
          <Notice title="Chưa có dữ liệu người phụ trách" tone="neutral">
            <p>Cần quyền chuẩn bị chuyến của Quản lý lịch trình để cấu hình người phụ trách.</p>
          </Notice>
        ) : (optionsQuery.loading && !options && canReadOptions) || (summaryQuery.loading && !summary) ? (
          <Loading label="Đang tải danh sách người phụ trách…" />
        ) : optionsQuery.error && !options && canReadOptions ? (
          <Notice title="Chưa tải được danh sách ứng viên người phụ trách" tone="error">
            <p>{readErrorCopy(optionsQuery.error, 'Không thể tải danh sách ứng viên quản lý.')}</p>
            <Button tone="secondary" size="compact" autoWidth onClick={optionsQuery.retry}>Thử lại</Button>
          </Notice>
        ) : (
          <CrmAssignedManagers
            key={managersKey}
            cruiseId={cruiseId}
            managerOptions={options?.managers ?? { finance: [], ship: [], operations: [] }}
            confirmedManagers={confirmedManagers}
            companyStaffOptions={options?.companyStaff ?? []}
            assignedCompanyStaff={summary?.companyStaff ?? []}
            editable={canEditWorkforce}
            canEditManagers={summary?.canEditManagers ?? null}
            managerEditBlockers={summary?.managerEditBlockers ?? []}
            summaryVerified={Boolean(summary && !summaryQuery.error && !summaryQuery.stale)}
            refreshing={Boolean(optionsQuery.refreshing || summaryQuery.refreshing)}
            onMutated={refreshAll}
          />
        )}
      </Panel>

      {/* Section 4: Confirmed Workforce Cost Summary */}
      <Panel
        id="crm-coordination-costs"
        title="4. Tổng hợp chi phí nhân lực xác nhận"
        subtitle="Hiển thị đúng đơn giá, số lượng/ngày tính phí và thành tiền từ bản ghi xác nhận của hệ thống."
      >
        {summaryQuery.loading && !summary ? (
          <Loading label="Đang tải tổng hợp chi phí nhân lực…" />
        ) : summaryQuery.error && !summary ? (
          <Notice title="Chưa tải được tổng hợp chi phí nhân lực" tone="error">
            <p>{readErrorCopy(summaryQuery.error, 'Không thể tải chi phí nhân lực xác nhận.')}</p>
            <Button tone="secondary" size="compact" autoWidth onClick={summaryQuery.retry}>Thử lại</Button>
          </Notice>
        ) : activeAssignments.length === 0 ? (
          <Empty title="Chưa có phân công nhân lực thuê ngoài được xác nhận">
            <p>Chọn đội nhân lực ở mục 2 để hệ thống ghi nhận bản chụp chi phí chính thức.</p>
          </Empty>
        ) : (
          <div className={styles.sectionGrid}>
            <DataTable
              label="Tổng hợp chi phí nhân lực xác nhận"
              headers={['Đội / Nhiệm vụ', 'Nhà cung cấp', 'Đơn vị tính', 'Số lượng / Ngày', 'Đơn giá', 'Thành tiền']}
              numericColumns={[3, 4, 5]}
            >
              {activeAssignments.map(row => {
                const dutyLabel = row.duty ? WORKFORCE_DUTY_LABELS[row.duty] : 'Đội nhân lực'
                const memberCount = row.headcountSnapshot ?? row.memberIds.length
                const supplierLabel = row.supplierId ? (supplierNameById.get(row.supplierId) ?? '—') : '—'
                return (
                  <tr key={row.assignmentId}>
                    <td>
                      <strong>{row.teamName ?? dutyLabel}</strong>
                      <div className={styles.teamPriceMeta}>
                        {row.teamCode ? `${row.teamCode} · ` : ''}{memberCount} nhân sự
                      </div>
                    </td>
                    <td>{supplierLabel}</td>
                    <td>{pricingUnitLabel(row.pricingUnit)}</td>
                    <td className={styles.number}>
                      {row.quantity != null ? `SL ${row.quantity}` : '—'}
                      {row.billableDaysSnapshot != null ? ` · ${row.billableDaysSnapshot} ngày` : ''}
                    </td>
                    <td className={styles.number}>
                      {formatWorkforceMoney(row.unitCostVnd, row.currency ?? 'VND')}
                    </td>
                    <td className={styles.number}>
                      <strong>{formatWorkforceMoney(row.totalCostVnd, row.currency ?? 'VND')}</strong>
                    </td>
                  </tr>
                )
              })}
            </DataTable>
            {missingCostCount > 0 && (
              <Notice title="Chưa đủ dữ liệu để xác định tổng chi phí nhân lực" tone="warning">
                {missingCostCount}/{activeAssignments.length} phân công chưa có thành tiền xác nhận. Các khoản có dữ liệu bên dưới chỉ là một phần chi phí; hãy kiểm tra với người phụ trách trước khi sử dụng tổng.
              </Notice>
            )}
            {authoritativeTotals.length > 0 && (
              <div className={styles.costTotalBar}>
                <span>{missingCostCount > 0
                  ? `Chi phí có thành tiền xác nhận (${activeAssignments.length - missingCostCount}/${activeAssignments.length} phân công)`
                  : `Tổng chi phí nhân lực thuê ngoài đã xác nhận (${activeAssignments.length} phân công)`}</span>
                <strong>
                  {authoritativeTotals
                    .map(entry => formatWorkforceMoney(entry.total, entry.currency))
                    .join(' + ')}
                </strong>
              </div>
            )}
          </div>
        )}
      </Panel>

      {/* Section 5: Readiness and V3 Dispatch */}
      <Panel
        id="crm-coordination-review"
        title="5. Kiểm tra sẵn sàng và gửi yêu cầu chuẩn bị chuyến"
        subtitle="Hệ thống kiểm tra định biên, đội nhân lực thuê ngoài, 3 người phụ trách và ngân sách vận hành trước khi gửi."
      >
        <div className={styles.sectionGrid}>
          {summaryQuery.error && (
            <Notice title="Chưa xác minh được tình trạng sẵn sàng nhân lực" tone="error">
              <p>{readErrorCopy(summaryQuery.error, 'Cần tải lại tổng hợp nhân lực trước khi gửi yêu cầu chuẩn bị.')}</p>
              <Button tone="secondary" size="compact" autoWidth onClick={refreshAll}>Tải lại để xác minh</Button>
            </Notice>
          )}

          {dispatchUncertain && (
            <Notice title="Chưa xác minh kết quả gửi yêu cầu chuẩn bị" tone="warning">
              <p>Kết nối bị gián đoạn khi gửi yêu cầu chuẩn bị. Cần đối chiếu trạng thái thực tế từ máy chủ trước khi cho phép gửi lại.</p>
              <Button tone="secondary" size="compact" autoWidth busy={reconciling} onClick={() => void reconcileDispatch()}>
                Đối chiếu kết quả từ máy chủ
              </Button>
            </Notice>
          )}

          {dispatchSuccess && (
            <Notice title="Đã gửi yêu cầu chuẩn bị chuyến" tone="success">
              <p>{dispatchSuccess}</p>
            </Notice>
          )}

          {dispatchError && (
            <Notice title="Chưa gửi được yêu cầu chuẩn bị chuyến" tone="error">
              <p>{dispatchError}</p>
            </Notice>
          )}

          <dl className={styles.facts}>
            <div>
              <dt>Ngân sách vận hành</dt>
              <dd>
                <Badge
                  label={hasBudget ? 'Đã thiết lập' : 'Chưa thiết lập'}
                  tone={hasBudget ? 'success' : 'warning'}
                />
              </dd>
            </div>
            <div>
              <dt>3 người phụ trách</dt>
              <dd>
                <Badge
                  label={managersComplete ? 'Đã xác nhận đủ 3 vị trí' : 'Chưa đủ 3 vị trí riêng biệt'}
                  tone={managersComplete ? 'success' : 'warning'}
                />
              </dd>
            </div>
            <div>
              <dt>Định biên &amp; đội nhân lực</dt>
              <dd>
                <Badge
                  label={
                    !summaryVerified
                      ? 'Chưa xác minh'
                      : summaryBlockers.length === 0
                        ? 'Đáp ứng định biên'
                        : `Còn ${summaryBlockers.length} điểm chặn`
                  }
                  tone={!summaryVerified ? 'neutral' : summaryBlockers.length === 0 ? 'success' : 'warning'}
                />
              </dd>
            </div>
            <div>
              <dt>Trạng thái gửi yêu cầu</dt>
              <dd>
                <Badge
                  label={
                    !waiting && request
                      ? crmV3StatusLabel(request.status)
                      : canSubmitV3
                        ? 'Có thể gửi yêu cầu chuẩn bị'
                        : 'Chưa đủ điều kiện'
                  }
                  tone={!waiting ? 'info' : canSubmitV3 ? 'success' : 'neutral'}
                />
              </dd>
            </div>
          </dl>

          {hasPlanningAssignments && summaryBlockers.length > 0 && (
            <Notice title="Đã có lựa chọn nhân lực phục vụ lập dự toán" tone="info">
              <p>
                Đã hoàn thành lựa chọn nhân lực dự kiến để tính ngân sách. Cần bổ sung đội nhân sự thực tế đủ điều kiện trước khi gửi yêu cầu chuẩn bị chuyến.
              </p>
            </Notice>
          )}

          {summaryBlockers.length > 0 && (
            <Notice title="Các điều kiện cần hoàn thiện trước khi gửi yêu cầu chuẩn bị" tone="warning">
              <ul className={styles.blockerList}>
                {summaryBlockers.map(code => <li key={code}>{formatWorkforceBlocker(code)}</li>)}
              </ul>
            </Notice>
          )}

          {!hasBudget && canEditWorkforce && (
            <Notice title="Chưa có ngân sách vận hành" tone="warning">
              <p>Cần lưu ngân sách vận hành dự kiến trước khi gửi yêu cầu chuẩn bị chuyến.</p>
              <Button tone="secondary" size="compact" autoWidth onClick={onBudget}>Nhập ngân sách vận hành</Button>
            </Notice>
          )}

          {preparation?.requiresReplanning && waiting && (
            <Notice title="Cần đối chiếu yêu cầu trước đó đã bị hủy" tone="warning">
              <p>Kiểm tra lại định biên, đội nhân lực và người phụ trách trước khi gửi yêu cầu chuẩn bị chuyến mới.</p>
            </Notice>
          )}

          <div className={styles.readinessBar}>
            <p className={styles.muted}>
              {!waiting && request
                ? `Yêu cầu chuẩn bị chuyến đang hiệu lực (${crmV3StatusLabel(request.status)}). Theo dõi tiến độ các bộ phận ở mục 6.`
                : !canEditWorkforce
                  ? 'Hồ sơ chuyến hiện ở chế độ chỉ xem hoặc tài khoản không có quyền gửi yêu cầu chuẩn bị.'
                  : canSubmitV3
                    ? 'Tất cả điều kiện đã được xác minh. Có thể gửi yêu cầu chuẩn bị chuyến cho các bộ phận liên quan.'
                    : 'Hoàn thiện các điều kiện còn thiếu ở trên để kích hoạt nút gửi yêu cầu chuẩn bị chuyến.'}
            </p>
            {waiting && canReadOptions && (
              <Button
                busy={dispatching}
                disabled={!canSubmitV3}
                autoWidth
                onClick={() => void handleDispatchV3()}
              >
                {preparation?.requiresReplanning ? 'Gửi lại yêu cầu chuẩn bị chuyến' : 'Gửi yêu cầu chuẩn bị chuyến'}
              </Button>
            )}
          </div>
        </div>
      </Panel>
    </div>
  )
}
