import { useCallback, useState, type ComponentProps, type ReactNode } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { routes } from '@/shared/routing'
import { journeyTime } from '@/shared/lib/journey-time'
import { Badge, Button, ButtonLink, Loading, Notice, PageHeader, Panel, RecordFacts, Tabs, UnsavedForms } from '@/shared/ui'
import { useCruiseDetail } from '../hooks/useCruiseDetail'
import { usePlanQuery } from '../hooks/usePlanQuery'
import { usePageActivation } from '@/shared/lib/usePageActivation'
import { cruiseStatusLabels } from '../model/cruise-view'
import { cruiseListReturn, type DepartureSection } from '../model/preparation'
import { planReviewStates } from '../model/plan-review'
import { preparationApi } from '../api/preparation-api'
import { staffingApi } from '../staffing/staffing-api'
import { StaffingPreparation } from '../staffing/StaffingPreparation'
import { CruiseFrame } from './CruiseUI'
import { OperatingBudget } from './OperatingBudget'
import { CruiseWorkHandoff, type Work } from './CruiseWorkHandoff'
import { CruisePrograms } from './CruisePrograms'
import { PlanSnapshot } from './PlanSnapshot'
import { CruisePlanReview } from './CruisePlanReview'
import { PlanPackageSelection, FrozenPlanPackages } from './PlanPackageSelection'
import { DepartureScheduleRead } from './DepartureData'
import { DepartureDelayHistory } from './DepartureDelayHistory'
import { CruiseRegulationsPanel } from './CruiseRegulationsPanel'
import styles from './CrmCruiseWorkspace.module.css'

type Tab = 'overview' | 'schedule' | 'coordination' | 'packages' | 'dossier'
function crmTab(section: string | null, review: boolean): Tab {
  if (review || section === 'preparation') return 'dossier'
  if (section === 'schedule' || section === 'changes') return 'schedule'
  if (section === 'fare-packages') return 'packages'
  if (section === 'program' || section === 'staff' || section === 'handoff') return 'coordination'
  return 'overview'
}
const sections: Record<Tab, DepartureSection> = { overview: 'overview', schedule: 'schedule', coordination: 'staff', packages: 'fare-packages', dossier: 'preparation' }

/** CRM composes planning and coordination; department editors remain in their workspaces. */
export function CrmCruiseWorkspace({ renderRegulationAssignment }: { renderRegulationAssignment?: (id: string, onSaved: () => void) => ReactNode }) {
  const { cruiseId = '' } = useParams()
  const access = useSessionAccess()
  const [params, setParams] = useSearchParams()
  const { state, refresh } = useCruiseDetail(cruiseId, 'crm')
  const [epoch, setEpoch] = useState(0)
  const plan = usePlanQuery(cruiseId, String(epoch), access.has('CRUISE_READ'))
  const reload = () => { setEpoch(value => value + 1); plan.retry(); void refresh() }
  usePageActivation(reload, Boolean(cruiseId), ['STAFFING_', 'CRUISE_'])
  const tab = crmTab(params.get('section'), params.get('step') === 'review')
  const [visited, setVisited] = useState<Tab[]>([tab])
  if (!visited.includes(tab)) setVisited([...visited, tab])
  const onSection = (section: DepartureSection) => {
    const next = new URLSearchParams(params)
    next.set('section', section); next.delete('step'); next.delete('stage')
    setParams(next, { preventScrollReset: true })
  }
  if (!state.data) return <CruiseFrame>{state.status === 'error' ? <Notice title="Chưa mở được chuyến khởi hành" tone="error"><p>{state.error}</p><Button onClick={reload}>Thử lại</Button></Notice> : <Loading label="Đang tải chuyến khởi hành…" />}</CruiseFrame>
  const detail = state.data, cruise = detail.cruise
  const historical = cruise.status === 'COMPLETED' || cruise.status === 'CANCELLED'
  const verified = state.status === 'ready' && !plan.loading && !plan.refreshing && !plan.error && Boolean(plan.data)
  const editable = verified && cruise.status === 'DRAFT' && Boolean(plan.data && ['DRAFT', 'WITHDRAWN', 'REVISION_REQUESTED'].includes(plan.data.planStatus))
  const refreshKey = `${epoch}:${cruise.revision}`
  return <CruiseFrame><UnsavedForms><div className={styles.workspace}>
    <PageHeader title={cruise.cruiseName} breadcrumbItems={[{ label: 'Chuyến khởi hành', to: cruiseListReturn(params.get('returnTo')) }]} actions={<>
      <ButtonLink tone="secondary" to={cruiseListReturn(params.get('returnTo'))}>Danh sách chuyến</ButtonLink>
      {editable && access.canDo('CRUISE_UPDATE_DRAFT') && <ButtonLink to={routes.cruiseManagement.cruises.edit(cruiseId, { returnTo: routes.cruiseManagement.cruises.detail(cruiseId, Object.fromEntries(params.entries())) })}>Chỉnh sửa chuyến</ButtonLink>}
    </>} />
    <div className={styles.context}><strong>{cruise.cruiseCode}</strong><Badge label={cruiseStatusLabels[cruise.status]} tone={historical ? 'neutral' : 'info'} />{plan.data && !plan.error && <Badge label={planReviewStates[plan.data.planStatus].title} tone={planReviewStates[plan.data.planStatus].tone} />}<span>{detail.ship?.shipName ?? (detail.supplementaryErrors?.ship ? 'Chưa tải được tàu' : cruise.shipId ? 'Đang xác minh tàu' : 'Chưa chọn tàu')}</span><span>{journeyTime(cruise.departureDatetime)} – {journeyTime(cruise.returnDatetime)}</span></div>
    {state.status === 'error' && <Notice title="Chưa cập nhật được thông tin chuyến" tone="error"><p>{state.error}</p><Button onClick={reload}>Tải lại</Button></Notice>}
    {plan.error && <Notice title="Chưa xác minh được trạng thái hồ sơ" tone="error"><p>{plan.error.message}</p><Button onClick={plan.retry}>Thử lại</Button></Notice>}
    <Tabs id="crm-cruise" label="Nội dung chuyến khởi hành" value={tab} onChange={next => onSection(sections[next])} items={[{ key: 'overview', label: 'Tổng quan' }, { key: 'schedule', label: 'Lịch trình' }, { key: 'coordination', label: 'Phối hợp chuyến' }, { key: 'packages', label: 'Gói và giá' }, { key: 'dossier', label: 'Hồ sơ xét duyệt' }]} />
    {visited.includes('overview') && <section hidden={tab !== 'overview'} role="tabpanel" id="crm-cruise-panel-overview" aria-labelledby="crm-cruise-tab-overview" className={styles.panel}>
      <Panel title="Thông tin điều phối"><RecordFacts entries={[
        ['Khách dự kiến', cruise.expectedPassengerCount == null ? 'Chưa thiết lập' : `${cruise.expectedPassengerCount} khách`],
        ['Sức chứa tàu', detail.ship?.totalCapacity == null ? 'Chưa xác minh' : `${detail.ship.totalCapacity} khách`],
        ['Lịch trình nguồn', cruise.sourceTripCode ? `${cruise.sourceTripCode}${cruise.sourceVersionNumber != null ? ` · Phiên bản ${cruise.sourceVersionNumber}` : ''}` : 'Chưa có thông tin nguồn'],
      ]} />{cruise.sourceTripId && cruise.sourceVersionId && <ButtonLink tone="secondary" to={`${routes.cruiseManagement.trips.list()}/${encodeURIComponent(cruise.sourceTripId)}/schedule?${new URLSearchParams({ versionId: cruise.sourceVersionId, returnTo: routes.cruiseManagement.cruises.detail(cruiseId) })}`}>Xem lịch trình mẫu</ButtonLink>}
      {editable && ['CRUISE_ASSIGN_SHIP', 'CRUISE_CHANGE_SHIP'].some(permission => access.canDo(permission)) && <ButtonLink tone="secondary" to={routes.cruiseManagement.cruises.edit(cruiseId)}>Chọn hoặc đổi tàu</ButtonLink>}</Panel>
      <CrmBudget cruiseId={cruiseId} refreshKey={refreshKey} editable={editable} onChanged={reload} />
      {access.canDo('CRUISE_REGULATION_READ') && <CruiseRegulationsPanel detail={detail} loading={detail.supplementaryLoading} error={detail.supplementaryErrors?.regulations} checkEpoch={epoch} canAssign={editable && access.canDo('CRUISE_REGULATION_ASSIGN')} canReadDetail={access.canDo('CRUISE_REGULATION_READ')} onReloadDetail={reload} renderAssignment={editable ? renderRegulationAssignment : undefined} />}
    </section>}
    {visited.includes('schedule') && <section hidden={tab !== 'schedule'} role="tabpanel" id="crm-cruise-panel-schedule" aria-labelledby="crm-cruise-tab-schedule" className={styles.panel}><DepartureScheduleRead cruise={cruise} readOnly /><DepartureDelayHistory id={cruiseId} userId={access.userId ?? ''} refreshKey={epoch} /></section>}
    {visited.includes('coordination') && <section hidden={tab !== 'coordination'} role="tabpanel" id="crm-cruise-panel-coordination" aria-labelledby="crm-cruise-tab-coordination" className={styles.panel}>
      {historical ? <Panel title="Kết quả phối hợp"><p>Chỉ xem kết quả đã lưu của chuyến.</p>{plan.data?.submittedSnapshot != null ? <Button onClick={() => onSection('preparation')}>Xem hồ sơ đã gửi</Button> : <p>Chưa có dữ liệu lịch sử được xác minh.</p>}</Panel> : <CrmCoordination cruiseId={cruiseId} refreshKey={refreshKey} editable={verified && cruise.status === 'DRAFT' && access.canDo('CRUISE_PREPARATION_SUBMIT')} onChanged={reload} />}
      {historical ? plan.data?.submittedSnapshot != null && <PlanSnapshot snapshot={plan.data.submittedSnapshot} audience="crm" includePricing={false} /> : <CrmProgramResults initialOpen={params.get('section') === 'program'} cruiseId={cruiseId} departure={cruise.departureDatetime} arrival={cruise.returnDatetime} itineraryMode={cruise.itineraryMode} embedded onChanged={reload} />}
      <Button tone="secondary" autoWidth onClick={() => onSection('preparation')}>Rà soát hồ sơ xét duyệt</Button>
    </section>}
    {visited.includes('packages') && <section hidden={tab !== 'packages'} role="tabpanel" id="crm-cruise-panel-packages" aria-labelledby="crm-cruise-tab-packages" className={styles.panel}>
      {historical ? plan.data?.submittedSnapshot != null ? <FrozenPlanPackages snapshot={plan.data.submittedSnapshot} /> : <Notice title="Chưa có bằng chứng gói và giá lịch sử"><p>Chưa xác minh được gói đã áp dụng cho chuyến.</p></Notice> : <PlanPackageSelection cruiseId={cruiseId} refreshKey={refreshKey} preparation readOnly={!editable} onSaved={reload} />}
    </section>}
    {visited.includes('dossier') && <section hidden={tab !== 'dossier'} role="tabpanel" id="crm-cruise-panel-dossier" aria-labelledby="crm-cruise-tab-dossier" className={styles.panel}><CruisePlanReview cruiseId={cruiseId} itineraryMode={cruise.itineraryMode} refreshKey={refreshKey} mode="dossier" packageSelectionPlacement="external" historical={historical} readOnly={historical || !verified} onSection={onSection} onChanged={reload} /></section>}
  </div></UnsavedForms></CruiseFrame>
}
function CrmBudget({ cruiseId, refreshKey, editable, onChanged }: { cruiseId: string; refreshKey: string; editable: boolean; onChanged: () => void }) {
  const query = useReadQuery(`crm-budget:${cruiseId}:${refreshKey}`, useCallback(signal => preparationApi.operatingBudget(cruiseId, signal), [cruiseId]), `crm-budget:${cruiseId}`)
  return <Panel title="Ngân sách vận hành"><OperatingBudget cruiseId={cruiseId} budget={query.data} loading={query.loading || query.refreshing} loadError={query.error} retry={query.retry} onSaved={onChanged} readOnly={!editable} /></Panel>
}
function CrmCoordination({ cruiseId, refreshKey, editable, onChanged }: { cruiseId: string; refreshKey: string; editable: boolean; onChanged: () => void }) {
  const access = useSessionAccess()
  const allowed = access.has('CRUISE_PREPARATION_READ') || access.has('CRUISE_PREPARATION_SUBMIT')
  const staffing = useReadQuery(`crm-staffing:${cruiseId}:${refreshKey}:${allowed}`, useCallback(signal => allowed ? staffingApi.preparation(cruiseId, signal) : Promise.resolve(null), [cruiseId, allowed]), `crm-staffing:${cruiseId}`)
  const work = useReadQuery(`crm-handoffs:${cruiseId}:${refreshKey}:${allowed}`, useCallback(signal => allowed ? apiRequest<Work>(`/cruise-work/${encodeURIComponent(cruiseId)}`, { signal }) : Promise.resolve(null), [cruiseId, allowed]), `crm-handoffs:${cruiseId}`)
  const budget = useReadQuery(`crm-coordination-budget:${cruiseId}:${refreshKey}:${allowed}`, useCallback(signal => allowed ? preparationApi.operatingBudget(cruiseId, signal) : Promise.resolve(null), [cruiseId, allowed]))
  return <Panel title="Tiến độ phối hợp chuyến">
    {!allowed ? <Notice title="Chưa có quyền xem tiến độ"><p>Liên hệ quản trị viên để kiểm tra phạm vi công việc.</p></Notice> : <>
      <StaffingPreparation cruiseId={cruiseId} refreshKey={refreshKey} providedQuery={staffing} presentation="coordination" readOnly={!editable} onStarted={onChanged} onBudgetRequired={budget.retry} onRefresh={onChanged} />
      <CruiseWorkHandoff cruiseId={cruiseId} providedQuery={work} coordinated budgetAmount={budget.data?.amountVnd ?? null} budgetLoading={budget.loading || budget.refreshing} budgetUnavailable={!editable || Boolean(budget.error)} />
    </>}
  </Panel>
}

function CrmProgramResults({ initialOpen, ...props }: ComponentProps<typeof CruisePrograms> & { initialOpen: boolean }) {
  const [expanded, setExpanded] = useState(initialOpen)
  const [opened, setOpened] = useState(initialOpen)
  return <details className={styles.disclosure} open={expanded} onToggle={event => { const next = event.currentTarget.open; setExpanded(next); if (next) setOpened(true) }}><summary>Kết quả chương trình, hoạt động và dịch vụ</summary>{opened && <CruisePrograms {...props} />}</details>
}
