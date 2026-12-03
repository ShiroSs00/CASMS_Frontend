import { FixedServiceReservations } from '@/domain/service-reservations'
import { DepartureStart } from '../components/DepartureStart'
import { CruisePreparationOverview } from '../components/CruisePreparationOverview'
import { CruiseRegulationsPanel } from '../components/CruiseRegulationsPanel'
import { CruiseHubDashboard } from '../components/CruiseHubDashboard'
import { StopSaleModal } from '../components/StopSaleModal'
import { departureApi } from '../api/departure-api'
import { DepartureDelay } from '../components/DepartureDelay'
import { DepartureDelayHistory } from '../components/DepartureDelayHistory'
import {PlanWorkspace} from '../hooks/PlanWorkspace'
import {usePageActivation} from '@/shared/lib/usePageActivation'
import {usePlanQuery} from '../hooks/usePlanQuery'
import {OperationsStatus} from '../components/OperationsStatus'
import {useReadQuery} from '@/shared/api'
import {CruisePlanReview} from '../components/CruisePlanReview'
import {DepartureSaleTerms} from '../components/DepartureSaleTerms'
import {DeparturePricingPolicy} from '../components/DeparturePricingPolicy'
import {CruisePrograms} from '../components/CruisePrograms'
import {CruiseGuidance} from '../components/CruiseGuidance'
import { PreparationEvidence } from '../components/PreparationEvidence'
import { ServiceLocationRequests } from '../components/ServiceLocationRequests'
import { DisembarkationPlan } from '../components/DisembarkationPlan'
import {CruisePlanWorkspace} from '../components/CruisePlanWorkspace'
import {CruisePlanSubmission} from '../components/CruisePlanSubmission'
import {CruiseChangeTools} from '../components/CruiseChangeTools'
import { DepartureMilestones } from '../components/DepartureMilestones'
import {ReadinessIssues} from '../components/ReadinessIssues'
import { DeparturePackageManager } from '../components/DeparturePackageManager'
import { DepartureCruisePackages } from '@/domain/cruise-package'
import { DepartureProgramSync } from '../components/DepartureProgramSync'
import { RecordFacts } from '@/shared/ui'
import { journeyTime } from '@/shared/lib/journey-time'
import { PermissionLink as Link } from '@/shared/ui'
import { DepartureScheduleRead, DepartureInventory, DepartureSaleReadiness, DepartureHandoff } from '../components/DepartureData'
import { CruiseOperations } from '../components/CruiseOperations'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { useSessionAccess } from '@/shared/auth'

import { Badge, Button, ButtonLink, Empty, Field, Loading, Modal, Notice, PageHeader, Panel, Tabs } from '@/shared/ui'

import { CruiseFrame } from '../components/CruiseUI'
import { cruiseApi } from '../api/cruise-api'
import styles from '../components/Cruises.module.css'
import { useCruiseDetail } from '../hooks/useCruiseDetail'
import { type ReadinessCheck } from '../model/cruise-view'
import { CruiseChecks } from '../components/CruiseChecks'
import { DepartureTabs, PreparationOverview, ProgramDestinations } from '../components/DeparturePreparation'
import { operationsSectionStage, allowedDepartureSections, preparationSection, preparationIssueSection, cruiseListReturn, type DepartureSection } from '../model/preparation'
import preparationStyles from '../components/DeparturePreparation.module.css'
import staffingStyles from '../staffing/Staffing.module.css'

const lifecyclePermissions = { complete: 'CRUISE_COMPLETE', cancel: 'CRUISE_CANCEL' } as const
const issueSeverityVi: Record<string, string> = { LOW: 'Thấp', MEDIUM: 'Trung bình', HIGH: 'Cao', CRITICAL: 'Nghiêm trọng' }
const issueStatusVi: Record<string, string> = { OPEN: 'Chờ xử lý', IN_PROGRESS: 'Đang xử lý', RESOLVED: 'Đã xử lý', CLOSED: 'Đã đóng' }

function formatDateTime(value: string) {
  return journeyTime(value)
}

function checkTone(state: ReadinessCheck['state']) {
  if (state === 'PASS') return 'success' as const
  if (state === 'BLOCKED') return 'error' as const
  return 'warning' as const
}

type CruiseDetailProps = { renderRegulationAssignment?: (cruiseId: string, onAssigned: () => void) => ReactNode }

export function CruiseDetailPage({ renderRegulationAssignment }: CruiseDetailProps) {
 const {cruiseId}=useParams()
 return <PlanWorkspace key={cruiseId} id={cruiseId??''}><CruiseDetailContent renderRegulationAssignment={renderRegulationAssignment}/></PlanWorkspace>
}
function CruiseDetailContent({ renderRegulationAssignment }: CruiseDetailProps) {
  const access = useSessionAccess()
  const [params,setParams]=useSearchParams(),[checkEpoch,setCheckEpoch]=useState(0)
  const planningRole=access.roles.includes('CRUISE_MANAGER')
  const serviceWorkspace=access.roles.includes('ACTIVITY_SERVICE_MANAGER') && access.has('TOUR_PACKAGE_MANAGE') &&
    (params.get('work')==='program'||!access.roles.some(role => ['ADMIN','CRUISE_MANAGER','OPERATIONS_MANAGER'].includes(role)))
  const operations=!serviceWorkspace&&access.roles.includes('OPERATIONS_MANAGER')&&(!planningRole||params.get('work')==='review')
  const manager=planningRole&&!operations&&!serviceWorkspace
  const sectionAccess=manager?{...access,roles:access.roles.filter(role=>role!=='OPERATIONS_MANAGER')}:access
  const sectionLabel=(key:DepartureSection)=>allowedDepartureSections(sectionAccess).find(([section])=>section===key)?.[1]
  const { cruiseId } = useParams()
  const { state, refresh } = useCruiseDetail(cruiseId)
  const [stopSaleModalOpen, setStopSaleModalOpen] = useState(false)
  const [stopSaleNotice, setStopSaleNotice] = useState('')
  const isProgramWork = params.get('work') === 'program'
  const rawAsmTab = params.get('asmTab')
  const asmTab: 'program' | 'locations' | 'packages' =
    rawAsmTab === 'locations' || rawAsmTab === 'packages' || (rawAsmTab === 'program' && isProgramWork)
      ? rawAsmTab
      : isProgramWork
        ? 'program'
        : 'packages'
  const setAsmTab = (next: 'program' | 'locations' | 'packages') => {
    const query = new URLSearchParams(params)
    query.set('asmTab', next)
    query.delete('openCreate')
    setParams(query, { preventScrollReset: true })
  }
  const initialProgramKind = (() => {
    const raw = params.get('programKind')
    return raw === 'activities' || raw === 'excursions' || raw === 'serving-windows' ? raw : undefined
  })()
  const autoOpenProgramCreate = params.get('openCreate') === '1'
  const sellability = useReadQuery(`hub-sellability:${cruiseId}:${checkEpoch}`, useCallback(signal => cruiseId ? departureApi.publicSellability(cruiseId, signal) : Promise.resolve(null), [cruiseId]))
  const canReadCrmPlan=manager&&access.has('CRUISE_READ')
  const crmPlan=usePlanQuery(cruiseId??'',String(checkEpoch),canReadCrmPlan)
  const canReadSaleTerms=operations&&access.has('CRUISE_PRICING_APPROVE')
  const salePlan=usePlanQuery(cruiseId??'',String(checkEpoch),operations&&access.has('CRUISE_READ'))
  const showSaleTerms=salePlan.data?.cruisePackagePricing===true
  const crmCanEdit=Boolean(crmPlan.data&&!crmPlan.loading&&!crmPlan.error&&['DRAFT','WITHDRAWN','REVISION_REQUESTED'].includes(crmPlan.data.planStatus))
  const rawSection=params.get('section')
  const requestedSection=preparationSection(rawSection)
  const unavailableSection=rawSection!==null&&(requestedSection!==rawSection||!sectionLabel(requestedSection))
  const section=allowedDepartureSections(sectionAccess).some(([key])=>key===requestedSection)?requestedSection:'overview'
  const canReviewPreparation=Boolean(crmPlan.data&&access.has('CRUISE_PREPARATION_READ'))
  const requestedReview=params.get('step')==='review'
  const reviewStep=requestedReview&&(operations||manager&&canReviewPreparation)
  const operationsChecks=operations&&!reviewStep&&operationsSectionStage(section)===3
  const opsPlanApproved = salePlan.data?.planStatus === 'APPROVED'
  const opsReady = opsPlanApproved && salePlan.data?.readyStatus === 'READY'
  const persistedOpsStep: 1 | 2 | 3 = opsReady ? 3 : opsPlanApproved ? 2 : 1
  const operationsStep: 1 | 2 | 3 = reviewStep ? 1 : params.get('stage') === 'sale' ? 3 : operationsChecks ? 2 : persistedOpsStep
  const canViewChecks=allowedDepartureSections(sectionAccess).some(([key])=>key==='checks')
  useEffect(()=>{
    if(access.status!=='ready')return
    const blockedReview=manager&&requestedReview&&crmPlan.data&&!canReviewPreparation
    if(blockedReview){
      const query=new URLSearchParams(params)
      if(blockedReview)query.delete('step')
      setParams(query,{replace:true})
    }
  },[access.status,params,section,setParams,manager,requestedReview,crmPlan.data,canReviewPreparation])
  const goSection=(next:DepartureSection)=>{if(!sectionLabel(next))return;const query=new URLSearchParams(params);query.delete('step');query.delete('stage');query.delete('focus');query.set('section',next);setParams(query,{preventScrollReset:true})}
  const goPreparationStep=(step:2|3)=>{
    if(step===3&&!canReviewPreparation)return
    const query=new URLSearchParams(params)
    query.set('section','overview')
    if(step===3)query.set('step','review')
    else query.delete('step')
    setParams(query,{preventScrollReset:true})
  }
  const canOpsStep2 = Boolean(!salePlan.loading && !salePlan.error && opsPlanApproved)
  const canOpsStep3 = Boolean(!salePlan.loading && !salePlan.error && opsReady && !salePlan.data?.readyNeedsRefresh)
  const goOperationsStep=(step:1|2|3)=>{
    if(step===2&&!canOpsStep2)return
    if(step===3&&!canOpsStep3)return
    const query=new URLSearchParams(params);query.delete('focus');query.set('section',step===1?'overview':'checks');if(step===1){query.set('step','review');query.delete('stage')}else{query.delete('step');query.set('stage',step===2?'ready':'sale')}setParams(query,{preventScrollReset:true})
  }
  const reload=()=>{setCheckEpoch(value=>value+1);if(manager)crmPlan.retry();else if(operations)salePlan.retry();sellability.retry();return refresh()}
  usePageActivation(()=>{void reload()},Boolean(cruiseId)&&(manager||operations),['STAFFING_','CRUISE_'])
  const [lifecycleAction, setLifecycleAction] = useState<'complete' | 'cancel' | null>(null)
  const [cancelReason, setCancelReason] = useState('')
  const [lifecycleError, setLifecycleError] = useState('')
  const [lifecycleBusy, setLifecycleBusy] = useState(false)
  const [lifecycleSuccess, setLifecycleSuccess] = useState('')
  const mutationLock = useRef(false)

  async function confirmLifecycle() {
    if (lifecycleAction==='cancel'&&state.data?.cruise.status==='DRAFT')return
    if (state.status!=='ready' || !cruiseId || !lifecycleAction || mutationLock.current || !access.canDo(lifecyclePermissions[lifecycleAction])) return
    mutationLock.current = true
    setLifecycleSuccess('')
    setLifecycleBusy(true)
    setLifecycleError('')
    try {
      if (lifecycleAction === 'cancel') await cruiseApi.cancel(cruiseId, cancelReason.trim())
      else await cruiseApi[lifecycleAction](cruiseId)
      setLifecycleAction(null)
      setCancelReason('')
      await reload()
      setLifecycleSuccess('Đã cập nhật trạng thái chuyến khởi hành.')
    } catch (error) {
      setLifecycleError(error instanceof Error ? error.message : 'Không cập nhật được trạng thái chuyến khởi hành.')
    } finally {
      mutationLock.current = false
      setLifecycleBusy(false)
    }
  }

  return <CruiseFrame>
    <div className={preparationStyles.workspace}>
      {lifecycleSuccess && <Notice title="Đã cập nhật" tone="success">{lifecycleSuccess}</Notice>}
      {state.status === 'loading' && !state.data && <Loading label="Đang tải chi tiết chuyến khởi hành…" />}
      {state.status === 'error' && (state.forbidden
        ? <Notice title="Chuyến khởi hành ngoài phạm vi công việc" tone="warning">
            {operations ? <><p>Bạn chỉ xem được hồ sơ đã chuyển cho vận hành.</p><ButtonLink tone="secondary" to="/admin/cruise-plan-reviews">Về hồ sơ đã tiếp nhận</ButtonLink></>
              : serviceWorkspace ? <><p>Mở chuyến khởi hành từ yêu cầu được giao để xem chương trình.</p><ButtonLink tone="secondary" to="/admin/preparation-requests">Về yêu cầu chuẩn bị chương trình</ButtonLink></>
                : <><p>Bạn chỉ xem được các chuyến khởi hành trong phạm vi công việc của mình.</p><ButtonLink tone="secondary" to="/admin/cruises">Về danh sách chuyến khởi hành</ButtonLink></>}
          </Notice>
        : <Notice title="Không tải được chuyến khởi hành" tone="error"><p>{state.error}</p><Button onClick={()=>void reload()}>Thử lại</Button></Notice>)}
      {state.data && (() => {
        const detail = state.data
        const cruise = detail.cruise
        if (serviceWorkspace) {
          const steps = isProgramWork
            ? ([
                { id: 'program', label: 'Hoạt động, tour và dịch vụ' },
                { id: 'locations', label: 'Bố trí dịch vụ trên boong' },
                { id: 'packages', label: 'Gói du thuyền và giá bán' },
              ] as const)
            : ([
                { id: 'packages', label: 'Gói du thuyền và giá bán' },
                { id: 'locations', label: 'Bố trí dịch vụ trên boong' },
              ] as const)
          return <>
            <PageHeader
              title={cruise.cruiseName}
              description={`${cruise.cruiseCode} · ${detail.ship?.shipName ?? (detail.supplementaryLoading ? 'Đang tải…' : 'Chưa gán tàu')} · ${formatDateTime(cruise.departureDatetime)}`}
              actions={isProgramWork
                ? <ButtonLink to="/admin/preparation-requests" tone="secondary">← Yêu cầu chuẩn bị</ButtonLink>
                : <ButtonLink to={cruiseListReturn(params.get('returnTo'))} tone="secondary">← Chọn chuyến khác</ButtonLink>}
            />

            <Tabs id="asm-work" label="Công việc chương trình chuyến" value={asmTab} onChange={setAsmTab}
              items={steps.map(step => ({ key: step.id, label: step.label }))} />
            <section id={`asm-work-panel-${asmTab}`} role="tabpanel" aria-labelledby={`asm-work-tab-${asmTab}`}>
            {asmTab === 'program' && isProgramWork && (
              <CruisePrograms
                key={`${cruise.cruiseId}:${checkEpoch}`}
                cruiseId={cruise.cruiseId}
                departure={cruise.departureDatetime}
                arrival={cruise.returnDatetime}
                itineraryMode={cruise.itineraryMode}
                initialKind={initialProgramKind}
                autoOpenCreate={autoOpenProgramCreate}
                programWork
                onChanged={() => { setCheckEpoch(n => n + 1); void reload() }}
              />
            )}

            {asmTab === 'locations' && (
              <ServiceLocationRequests
                key={`${cruise.cruiseId}:${checkEpoch}`}
                cruiseId={cruise.cruiseId}
                onChanged={() => { setCheckEpoch(n => n + 1); void reload() }}
              />
            )}

            {asmTab === 'packages' && (
              <DepartureCruisePackages
                key={cruise.cruiseId}
                shipName={detail.ship?.shipName}
                cruiseId={cruise.cruiseId}
                initialOfferId={params.get('offerId') ?? undefined}
                onChanged={() => { setCheckEpoch(n => n + 1); void reload() }}
                renderAssignment={onChanged => <DeparturePackageManager cruiseId={cruise.cruiseId} onChanged={onChanged} />}
              />
            )}

            </section>
            {isProgramWork && (
              <div className={staffingStyles.programHandoffBar}>
                <span>
                  Hoàn tất thiết lập cho <strong>{cruise.cruiseCode}</strong>?
                </span>
                <ButtonLink to="/admin/preparation-requests" size="compact" autoWidth>
                  Xem yêu cầu bàn giao
                </ButtonLink>
              </div>
            )}
          </>
        }
        const showDepartureStart = Boolean(sectionLabel('departure-start')) && ['PUBLISHED', 'IN_PROGRESS', 'COMPLETED'].includes(cruise.status)
        return <>
          {detail.supplementaryLoading && <Loading label="Đang tải thông tin liên quan đến chuyến…" />}
          {Object.entries(detail.supplementaryErrors ?? {}).map(([key, message]) => <Notice key={key} title={`Chưa tải được ${{ ship: 'tàu', departurePort: 'cảng đi', returnPort: 'cảng về', readiness: 'điều kiện sẵn sàng', capacity: 'sức chứa', issues: 'sự cố', regulations: 'quy định', itinerary: 'lịch trình' }[key] ?? 'thông tin liên quan'}`} tone="error"><p>{message}</p><Button onClick={()=>void reload()}>Thử lại</Button></Notice>)}
          <PageHeader title={cruise.cruiseName} description={cruise.cruiseCode} actions={<>{showDepartureStart&&section!=='departure-start'&&<Button tone="secondary" onClick={()=>goSection('departure-start')}>Chuẩn bị xuất bến</Button>}<ButtonLink to={operations?'/admin/cruise-plan-reviews':cruiseListReturn(params.get('returnTo'))} tone="secondary">{operations?'Về hồ sơ đã tiếp nhận':'Danh sách chuyến khởi hành'}</ButtonLink>{!reviewStep&&(!manager||crmCanEdit)&&cruise.status === 'DRAFT' && access.canDo('CRUISE_UPDATE_DRAFT') && <ButtonLink to={`/admin/cruises/${cruise.cruiseId}/edit`} tone="primary">Chỉnh sửa chuyến khởi hành</ButtonLink>}</>} />
          <CruisePreparationOverview
            detail={detail}
            saleState={sellability.data?.publicSaleState}
            saleLoading={sellability.loading}
            saleError={sellability.error}
            plan={manager ? crmPlan.data : operations ? salePlan.data : undefined}
            loading={manager ? crmPlan.loading : operations ? salePlan.loading : false}
            error={manager ? crmPlan.error : operations ? salePlan.error : null}
            onRetry={manager ? crmPlan.retry : salePlan.retry}
            showPlan={manager || operations}
          />
          {!manager&&(cruise.sourceVersionId||operations)&&<div id="departure-steps" className={preparationStyles.stepNavigation}><DepartureMilestones sourceConfigured={Boolean(cruise.sourceVersionId)} operationsStep={operations?operationsStep:undefined} onOperationsStepChange={operations?goOperationsStep:undefined} canAccessStep2={canOpsStep2} canAccessStep3={canOpsStep3} receivingBookings={sellability.data?.publicSaleState==='OPEN_FOR_SALE'} activeStep={manager?(reviewStep?3:2):undefined} onStepChange={manager?goPreparationStep:undefined} canReviewPreparation={canReviewPreparation}/></div>}
          {operations?<details key={`${reviewStep}:${section}`} className={preparationStyles.secondarySection}
            open={!reviewStep&&section!=='overview'&&section!=='checks'}>
            <summary>Thông tin chuyến và vận hành{!reviewStep&&section!=='overview'&&section!=='checks'?` · ${sectionLabel(section)}`:''}</summary>
            <div className={preparationStyles.secondaryBody}>
              <OperationsStatus id={cruise.cruiseId} refreshKey={checkEpoch}/>
              <DepartureTabs section={section} onChange={goSection} excludeKeys={['checks','departure-start']}/>
            </div>
          </details>:!reviewStep&&section!=='changes'&&<DepartureTabs section={section} onChange={goSection} excludeKeys={['departure-start']}/>}
          {operations&&!reviewStep&&section!=='checks'&&section!=='overview'&&<div className={preparationStyles.actionGroup}><Button tone="secondary" size="compact" autoWidth onClick={()=>goOperationsStep(operationsStep)}>← Quay lại {operationsStep===1?'xét duyệt hồ sơ':operationsStep===2?'xác nhận sẵn sàng':'mở bán'}</Button></div>}
          <div id="departure-content">
          {reviewStep?(operations?<section className={preparationStyles.content} aria-label="Xét duyệt hồ sơ"><CruisePlanReview itineraryMode={cruise.itineraryMode} cruiseId={cruise.cruiseId} refreshKey={`${checkEpoch}:${cruise.revision}`} onChanged={()=>void reload()} mode="review" onSection={goSection}/>{canReadSaleTerms&&salePlan.loading&&<Loading label="Đang xác định điều kiện mở bán…"/>}{canReadSaleTerms&&salePlan.error&&<Notice title="Chưa tải được thông tin chuyến" tone="error"><Button onClick={salePlan.retry}>Tải lại</Button></Notice>}{showSaleTerms&&<DepartureSaleTerms key={`${access.userId}:${cruise.cruiseId}`} cruiseId={cruise.cruiseId} refreshKey={`${checkEpoch}:${cruise.revision}`} onChanged={()=>void reload()} unified={salePlan.data?.unifiedPackageReview} focusOnMount={params.get('focus')==='sale-terms'}/>}{salePlan.data&&!salePlan.data.unifiedPackageReview&&<DeparturePricingPolicy packageManaged={showSaleTerms} cruiseId={cruise.cruiseId} refreshKey={`${checkEpoch}:${cruise.revision}`} onChanged={()=>void reload()}/>}{opsPlanApproved&&<Button tone="secondary" onClick={()=>goOperationsStep(2)}>Kiểm tra điều kiện mở bán</Button>}</section>:<CruisePlanSubmission detail={detail} refreshKey={`${checkEpoch}:${cruise.revision}`} onChanged={()=>void reload()} onPrepare={()=>goPreparationStep(2)} onSection={goSection}/>):<>
            {section==='departure-start'&&(showDepartureStart?<DepartureStart
              key={JSON.stringify([access.userId, cruise.cruiseId])}
              cruise={cruise} refreshKey={checkEpoch}
              sections={allowedDepartureSections(sectionAccess).map(([key])=>key)}
              onSection={goSection} onChanged={()=>void reload()}
            />:<Panel title="Chuẩn bị xuất bến"><p>Mục này dành cho chuyến đã công bố hoặc đã khởi hành.</p></Panel>)}
            {section==='overview'&&<section id={"departure-panel-overview"} role={"tabpanel"} aria-labelledby={"departure-tab-overview"} className={preparationStyles.content}>
              {stopSaleNotice && <Notice title="Đã cập nhật" tone="success">{stopSaleNotice}</Notice>}
              {unavailableSection && <Notice title="Mục này không khả dụng với quyền hiện tại" tone="warning">
                <Button tone="secondary" onClick={() => goSection('overview')}>Về tổng quan</Button>
              </Notice>}
              {operations && access.has('CRUISE_READ') && <CruiseHubDashboard
                refreshKey={checkEpoch}
                detail={detail} salePlan={salePlan} sellability={sellability}
                sections={allowedDepartureSections(sectionAccess).map(([key])=>key)} onNavigate={goSection}
                onReview={()=>goOperationsStep(1)} onSale={()=>goOperationsStep(3)}
                onStop={access.has('CRUISE_STOP_SALE') && !cruise.stoppedAt &&
                  sellability.data?.publicSaleState === 'OPEN_FOR_SALE' ? ()=>setStopSaleModalOpen(true) : undefined}
              />}
              {!operations&&<CruisePlanWorkspace
                cruiseId={cruise.cruiseId}
                coreCruise={{
                  cruiseCode: cruise.cruiseCode,
                  cruiseName: cruise.cruiseName,
                  shipId: cruise.shipId ?? detail.ship?.shipId ?? detail.shipAssignmentContext?.shipId ?? null,
                  shipName: detail.ship?.shipName ?? detail.shipAssignmentContext?.shipName ?? null,
                  shipLoading: Boolean(detail.supplementaryLoading && !detail.ship && cruise.shipId),
                  shipError: Boolean(detail.supplementaryErrors?.ship),
                  departureDatetime: cruise.departureDatetime,
                  returnDatetime: cruise.returnDatetime,
                }}
                refreshKey={`${checkEpoch}:${cruise.revision}`}
                onChanged={()=>void reload()}
                onSection={goSection}
                sections={allowedDepartureSections(sectionAccess).map(([key])=>key)}
                itineraryMode={cruise.itineraryMode}
                coordinator={manager}
              />}{!manager&&!cruise.sourceVersionId&&<PreparationOverview detail={detail} loading={state.status==='loading'} onSection={goSection}/>}
              {(access.roles.includes('ACTIVITY_SERVICE_MANAGER') && access.has('TOUR_PACKAGE_MANAGE') ||
                access.roles.includes('SHIP_MANAGER') && access.has('CRUISE_PREPARATION_READ')) &&
                <ServiceLocationRequests key={cruise.cruiseId} cruiseId={cruise.cruiseId} />}
            </section>}
            {section==='schedule'&&<section id={"departure-panel-schedule"} role={"tabpanel"} aria-labelledby={"departure-tab-schedule"} className={preparationStyles.content}>{section==='schedule'&&access.has('CRUISE_READ')&&<>
              <DepartureScheduleRead
                key={checkEpoch}
                cruise={cruise}
                embedded
                toolbarAction={operations ? <Button tone="secondary" size="compact" autoWidth onClick={() => goSection('changes')}>Thay đổi lịch và theo dõi xử lý</Button> : undefined}
              />
              <DisembarkationPlan key={cruise.cruiseId} cruiseId={cruise.cruiseId}/>
              {cruise.status!=='DRAFT'&&<DepartureDelayHistory id={cruise.cruiseId} userId={access.userId ?? ''} refreshKey={checkEpoch}/>}
            </>}</section>}
            {section==='resources'&&<section id={"departure-panel-resources"} role={"tabpanel"} aria-labelledby={"departure-tab-resources"} className={preparationStyles.content}>
              <div className={preparationStyles.resourcesLayout}>
              {access.can({mode:'ANY',permissions:['SHIP_READ','CRUISE_ASSIGN_SHIP','CRUISE_CHANGE_SHIP','CRUISE_UNASSIGN_SHIP']}) && <Panel title="Tàu được phân công">
                {detail.ship && (
                  <>
                    <div className={preparationStyles.shipCardHead}>
                      <div>
                        <strong className={preparationStyles.shipCardName}>{detail.ship.shipName}</strong>
                        <span className={preparationStyles.shipCardCode}>{detail.ship.shipCode}</span>
                      </div>
                      <Badge
                        label={({DRAFT:'Đang thiết lập',READY:'Sẵn sàng hoạt động',IN_SERVICE:'Đang hoạt động',MAINTENANCE:'Đang bảo trì',SUSPENDED:'Tạm dừng hoạt động',RETIRED:'Đã ngừng hoạt động'} as Record<string,string>)[detail.ship.status]??'Chưa xác định'}
                        tone={detail.ship.status === 'READY' || detail.ship.status === 'IN_SERVICE' ? 'success' : detail.ship.status === 'RETIRED' ? 'error' : detail.ship.status === 'DRAFT' ? 'neutral' : 'warning'}
                      />
                    </div>
                    <RecordFacts entries={[
                      ['Sức chứa hành khách', `${detail.ship.totalCapacity} hành khách`],
                      ['Hành khách dự kiến', cruise.expectedPassengerCount == null ? 'Chưa nhập' : `${cruise.expectedPassengerCount} hành khách`],
                    ]}/>
                  </>
                )}
                {!detail.ship&&detail.shipAssignmentContext?.shipId&&<p>Tàu hiện tại: {detail.shipAssignmentContext.shipName??'Chưa tải được tên tàu'} · {detail.shipAssignmentContext.shipCode??'Chưa tải được mã tàu'}</p>}
                {!detail.ship && !detail.shipAssignmentContext?.shipId && <p className={preparationStyles.overviewStatusMeta}>Chuyến khởi hành chưa được phân công tàu.</p>}
                {detail.shipCompatibility&&(!detail.shipCompatibility.compatible ? <Notice title="Cần đối chiếu điều kiện tàu" tone="warning"><p>{detail.shipCompatibility.issues.join(' ')}</p></Notice> : <div className={preparationStyles.shipCompatRow}><Badge label="Đủ điều kiện hoạt động" tone="success" /></div>)}
                {detail.ship&&access.has('SHIP_READ')&&<div className={preparationStyles.actionGroup}><ButtonLink tone="secondary" size="compact" to={`/admin/ships/${encodeURIComponent(detail.ship.shipId)}`}>Xem hồ sơ tàu</ButtonLink></div>}
              </Panel>}
              {access.canDo('CRUISE_REGULATION_READ') && (
                <CruiseRegulationsPanel
                  detail={detail}
                  loading={detail.supplementaryLoading}
                  error={detail.supplementaryErrors?.regulations}
                  checkEpoch={checkEpoch}
                  canAssign={access.canDo('CRUISE_REGULATION_ASSIGN')}
                  canReadDetail={access.canDo('CRUISE_REGULATION_READ')}
                  canReadShip={access.has('SHIP_READ')}
                  canReadShipRegulations={access.canDo('SHIP_REGULATION_READ')}
                  onReloadDetail={() => void reload()}
                  renderAssignment={renderRegulationAssignment}
                />
              )}
              </div>
            </section>}
            {section==='program'&&<section id={"departure-panel-program"} role={"tabpanel"} aria-labelledby={"departure-tab-program"} className={preparationStyles.content}>
              {section==='program'&&<CruisePrograms embedded cruiseId={cruise.cruiseId} departure={cruise.departureDatetime} arrival={cruise.returnDatetime} itineraryMode={cruise.itineraryMode} onChanged={()=>void reload()}/>}{!manager&&!operations&&<details className={preparationStyles.secondarySection}><summary>Gói áp dụng cho chuyến khởi hành</summary><div className={preparationStyles.secondaryBody}>{section==='program'&&<DeparturePackageManager cruiseId={cruise.cruiseId} onChanged={()=>void reload()}/>}</div></details>}{!manager&&!operations&&<ProgramDestinations detail={detail}/>}{!manager&&!operations&&<details className={preparationStyles.secondarySection}><summary>Đồng bộ chương trình từ nguồn</summary><div className={preparationStyles.secondaryBody}>{section==='program'&&<DepartureProgramSync cruise={cruise} onChanged={()=>void reload()}/>}</div></details>}</section>}
            {operations&&section==='operation'&&<section id="departure-panel-operation" role="tabpanel" aria-labelledby="departure-tab-operation" className={preparationStyles.content}><FixedServiceReservations cruiseId={cruise.cruiseId} cruiseStatus={cruise.status} refreshKey={checkEpoch}/>              {((cruise.status==='IN_PROGRESS'&&access.canDo('CRUISE_COMPLETE'))||(!['DRAFT','COMPLETED','CANCELLED'].includes(cruise.status)&&access.canDo('CRUISE_CANCEL'))) && <Panel title="Khởi hành và kết thúc chuyến" >
                <div className={styles.lifecycleActions}>
                  {cruise.status === 'IN_PROGRESS' && (access.canDo('CRUISE_COMPLETE') ? <Button disabled={lifecycleBusy || !access.canDo('CRUISE_COMPLETE')} onClick={() => setLifecycleAction('complete')}>Kết thúc chuyến khởi hành</Button> : null)}
                  {!['DRAFT', 'COMPLETED', 'CANCELLED'].includes(cruise.status) && (access.canDo('CRUISE_CANCEL') ? <Button tone="danger" disabled={lifecycleBusy || !access.canDo('CRUISE_CANCEL')} onClick={() => setLifecycleAction('cancel')}>Hủy chuyến khởi hành</Button> : null)}
                  {['COMPLETED', 'CANCELLED'].includes(cruise.status) && <p className={styles.muted}>Chuyến khởi hành đã kết thúc hoặc đã hủy, không còn thao tác chuyển trạng thái.</p>}
                </div>
              </Panel>}

              {access.userId && access.roles.includes('OPERATIONS_MANAGER') && access.canDo('CRUISE_START') &&
                <DepartureDelay key={JSON.stringify([access.userId, cruise.cruiseId])}
                  id={cruise.cruiseId} userId={access.userId} revision={cruise.revision}
                  eligible={state.status === 'ready' && cruise.status === 'PUBLISHED'}
                  refreshKey={checkEpoch} onChanged={() => void reload()} onScheduleChange={() => goSection('changes')} />}
              {access.canDo('OPERATIONAL_ISSUE_READ') && <Panel title={detail.supplementaryLoading || detail.supplementaryErrors?.issues ? 'Sự cố liên quan' : `Sự cố liên quan · ${detail.issues.filter((issue) => issue.status === 'OPEN' || issue.status === 'IN_PROGRESS').length} đang mở`}>
            {detail.issues.length ? <ul className={styles.compactList}>{detail.issues.map((issue) => <li key={issue.issueId}><span><Badge label={issueSeverityVi[issue.severity] ?? 'Chưa phân loại'} tone={issue.severity === 'CRITICAL' ? 'error' : issue.severity === 'HIGH' ? 'warning' : 'info'} /> <strong>{issue.issueCode}</strong></span><span>{issue.description} · {issueStatusVi[issue.status] ?? 'Chưa xác định'}</span></li>)}</ul> : !detail.supplementaryLoading && !detail.supplementaryErrors?.issues && <Empty title="Không có sự cố liên quan" />}
            <Link className={styles.inlineLink} to={`/admin/issues?cruise=${cruise.cruiseId}`}>Xem danh sách sự cố →</Link>
          </Panel>}
</section>}
            {section==='transaction-policy'&&operations&&<section id="departure-panel-transaction-policy" role="tabpanel" aria-labelledby="departure-tab-transaction-policy"><p>Chính sách cho các giao dịch tiếp theo. Phê duyệt hồ sơ gói và mở bán là các quyết định riêng.</p><DeparturePricingPolicy packageManaged={showSaleTerms} cruiseId={cruise.cruiseId} refreshKey={`${checkEpoch}:${cruise.revision}`} onChanged={()=>void reload()}/></section>}
            {section==='fare-packages'&&<section id={"departure-panel-fare-packages"} role={"tabpanel"} aria-labelledby={"departure-tab-fare-packages"}><DepartureCruisePackages embedded key={cruise.cruiseId} shipName={detail.ship?.shipName} cruiseId={cruise.cruiseId} initialOfferId={params.get('offerId') ?? undefined} onChanged={()=>void reload()} renderAssignment={onChanged=><DeparturePackageManager cruiseId={cruise.cruiseId} onChanged={onChanged}/>}/></section>}
            {section==='staff'&&<section id="departure-panel-staff" role="tabpanel" aria-labelledby="departure-tab-staff"><CruiseOperations key={cruise.cruiseId+':staff'} cruiseId={cruise.cruiseId} view="staff" onChanged={()=>void reload()}/></section>}
            {section==='preparation'&&<section id="departure-panel-preparation" role="tabpanel" aria-labelledby="departure-tab-preparation">{manager?<CruisePlanSubmission detail={detail} refreshKey={`${checkEpoch}:${cruise.revision}`} onChanged={()=>void reload()} onPrepare={()=>goSection('overview')} onSection={goSection}/>:<PreparationEvidence cruiseId={cruise.cruiseId} refreshKey={cruise.revision??0} onChanged={()=>void reload()} onNavigateSection={goSection}/>}</section>}
            {section==='changes'&&access.roles.includes('OPERATIONS_MANAGER')&&<section id="departure-panel-changes" aria-label="Thay đổi lịch và theo dõi xử lý" className={preparationStyles.content}><div className={preparationStyles.compactActions}><Button tone="text" onClick={()=>goSection('schedule')}>Quay lại lịch trình</Button></div><CruiseChangeTools cruise={cruise} onChanged={()=>void reload()}/></section>}
            {!manager&&section==='sales'&&<section id={"departure-panel-sales"} role={"tabpanel"} aria-labelledby={"departure-tab-sales"} className={preparationStyles.content}>
              {section==='sales'&&<><DepartureInventory cruise={cruise}/></>}
              {access.canDo('CRUISE_VALIDATE') && <Panel title="Sức chứa hành khách"><div className={styles.capacityValue}>{detail.capacity.activePassengerCount ?? '—'} / {detail.capacity.shipTotalCapacity ?? '—'}</div><p>Còn {detail.capacity.remainingPassengerHeadroom ?? '—'} chỗ theo sức chứa tàu.</p><p className={styles.muted}>Không đồng nghĩa cabin hoặc hạng cabin còn khả dụng.</p></Panel>}


              {access.canDo('CRUISE_MANIFEST_READ')&&<CruiseOperations key={cruise.cruiseId+':guests'} cruiseId={cruise.cruiseId} view="guests"/>}
              {access.can({mode:'ANY',permissions:['CHECKIN_READ','CHECKIN_CREATE','CHECKIN_UPDATE']})&&<details><summary>Đón khách và hướng dẫn an toàn</summary><CruiseOperations cruiseId={cruise.cruiseId} view="guidance"/></details>}
            </section>}
            {operations&&section==='guidance'&&<section id="departure-panel-guidance" role="tabpanel" aria-labelledby="departure-tab-guidance"><CruiseGuidance cruiseId={cruise.cruiseId} refreshKey={checkEpoch} onReview={()=>goOperationsStep(1)} onChanged={()=>void reload()}/></section>}
            {operations&&section==='handoff'&&access.has('CRUISE_MANIFEST_READ')&&<section id="departure-panel-handoff" role="tabpanel" aria-labelledby="departure-tab-handoff"><DepartureHandoff cruise={cruise} onGuests={()=>goSection('sales')}/></section>}
            {canViewChecks&&section==='checks'&&<section id={"departure-panel-checks"} role={"tabpanel"} aria-labelledby="departure-tab-checks" className={preparationStyles.content}>{operations&&section==='checks'&&params.get('stage')!=='sale'&&<CruisePlanReview itineraryMode={cruise.itineraryMode} cruiseId={cruise.cruiseId} refreshKey={`${checkEpoch}:${cruise.revision}`} onChanged={()=>void reload()} mode="ready" onSection={goSection} onReview={()=>goOperationsStep(1)} onNextStep={()=>goOperationsStep(3)}/>}{section==='checks'&&(!operations||params.get('stage')==='sale')&&access.has('CRUISE_READ')&&<DepartureSaleReadiness key={cruise.cruiseId+':'+checkEpoch} cruise={cruise} onSection={goSection} onReview={operations?()=>goOperationsStep(1):undefined} onReady={operations?()=>goOperationsStep(2):undefined} onChanged={()=>void reload()}/>}{!operations&&section==='checks'&&access.canDo('CRUISE_VALIDATE')&&<ReadinessIssues items={detail.readiness.details} cruiseId={cruise.cruiseId} shipId={cruise.shipId}/>}
              {!operations&&(state.status==='loading'?<Loading label="Đang cập nhật điều kiện vận hành…"/>:<>{access.canDo('CRUISE_VALIDATE') && <><CruiseChecks key={cruise.cruiseId+':'+checkEpoch} cruiseId={cruise.cruiseId} /><Panel title="Điều kiện sẵn sàng vận hành" ><>{detail.readiness.evaluatedAt&&<p>Kiểm tra gần nhất: {formatDateTime(detail.readiness.evaluatedAt)}</p>}{detail.readiness.stale&&<Notice title="Kết quả cần kiểm tra lại" tone="warning">Dữ liệu chuyến khởi hành đã thay đổi sau thời điểm đánh giá. Tải lại để lấy kết quả mới.</Notice>}</><ul className={styles.compactList}>{detail.readiness.checks.map((check) => <li key={check.key}><span><Badge label={check.state === 'PASS' ? 'Đạt' : check.state === 'BLOCKED' ? 'Chưa đạt' : 'Chưa xác định'} tone={checkTone(check.state)} /> <strong>{check.label}</strong></span><span>{check.reason}</span>{check.state!=='PASS'&&<Button tone="text" onClick={()=>goSection(allowedDepartureSections(sectionAccess).some(([key])=>key===preparationIssueSection(check))?preparationIssueSection(check):'checks')}>Đi xử lý</Button>}</li>)}</ul>{detail.readiness.issues?.map((issue) => <Notice key={issue} title="Cần kiểm tra" tone="warning">{issue}</Notice>)}</Panel></>}
</>)}
              {!operations&&<>              {((cruise.status==='IN_PROGRESS'&&access.canDo('CRUISE_COMPLETE'))||(!['DRAFT','COMPLETED','CANCELLED'].includes(cruise.status)&&access.canDo('CRUISE_CANCEL'))) && <Panel title="Khởi hành và kết thúc chuyến" >
                <div className={styles.lifecycleActions}>
                  {cruise.status === 'IN_PROGRESS' && (access.canDo('CRUISE_COMPLETE') ? <Button disabled={lifecycleBusy || !access.canDo('CRUISE_COMPLETE')} onClick={() => setLifecycleAction('complete')}>Kết thúc chuyến khởi hành</Button> : null)}
                  {!['DRAFT', 'COMPLETED', 'CANCELLED'].includes(cruise.status) && (access.canDo('CRUISE_CANCEL') ? <Button tone="danger" disabled={lifecycleBusy || !access.canDo('CRUISE_CANCEL')} onClick={() => setLifecycleAction('cancel')}>Hủy chuyến khởi hành</Button> : null)}
                  {['COMPLETED', 'CANCELLED'].includes(cruise.status) && <p className={styles.muted}>Chuyến khởi hành đã kết thúc hoặc đã hủy, không còn thao tác chuyển trạng thái.</p>}
                </div>
              </Panel>}

              {access.userId && access.roles.includes('OPERATIONS_MANAGER') && access.canDo('CRUISE_START') &&
                <DepartureDelay key={JSON.stringify([access.userId, cruise.cruiseId])}
                  id={cruise.cruiseId} userId={access.userId} revision={cruise.revision}
                  eligible={state.status === 'ready' && cruise.status === 'PUBLISHED'}
                  refreshKey={checkEpoch} onChanged={() => void reload()} onScheduleChange={() => goSection('changes')} />}
              {access.canDo('OPERATIONAL_ISSUE_READ') && <Panel title={detail.supplementaryLoading || detail.supplementaryErrors?.issues ? 'Sự cố liên quan' : `Sự cố liên quan · ${detail.issues.filter((issue) => issue.status === 'OPEN' || issue.status === 'IN_PROGRESS').length} đang mở`}>
            {detail.issues.length ? <ul className={styles.compactList}>{detail.issues.map((issue) => <li key={issue.issueId}><span><Badge label={issueSeverityVi[issue.severity] ?? 'Chưa phân loại'} tone={issue.severity === 'CRITICAL' ? 'error' : issue.severity === 'HIGH' ? 'warning' : 'info'} /> <strong>{issue.issueCode}</strong></span><span>{issue.description} · {issueStatusVi[issue.status] ?? 'Chưa xác định'}</span></li>)}</ul> : !detail.supplementaryLoading && !detail.supplementaryErrors?.issues && <Empty title="Không có sự cố liên quan" />}
            <Link className={styles.inlineLink} to={`/admin/issues?cruise=${cruise.cruiseId}`}>Xem danh sách sự cố →</Link>
          </Panel>}
</>}
            </section>}
          </>}
          </div>
          {lifecycleAction && access.canDo(lifecyclePermissions[lifecycleAction]) && <Modal busy={lifecycleBusy} title='Xác nhận chuyển trạng thái' onClose={() => { if (!lifecycleBusy) setLifecycleAction(null) }} footer={<div className={styles.dialogActions}>
<Button tone="secondary" disabled={lifecycleBusy} onClick={() => setLifecycleAction(null)} data-overlay-dismiss>Quay lại</Button>
<Button tone={lifecycleAction === 'cancel' ? 'danger' : 'primary'} disabled={lifecycleBusy || (lifecycleAction === 'cancel' && !cancelReason.trim())} onClick={() => void confirmLifecycle()}>{lifecycleBusy ? 'Đang xử lý…' : {complete:'Kết thúc chuyến khởi hành',cancel:'Hủy chuyến khởi hành'}[lifecycleAction]}</Button>
</div>}>
            <p>{cruise.cruiseCode} · {({complete:'Kết thúc chuyến khởi hành',cancel:'Hủy chuyến khởi hành'}[lifecycleAction])}</p>
            {lifecycleAction === 'cancel' && <Field htmlFor="cancel-reason" label="Lý do hủy"><textarea id="cancel-reason" value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} rows={3} /></Field>}
            {lifecycleError && <Notice title="Không thể cập nhật" tone="error"><p>{lifecycleError}</p></Notice>}

          </Modal>}
          <StopSaleModal
            isOpen={stopSaleModalOpen}
            cruise={cruise}
            onClose={() => setStopSaleModalOpen(false)}
            onSuccess={() => {
              setStopSaleModalOpen(false)
              setStopSaleNotice('Đã tạm dừng mở bán chuyến khởi hành thành công.')
              void reload()
            }}
          />
        </>
      })()}
    </div>
  </CruiseFrame>
}


