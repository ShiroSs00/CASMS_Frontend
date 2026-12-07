import { useLocation, useSearchParams } from 'react-router'
import { PackageProgramWorkspace } from '@/domain/cruise-package'
import { workspaceFromPathname } from '@/shared/routing'
import { ServiceLocationRequests } from './ServiceLocationRequests'
import {mutationOutcomeUnknown} from '@/shared/lib/mutation-outcome'
import {readActivityCatalog} from '@/domain/activity-catalog'
import {packageComponents} from '../api/scoped-package'
import {ActivityTimeRepair} from './ActivityTimeRepair'
import {DeparturePackageManager} from './DeparturePackageManager'
import {PackageCoverageWorkspace} from './PackageCoverageWorkspace'
import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react'
import {ApiError,apiRequest,useReadQuery} from '@/shared/api'
import {useSessionAccess} from '@/shared/auth'
import {businessErrorMessage} from '@/shared/api/business-errors'
import {businessCopy} from '@/shared/i18n/business-copy'
import {journeyTime} from '@/shared/lib/journey-time'
import {Badge,Button,ButtonLink,Empty,Field,Icon,Loading,Notice,Panel,Tabs,Modal} from '@/shared/ui'
import {programInstant} from '../model/program-time'
import {programCreationBlocker,validateExcursionInput,type ExcursionStop,type PlannedDestination} from '../model/excursion-create'
import {buildProgramAgenda,collectProgramItemIssues,formatSessionCapacity,formatSessionPrice,formatSessionStaff,resolveProgramFilterView} from '../model/program-agenda'
import {groupExcursionsByPort,paginateCollection,summarizeSelectionScope,togglePageSelection} from '@/shared/lib/program-workspace'
import {effectiveActivityAreas,programModelBlocker} from '../model/program-options'
import {mainflowApi,type ProgramIssue} from '../api/mainflow-api'
import {decodeActivities,type ScopedActivity} from '../api/scoped-activity'
import {CruiseActivityEditor} from './CruiseActivityEditor'
import {ActivityAreaField,ActivityTimeFields,type CruiseTimeRange,type CruiseVenueOptions} from './CruiseActivityFields'
import {CruisePackageEditor} from './CruisePackageEditor'
import {decodeCommercialExcursions,type ExcursionCommercial} from '../api/scoped-excursion'
import {CruiseExcursionCommercialEditor} from './CruiseExcursionCommercialEditor'
import {ScopedProgramEditor,type EditableProgram} from './ScopedProgramEditor'
import { asmSupplyApi, decodeCompletionIssues, selectionsFor, type InternalGuidanceResult, type SupplyTarget } from '../api/asm-v3-api'
import { AsmSupplyRow, AsmSupplySelection, type PendingInternalGuidanceIntent } from './AsmSupplySelection'
import { ProgramSupplyWorkspace } from './ProgramSupplyWorkspace'
import { ServiceSalePriceEditor, type ServicePriceWriteStatus } from './ServiceSalePriceEditor'
import { classifyActivitySupplySource, formatOfficialSalePrice, scheduleSupplyBlocker, type SupplyOccurrence } from '../model/service-supply'
import styles from './ManagerWorkspace.module.css'
type Kind='schedule'|'activities'|'excursions'|'packages'|'serving-windows'
type Choice=ExcursionStop&{name:string;sequence?:number;scheduled?:boolean;timeZoneId?:string|null;defaultRequiredStaff?:number}
type Program={id:string;cruiseId?:string;sourceActivityId?:string|null;name:string;ownerCruiseId?:string|null;price?:number|null;currency?:string|null;currencyCode?:string|null;capacity?:number|null;requiredStaffCount?:number|null;location?:string|null;startsAt?:string;endsAt?:string;cruiseStopId?:string|null}
type Options=CruiseVenueOptions&{itineraryMode?:'FIXED'|'CUSTOM';destinations?:PlannedDestination[];services:(Choice&{configuredOnShip?:boolean})[];suppliers:Choice[];stops:Choice[]}
const titles:Record<Kind,string>={schedule:'Lịch theo ngày',activities:businessCopy('program.onboardActivity'),excursions:businessCopy('program.SHORE_EXCURSION'),packages:businessCopy('program.TOUR_PACKAGE'),'serving-windows':'Dịch vụ'}
type ProgramContext = {planStatus:string;unifiedPackageReview?:boolean;mayConfigure?:boolean;completionIssues?:{code:string;kind:string;id:string;message:string}[];programIssues?:ProgramIssue[];windows:{expectedRevision:number}}
type CruiseProgramsProps = CruiseTimeRange & {
  cruiseId: string
  itineraryMode?: 'FIXED' | 'CUSTOM'
  onChanged: () => void
  programWork?: boolean
  initialKind?: Kind
  autoOpenCreate?: boolean
  embedded?: boolean
  asmActive?: boolean
  asmCanReadSupply?: boolean
  asmCanWriteSupply?: boolean
}

export function CruisePrograms(props: CruiseProgramsProps) {
  const access = useSessionAccess()
  return <CruiseProgramsInner key={`${props.cruiseId}:${access.userId ?? 'anon'}`} {...props} />
}

function CruiseProgramsInner({cruiseId,departure,arrival,itineraryMode,onChanged,programWork=false,initialKind,autoOpenCreate=false,embedded=false,asmActive=true,asmCanReadSupply=false,asmCanWriteSupply=false}:CruiseProgramsProps){
 const [routeParams, setRouteParams] = useSearchParams()
 const requestedKind = routeParams.get('programKind')
 const focusedId = programWork && requestedKind ? routeParams.get('occurrenceId') : null
 const resourceKind = routeParams.get('resourceKind')
 const resourceId = routeParams.get('resourceId')
 const focusedRow = useRef<HTMLLIElement>(null)
 const [servicePriceTarget, setServicePriceTarget] = useState<{ occurrence: SupplyOccurrence; revision: number } | null>(null)
 const [servicePriceWrites, setServicePriceWrites] = useState<Record<string, ServicePriceWriteStatus>>({})
 const [handledFocus, setHandledFocus] = useState('')
 const [supplyTarget, setSupplyTarget] = useState<SupplyTarget | null>(null)
 const [confirmedInternalGuidance, setConfirmedInternalGuidance] = useState<Record<string, InternalGuidanceResult>>({})
 const [pendingInternalGuidanceByKey, setPendingInternalGuidanceByKey] = useState<Record<string, PendingInternalGuidanceIntent>>({})
 const [programCheckOpen, setProgramCheckOpen] = useState(routeParams.get('programCheck') === '1')
 const [locationsOpen, setLocationsOpen] = useState(routeParams.get('locations') === '1')
 const [locationService, setLocationService] = useState<{ id: string; name: string } | null>(null)
 const workspace = workspaceFromPathname(useLocation().pathname)
 const access=useSessionAccess(),crm=workspace==='cruise-management'&&access.has('CRUISE_UPDATE_DRAFT'),ops=workspace==='operations'&&access.has('CRUISE_READ'),asm=workspace==='asm'&&access.has('TOUR_PACKAGE_MANAGE'),allowed=crm||ops||(programWork&&asm&&asmActive),root=`/cruise-plans/${cruiseId}`
 const readPlan=useCallback((signal?:AbortSignal):Promise<ProgramContext> =>
  programWork?apiRequest(`/cruise-work/${cruiseId}/program-context`,{signal}):mainflowApi.get(cruiseId,signal),
  [programWork,cruiseId])
 const [epoch,setEpoch]=useState(0),[manualKind,setKind]=useState<Kind|null>(initialKind??(requestedKind==='activities'||requestedKind==='excursions'||requestedKind==='serving-windows'?requestedKind:null)),[editing,setEditing]=useState<{activity:ScopedActivity;revision:number;requirePrice?:boolean}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[uncertain,setUncertain]=useState(false),lock=useRef(false)
 const autoOpened=useRef(false)
 const [repairing,setRepairing]=useState<string|null>(null),[repairSuccess,setRepairSuccess]=useState(false)
 const [areaEditing,setAreaEditing]=useState<ScopedActivity|null>(null)
 const [selectedArea,setSelectedArea]=useState('')
 const [creating,setCreating]=useState(false),[search,setSearch]=useState(''),[onlyIssues,setOnlyIssues]=useState(false)
 const [page,setPage]=useState(1),[pageSize,setPageSize]=useState(10),[groupByPort,setGroupByPort]=useState(true)
 const [selectedIds,setSelectedIds]=useState<Set<string>>(()=>new Set())
 const [sourceId,setSourceId]=useState('')
 const pendingExcursion=useRef<{body:Record<string,unknown>;before:Set<string>;revision:number}|null>(null)

 const [editingPackage,setEditingPackage]=useState<string|null>(null)
 const [editingExcursion,setEditingExcursion]=useState<{entry:ExcursionCommercial;revision:number}|null>(null)
 const [editingProgram,setEditingProgram]=useState<{kind:'excursions'|'serving-windows';entry:EditableProgram}|null>(null)
 const [selectedStopId,setSelectedStopId]=useState('')

 // Independent queries per domain group so one endpoint failure never wipes other groups or creates false-empty counts.
 const planQuery=useReadQuery(`scoped-plan:${access.userId}:${cruiseId}:${epoch}:${allowed}`,useCallback(
  signal=>allowed?readPlan(signal):Promise.resolve(null),[allowed,readPlan]))
 const optionsQuery=useReadQuery(`scoped-options:${access.userId}:${cruiseId}:${epoch}:${allowed}`,useCallback(async signal=>{
  if(!allowed)return null
  const opts=await apiRequest<Options>(root+'/program-options',{signal})
  return {...opts,activityAreas:effectiveActivityAreas(opts)}
 },[allowed,root]))
 const activitiesQuery=useReadQuery(`scoped-activities:${access.userId}:${cruiseId}:${epoch}:${allowed}`,useCallback(async signal=>{
  if(!allowed)return null
  return decodeActivities(await apiRequest<ScopedActivity[]>(root+'/activities',{signal}),cruiseId)
 },[allowed,cruiseId,root]))
 const excursionsQuery=useReadQuery(`scoped-excursions:${access.userId}:${cruiseId}:${epoch}:${allowed}`,useCallback(async signal=>{
  if(!allowed)return null
  return decodeCommercialExcursions(await apiRequest<ExcursionCommercial[]>(root+'/excursions',{signal}))
 },[allowed,root]))
 const needLegacyPackages=Boolean(allowed&&planQuery.data&&!planQuery.data.unifiedPackageReview)
 const packagesQuery=useReadQuery(`scoped-packages:${access.userId}:${cruiseId}:${epoch}:${needLegacyPackages}`,useCallback(
  signal=>needLegacyPackages?apiRequest<Program[]>(root+'/packages',{signal}):Promise.resolve([]),[needLegacyPackages,root]))
 const servingWindowsQuery=useReadQuery(`scoped-serving-windows:${access.userId}:${cruiseId}:${epoch}:${allowed}`,useCallback(
  signal=>allowed?apiRequest<Program[]>(root+'/serving-windows',{signal}):Promise.resolve(null),[allowed,root]))
 const operationalWindowsQuery=useReadQuery(`scoped-operational-windows:${access.userId}:${cruiseId}:${epoch}:${allowed}`,useCallback(
  signal=>allowed&&!crm?apiRequest<{id:string;serviceId:string;serviceName:string;startsAt:string;endsAt:string;requiredStaffCount:number}[]>(root+'/operational-windows',{signal}):Promise.resolve(null),[allowed,root,crm]))

 const readSupply = programWork && asm && asmCanReadSupply && asmActive
 const supplyQuery = useReadQuery('asm-supply:' + access.userId + ':' + cruiseId + ':' + readSupply,
  useCallback(signal => readSupply ? asmSupplyApi.list(cruiseId, signal) : Promise.resolve(null), [readSupply, cruiseId]))
 const readSupplierNames = readSupply && access.has('SUPPLIER_READ') && !!supplyQuery.data?.length
 const supplierQuery = useReadQuery('asm-supply-names:' + access.userId + ':' + cruiseId + ':' + readSupplierNames,
  useCallback(signal => readSupplierNames ? apiRequest<{ supplierId: string; supplierName: string }[]>('/suppliers', { signal }) : Promise.resolve([]), [readSupplierNames]))
 const supplierNames = new Map<string,string>(optionsQuery.data?.suppliers.map(row => [row.id, row.name]))
 for (const row of supplierQuery.data ?? []) supplierNames.set(row.supplierId, row.supplierName)

 const retryAll = () => {
  planQuery.retry(); optionsQuery.retry(); activitiesQuery.retry()
  excursionsQuery.retry(); packagesQuery.retry(); servingWindowsQuery.retry(); operationalWindowsQuery.retry(); supplyQuery.retry(); supplierQuery.retry()
 }
 const query = {
  loading: planQuery.loading || optionsQuery.loading,
  refreshing: planQuery.refreshing || optionsQuery.refreshing,
  error: planQuery.error ?? optionsQuery.error,
  retry: retryAll,
 }
 const activities = activitiesQuery.data ?? []
 const excursions = excursionsQuery.data ?? []
 const packages = packagesQuery.data ?? []
 const servingWindows = servingWindowsQuery.data ?? []
 const data = planQuery.data && optionsQuery.data
  ? {
     plan: planQuery.data,
     options: optionsQuery.data,
     activities,
     excursions,
     operationalWindows: operationalWindowsQuery.data ?? [],
     programs: {
      schedule: [] as Program[],
      activities: activities.map(a => ({ ...a, currency: a.currencyCode })),
      excursions,
      packages,
      'serving-windows': servingWindows,
     },
    }
  : null
 const routeContext = JSON.stringify([routeParams.get('programKind'), routeParams.get('programCheck'), routeParams.get('locations'), focusedId, routeParams.get('programAction')])
 const [appliedRouteContext, setAppliedRouteContext] = useState(routeContext)
 if (programWork && appliedRouteContext !== routeContext) {
  setAppliedRouteContext(routeContext)
  const requested = routeParams.get('programKind')
  if (requested === 'activities' || requested === 'excursions' || requested === 'serving-windows') setKind(requested)
  if (focusedId) { setSearch(''); setOnlyIssues(false); setPage(1) }
  if (routeParams.get('programCheck') === '1') setProgramCheckOpen(true)
  if (routeParams.get('locations') === '1') setLocationsOpen(true)
 }
 const kind:Kind = manualKind ?? (programWork ? 'schedule' : (data ? ((['activities','excursions'] as Kind[]).find(k=>data.programs[k].length>0) ?? 'activities') : 'activities'))
 const activeGroupQuery = kind === 'activities' ? activitiesQuery : kind === 'excursions' ? excursionsQuery : kind === 'packages' ? packagesQuery : kind === 'serving-windows' ? servingWindowsQuery : { loading: activitiesQuery.loading || excursionsQuery.loading, refreshing: activitiesQuery.refreshing || excursionsQuery.refreshing, error: activitiesQuery.error ?? excursionsQuery.error, retry: () => { activitiesQuery.retry(); excursionsQuery.retry(); servingWindowsQuery.retry() } }
 const choosingActivity=programWork&&creating&&kind==='activities'
 const catalog=useReadQuery(`program-activity-catalog:${access.userId}:${choosingActivity}`,useCallback(
  signal=>choosingActivity?readActivityCatalog(signal):Promise.resolve([]),[choosingActivity]))
 const source=catalog.data?.find(item=>item.id===sourceId)
 const effectiveMode=data?.options.itineraryMode??itineraryMode
 const planEditable = programWork && asm && asmActive && !planQuery.stale &&
  planQuery.data?.mayConfigure === true && ['DRAFT','WITHDRAWN','REVISION_REQUESTED'].includes(planQuery.data.planStatus) &&
  Number.isSafeInteger(planQuery.data.windows?.expectedRevision) && planQuery.data.windows.expectedRevision >= 0
 const editable=Boolean(programWork&&asm&&data?.plan.mayConfigure&&['DRAFT','WITHDRAWN','REVISION_REQUESTED'].includes(data.plan.planStatus)&&!query.loading&&!query.refreshing&&!query.error&&!activeGroupQuery.error),fixed=effectiveMode==='FIXED'&&['activities','excursions'].includes(kind)
 // Assignment existence is not eligibility. Positive options evidence and BE enforce first-selection eligibility.
 const supplyOccurrences: SupplyOccurrence[] = [
  ...servingWindows.map(row => ({ ...row, kind: 'SERVICE' as const })),
  ...activities.map(row => ({ ...row, kind: 'ACTIVITY' as const, timeZoneId: undefined })),
  ...excursions.map(row => ({ ...row, kind: 'SHORE' as const, timeZoneId: data?.options.stops.find(stop => stop.id === row.cruiseStopId)?.timeZoneId })),
 ]
 const currentOccurrence = (target: SupplyTarget) => {
  const targetQuery = target.kind === 'SERVICE' ? servingWindowsQuery : target.kind === 'ACTIVITY' ? activitiesQuery : excursionsQuery
  if (targetQuery.stale || targetQuery.loading || targetQuery.refreshing || targetQuery.error ||
      !targetQuery.data?.some(row => row.id === target.id)) return undefined
  return supplyOccurrences.find(row => row.kind === target.kind && row.id === target.id)
 }
 const supplyBlocked = (target: SupplyTarget) => {
  const occurrence = currentOccurrence(target)
  return target.kind === 'SERVICE' && occurrence ? scheduleSupplyBlocker(occurrence, departure, arrival) : null
 }
 const salePriceText = (item: Program) => {
  if (!programWork) return formatSessionPrice(item.price, item.currency)
  const formatted = formatOfficialSalePrice(item.price, item.currency)
  return formatted === 'Chưa có giá bán hợp lệ' ? formatted : `Giá bán ${formatted}`
 }
 const canEditSupply = (target: SupplyTarget) => planEditable && asmCanWriteSupply && readSupply &&
  !busy && !uncertain && !supplyQuery.stale && !!supplyQuery.data && !!currentOccurrence(target) && !supplyBlocked(target)
 const servicePriceBlocker = (target: SupplyTarget): string | null => {
  const occurrence = currentOccurrence(target)
  if (!occurrence) return 'Chưa xác minh được lịch dịch vụ hiện hành.'
  if (occurrence.cruiseStopId != null) return 'Chỉ lịch dịch vụ trên tàu mới được điều chỉnh giá tại đây.'
  if (!planEditable) return 'Hồ sơ hoặc phân công ASM hiện chưa cho phép điều chỉnh chương trình.'
  // GET /serving-windows omits status, operationalWindowId and the current sale price.
  // Program context does not prove V3 staffing or VND sale currency.
  return 'Thiếu dữ liệu để xác minh giá hiện hành và điều kiện chỉnh giá của lịch dịch vụ.'
 }
 const servicePriceDetails = (target: SupplyTarget) => {
  const occurrence = currentOccurrence(target)
  const revision = planQuery.data?.windows?.expectedRevision
  return programWork && asm && asmActive && target.kind === 'SERVICE' && occurrence && revision != null
   ? { occurrence, revision }
   : null
 }
 const supplyKind = kind === 'serving-windows' ? 'SERVICE' : kind === 'activities' ? 'ACTIVITY' : kind === 'excursions' ? 'SHORE' : null
 const activityClassificationFor = (activityId: string, targetSelections: ReturnType<typeof selectionsFor>) => {
  const activity = activities.find(a => a.id === activityId)
  const confirmed = confirmedInternalGuidance[activityId] ?? null
  const hasInternalGuidanceIssue = Boolean(
    planQuery.data?.completionIssues?.some(issue => issue.kind === 'ACTIVITY' && issue.id === activityId && issue.code === 'V3_INTERNAL_GUIDANCE_INVALID'),
  )
  return classifyActivitySupplySource({
    hasActiveExternalSupply: targetSelections.some(row => row.status !== 'CANCELLED'),
    internalGuidanceSource: activity?.internalGuidanceSource,
    confirmedInternalGuidance: confirmed,
    hasInternalGuidanceIssue,
    responsibleUserId: activity?.responsibleUserId,
    price: activity?.price,
    currencyCode: activity?.currencyCode,
  })
 }
 const pendingInternalKey = (activityId: string) => `${access.userId ?? 'anon'}:${cruiseId}:${activityId}`
 const renderSupply = (item: Program, itemKind: SupplyTarget['kind'] | null = supplyKind) => {
  if (!readSupply || !itemKind || !supplyQuery.data || supplyQuery.error || supplyQuery.stale) return null
  const target: SupplyTarget = { kind: itemKind, id: item.id, name: item.name }
  const blocked = supplyBlocked(target)
  const targetSelections = selectionsFor(supplyQuery.data, target)
  const activity = itemKind === 'ACTIVITY' ? activities.find(a => a.id === item.id) : undefined
  const confirmed = itemKind === 'ACTIVITY' ? confirmedInternalGuidance[item.id] : undefined
  const pendingInternal = itemKind === 'ACTIVITY' ? pendingInternalGuidanceByKey[pendingInternalKey(item.id)] : undefined
  const activityClassification = itemKind === 'ACTIVITY'
    ? activityClassificationFor(item.id, targetSelections)
    : undefined
  const internalStaffId = activity?.responsibleUserId ?? confirmed?.responsibleUserId ?? null
  return <>
   <AsmSupplyRow name={target.name} rows={targetSelections} supplierNames={supplierNames}
    canEdit={canEditSupply(target)} onOpen={() => setSupplyTarget(target)}
    activityClassification={activityClassification} internalGuidanceStaffLabel={internalStaffId} />
   {pendingInternal && <p className={styles.agendaSubline} role="status">Đang chờ đối chiếu kết quả hướng dẫn nội bộ (chỉ đọc).</p>}
   {blocked && <p className={styles.agendaSubline}>{blocked}</p>}
  </>
 }
 const renderServicePrice = (item: Program) => {
  const details = servicePriceDetails({ kind: 'SERVICE', id: item.id, name: item.name })
  if (!details) return null
  return <Button size="compact" tone="secondary" autoWidth disabled={busy || uncertain}
   aria-label={`Xem tình trạng giá bán: ${item.name}`}
   onClick={() => setServicePriceTarget(details)}>Xem tình trạng giá bán</Button>
 }
 useEffect(() => {
  if (focusedId && asmActive && !activeGroupQuery.loading) focusedRow.current?.focus()
 }, [focusedId, asmActive, activeGroupQuery.loading])
 const focusAction = routeParams.get('programAction')
 const focusToken = `${requestedKind}:${focusedId}:${focusAction}`
 if (!focusedId && handledFocus) setHandledFocus('')
 // Reconcile route-driven editor state during render, like main's appliedRouteContext above.
 if (programWork && asm && asmActive && focusedId && data && requestedKind === kind && handledFocus !== focusToken
   && !activeGroupQuery.loading && !activeGroupQuery.refreshing && !activeGroupQuery.error) {
  const targetKind = requestedKind === 'serving-windows' ? 'SERVICE' : requestedKind === 'activities' ? 'ACTIVITY' : requestedKind === 'excursions' ? 'SHORE' : null
  const target = targetKind ? currentOccurrence({ kind: targetKind, id: focusedId, name: '' }) : undefined
  if (target && focusAction === 'supply' && readSupply && !supplyQuery.stale && supplyQuery.data) {
   setSupplyTarget(target); setHandledFocus(focusToken)
  }
  if (target && focusAction === 'price' && target.kind === 'SERVICE') {
   const details = servicePriceDetails(target)
   if (details) { setServicePriceTarget(details); setHandledFocus(focusToken) }
  }
  if (target && focusAction === 'price' && target.kind !== 'SERVICE' && editable && asmCanWriteSupply) {
   if (target.kind === 'ACTIVITY') {
    const activity = activities.find(row => row.id === target.id)
    if (activity) setEditing({ activity, revision: data.plan.windows.expectedRevision, requirePrice: true })
   } else {
    const entry = excursions.find(row => row.id === target.id)
    if (entry) setEditingExcursion({ entry, revision: data.plan.windows.expectedRevision })
   }
   setHandledFocus(focusToken)
  }
 }
 const fixedActivity=effectiveMode==='FIXED'&&kind==='activities'
 const creationBlocker=programCreationBlocker(kind,effectiveMode,editable,Boolean(data?.options.ship.id))
 const canCreate=['activities'].includes(kind)&&creationBlocker===null
 function openCreate(target:'activities'){
  const blocker=programCreationBlocker(target,effectiveMode,editable,Boolean(data?.options.ship.id))
  if(blocker||busy||uncertain){setError(blocker??'Cần đối chiếu thao tác trước trước khi thêm nội dung.');return}
  setKind(target);setError('');setSourceId('');setSelectedStopId('');setCreating(true)
 }
 const hasData = Boolean(data)
 useEffect(()=>{
  if(!autoOpenCreate||autoOpened.current||!hasData||!canCreate)return
  autoOpened.current=true
  setError('')
  setSourceId('')
  setSelectedStopId('')
  setCreating(true)
 },[autoOpenCreate,hasData,canCreate])
 async function saveArea(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  if(!areaEditing||!editable||!data||lock.current||uncertain
    ||!data.options.activityAreas.some(area=>area.id===selectedArea&&(!areaEditing.deckId||area.deckId===areaEditing.deckId)))return
  lock.current=true
  setBusy(true)
  setError('')
  try{
   const saved=await apiRequest<ScopedActivity>(root+'/activities/'+encodeURIComponent(areaEditing.id)+'/area',{
    method:'PUT',ifMatch:data.plan.windows.expectedRevision,body:{areaId:selectedArea}
   })
   if(saved.id!==areaEditing.id||saved.cruiseId!==cruiseId||saved.areaId!==selectedArea)throw new ApiError('',502)
   setAreaEditing(null)
   setEpoch(value=>value+1)
   onChanged()
  }catch(reason){
   setError(businessErrorMessage(reason instanceof ApiError?reason.code:undefined,reason instanceof Error?reason.message:''))
   if(reason instanceof ApiError&&(reason.status===403||reason.status===409||reason.code==='ACTIVITY_AREA_REQUIRED')){
    setSelectedArea('')
    if(reason.status===403||reason.code==='PLAN_FROZEN')setAreaEditing(null)
    query.retry()
   }
   if(mutationOutcomeUnknown(reason)){setUncertain(true);query.retry()}
  }finally{
   lock.current=false
   setBusy(false)
  }
 }
 async function create(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(!data||lock.current||uncertain||!canCreate||kind==='packages'&&data.plan.unifiedPackageReview)return
  const f=new FormData(e.currentTarget),text=(key:string)=>String(f.get(key)??'').trim(),shore=kind==='excursions',portZone=data.options.stops.find(s=>s.id===text('stop'))?.timeZoneId
  if(kind==='serving-windows')return
  if(kind==='excursions'&&!text('stop')){setError('Vui lòng chọn lần ghé cảng cho tour tham quan.');return}
  if(kind==='excursions'&&!text('supplier')){setError('Vui lòng chọn nhà cung cấp cho tour tham quan.');return}
  if(!(kind==='activities'&&(sourceId||fixedActivity))&&!text('name')){setError('Vui lòng nhập tên nội dung.');return}
  if(kind==='excursions'&&!text('location')){setError('Vui lòng nhập điểm tập trung.');return}
  if(kind==='packages'&&(!text('type')||!text('price'))){setError('Vui lòng chọn loại gói và nhập đơn giá hợp lệ.');return}
  let instants:Record<string,string>={}
  if(kind!=='packages')try{
   const localTime=(field:'start'|'end')=>text(field+'Day')+'T'+text(field)
   if(!text('startDay')||!text('start')||!text('endDay')||!text('end')){setError('Vui lòng chọn đầy đủ ngày và giờ bắt đầu, kết thúc trong lịch chuyến.');return}
   instants={start:programInstant(localTime('start'),shore,portZone),end:programInstant(localTime('end'),shore,portZone)}
  }catch{setError(businessCopy('program.time.invalid'));return}
  if(kind!=='packages'&&(Date.parse(instants.start)>=Date.parse(instants.end)
    ||Date.parse(instants.start)<Date.parse(departure)||Date.parse(instants.end)>Date.parse(arrival))){
   setError('Chọn giờ bắt đầu trước giờ kết thúc và trong lịch chuyến hiển thị bên trên.')
   return
  }
  const instant=(key:string)=>instants[key]
  let body:Record<string,unknown>
  const fromCatalog=kind==='activities'&&Boolean(sourceId)
  const area=kind==='activities'?data.options.activityAreas?.find(option=>option.id===text('areaId')):undefined
  if(kind==='activities'&&!area){
   setError('Chọn khu vực hoạt động trên tàu.')
   return
  }
  const activityVenue={deckId:area?.deckId,location:area?.name,meetingPoint:null}
  if((fixedActivity||fromCatalog)&&(!source||catalog.loading||catalog.error)){setError('Chọn hoạt động dùng chung hợp lệ.');return}
  const capacity=text('capacity')?Number(text('capacity')):null
  const requiredStaffRaw=text('requiredStaffCount')
  const requiredStaffCount=requiredStaffRaw?Number(requiredStaffRaw):null
  if(kind!=='packages'&&requiredStaffCount!==null&&(!Number.isSafeInteger(requiredStaffCount)||requiredStaffCount<1||requiredStaffCount>2147483647)){setError('Vui lòng nhập số nhân viên phục vụ là số nguyên từ 1 trở lên.');return}
  if(kind!=='packages'&&!fromCatalog&&(capacity===null||!Number.isSafeInteger(capacity)||capacity<1||capacity>2147483647)){setError('Vui lòng nhập sức chứa nguyên dương.');return}
  if(fromCatalog&&capacity!==null&&(!Number.isSafeInteger(capacity)||capacity<1||capacity>2147483647)){setError('Nhập sức chứa nguyên dương.');return}
  if(fromCatalog&&capacity===null&&source?.capacity==null){setError('Hoạt động nguồn chưa có sức chứa. Nhập sức chứa cho lần phục vụ này.');return}
  if(fromCatalog)body={sourceActivityId:sourceId,...activityVenue,startTime:instant('start'),endTime:instant('end'),capacity,requiredStaffCount:requiredStaffCount??source?.requiredStaffCount??1}
  else if(kind==='activities')body={cruiseId,activityName:text('name'),...activityVenue,description:text('description'),startTime:instant('start'),endTime:instant('end'),capacity:Number(text('capacity')),requiredStaffCount:requiredStaffCount??1,price:null,currencyCode:'VND'}
  else if(kind==='excursions'){
   const input={cruiseStopId:text('stop'),destinationId:text('destination'),supplierId:text('supplier'),startTime:instant('start'),plannedReturnTime:instant('end'),minimumParticipants:Number(text('minimumParticipants')),maximumCapacity:Number(text('capacity')),requiredStaffCount:requiredStaffCount??1,price:text('price'),currencyCode:text('currencyCode')}
   const issue=validateExcursionInput(input,data.options.stops,data.options.destinations??[],data.options.suppliers)
   if(issue){setError(issue);return}
   body={...input,excursionName:text('name'),meetingPoint:text('location'),price:Number(input.price)}
  }
  else if(kind==='packages')body={name:text('name'),description:text('description'),type:text('type'),price:Number(text('price')),currency:'VND'}
  else return
  lock.current=true;setBusy(true);setError('')
  let written=false
  if(kind==='excursions')pendingExcursion.current={body,before:new Set(data.excursions.map(e=>e.id)),revision:data.plan.windows.expectedRevision}
  try{
   const saved=await apiRequest<{id?:string;shoreExcursionId?:string}>(root+'/'+kind+(fromCatalog?'/from-catalog':''),{method:'POST',ifMatch:data.plan.windows.expectedRevision,query:area?{areaId:area.id}:undefined,body})
   written=true
   const rows=await apiRequest<Program[]>(root+'/'+kind),id=saved.id??saved.shoreExcursionId
   const actual=rows.find(row=>row.id===id)
   if(!id||!actual)throw new ApiError('',502)
   if(kind==='excursions'){
    if(actual.cruiseId!==cruiseId)throw new ApiError('Tour đọc lại không thuộc chuyến đang xử lý. Giữ bản nhập để đối chiếu.',502)
    const detail=await apiRequest<{shoreExcursionId:string;cruiseStopId:string;destinationId:string;supplierId:string;excursionName:string;minimumParticipants:number;maximumCapacity:number;requiredStaffCount:number;price:number;currencyCode:string;startTime:string;plannedReturnTime:string;meetingPoint:string}>(root+'/excursions/'+encodeURIComponent(id))
    if(detail.shoreExcursionId!==id||detail.cruiseStopId!==body.cruiseStopId||detail.destinationId!==body.destinationId||detail.supplierId!==body.supplierId||detail.excursionName!==body.excursionName||detail.minimumParticipants!==body.minimumParticipants||detail.maximumCapacity!==body.maximumCapacity||detail.requiredStaffCount!==body.requiredStaffCount||detail.price!==body.price||detail.currencyCode!==body.currencyCode||Date.parse(detail.startTime)!==Date.parse(String(body.startTime))||Date.parse(detail.plannedReturnTime)!==Date.parse(String(body.plannedReturnTime))||detail.meetingPoint!==body.meetingPoint||(await readPlan()).windows.expectedRevision<=data.plan.windows.expectedRevision)throw new ApiError('Chưa đối chiếu được đầy đủ tour đã lưu. Giữ bản nhập và kiểm tra lại dữ liệu trước khi gửi tiếp.',502)
    pendingExcursion.current=null
   }
   if(kind==='activities'){
    const activity=actual as ScopedActivity
    if(activity.areaId!==area?.id){
     throw new ApiError('Chưa đối chiếu được khu vực hoạt động đã lưu.',502)
    }
   }
   if(fromCatalog){
    const activity=decodeActivities(rows as ScopedActivity[],cruiseId).find(row=>row.id===id)
    const plan=await readPlan()
    if(!activity||activity.sourceActivityId!==sourceId||activity.location!==body.location
      ||(activity.deckId??null)!==(body.deckId??null)||(activity.cabinId??null)!==(body.cabinId??null)
      ||Date.parse(activity.startTime)!==Date.parse(instant('start'))||Date.parse(activity.endTime)!==Date.parse(instant('end'))
      ||activity.capacity!==(capacity??source?.capacity)||plan.windows.expectedRevision<=data.plan.windows.expectedRevision)
     throw new ApiError('Chưa đối chiếu được hoạt động nguồn đã lưu.',502)
   }
   setCreating(false);setEpoch(n=>n+1);onChanged()
  }catch(reason){
   setError(businessErrorMessage(reason instanceof ApiError?reason.code:undefined,''))
   if(written||mutationOutcomeUnknown(reason)){setUncertain(true);query.retry()}
   else if(kind==='excursions')pendingExcursion.current=null
   if(reason instanceof ApiError&&(reason.status===403||reason.code==='PLAN_FROZEN'||reason.code==='STALE_REVISION')){if(kind!=='excursions')setCreating(false);query.retry()}
   else if(kind==='excursions'&&reason instanceof ApiError&&['EXCURSION_SUPPLIER_INVALID','EXCURSION_DESTINATION_NOT_PLANNED','EXCURSION_DESTINATION_INACTIVE'].includes(reason.code??''))query.retry()
  }finally{lock.current=false;setBusy(false)}
 }
 async function reconcileExcursion(){
  const pending=pendingExcursion.current
  if(!pending||busy)return
  setBusy(true)
  try{
   const rows=decodeCommercialExcursions(await apiRequest<ExcursionCommercial[]>(root+'/excursions'))
   const matches=rows.filter(row=>!pending.before.has(row.id)&&row.name===pending.body.excursionName&&row.cruiseStopId===pending.body.cruiseStopId&&Date.parse(row.startsAt??'')===Date.parse(String(pending.body.startTime))&&Date.parse(row.endsAt??'')===Date.parse(String(pending.body.plannedReturnTime)))
   if(matches.length!==1||(await readPlan()).windows.expectedRevision<=pending.revision){setError('Chưa xác nhận được tour vừa gửi. Giữ bản nhập và kiểm tra lại; chưa gửi thêm để tránh tạo trùng.');return}
   const detail=await apiRequest<Record<string,unknown>>(root+'/excursions/'+encodeURIComponent(matches[0].id))
   const fields=['cruiseStopId','destinationId','supplierId','excursionName','meetingPoint','minimumParticipants','maximumCapacity','requiredStaffCount','price','currencyCode']
   if(fields.some(key=>detail[key]!==pending.body[key])){setError('Tour đọc lại chưa khớp bản vừa gửi. Giữ bản nhập và liên hệ bộ phận phụ trách để đối chiếu.');return}
   pendingExcursion.current=null;setUncertain(false);setCreating(false);setError('');setEpoch(n=>n+1);onChanged()
  }catch(reason){setError(businessErrorMessage(reason instanceof ApiError?reason.code:undefined,reason instanceof Error?reason.message:''))}
  finally{setBusy(false)}
 }
 if(!allowed)return null
 return <Panel className={styles.programPanel} title={programWork||(embedded&&!ops)?undefined:ops?'Chương trình và dịch vụ đã cấu hình':'Chương trình của chuyến'}>
  {data?.plan.completionIssues && data.plan.completionIssues.length > 0 && <Notice title="Cần bổ sung trước khi hoàn tất chương trình" tone="warning">
    <ul>{data.plan.completionIssues.map((issue,index)=><li key={`${issue.code}:${issue.id}:${index}`}>{businessErrorMessage(issue.code,issue.message)}</li>)}</ul>
    {data.plan.completionIssues.some(issue=>issue.kind==='SERVICE_WINDOW')&&<Button tone="secondary" autoWidth onClick={()=>{setKind('serving-windows');setSearch('')}}>Xem dịch vụ trong chương trình</Button>}
  </Notice>}
  {repairSuccess&&<Notice title="Đã sửa giờ hoạt động" tone="success">Giờ hợp lệ đã được khóa lại theo lịch trình cố định.</Notice>}
  {query.loading&&<Loading label="Đang tải chương trình của chuyến khởi hành…"/>}{query.error&&<Notice title={query.error instanceof ApiError&&query.error.status===403?'Bạn chưa có quyền xử lý chương trình của chuyến này.':'Chưa tải được chương trình'} tone="error"><p>{query.error instanceof ApiError&&query.error.status===403?'Bạn chưa có quyền xem hoặc cấu hình chương trình của chuyến khởi hành này.':query.error.message}</p><Button onClick={query.retry}>Tải lại dữ liệu</Button></Notice>}
  {programWork && <div className={styles.actions}><Button tone="secondary" autoWidth onClick={() => setProgramCheckOpen(true)}>Đối chiếu quyền lợi gói</Button></div>}
  {data&&<>
   {programWork&&effectiveMode!=='FIXED'&&effectiveMode!=='CUSTOM'&&<Notice tone="warning" title="Chưa thể thêm chương trình">Chưa đọc được loại hành trình của chuyến. Tải lại dữ liệu trước khi thêm chương trình.<Button tone="secondary" autoWidth onClick={query.retry}>Tải lại dữ liệu</Button></Notice>}
   {programWork&&!data.plan.mayConfigure&&<p style={{margin:'0 0 8px',fontSize:'var(--text-sm, 13px)',color:'var(--muted, #506777)'}}>{!['DRAFT','WITHDRAWN','REVISION_REQUESTED'].includes(data.plan.planStatus)?'Chỉ xem · Hồ sơ chuyến hiện đang khóa chỉnh sửa chương trình.':'Chỉ xem · Chương trình hiện đang khóa chỉnh sửa theo trạng thái công việc.'}</p>}
   {editable&&kind==='activities'&&(creating||Boolean(editing))&&programModelBlocker(data.options)&&<Notice title="Chưa thể chọn khu vực hoạt động" tone="warning">
    {programModelBlocker(data.options)}
   </Notice>}
   <Tabs id="cruise-program" label={businessCopy('program.field.content')} value={kind}
     items={(['schedule', 'activities', 'excursions', 'serving-windows', 'packages'] as Kind[])
       .filter(k => (k !== 'packages' || (!programWork && !data.plan.unifiedPackageReview)))
       .map(k => {
         const count = k === 'schedule'
           ? data.programs.activities.length + data.programs.excursions.length + data.programs['serving-windows'].filter(w => Boolean(w.startsAt && w.endsAt)).length
           : data.programs[k].length
         return {
           key: k,
           label: k === 'schedule' ? `${titles[k]} (${count})` : k === 'serving-windows' ? titles[k] : `${titles[k]} (${count})`,
           disabled: busy || Boolean(editing) || Boolean(editingPackage) || Boolean(editingExcursion),
         }
       })}
     onChange={next=>{
      if(focusedId){const query=new URLSearchParams(routeParams);query.delete('occurrenceId');query.delete('programKind');query.delete('programAction');setRouteParams(query,{replace:true,preventScrollReset:true})}
      setKind(next);setSearch('');setOnlyIssues(false);setPage(1);setError('')
     }} />
   {readSupply && data && <ProgramSupplyWorkspace compact rows={supplyQuery.data ?? []} occurrences={supplyOccurrences}
    suppliers={Array.from(supplierNames, ([id, name]) => ({ id, name }))}
    issues={planQuery.stale ? null : decodeCompletionIssues(data.plan.completionIssues)} loading={supplyQuery.loading || supplyQuery.refreshing}
    error={supplyQuery.error} stale={supplyQuery.stale}
    onRefresh={retryAll} onOpen={target => setSupplyTarget(target)}/>}
   <section id={`cruise-program-panel-${kind}`} role="tabpanel" aria-labelledby={`cruise-program-tab-${kind}`}>
   {kind === 'schedule' ? (() => {
    const validAreaIds = new Set(data.options.activityAreas.map(area => area.id))
    const scheduledServices = data.programs['serving-windows'].filter(w => Boolean(w.startsAt && w.endsAt))
    type ScheduleEntry = { entryType: 'activity' | 'excursion' | 'service'; row: Program }
    const entries: ScheduleEntry[] = [
      ...data.programs.activities.map(row => ({ entryType: 'activity' as const, row })),
      ...data.programs.excursions.map(row => ({ entryType: 'excursion' as const, row })),
      ...scheduledServices.map(row => ({ entryType: 'service' as const, row })),
    ]
    const kw = search.trim().toLocaleLowerCase('vi')
    const filteredEntries = kw
      ? entries.filter(e => `${e.row.name} ${e.row.location ?? ''}`.toLocaleLowerCase('vi').includes(kw))
      : entries
    const scheduleGroups = buildProgramAgenda(filteredEntries.map(entry => {
      const activity = entry.entryType === 'activity' ? data.activities.find(a => a.id === entry.row.id) : null
      const excursion = entry.entryType === 'excursion' ? data.excursions.find(e => e.id === entry.row.id) : null
      const stopId = excursion?.cruiseStopId ?? (entry.entryType === 'service' ? entry.row.cruiseStopId : null)
      const stop = stopId ? data.options.stops.find(s => s.id === stopId) : null
      const isPortBased = Boolean(excursion || (entry.entryType === 'service' && entry.row.cruiseStopId))
      return {
        item: entry,
        name: entry.row.name,
        startIso: activity?.startTime ?? excursion?.startsAt ?? entry.row.startsAt,
        endIso: activity?.endTime ?? excursion?.endsAt ?? entry.row.endsAt,
        isPortBased,
        timeZoneId: stop?.timeZoneId ?? null,
      }
    }))
    return <>
      {(activitiesQuery.loading || excursionsQuery.loading) && <Loading label="Đang tải lịch chương trình…" />}
      <div className={styles.programToolbar}>
        <div className={styles.programSearchWrap}>
          <input id="program-schedule-search" type="search" aria-label="Tìm trong lịch chương trình" value={search} onChange={e => setSearch(e.target.value)} placeholder="Tìm hoạt động, tour bờ hoặc dịch vụ có lịch…" />
        </div>
        <div className={styles.programToolbarRight}>
          {data.options.stops.length > 0 && (
            <Badge tone="info" label={`${data.options.stops.length} lần ghé cảng`} />
          )}
          {editable && (
            <>
              <Button size="compact" tone="secondary" autoWidth disabled={busy||uncertain||Boolean(programCreationBlocker('activities',effectiveMode,editable,Boolean(data.options.ship.id)))} onClick={() => openCreate('activities')}>+ Thêm hoạt động</Button>
            </>
          )}
        </div>
      </div>
      {data.options.stops.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }} aria-label="Các lần ghé cảng trong hành trình">
          {data.options.stops.map(stop => (
            <Badge key={stop.id} tone="neutral" label={`Chặng ${stop.sequence ?? ''} · ${stop.name}${stop.arrivalTime ? ` (${journeyTime(stop.arrivalTime, stop.timeZoneId ?? undefined)})` : ''}`} />
          ))}
        </div>
      )}
      {scheduleGroups.length === 0 ? (
        <Empty title={kw ? 'Không có mục nào khớp từ khóa' : 'Chưa có hoạt động, tour bờ hoặc dịch vụ có thời gian tổ chức'} />
      ) : (
        <div className={styles.agendaGroups}>
          {scheduleGroups.map(group => (
            <section key={group.groupKey} className={styles.agendaDayGroup} aria-label={group.title}>
              <header className={styles.agendaDayHeader}>
                <h3 className={styles.agendaDayTitle}>{group.title}</h3>
                <span className={styles.agendaDayCount}>{group.rows.length} mục</span>
              </header>
              <ul className={styles.agendaRows}>
                {group.rows.map(({ item: entry, timeText }) => {
                  const p = entry.row
                  const itemKind = entry.entryType === 'activity' ? 'activities' : entry.entryType === 'excursion' ? 'excursions' : 'serving-windows'
                  const activity = entry.entryType === 'activity' ? data.activities.find(a => a.id === p.id) : null
                  const excursion = entry.entryType === 'excursion' ? data.excursions.find(e => e.id === p.id) : null
                  const excursionStop = excursion?.cruiseStopId ? data.options.stops.find(s => s.id === excursion.cruiseStopId) : null
                  const itemIssues = collectProgramItemIssues({
                    kind: itemKind,
                    itemId: p.id,
                    areaId: activity?.areaId,
                    validAreaIds,
                    programIssues: data.plan.programIssues,
                    completionIssues: data.plan.completionIssues,
                  })
                  const areaName = activity
                    ? (itemIssues.codes.has('ACTIVITY_AREA_REQUIRED') ? 'Chưa có khu vực hợp lệ' : data.options.activityAreas?.find(a => a.id === activity.areaId)?.name ?? 'Đã chọn khu vực')
                    : null
                  const typeIcon = entry.entryType === 'activity' ? 'calendarRange' : entry.entryType === 'excursion' ? 'bus' : 'conciergeBell'
                  return (
                    <li key={`${entry.entryType}:${p.id}`} className={`${styles.agendaRow} ${itemIssues.hasIssue ? styles.agendaRowIssue : ''}`}>
                      <div className={styles.agendaTimeCol}>
                        <span className={styles.agendaTimeRange}>{timeText}</span>
                      </div>
                      <div className={styles.agendaMainCol}>
                        <div className={styles.agendaTitleRow}>
                          <Icon name={typeIcon} size={15} />
                          <h3>{p.name}</h3>
                          {itemIssues.badges.map(badge => <Badge key={badge.code} tone="error" label={badge.label} />)}
                        </div>
                        {activity && (
                          <p className={styles.agendaSubline}>
                            {areaName}{activity.meetingPoint ? ` · Tập trung: ${activity.meetingPoint}` : ''}
                          </p>
                        )}
                        {excursion && (
                          <p className={styles.agendaSubline}>
                            {excursionStop ? `Chặng ${excursionStop.sequence} · ${excursionStop.name}` : 'Chưa chọn chặng ghé cảng'}{excursion.location ? ` · ${excursion.location}` : ''}
                          </p>
                        )}
                        {entry.entryType === 'service' && (
                          <p className={styles.agendaSubline}>{p.location || 'Chưa có địa điểm'}</p>
                        )}
                        {renderSupply(p, entry.entryType === 'service' ? 'SERVICE' : entry.entryType === 'activity' ? 'ACTIVITY' : 'SHORE')}
                      </div>
                      <div className={styles.agendaMetricCol}>
                        <span><strong>{formatSessionCapacity(p.capacity)}</strong> · {formatSessionStaff(p.requiredStaffCount)}</span>
                        {(entry.entryType === 'activity' || entry.entryType === 'excursion') && <span>{salePriceText(p)}</span>}
                      </div>
                      {editable && (
                        <div className={styles.agendaActionsCol}>
                          {activity && <Button size="compact" tone="secondary" autoWidth onClick={() => setEditing({ activity, revision: data.plan.windows.expectedRevision })}>Sửa</Button>}
                          {excursion && <Button size="compact" tone="secondary" autoWidth onClick={() => setEditingExcursion({ entry: excursion, revision: data.plan.windows.expectedRevision })}>Số chỗ và giá</Button>}
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
   })() : (() => {
    const allItems:Program[]=(data.programs[kind] as Program[]).filter(item=>!focusedId || item.id===focusedId)
    const validAreaIds=new Set(data.options.activityAreas.map(area=>area.id))
    const issuesForItem=(item:Program)=>{
     const activity=kind==='activities'?data.activities.find(a=>a.id===item.id):null
     return collectProgramItemIssues({
      kind,
      itemId:item.id,
      areaId:activity?.areaId,
      validAreaIds,
      programIssues:data.plan.programIssues,
      completionIssues:data.plan.completionIssues,
     })
    }
    const filterView=resolveProgramFilterView(allItems,item=>issuesForItem(item).hasIssue,search,onlyIssues)
    const paged=paginateCollection(filterView.filtered,page,pageSize)
    const pageIds=paged.items.map(item=>item.id)
    const selectionScope=summarizeSelectionScope(selectedIds,pageIds,filterView.filtered.length)
    const portGroups=kind==='excursions'&&groupByPort?groupExcursionsByPort(paged.items,data.options.stops):null
    const agendaGroups=kind==='packages'?[]:buildProgramAgenda(paged.items.map(p=>{
     const activity=kind==='activities'?data.activities.find(a=>a.id===p.id):null
     const excursion=kind==='excursions'?data.excursions.find(e=>e.id===p.id):null
     const servingWindow=kind==='serving-windows'?p:null
     const stop=excursion?.cruiseStopId?data.options.stops.find(s=>s.id===excursion.cruiseStopId):servingWindow?.cruiseStopId?data.options.stops.find(s=>s.id===servingWindow.cruiseStopId):null
     const isPortBased=Boolean(excursion||servingWindow?.cruiseStopId)
     return {
      item:p,
      name:p.name,
      startIso:activity?.startTime??excursion?.startsAt??servingWindow?.startsAt,
      endIso:activity?.endTime??excursion?.endsAt??servingWindow?.endsAt,
      isPortBased,
      timeZoneId:stop?.timeZoneId??null,
     }
    }))

    return <>
     {focusedId && <Button size="compact" tone="text" autoWidth onClick={()=>{
      const next=new URLSearchParams(routeParams);next.delete('occurrenceId');setRouteParams(next,{replace:true,preventScrollReset:true})
     }}>Xem tất cả {titles[kind].toLocaleLowerCase('vi')}</Button>}
     {focusedId && !activeGroupQuery.loading && !activeGroupQuery.error && !allItems.length && <Notice title="Chưa tìm thấy chương trình cần xử lý" tone="warning">Chương trình có thể đã thay đổi. Kiểm tra lại danh sách hiện hành.</Notice>}
     {readSupply && supplyKind && (supplyQuery.loading || supplyQuery.refreshing) && <Loading label="Đang kiểm tra nguồn cung…" />}
     {readSupply && supplyKind && supplyQuery.error && <Notice title="Chưa tải được nguồn cung" tone="warning"><Button size="compact" tone="secondary" onClick={supplyQuery.retry}>Tải lại nguồn cung</Button></Notice>}
     {activeGroupQuery.loading && <Loading label={`Đang tải ${titles[kind].toLocaleLowerCase('vi')}…`} />}
     {activeGroupQuery.error && (
      <Notice tone="error" title={`Chưa tải được ${titles[kind].toLocaleLowerCase('vi')}`}>
       <p>{activeGroupQuery.error.message}</p>
       <Button tone="secondary" size="compact" autoWidth onClick={activeGroupQuery.retry}>Thử lại</Button>
      </Notice>
     )}
     {kind==='serving-windows'&&programWork&&data.plan.unifiedPackageReview&&(
      <PackageCoverageWorkspace
       key={resourceKind==='SERVICE_COVERAGE'?resourceId:undefined}
       cruiseId={cruiseId}
       focusServiceId={resourceKind==='SERVICE_COVERAGE'?resourceId??undefined:undefined}
       canSupplement={editable}
       refreshKey={String(epoch)}
       onManageLocations={service => { setLocationService(service); setLocationsOpen(true) }}
       onChanged={()=>{setEpoch(n=>n+1);onChanged()}}
      />
     )}
     {kind==='serving-windows'&&programWork&&!operationalWindowsQuery.error&&!operationalWindowsQuery.loading&&data.operationalWindows.length>0&&(
      <details style={{marginTop:'8px'}}>
       <summary style={{cursor:'pointer',fontSize:'var(--text-sm, 13px)',fontWeight:600,color:'var(--fg, #0b2a4a)'}}>
        Khung giờ phục vụ đang hoạt động ({data.operationalWindows.length})
       </summary>
       <ul style={{margin:'8px 0 0',paddingLeft:'18px',display:'grid',gap:'4px',fontSize:'var(--text-sm, 13px)'}}>
        {data.operationalWindows.map(win=>(
         <li key={win.id}>
          <strong>{win.serviceName}</strong> · {journeyTime(win.startsAt)} – {journeyTime(win.endsAt)} · {win.requiredStaffCount} nhân sự
         </li>
        ))}
       </ul>
      </details>
     )}
     {kind==='serving-windows'&&!programWork&&operationalWindowsQuery.error&&(
      <Notice tone="error" title="Chưa tải được khung giờ vận hành">
       <p>{operationalWindowsQuery.error.message}</p>
       <Button tone="secondary" size="compact" autoWidth onClick={operationalWindowsQuery.retry}>Thử lại</Button>
      </Notice>
     )}
     {kind==='serving-windows'&&!programWork&&!operationalWindowsQuery.error&&!operationalWindowsQuery.loading&&data.operationalWindows.length>0&&(
      <Notice tone="info" title={`Khung giờ vận hành (FLOW-04): ${data.operationalWindows.length} khung đang hoạt động`}>
       Khung giờ vận hành (Operational Window) quản lý độc lập cho cả dịch vụ walk-in và đặt lịch, không yêu cầu vị trí vật lý. Danh sách bên dưới chỉ hiển thị Khung đặt chỗ (Reservation Slot).
      </Notice>
     )}
     {(allItems.length>0||canCreate)&&<div className={styles.programToolbar}>
      {allItems.length>0&&<div className={styles.programSearchWrap}>
       <input id="program-search" type="search" aria-label={`Tìm ${titles[kind].toLocaleLowerCase('vi')}`} value={search} onChange={e=>{setSearch(e.target.value);setPage(1)}} placeholder={`Tìm theo tên hoặc địa điểm…`}/>
      </div>}
      <div className={styles.programToolbarRight}>
       {filterView.showIssueFilter&&<div className={styles.programFilterGroup} role="group" aria-label="Lọc theo tình trạng mục">
        <Button size="compact" autoWidth tone={!onlyIssues?'primary':'secondary'} onClick={()=>{setOnlyIssues(false);setPage(1)}}>Tất cả ({allItems.length})</Button>
        <Button size="compact" autoWidth tone={onlyIssues?'primary':'secondary'} onClick={()=>{setOnlyIssues(true);setPage(1)}}>Có lỗi cần xử lý ({filterView.issueCount})</Button>
       </div>}
       {kind==='excursions'&&allItems.length>0&&(
        <Button size="compact" autoWidth tone={groupByPort?'primary':'secondary'} onClick={()=>setGroupByPort(prev=>!prev)}>
         {groupByPort?'Đang nhóm theo cảng':'Nhóm theo cảng'}
        </Button>
       )}
       {allItems.length>0&&filterView.isFiltered&&(
        <>
         <p role="status">Hiển thị {filterView.filtered.length} / {allItems.length}</p>
         <Button size="compact" tone="text" autoWidth onClick={()=>{setSearch('');setOnlyIssues(false);setPage(1)}}>Xóa bộ lọc</Button>
        </>
       )}
       {canCreate&&!editing&&!editingPackage&&!editingExcursion&&!editingProgram&&<Button size="compact" autoWidth disabled={busy||uncertain} onClick={()=>openCreate('activities')}>+ Thêm {titles[kind].toLocaleLowerCase('vi')}</Button>}
      </div>
     </div>}

     {allItems.length>0&&paged.items.length>0&&(
      <div className={styles.programToolbar} role="region" aria-label="Phạm vi chọn và phân trang">
       <div style={{display:'flex',gap:'8px',alignItems:'center',flexWrap:'wrap'}}>
        <Button
         size="compact"
         autoWidth
         tone="secondary"
         onClick={()=>setSelectedIds(prev=>togglePageSelection(prev,pageIds,!selectionScope.allOnPageSelected))}
        >
         {selectionScope.allOnPageSelected?`Bỏ chọn trang này (${pageIds.length})`:`Chọn trang này (${pageIds.length})`}
        </Button>
        {selectionScope.selectedAcrossPages>0&&(
         <>
          <Badge tone="info" label={`Trang này: ${selectionScope.selectedOnPage}/${selectionScope.pageCount} · Tổng qua các trang: ${selectionScope.selectedAcrossPages}`}/>
          <Button size="compact" tone="text" autoWidth onClick={()=>setSelectedIds(new Set())}>Bỏ chọn tất cả</Button>
         </>
        )}
       </div>
       <div style={{display:'flex',gap:'8px',alignItems:'center',flexWrap:'wrap'}}>
        <label htmlFor="program-page-size" style={{fontSize:'0.85rem'}}>Số dòng/trang:</label>
        <select id="program-page-size" value={pageSize} onChange={e=>{setPageSize(Number(e.target.value));setPage(1)}}>
         <option value={10}>10</option>
         <option value={20}>20</option>
         <option value={50}>50</option>
        </select>
        <span>{paged.startIndex}–{paged.endIndex} / {paged.totalItems}</span>
        {paged.totalPages>1&&(
         <>
          <Button size="compact" autoWidth tone="secondary" disabled={paged.page<=1} onClick={()=>setPage(paged.page-1)}>Trước</Button>
          <span>Trang {paged.page}/{paged.totalPages}</span>
          <Button size="compact" autoWidth tone="secondary" disabled={paged.page>=paged.totalPages} onClick={()=>setPage(paged.page+1)}>Sau</Button>
         </>
        )}
       </div>
      </div>
     )}

     {filterView.allIssuesResolvedWhileFiltered&&(
      <div className={styles.emptyProgram} role="status">
       <span>Không còn mục nào có lỗi trong danh sách này.</span>{' '}
       <Button tone="text" size="compact" autoWidth onClick={()=>setOnlyIssues(false)}>Xem tất cả ({allItems.length})</Button>
      </div>
     )}

     {kind==='packages'?(
      <ul className={styles.programList}>{paged.items.map(p=>(
       <li key={p.id}>
        <div className={styles.programInfo}>
         <label style={{display:'flex',gap:'8px',alignItems:'center'}}>
          <input type="checkbox" aria-label={`Chọn ${p.name}`} checked={selectedIds.has(p.id)} onChange={e=>setSelectedIds(prev=>togglePageSelection(prev,[p.id],e.target.checked))}/>
          <h3>{p.name}</h3>
         </label>
         <div className={styles.programMeta}>
          <span>{formatSessionPrice(p.price,p.currency)}</span>
         </div>
         {ops&&<PackageContents cruiseId={cruiseId} packageId={p.id}/>}
        </div>
        {editable&&'ownerCruiseId' in p&&p.ownerCruiseId===cruiseId&&!editingPackage&&(
         <div className={styles.sectionActions}>
          <Button size="compact" tone="secondary" aria-label={'Chỉnh sửa gói: '+p.name} disabled={busy||uncertain} onClick={()=>setEditingPackage(p.id)}>Chỉnh sửa gói</Button>
         </div>
        )}
       </li>
      ))}</ul>
     ):portGroups?(
      <div className={styles.agendaGroups}>{portGroups.map(portGroup=>(
       <section key={portGroup.key} className={styles.agendaDayGroup} aria-label={portGroup.label}>
        <header className={styles.agendaDayHeader}>
         <h3 className={styles.agendaDayTitle}>{portGroup.label}</h3>
         <span className={styles.agendaDayCount}>{portGroup.items.length} tour</span>
        </header>
        <ul className={styles.agendaRows}>{portGroup.items.map(p=>{
         const itemIssues=issuesForItem(p)
         const excursion=data.excursions.find(e=>e.id===p.id)
         const startLabel=p.startsAt?new Intl.DateTimeFormat('vi-VN',{timeZone:portGroup.timeZoneId??'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit',hourCycle:'h23'}).format(new Date(p.startsAt)):'—'
         const endLabel=p.endsAt?new Intl.DateTimeFormat('vi-VN',{timeZone:portGroup.timeZoneId??'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(p.endsAt)):'—'
         return <li key={p.id} ref={p.id===focusedId?focusedRow:undefined} tabIndex={p.id===focusedId?-1:undefined} className={`${styles.agendaRow} ${itemIssues.hasIssue?styles.agendaRowIssue:''}`}>
          <div className={styles.agendaTimeCol}>
           <input type="checkbox" aria-label={`Chọn tour ${p.name}`} checked={selectedIds.has(p.id)} onChange={e=>setSelectedIds(prev=>togglePageSelection(prev,[p.id],e.target.checked))}/>
           <span className={styles.agendaTimeRange}>{startLabel} – {endLabel}</span>
           <span className={styles.agendaTimeZone}>{portGroup.timeZoneId??(programWork?'Giờ tàu (thiếu múi giờ cảng)':'Giờ địa phương')}</span>
          </div>
          <div className={styles.agendaMainCol}>
           <div className={styles.agendaTitleRow}>
            <h3>{p.name}</h3>
            {itemIssues.badges.map(badge=><Badge key={badge.code} tone="error" label={badge.label}/>)}
           </div>
           {excursion?.location&&<p className={styles.agendaSubline}>Tập trung: {excursion.location}</p>}
           {renderSupply(p)}
          </div>
          <div className={styles.agendaMetricCol}>
           <span><strong>{formatSessionCapacity(p.capacity)}</strong> · {formatSessionStaff(p.requiredStaffCount)}</span>
           <span>{salePriceText(p)}</span>
          </div>
          {editable&&<div className={styles.agendaActionsCol}>
           {!editingExcursion&&<Button size="compact" tone="secondary" autoWidth aria-label={'Cập nhật số chỗ và giá: '+p.name} disabled={busy||uncertain} onClick={()=>{if(excursion)setEditingExcursion({entry:excursion,revision:data.plan.windows.expectedRevision})}}>Số chỗ và giá</Button>}
           {!editingProgram&&itineraryMode==='CUSTOM'&&<Button size="compact" tone="secondary" autoWidth aria-label={'Chỉnh sửa lịch: '+p.name} disabled={busy||uncertain} onClick={()=>setEditingProgram({kind:'excursions',entry:p})}>Sửa lịch</Button>}
          </div>}
         </li>
        })}</ul>
       </section>
      ))}</div>
     ):(
      <div className={styles.agendaGroups}>{agendaGroups.map(group=>(
       <section key={group.groupKey} className={styles.agendaDayGroup} aria-label={group.title}>
        <header className={styles.agendaDayHeader}>
         <h3 className={styles.agendaDayTitle}>{group.title}</h3>
         <span className={styles.agendaDayCount}>{group.rows.length} mục</span>
        </header>
        <ul className={styles.agendaRows}>{group.rows.map(({item:p,timeText})=>{
         const itemIssues=issuesForItem(p)
         const activity=kind==='activities'?data.activities.find(a=>a.id===p.id):null
         const invalidArea=activity&&itemIssues.codes.has('ACTIVITY_AREA_REQUIRED')
         const invalidTime=activity&&itemIssues.codes.has('ACTIVITY_OUTSIDE_CRUISE')
         const servingWindow=kind==='serving-windows'?p:null
         const excursion=kind==='excursions'?data.excursions.find(e=>e.id===p.id):null
         const excursionStop=excursion?.cruiseStopId?data.options.stops.find(stop=>stop.id===excursion.cruiseStopId):null
         const areaName=activity?(invalidArea?'Chưa có khu vực hợp lệ':data.options.activityAreas?.find(area=>area.id===activity.areaId)?.name??'Đã chọn khu vực'):null
         return <li key={p.id} ref={p.id===focusedId?focusedRow:undefined} tabIndex={p.id===focusedId?-1:undefined} className={`${styles.agendaRow} ${itemIssues.hasIssue?styles.agendaRowIssue:''}`}>
          <div className={styles.agendaTimeCol}>
           <span className={styles.agendaTimeRange}>{timeText}</span>
          </div>
          <div className={styles.agendaMainCol}>
           <div className={styles.agendaTitleRow}>
            <h3>{p.name}</h3>
            {itemIssues.badges.map(badge=><Badge key={badge.code} tone="error" label={badge.label}/>)}
           </div>
           {activity&&<p className={styles.agendaSubline}>
            {areaName}{activity.meetingPoint?` · Tập trung: ${activity.meetingPoint}`:''}
           </p>}
           {excursion&&<p className={styles.agendaSubline}>
            {excursionStop?`Chặng ${excursionStop.sequence} · ${excursionStop.name}`:'Chưa chọn chặng ghé cảng'}{excursion.location?` · ${excursion.location}`:''}
           </p>}
           {servingWindow&&<p className={styles.agendaSubline}>
            {servingWindow.location||'Chưa có địa điểm'}
           </p>}
           {renderSupply(p)}
          </div>
          <div className={styles.agendaMetricCol}>
           <span><strong>{formatSessionCapacity(p.capacity)}</strong> · {formatSessionStaff(p.requiredStaffCount)}</span>
           {(kind==='activities'||kind==='excursions')&&<span>{salePriceText(p)}</span>}
           {programWork&&servingWindow&&<><span>Chưa đọc được giá bán hiện hành</span>{renderServicePrice(p)}</>}
          </div>
          {(editable||activity&&access.canDo('ACTIVITY_READ'))&&<div className={styles.agendaActionsCol}>
           {activity&&access.canDo('ACTIVITY_READ')&&(
            <ButtonLink
             size="compact"
             tone="secondary"
             autoWidth
             to={programWork
              ? `/asm/programs/${encodeURIComponent(cruiseId)}/activities/${encodeURIComponent(p.id)}?cruiseId=${encodeURIComponent(cruiseId)}&returnTo=${encodeURIComponent(`/asm/preparation/${cruiseId}/program`)}`
              : `/asm/programs/${encodeURIComponent(cruiseId)}/activities/${encodeURIComponent(p.id)}?cruiseId=${encodeURIComponent(cruiseId)}&returnTo=${encodeURIComponent(`/cruise-management/cruises/${cruiseId}?section=program`)}`}
             aria-label={(programWork ? 'Xem chi tiết hoạt động: ' : 'Điều hành hoạt động: ') + p.name}
            >
             {programWork ? 'Xem chi tiết' : 'Điều hành'}
            </ButtonLink>
           )}
           {editable&&<>
           {activity&&invalidArea&&<Button size="compact" autoWidth disabled={busy||uncertain} onClick={()=>{
            setError('');setSelectedArea('');setAreaEditing(activity)
           }}>Chọn khu vực</Button>}
           {activity&&invalidTime&&itineraryMode==='FIXED'&&<Button size="compact" autoWidth disabled={busy||uncertain} onClick={()=>{setRepairSuccess(false);setRepairing(activity.id)}}>Sửa giờ</Button>}
           {activity&&!editing&&<Button size="compact" tone="secondary" autoWidth aria-label={'Chỉnh sửa hoạt động: '+p.name} disabled={busy||uncertain} onClick={()=>setEditing({activity,revision:data.plan.windows.expectedRevision})}>Sửa</Button>}
           {kind==='excursions'&&!editingExcursion&&<Button size="compact" tone="secondary" autoWidth aria-label={'Cập nhật số chỗ và giá: '+p.name} disabled={busy||uncertain} onClick={()=>{const entry=data.excursions.find(e=>e.id===p.id);if(entry)setEditingExcursion({entry,revision:data.plan.windows.expectedRevision})}}>Số chỗ và giá</Button>}
           {!editingProgram&&(kind==='serving-windows'&&!programWork||kind==='excursions'&&itineraryMode==='CUSTOM')&&<Button size="compact" tone="secondary" autoWidth aria-label={'Chỉnh sửa lịch: '+p.name} disabled={busy||uncertain} onClick={()=>setEditingProgram({kind,entry:p})}>Sửa lịch</Button>}
           </>}
          </div>}
         </li>
        })}</ul>
       </section>
      ))}</div>
     )}
     {!activeGroupQuery.loading&&!activeGroupQuery.error&&!allItems.length&&!(programWork&&kind==='serving-windows')&&(
      <div className={styles.emptyProgram}>
       <strong>Chưa có {titles[kind].toLocaleLowerCase('vi')} trong chuyến khởi hành này.</strong>
       {crm&&!programWork&&<p style={{margin:'4px 0 0'}}>Quản lý dịch vụ phụ trách cấu hình mục này theo yêu cầu chuẩn bị chuyến.</p>}
      </div>
     )}
     {allItems.length>0&&!filterView.filtered.length&&!filterView.allIssuesResolvedWhileFiltered&&(
      <p className={styles.emptyProgram}>
       Không có nội dung khớp với từ khóa tìm kiếm.{' '}
       <Button tone="text" size="compact" autoWidth onClick={()=>setSearch('')}>Xóa từ khóa tìm kiếm</Button>
      </p>
     )}
    </>
   })()}
   </section>
   {programWork && kind === 'serving-windows' && !locationsOpen && <Button tone="secondary" autoWidth onClick={() => setLocationsOpen(true)}>Quản lý đề nghị bố trí</Button>}
   {areaEditing&&editable&&<Modal busy={busy} title="Chọn khu vực hoạt động"
      description={areaEditing.name} onClose={()=>setAreaEditing(null)} footer={<>
        <Button tone="secondary" disabled={busy} data-overlay-dismiss onClick={()=>setAreaEditing(null)}>Hủy</Button>
        <Button type="submit" form="cruise-activity-area" disabled={busy||uncertain||!selectedArea}>Lưu khu vực</Button>
      </>}>
      <form id="cruise-activity-area" onSubmit={saveArea}>
        <Field htmlFor="existing-activity-area" label="Khu vực hoạt động *" hint="Khu vực chưa phân loại sẽ được ghi nhận cho hoạt động khi lưu.">
          <select id="existing-activity-area" value={selectedArea} required disabled={busy||uncertain}
            onChange={event=>setSelectedArea(event.target.value)}>
            <option value="">Chọn khu vực</option>
            {data.options.activityAreas?.filter(area=>!areaEditing.deckId||area.deckId===areaEditing.deckId).map(area=>
              <option key={area.id} value={area.id}>{area.name}</option>)}
          </select>
        </Field>
        {!data.options.activityAreas?.some(area=>!areaEditing.deckId||area.deckId===areaEditing.deckId)&&
          <p>Boong của hoạt động không có khu vực phù hợp.</p>}
      </form>
      {error&&<Notice title="Chưa lưu được khu vực" tone="error">{error}</Notice>}
   </Modal>}
   {repairing&&editable&&<ActivityTimeRepair cruiseId={cruiseId} activityId={repairing} onClose={()=>setRepairing(null)} onSaved={()=>{setRepairing(null);setRepairSuccess(true);setEpoch(n=>n+1);onChanged()}}/>}
   {editing&&editable&&<CruiseActivityEditor key={editing.activity.id} requirePrice={editing.requirePrice} editPrice={programWork && asm && asmCanWriteSupply} activity={editing.activity} revision={editing.revision} fixed={itineraryMode!=='CUSTOM'} departure={departure} arrival={arrival} onClose={()=>setEditing(null)} onSaved={()=>{setEditing(null);setEpoch(n=>n+1);onChanged()}}/>}

   {editingPackage&&<CruisePackageEditor cruiseId={cruiseId} packageId={editingPackage} onClose={()=>setEditingPackage(null)} onSaved={()=>{setEditingPackage(null);setEpoch(n=>n+1);onChanged()}}/>}

   {editingExcursion&&editable&&<CruiseExcursionCommercialEditor key={editingExcursion.entry.id} cruiseId={cruiseId} entry={editingExcursion.entry} revision={editingExcursion.revision} onClose={()=>setEditingExcursion(null)} onSaved={()=>{setEditingExcursion(null);setEpoch(n=>n+1);onChanged()}}/>}

   {editingProgram&&editable&&<ScopedProgramEditor cruiseId={cruiseId} kind={editingProgram.kind} entry={editingProgram.entry} options={data.options} revision={data.plan.windows.expectedRevision} departure={departure} arrival={arrival} onClose={()=>setEditingProgram(null)} onSaved={()=>{setEditingProgram(null);setEpoch(n=>n+1);onChanged()}}/>}
   {kind==='packages'&&editable&&crm&&<div className={styles.disclosureBody}><DeparturePackageManager cruiseId={cruiseId} onChanged={()=>{setEpoch(n=>n+1);onChanged()}}/></div>}
   {crm&&fixed&&(!fixedActivity||!data.options.ship.id)&&<Notice title={businessCopy('cruise.itinerary.FIXED')}>{fixedActivity?'Phân công tàu trước khi thêm hoạt động.':businessErrorMessage('FIXED_ITINERARY_READ_ONLY','')}</Notice>}
   {creating&&['activities'].includes(kind)&&<Modal wide quiet={kind==='activities'} variant="drawer" busy={busy} title={'Thêm '+titles[kind].toLocaleLowerCase('vi')} onClose={()=>{setSelectedStopId('');setCreating(false)}} footer={<><Button tone="secondary" disabled={busy} data-overlay-dismiss onClick={()=>{setSelectedStopId('');setCreating(false)}}>Hủy</Button><Button type="submit" form="cruise-program-create" disabled={busy||uncertain||!canCreate||fixedActivity&&!source}>{busy?'Đang lưu…':kind==='activities'?'Thêm hoạt động':businessCopy('program.action.saveDraft')}</Button></>}>
   {!canCreate&&<Notice tone="warning" title="Chưa thể lưu chương trình">{creationBlocker}</Notice>}
   <form id="cruise-program-create" className={styles.modalForm} key={kind} noValidate onSubmit={create}><fieldset disabled={busy||uncertain||!canCreate}>
    {kind==='activities'&&<>
     <div className={styles.activityFull}>
      <Field htmlFor="program-activity-source" label={fixedActivity?'1. Hoạt động mẫu *':'1. Hoạt động mẫu'} hint={!fixedActivity?'Có thể chọn mẫu hoặc nhập hoạt động riêng.':undefined}>
        <select id="program-activity-source" value={sourceId} required={fixedActivity} onChange={e=>setSourceId(e.target.value)} disabled={catalog.loading||Boolean(catalog.error)}>
          <option value="">{fixedActivity?"Chọn hoạt động từ Kho mẫu":"Tự nhập hoạt động riêng cho chuyến này"}</option>
          {catalog.data?.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </Field>
      {catalog.loading&&<p className={styles.activitySourcePrice} role="status">Đang tải kho hoạt động mẫu…</p>}
      {catalog.error&&<Button tone="secondary" autoWidth onClick={catalog.retry}>Tải lại kho mẫu</Button>}
     </div>
     {!(sourceId||fixedActivity)&&<Field htmlFor="program-name" label={businessCopy('program.field.name')}><input id="program-name" name="name" required/></Field>}
     {!sourceId&&!fixedActivity&&<Field htmlFor="program-description" label={businessCopy('program.field.description')}><textarea id="program-description" name="description"/></Field>}
     <ActivityTimeFields departure={departure} arrival={arrival} title="2. Ngày và thời gian"/>
     <div className={styles.activityFull}><ActivityAreaField options={data.options}/></div>
     <Field htmlFor="program-capacity" label="4. Sức chứa">
       <input id="program-capacity" name="capacity" type="number" min={1} max={2147483647} step={1}
         placeholder={source?.capacity!=null?`Mặc định ${source.capacity} người`:undefined} required={!sourceId||source?.capacity==null}/>
     </Field>
     <Field htmlFor="program-required-staff" label="5. Số nhân viên cần thiết *" hint="Quản lý nhân sự sẽ phân công đủ số nhân viên này cho ca hoạt động.">
       <input key={`act-staff:${sourceId}`} id="program-required-staff" name="requiredStaffCount" type="number" min={1} max={2147483647} step={1}
         defaultValue={source?.requiredStaffCount??1} required/>
     </Field>
     {source&&<p className={styles.activitySourcePrice}>Giá tham chiếu từ mẫu: <strong>{source.price == null ? 'Chưa thiết lập giá riêng' :
       new Intl.NumberFormat('vi-VN', {maximumFractionDigits:4}).format(source.price)+' '+(source.currencyCode??'VND')}</strong></p>}
    </>}
    {kind==='packages'&&<>
     <Field htmlFor="program-name" label={businessCopy('program.field.name')}><input id="program-name" name="name" required/></Field>
     <Field htmlFor="program-description" label={businessCopy('program.field.description')}><textarea id="program-description" name="description"/></Field>
     <Field htmlFor="program-type" label={businessCopy('program.field.type')}><select id="program-type" name="type" required><option value="">Chọn loại gói</option><option value="BASIC">Cơ bản</option><option value="ADD_ON">Dịch vụ bổ sung</option></select></Field>
     <Field htmlFor="program-price" label={businessCopy('program.field.priceUsd')}><input id="program-price" name="price" type="number" min={0} step="any" required/></Field>
    </>}
    {kind==='excursions'&&(()=>{
     const selectedStop = selectedStopId ? data.options.stops.find(s => s.id === selectedStopId) : undefined
     const stopZone = selectedStop?.timeZoneId ?? undefined
     return <>
      <Field htmlFor="program-stop" label="1. Lần ghé cảng *">
       <select id="program-stop" name="stop" value={selectedStopId} onChange={e=>setSelectedStopId(e.target.value)} required>
        <option value="">Chọn lần ghé</option>
        {data.options.stops.map(s=><option key={s.id} value={s.id}>Lần {s.sequence} · {s.name}</option>)}
       </select>
      </Field>
      {selectedStop && (selectedStop.arrivalTime || selectedStop.departureTime || selectedStop.allAboardTime) && (
       <div className={styles.activityFull}>
        <Notice tone="info" title={`Khung giờ ghé cảng · ${selectedStop.name}`}>
         <p>
          {selectedStop.arrivalTime ? `Cập cảng: ${journeyTime(selectedStop.arrivalTime, stopZone)}` : ''}{' '}
          {selectedStop.departureTime ? `· Rời cảng: ${journeyTime(selectedStop.departureTime, stopZone)}` : ''}{' '}
          {selectedStop.allAboardTime ? `· Hạn tập trung trở lại tàu: ${journeyTime(selectedStop.allAboardTime, stopZone)}` : ''}
         </p>
        </Notice>
       </div>
      )}
      <Field htmlFor="program-name" label="2. Tên tour trên bờ *"><input id="program-name" name="name" maxLength={250} required/></Field>
      <Field htmlFor="program-destination" label="Điểm tham quan trong lần ghé *" hint={selectedStopId&&!(data.options.destinations??[]).some(d=>d.cruiseStopId===selectedStopId)?'Lần ghé chưa có điểm tham quan. Quản lý lịch trình cần bổ sung điểm đến trước khi tạo tour.':'Chỉ chọn điểm tham quan đã có trong kế hoạch của lần ghé cảng.'}>
       <select key={selectedStopId} id="program-destination" name="destination" required disabled={!selectedStopId}><option value="">Chọn điểm tham quan</option>{(data.options.destinations??[]).filter(d=>d.cruiseStopId===selectedStopId).map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select>
      </Field>
      <Field htmlFor="program-supplier" label="3. Nhà cung cấp *"><select id="program-supplier" name="supplier" required><option value="">Chọn nhà cung cấp</option>{data.options.suppliers.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
      <Field htmlFor="program-location" label="4. Điểm tập trung *"><input id="program-location" name="location" maxLength={250} required/></Field>
      <ActivityTimeFields
        key={`excursions:${selectedStopId}:${stopZone??'ship'}`}
        departure={selectedStop?.arrivalTime??departure}
        arrival={selectedStop?.departureTime??arrival}
        title="5. Thời gian bắt đầu và trở về"
        timezoneNote={selectedStopId ? `Giờ địa phương cảng (${stopZone ?? 'UTC+7'})` : 'Giờ địa phương cảng'}
        timeZone={stopZone}
      />
      {selectedStop&&<p>Trở lại tàu trước {journeyTime(selectedStop.allAboardTime??selectedStop.departureTime??arrival,stopZone??undefined)}.{selectedStop.disembarkationStartTime?` Tour phải kết thúc trước hoặc đúng giờ trả khách: ${journeyTime(selectedStop.disembarkationStartTime,stopZone??undefined)}.`:''}</p>}
      <Field htmlFor="program-minimum" label="Số khách tối thiểu *"><input id="program-minimum" name="minimumParticipants" type="number" min={1} max={2147483647} step={1} defaultValue={1} required/></Field>
      <Field htmlFor="program-capacity" label="6. Sức chứa tối đa *"><input id="program-capacity" name="capacity" type="number" min={1} max={2147483647} step={1} required/></Field>
      <Field htmlFor="program-required-staff" label="Số nhân viên cần thiết *" hint="Quản lý nhân sự sẽ phân công đủ số nhân viên này phụ trách tour.">
        <input id="program-required-staff" name="requiredStaffCount" type="number" min={1} max={2147483647} step={1} defaultValue={1} required/>
      </Field>
      <Field htmlFor="program-excursion-price" label="Giá tour / khách *" hint="Nhập 0 nếu tour miễn phí."><input id="program-excursion-price" name="price" type="number" min={0} step="0.0001" defaultValue={0} required/></Field>
      <Field htmlFor="program-excursion-currency" label="Tiền tệ *"><select id="program-excursion-currency" name="currencyCode" defaultValue="VND"><option value="VND">VND</option><option value="USD">USD</option></select></Field>
     </>
    })()}
    </fieldset></form>
    {error&&<Notice title="Chưa lưu được nội dung" tone="error">{error}</Notice>}
    {uncertain&&<Notice title="Hệ thống chưa xác nhận được kết quả" tone="warning"><p>Đối chiếu bản đã lưu từ máy chủ trước khi gửi tiếp để tránh tạo trùng.</p><Button tone="secondary" size="compact" autoWidth disabled={busy} onClick={kind==='excursions'?()=>void reconcileExcursion():()=>{setCreating(false);setUncertain(false);setError('');setEpoch(n=>n+1);query.retry()}}>Kiểm tra lại dữ liệu từ máy chủ</Button></Notice>}
   </Modal>}
   {data.plan.unifiedPackageReview && kind === 'serving-windows' && !programWork && (
     <PackageCoverageWorkspace
       cruiseId={cruiseId}
       canSupplement={editable}
       refreshKey={String(epoch)}
       onChanged={() => { setEpoch(n => n + 1); onChanged() }}
     />
   )}
  </>}
   {programWork && asmActive && locationsOpen && <div hidden={kind !== 'serving-windows'}><ServiceLocationRequests cruiseId={cruiseId} focusService={locationService} onChanged={() => { setEpoch(n => n + 1); onChanged() }} /></div>}
   {supplyTarget && asmActive && (() => {
     const targetActivity = supplyTarget.kind === 'ACTIVITY' ? activities.find(a => a.id === supplyTarget.id) : undefined
     const confirmed = supplyTarget.kind === 'ACTIVITY' ? confirmedInternalGuidance[supplyTarget.id] : undefined
     const pKey = supplyTarget.kind === 'ACTIVITY' ? pendingInternalKey(supplyTarget.id) : ''
     const pendingInternal = pKey ? (pendingInternalGuidanceByKey[pKey] ?? null) : null
     const targetRows = supplyQuery.data && !supplyQuery.stale ? selectionsFor(supplyQuery.data, supplyTarget) : null
     return <AsmSupplySelection cruiseId={cruiseId} target={supplyTarget}
      rows={targetRows} supplierNames={supplierNames} canEdit={canEditSupply(supplyTarget)} revision={planQuery.data?.windows?.expectedRevision}
      pendingInternalGuidance={pendingInternal}
      onPendingInternalGuidanceChange={next => {
        if (!pKey) return
        setPendingInternalGuidanceByKey(prev => {
          if (!next) {
            const copy = { ...prev }
            delete copy[pKey]
            return copy
          }
          return { ...prev, [pKey]: next }
        })
      }}
      activityContext={targetActivity ? {
        sourceActivityId: targetActivity.sourceActivityId,
        responsibleUserId: targetActivity.responsibleUserId ?? confirmed?.responsibleUserId,
        internalGuidanceSource: targetActivity.internalGuidanceSource,
        internalGuidanceAllowed: targetActivity.internalGuidanceAllowed,
        classification: activityClassificationFor(targetActivity.id, targetRows ?? []),
      } : undefined}
      onInternalGuidanceSaved={result => setConfirmedInternalGuidance(prev => ({ ...prev, [result.activityId]: result }))}
      onClose={()=>setSupplyTarget(null)} onChanged={()=>{supplyQuery.retry();activitiesQuery.retry();planQuery.retry();onChanged()}} />
   })()}
   {servicePriceTarget && asmActive && <ServiceSalePriceEditor key={`${cruiseId}:${servicePriceTarget.occurrence.id}`} cruiseId={cruiseId} occurrence={servicePriceTarget.occurrence}
    revision={servicePriceTarget.revision}
    blockedReason={servicePriceBlocker(servicePriceTarget.occurrence)}
    writeStatus={servicePriceWrites[servicePriceTarget.occurrence.id]}
    onWriteStatus={status=>setServicePriceWrites(previous=>({...previous,[servicePriceTarget.occurrence.id]:status}))}
    onClose={()=>setServicePriceTarget(null)} onRefresh={retryAll}/>}
   {programWork && asmActive && <PackageProgramWorkspace cruiseId={cruiseId} departure={departure} arrival={arrival}
    focusResource={resourceId&&(resourceKind==='ACTIVITY'||resourceKind==='SERVICE')?{id:resourceId,kind:resourceKind}:undefined} open={programCheckOpen} onClose={() => setProgramCheckOpen(false)} onUpdated={() => { setEpoch(n => n + 1); onChanged() }} />}
  {!creating&&!areaEditing&&error&&<Notice title="Không thể hoàn tất thao tác" tone="error">{error}</Notice>}{!creating&&!areaEditing&&uncertain&&<Notice title="Hệ thống chưa xác nhận được kết quả" tone="warning"><p>Hệ thống đang đối chiếu dữ liệu mới nhất từ máy chủ trước khi cho phép thao tác tiếp.</p><Button tone="secondary" size="compact" autoWidth disabled={busy} onClick={()=>{if(pendingExcursion.current){void reconcileExcursion();return}setUncertain(false);setError('');setEpoch(n=>n+1);query.retry()}}>Kiểm tra lại dữ liệu từ máy chủ</Button></Notice>}
 </Panel>
}

function PackageContents({cruiseId,packageId}:{cruiseId:string;packageId:string}){
 const [open,setOpen]=useState(false)
 const query=useReadQuery(`ops-package-contents:${cruiseId}:${packageId}:${open}`,useCallback(signal=>open?packageComponents(cruiseId,packageId,signal):Promise.resolve(null),[open,cruiseId,packageId]))
 const labels={services:businessCopy('program.package.kind.services'),activities:businessCopy('program.onboardActivity'),excursions:businessCopy('program.SHORE_EXCURSION')}
 return <details onToggle={event=>setOpen(event.currentTarget.open)}><summary>Xem quyền lợi trong gói</summary>
  {query.loading&&<Loading label="Đang tải quyền lợi trong gói…"/>}
  {query.error&&<Notice title="Chưa tải được quyền lợi trong gói" tone="error"><Button tone="secondary" onClick={query.retry}>Tải lại</Button></Notice>}
  {query.data&&<>{query.data.length?<ul>{query.data.map(c=><li key={c.kind+':'+c.referenceId}>{c.name} · {labels[c.kind]} · {businessCopy(c.benefitType==='INCLUDED'?'program.package.benefit.INCLUDED':'program.package.benefit.OPTIONAL')}</li>)}</ul>:<p>Chưa cấu hình quyền lợi trong gói.</p>}</>}
 </details>
}
