import { businessCopy, domainStatus } from '@/shared/i18n/business-copy'
import { useCallback, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useReadQuery } from '@/shared/api'
import { Badge, Button, Field, Loading, Notice, Panel } from '@/shared/ui'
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
    <header className={styles.heading}><div><h1>{trip?'Thông tin khung chuyến':'Tạo khung chuyến'}</h1><div className={styles.editorMeta}>{trip?.tripCode&&<span>{trip.tripCode}</span>}{permitted&&<Badge tone={dirty?'warning':'neutral'} label={dirty?'Có thay đổi chưa lưu':trip?'Đã đồng bộ bản lưu':'Bản nháp mới'}/>}</div></div><Link to={listHref(root)}>Về danh sách</Link></header><TripSteps stage="info" tripId={trip?.tripId}/>
    {!full&&<Notice title={trip?'Phạm vi chỉnh sửa hiện có':'Chức năng tạo đang chờ cập nhật'} tone="warning">{trip?'Chế độ hiện tại chỉ lưu tên và giới thiệu. Thời lượng, nhiều miền/quốc gia của biểu mẫu mới chưa có hợp đồng lưu đầy đủ.':'Chưa thể tạo khung chuyến ở đây. Bạn có thể quay lại danh sách và mở lịch trình của chuyến đã có.'}</Notice>}
    {!permitted&&<Notice title="Chỉ xem thông tin chuyến">Tài khoản hoặc trạng thái chuyến hiện tại không cho phép chỉnh sửa.</Notice>}
    {trip?.durationIssue&&<Notice title="Cần đối soát thời lượng" tone="warning">{trip.durationIssue}</Notice>}{locked&&<Notice title="Thời lượng đã khóa">Chuyến đi có mẫu đã chốt nên không thể đổi số ngày. Nếu cần đổi thời lượng, hãy <Link to={`${root}/new`}>tạo khung chuyến mới</Link>.</Notice>}
    {recovery&&<OperationRecovery operation={operation} onClose={()=>setRecovery(false)}/>}<Panel><form id="trip-info" className={styles.infoForm} onSubmit={e=>void save(e)} noValidate>
      <section className={styles.infoSectionBlock} aria-labelledby="trip-identity-heading">
        <div className={styles.infoSectionHeader}>
          <h2 id="trip-identity-heading">1. Tên và giới thiệu khung chuyến</h2>
        </div>
        <Field htmlFor="trip-name" label="Tên khung chuyến *" error={show('name')}>
          <input id="trip-name" value={form.name} maxLength={200} required disabled={!permitted||busy} aria-invalid={Boolean(show('name'))} onBlur={()=>setTouched(t=>({...t,name:true}))} onChange={e=>change('name',e.target.value)}/>
        </Field>
        <Field htmlFor="trip-description" label="Giới thiệu (tùy chọn)">
          <textarea id="trip-description" rows={3} value={form.description} disabled={!permitted||busy} onChange={e=>change('description',e.target.value)}/>
        </Field>
      </section>

      <section className={styles.infoSectionBlock} aria-labelledby="trip-scope-duration-heading">
        <div className={styles.infoSectionHeader}>
          <h2 id="trip-scope-duration-heading">2. Phạm vi và thời lượng</h2>
        </div>
        <div className={styles.scopeDurationGrid}>
          <div className={styles.infoSection}>
            <Field htmlFor="trip-scope-domestic" label="Phạm vi hành trình *" error={show('scope')}>
              <div
                className={styles.segmentedGroup}
                role="radiogroup"
                aria-label="Phạm vi hành trình"
                aria-invalid={Boolean(show('scope'))}
              >
                {([
                  ['DOMESTIC', 'Trong nước'],
                  ['INTERNATIONAL', businessCopy('source.scope.INTERNATIONAL')],
                ] as const).map(([value, label]) => {
                  const scopeDisabled = !permitted || busy || (!full && Boolean(trip))
                  const selected = form.scope === value
                  return (
                    <label
                      key={value}
                      className={styles.segmentedOption}
                      data-selected={selected}
                      data-disabled={scopeDisabled}
                    >
                      <input
                        id={value === 'DOMESTIC' ? 'trip-scope-domestic' : 'trip-scope-international'}
                        type="radio"
                        name="trip-scope"
                        value={value}
                        checked={selected}
                        disabled={scopeDisabled}
                        aria-invalid={Boolean(show('scope'))}
                        onBlur={() => setTouched(t => ({ ...t, scope: true }))}
                        onChange={() => {
                          setTouched(t => ({ ...t, scope: true }))
                          change('scope', value)
                        }}
                      />
                      <span>{label}</span>
                    </label>
                  )
                })}
              </div>
            </Field>
            {form.scope && (
              <fieldset disabled={!permitted||busy||!full}>
                <legend>{form.scope==='DOMESTIC'?'Các miền áp dụng *':'Quốc gia / vùng lãnh thổ áp dụng *'}</legend>
                <CatalogChoices
                  catalog={geography}
                  values={form.scope==='DOMESTIC'?form.regionIds:form.countryCodes}
                  disabled={!permitted||busy||!full}
                  onChange={values=>change(form.scope==='DOMESTIC'?'regionIds':'countryCodes',values)}
                />
                {show(form.scope==='DOMESTIC'?'regions':'countries')&&<p className={styles.error} role="alert">{show(form.scope==='DOMESTIC'?'regions':'countries')}</p>}
              </fieldset>
            )}
            {scopeChanged&&<section aria-label="Đối chiếu cảng khi đổi phạm vi">{(scopeData.loading||portCatalog.loading)?<Loading label="Đang đối chiếu các lần ghé cảng…"/>:(scopeData.error||portCatalog.error)?<Notice title="Chưa đối chiếu được phạm vi" tone="warning">{scopeData.error?.message||portCatalog.error}<Button type="button" tone="secondary" onClick={()=>{scopeData.retry();portCatalog.retry()}}>Thử lại</Button></Notice>:Boolean(scopeData.data?.length)&&<Notice title="Các lần ghé cần xử lý trước khi đổi phạm vi" tone="warning"><ul>{scopeData.data?.map((issue,index)=><li key={issue.clientKey+':'+index}>{issue.message}</li>)}</ul><Link to={root+'/'+trip!.tripId+'/schedule'}>Mở lịch trình để xử lý</Link></Notice>}</section>}
          </div>

          <div className={styles.infoSection}>
            {(() => {
              const durationOptions = durations.data.filter(item => supportedDuration(item.id))
              const fallbackBand = form.durationBand || (trip ? (trip.durationDays <= 2 ? 'SHORT' : 'LONG') : '')
              const durationDisabled = !permitted || busy || locked || (durations.loading && !trip) || Boolean(durations.error) || (gateway.mode === 'api' && Boolean(trip))
              const durationError = durations.error || show('durationBand')
              return (
                <Field htmlFor="trip-band-SHORT" label="Nhóm thời lượng *" error={durationError}>
                  {durations.loading && !durationOptions.length ? (
                    <Loading label="Đang tải danh mục thời lượng…" />
                  ) : durationOptions.length > 0 ? (
                    <div
                      className={styles.durationCards}
                      role="radiogroup"
                      aria-label="Nhóm thời lượng"
                      aria-invalid={Boolean(durationError)}
                    >
                      {durationOptions.map(item => {
                        const selected = fallbackBand === item.id
                        const rangeHint = item.minDays != null && item.maxDays != null
                          ? `${item.minDays}–${item.maxDays} ngày`
                          : undefined
                        return (
                          <label
                            key={item.id}
                            className={styles.durationCard}
                            data-selected={selected}
                            data-disabled={durationDisabled}
                          >
                            <input
                              id={`trip-band-${item.id}`}
                              type="radio"
                              name="trip-duration-band"
                              value={item.id}
                              checked={selected}
                              disabled={durationDisabled}
                              aria-invalid={Boolean(durationError)}
                              onBlur={() => setTouched(t => ({ ...t, durationBand: true }))}
                              onChange={() => {
                                setTouched(t => ({ ...t, durationBand: true }))
                                change('durationBand', item.id as TripInfo['durationBand'])
                              }}
                            />
                            <strong>{item.label}</strong>
                            {rangeHint && <small>{rangeHint}</small>}
                          </label>
                        )
                      })}
                    </div>
                  ) : (
                    <p className={styles.muted}>Chưa có nhóm thời lượng hỗ trợ từ danh mục máy chủ.</p>
                  )}
                  {durations.error && <Button type="button" tone="text" onClick={durations.retry}>Tải lại thời lượng</Button>}
                  {gateway.mode === 'api' && trip && !locked && (
                    <small className={styles.muted}>Chuyến đang có giữ nguyên nhóm thời lượng để bảo toàn số ngày và nội dung ({trip.durationDays} ngày).</small>
                  )}
                  {trip && locked && <small className={styles.muted}>Hiện có {trip.durationDays} ngày (đã khóa cấu trúc).</small>}
                </Field>
              )
            })()}
          </div>
        </div>
      </section>

      <section className={styles.infoSectionBlock} aria-labelledby="trip-departure-window">
        <div className={styles.infoSectionHeader}>
          <h2 id="trip-departure-window">3. Khung giờ khởi hành</h2>
          <p>
            {windowLocked
              ? 'Khung giờ khởi hành đã khóa do chuyến đã có phiên bản chốt hoặc đang xử lý.'
              : 'Khung giờ khởi hành (giờ Việt Nam) được dùng làm giới hạn giờ xuất bến cho các chuyến khởi hành tạo từ khung chuyến này.'}
          </p>
        </div>
        <div className={styles.departureTimeFields}>
          {([
            ['earliestDeparture', 'Giờ khởi hành sớm nhất'],
            ['latestDeparture', 'Giờ khởi hành muộn nhất'],
          ] as const).map(([field, label]) => (
            <Time24Field
              key={field}
              variant="planning"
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
