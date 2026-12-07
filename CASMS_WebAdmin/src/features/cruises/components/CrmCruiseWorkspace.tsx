import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { ApiError, useReadQuery } from '@/shared/api'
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
import { crmV3Api } from '../api/crm-v3-api'
import { planPackages } from '../api/plan-packages'
import { saleTermsApi } from '../api/sale-terms'
import { isInitialPlanSubmission, saleScopeLabels, submittedSaleScope, supportsCommercialScope, type SaleScope } from '../model/crm-commercial-scope'
import { selectCrmCommercialSource } from '../model/commercial-terms'
import { CommercialChargeBreakdown } from './CommercialChargeBreakdown'
import { CrmCommercialScope } from './CrmCommercialScope'
import { CrmV3SupplySummary } from './CrmV3SupplySummary'
import { preparationApi,formatOperatingBudget } from '../api/preparation-api'
import { CruiseFrame } from './CruiseUI'
import { OperatingBudget } from './OperatingBudget'
import { PlanSnapshot } from './PlanSnapshot'
import { CruisePlanReview } from './CruisePlanReview'
import { CrmCommercialPackages, FrozenPlanPackages } from './PlanPackageSelection'
import { DepartureScheduleRead } from './DepartureData'
import { DepartureDelayHistory } from './DepartureDelayHistory'
import { CrmEconomics } from './CrmEconomics'
import { CrmCabinRateProposals } from './CrmCabinRateProposals'
import { AsmServiceBundles } from './AsmServiceBundles'
import { CrmRegulationDocuments } from './CrmRegulationDocuments'
import { CrmCoordination } from './CrmCoordination'
import { CrmProgramResults } from './CrmProgramResults'
import type { OperatingBudget as Budget } from '../api/preparation-api'
import styles from './CrmCruiseWorkspace.module.css'

type Tab = 'overview' | 'schedule' | 'coordination' | 'packages' | 'regulations' | 'dossier'
function crmTab(section: string | null, review: boolean, focus: string | null): Tab {
  if (review || section === 'preparation') return 'dossier'
  if (section === 'schedule' || section === 'changes') return 'schedule'
  if (section === 'regulations' || (section === 'fare-packages' && focus === 'crm-regulation-documents')) return 'regulations'
  if (section === 'fare-packages') return 'packages'
  if (section === 'program' || section === 'staff' || section === 'handoff') return 'coordination'
  return 'overview'
}
const sections: Record<Tab, DepartureSection> = { overview: 'overview', schedule: 'schedule', coordination: 'staff', packages: 'fare-packages', regulations: 'regulations', dossier: 'preparation' }

/** CRM composes planning and coordination; department editors remain in their workspaces. */
export const CrmCruiseWorkspace: (props: { renderRegulationAssignment?: (id: string, onSaved: () => void) => ReactNode }) => ReactNode = function CrmCruiseWorkspace() {
  const { cruiseId = '' } = useParams()
  const access = useSessionAccess()
  return <CrmTripWorkspace key={JSON.stringify([cruiseId, access.userId, access.status])} cruiseId={cruiseId}/>
}

function useCrmSource<T>(id: string, source: string, revision: number | undefined, enabled: boolean, load: (id: string, signal: AbortSignal) => Promise<T>) {
  const key = `crm:${id}:${source}`
  return useReadQuery(`${key}:${revision}:${enabled}`, useCallback(signal => enabled ? load(id, signal) : Promise.resolve(null), [enabled, id, load]), key)
}

function CrmTripWorkspace({ cruiseId }: { cruiseId: string }) {
  const access = useSessionAccess()
  const [params, setParams] = useSearchParams()
  const { state, refresh } = useCruiseDetail(cruiseId, 'crm')
  const [epoch, setEpoch] = useState(0)
  const [coordinationEpoch, setCoordinationEpoch] = useState(0)
  const [resultsOpen,setResultsOpen]=useState(params.get('section')==='program'||params.has('result'))
  const [supplyDetailsOpen, setSupplyDetailsOpen] = useState(false)
  const [proposedScope, setProposedScope] = useState<SaleScope>('WHOLE_CRUISE')
  const tab = crmTab(params.get('section'), params.get('step') === 'review', params.get('focus'))
  const [visited, setVisited] = useState<Tab[]>([tab])
  if (!visited.includes(tab)) setVisited([...visited, tab])
  const plan = usePlanQuery(cruiseId, 'crm-workspace', access.has('CRUISE_READ'))
  const revision = state.data?.cruise.revision ?? undefined
  const live = Boolean(state.data && !['COMPLETED', 'CANCELLED'].includes(state.data.cruise.status))
  const canReadV3 = access.has('CRUISE_PREPARATION_SUBMIT')
  const canReadEconomics = canReadV3 || access.has('CRUISE_PREPARATION_CONFIRM')
  const dossierVisited = visited.includes('dossier')
  const packagesVisited = visited.includes('packages')
  const regulationsVisited = visited.includes('regulations')
  const canLoadCommercial = live && (packagesVisited || dossierVisited) && access.has('CRUISE_READ')
  const canLoadRegulations = (regulationsVisited || dossierVisited) && access.has('CRUISE_READ') && canReadV3
  const budget = useCrmSource(cruiseId, 'budget', revision, live && canReadEconomics, preparationApi.operatingBudget)
  const forecast = useCrmSource(cruiseId, 'forecast', revision, live && canReadEconomics && (visited.includes('overview') || dossierVisited), crmV3Api.forecast)
  const fares = useCrmSource(cruiseId, 'official-fares', revision, canLoadCommercial && plan.data != null, planPackages)
  const terms = useCrmSource(cruiseId, 'sale-terms', revision, canLoadCommercial, saleTermsApi.readCurrent)
  const canLoadCabins = live && canReadV3 && (visited.includes('overview') || packagesVisited || dossierVisited)
  const cabins = useCrmSource(cruiseId, 'room-rates', revision, canLoadCabins, crmV3Api.cabinProposals)
  const shipId = state.data?.cruise.shipId ?? null
  const canReadCabins = access.has('CABIN_READ')
  const canLoadShipCabins = live && canReadEconomics && canReadCabins && Boolean(shipId) && (visited.includes('overview') || dossierVisited)
  const shipCabinsKey = `crm:${cruiseId}:ship-cabins:${shipId ?? 'none'}`
  const shipCabins = useReadQuery(
    `${shipCabinsKey}:${revision}:${canLoadShipCabins}`,
    useCallback(
      signal => (canLoadShipCabins && shipId ? crmV3Api.listShipCabins(shipId, signal) : Promise.resolve(null)),
      [canLoadShipCabins, shipId],
    ),
    shipCabinsKey,
  )
  const regulations = useCrmSource(cruiseId, 'regulation-documents', revision, canLoadRegulations, crmV3Api.regulations)
  const supplyCosts = useCrmSource(cruiseId, 'supply-costs', revision, live && canReadEconomics && (visited.includes('overview') || visited.includes('coordination') || dossierVisited), crmV3Api.supplyCosts)
  const program = useCrmSource(cruiseId, 'program-results', revision,
    live && canReadV3 && (resultsOpen || supplyDetailsOpen || params.get('section') === 'program'), crmV3Api.programResults)
  const refreshCommercial = () => { fares.retry(); terms.retry(); plan.retry() }
  const reload = () => {
    plan.retry(); void refresh()
    if (tab === 'overview') { budget.retry(); forecast.retry(); cabins.retry(); supplyCosts.retry(); if (canLoadShipCabins) shipCabins.retry() }
    if (tab === 'packages' || tab === 'dossier') { fares.retry(); terms.retry(); cabins.retry() }
    if (tab === 'regulations' || tab === 'dossier') { regulations.retry() }
    if (tab === 'coordination') { supplyCosts.retry(); forecast.retry(); program.retry(); setCoordinationEpoch(value => value + 1) }
    if (tab === 'schedule') setEpoch(value => value + 1)
  }
  usePageActivation(reload, Boolean(cruiseId), ['STAFFING_', 'CRUISE_'])
  const onSection = (section: DepartureSection, focus?: string) => {
    const next = new URLSearchParams(params)
    next.set('section', section); next.delete('step'); next.delete('stage')
    if (focus) next.set('focus', focus)
    else next.delete('focus')
    setParams(next, { preventScrollReset: true })
  }
  const focusId = params.get('focus')
  const sectionParam = params.get('section')
  useEffect(() => {
    if (sectionParam === 'fare-packages' && focusId === 'crm-regulation-documents') {
      const next = new URLSearchParams(params)
      next.set('section', 'regulations')
      setParams(next, { replace: true, preventScrollReset: true })
    }
  }, [sectionParam, focusId, params, setParams])
  const detailLoaded = Boolean(state.data)
  useEffect(() => {
    if (!focusId || !detailLoaded || !['crm-budget','crm-economics','crm-room-rates','crm-commercial-scope','crm-regulation-documents','crm-program-results','crm-coordination'].includes(focusId)) return
    const target = document.getElementById(focusId === 'crm-coordination' ? 'crm-cruise-panel-coordination' : focusId)
      ?? (focusId === 'crm-commercial-scope' || focusId === 'crm-room-rates' ? document.getElementById('crm-cruise-panel-packages') : null)
      ?? (focusId === 'crm-regulation-documents' ? document.getElementById('crm-cruise-panel-regulations') : null)
    if (target) {
      target.tabIndex = -1
      target.focus({ preventScroll: true })
      target.scrollIntoView({ block: 'start' })
    }
  }, [focusId, tab, detailLoaded])
  const showResults=()=>{setResultsOpen(true);onSection('program','crm-program-results')}
  const showBudget=()=>onSection('overview','crm-budget')
  if (!state.data) return <CruiseFrame>{state.status === 'error' ? <Notice title="Chưa mở được chuyến khởi hành" tone="error"><p>{state.error}</p><Button onClick={reload}>Thử lại</Button></Notice> : <Loading label="Đang tải chuyến khởi hành…" />}</CruiseFrame>
  const detail = state.data, cruise = detail.cruise
  const historical = cruise.status === 'COMPLETED' || cruise.status === 'CANCELLED'
  const verified = state.status === 'ready' && !plan.loading && !plan.refreshing && !plan.error && Boolean(plan.data)
  const editable = verified && cruise.status === 'DRAFT' && Boolean(plan.data && ['DRAFT', 'WITHDRAWN', 'REVISION_REQUESTED'].includes(plan.data.planStatus))
  const refreshKey = `${coordinationEpoch}:${cruise.revision}`
  const canEditV3 = editable && access.canDo('CRUISE_PREPARATION_SUBMIT')
  const preparing = Boolean(plan.data && isInitialPlanSubmission(plan.data.planStatus))
  const submitted = !preparing && plan.data?.submittedSnapshot != null
  const commercialSupported = supportsCommercialScope(plan.data)
  const scopeVisible = plan.data?.unifiedPackageReview && (!plan.data.staffingApproval || plan.data.staffingApproval.workflowVersion === 'V3')
  const commercialCurrent = verified && !fares.stale && !terms.stale && fares.data != null && terms.data != null
  const scope = preparing ? proposedScope : submittedSaleScope(plan.data?.submittedSnapshot) ?? 'WHOLE_CRUISE'
  const commercial = { scope, fareCount: fares.data?.selections.length ?? null, currency: terms.data?.currency ?? null, current: commercialCurrent }
  const capacity = detail.supplementaryLoading || detail.supplementaryErrors?.capacity ? null : detail.capacity.shipTotalCapacity
  const budgetAmount = budget.stale ? null : budget.data?.amountVnd ?? null
  const reviewData = {
    forecast, budgetAmount, capacity, cabins, regulations, fares, terms, supplyCosts,
    canReadV3, canReadEconomics, historical, commercial,
    sourceCode: cruise.sourceTripCode, sourceVersion: cruise.sourceVersionNumber,
    ship: detail.ship?.shipName, departure: cruise.departureDatetime, returning: cruise.returnDatetime,
  }
  return <CruiseFrame><UnsavedForms><div className={styles.workspace}>
    <PageHeader title={cruise.cruiseName} breadcrumbItems={[{ label: 'Chuyến khởi hành', to: cruiseListReturn(params.get('returnTo')) }]} actions={<>
      <ButtonLink tone="secondary" to={cruiseListReturn(params.get('returnTo'))}>Danh sách chuyến</ButtonLink>
      {editable && access.canDo('CRUISE_UPDATE_DRAFT') && <ButtonLink to={routes.cruiseManagement.cruises.edit(cruiseId, { returnTo: routes.cruiseManagement.cruises.detail(cruiseId, Object.fromEntries(params.entries())) })}>Chỉnh sửa chuyến</ButtonLink>}
    </>} />
    <section className={styles.cruiseIdentity} aria-label="Thông tin chuyến khởi hành"><div className={styles.identityStatus}><strong>{cruise.cruiseCode}</strong><Badge label={cruiseStatusLabels[cruise.status]} tone={historical?'neutral':'info'}/>{plan.data&&!plan.error&&<Badge label={planReviewStates[plan.data.planStatus].title} tone={planReviewStates[plan.data.planStatus].tone}/>}</div><dl className={styles.identityFacts}><div><dt>Tàu</dt><dd>{detail.ship?.shipName??(cruise.shipId?'Chưa xác minh được tàu':'Chưa chọn tàu')}</dd></div><div><dt>Khởi hành</dt><dd>{journeyTime(cruise.departureDatetime)}</dd></div><div><dt>Kết thúc</dt><dd>{journeyTime(cruise.returnDatetime)}</dd></div><div><dt>Khách dự kiến</dt><dd>{cruise.expectedPassengerCount==null?'Chưa thiết lập':`${cruise.expectedPassengerCount} khách`}</dd></div></dl></section>
    {state.status === 'error' && <Notice title="Chưa cập nhật được thông tin chuyến" tone="error"><p>{state.error}</p><Button onClick={reload}>Tải lại</Button></Notice>}
    {plan.error && <Notice title="Chưa xác minh được trạng thái hồ sơ" tone="error"><p>{plan.error.message}</p><Button onClick={plan.retry}>Thử lại</Button></Notice>}
    <Tabs id="crm-cruise" label="Nội dung chuyến khởi hành" value={tab} onChange={next => onSection(sections[next])} items={[{ key: 'overview', label: 'Tổng quan' }, { key: 'schedule', label: 'Lịch trình' }, { key: 'coordination', label: 'Phối hợp chuyến' }, { key: 'packages', label: 'Gói và giá' }, { key: 'regulations', label: 'Quy định' }, { key: 'dossier', label: 'Hồ sơ xét duyệt' }]} />
    {visited.includes('overview') && <section hidden={tab !== 'overview'} role="tabpanel" id="crm-cruise-panel-overview" aria-labelledby="crm-cruise-tab-overview" className={styles.panel}>
      <div className={styles.overviewGrid}>
       <section className={styles.overviewSection}><h2>Thông tin chuyến</h2><RecordFacts entries={[["Khách dự kiến",cruise.expectedPassengerCount==null?'Chưa thiết lập':`${cruise.expectedPassengerCount} khách`],["Thời gian",`${journeyTime(cruise.departureDatetime)} – ${journeyTime(cruise.returnDatetime)}`]]}/></section>
       <section className={styles.overviewSection}><h2>Tàu được chọn</h2><RecordFacts entries={[["Tàu",detail.ship?.shipName??'Chưa xác minh'],["Sức chứa",detail.ship?.totalCapacity==null?'Chưa xác minh':`${detail.ship.totalCapacity} khách`]]}/>{editable&&['CRUISE_ASSIGN_SHIP','CRUISE_CHANGE_SHIP'].some(permission=>access.canDo(permission))&&<ButtonLink tone="secondary" to={routes.cruiseManagement.cruises.edit(cruiseId,{returnTo:routes.cruiseManagement.cruises.detail(cruiseId,Object.fromEntries(params.entries()))})}>Chọn hoặc đổi tàu</ButtonLink>}</section>
       <div id="crm-budget" tabIndex={-1} className={styles.overviewSection}><CrmBudget query={budget} cruiseId={cruiseId} editable={editable} onChanged={()=>{budget.retry(); forecast.retry(); plan.retry()}} historical={historical} snapshot={plan.data?.submittedSnapshot}/></div>
       <section className={styles.overviewSection}><h2>Lịch trình nguồn</h2><p>{cruise.sourceTripCode??'Chưa có thông tin nguồn'}{cruise.sourceVersionNumber!=null?` · Phiên bản ${cruise.sourceVersionNumber}`:''}</p>{cruise.sourceTripId&&cruise.sourceVersionId&&<ButtonLink tone="secondary" to={`${routes.cruiseManagement.trips.list()}/${encodeURIComponent(cruise.sourceTripId)}/schedule?${new URLSearchParams({versionId:cruise.sourceVersionId,returnTo:routes.cruiseManagement.cruises.detail(cruiseId)})}`}>Xem lịch trình mẫu</ButtonLink>}</section>
      </div>
      {!historical && canReadEconomics && <CrmEconomics anchorId="crm-economics" cruiseId={cruiseId} refreshKey={String(cruise.revision)} forecast={forecast} budget={budgetAmount} capacity={capacity} expectedPassengers={cruise.expectedPassengerCount ?? null} canEdit={canEditV3 && !budget.stale && budget.data?.canEdit === true} onChanged={()=>{forecast.retry(); plan.retry()}} plan={plan} cabins={cabins} shipCabins={shipCabins} shipId={cruise.shipId ?? null} canReadCabins={canReadCabins} supplyCosts={supplyCosts} currency={terms.data?.currency ?? null} plannedScope={cruise.plannedScope ?? null}/>}
    </section>}
    {visited.includes('schedule') && <section hidden={tab !== 'schedule'} role="tabpanel" id="crm-cruise-panel-schedule" aria-labelledby="crm-cruise-tab-schedule" className={styles.panel}><DepartureScheduleRead cruise={cruise} readOnly presentation="crm" toolbarAction={<Button tone="text" onClick={showResults}>Xem kết quả chương trình</Button>} /><DepartureDelayHistory id={cruiseId} userId={access.userId ?? ''} refreshKey={epoch} /></section>}
    {visited.includes('coordination') && <section hidden={tab !== 'coordination'} role="tabpanel" id="crm-cruise-panel-coordination" aria-labelledby="crm-cruise-tab-coordination" className={styles.panel}>
      {historical ? <Panel title="Kết quả phối hợp"><p>Chỉ xem kết quả đã lưu của chuyến.</p>{plan.data?.submittedSnapshot != null ? <Button onClick={() => onSection('preparation')}>Xem hồ sơ đã gửi</Button> : <p>Chưa có dữ liệu lịch sử được xác minh.</p>}</Panel> : <CrmCoordination budget={budget} plan={plan} onBudget={showBudget} onResults={showResults} onDossier={()=>onSection('preparation')} cruiseId={cruiseId} refreshKey={refreshKey} editable={canEditV3} onChanged={()=>{plan.retry(); supplyCosts.retry(); forecast.retry(); program.retry()}} />}
      {historical ? plan.data?.submittedSnapshot != null && <PlanSnapshot snapshot={plan.data.submittedSnapshot} audience="crm" includePricing={false} /> : (resultsOpen||params.get('section')==='program'?<CrmProgramResults query={program}/>:null)}
      {!historical && canReadEconomics && <CrmV3SupplySummary cruiseId={cruiseId} refreshKey={refreshKey} costs={supplyCosts} program={program} detailsOpen={supplyDetailsOpen} onDetailsChange={setSupplyDetailsOpen} onSupplyRefreshed={() => forecast.retry()}/>}
    </section>}
    {visited.includes('packages') && <section hidden={tab !== 'packages'} role="tabpanel" id="crm-cruise-panel-packages" aria-labelledby="crm-cruise-tab-packages" className={styles.panel}>
      {(historical || submitted) ? plan.data?.submittedSnapshot != null ? <>
        <p>Phương án {plan.data.planStatus === 'APPROVED' ? 'đã duyệt' : 'đã trình'} · {saleScopeLabels[scope]}</p>
        <FrozenPlanPackages snapshot={plan.data.submittedSnapshot} showTermsSummary={false}/>
        <Panel>
          <CommercialChargeBreakdown
            evidence={selectCrmCommercialSource({
              planStatus: plan.data.planStatus,
              historical,
              currentTerms: terms.data,
              submittedSnapshot: plan.data.submittedSnapshot,
              submittedRevision: plan.data.submittedRevision,
            }).primary}
            allowOpsCatalogLinks={false}
          />
        </Panel>
        <PlanSnapshot snapshot={plan.data.submittedSnapshot} audience="crm" section="cabin-rates"/>
      </> : <Notice title="Chưa có bản gói và giá đã gửi">Hồ sơ hiện không có dữ liệu thương mại đã trình để đối chiếu.</Notice> : <>
        {(scopeVisible || proposedScope === 'CABIN_ONLY') && <CrmCommercialScope value={scope} onChange={setProposedScope}
          locked={!editable || !preparing} cabinAvailable={commercialSupported && !terms.stale && terms.data?.currency === 'VND'}
          reason={!commercialSupported ? 'Bán phòng độc lập cần yêu cầu chuẩn bị V3 hiện hành.'
            : terms.stale || !terms.data ? 'Chưa xác minh được tiền tệ dùng cho phương án bán.'
            : terms.data.currency !== 'VND' ? 'Bán phòng độc lập áp dụng cho chuyến dùng VND.' : undefined}/>}
        {plan.data && <CrmCommercialPackages cruiseId={cruiseId} scope={scope} query={fares} terms={terms}
          refreshKey={String(cruise.revision)} readOnly={!editable} onSaved={refreshCommercial}/>}
      </>}
      {!historical && canReadV3 && !submitted && <CrmCabinRateProposals anchorId="crm-room-rates" cruiseId={cruiseId} query={cabins} canEdit={canEditV3} onChanged={()=>{cabins.retry(); forecast.retry(); plan.retry()}}/>}
      {canReadV3 && <AsmServiceBundles cruiseId={cruiseId} readOnly />}
    </section>}
    {visited.includes('regulations') && <section hidden={tab !== 'regulations'} role="tabpanel" id="crm-cruise-panel-regulations" aria-labelledby="crm-cruise-tab-regulations" className={styles.panel}>
      <CrmRegulationDocuments
        anchorId="crm-regulation-documents"
        cruiseId={cruiseId}
        query={regulations}
        canRead={canReadV3}
        canEdit={canEditV3}
        planStatus={plan.data?.planStatus}
        submittedSnapshot={plan.data?.submittedSnapshot}
        submittedRevision={plan.data?.submittedRevision}
        historical={historical}
        onChanged={() => { regulations.retry(); plan.retry() }}
      />
    </section>}
    {visited.includes('dossier') && <section hidden={tab !== 'dossier'} role="tabpanel" id="crm-cruise-panel-dossier" aria-labelledby="crm-cruise-tab-dossier" className={styles.panel}><CruisePlanReview crmReview={reviewData} onRefreshCommercial={refreshCommercial} providedBudget={budget} cruiseId={cruiseId} itineraryMode={cruise.itineraryMode} refreshKey={refreshKey} mode="dossier" packageSelectionPlacement="external" historical={historical} readOnly={historical || !verified} onSection={onSection} onChanged={()=>{plan.retry(); void refresh()}} /></section>}
  </div></UnsavedForms></CruiseFrame>
}
function CrmBudget({cruiseId,query,editable,onChanged,historical,snapshot}:{cruiseId:string;query:{data:Budget|null;loading:boolean;refreshing?:boolean;error:Error|null;retry:()=>void};editable:boolean;onChanged:()=>void;historical:boolean;snapshot:unknown}) {
 if(historical){const source=snapshot&&typeof snapshot==='object'&&'cruise' in snapshot?snapshot.cruise:null;const amount=source&&typeof source==='object'&&'operating_budget_vnd' in source?source.operating_budget_vnd:null;return <><h2>Ngân sách trong hồ sơ đã gửi</h2><p>{typeof amount==='string'&&/^[1-9][0-9]{0,17}$/.test(amount)?formatOperatingBudget(amount):'Chưa có bằng chứng ngân sách lịch sử.'}</p></>}
 if(query.error instanceof ApiError && query.error.status===403)return <><h2>Ngân sách vận hành</h2><p>Chưa xác minh được quyền xem ngân sách của chuyến.</p></>
 return <><h2>Ngân sách vận hành</h2><OperatingBudget cruiseId={cruiseId} budget={query.data} loading={query.loading||Boolean(query.refreshing)} loadError={query.error} retry={query.retry} onSaved={onChanged} readOnly={!editable}/></>
}
