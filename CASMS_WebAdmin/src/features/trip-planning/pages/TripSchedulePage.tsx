import { departureWindowLabel } from '@/domain/trip-departure-window'
import { createScheduleTemplate } from '../model/schedule-validation'
import { describeRouteDays, projectRoute } from '../model/route-order'
import { mergePlanningViolations } from '../model/validation-copy'
import { useSessionAccess } from '@/shared/auth/session-access'
import { departureReturn } from '@/shared/lib/departure-return'
import { businessCopy } from '@/shared/i18n/business-copy'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'
import { useReadQuery } from '@/shared/api'
import { Badge, Button, Empty, Field, Loading, Modal, Notice, Panel } from '@/shared/ui'
import { usePlanning, useSources, useUnsavedGuard } from '../hooks'
import { failure } from '../api/live'
import { PlanningFault } from '../api/gateway'
import { contentOf, versionLabels, newKey, SHIP_ZONE, shortTime, timeNumber, type Content, type Entry, type Stop, type Trip, type Version, type Violation } from '../model/plan'
import { DepartureSourceSummary } from '../components/DepartureSourceSummary'
import { DayPane } from '../components/DayPane'
import { EntryDrawer, StopDrawer } from '../components/PlanDrawers'
import { ConflictDialog, HistoryDialog, ValidationPanel } from '../components/ReviewDialogs'
import type { Report } from '../model/plan'
import styles from '../Planning.module.css'
import { violationTarget } from '../model/violation-target'
import { normalizeBoundaryDays } from '../model/day-labels'
import { withKnownDisembarkationDay } from '../model/disembarkation'
import { versionContext } from '../model/version-context'
import { durationRules, supportedDuration } from '../model/duration'
import { buildTripPortTimeline, paginateCollection } from '@/shared/lib/program-workspace'
import { callTypeTimingViolations, callsAfterTerminal, consecutiveSamePortViolations, departureTimingViolations, departureWindowTemplateViolations, stopTimingViolations, portScopeViolations, linkedTourViolations, routeOrderViolations, portMatchesScope } from '../model/port-rules'

export function TripSchedulePage({id}:{id:string}) {
  const {gateway}=usePlanning()
  const query=useReadQuery('planning-trip:'+id,useCallback(signal=>gateway.getTrip(id,signal),[gateway,id]))
  const [params]=useSearchParams(),location=useLocation()
  const returnTo=departureReturn(params.get('returnTo'))
  return <>
    {returnTo&&<p className={styles.note}><Link to={returnTo} state={location.state}>← Quay lại chuyến khởi hành</Link></p>}
    {query.loading?<Loading label="Đang tải chuyến và các phiên bản…"/>:query.error?<Notice title="Chưa tải được chuyến" tone="error">{query.error.message}<Button onClick={query.retry}>Thử lại</Button></Notice>:query.data?<Schedule key={`${gateway.mode}:${id}`} initial={query.data}/>:null}
  </>
}
function Schedule({initial}:{initial:Trip}) {
  const {gateway,can,root}=usePlanning(),[trip,setTrip]=useState(initial)
  const [params,setParams]=useSearchParams()
  const context=versionContext(trip.versions)
  const isPublishedView=params.get('view')==='published'
  const hasVersionParam=params.has('versionId')
  const versionParam=params.get('versionId')??''
  const fallback=isPublishedView?context.published?.versionId??'':context.working?.versionId??trip.versions?.filter(v=>v.status!=='CANCELLED').toSorted((a,b)=>b.versionNumber-a.versionNumber)[0]?.versionId??trip.versions?.toSorted((a,b)=>b.versionNumber-a.versionNumber)[0]?.versionId??''
  const chosen=hasVersionParam?versionParam:fallback
  useEffect(()=>{
    if(!hasVersionParam&&fallback){
      setParams(current=>{
        if(current.has('versionId'))return current
        const next=new URLSearchParams(current)
        next.set('versionId',fallback)
        return next
      },{replace:true})
    }
  },[fallback,hasVersionParam,setParams])
  const setChosen=useCallback((id:string)=>{
    setParams(current=>{
      const next=new URLSearchParams(current)
      next.set('versionId',id)
      next.delete('view')
      return next
    })
  },[setParams])
  const [busy,setBusy]=useState(false),[error,setError]=useState('')
  const creating=useRef(false),[creationUnknown,setCreationUnknown]=useState(false)
  const emptyReason=chosen?'':isPublishedView?'published':hasVersionParam?'missing':''
  const loadVersion=useCallback(async(signal:AbortSignal)=>{
    if(!chosen){
      if(emptyReason==='published')throw new Error('Chuyến này hiện chưa có mẫu lịch trình đã chốt. Hãy mở bản nháp để tiếp tục.')
      if(emptyReason==='missing')throw new Error('Liên kết thiếu mã phiên bản. Hãy chọn lại từ danh sách phiên bản của chuyến.')
      return null
    }
    const version=await gateway.version(chosen,signal)
    if(version.tripId!==trip.tripId)throw new Error('Phiên bản trong liên kết không thuộc chuyến này. Không tự chuyển sang phiên bản khác.')
    return version
  },[gateway,chosen,trip.tripId,emptyReason])
  const query=useReadQuery(`planning-version:${trip.tripId}:${chosen}`,loadVersion)
  async function reconcileVersions(){
    if(creating.current)return
    creating.current=true;setBusy(true)
    try{
      const actual=await gateway.getTrip(trip.tripId)
      if(actual.tripId!==trip.tripId||!Array.isArray(actual.versions))throw new Error('Chưa đọc được danh sách phiên bản của chuyến.')
      setTrip(actual);setCreationUnknown(false);setError('')
    }catch(e){setError(failure(e).message)}finally{creating.current=false;setBusy(false)}
  }
  const publishedVersions=(trip.versions??[]).filter(v=>v.status==='PUBLISHED').toSorted((a,b)=>b.versionNumber-a.versionNumber)
  async function createVersion(sourceId?:string){
    if(creationUnknown||creating.current||!can('TRIP_PLAN_WRITE')||gateway.readOnly||trip.status==='ARCHIVED')return
    const unfinished=trip.versions?.find(v=>v.status==='DRAFT'||v.status==='IN_REVIEW')
    if(unfinished){setChosen(unfinished.versionId);return}
    creating.current=true;setBusy(true);setError('')
    try{const version=await gateway.createVersion(trip,sourceId||undefined);setTrip(old=>({...old,versions:[...(old.versions??[]),version]}));setChosen(version.versionId)}catch(e){const fault=failure(e);setError(fault.message);if(fault.status===0||fault.status===408||fault.status>=500)setCreationUnknown(true)}finally{creating.current=false;setBusy(false)}
  }
  const canCreateRevision=can('TRIP_PLAN_WRITE')&&!gateway.readOnly&&trip.status!=='ARCHIVED'
  function handleCreateRevision(){
    if(!canCreateRevision)return
    const preferred=publishedVersions.find(v=>v.versionId===chosen)?.versionId
      ??publishedVersions[0]?.versionId
      ??trip.versions?.find(v=>v.versionId===chosen)?.versionId
      ??trip.versions?.toSorted((a,b)=>b.versionNumber-a.versionNumber)[0]?.versionId
      ??''
    void createVersion(preferred||undefined)
  }
  return <>
    {error&&<Notice title="Chưa tạo được bản chỉnh sửa" tone="error">{error}{creationUnknown&&<Button disabled={busy} onClick={()=>void reconcileVersions()}>Đọc lại danh sách phiên bản</Button>}</Notice>}
    {query.loading?<Loading label="Đang tải phiên bản lịch trình…"/>:query.error?<Notice title="Chưa mở được phiên bản" tone="error">{query.error.message}<div className={styles.actions}><Button onClick={query.retry}>Tải lại</Button><Link to={root}>Về danh sách chuyến</Link>{trip.versions?.map(v=><Button key={v.versionId} onClick={()=>setChosen(v.versionId)}>Mở phiên bản {v.versionNumber}</Button>)}</div></Notice>:query.data?<VersionEditor key={query.data.versionId} initial={query.data} trip={trip} setTrip={setTrip} onSwitch={setChosen} onNew={canCreateRevision?()=>handleCreateRevision():undefined} creatingRevision={busy}/>:<Panel title={trip.name}><DepartureWindowSummary trip={trip}/><Empty title="Chưa có phiên bản lịch trình"/><Link to={root}>Về danh sách</Link>{canCreateRevision&&<Button busy={busy} onClick={()=>handleCreateRevision()}>Tạo phiên bản nháp</Button>}</Panel>}
  </>
}
function DepartureWindowSummary({ trip }: { trip: Trip }) {
  const { can, root, gateway } = usePlanning()
  const canEdit = can('TRIP_UPDATE') && !gateway.readOnly && trip.status !== 'ARCHIVED' &&
    !trip.structuralLockedAt && !trip.versions?.some(item => item.status === 'PUBLISHED' || item.status === 'IN_REVIEW')
  return <p>Khung giờ khởi hành cho phép: {departureWindowLabel(trip)}{' '}
    {canEdit && <Link to={`${root}/${trip.tripId}/info`}>Chỉnh thông tin khung chuyến</Link>}
  </p>
}
type EditorProps={initial:Version;trip:Trip;setTrip:React.Dispatch<React.SetStateAction<Trip>>;onSwitch:(id:string)=>void;onNew?:()=>void;creatingRevision?:boolean}
function VersionEditor({initial,trip,setTrip,onSwitch,onNew,creatingRevision}:EditorProps) {
  const access=useSessionAccess()
  const canFinalize=access.status==='ready'&&access.roles.includes('CRUISE_MANAGER')
  const {gateway,root,can}=usePlanning()
  const normalizedContent=(target:Version)=>{
    const base=contentOf(target)
    return target.status==='DRAFT'&&can('TRIP_PLAN_WRITE')&&!gateway.readOnly&&trip.status!=='ARCHIVED'
      ?{...base,days:normalizeBoundaryDays(base.days),stops:base.stops.map(stop=>withKnownDisembarkationDay(stop,base.days.length))}
      :base
  }
  const [version,setVersion]=useState(initial),[content,setContent]=useState<Content>(()=>normalizedContent(initial))
  const [selected,setSelected]=useState(1),[busy,setBusy]=useState(''),lock=useRef(false)
  const dayLayoutRef = useRef<HTMLDivElement>(null)
  const [dayListOpen, setDayListOpen] = useState(true)
  useEffect(() => {
    const layout = dayLayoutRef.current
    if (!layout) return
    let compact: boolean | undefined
    const observer = new ResizeObserver(() => {
      const next = layout.clientWidth <= 740
      if (next !== compact) { compact = next; setDayListOpen(!next) }
    })
    observer.observe(layout)
    return () => observer.disconnect()
  }, [])
  const [fault,setFault]=useState<PlanningFault|null>(null),[message,setMessage]=useState(''),[report,setReport]=useState<Report|null>(null),[uncertain,setUncertain]=useState(false),[serverLocked,setServerLocked]=useState(false)
  const [history,setHistory]=useState(false),[compare,setCompare]=useState(false),[summaryOpen,setSummaryOpen]=useState(false)
  const [navigation]=useSearchParams()
  const listHref=root+(navigation.get('list')?'?'+navigation.get('list'):'')
  const [stopDrawer,setStopDrawer]=useState<{stop?:Stop;violation?:Violation;allAboardOnly?:boolean}|null>(null),[entryDrawer,setEntryDrawer]=useState<{kind:Entry['kind'];entry?:Entry;stopClientKey?:string;violation?:Violation}|null>(null)
  const [showMissingFields,setShowMissingFields]=useState(false)
  const [located,setLocated]=useState<Violation|null>(null)
  const [timelineSearch,setTimelineSearch]=useState(''),[timelineKind,setTimelineKind]=useState<'ALL'|'ONBOARD_ACTIVITY'|'SHORE_EXCURSION'>('ALL'),[timelinePage,setTimelinePage]=useState(1)
  const [removal,setRemoval]=useState<{kind:'stop'|'entry';key:string}|null>(null),[dayChange,setDayChange]=useState<{remove?:number}|null>(null)
  const [pendingVersionId,setPendingVersionId]=useState<string|null>(null)
  const versionSelectRef=useRef<HTMLSelectElement|null>(null)
  const dirty=JSON.stringify(content)!==JSON.stringify(normalizedContent(version)),guard=useUnsavedGuard(dirty,Boolean(busy))
  const versions=versionContext(trip.versions)
  const canEdit=version.status==='DRAFT'&&can('TRIP_PLAN_WRITE')&&!gateway.readOnly&&trip.status!=='ARCHIVED'
  const editable=canEdit&&!uncertain
  const locked=serverLocked||Boolean(trip.structuralLockedAt||trip.versions?.some(v=>v.status==='PUBLISHED'))
  const limits=supportedDuration(trip.info.durationBand)?[durationRules[trip.info.durationBand].minDays,durationRules[trip.info.durationBand].maxDays]:null
  const day=content.days.find(d=>d.dayNumber===selected)??content.days[0]
  const routeDays=describeRouteDays(content)
  const ports=useSources('ports',{tripId:trip.tripId},editable,trip.revision)
  const scopeIssues=editable&&!ports.loading&&!ports.error?portScopeViolations(content,trip.info,ports.data):[]
  const departureDay=content.days.find(day=>day.dayNumber===1)
  const hasTripWindow=Boolean(trip.info.earliestDeparture&&trip.info.latestDeparture)
  const departureIssues:Violation[]=departureDay&&!content.stops.some(stop=>stop.isEmbarkation)?[
    ...(!departureDay.departurePortId?[{code:'DEPARTURE_PORT_REQUIRED',severity:'ERROR' as const,entityType:'DAY',dayNumber:1,fieldPath:'days[1].departurePortId',message:'Chọn cảng khởi hành cho ngày 1.'}]:[]),
    ...(!hasTripWindow&&!departureDay.plannedDepartureTime?[{code:'DEPARTURE_TIME_REQUIRED',severity:'ERROR' as const,entityType:'DAY',dayNumber:1,fieldPath:'days[1].plannedDepartureTime',message:'Nhập giờ khởi hành dự kiến theo giờ Việt Nam.'}]:[]),
  ]:[]
  const terminalIssues:Violation[]=content.stops.flatMap(stop=>{
    if(!stop.isDisembarkation)return []
    const add=(field:string,message:string):Violation=>({code:'CLIENT_TERMINAL_FIELD',severity:'ERROR',entityType:'STOP',clientKey:stop.clientKey,dayNumber:stop.arrivalDayNumber,field,message})
    const issues:Violation[]=[]
    if(!stop.plannedArrivalTime)issues.push(add('plannedArrivalTime','Nhập giờ tàu dự kiến đến cảng cuối.'))
    if(!stop.plannedDepartureTime)issues.push(add('plannedDepartureTime','Nhập giờ kết thúc dự kiến.'))
    else if(stop.plannedArrivalTime && timeNumber(stop.departureDayNumber,stop.plannedDepartureTime)<=timeNumber(stop.arrivalDayNumber,stop.plannedArrivalTime))issues.push(add('plannedDepartureTime','Giờ kết thúc dự kiến phải sau giờ tàu đến.'))
    if(stop.callType!=='NORMAL')issues.push(add('callType','Chọn kiểu ghé Thông thường cho cảng kết thúc.'))
    if(Boolean(stop.allAboardDayNumber)!==Boolean(stop.allAboardTime))issues.push(add('allAboardTime','Nhập cả ngày và giờ hạn trở lại tàu.'))
    else if(stop.allAboardDayNumber!=null&&stop.allAboardTime&&stop.plannedArrivalTime&&stop.plannedDepartureTime&&(timeNumber(stop.allAboardDayNumber,stop.allAboardTime)<=timeNumber(stop.arrivalDayNumber,stop.plannedArrivalTime)||timeNumber(stop.allAboardDayNumber,stop.allAboardTime)>timeNumber(stop.departureDayNumber,stop.plannedDepartureTime)))issues.push(add('allAboardTime','Hạn trở lại phải nằm trong khoảng ghé cảng.'))
    return issues
  })
  const timingIssues=[...departureIssues,...departureTimingViolations(content,trip.info.earliestDeparture),...departureWindowTemplateViolations(content,trip.info.earliestDeparture,trip.info.latestDeparture),...terminalIssues,...consecutiveSamePortViolations(content),...callsAfterTerminal(content.stops),...callTypeTimingViolations(content.stops),...stopTimingViolations(content),...routeOrderViolations(content,trip.info.earliestDeparture),...content.stops.flatMap(stop=>linkedTourViolations(stop,content)),...scopeIssues]
  const visibleTimingIssues=showMissingFields ? timingIssues : timingIssues.filter(issue => !['DEPARTURE_PORT_REQUIRED','DEPARTURE_TIME_REQUIRED'].includes(issue.code) && !(issue.code==='CLIENT_TERMINAL_FIELD'&&issue.message.startsWith('Nhập')))
  const violationRows=mergePlanningViolations(fault?.violations.length?fault.violations:report?.violations??[],visibleTimingIssues)
  const structureAllowed=editable&&!locked&&!trip.durationIssue&&Boolean(limits)
  const removeDay=dayChange?.remove
  const affectedStops=removeDay?content.stops.filter(s=>s.arrivalDayNumber<=removeDay&&s.departureDayNumber>=removeDay):[]
  const affectedEntries=removeDay?content.entries.filter(e=>e.startDayNumber<=removeDay&&e.endDayNumber>=removeDay):[]
  // Appending also invalidates a point explicitly marked as the final disembarkation.
  const invalidFinal=!removeDay&&content.stops.some(s=>s.isDisembarkation)
  const canSubmit=editable&&canFinalize&&can('TRIP_PLAN_VALIDATE')
  const showValidationResult=Boolean(fault?.violations.length||report)
  const maxDays=limits?.[1]??0
  const atMaxDays=Boolean(limits&&content.days.length>=maxDays)
  const canAddDay=structureAllowed&&!atMaxDays
  const canRemoveDay=Boolean(day&&structureAllowed&&content.days.length>(limits?.[0]??0)&&(gateway.supportsMiddleDayRemoval||day.dayNumber===content.days.length))
  function showValidation(){requestAnimationFrame(()=>{const section=document.getElementById('planning-validation');section?.scrollIntoView({block:'center'});section?.focus()})}
  function invalidateCheck(){setReport(null)}
  function accept(saved:Version){invalidateCheck();setVersion(saved);setContent(normalizedContent(saved));setReport(null);setTrip(old=>({...old,status:saved.status==='PUBLISHED'&&old.status==='DRAFT'?'READY':old.status,versions:old.versions?.map(v=>v.versionId===saved.versionId?saved:v)}))}
  function edit(next:Content){if(!editable||lock.current)return;invalidateCheck();setContent({...next,stops:projectRoute(next).stops.map(stop=>withKnownDisembarkationDay(stop,next.days.length)),days:normalizeBoundaryDays(next.days)});setShowMissingFields(false);setFault(null);setLocated(null);setMessage('')}
  async function run(label:string,work:()=>Promise<void>,mutation:boolean|(()=>boolean)=true,onFault?:(fault:PlanningFault)=>void){
    if(lock.current)return;lock.current=true;setBusy(label);setFault(null);setMessage('')
    try{await work()}catch(e){const error=failure(e);setFault(error);if((typeof mutation==='function'?mutation():mutation)&&(error.status===0||error.status===408||error.status===409||error.status>=500))setUncertain(true);onFault?.(error)}finally{lock.current=false;setBusy('')}
  }
  async function save(){
    try{const saved=await gateway.save(version,{...content,stops:projectRoute(content).stops});accept(saved);return saved}
    catch(e){const error=failure(e);if(error.status===0||error.status===408||error.status===409||error.status>=500)setUncertain(true);throw error}
  }
  function locate(v:Violation){
    const target=violationTarget(v,content),stop=content.stops.find(s=>s.clientKey===target.key),entry=content.entries.find(e=>e.clientKey===target.key)
    const nextDay=target.fieldId?.startsWith('planning-disembarkation-')?content.days.length:target.dayNumber??stop?.arrivalDayNumber??entry?.startDayNumber??selected
    if(content.days.some(d=>d.dayNumber===nextDay))setSelected(nextDay)
    setLocated(v)
    if(stop&&!target.fieldId?.startsWith('planning-disembarkation-'))setStopDrawer({stop,violation:v})
    else if(entry)setEntryDrawer({kind:entry.kind,entry,violation:v})
    else requestAnimationFrame(()=>{
      const notice=document.getElementById('planning-located-error')
      const field=target.fieldId?document.getElementById(target.fieldId):null
      const details=field?.closest('details')
      if(details)details.open=true
      const element=field?.matches(':disabled')?notice:field??notice
      element?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'center'})
      element?.focus({preventScroll:true})
    })
  }
  function closeVersionSwitchDialog(){
    if(busy)return
    setPendingVersionId(null)
    requestAnimationFrame(()=>versionSelectRef.current?.focus())
  }
  function commitVersionSwitch(id:string){
    setPendingVersionId(null)
    invalidateCheck()
    guard.allowLeave()
    onSwitch(id)
  }
  function switchVersion(id:string){
    if(lock.current||Boolean(busy)||uncertain||id===version.versionId||pendingVersionId!==null)return
    if(!dirty){
      commitVersionSwitch(id)
      return
    }
    setPendingVersionId(id)
  }
  async function saveAndSwitchVersion(){
    if(!pendingVersionId||lock.current||Boolean(busy)||uncertain||!editable)return
    const targetId=pendingVersionId
    let savedOk=false
    await run('Đang lưu bản nháp…',async()=>{
      await save()
      savedOk=true
    })
    if(savedOk){
      commitVersionSwitch(targetId)
    }else{
      setPendingVersionId(null)
    }
  }
  async function changeStructure(){
    if(!dayChange||!structureAllowed||!limits||affectedStops.length||affectedEntries.length||invalidFinal)return
    if(removeDay?(content.days.length<=limits[0]||(!gateway.supportsMiddleDayRemoval&&removeDay!==content.days.length)):content.days.length>=limits[1])return
    const needsSave=dirty
    let savedFirst=false,managed=false
    await run(needsSave?'Đang lưu và cập nhật ngày…':removeDay?'Đang xóa ngày…':'Đang thêm ngày…',async()=>{
      const baseVersion=needsSave?await save():version
      if(needsSave)savedFirst=true
      try{
        const currentTrip=await gateway.getTrip(trip.tripId)
        setTrip(currentTrip)
        const result=await gateway.changeDay(currentTrip,baseVersion,removeDay)
        managed=true
        setTrip(result.trip)
        accept(result.version)
        setSelected(removeDay?Math.min(selected,result.version.days.length):result.version.days.length)
        setDayChange(null)
        setMessage('Đã cập nhật ngày.')
      }catch(e){
        const error=failure(e)
        if(savedFirst){
          setMessage(error.status===0||error.status===408||error.status>=500?'Đã lưu nháp; chưa xác định được kết quả thêm/xóa ngày.':`Đã lưu nháp, nhưng chưa ${removeDay?'xóa':'thêm'} được ngày.`)
        }else{
          setMessage(error.status===0||error.status===408||error.status>=500?'Chưa xác định được kết quả thêm/xóa ngày.':`Chưa ${removeDay?'xóa':'thêm'} được ngày.`)
        }
        if(error.status===0||error.status===408||error.status>=500||error.stage==='reload')setUncertain(true)
        if(error.code==='TRIP_DURATION_LOCKED'){setServerLocked(true);try{const latest=await gateway.getTrip(trip.tripId);setTrip(latest)}catch{ /* Keep the lock reported by the mutation; never replace the local aggregate. */ }}
        throw error
      }
    })
    if(savedFirst||managed)setDayChange(null)
  }
  function focusFinalizeIssue(rows: Violation[]) {
    const first = rows.find(row => {
      if (row.severity !== 'ERROR') return false
      const target = violationTarget(row,content)
      return target.kind === 'stops' && content.stops.some(stop => stop.clientKey === target.key)
        || target.kind === 'entries' && content.entries.some(entry => entry.clientKey === target.key)
        || target.dayNumber != null && content.days.some(day => day.dayNumber === target.dayNumber)
    })
    if (first) {
      locate(first)
    } else showValidation()
  }
  async function saveDraft(){
    if(!editable||!dirty||busy||uncertain)return
    await run('Đang lưu bản nháp…',async()=>{
      await save()
      setMessage('Đã lưu bản nháp lịch trình.')
    })
  }
  async function transition(){
    if(!canSubmit||busy)return
    await run('Đang tạo mẫu lịch trình…',async()=>{
      setShowMissingFields(true)
      setLocated(null)
      const localErrors=timingIssues.filter(issue=>issue.severity==='ERROR')
      if(localErrors.length){
        setFault(new PlanningFault('Bổ sung thông tin lịch trình để tạo mẫu.',422,'INCOMPLETE_SCHEDULE',localErrors))
        setMessage('Chưa thể tạo mẫu lịch trình')
        focusFinalizeIssue(localErrors)
        return
      }
      const outcome=await createScheduleTemplate(gateway, async()=>dirty?save():version)
      if(outcome.report){
        setReport(outcome.report)
        setMessage('Chưa thể tạo mẫu lịch trình')
        focusFinalizeIssue(outcome.report.violations)
        return
      }
      accept(outcome.version)
      setMessage('Đã tạo mẫu lịch trình')
    },false,error=>{
      if(error.status===409||error.code==='FINALIZE_UNCERTAIN')setUncertain(true)
      if ((error.status===400||error.status===422)&&error.violations.length)
        focusFinalizeIssue(error.violations)
    })
  }
  function handleDisembarkation(portId: string | null, times: Partial<Pick<Stop, 'arrivalDayNumber' | 'plannedArrivalTime' | 'plannedDepartureTime' | 'disembarkationDayNumber' | 'disembarkationStartTime' | 'disembarkationMinutes'>> = {}) {
    const endingDayNumber = content.days.length
    const existingIndex = content.stops.findIndex(s => s.isDisembarkation)
    const previous = content.stops[existingIndex]
    if (previous && portId !== previous.portId && content.entries.some(entry => entry.stopClientKey === previous.clientKey)) {
      setMessage('Xử lý các tour bờ đã gắn với cảng kết thúc trước khi đổi cảng.')
      return
    }
    if (!portId) {
      if (existingIndex >= 0) {
        edit({
          ...content,
          stops: content.stops.filter((_, idx) => idx !== existingIndex),
        })
      }
      return
    }
    const port = ports.data.find(p => p.id === portId)
    const portName = port?.name ?? port?.label ?? 'Cảng'
    const timeZoneId = port?.timeZoneId ?? SHIP_ZONE

    if (existingIndex >= 0) {
      const existing = previous
      const updated: Stop = {
        ...existing,
        portId,
        portName,
        timeZoneId,
        countryCode: port?.countryCode ?? existing.countryCode,
        domesticRegion: port?.domesticRegion ?? existing.domesticRegion,
        departureDayNumber: endingDayNumber,
        ...times,
        isDisembarkation: true,
      }
      edit({
        ...content,
        stops: content.stops.map((s, idx) => (idx === existingIndex ? updated : s)),
      })
    } else {
      const newStop: Stop = {
        clientKey: newKey(),
        portId,
        portName,
        stopOrder: Math.max(0, ...content.stops.map(s => s.stopOrder)) + 1,
        arrivalDayNumber: endingDayNumber,
        plannedArrivalTime: times.plannedArrivalTime ?? null,
        departureDayNumber: endingDayNumber,
        plannedDepartureTime: times.plannedDepartureTime ?? null,
        callType: 'NORMAL',
        arrivalMethod: 'BERTH',
        timeZoneId,
        countryCode: port?.countryCode,
        domesticRegion: port?.domesticRegion ?? null,
        allAboardDayNumber: null,
        allAboardTime: null,
        isEmbarkation: false,
        isDisembarkation: true,
        ...times,
      }
      edit({
        ...content,
        stops: [...content.stops, newStop],
      })
    }
  }

  return <>
    {version.status==='IN_REVIEW'&&<Notice title="Mẫu theo quy trình duyệt cũ · Chỉ xem">Quy trình duyệt mẫu đã dừng. Nội dung, trạng thái và lịch sử của phiên bản này được giữ nguyên.</Notice>}
    <div className={`${styles.editorTop} ${styles.plannerHeader}`}>
      <header className={styles.editorHeading}>
        <div className={styles.editorTitle}>
          <h1>{trip.name}</h1>
          <div className={styles.editorMeta}>
            <span>{trip.tripCode}</span><span>Phiên bản {version.versionNumber}</span>
            <span>{content.days.length} ngày</span>
            {trip.tripType && <span>{trip.tripType === 'ROUND_TRIP' ? 'Khứ hồi' : 'Một chiều'}</span>}
            {departureWindowLabel(trip) && <span>Khởi hành: {departureWindowLabel(trip)}</span>}
            <Badge tone={version.status === 'PUBLISHED' ? 'success' : version.status === 'DRAFT' || version.status === 'IN_REVIEW' ? 'warning' : 'neutral'} label={version.status === 'DRAFT' ? 'Bản nháp' : version.status === 'PUBLISHED' ? 'Đã chốt' : versionLabels[version.status]} />
            {editable && <Badge tone={dirty ? 'warning' : 'neutral'} label={dirty ? 'Có thay đổi chưa lưu' : 'Đã lưu bản nháp'} />}
          </div>
        </div>
        <div className={styles.actions}>
          <Button tone="secondary" size="compact" onClick={()=>setSummaryOpen(true)}>Xem toàn hành trình</Button><details className={styles.plannerMenu}><summary>Tùy chọn khung chuyến</summary><div><Link to={`${root}/${trip.tripId}/info?${new URLSearchParams({list:navigation.get('list')??''})}`}>Thông tin khung chuyến</Link>
          <Button tone="text" size="compact" disabled={Boolean(busy)} onClick={()=>setHistory(true)}>Lịch sử thay đổi</Button>
          <Link to={listHref}>Danh sách khung chuyến</Link></div></details>
        </div>
      </header>
      {((trip.versions?.length??0)>1 || (onNew&&!versions.working&&!(version.status==='DRAFT'||version.status==='IN_REVIEW'))) && (
        <div className={styles.versionContext}>
          {(trip.versions?.length??0)>1 ? (
            <Field htmlFor="planning-version" label="Phiên bản">
              <select ref={versionSelectRef} id="planning-version" value={version.versionId} disabled={Boolean(busy)||uncertain} onChange={e=>switchVersion(e.target.value)}>
                {trip.versions?.toSorted((a,b)=>b.versionNumber-a.versionNumber).map(v=><option key={v.versionId} value={v.versionId}>Bản {v.versionNumber} — {v.status === 'DRAFT' ? 'Bản nháp' : v.status === 'PUBLISHED' ? 'Đã chốt' : versionLabels[v.status]}</option>)}
              </select>
            </Field>
          ) : <div />}
          <div className={styles.actions}>
            {onNew&&!versions.working&&!(version.status==='DRAFT'||version.status==='IN_REVIEW')&&<Button tone="secondary" size="compact" busy={creatingRevision} disabled={dirty||Boolean(busy)||Boolean(creatingRevision)} onClick={onNew}>{creatingRevision?'Đang tạo…':'Chỉnh sửa lịch trình'}</Button>}
          </div>
        </div>
      )}
    </div>
    {uncertain&&<Notice title="Cần đối chiếu dữ liệu trước khi tiếp tục" tone="warning"><Button disabled={Boolean(busy)} onClick={()=>setCompare(true)}>Đối chiếu bản đã lưu</Button></Notice>}
    {!editable&&version.status==='DRAFT'&&!uncertain&&<p className={styles.muted}>Chỉ xem · {trip.status==='ARCHIVED'?'Chuyến đã lưu trữ':'Tài khoản không có quyền chỉnh sửa'}</p>}
    {version.rejectionReason&&<Notice title={version.status==='CANCELLED'?'Lý do hủy bản nháp':'Lý do trả lại'} tone="warning">{version.rejectionReason}</Notice>}
    {trip.durationIssue&&<Notice title="Cần kiểm tra thời lượng" tone="warning">{trip.durationIssue}</Notice>}
    {fault&&<Notice title="Chưa hoàn tất thao tác" tone="error">{fault.message}{fault.code==='DUPLICATE_DESTINATION_VISIT'&&fault.violations[0]&&<Button tone="secondary" onClick={()=>locate(fault.violations[0])}>Mở lần ghé cần sửa</Button>}{uncertain&&<Button onClick={()=>setCompare(true)} disabled={Boolean(busy)}>Đối chiếu bản đã lưu</Button>}</Notice>}

    <div ref={dayLayoutRef} className={`${styles.layout} ${styles.plannerLayout}`}>
      <nav className={`${styles.rail} ${styles.dayNavigator}`} aria-label="Hành trình">
        <h2>Hành trình {content.days.length} ngày</h2>
        <div className={styles.dayJump}>
          <Field htmlFor="planning-current-day" label="Ngày đang biên tập">
            <select id="planning-current-day" value={day?.dayNumber ?? selected} aria-controls="planning-day-panel" onChange={event => setSelected(Number(event.target.value))}>
              {routeDays.map(({day: item, role, place}) => <option key={item.key} value={item.dayNumber}>Ngày {item.dayNumber} · {role || place}</option>)}
            </select>
          </Field>
        </div>
        <details className={styles.dayNavigationDetails} open={dayListOpen} onToggle={event => setDayListOpen(event.currentTarget.open)}>
          <summary>Danh sách ngày và việc cần làm</summary>
        <ol className={styles.routeDays}>{routeDays.map(({day: routeDay, role, place, points}) => {
          const dayIssues = mergePlanningViolations(violationRows,timingIssues).filter(issue => {
            if (issue.severity !== 'ERROR') return false
            const t = violationTarget(issue, content)
            const stop = t.key ? content.stops.find(s => s.clientKey === t.key) : undefined
            const entry = t.key ? content.entries.find(e => e.clientKey === t.key) : undefined
            const issueDay = t.dayNumber ?? stop?.arrivalDayNumber ?? entry?.startDayNumber
            return issueDay === routeDay.dayNumber
          })
          const dayErrorCount=dayIssues.length
          return (
          <li key={routeDay.key}>
            <button type="button" className={styles.dayButton} aria-current={day?.key === routeDay.key} aria-controls="planning-day-panel" onClick={() => setSelected(routeDay.dayNumber)}>
              <span className={styles.routeNumber} aria-hidden="true">{routeDay.dayNumber}</span>
              <span className={styles.routeDayInfo}>
                <span className={styles.routeDayHead}>
                  <small>Ngày {routeDay.dayNumber}{role && ` — ${role}`}</small>
                  {dayErrorCount > 0 && <span className={styles.routeErrorBadge} title={`${dayErrorCount} lỗi cần sửa`}>{dayErrorCount}</span>}
                </span>
                {points.length ? points.map(point => <span className={styles.routePoint} key={point.key}>
                  <strong>{point.name}</strong>
                  <small className={styles.routePointTime}>
                    <span>{point.clockLabel}</span>{point.clock && <> <b className={styles.routeClock}>{shortTime(point.clock)}</b></>}
                  </small>
                </span>) : <strong>{place}</strong>}
              <small className={styles.dayCompletion}>{dayErrorCount ? dayIssues[0].message : version.status==='PUBLISHED' ? 'Phiên bản đã chốt' : points.length || routeDay.dayType==='SEA_DAY' ? 'Đã nhập thông tin · Chờ kiểm tra khi chốt' : 'Cần cấu hình hành trình'}</small></span>
            </button>
          </li>
          )
        })}</ol>
        {editable && (canAddDay || canRemoveDay) && <div className={styles.manageDays}>
          {canAddDay && <Button
            tone="secondary"
            size="compact"
            disabled={Boolean(busy)}
            onClick={()=>setDayChange({})}
          >{`+ Thêm Ngày ${content.days.length+1}`}</Button>}
          {canRemoveDay&&day&&<Button tone="text" size="compact" className={styles.removeDayBtn} disabled={Boolean(busy)} onClick={()=>setDayChange({remove:day.dayNumber})}>Xóa Ngày {day.dayNumber}</Button>}
        </div>}
        </details>
      </nav>
      <section className={styles.plannerCanvas} id="planning-day-panel" aria-label="Ngày đang xem"><nav className={styles.plannerDayActions} aria-label="Chuyển ngày"><Button tone="text" size="compact" disabled={selected<=1} onClick={()=>setSelected(n=>n-1)}>Ngày trước</Button><span>Ngày {day?.dayNumber??selected}/{content.days.length}{day ? (day.dayNumber === 1 ? ' · Khởi hành' : day.dayNumber === content.days.length ? ' · Cảng cuối' : day.dayType === 'SEA_DAY' ? ' · Trên biển' : ' · Ghé cảng') : ''}</span><Button tone="text" size="compact" disabled={selected>=content.days.length} onClick={()=>setSelected(n=>n+1)}>Ngày sau</Button></nav>{day?<DayPane key={day.key} content={content} day={day} editable={canEdit} busy={Boolean(busy)||uncertain} violation={located} violations={violationRows} departurePorts={{...ports,data:ports.data.filter(port=>portMatchesScope(port,trip.info))}} departureWindow={{earliest:trip.info.earliestDeparture,latest:trip.info.latestDeparture}} onDeparture={value=>edit({...content,days:content.days.map(d=>d.key===day.key?{...d,...value}:d)})} onDisembarkation={handleDisembarkation}
        onTitle={title=>edit({...content,days:content.days.map(d=>d.key===day.key?{...d,title}:d)})}
        onType={dayType=>{if(dayType==='SEA_DAY'&&content.stops.some(s=>s.arrivalDayNumber<=day.dayNumber&&s.departureDayNumber>=day.dayNumber)){setMessage('Ngày còn lần ghé cảng. Hãy xử lý lần ghé và tham quan liên quan trước khi chuyển thành ngày trên biển.');return}edit({...content,days:content.days.map(d=>d.key===day.key?{...d,dayType}:d)})}}
        onStop={(stop,allAboardOnly)=>setStopDrawer({stop,allAboardOnly})} onEntry={(kind,entry,stopClientKey)=>setEntryDrawer({kind,entry,stopClientKey})}
        onRemoveStop={s=>setRemoval({kind:'stop',key:s.clientKey})} onRemoveEntry={e=>{if(e.kind!=='SERVING_WINDOW')setRemoval({kind:'entry',key:e.clientKey})}}
        />:<Empty title="Phiên bản chưa có ngày"/>}</section></div>
    {summaryOpen&&<Modal wide quiet protectChanges={false} title="Toàn hành trình đang xem" description={departureWindowLabel(trip)?`Khung giờ khởi hành khung chuyến: ${departureWindowLabel(trip)}`:undefined} onClose={()=>setSummaryOpen(false)}>
      <ol className={styles.journeyOverview}>
        {routeDays.map(({day: routeDay, role, place, points}) => {
          const isDepartureDay = routeDay.dayNumber === 1
          const isFinalDay = routeDay.dayNumber === content.days.length
          const roleText = role || (isDepartureDay && isFinalDay ? 'Khởi hành & kết thúc' : isDepartureDay ? 'Khởi hành' : isFinalDay ? 'Cảng cuối' : routeDay.dayType === 'SEA_DAY' ? 'Trên biển' : 'Ghé cảng')
          return (
            <li key={routeDay.key}>
              <Button tone="text" onClick={()=>{setSelected(routeDay.dayNumber);setSummaryOpen(false)}}>
                Ngày {routeDay.dayNumber} · {roleText}
              </Button>
              {points.length > 0 ? (
                points.map(point => (
                  <span key={point.key}>
                    <strong>{point.name}</strong> · {point.clockLabel}{point.clock ? ` ${shortTime(point.clock)}` : (isDepartureDay && hasTripWindow ? ` (theo khung giờ ${departureWindowLabel(trip)})` : ' · Chưa đặt giờ')}
                  </span>
                ))
              ) : (
                <strong>{place}</strong>
              )}
            </li>
          )
        })}
      </ol>
    {(()=>{
      const q=timelineSearch.trim().toLowerCase()
      const filteredEntries=content.entries.filter(entry=>{
        if(timelineKind!=='ALL'&&entry.kind!==timelineKind)return false
        if(!q)return true
        return entry.title.toLowerCase().includes(q)
      })
      const portGroups=buildTripPortTimeline(content.stops,filteredEntries)
      const pagedGroups=paginateCollection(portGroups,timelinePage,5)
      if(content.stops.length===0&&content.entries.length===0){
        return <div className={styles.summaryTimeline}><Empty title="Chưa có chặng cảng hoặc chương trình trong phiên bản này"/></div>
      }
      return (
        <div className={styles.summaryTimeline}>
        <Panel title={`Dòng thời gian theo chặng cảng · ${content.days.length} ngày (24h HH:mm)`}>
          <div className={styles.timelineToolbar}>
            <input
              type="search"
              aria-label="Tìm hoạt động hoặc tour bờ trong dòng thời gian"
              placeholder="Tìm hoạt động / tour bờ…"
              value={timelineSearch}
              onChange={e=>{setTimelineSearch(e.target.value);setTimelinePage(1)}}
            />
            <div className={styles.timelineFilters} role="group" aria-label="Lọc loại chương trình">
              <Button size="compact" autoWidth tone={timelineKind==='ALL'?'primary':'secondary'} onClick={()=>{setTimelineKind('ALL');setTimelinePage(1)}}>Tất cả ({content.entries.length})</Button>
              <Button size="compact" autoWidth tone={timelineKind==='ONBOARD_ACTIVITY'?'primary':'secondary'} onClick={()=>{setTimelineKind('ONBOARD_ACTIVITY');setTimelinePage(1)}}>Hoạt động trên tàu</Button>
              <Button size="compact" autoWidth tone={timelineKind==='SHORE_EXCURSION'?'primary':'secondary'} onClick={()=>{setTimelineKind('SHORE_EXCURSION');setTimelinePage(1)}}>Tour bờ</Button>
              {(timelineSearch||timelineKind!=='ALL')&&<Button size="compact" tone="text" autoWidth onClick={()=>{setTimelineSearch('');setTimelineKind('ALL');setTimelinePage(1)}}>Xóa lọc</Button>}
            </div>
          </div>
          {pagedGroups.items.length===0?<Empty title="Không có mục chương trình khớp bộ lọc"/>:(
            <div style={{display:'grid',gap:'10px'}}>
              {pagedGroups.items.map(group=>(
                <section key={group.key} style={{border:'1px solid var(--border-soft, #D5E0E4)',borderRadius:'8px',padding:'10px 12px'}}>
                  <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:'8px',flexWrap:'wrap',marginBottom:'6px'}}>
                    <strong>{group.label}</strong>
                    <span style={{fontVariantNumeric:'tabular-nums'}}>{group.dayRange} · {group.windowLabel}</span>
                  </div>
                  {group.entries.length===0?<p className={styles.muted} style={{margin:0}}>Chưa có hoạt động / tour bờ gắn chặng này.</p>:(
                    <ul style={{margin:0,paddingLeft:'18px',display:'grid',gap:'4px'}}>
                      {group.entries.map(entry=>{
                        const hasIssue=violationRows.some(v=>v.clientKey===entry.clientKey&&v.severity==='ERROR')
                        return (
                          <li key={entry.clientKey} style={{display:'flex',gap:'8px',alignItems:'center',flexWrap:'wrap'}}>
                            <Badge tone={entry.kind==='SHORE_EXCURSION'?'info':'neutral'} label={entry.kind==='SHORE_EXCURSION'?'Tour bờ':'Hoạt động'}/>
                            <span style={{fontVariantNumeric:'tabular-nums'}}>
                              Ngày {entry.startDayNumber}{entry.plannedStartTime?` ${shortTime(entry.plannedStartTime)}`:''}{entry.plannedEndTime?`–${shortTime(entry.plannedEndTime)}`:''}
                            </span>
                            <strong>{entry.title}</strong>
                            {hasIssue&&<Badge tone="error" label="Có xung đột / cần sửa"/>}
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </section>
              ))}
            </div>
          )}
          {pagedGroups.totalPages>1&&(
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginTop:'10px'}}>
              <span>Hiển thị {pagedGroups.startIndex}–{pagedGroups.endIndex} / {pagedGroups.totalItems} chặng</span>
              <div style={{display:'flex',gap:'8px',alignItems:'center'}}>
                <Button size="compact" autoWidth tone="secondary" disabled={pagedGroups.page<=1} onClick={()=>setTimelinePage(pagedGroups.page-1)}>Trước</Button>
                <span>Trang {pagedGroups.page}/{pagedGroups.totalPages}</span>
                <Button size="compact" autoWidth tone="secondary" disabled={pagedGroups.page>=pagedGroups.totalPages} onClick={()=>setTimelinePage(pagedGroups.page+1)}>Sau</Button>
              </div>
            </div>
          )}
        </Panel>
        </div>
      )
    })()}
    </Modal>}
    {located&&<div id="planning-located-error" tabIndex={-1}><Notice title="Cần sửa trước khi chốt" tone="warning">{located.message}{(located.entityType==='TRIP'||located.fieldPath?.startsWith('trip.'))&&<Link to={`${root}/${trip.tripId}/info`}>Mở thông tin chuyến</Link>}</Notice></div>}
    {version.status==='PUBLISHED'?<DepartureSourceSummary trip={trip} version={version}/>:<footer className={styles.footer} aria-label="Thao tác lịch trình" aria-busy={Boolean(busy)}>
      <div className={styles.saveState} role="status">
        {version.status==='DRAFT'&&!busy&&<span className={dirty?styles.unsavedDot:styles.savedDot} aria-hidden="true"/>}
        <span>{busy||message||(version.status==='DRAFT'?(dirty?'Có thay đổi chưa lưu':'Bản nháp đã lưu'):versionLabels[version.status])}</span>
      </div>
      <div className={styles.actions}>
        {showValidationResult&&<Button tone="text" size="compact" aria-controls="planning-validation" onClick={showValidation}>Đến kết quả kiểm tra</Button>}
        {editable&&<Button tone="secondary" busy={Boolean(busy)} disabled={!dirty||Boolean(busy)||uncertain} onClick={()=>void saveDraft()}>Lưu nháp</Button>}
        {canSubmit&&<Button busy={Boolean(busy)} onClick={()=>void transition()}>{businessCopy('trip.template.FINALIZE_ACTION')}</Button>}
      </div>
    </footer>}
    {showValidationResult&&<div id="planning-validation" className={styles.validation} tabIndex={-1}>
      <ValidationPanel report={fault?.violations.length?null:report} serverErrors={Boolean(fault?.violations.length)} violations={violationRows} onLocate={locate}/>
    </div>}
    {stopDrawer&&day&&<StopDrawer tripId={trip.tripId} tripRevision={trip.revision} tripInfo={trip.info} key={stopDrawer.stop?.clientKey??'new-stop'} content={content} dayNumber={day.dayNumber} readOnly={!editable||Boolean(busy)} stop={stopDrawer.stop} allAboardOnly={stopDrawer.allAboardOnly} violation={stopDrawer.violation} onClose={()=>setStopDrawer(null)} onApply={stop=>{edit({...content,stops:content.stops.some(s=>s.clientKey===stop.clientKey)?content.stops.map(s=>s.clientKey===stop.clientKey?stop:s):[...content.stops,stop]});setStopDrawer(null)}}/>}
    {entryDrawer&&day&&<EntryDrawer key={entryDrawer.entry?.clientKey??`${entryDrawer.kind}:${selected}:${entryDrawer.stopClientKey??'new'}`} content={content} dayNumber={day.dayNumber} readOnly={!editable||Boolean(busy)||entryDrawer.kind!=='SHORE_EXCURSION'} kind={entryDrawer.kind} entry={entryDrawer.entry} initialStopClientKey={entryDrawer.stopClientKey} violation={entryDrawer.violation} onClose={()=>setEntryDrawer(null)} onApply={entries=>{const keys=new Set(entries.map(e=>e.clientKey));edit({...content,entries:[...content.entries.filter(e=>!keys.has(e.clientKey)),...entries]});setEntryDrawer(null)}}/>}
    {removal&&!(removal.kind==='entry'&&content.entries.some(e=>e.clientKey===removal.key&&e.kind==='SERVING_WINDOW'))&&<Modal title={removal.kind==='stop'?'Xóa lần ghé cảng?':'Xóa mục chương trình?'} onClose={()=>setRemoval(null)} footer={<><Button tone="secondary" onClick={()=>setRemoval(null)}>Giữ lại</Button><Button tone="danger" disabled={!editable||Boolean(busy)||(removal.kind==='stop'&&content.entries.some(e=>e.stopClientKey===removal.key))} onClick={()=>{edit(removal.kind==='stop'?{...content,stops:content.stops.filter(s=>s.clientKey!==removal.key)}:{...content,entries:content.entries.filter(e=>e.clientKey!==removal.key)});setRemoval(null)}}>Xóa khỏi bản nháp</Button></>}><p>Mục này sẽ được bỏ khỏi lịch trình đang soạn.</p>{removal.kind==='stop'&&content.entries.some(e=>e.stopClientKey===removal.key)?<Notice title="Còn nội dung liên quan" tone="warning">Hãy xử lý các tham quan gắn với lần ghé này trước. Không tự xóa nội dung liên quan.</Notice>:<p>Mục qua nhiều ngày sẽ được xóa ở cả các ngày tiếp diễn.</p>}</Modal>}
    {dayChange&&<Modal title={removeDay?`Xóa Ngày ${removeDay}?`:'Thêm ngày vào chuyến?'} onClose={()=>{if(!busy)setDayChange(null)}} footer={<><Button tone="secondary" disabled={Boolean(busy)} onClick={()=>setDayChange(null)}>Hủy</Button><Button tone={removeDay ? "danger" : "primary"} busy={Boolean(busy)} disabled={!structureAllowed||Boolean(affectedStops.length||affectedEntries.length||invalidFinal)} onClick={()=>void changeStructure()}>{removeDay ? `Xóa Ngày ${removeDay}` : `Thêm Ngày ${content.days.length+1}`}</Button></>}><p>{dirty?'Nội dung đang chỉnh sẽ được lưu trước. ':''}Số ngày sẽ thay đổi ở mọi phiên bản nháp của chuyến.</p>{dirty&&!gateway.supportsMiddleDayRemoval&&<Notice title="Lưu trước khi thay đổi số ngày" tone="warning">Nội dung được lưu trước khi cập nhật số ngày. Nếu cập nhật số ngày thất bại, bản nháp đã lưu vẫn được giữ.</Notice>}{removeDay&&<p>Ảnh hưởng: {affectedStops.length} lần ghé cảng, {affectedEntries.length} mục chương trình bao phủ ngày này. Các mục qua ngày cũng được tính.</p>}{Boolean(affectedStops.length||affectedEntries.length)&&<Notice title="Chưa thể xóa ngày" tone="warning">Hãy xử lý các mục liên quan trước. Không tự xóa dữ liệu hoặc cắt mục qua ngày.</Notice>}{invalidFinal&&<Notice title="Cảng kết thúc chuyến đang ở ngày cuối" tone="warning">Bỏ lựa chọn cảng hành khách kết thúc chuyến trong bản nháp trước khi thêm ngày, rồi chọn lại ở ngày cuối mới.</Notice>}</Modal>}
    {pendingVersionId&&(()=>{
      const targetVersion=trip.versions?.find(v=>v.versionId===pendingVersionId)
      const targetLabel=targetVersion?`Bản ${targetVersion.versionNumber} — ${targetVersion.status==='DRAFT'?'Bản nháp':targetVersion.status==='PUBLISHED'?'Đã chốt':versionLabels[targetVersion.status]}`:undefined
      return (
        <Modal
          title="Chuyển phiên bản lịch trình?"
          description={targetLabel?`Đích chuyển: ${targetLabel}`:undefined}
          busy={Boolean(busy)}
          protectChanges={false}
          onClose={closeVersionSwitchDialog}
          footer={
            <>
              <Button tone="secondary" data-overlay-dismiss disabled={Boolean(busy)} onClick={closeVersionSwitchDialog}>
                Tiếp tục chỉnh sửa
              </Button>
              <Button
                tone="danger"
                disabled={Boolean(busy)||uncertain}
                onClick={()=>{
                  if(lock.current||Boolean(busy)||uncertain)return
                  commitVersionSwitch(pendingVersionId)
                }}
              >
                Bỏ thay đổi
              </Button>
              <Button
                tone="primary"
                busy={Boolean(busy)}
                disabled={Boolean(busy)||uncertain||!editable}
                onClick={()=>void saveAndSwitchVersion()}
              >
                {busy?'Đang lưu…':'Lưu và chuyển phiên bản'}
              </Button>
            </>
          }
        >
          <p>
            Phiên bản {version.versionNumber} đang có thay đổi chưa lưu. Bạn muốn lưu trước khi chuyển phiên bản, bỏ thay đổi hiện tại, hay tiếp tục chỉnh sửa?
          </p>
        </Modal>
      )
    })()}
    {history&&<HistoryDialog tripId={trip.tripId} versionId={version.versionId} onClose={()=>setHistory(false)}/>}
    {compare&&<ConflictDialog trip={trip} version={version} local={content} onClose={()=>setCompare(false)} onReconcile={(fault?.code==='STALE_REVISION'||fault?.code==='STALE_VALIDATION')?(serverTrip,serverVersion)=>{invalidateCheck();setTrip(serverTrip);setVersion(serverVersion);setUncertain(false);setFault(null);setCompare(false);setMessage('Đã đối chiếu bản mới. Kiểm tra nội dung cần giữ rồi tạo mẫu lại.')}:undefined} onReplace={(serverTrip,serverVersion)=>{setTrip(serverTrip);accept(serverVersion);setUncertain(false);setFault(null);setCompare(false);setSelected(n=>Math.min(n,serverVersion.days.length));setMessage('Đã dùng bản máy chủ theo xác nhận của bạn.')}}/>}{guard.prompt}
  </>
}

