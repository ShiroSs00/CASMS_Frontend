import {mutationOutcomeUnknown} from '@/shared/lib/mutation-outcome'
import {cruiseStaffApi} from '../api/cruise-staff-api'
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
import {Badge,Button,ButtonLink,Field,Loading,Notice,Panel,Tabs,Modal} from '@/shared/ui'
import {programInstant} from '../model/program-time'
import {buildProgramAgenda,collectProgramItemIssues,formatSessionCapacity,formatSessionPrice,formatSessionStaff,resolveProgramFilterView} from '../model/program-agenda'
import {groupExcursionsByPort,paginateCollection,summarizeSelectionScope,togglePageSelection} from '@/shared/lib/program-workspace'
import {effectiveActivityAreas,programModelBlocker,programServiceLabel} from '../model/program-options'
import {mainflowApi,type ProgramIssue} from '../api/mainflow-api'
import {decodeActivities,type ScopedActivity} from '../api/scoped-activity'
import {CruiseActivityEditor} from './CruiseActivityEditor'
import {ActivityAreaField,ActivityTimeFields,type CruiseTimeRange,type CruiseVenueOptions} from './CruiseActivityFields'
import {CruisePackageEditor} from './CruisePackageEditor'
import {decodeCommercialExcursions,type ExcursionCommercial} from '../api/scoped-excursion'
import {CruiseExcursionCommercialEditor} from './CruiseExcursionCommercialEditor'
import {ScopedProgramEditor,type EditableProgram} from './ScopedProgramEditor'
import styles from './ManagerWorkspace.module.css'
type Kind='activities'|'excursions'|'packages'|'serving-windows'
type Choice={id:string;name:string;sequence?:number;scheduled?:boolean;timeZoneId?:string|null;defaultRequiredStaff?:number}
type Program={id:string;cruiseId?:string;sourceActivityId?:string|null;responsibleUserId?:string|null;name:string;ownerCruiseId?:string|null;price?:number|null;currency?:string|null;currencyCode?:string|null;capacity?:number|null;requiredStaffCount?:number|null;location?:string|null;startsAt?:string;endsAt?:string;cruiseStopId?:string|null}
type Options=CruiseVenueOptions&{services:(Choice&{configuredOnShip?:boolean})[];suppliers:Choice[];stops:Choice[]}
const titles:Record<Kind,string>={activities:businessCopy('program.onboardActivity'),excursions:businessCopy('program.SHORE_EXCURSION'),packages:businessCopy('program.TOUR_PACKAGE'),'serving-windows':businessCopy('program.SERVING_WINDOW')}
type ProgramContext = {planStatus:string;unifiedPackageReview?:boolean;mayConfigure?:boolean;completionIssues?:{code:string;kind:string;id:string;message:string}[];programIssues?:ProgramIssue[];windows:{expectedRevision:number}}
type CruiseProgramsProps = CruiseTimeRange & {
  cruiseId: string
  itineraryMode?: 'FIXED' | 'CUSTOM'
  onChanged: () => void
  programWork?: boolean
  initialKind?: Kind
  autoOpenCreate?: boolean
  embedded?: boolean
}

export function CruisePrograms(props: CruiseProgramsProps) {
  const access = useSessionAccess()
  return <CruiseProgramsInner key={`${props.cruiseId}:${access.userId ?? 'anon'}`} {...props} />
}

function CruiseProgramsInner({cruiseId,departure,arrival,itineraryMode,onChanged,programWork=false,initialKind,autoOpenCreate=false,embedded=false}:CruiseProgramsProps){
 const access=useSessionAccess(),crm=access.roles.includes('CRUISE_MANAGER')&&access.has('CRUISE_UPDATE_DRAFT'),ops=access.roles.includes('OPERATIONS_MANAGER')&&access.has('CRUISE_READ'),asm=access.roles.includes('ACTIVITY_SERVICE_MANAGER')&&access.has('TOUR_PACKAGE_MANAGE'),allowed=crm||ops||(programWork&&asm),root=`/cruise-plans/${cruiseId}`
 const readPlan=useCallback((signal?:AbortSignal):Promise<ProgramContext> =>
  programWork?apiRequest(`/cruise-work/${cruiseId}/program-context`,{signal}):mainflowApi.get(cruiseId,signal),
  [programWork,cruiseId])
 const [epoch,setEpoch]=useState(0),[manualKind,setKind]=useState<Kind|null>(initialKind??null),[editing,setEditing]=useState<{activity:ScopedActivity;revision:number}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[uncertain,setUncertain]=useState(false),lock=useRef(false)
 const autoOpened=useRef(false)
 const [repairing,setRepairing]=useState<string|null>(null),[repairSuccess,setRepairSuccess]=useState(false)
 const [areaEditing,setAreaEditing]=useState<ScopedActivity|null>(null)
 const [selectedArea,setSelectedArea]=useState('')
 const [creating,setCreating]=useState(false),[search,setSearch]=useState(''),[onlyIssues,setOnlyIssues]=useState(false)
 const [page,setPage]=useState(1),[pageSize,setPageSize]=useState(10),[groupByPort,setGroupByPort]=useState(true)
 const [selectedIds,setSelectedIds]=useState<Set<string>>(()=>new Set())
 const [sourceId,setSourceId]=useState('')
 const canReadStaff=allowed&&access.canDo('CRUISE_STAFF_READ')
 const staff=useReadQuery(`program-staff:${access.userId}:${cruiseId}:${canReadStaff}`,useCallback(
  signal=>canReadStaff?cruiseStaffApi.list(cruiseId,signal):Promise.resolve([]),[canReadStaff,cruiseId]))
 const [coordinator,setCoordinator]=useState<{kind:'activities'|'serving-windows';row:Program;revision:number}|null>(null)
 const [responsibleUserId,setResponsibleUserId]=useState('')
 const staffOptions=Array.from(new Map((staff.data??[]).filter(row=>row.status==='ACTIVE').map(row=>[row.userId,row] as const)).values())

 const [editingPackage,setEditingPackage]=useState<string|null>(null)
 const [editingExcursion,setEditingExcursion]=useState<{entry:ExcursionCommercial;revision:number}|null>(null)
 const [editingProgram,setEditingProgram]=useState<{kind:'excursions'|'serving-windows';entry:EditableProgram}|null>(null)
 const [selectedStopId,setSelectedStopId]=useState('')
 const [selectedServiceId,setSelectedServiceId]=useState('')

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
  signal=>allowed?apiRequest<{id:string;serviceId:string;serviceName:string;startsAt:string;endsAt:string;requiredStaffCount:number}[]>(root+'/operational-windows',{signal}):Promise.resolve(null),[allowed,root]))

 const retryAll = () => {
  planQuery.retry(); optionsQuery.retry(); activitiesQuery.retry()
  excursionsQuery.retry(); packagesQuery.retry(); servingWindowsQuery.retry(); operationalWindowsQuery.retry()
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
      activities: activities.map(a => ({ ...a, currency: a.currencyCode })),
      excursions,
      packages,
      'serving-windows': servingWindows,
     },
    }
  : null
 const kind:Kind = (manualKind==='serving-windows'?'activities':manualKind) ?? (data ? ((['activities','excursions'] as Kind[]).find(k=>data.programs[k].length>0) ?? 'activities') : 'activities')
 const activeGroupQuery = kind === 'activities' ? activitiesQuery : kind === 'excursions' ? excursionsQuery : kind === 'packages' ? packagesQuery : servingWindowsQuery
 const choosingActivity=programWork&&creating&&kind==='activities'
 const catalog=useReadQuery(`program-activity-catalog:${access.userId}:${choosingActivity}`,useCallback(
  signal=>choosingActivity?readActivityCatalog(signal):Promise.resolve([]),[choosingActivity]))
 const source=catalog.data?.find(item=>item.id===sourceId)
 const editable=Boolean(programWork&&asm&&data?.plan.mayConfigure&&['DRAFT','WITHDRAWN','REVISION_REQUESTED'].includes(data.plan.planStatus)&&!query.loading&&!query.refreshing&&!query.error&&!activeGroupQuery.error),fixed=itineraryMode!=='CUSTOM'&&['activities','excursions'].includes(kind)
 const fixedActivity=itineraryMode==='FIXED'&&kind==='activities'
 const isPackageKind:boolean=kind==='packages'
 const canCreate=Boolean(editable&&!isPackageKind&&(!fixed||fixedActivity&&Boolean(data?.options.ship.id)))
 const hasData = Boolean(data)
 useEffect(()=>{
  if(!autoOpenCreate||autoOpened.current||!hasData||!canCreate)return
  autoOpened.current=true
  setError('')
  setSourceId('')
  setSelectedStopId('')
  setCreating(true)
 },[autoOpenCreate,hasData,canCreate])
 async function saveCoordinator(event:FormEvent){
  event.preventDefault()
  if(!editable||!coordinator||lock.current||uncertain||!canReadStaff||!staff.data||staff.error||staff.loading)return
  if(responsibleUserId&&!staffOptions.some(row=>row.userId===responsibleUserId))return
  const userId=responsibleUserId||null
  lock.current=true;setBusy(true);setError('')
  let written=false
  try{
   await apiRequest<null>(`${root}/${coordinator.kind}/${coordinator.row.id}/responsible-user`,
    {method:'PUT',ifMatch:coordinator.revision,body:{userId}})
   written=true
   const [rows,plan]=await Promise.all([apiRequest<Program[]>(root+'/'+coordinator.kind),readPlan()])
   const updated=rows.find(row=>row.id===coordinator.row.id)
   if(!updated||(updated.responsibleUserId??null)!==userId||plan.windows.expectedRevision<=coordinator.revision)throw new ApiError('Chưa đối chiếu được người phụ trách đã lưu.',502)
   setCoordinator(null);setEpoch(n=>n+1);onChanged()
  }catch(reason){
   setError(businessErrorMessage(reason instanceof ApiError?reason.code:undefined,reason instanceof Error?reason.message:''))
   if(written||mutationOutcomeUnknown(reason)){setUncertain(true);query.retry()}
   if(reason instanceof ApiError&&(reason.status===403||reason.code==='STALE_REVISION'||reason.code==='PLAN_FROZEN')){setCoordinator(null);query.retry()}
  }finally{lock.current=false;setBusy(false)}
 }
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
  const f=new FormData(e.currentTarget),text=(key:string)=>String(f.get(key)??'').trim(),shore=kind==='excursions'||kind==='serving-windows'&&Boolean(text('stop')),portZone=data.options.stops.find(s=>s.id===text('stop'))?.timeZoneId
  if(kind==='serving-windows'&&!text('service')){setError('Vui lòng chọn dịch vụ cho khung giờ phục vụ.');return}
  if(kind==='excursions'&&!text('stop')){setError('Vui lòng chọn lần ghé cảng cho tour tham quan.');return}
  if(kind==='excursions'&&!text('supplier')){setError('Vui lòng chọn nhà cung cấp cho tour tham quan.');return}
  if(kind!=='serving-windows'&&!(kind==='activities'&&(sourceId||fixedActivity))&&!text('name')){setError('Vui lòng nhập tên nội dung.');return}
  if((kind==='excursions'||kind==='serving-windows')&&!text('location')){setError(kind==='excursions'?'Vui lòng nhập điểm tập trung.':'Vui lòng nhập địa điểm phục vụ.');return}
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
  else if(kind==='excursions')body={cruiseStopId:text('stop'),supplierId:text('supplier'),excursionName:text('name'),meetingPoint:text('location'),startTime:instant('start'),plannedReturnTime:instant('end'),maximumCapacity:Number(text('capacity')),requiredStaffCount:requiredStaffCount??1,price:null,currencyCode:'VND'}
  else if(kind==='packages')body={name:text('name'),description:text('description'),type:text('type'),price:Number(text('price')),currency:'VND'}
  else body={serviceId:text('service'),cruiseStopId:text('stop')||null,supplierId:text('supplier')||null,startsAt:instant('start'),endsAt:instant('end'),location:text('location'),capacity:Number(text('capacity')),requiredStaffCount:requiredStaffCount??1}
  lock.current=true;setBusy(true);setError('')
  let written=false
  try{
   const saved=await apiRequest<{id?:string;shoreExcursionId?:string}>(root+'/'+kind+(fromCatalog?'/from-catalog':''),{method:'POST',ifMatch:data.plan.windows.expectedRevision,query:area?{areaId:area.id}:undefined,body})
   written=true
   const rows=await apiRequest<Program[]>(root+'/'+kind),id=saved.id??saved.shoreExcursionId
   const actual=rows.find(row=>row.id===id)
   if(!id||!actual)throw new ApiError('',502)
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
   if(reason instanceof ApiError&&(reason.status===403||reason.code==='PLAN_FROZEN'||reason.code==='STALE_REVISION')){setCreating(false);query.retry()}
  }finally{lock.current=false;setBusy(false)}
 }
 if(!allowed)return null
 return <Panel className={styles.programPanel} title={embedded&&!programWork&&!ops?undefined:ops?'Chương trình và dịch vụ đã cấu hình':programWork?businessCopy('program.configuration'):'Chương trình của chuyến'}>
  {data?.plan.completionIssues && data.plan.completionIssues.length > 0 && <Notice title="Cần bổ sung trước khi hoàn tất chương trình" tone="warning">
    <ul>{data.plan.completionIssues.map((issue,index)=><li key={`${issue.code}:${issue.id}:${index}`}>{businessErrorMessage(issue.code,issue.message)}</li>)}</ul>
    {data.plan.completionIssues.some(issue=>issue.kind==='SERVICE_WINDOW')&&<Button tone="secondary" autoWidth onClick={()=>{setKind('serving-windows');setSearch('')}}>Xem khung giờ phục vụ</Button>}
  </Notice>}
  {repairSuccess&&<Notice title="Đã sửa giờ hoạt động" tone="success">Giờ hợp lệ đã được khóa lại theo lịch trình cố định.</Notice>}
  {query.loading&&<Loading label="Đang tải chương trình của chuyến khởi hành…"/>}{query.error&&<Notice title={query.error instanceof ApiError&&query.error.status===403?'Bạn chưa có quyền xử lý chương trình của chuyến này.':'Chưa tải được chương trình'} tone="error"><p>{query.error instanceof ApiError&&query.error.status===403?'Bạn chưa có quyền xem hoặc cấu hình chương trình của chuyến khởi hành này.':query.error.message}</p><Button onClick={query.retry}>Tải lại dữ liệu</Button></Notice>}
  {data&&<>
   {programWork&&!data.plan.mayConfigure&&<Notice title="Chương trình chỉ cho phép xem">{!['DRAFT','WITHDRAWN','REVISION_REQUESTED'].includes(data.plan.planStatus)?'Hồ sơ chuyến hiện không cho phép chỉnh sửa chương trình.':'Công việc đang được một Quản lý dịch vụ khác xử lý hoặc đã bàn giao chờ bộ phận tiếp theo. Nếu cần bổ sung sau khi bàn giao, hãy yêu cầu Quản lý lịch trình hoặc Quản lý tàu mở lại.'}</Notice>}
   {editable&&kind==='activities'&&(creating||Boolean(editing))&&programModelBlocker(data.options)&&<Notice title="Chưa thể chọn khu vực hoạt động" tone="warning">
    {programModelBlocker(data.options)}
   </Notice>}
   <Tabs id="cruise-program" label={businessCopy('program.field.content')} value={kind}
     items={(Object.keys(titles) as Kind[]).filter(k=>k!=='serving-windows'&&(!data.plan.unifiedPackageReview||k!=='packages')).map(k=>({key:k,label:`${titles[k]} (${data.programs[k].length})`,disabled:busy||Boolean(editing)||Boolean(editingPackage)||Boolean(editingExcursion)}))}
     onChange={next=>{setKind(next);setSearch('');setOnlyIssues(false);setError('')}} />
   <section id={`cruise-program-panel-${kind}`} role="tabpanel" aria-labelledby={`cruise-program-tab-${kind}`}>
   {(()=>{
    const allItems:Program[]=data.programs[kind] as Program[]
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
     {activeGroupQuery.loading && <Loading label={`Đang tải ${titles[kind].toLocaleLowerCase('vi')}…`} />}
     {activeGroupQuery.error && (
      <Notice tone="error" title={`Chưa tải được ${titles[kind].toLocaleLowerCase('vi')}`}>
       <p>{activeGroupQuery.error.message}</p>
       <Button tone="secondary" size="compact" autoWidth onClick={activeGroupQuery.retry}>Thử lại</Button>
      </Notice>
     )}
     {kind==='serving-windows'&&operationalWindowsQuery.error&&(
      <Notice tone="error" title="Chưa tải được khung giờ vận hành">
       <p>{operationalWindowsQuery.error.message}</p>
       <Button tone="secondary" size="compact" autoWidth onClick={operationalWindowsQuery.retry}>Thử lại</Button>
      </Notice>
     )}
     {kind==='serving-windows'&&!operationalWindowsQuery.error&&!operationalWindowsQuery.loading&&data.operationalWindows.length>0&&(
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
       {canCreate&&!editing&&!editingPackage&&!editingExcursion&&!editingProgram&&<Button size="compact" autoWidth disabled={busy||uncertain||kind==='serving-windows'&&(!data.options.ship.id||!data.options.services.some(s=>s.scheduled))} onClick={()=>{setError('');setSourceId('');setSelectedStopId('');setSelectedServiceId('');setCreating(true)}}>+ Thêm {titles[kind].toLocaleLowerCase('vi')}</Button>}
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
         return <li key={p.id} className={`${styles.agendaRow} ${itemIssues.hasIssue?styles.agendaRowIssue:''}`}>
          <div className={styles.agendaTimeCol}>
           <input type="checkbox" aria-label={`Chọn tour ${p.name}`} checked={selectedIds.has(p.id)} onChange={e=>setSelectedIds(prev=>togglePageSelection(prev,[p.id],e.target.checked))}/>
           <span className={styles.agendaTimeRange}>{startLabel} – {endLabel}</span>
           <span className={styles.agendaTimeZone}>{portGroup.timeZoneId??'Giờ địa phương'}</span>
          </div>
          <div className={styles.agendaMainCol}>
           <div className={styles.agendaTitleRow}>
            <h3>{p.name}</h3>
            {itemIssues.badges.map(badge=><Badge key={badge.code} tone="error" label={badge.label}/>)}
           </div>
           {excursion?.location&&<p className={styles.agendaSubline}>Tập trung: {excursion.location}</p>}
          </div>
          <div className={styles.agendaMetricCol}>
           <span><strong>{formatSessionCapacity(p.capacity)}</strong> · {formatSessionStaff(p.requiredStaffCount)}</span>
           <span>{formatSessionPrice(p.price,p.currency)}</span>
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
        <ul className={styles.agendaRows}>{group.rows.map(({item:p,timeText,tzLabel})=>{
         const itemIssues=issuesForItem(p)
         const activity=kind==='activities'?data.activities.find(a=>a.id===p.id):null
         const invalidArea=activity&&itemIssues.codes.has('ACTIVITY_AREA_REQUIRED')
         const invalidTime=activity&&itemIssues.codes.has('ACTIVITY_OUTSIDE_CRUISE')
         const servingWindow=kind==='serving-windows'?p:null
         const excursion=kind==='excursions'?data.excursions.find(e=>e.id===p.id):null
         const excursionStop=excursion?.cruiseStopId?data.options.stops.find(stop=>stop.id===excursion.cruiseStopId):null
         const areaName=activity?(invalidArea?'Chưa có khu vực hợp lệ':data.options.activityAreas?.find(area=>area.id===activity.areaId)?.name??'Đã chọn khu vực'):null
         const coordinatorName=(activity||servingWindow)?(p.responsibleUserId?(staff.data?.find(row=>row.userId===p.responsibleUserId)?.username??'Đã phân công'):'Chưa phân công'):null
         return <li key={p.id} className={`${styles.agendaRow} ${itemIssues.hasIssue?styles.agendaRowIssue:''}`}>
          <div className={styles.agendaTimeCol}>
           <span className={styles.agendaTimeRange}>{timeText}</span>
           <span className={styles.agendaTimeZone}>{tzLabel}</span>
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
           {coordinatorName&&<p className={styles.agendaSubline}>Phụ trách: {coordinatorName}</p>}
          </div>
          <div className={styles.agendaMetricCol}>
           <span><strong>{formatSessionCapacity(p.capacity)}</strong> · {formatSessionStaff(p.requiredStaffCount)}</span>
           {(kind==='activities'||kind==='excursions')&&<span>{formatSessionPrice(p.price,p.currency)}</span>}
          </div>
          {(editable||activity&&access.canDo('ACTIVITY_READ'))&&<div className={styles.agendaActionsCol}>
           {activity&&access.canDo('ACTIVITY_READ')&&(
            <ButtonLink
             size="compact"
             tone="secondary"
             autoWidth
             to={programWork
              ? `/admin/activities/${p.id}?cruiseId=${encodeURIComponent(cruiseId)}&returnTo=${encodeURIComponent(`/admin/cruises/${cruiseId}?work=program&asmTab=program`)}`
              : `/admin/activities/${p.id}?cruiseId=${encodeURIComponent(cruiseId)}&returnTo=${encodeURIComponent(`/admin/cruises/${cruiseId}?section=program`)}`}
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
           {(activity||servingWindow)&&canReadStaff&&<Button size="compact" tone="secondary" autoWidth disabled={busy||uncertain} onClick={()=>{
            setError('');setResponsibleUserId(p.responsibleUserId??'');setCoordinator({kind:activity?'activities':'serving-windows',row:p,revision:data.plan.windows.expectedRevision})
           }}>Phụ trách</Button>}
           {activity&&!editing&&<Button size="compact" tone="secondary" autoWidth aria-label={'Chỉnh sửa hoạt động: '+p.name} disabled={busy||uncertain} onClick={()=>setEditing({activity,revision:data.plan.windows.expectedRevision})}>Sửa</Button>}
           {kind==='excursions'&&!editingExcursion&&<Button size="compact" tone="secondary" autoWidth aria-label={'Cập nhật số chỗ và giá: '+p.name} disabled={busy||uncertain} onClick={()=>{const entry=data.excursions.find(e=>e.id===p.id);if(entry)setEditingExcursion({entry,revision:data.plan.windows.expectedRevision})}}>Số chỗ và giá</Button>}
           {!editingProgram&&(kind==='serving-windows'||kind==='excursions'&&itineraryMode==='CUSTOM')&&<Button size="compact" tone="secondary" autoWidth aria-label={'Chỉnh sửa lịch: '+p.name} disabled={busy||uncertain} onClick={()=>setEditingProgram({kind,entry:p})}>Sửa lịch</Button>}
           </>}
          </div>}
         </li>
        })}</ul>
       </section>
      ))}</div>
     )}
     {!activeGroupQuery.loading&&!activeGroupQuery.error&&!allItems.length&&(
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
   {editing&&editable&&<CruiseActivityEditor key={editing.activity.id} activity={editing.activity} revision={editing.revision} fixed={itineraryMode!=='CUSTOM'} departure={departure} arrival={arrival} onClose={()=>setEditing(null)} onSaved={()=>{setEditing(null);setEpoch(n=>n+1);onChanged()}}/>}

   {editingPackage&&<CruisePackageEditor cruiseId={cruiseId} packageId={editingPackage} onClose={()=>setEditingPackage(null)} onSaved={()=>{setEditingPackage(null);setEpoch(n=>n+1);onChanged()}}/>}

   {editingExcursion&&editable&&<CruiseExcursionCommercialEditor key={editingExcursion.entry.id} cruiseId={cruiseId} entry={editingExcursion.entry} revision={editingExcursion.revision} onClose={()=>setEditingExcursion(null)} onSaved={()=>{setEditingExcursion(null);setEpoch(n=>n+1);onChanged()}}/>}

   {editingProgram&&editable&&<ScopedProgramEditor cruiseId={cruiseId} kind={editingProgram.kind} entry={editingProgram.entry} options={data.options} revision={data.plan.windows.expectedRevision} departure={departure} arrival={arrival} onClose={()=>setEditingProgram(null)} onSaved={()=>{setEditingProgram(null);setEpoch(n=>n+1);onChanged()}}/>}
   {kind==='packages'&&editable&&crm&&<div className={styles.disclosureBody}><DeparturePackageManager cruiseId={cruiseId} onChanged={()=>{setEpoch(n=>n+1);onChanged()}}/></div>}
   {crm&&fixed&&(!fixedActivity||!data.options.ship.id)&&<Notice title={businessCopy('cruise.itinerary.FIXED')}>{fixedActivity?'Phân công tàu trước khi thêm hoạt động.':businessErrorMessage('FIXED_ITINERARY_READ_ONLY','')}</Notice>}
   {kind==='serving-windows'&&(!data.options.ship.id||!data.options.services.some(s=>s.scheduled))&&<Notice title={data.options.ship.id?'Chưa có dịch vụ cần đặt lịch':'Chưa phân công tàu'}>{data.options.ship.id?'Danh sách chưa có dịch vụ đang hoạt động cần đặt lịch. Quản lý dịch vụ cần kiểm tra cấu hình dịch vụ trước khi thêm lịch phục vụ.':'Quản lý lịch trình cần phân công tàu cho chuyến trước khi thêm lịch phục vụ.'}</Notice>}
   {coordinator&&editable&&<Modal title="Người phụ trách" busy={busy} onClose={()=>setCoordinator(null)} footer={
    <Button type="submit" form="program-coordinator" disabled={busy||uncertain||staff.loading||Boolean(staff.error)||!staff.data}>Lưu người phụ trách</Button>}>
    <p>{coordinator.row.name}</p>
    {staff.error&&<Notice title="Chưa tải được nhân sự" tone="error">{staff.error.message}<Button onClick={staff.retry}>Tải lại</Button></Notice>}
    <form id="program-coordinator" onSubmit={saveCoordinator}>
      <Field htmlFor="program-responsible-user" label="Nhân viên đang được phân công cho chuyến">
        <select id="program-responsible-user" value={responsibleUserId} disabled={busy||uncertain||staff.loading||Boolean(staff.error)} onChange={e=>setResponsibleUserId(e.target.value)}>
          <option value="">Không phân công</option>
          {responsibleUserId&&!staffOptions.some(row=>row.userId===responsibleUserId)&&<option value={responsibleUserId} disabled>Người đã gán không có trong danh sách hiện tại</option>}
          {staffOptions.map(row=><option key={row.userId} value={row.userId}>{row.username}</option>)}
        </select>
      </Field>
    </form>
    {error&&<Notice title="Chưa lưu được người phụ trách" tone="error">{error}</Notice>}
   </Modal>}
   {creating&&canCreate&&<Modal wide quiet={kind==='activities'} variant="drawer" busy={busy} title={'Thêm '+titles[kind].toLocaleLowerCase('vi')} onClose={()=>{setSelectedStopId('');setCreating(false)}} footer={<><Button tone="secondary" disabled={busy} data-overlay-dismiss onClick={()=>{setSelectedStopId('');setCreating(false)}}>Hủy</Button><Button type="submit" form="cruise-program-create" disabled={busy||uncertain||fixedActivity&&!source}>{busy?'Đang lưu…':kind==='activities'?'Thêm hoạt động':businessCopy('program.action.saveDraft')}</Button></>}>
   <form id="cruise-program-create" className={styles.modalForm} key={kind} noValidate onSubmit={create}><fieldset disabled={busy||uncertain}>
    {kind==='activities'&&<div className={styles.activityFull}>
    <Field htmlFor="program-activity-source" label={fixedActivity?'Hoạt động mẫu *':'Hoạt động mẫu'} hint={!fixedActivity?'Có thể chọn mẫu hoặc nhập hoạt động riêng.':undefined}>
      <select id="program-activity-source" value={sourceId} required={fixedActivity} onChange={e=>setSourceId(e.target.value)} disabled={catalog.loading||Boolean(catalog.error)}>
        <option value="">{fixedActivity?"Chọn hoạt động từ Kho mẫu":"Tự nhập hoạt động riêng cho chuyến này"}</option>
        {catalog.data?.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </Field>
    {catalog.loading&&<p className={styles.activitySourcePrice} role="status">Đang tải kho hoạt động mẫu…</p>}
    {catalog.error&&<Button tone="secondary" autoWidth onClick={catalog.retry}>Tải lại kho mẫu</Button>}
    {source&&<p className={styles.activitySourcePrice}>Giá từ mẫu: <strong>{source.price == null ? 'Chưa thiết lập giá riêng' :
      new Intl.NumberFormat('vi-VN', {maximumFractionDigits:4}).format(source.price)+' '+(source.currencyCode??'VND')}</strong></p>}
    </div>}
    {kind!=='serving-windows'&&!(kind==='activities'&&(sourceId||fixedActivity))&&<Field htmlFor="program-name" label={businessCopy('program.field.name')}><input id="program-name" name="name" required/></Field>}
    {(kind==='activities'&&!sourceId&&!fixedActivity||kind==='packages')&&<Field htmlFor="program-description" label={businessCopy('program.field.description')}><textarea id="program-description" name="description"/></Field>}
    {kind==='activities'&&<>
      <div className={styles.activityFull}><ActivityAreaField options={data.options}/></div>
      <Field htmlFor="program-capacity" label="Sức chứa">
        <input id="program-capacity" name="capacity" type="number" min={1} max={2147483647} step={1}
          placeholder={source?.capacity!=null?`Mặc định ${source.capacity} người`:undefined} required={!sourceId||source?.capacity==null}/>
      </Field>
      <Field htmlFor="program-required-staff" label="Số nhân viên phục vụ cần *" hint="Quản lý nhân sự sẽ phân công đủ số nhân viên này cho ca hoạt động.">
        <input key={`act-staff:${sourceId}`} id="program-required-staff" name="requiredStaffCount" type="number" min={1} max={2147483647} step={1}
          defaultValue={source?.requiredStaffCount??1} required/>
      </Field>
    </>}
    {kind==='packages'&&<Field htmlFor="program-type" label={businessCopy('program.field.type')}><select id="program-type" name="type" required><option value="">Chọn loại gói</option><option value="BASIC">Cơ bản</option><option value="ADD_ON">Dịch vụ bổ sung</option></select></Field>}
    {kind==='serving-windows'&&<Field htmlFor="program-service" label={businessCopy('program.field.service')} hint="Dịch vụ đã gán trên boong vẫn cần Quản lý tàu kiểm tra khu vực và POS."><select id="program-service" name="service" value={selectedServiceId} onChange={e=>setSelectedServiceId(e.target.value)} required><option value="">Chọn dịch vụ</option>{data.options.services.filter(s=>s.scheduled).map(s=><option key={s.id} value={s.id}>{programServiceLabel(s)}</option>)}</select></Field>}
    {(kind==='excursions'||kind==='serving-windows')&&<>
     <Field htmlFor="program-stop" label={businessCopy('program.field.stop')}><select id="program-stop" name="stop" value={selectedStopId} onChange={e=>setSelectedStopId(e.target.value)} required={kind==='excursions'}><option value="">{kind==='excursions'?'Chọn lần ghé':'Trên tàu'}</option>{data.options.stops.map(s=><option key={s.id} value={s.id}>Lần {s.sequence} · {s.name}</option>)}</select></Field>
     <Field htmlFor="program-supplier" label={businessCopy('program.field.supplier')}><select id="program-supplier" name="supplier" required={kind==='excursions'}><option value="">Chọn nhà cung cấp</option>{data.options.suppliers.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
    </>}
    {kind!=='packages'&&<>
     {kind!=='activities'&&<Field htmlFor="program-location" label={businessCopy(kind==='excursions'?'program.field.meetingPoint':'program.field.location')}><input id="program-location" name="location" maxLength={250} required/></Field>}
     {kind==='activities'?<ActivityTimeFields departure={departure} arrival={arrival}/>:(()=>{
      const stopZone=selectedStopId?data.options.stops.find(s=>s.id===selectedStopId)?.timeZoneId:undefined
      return <ActivityTimeFields
        key={`${kind}:${stopZone??'ship'}`}
        departure={departure}
        arrival={arrival}
        title={kind==='excursions'?'Thời gian tour tham quan':'Thời gian khung phục vụ'}
        timezoneNote={selectedStopId?'Giờ địa phương cảng đã chọn':kind==='excursions'?'Giờ địa phương cảng':'Giờ tàu (Việt Nam)'}
        timeZone={stopZone??undefined}
      />
     })()}
     {kind!=='activities'&&<Field htmlFor="program-capacity" label={businessCopy('program.field.capacity')}><input id="program-capacity" name="capacity" type="number" min={1} max={2147483647} step={1} required/></Field>}
     {kind!=='activities'&&(()=>{
       const pickedService = kind === 'serving-windows' ? data.options.services.find(s => s.id === selectedServiceId) : undefined
       return (
         <Field
           htmlFor="program-required-staff"
           label="Số nhân viên phục vụ cần *"
           hint={kind === 'serving-windows'
             ? `Mặc định theo danh mục dịch vụ: ${pickedService?.defaultRequiredStaff ?? 1} nhân viên. Có thể điều chỉnh theo quy mô khách chuyến này.`
             : 'Quản lý nhân sự sẽ phân công đủ số nhân viên này phụ trách tour tham quan.'}
         >
           <input
             key={`staff:${kind}:${selectedServiceId}`}
             id="program-required-staff"
             name="requiredStaffCount"
             type="number"
             min={1}
             max={2147483647}
             step={1}
             defaultValue={pickedService?.defaultRequiredStaff ?? 1}
             required
           />
         </Field>
       )
     })()}
    </>}
    {kind==='packages'&&<Field htmlFor="program-price" label={businessCopy('program.field.priceUsd')}><input id="program-price" name="price" type="number" min={0} step="any" required/></Field>}
    </fieldset></form>
    {error&&<Notice title="Chưa lưu được nội dung" tone="error">{error}</Notice>}
    {uncertain&&<Notice title="Hệ thống chưa xác nhận được kết quả" tone="warning"><p>Đối chiếu bản đã lưu từ máy chủ trước khi gửi tiếp để tránh tạo trùng.</p><Button tone="secondary" size="compact" autoWidth onClick={()=>{setCreating(false);setUncertain(false);setError('');setEpoch(n=>n+1);query.retry()}}>Kiểm tra lại dữ liệu từ máy chủ</Button></Notice>}
   </Modal>}
   {data.plan.unifiedPackageReview && (
     <PackageCoverageWorkspace
       cruiseId={cruiseId}
       canSupplement={editable}
       refreshKey={String(epoch)}
       onChanged={() => { setEpoch(n => n + 1); onChanged() }}
     />
   )}
  </>}{!creating&&!areaEditing&&!coordinator&&error&&<Notice title="Không thể hoàn tất thao tác" tone="error">{error}</Notice>}{!creating&&!areaEditing&&!coordinator&&uncertain&&<Notice title="Hệ thống chưa xác nhận được kết quả" tone="warning"><p>Hệ thống đang đối chiếu dữ liệu mới nhất từ máy chủ trước khi cho phép thao tác tiếp.</p><Button tone="secondary" size="compact" autoWidth onClick={()=>{setUncertain(false);setError('');setEpoch(n=>n+1);query.retry()}}>Kiểm tra lại dữ liệu từ máy chủ</Button></Notice>}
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
