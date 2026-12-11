import { CrmDossierInsurance } from './CrmDossierInsurance'
import { formatVndDecimalDisplay } from '../model/finance-insurance-workflow'
import { useCallback, useEffect, useState } from 'react'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { businessErrorMessage } from '@/shared/api/business-errors'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { routes } from '@/shared/routing'
import { journeyTime } from '@/shared/lib/journey-time'
import { useSessionAccess } from '@/shared/auth'
import { Badge, Button, ButtonLink, DataTable, Loading, Notice, Panel, RecordFacts, SafeMarkdown, Tabs } from '@/shared/ui'
import type { RegulationDocument } from '../api/crm-v3-api'
import {
  BUNDLE_STATUS_LABELS,
  cruiseServiceBundleApi,
  type BundleStatus,
  type ServiceBundle,
} from '../api/cruise-service-bundle-api'
import { listOptionalInsuranceAddons, type OptionalInsuranceAddon } from '../api/insurance-api'
import type { PlanView } from '../api/mainflow-api'
import { staffingApi } from '../staffing/staffing-api'
import { evidenceRow, evidenceText } from '../model/plan-evidence'
import { decodeV3DossierSnapshot } from '../model/v3-dossier-snapshot'
import { crmV3StatusLabel } from '../model/crm-v3-workflow'
import { resolveCommercialFromSnapshot } from '../model/commercial-terms'
import {
  decodeSubmittedRegulationEvidence,
  formatEffectivePeriod,
  REGULATION_SCOPE_LABELS,
} from '../model/cruise-regulation-evidence'
import { CommercialChargeBreakdown } from './CommercialChargeBreakdown'
import { PlanSnapshot } from './PlanSnapshot'
import { FrozenPlanPackages } from './PlanPackageSelection'
import { OpsV3ProgramPrices } from './OpsV3ProgramPrices'
import styles from './OpsV3.module.css'

export function OpsV3ReviewSummary({ plan, current, onReload }: { plan: PlanView; current: boolean; onReload?: () => void }) {
  const [tab, setTab] = useState<'overview' | 'program' | 'commercial' | 'preparation' | 'regulations'>('overview')
  const snapshot = plan.submittedSnapshot
  const submittedCruise = evidenceRow(evidenceRow(snapshot).cruise)
  const shipVerified = !!plan.shipId && submittedCruise.ship_id === plan.shipId
  const approval = plan.staffingApproval
  const requestId = approval?.requestId
  const active = tab === 'preparation' && current && !!requestId
  const details = useReadQuery(`ops-v3-ship-plan:${plan.cruiseId}:${requestId}:${approval?.revision}:${plan.revision}:${active}`, useCallback(
    signal => active && requestId ? staffingApi.reviewDetails(requestId, signal) : Promise.resolve(null), [requestId, active]))
  const resourceHealth = useReadQuery(
    `ops-v3-resource-health:${plan.cruiseId}:${requestId}:${approval?.revision}:${plan.revision}:${active}`,
    useCallback(
      signal => active && requestId ? staffingApi.resourceHealth(requestId, plan.cruiseId, signal) : Promise.resolve(null),
      [requestId, plan.cruiseId, active],
    ),
  )
  const [bundleLifecycleBusyId, setBundleLifecycleBusyId] = useState('')
  const [bundleReconciling, setBundleReconciling] = useState(false)
  const [bundleFeedback, setBundleFeedback] = useState('')
  const [bundleError, setBundleError] = useState('')
  const [pendingBundleLifecycle, setPendingBundleLifecycle] = useState<{
    action: 'activate' | 'archive'
    packageId: string
    packageCode: string
    packageName: string
    targetStatus: BundleStatus
    expectedRevision: number
  } | null>(null)
  const bundlesActive = tab === 'commercial' && current
  const serviceBundles = useReadQuery(
    `ops-v3-service-bundles:${plan.cruiseId}:${plan.revision}:${bundlesActive}`,
    useCallback(
      signal => (bundlesActive ? cruiseServiceBundleApi.list(plan.cruiseId, signal) : Promise.resolve(null)),
      [bundlesActive, plan.cruiseId],
    ),
  )

  async function handleOpsBundleLifecycle(bundle: ServiceBundle, action: 'activate' | 'archive') {
    if (bundleLifecycleBusyId || pendingBundleLifecycle) return
    const intent = {
      action,
      packageId: bundle.packageId,
      packageCode: bundle.packageCode,
      packageName: bundle.packageName,
      targetStatus: (action === 'activate' ? 'ACTIVE' : 'ARCHIVED') as BundleStatus,
      expectedRevision: bundle.commercialRevision,
    }
    setBundleLifecycleBusyId(`${action}:${bundle.packageId}`)
    setBundleError('')
    setBundleFeedback('')
    try {
      if (action === 'activate') {
        await cruiseServiceBundleApi.activate(plan.cruiseId, bundle.packageId, bundle.commercialRevision)
        setBundleFeedback(`Đã kích hoạt mở bán gói dịch vụ ${bundle.packageName}.`)
      } else {
        await cruiseServiceBundleApi.archive(plan.cruiseId, bundle.packageId, bundle.commercialRevision)
        setBundleFeedback(`Đã lưu trữ gói dịch vụ ${bundle.packageName}.`)
      }
      serviceBundles.retry()
      onReload?.()
    } catch (cause) {
      if (mutationOutcomeUnknown(cause)) {
        try {
          const latest = await cruiseServiceBundleApi.list(plan.cruiseId)
          const matched = latest.find(
            b =>
              b.packageId === intent.packageId
              && b.commercialRevision > intent.expectedRevision
              && b.status === intent.targetStatus,
          )
          if (matched) {
            setBundleFeedback(`Đã đối chiếu từ máy chủ: trạng thái gói ${matched.packageName} đã được cập nhật.`)
            serviceBundles.retry()
            onReload?.()
            return
          }
        } catch {
          // Keep unresolved state for explicit operator reconciliation.
        }
        setPendingBundleLifecycle(intent)
        return
      }
      const msg = cause instanceof ApiError
        ? (cause.code ? businessErrorMessage(cause.code, cause.message) : cause.message)
        : cause instanceof Error ? cause.message : 'Không thể cập nhật trạng thái gói dịch vụ.'
      setBundleError(msg)
    } finally {
      setBundleLifecycleBusyId('')
    }
  }

  async function reconcileOpsBundleLifecycle() {
    if (!pendingBundleLifecycle || bundleReconciling) return
    setBundleReconciling(true)
    setBundleError('')
    try {
      const latest = await cruiseServiceBundleApi.list(plan.cruiseId)
      const currentRow = latest.find(b => b.packageId === pendingBundleLifecycle.packageId)
      if (
        currentRow
        && currentRow.commercialRevision > pendingBundleLifecycle.expectedRevision
        && currentRow.status === pendingBundleLifecycle.targetStatus
      ) {
        setPendingBundleLifecycle(null)
        setBundleFeedback(`Đã đối chiếu từ máy chủ: trạng thái gói ${currentRow.packageName} đã được cập nhật.`)
        serviceBundles.retry()
        onReload?.()
      } else if (!currentRow || currentRow.commercialRevision > pendingBundleLifecycle.expectedRevision) {
        setPendingBundleLifecycle(null)
        serviceBundles.retry()
        onReload?.()
        setBundleError('Gói dịch vụ đã thay đổi bởi cập nhật khác trên máy chủ. Đã tải lại trạng thái mới nhất.')
      } else {
        serviceBundles.retry()
        setBundleError(
          'Máy chủ chưa ghi nhận thay đổi trạng thái vừa gửi. Yêu cầu trước đó có thể vẫn đang xử lý; trạng thái chờ đối chiếu vẫn được giữ để tránh gửi trùng.',
        )
      }
    } catch (cause) {
      setBundleError(cause instanceof Error ? cause.message : 'Chưa thể đối chiếu lại từ máy chủ.')
    } finally {
      setBundleReconciling(false)
    }
  }
  const decodedSnapshot = decodeV3DossierSnapshot(snapshot)
  const { workforceRequirementV3, workforceTeamsV3, menuPricesV3 } = decodedSnapshot
  const isApprovedPlan = plan.planStatus === 'APPROVED'
  const shipPlan = !details.stale
    && details.data?.request.id === requestId
    && details.data?.request.cruiseId === plan.cruiseId
    && details.data.request.workflowVersion === 'V3'
    && details.data.request.revision === approval?.revision
    ? details.data
    : null
  const phase = approval?.status ?? ''
  const afterAsm = ['PENDING_FINANCE','PENDING_SHIP_REVIEW','SHIP_REVIEWED','PLANNER_CONFIRMED','OPS_APPROVED'].includes(phase)
  const afterFinance = ['PENDING_SHIP_REVIEW','SHIP_REVIEWED','PLANNER_CONFIRMED','OPS_APPROVED'].includes(phase)
  const afterShip = ['SHIP_REVIEWED','PLANNER_CONFIRMED','OPS_APPROVED'].includes(phase)
  return <section className={styles.stack} aria-label="Rà soát hồ sơ đã trình">
    <Tabs id="ops-v3-dossier" label="Nội dung rà soát" value={tab} onChange={setTab} items={[
      { key: 'overview', label: 'Tổng quan' }, { key: 'program', label: 'Lịch trình và chương trình' },
      { key: 'commercial', label: 'Phương án thương mại' }, { key: 'preparation', label: 'Kết quả chuẩn bị' }, { key: 'regulations', label: 'Quy định' },
    ]}/>
    <div id={`ops-v3-dossier-panel-${tab}`} role="tabpanel" aria-labelledby={`ops-v3-dossier-tab-${tab}`} className={styles.stack}>
      {tab === 'overview' && <Panel title="Thông tin hồ sơ">
        <RecordFacts entries={[[ 'Chuyến khởi hành', plan.cruiseName ?? plan.cruiseCode ], ['Tàu hiện hành', plan.shipName ?? 'Chưa xác minh tên tàu'],
          ['Đối chiếu với tàu trong bản đã trình', shipVerified ? 'Cùng tàu theo mã tham chiếu' : 'Chưa xác minh trùng với tàu hiện hành'],
          ['Bản đã trình', plan.submittedRevision == null ? 'Chưa có' : String(plan.submittedRevision)],
          ['Người trình', plan.submittedByName ?? 'Chưa có dữ liệu'], ['Trạng thái chuẩn bị', crmV3StatusLabel(phase)]]}/>
        {snapshot ? <PlanSnapshot snapshot={snapshot} includePricing={false} section="summary"/> : <p>Chưa có bản đã trình để đối chiếu.</p>}
      </Panel>}
      {tab === 'program' && (snapshot ? <>
        <PlanSnapshot snapshot={snapshot} includePricing={false} section="schedule"/>
        <OpsV3ProgramPrices snapshot={snapshot}/>
        <details><summary>Lịch hoạt động, tour bờ và phục vụ đã trình</summary>
          <PlanSnapshot snapshot={snapshot} includePricing={false} showProgramPrices={false} section="program"/>
        </details>
      </> : <p>Chưa có bản chương trình đã trình.</p>)}
      {tab === 'commercial' && (snapshot ? <>
        <PlanSnapshot snapshot={snapshot} includePricing={false} section="cabin-rates"/>
        <FrozenPlanPackages snapshot={snapshot} showSaleCaps showTermsSummary={false}/>
        <FrozenChargeCatalog snapshot={snapshot} submittedRevision={plan.submittedRevision}/>
        {menuPricesV3.length > 0 && (
          <Panel
            title="Giá thực đơn trong bản hồ sơ đã trình"
            subtitle={isApprovedPlan
              ? `Bản chụp đã phê duyệt (Phiên bản trình ${plan.submittedRevision ?? '—'}).`
              : `Bản chụp đề xuất (Phiên bản trình ${plan.submittedRevision ?? '—'}) — chưa phải giá bán đã phê duyệt.`}
          >
            <DataTable
              label="Danh sách giá thực đơn đã trình"
              headers={['Món', 'Nhà cung cấp', 'Giá vốn', isApprovedPlan ? 'Giá bán đã phê duyệt' : 'Giá bán đề xuất']}
              numericColumns={[2, 3]}
            >
              {menuPricesV3.map(row => (
                <tr key={row.selectionId}>
                  <td>{row.displayName ?? row.itemCode ?? '—'}</td>
                  <td>{row.supplierName ?? '—'}</td>
                  <td data-numeric="true">{row.unitCostVnd != null ? `${Number(row.unitCostVnd).toLocaleString('vi-VN')} ₫` : '—'}</td>
                  <td data-numeric="true">{row.saleAmountVnd != null ? `${Number(row.saleAmountVnd).toLocaleString('vi-VN')} ₫` : '—'}</td>
                </tr>
              ))}
            </DataTable>
          </Panel>
        )}
        <Panel
          title="Gói dịch vụ độc lập hiện hành (dữ liệu trực tiếp)"
          subtitle="Dữ liệu trực tiếp ngoài bản chụp trình duyệt; gói chỉ được mở bán sau khi giá dịch vụ/hoạt động được phê duyệt."
        >
          {pendingBundleLifecycle && (
            <Notice title="Cần đối chiếu trạng thái gói dịch vụ" tone="warning">
              <p>
                Kết nối bị gián đoạn trước khi máy chủ xác nhận thao tác cho gói <strong>{pendingBundleLifecycle.packageCode}</strong>.
                Đối chiếu từ máy chủ trước khi thực hiện thao tác khác.
              </p>
              <Button size="compact" onClick={() => void reconcileOpsBundleLifecycle()} busy={bundleReconciling}>
                Đối chiếu lại từ máy chủ
              </Button>
            </Notice>
          )}
          {bundleError && <Notice title="Không hoàn tất thao tác gói dịch vụ" tone="error">{bundleError}</Notice>}
          {bundleFeedback && <Notice title="Đã cập nhật gói dịch vụ" tone="success">{bundleFeedback}</Notice>}
          {serviceBundles.loading && <Loading label="Đang tải gói dịch vụ độc lập…" />}
          {serviceBundles.error && (
            <Notice title="Không tải được gói dịch vụ độc lập hiện hành" tone="error">
              <p>{serviceBundles.error.message}</p>
              <Button size="compact" tone="secondary" onClick={serviceBundles.retry}>Thử lại</Button>
            </Notice>
          )}
          {!serviceBundles.loading && !serviceBundles.error && (serviceBundles.data?.length ?? 0) === 0 && (
            <p>Chưa có gói dịch vụ độc lập nào cho chuyến này.</p>
          )}
          {(serviceBundles.data?.length ?? 0) > 0 && (() => {
            const rows = serviceBundles.data ?? []
            const hasActions = rows.some(b => b.canActivate || b.canArchive)
            return (
              <DataTable
                label="Danh sách gói dịch vụ độc lập hiện hành"
                headers={
                  hasActions
                    ? ['Gói dịch vụ', 'Thành phần', 'Giá bán thuần', 'Hạn mức (Còn / Tổng)', 'Trạng thái', 'Thao tác']
                    : ['Gói dịch vụ', 'Thành phần', 'Giá bán thuần', 'Hạn mức (Còn / Tổng)', 'Trạng thái']
                }
                numericColumns={[1, 2, 3]}
              >
                {rows.map(b => (
                  <tr key={b.packageId}>
                    <td><strong>{b.packageName}</strong> ({b.packageCode})</td>
                    <td data-numeric="true">{b.components.length}</td>
                    <td data-numeric="true">{b.netPrice != null ? `${Number(b.netPrice).toLocaleString('vi-VN')} ₫` : '—'}</td>
                    <td data-numeric="true">{b.quotaRemaining} / {b.maxSaleQuantity}</td>
                    <td><Badge label={BUNDLE_STATUS_LABELS[b.status]} tone={b.status === 'ACTIVE' ? 'success' : 'neutral'} /></td>
                    {hasActions && (
                      <td>
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                          {b.canActivate && b.status === 'INACTIVE' && (
                            <Button
                              size="compact"
                              busy={bundleLifecycleBusyId === `activate:${b.packageId}`}
                              disabled={Boolean(bundleLifecycleBusyId) || Boolean(pendingBundleLifecycle)}
                              onClick={() => void handleOpsBundleLifecycle(b, 'activate')}
                            >
                              Kích hoạt mở bán
                            </Button>
                          )}
                          {b.canArchive && b.status !== 'ARCHIVED' && (
                            <Button
                              size="compact"
                              tone="text"
                              busy={bundleLifecycleBusyId === `archive:${b.packageId}`}
                              disabled={Boolean(bundleLifecycleBusyId) || Boolean(pendingBundleLifecycle)}
                              onClick={() => void handleOpsBundleLifecycle(b, 'archive')}
                            >
                              Lưu trữ
                            </Button>
                          )}
                          {!b.canActivate && !b.canArchive && '—'}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </DataTable>
            )
          })()}
        </Panel>
        <Panel title="Bảo hiểm cơ sở hiện hành" subtitle="Bằng chứng hiện hành từ Bộ phận tài chính; không thay thế bản hồ sơ đã trình hoặc quyền lợi hành khách đã chốt.">
          <CrmDossierInsurance cruiseId={plan.cruiseId} refreshKey={`${plan.revision}:${current}`} includeOptional={false} />
        </Panel>
        <OpsOptionalInsuranceSummary cruiseId={plan.cruiseId} />
      </> : <p>Chưa có phương án thương mại đã trình.</p>)}
      {tab === 'preparation' && <Panel title="Kết quả chuẩn bị hiện hành">
        {!current && <Notice title="Chưa xác minh dữ liệu hiện hành" tone="warning">Tải lại hồ sơ để kiểm tra trạng thái chuẩn bị.</Notice>}
        <RecordFacts entries={[
          ['Chương trình', afterAsm ? 'Đã qua bước bàn giao dịch vụ' : 'Chưa xác minh đã bàn giao'],
          ['Bước Tài chính', afterFinance ? 'Hồ sơ đã qua bước xác nhận bảo hiểm' : 'Chưa xác minh đã xác nhận'],
          ['Hiệu lực bảo hiểm', 'Xem bằng chứng hiện hành trong phần Phương án thương mại'],
          ['Bước Quản lý tàu', afterShip ? 'Đã qua bước xác nhận phương án tàu' : 'Chưa xác minh đã xác nhận'],
          ['Điều kiện phương án tàu', shipPlan?.request.shipPlanStale === true ? 'Phương án cần rà soát lại' :
            shipPlan?.shipPlanReady === true ? 'Máy chủ ghi nhận phương án sẵn sàng' : shipPlan?.shipPlanReady === false ? 'Máy chủ ghi nhận chưa sẵn sàng' : 'Chưa xác minh'],
          ['Đội vận hành thuê ngoài', workforceTeamsV3.length > 0
            ? `${workforceTeamsV3.length} đội nhân lực trong bản trình${workforceRequirementV3?.minCrew != null ? ` (định biên tối thiểu ${workforceRequirementV3.minCrew} thuyền viên, ${workforceRequirementV3.minHousekeeping ?? '—'} buồng phòng)` : ''}`
            : 'Kiểm tra điều kiện READY do máy chủ trả về.'],
        ]}/>
        {workforceTeamsV3.length > 0 && (
          <DataTable
            label="Đội nhân lực thuê ngoài trong bản trình"
            headers={['Đội nhân lực', 'Phiên bản đội', 'Quân số / Số ngày', 'Đơn giá', 'Căn cứ định biên']}
            numericColumns={[1, 3]}
          >
            {workforceTeamsV3.map(row => (
              <tr key={row.assignmentId}>
                <td>{row.teamName ?? row.teamCode ?? '—'}</td>
                <td data-numeric="true">{row.teamRevision != null ? `v${row.teamRevision}` : '—'}</td>
                <td>{`${row.headcount ?? '—'} người · ${row.billableDays ?? '—'} ngày`}</td>
                <td data-numeric="true">{row.unitCost != null ? `${Number(row.unitCost).toLocaleString('vi-VN')} ₫` : '—'}</td>
                <td>{row.requirementEvidence ?? '—'}</td>
              </tr>
            ))}
          </DataTable>
        )}
        {shipPlan && shipPlan.plannedServices.some(svc => (svc.supplyAssignments?.length ?? 0) > 0) && (
          <DataTable
            label="Bố trí vị trí và POS theo phân công nhà cung cấp"
            headers={['Dịch vụ', 'Nhà cung cấp', 'Khu vực / POS', 'Trạng thái vị trí']}
          >
            {shipPlan.plannedServices.flatMap(svc =>
              (svc.supplyAssignments ?? []).map(sa => {
                const area = shipPlan.areas.find(a => a.areaId === sa.effectiveAreaId)
                const pos = area?.terminals.find(t => t.terminalId === sa.effectiveTerminalId)
                  ?? shipPlan.terminalOptions.find(t => t.terminalId === sa.effectiveTerminalId)
                return (
                  <tr key={sa.supplyAssignmentId}>
                    <td>{svc.name}</td>
                    <td>{sa.supplierName}</td>
                    <td>
                      {area?.name ?? 'Chưa bố trí khu vực'}
                      {pos ? ` · ${pos.name}` : sa.effectiveTerminalId ? ' · POS đã gắn' : ''}
                    </td>
                    <td>
                      <Badge
                        label={sa.placementValid ? 'Hợp lệ' : 'Chưa hoàn tất'}
                        tone={sa.placementValid ? 'success' : 'warning'}
                      />
                    </td>
                  </tr>
                )
              }),
            )}
          </DataTable>
        )}
        {details.loading && current && <Loading label="Đang đối chiếu phương án tàu…"/>}
        {requestId && current && (
          <section aria-label="Tình trạng tài nguyên dùng chung">
            <h3>Tình trạng tài nguyên dùng chung (chỉ đọc)</h3>
            {resourceHealth.loading && <Loading label="Đang đọc tình trạng tài nguyên dùng chung…" />}
            {resourceHealth.error && (
              <Notice title="Chưa đọc được tình trạng tài nguyên dùng chung" tone="warning">
                <p>Không ảnh hưởng đến quyền phê duyệt; bạn có thể tải lại để xem bằng chứng tài nguyên dùng chung.</p>
                <Button tone="secondary" size="compact" onClick={resourceHealth.retry}>Tải lại tài nguyên</Button>
              </Notice>
            )}
            {resourceHealth.data && !resourceHealth.loading && !resourceHealth.error && (
              resourceHealth.data.sharedPhysicalResources.length === 0
              && resourceHealth.data.historicalStaffConflicts.length === 0 ? (
                <p>Chưa ghi nhận khu vực, máy POS dùng chung hoặc nhân sự gắn nhiều dịch vụ.</p>
              ) : (
                <>
                  {resourceHealth.data.sharedPhysicalResources.length > 0 && (
                    <ul>
                      {resourceHealth.data.sharedPhysicalResources.map(res => (
                        <li key={res.physicalResourceId}>
                          <strong>{res.areaName}</strong> · {res.serviceIds.length} dịch vụ · {res.terminalIds.length} POS · Nhóm sức chứa: {res.capacityPoolCount}
                        </li>
                      ))}
                    </ul>
                  )}
                  {resourceHealth.data.historicalStaffConflicts.length > 0 && (
                    <p>
                      Ghi nhận {resourceHealth.data.historicalStaffConflicts.length} nhân sự xuất hiện ở nhiều dịch vụ (chưa khẳng định trùng khung giờ vận hành; không tự động chặn phê duyệt).
                    </p>
                  )}
                </>
              )
            )}
          </section>
        )}
        {onReload && <Button tone="secondary" size="compact" onClick={onReload}>Làm mới hồ sơ</Button>}
      </Panel>}
      {tab === 'regulations' && (snapshot ? <><PlanSnapshot snapshot={snapshot} includePricing={false} section="regulations"/><SubmittedDocuments cruiseId={plan.cruiseId} snapshot={snapshot}/></> :
        <p>Chưa có bản quy định đã trình.</p>)}
    </div>
    {!!plan.recentEvents?.length && <details>
      <summary>Lịch sử quyết định</summary>
      <ol>{plan.recentEvents.map(event => <li key={event.eventId}>
        <strong>{decisionLabel[event.action] ?? 'Cập nhật hồ sơ'}</strong>
        {' · Bản ' + event.revision}{event.occurredAt && ' · ' + journeyTime(event.occurredAt)}
        {event.actorId === plan.submittedBy && plan.submittedByName && <span> · {plan.submittedByName}</span>}
        {evidenceText(event.reason) && <p>{event.reason}</p>}
      </li>)}</ol>
    </details>}
  </section>
}

const decisionLabel: Record<string, string> = {
  SUBMIT: 'Trình hồ sơ', SUPPLEMENT_PREPARATION: 'Gửi bổ sung hồ sơ', WITHDRAW: 'Thu hồi hồ sơ',
  APPROVE: 'Phê duyệt', REJECT: 'Từ chối', REQUEST_REVISION: 'Yêu cầu bổ sung', SET_READY: 'Xác nhận sẵn sàng',
}

function FrozenChargeCatalog({ snapshot, submittedRevision }: { snapshot: unknown; submittedRevision?: number | null }) {
  const evidence = resolveCommercialFromSnapshot(snapshot, {
    context: 'submitted',
    revision: submittedRevision,
  })
  return (
    <Panel>
      <CommercialChargeBreakdown evidence={evidence} allowOpsCatalogLinks />
    </Panel>
  )
}

type ResolvedDocEntry =
  | { status: 'loading' }
  | { status: 'ready'; doc: RegulationDocument }
  | { status: 'error'; message: string }

const opsDocCache = new Map<string, RegulationDocument>()
const OPS_DOC_CONCURRENCY = 4

async function fetchOpsRegulationVersion(id: string, signal: AbortSignal): Promise<RegulationDocument> {
  const row = await apiRequest<RegulationDocument>('/regulation-documents/' + encodeURIComponent(id), { signal })
  if (
    row?.id !== id
    || typeof row.contentVi !== 'string'
    || typeof row.titleVi !== 'string'
    || typeof row.documentCode !== 'string'
    || !Number.isSafeInteger(row.version)
    || row.version < 1
    || typeof row.effectiveFrom !== 'string'
    || !['ALL', 'DOMESTIC', 'INTERNATIONAL'].includes(row.scope)
  ) {
    throw new ApiError('Chưa xác minh được đúng phiên bản văn bản.', 502)
  }
  return row
}

function SubmittedDocuments({ cruiseId, snapshot }: { cruiseId: string; snapshot: unknown }) {
  const access = useSessionAccess()
  const decoded = decodeSubmittedRegulationEvidence(snapshot)
  const ids = decoded.documentVersions.ids
  const authorized = access.roles.includes('OPERATIONS_MANAGER') && access.has('REGULATION_READ')
  const sessionKey = `${access.userId ?? 'anon'}:${cruiseId}`
  const idsKey = ids.join(',')
  const [entries, setEntries] = useState<Record<string, ResolvedDocEntry>>({})
  const [expandedId, setExpandedId] = useState<string>('')
  const [reloadNonce, setReloadNonce] = useState(0)

  useEffect(() => {
    if (!authorized || !ids.length) return
    const controller = new AbortController()
    let active = true

    const toFetch = ids.filter(id => !opsDocCache.has(`${sessionKey}:${id}`))
    if (!toFetch.length) return () => { active = false; controller.abort() }

    let cursor = 0
    const worker = async () => {
      while (active && cursor < toFetch.length) {
        const currentId = toFetch[cursor]
        cursor += 1
        try {
          const doc = await fetchOpsRegulationVersion(currentId, controller.signal)
          if (!active) return
          opsDocCache.set(`${sessionKey}:${currentId}`, doc)
          setEntries(prev => ({ ...prev, [`${sessionKey}:${currentId}`]: { status: 'ready', doc } }))
        } catch (cause) {
          if (!active || controller.signal.aborted) return
          const message = cause instanceof Error && cause.message.trim()
            ? cause.message
            : 'Máy chủ chưa trả được nội dung của phiên bản được tham chiếu.'
          setEntries(prev => ({ ...prev, [`${sessionKey}:${currentId}`]: { status: 'error', message } }))
        }
      }
    }

    const workers = Array.from({ length: Math.min(OPS_DOC_CONCURRENCY, toFetch.length) }, () => worker())
    void Promise.all(workers)

    return () => {
      active = false
      controller.abort()
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authorized, sessionKey, idsKey, reloadNonce])

  if (!ids.length) return null

  const entryFor = (id: string): ResolvedDocEntry => {
    const cacheKey = `${sessionKey}:${id}`
    const cached = opsDocCache.get(cacheKey)
    if (cached) return { status: 'ready', doc: cached }
    return entries[cacheKey] ?? { status: 'loading' }
  }

  const retrySingle = (id: string) => {
    const cacheKey = `${sessionKey}:${id}`
    opsDocCache.delete(cacheKey)
    setEntries(prev => {
      const next = { ...prev }
      delete next[cacheKey]
      return next
    })
    setReloadNonce(n => n + 1)
  }

  const readyCount = ids.filter(id => entryFor(id).status === 'ready').length
  const errorCount = ids.filter(id => entryFor(id).status === 'error').length
  const loadingCount = ids.filter(id => entryFor(id).status === 'loading').length

  return (
    <Panel title="Văn bản chính sách chung trong hồ sơ đã trình">
      {!authorized ? (
        <p>Chưa có quyền đọc nội dung phiên bản văn bản được tham chiếu.</p>
      ) : (
        <div className={styles.stack}>
          <div className={styles.summaryStrip} role="status">
            <span>Tổng tham chiếu: <strong>{ids.length}</strong></span>
            <span>Đã xác minh: <strong>{readyCount}</strong></span>
            {errorCount > 0 && <span>Chưa đọc được: <strong>{errorCount}</strong></span>}
          </div>
          {loadingCount > 0 && <Loading label={`Đang đối chiếu ${loadingCount} phiên bản văn bản…`} />}
          <div className={styles.docList}>
            {ids.map((id, index) => {
              const entry = entryFor(id)
              if (entry.status === 'loading') {
                return (
                  <article key={id} className={styles.docCard}>
                    <p className={styles.docMeta}>Đang tải phiên bản văn bản #{index + 1}…</p>
                  </article>
                )
              }
              if (entry.status === 'error') {
                return (
                  <article key={id} className={styles.docCard}>
                    <Notice title={`Chưa xác minh được văn bản tham chiếu #${index + 1}`} tone="warning">
                      <p>{entry.message}</p>
                      <Button tone="secondary" size="compact" onClick={() => retrySingle(id)}>Thử tải lại</Button>
                    </Notice>
                  </article>
                )
              }
              const { doc } = entry
              const isOpen = expandedId === id
              return (
                <article key={id} className={styles.docCard}>
                  <div className={styles.docHeader}>
                    <div className={styles.docHeading}>
                      <h4>{doc.titleVi}</h4>
                      <div className={styles.docMeta}>
                        {doc.documentCode && <span className={styles.docCode}>{doc.documentCode}</span>}
                        <span>Phiên bản {doc.version}</span>
                        <span>{REGULATION_SCOPE_LABELS[doc.scope] ?? doc.scope}</span>
                        <span>{formatEffectivePeriod(doc.effectiveFrom, doc.effectiveTo)}</span>
                      </div>
                    </div>
                    <div className={styles.docActions}>
                      <Badge label="Đúng phiên bản đã trình" tone="info" />
                      <Button
                        tone="secondary"
                        size="compact"
                        aria-expanded={isOpen}
                        onClick={() => setExpandedId(current => current === id ? '' : id)}
                      >
                        {isOpen ? 'Thu gọn nội dung' : 'Xem nội dung'}
                      </Button>
                      <ButtonLink
                        tone="text"
                        size="compact"
                        autoWidth
                        to={routes.operations.regulationDocuments.detail(doc.id)}
                      >
                        Xem chi tiết phiên bản
                      </ButtonLink>
                    </div>
                  </div>
                  {isOpen && (
                    <div className={styles.docBody}>
                      <SafeMarkdown content={doc.contentVi} emptyLabel="Văn bản chưa có nội dung." />
                    </div>
                  )}
                </article>
              )
            })}
          </div>
        </div>
      )}
    </Panel>
  )
}

function OpsOptionalInsuranceSummary({ cruiseId }: { cruiseId: string }) {
  const addonsQuery = useReadQuery<OptionalInsuranceAddon[]>(
    `ops-v3-optional-insurance:${cruiseId}`,
    useCallback(signal => listOptionalInsuranceAddons(cruiseId, signal), [cruiseId]),
  )
  const items = addonsQuery.data ?? []
  return (
    <Panel
      title="Gói bảo hiểm bổ sung (Chỉ đọc — Tùy chọn cho hành khách)"
      subtitle="Hiển thị các gói bảo hiểm bổ sung Tài chính đã cấu hình; không thay thế bảo hiểm cơ sở và không phải điều kiện mở bán."
    >
      {addonsQuery.loading && <Loading label="Đang tải gói bảo hiểm bổ sung…" />}
      {addonsQuery.error && (
        <Notice title="Chưa tải được danh sách gói bảo hiểm bổ sung" tone="warning">
          <p>{addonsQuery.error.message}</p>
          <Button size="compact" tone="secondary" onClick={addonsQuery.retry}>Thử lại</Button>
        </Notice>
      )}
      {!addonsQuery.loading && !addonsQuery.error && items.length === 0 && (
        <p>Chưa có gói bảo hiểm bổ sung nào được cấu hình cho chuyến này.</p>
      )}
      {!addonsQuery.loading && !addonsQuery.error && items.length > 0 && (
        <DataTable
          label="Danh sách gói bảo hiểm bổ sung"
          headers={['Mã gói', 'Phí/người/ngày', 'Mức bồi thường tối đa', 'Trạng thái']}
          numericColumns={[1, 2]}
        >
          {items.map(addon => (
            <tr key={addon.selectionId}>
              <th scope="row">{addon.planCode}</th>
              <td data-numeric="true">{formatVndDecimalDisplay(addon.premiumPerPersonDayVnd)}</td>
              <td data-numeric="true">{formatVndDecimalDisplay(addon.sumInsuredVnd)}</td>
              <td>
                <Badge
                  label={addon.status === 'CONFIRMED' ? 'Đã xác nhận cấu hình' : addon.status === 'SUPERSEDED' ? 'Đã thay thế / Ngừng bán' : addon.status}
                  tone={addon.status === 'CONFIRMED' ? 'success' : 'neutral'}
                />
              </td>
            </tr>
          ))}
        </DataTable>
      )}
    </Panel>
  )
}
