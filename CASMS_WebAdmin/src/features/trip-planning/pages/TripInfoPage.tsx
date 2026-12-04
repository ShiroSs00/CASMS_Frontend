import { businessCopy, domainStatus } from '@/shared/i18n/business-copy'
import { useCallback, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useReadQuery } from '@/shared/api'
import { Button, Field, Loading, Notice, Panel } from '@/shared/ui'
import { Time24Field } from '@/shared/components/Time24Field'
import { usePlanning, useSources, useUnsavedGuard } from '../hooks'
import { failure } from '../api/live'
import { InfoConflictDialog } from '../components/ReviewDialogs'
import { emptyInfo, infoErrors, type Trip, type TripInfo } from '../model/plan'
import styles from '../Planning.module.css'
import { useTripOperation } from '../useTripOperation'
import { OperationRecovery } from '../components/OperationNotice'
import { TripSteps } from '../components/TripSteps'
import { CatalogChoices } from '../components/CatalogChoices'
import { portScopeViolations } from '../model/port-rules'
import { supportedDuration } from '../model/duration'
import { TripLifecycleTools } from '../components/TripLifecycleTools'

export function TripInfoPage({id}:{id?:string}) {
  const {gateway}=usePlanning()
  const query=useReadQuery('trip-info:'+(id??'new'),useCallback(signal=>id?gateway.getTrip(id,signal):Promise.resolve(null),[gateway,id]))
  if(id&&query.loading)return <Loading label="Đang tải thông tin chuyến…"/>
  if(query.error)return <Notice title="Chưa tải được thông tin chuyến" tone="error">{query.error.message}<Button onClick={query.retry}>Thử lại</Button></Notice>
  return <InfoForm key={id??'new'} trip={query.data??undefined}/>
}
function InfoForm({trip:initial}:{trip?:Trip}) {
  const [navigation]=useSearchParams()
  const listHref=(root:string)=>root+(navigation.get('list')?'?'+navigation.get('list'):'')
  const [recovery,setRecovery]=useState(false),[trip,setTrip]=useState(initial),[compare,setCompare]=useState(false)
  const {gateway,root,can}=usePlanning(),navigate=useNavigate(),[baseline,setBaseline]=useState<TripInfo>(()=>structuredClone(initial?.info??emptyInfo()))
  const [form,setForm]=useState<TripInfo>(()=>structuredClone(baseline)),[attempted,setAttempted]=useState(false),[touched,setTouched]=useState<Record<string,boolean>>({}),[busy,setBusy]=useState(false),[error,setError]=useState('')
  const operation=useTripOperation('create'),lock=useRef(false),regions=useSources('regions'),countries=useSources('countries'),durations=useSources('durations')
  const permitted=can(trip?'TRIP_UPDATE':'TRIP_CREATE')&&!gateway.readOnly&&trip?.status!=='ARCHIVED'
  const full=gateway.supportsFullInfo,locked=Boolean(trip?.structuralLockedAt||trip?.versions?.some(v=>v.status==='PUBLISHED'))
  const windowLocked = locked || Boolean(trip?.versions?.some(version => version.status === 'IN_REVIEW'))
  const requireWindow = !trip || Boolean(baseline.earliestDeparture || baseline.latestDeparture)
  const scopeChanged=Boolean(trip)&&(form.scope!==baseline.scope||JSON.stringify(form.regionIds)!==JSON.stringify(baseline.regionIds)||JSON.stringify(form.countryCodes)!==JSON.stringify(baseline.countryCodes))
  const portCatalog=useSources('ports',{tripId:trip?.tripId},Boolean(trip)&&scopeChanged,trip?.revision)
  const scopePorts=scopeChanged&&!portCatalog.loading&&!portCatalog.error?portCatalog.data:null
  const scopeInfo=useMemo(()=>({scope:form.scope,regionIds:form.regionIds,countryCodes:form.countryCodes}),[form.scope,form.regionIds,form.countryCodes])
  const scopeData=useReadQuery('trip-scope:'+trip?.tripId+':'+trip?.revision+':'+JSON.stringify(scopeInfo),useCallback(async signal=>{
    if(!trip||!scopeChanged||!scopePorts)return []
    const detail=await gateway.getTrip(trip.tripId,signal)
    if(!Array.isArray(detail.versions))throw new Error('Chưa đọc được danh sách phiên bản để đối chiếu phạm vi. Bản nhập vẫn được giữ.')
    const versions=await Promise.all(detail.versions.filter(version=>version.status!=='CANCELLED').map(version=>gateway.version(version.versionId,signal)))
    return versions.flatMap(version=>portScopeViolations(version,scopeInfo,scopePorts).map(issue=>({...issue,message:'Phiên bản '+version.versionNumber+' · '+issue.message})))
  },[gateway,trip,scopeChanged,scopeInfo,scopePorts]))
  const dirty=JSON.stringify(form)!==JSON.stringify(baseline),guard=useUnsavedGuard(dirty,busy)
  const errors:Record<string,string>=full||!trip?infoErrors(form, requireWindow):(!form.name.trim()?{name:'Nhập tên chuyến.'}:form.name.length>200?{name:'Tên chuyến tối đa 200 ký tự.'}:{})
  const scopeBlocked=scopeChanged&&(scopeData.loading||Boolean(scopeData.error)||portCatalog.loading||Boolean(portCatalog.error&&portCatalog.errorCode!=='SCOPE_COUNTRY_REQUIRED')||Boolean(scopeData.data?.length))
  const show=(field:string)=>attempted||touched[field]?errors[field]:undefined
  const change=<K extends keyof TripInfo>(field:K,value:TripInfo[K])=>setForm(old=>({...old,[field]:value}))
  const geography=form.scope==='DOMESTIC'?regions:countries
  const catalogBlocked=durations.loading||Boolean(durations.error)||(Boolean(form.durationBand)&&!durations.data.some(item=>item.id===form.durationBand&&supportedDuration(item.id)))||(Boolean(form.scope)&&(geography.loading||Boolean(geography.error)))
  async function save(event:React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();setAttempted(true)
    if(!permitted||lock.current||(!full&&!trip)||(full&&catalogBlocked))return
    if(scopeChanged&&(scopeData.loading||scopeData.error||portCatalog.loading||(portCatalog.error&&portCatalog.errorCode!=='SCOPE_COUNTRY_REQUIRED')||scopeData.data?.length)){setError('Chưa lưu thay đổi phạm vi. Hãy kiểm tra các lần ghé cảng đang liên kết bên dưới.');return}
    if(!trip&&operation.blocked){setRecovery(true);return}
    if(Object.keys(errors).length){requestAnimationFrame(()=>document.querySelector<HTMLElement>('#trip-info [aria-invalid=true]')?.focus());return}
    lock.current=true;setBusy(true);setError('')
    try {const input={...form,name:form.name.trim()},request=trip?{payload:input,key:''}:operation.begin(input);const saved=await gateway.saveInfo(request.payload,request.key,trip);if(!trip)operation.succeeded(saved.tripId);guard.allowLeave();navigate(`${root}/${saved.tripId}/schedule?${new URLSearchParams({list:navigation.get('list')??''})}`)} catch(e){if(!trip)operation.failed(e);setError(failure(e).message)} finally {lock.current=false;setBusy(false)}
  }
  return <div className={`${styles.info} ${styles.infoWorkspace}`}>
    <header className={styles.heading}><div><h1>{trip?'Thông tin khung chuyến':'Tạo khung chuyến'}</h1>{trip?.tripCode&&<p className={styles.muted}>{trip.tripCode}</p>}</div><Link to={listHref(root)}>Về danh sách</Link></header><TripSteps stage="info" tripId={trip?.tripId}/>
    {!full&&<Notice title={trip?'Phạm vi chỉnh sửa hiện có':'Chức năng tạo đang chờ cập nhật'} tone="warning">{trip?'Chế độ hiện tại chỉ lưu tên và giới thiệu. Thời lượng, nhiều miền/quốc gia của biểu mẫu mới chưa có hợp đồng lưu đầy đủ.':'Chưa thể tạo khung chuyến ở đây. Bạn có thể quay lại danh sách và mở lịch trình của chuyến đã có.'}</Notice>}
    {!permitted&&<Notice title="Chỉ xem thông tin chuyến">Tài khoản hoặc trạng thái chuyến hiện tại không cho phép chỉnh sửa.</Notice>}
    {trip?.durationIssue&&<Notice title="Cần đối soát thời lượng" tone="warning">{trip.durationIssue}</Notice>}{locked&&<Notice title="Thời lượng đã khóa">Chuyến đi có mẫu đã chốt nên không thể đổi số ngày. Nếu cần đổi thời lượng, hãy <Link to={`${root}/new`}>tạo khung chuyến mới</Link>.</Notice>}
    {recovery&&<OperationRecovery operation={operation} onClose={()=>setRecovery(false)}/>}<Panel><form id="trip-info" className={styles.single} onSubmit={e=>void save(e)} noValidate>
      <section className={styles.infoSection} aria-label="Tên và giới thiệu khung chuyến">
      <Field htmlFor="trip-name" label="Tên khung chuyến *" error={show('name')}><input id="trip-name" value={form.name} maxLength={200} required disabled={!permitted||busy} aria-invalid={Boolean(show('name'))} onBlur={()=>setTouched(t=>({...t,name:true}))} onChange={e=>change('name',e.target.value)}/></Field>
      <Field htmlFor="trip-description" label="Giới thiệu (tùy chọn)"><textarea id="trip-description" rows={3} value={form.description} disabled={!permitted||busy} onChange={e=>change('description',e.target.value)}/></Field>
      </section>
      <div className={styles.infoColumns}><section className={styles.infoSection} aria-labelledby="trip-scope-heading">
        <h3 id="trip-scope-heading">Phạm vi hành trình</h3>
      <Field htmlFor="trip-scope" label="Phạm vi *" error={show('scope')}><select id="trip-scope" value={form.scope} disabled={!permitted||busy||(!full&&Boolean(trip))} aria-invalid={Boolean(show('scope'))} onBlur={()=>setTouched(t=>({...t,scope:true}))} onChange={e=>change('scope',e.target.value as TripInfo['scope'])}><option value="">Chọn phạm vi</option><option value="DOMESTIC">Trong nước</option><option value="INTERNATIONAL">{businessCopy('source.scope.INTERNATIONAL')}</option></select></Field>
      {form.scope&&<fieldset disabled={!permitted||busy||!full}><legend>{form.scope==='DOMESTIC'?'Chọn các miền *':'Chọn quốc gia/vùng lãnh thổ *'}</legend><CatalogChoices catalog={geography} values={form.scope==='DOMESTIC'?form.regionIds:form.countryCodes} onChange={values=>change(form.scope==='DOMESTIC'?'regionIds':'countryCodes',values)}/>{show(form.scope==='DOMESTIC'?'regions':'countries')&&<p className={styles.error} role="alert">{show(form.scope==='DOMESTIC'?'regions':'countries')}</p>}</fieldset>}
      {scopeChanged&&<section aria-label="Đối chiếu cảng khi đổi phạm vi">{(scopeData.loading||portCatalog.loading)?<Loading label="Đang đối chiếu các lần ghé cảng…"/>:(scopeData.error||portCatalog.error)?<Notice title="Chưa đối chiếu được phạm vi" tone="warning">{scopeData.error?.message||portCatalog.error}<Button type="button" tone="secondary" onClick={()=>{scopeData.retry();portCatalog.retry()}}>Thử lại</Button></Notice>:Boolean(scopeData.data?.length)&&<Notice title="Các lần ghé cần xử lý trước khi đổi phạm vi" tone="warning"><ul>{scopeData.data?.map((issue,index)=><li key={issue.clientKey+':'+index}>{issue.message}</li>)}</ul><Link to={root+'/'+trip!.tripId+'/schedule'}>Mở lịch trình để xử lý</Link></Notice>}</section>}
      </section>
      <section className={styles.infoSection} aria-labelledby="trip-duration-heading">
        <h3 id="trip-duration-heading">Thời lượng</h3>
      {(() => {
        const durationOptions = durations.data.filter(item => supportedDuration(item.id))
        const effectiveOptions = durationOptions
        const fallbackBand = form.durationBand || (trip ? (trip.durationDays <= 2 ? 'SHORT' : 'LONG') : '')
        return <Field htmlFor="trip-band" label="Thời lượng *" error={durations.error||show('durationBand')}><select id="trip-band" value={fallbackBand} disabled={!permitted||busy||locked||(durations.loading&&!trip)||Boolean(durations.error)||(gateway.mode==='api'&&Boolean(trip))} aria-invalid={Boolean(show('durationBand'))} onBlur={()=>setTouched(t=>({...t,durationBand:true}))} onChange={e=>change('durationBand',e.target.value as TripInfo['durationBand'])}><option value="">{durations.loading&&!trip?'Đang tải thời lượng…':'Chọn thời lượng'}</option>{effectiveOptions.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}</select>{durations.error&&<Button type="button" tone="text" onClick={durations.retry}>Tải lại thời lượng</Button>}{gateway.mode==='api'&&trip&&!locked&&<small>Chuyến đang có giữ nhóm thời lượng để bảo toàn số ngày và nội dung. Chọn nhóm khác khi tạo chuyến mới.</small>}</Field>
      })()}
      {trip && <p className={styles.muted}>Hiện có {trip.durationDays} ngày.</p>}
      </section>
      </div><section className={styles.infoSection} aria-labelledby="trip-departure-window">
        <h3 id="trip-departure-window">Khung giờ khởi hành</h3>
        {windowLocked && <p className={styles.muted}>Khung giờ khởi hành đã khóa.</p>}
        <div className={styles.departureTimeFields}>
          {([
            ['earliestDeparture', 'Giờ khởi hành sớm nhất'],
            ['latestDeparture', 'Giờ khởi hành muộn nhất'],
          ] as const).map(([field, label]) => (
            <Time24Field
              key={field}
              id={'trip-' + field}
              label={requireWindow && !windowLocked ? label + ' *' : label}
              error={show(field)}
              value={form[field]}
              required={requireWindow && !windowLocked}
              disabled={!permitted || busy || windowLocked || !full}
              onBlur={() => setTouched(old => ({ ...old, [field]: true }))}
              onChange={val => change(field, val)}
            />
          ))}
        </div>
      </section>
      {trip&&!full&&<p className={styles.note}>Dữ liệu hiện có: {trip.durationDays} ngày · Phạm vi: {domainStatus('source.scope',trip.plannedScope??'')}.</p>}
      {error&&<Notice title="Chưa lưu được thông tin" tone="error">{error}<p>Bản nhập vẫn được giữ. Bạn có thể sửa rồi thử lại.</p>{trip&&<Button type="button" tone="secondary" onClick={()=>setCompare(true)}>Đối chiếu bản đã lưu</Button>}</Notice>}
      <div className={styles.formFooter}><Link to={listHref(root)}>Hủy</Link>{trip&&<Link to={`${root}/${trip.tripId}/schedule`}>Lịch trình</Link>}{permitted&&<Button type="submit" busy={busy} disabled={scopeBlocked||(!full&&!trip)||(full&&catalogBlocked)}>{busy?'Đang lưu…':!full?'Lưu tên và giới thiệu':'Lưu và lập lịch trình'}</Button>}</div>
    </form></Panel>{trip && <TripLifecycleTools trip={trip} disabled={dirty || busy} onChanged={setTrip} />}{compare&&trip&&<InfoConflictDialog trip={trip} local={form} onClose={()=>setCompare(false)} onReplace={server=>{setTrip(server);setBaseline(structuredClone(server.info));setForm(structuredClone(server.info));setCompare(false);setError('');setAttempted(false);setTouched({})}}/>}{guard.prompt}
  </div>
}
