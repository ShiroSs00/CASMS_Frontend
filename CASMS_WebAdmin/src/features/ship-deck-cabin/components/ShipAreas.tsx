import {useCallback,useRef,useState} from 'react'
import {useLocation,useSearchParams} from 'react-router'
import {ApiError,apiRequest,useReadQuery} from '@/shared/api'
import {useSessionAccess} from '@/shared/auth'
import {workspaceFromPathname} from '@/shared/routing'
import {Badge,Button,DataTable,Empty,Field,Loading,Notice,Panel} from '@/shared/ui'
import {readShipServiceAreas} from '../api/ship-areas-api'
import {shipDeckCabinApi} from '../api/ship-deck-cabin-api'
import {useFleetQuery} from '../hooks/useFleetQuery'
import {serviceAreaName,serviceType} from '@/shared/i18n/service-area-copy'
import {paginateFleet} from '../model/fleet-pagination'
import {preferredAreaDeck} from '../model/area-deck-selection'
import {FleetPagination} from './FleetPagination'
import {ShipAreaPosConfig} from './ShipAreaPosConfig'
import styles from './ShipAreas.module.css'

const areaKindLabel=(kind:string|null)=>kind?serviceType(kind):'Chưa phân loại'
const displayName=(area:{name:string|null;kind:string|null})=>serviceAreaName({name:area.name??areaKindLabel(area.kind),kind:area.kind??''})

type AreaUsageValue = 'OTHER' | 'SERVICE' | 'ACTIVITY_SPACE'
type AreaUsage = {
 id: string
 display_name: string | null
 area_usage: string
 deck_id: string | null
 cabin_id?: string | null
 model_status: string
 has_services: boolean
}
const AREA_USAGE_LABELS: Record<AreaUsageValue, string> = {
 OTHER: 'Chưa phân loại',
 SERVICE: 'Khu vực dịch vụ',
 ACTIVITY_SPACE: 'Khu vực hoạt động',
}
const areaUsageTone = (usage: string): 'success' | 'info' | 'neutral' =>
 usage === 'SERVICE' ? 'success' : usage === 'ACTIVITY_SPACE' ? 'info' : 'neutral'
const areaUsageLabel = (usage: string) =>
 usage in AREA_USAGE_LABELS ? AREA_USAGE_LABELS[usage as AreaUsageValue] : 'Chưa phân loại'

type AreaModel={shipModelId:string;shipId:string;status:string;version?:string|null;modelKey?:string|null;assetVersion?:string|null;createdAt:string}
const areaModelOptionLabel=(model:AreaModel)=>{
 const statusLabel=model.status==='READY'?'Sẵn sàng':'Bản nháp'
 const identity=[model.modelKey,model.assetVersion||model.version].filter(Boolean).join(' · ')
 return identity?`${statusLabel} · ${identity}`:statusLabel
}

function AreaUsageSetup({
 shipId,
 deckId,
 modelStatus,
 currentAreaIds,
 usagesVerified,
 canEditUsage,
 onSavingChange,
 query,
}:{
 shipId:string
 deckId:string
 modelStatus:string
 currentAreaIds:Set<string>
 usagesVerified:boolean
 canEditUsage:boolean
 onSavingChange?:(saving:boolean)=>void
 query:ReturnType<typeof useReadQuery<AreaUsage[]>>
}) {
 const root = '/ships/'+encodeURIComponent(shipId)+'/areas'
 const [areaId,setAreaId] = useState('')
 const [nextUsage,setNextUsage] = useState<AreaUsageValue>('SERVICE')
 const [saving,setSaving] = useState(false)
 const [error,setError] = useState('')
 const [success,setSuccess] = useState('')
 const lock = useRef(false)
 const areas = query.data?.filter(area=>currentAreaIds.has(area.id)&&area.deck_id===deckId&&!area.cabin_id&&['DRAFT','READY'].includes(area.model_status)) ?? []
 const editableAreas = canEditUsage ? areas.filter(area=>area.model_status===modelStatus) : []
 const activeArea = editableAreas.find(area=>area.id===areaId) ?? null
 const canMutate = usagesVerified && canEditUsage && !saving && !query.loading && !query.refreshing && !query.stale && !query.error

 async function updateUsage(targetAreaId:string,usage:AreaUsageValue) {
  if(lock.current||!canMutate||!editableAreas.some(area=>area.id===targetAreaId))return
  lock.current=true
  setSaving(true)
  onSavingChange?.(true)
  setError('')
  setSuccess('')
  try{
   await apiRequest(root+'/'+encodeURIComponent(targetAreaId)+'/usage',{method:'PUT',body:{usage}})
   setSuccess(`Đã cập nhật phân loại thành "${AREA_USAGE_LABELS[usage]}". Đang đồng bộ dữ liệu cấu hình khu vực.`)
   query.retry()
  }catch(reason){
   setError(reason instanceof ApiError?reason.message:reason instanceof Error?reason.message:'Chưa cập nhật được phân loại khu vực.')
  }finally{
   lock.current=false
   setSaving(false)
   onSavingChange?.(false)
  }
 }

 return <section className={styles.stack} aria-label="Phân loại mục đích sử dụng khu vực">
   <h3>Phân loại mục đích sử dụng khu vực</h3>
   {query.loading&&<Loading label="Đang tải phân loại khu vực trên boong…" />}
   {query.error&&<Notice title="Chưa tải được phân loại khu vực" tone="error"><Button onClick={query.retry}>Thử lại</Button></Notice>}
   {modelStatus==='READY'&&!canEditUsage&&<p>Phân loại trên mô hình Sẵn sàng chỉ được xem với tài khoản hiện tại.</p>}
   {canEditUsage&&editableAreas.length>0&&<>
     <div className={styles.filters} style={{alignItems:'end'}}>
       <Field htmlFor="ship-usage-area" label="Khu vực trên boong">
         <select
           id="ship-usage-area"
           value={activeArea?.id??''}
           disabled={!canMutate}
           onChange={event=>{
             const chosen=editableAreas.find(a=>a.id===event.target.value)
             setAreaId(event.target.value)
             if(chosen && (chosen.area_usage==='OTHER'||chosen.area_usage==='SERVICE'||chosen.area_usage==='ACTIVITY_SPACE')){
               setNextUsage(chosen.area_usage)
             }
             setError('')
             setSuccess('')
           }}
         >
           <option value="">Chọn khu vực để phân loại</option>
           {editableAreas.map(area=><option key={area.id} value={area.id}>{area.display_name??'Khu vực chưa đặt tên'} ({areaUsageLabel(area.area_usage)})</option>)}
         </select>
       </Field>
       <Field htmlFor="ship-usage-kind" label="Mục đích sử dụng">
         <select
           id="ship-usage-kind"
           value={nextUsage}
           disabled={!canMutate||!activeArea}
           onChange={event=>setNextUsage(event.target.value as AreaUsageValue)}
         >
           <option value="SERVICE">Khu vực dịch vụ</option>
           <option value="ACTIVITY_SPACE">Khu vực hoạt động</option>
           <option value="OTHER">Chưa phân loại</option>
         </select>
       </Field>
       <Button busy={saving} disabled={!canMutate||!activeArea||activeArea.area_usage===nextUsage} autoWidth onClick={()=>activeArea && void updateUsage(activeArea.id,nextUsage)}>
         Lưu phân loại
       </Button>
     </div>
   </>}
   {areas.length>0&&<ul style={{display:'grid',gap:'8px',listStyle:'none',padding:0,margin:0}}>
     {areas.map(area=><li key={area.id} style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:'12px',flexWrap:'wrap'}}>
       <span>{area.display_name??'Khu vực chưa đặt tên'}</span>
       <Badge label={areaUsageLabel(area.area_usage)} tone={areaUsageTone(area.area_usage)} />
     </li>)}
   </ul>}
   {query.data&&!query.loading&&areas.length===0&&<Empty title="Boong này chưa có khu vực không phải cabin để phân loại" />}
   {success&&<Notice title="Đã cập nhật phân loại" tone="success">{success}</Notice>}
   {error&&<Notice title="Chưa lưu được phân loại khu vực" tone="error">{error}</Notice>}
 </section>
}

export function ShipAreas({shipId,initialDeck=''}:{shipId:string;initialDeck?:string}) {
 const access=useSessionAccess()
 const {pathname}=useLocation()
 const isAdminWorkspace=workspaceFromPathname(pathname)==='admin'
 const [params,setParams]=useSearchParams()
 const requestedModel=params.get('shipModelId')??''
 const canReadModels=access.canDo('SHIP_MODEL_READ')
 const models=useReadQuery(`area-models:${access.userId}:${shipId}`,useCallback(async signal=>{
   if(!canReadModels)return [] as AreaModel[]
   const value=await apiRequest<AreaModel[]>('/ships/'+encodeURIComponent(shipId)+'/models',{signal})
   if(!Array.isArray(value)||value.some(model=>!model?.shipModelId||model.shipId!==shipId||typeof model.status!=='string'||!Number.isFinite(Date.parse(model.createdAt))))throw new Error('Chưa đối chiếu được phiên bản mô hình của tàu.')
   return value.filter(model=>['READY','DRAFT'].includes(model.status)).sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt))
 },[shipId,canReadModels]))
 const model=requestedModel?models.data?.find(value=>value.shipModelId===requestedModel)
   :models.data?.find(value=>value.status==='READY')??models.data?.find(value=>value.status==='DRAFT')
 const modelId=model?.shipModelId??''
 const [deck,setDeck]=useState(initialDeck),[search,setSearch]=useState(''),[kind,setKind]=useState(''),[page,setPage]=useState(1)
 const [lifecycleBusy,setLifecycleBusy]=useState(false),[lifecycleError,setLifecycleError]=useState(''),[lifecycleSuccess,setLifecycleSuccess]=useState('')
 const [classificationBusy,setClassificationBusy]=useState(false)
 const lifecycleLock=useRef(false)
 const loadDecks=useCallback((signal:AbortSignal)=>shipDeckCabinApi.listShipDecks(shipId,signal),[shipId])
 const decks=useFleetQuery(`area-decks:${shipId}`,loadDecks,access.canDo('DECK_READ'))
 const loadAreas=useCallback((signal:AbortSignal)=>modelId?readShipServiceAreas(shipId,signal,modelId):Promise.resolve([]),[shipId,modelId])
 const areas=useFleetQuery(`service-areas:${access.userId}:${shipId}:${modelId}`,loadAreas,Boolean(modelId)&&access.canDo('SHIP_CONFIGURATION_READ'))
 const canReadUsages=Boolean(modelId)&&access.canDo('SHIP_CONFIGURATION_READ')
 const usages=useReadQuery(`ship-area-usages:${access.userId}:${shipId}:${modelId}`,useCallback(signal=>canReadUsages
   ?apiRequest<AreaUsage[]>('/ships/'+encodeURIComponent(shipId)+'/areas/usages',{signal,query:{shipModelId:modelId}})
   :Promise.resolve([]),[shipId,modelId,canReadUsages]))
 const modelsVerified=canReadModels&&Boolean(models.data)&&!models.loading&&!models.refreshing&&!models.stale&&!models.error&&Boolean(model)
 const areasVerified=Boolean(modelId)&&access.canDo('SHIP_CONFIGURATION_READ')&&Boolean(areas.data)&&!areas.loading&&!areas.error
 const usagesVerified=modelsVerified&&areasVerified&&canReadUsages&&Boolean(usages.data)&&!usages.loading&&!usages.refreshing&&!usages.stale&&!usages.error&&!classificationBusy&&!lifecycleBusy
 const canActivateDraft=isAdminWorkspace&&access.roles.includes('ADMIN')&&access.canDo('SHIP_MODEL_PUBLISH')&&modelsVerified&&model?.status==='DRAFT'
 const canEditAreaUsage=model!=null&&isAdminWorkspace&&access.roles.includes('ADMIN')&&access.canDo('SHIP_MODEL_OBJECT_UPDATE')&&(model.status==='DRAFT'||(model.status==='READY'&&access.canDo('SHIP_MODEL_PUBLISH')))

 async function activateDraftModel() {
  if(!model||!canActivateDraft||lifecycleLock.current)return
  lifecycleLock.current=true
  setLifecycleBusy(true)
  setLifecycleError('')
  setLifecycleSuccess('')
  try{
   await apiRequest('/ships/'+encodeURIComponent(shipId)+'/models/'+encodeURIComponent(model.shipModelId)+'/activate',{method:'POST'})
   setLifecycleSuccess('Đã kích hoạt mô hình Sẵn sàng. Bạn có thể gắn dịch vụ và đăng ký máy POS cho các khu vực đã phân loại.')
   models.retry()
   usages.retry()
  }catch(reason){
   setLifecycleError(reason instanceof ApiError?reason.message:'Chưa kích hoạt được mô hình Sẵn sàng.')
  }finally{
   lifecycleLock.current=false
   setLifecycleBusy(false)
  }
 }
 const areaUsageById=new Map((usages.data??[]).map(item=>[item.id,item.area_usage]))
 const selected=decks.data?.find(value=>value.id===deck) ?? (!areas.loading&&!usages.loading
   ?preferredAreaDeck(decks.data??[],areas.data??[],usages.data??[]):undefined)
 const currentAreaIds=new Set((areas.data??[]).map(area=>area.id))
 const onDeck=areas.data?.filter(area=>area.deckId===selected?.id)??[]
 const term=search.normalize('NFD').replace(/\p{M}/gu,'').replace(/[đĐ]/g,'d').toLocaleLowerCase('vi').trim()
 const rows=onDeck.filter(area=>(!kind||area.kind===kind)&&(!term||`${displayName(area)} ${area.name??''} ${areaKindLabel(area.kind)}`.normalize('NFD').replace(/\p{M}/gu,'').replace(/[đĐ]/g,'d').toLocaleLowerCase('vi').includes(term)))
 const pagination=paginateFleet(rows,page,10)
 const kinds=[...new Set(onDeck.map(area=>area.kind).filter((value):value is string=>Boolean(value)))].sort()
 return <Panel title="Khu vực phục vụ theo boong">
  <div className={styles.stack}>
   {models.loading&&<Loading label="Đang tải phiên bản mô hình…"/>}
   {models.error&&<Notice title="Chưa đối chiếu được mô hình" tone="error"><Button onClick={models.retry}>Thử lại mô hình</Button></Notice>}
   {!canReadModels&&<Notice title="Chưa có quyền xem phiên bản mô hình" tone="warning">Liên hệ người quản lý quyền truy cập để đối chiếu mô hình trước khi thao tác khu vực.</Notice>}
   {models.data&&models.data.length===0&&<Empty title="Tàu chưa có mô hình sẵn sàng hoặc bản nháp để xem khu vực"/>}
   {models.data&&models.data.length>0&&<Field htmlFor="ship-area-model" label="Phiên bản mô hình" hint="Khu vực và phân loại bên dưới thuộc đúng phiên bản đang chọn."><select id="ship-area-model" value={modelId} disabled={models.stale} onChange={event=>{
     const next=new URLSearchParams(params);next.set('shipModelId',event.target.value);setParams(next,{replace:true});setDeck('');setSearch('');setKind('');setPage(1)
   }}>{!model&&<option value="">Không tìm thấy phiên bản được yêu cầu</option>}{models.data.map(value=><option key={value.shipModelId} value={value.shipModelId} title={areaModelOptionLabel(value)}>{areaModelOptionLabel(value)}</option>)}</select></Field>}
   {requestedModel&&!model&&!models.loading&&!models.error&&<Notice title="Phiên bản không thuộc danh sách đang quản lý" tone="warning"><Button onClick={()=>{const next=new URLSearchParams(params);next.delete('shipModelId');setParams(next,{replace:true});setDeck('')}}>Dùng mô hình hiện hành</Button></Notice>}
   {model&&<>
   {canActivateDraft&&(
    <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:'12px',flexWrap:'wrap'}}>
     <span>Trạng thái phiên bản mô hình: <strong>Bản nháp</strong></span>
     <Button size="compact" autoWidth busy={lifecycleBusy} disabled={classificationBusy} onClick={()=>void activateDraftModel()}>
      Kích hoạt mô hình Sẵn sàng
     </Button>
    </div>
   )}
   {lifecycleSuccess&&<Notice title="Đã cập nhật phiên bản mô hình" tone="success">{lifecycleSuccess}</Notice>}
   {lifecycleError&&<Notice title="Không thể chuyển trạng thái mô hình" tone="error">{lifecycleError}</Notice>}
   <div className={styles.deckPicker}><Field htmlFor="service-area-deck" label="Boong"><select id="service-area-deck" value={selected?.id??''} disabled={decks.loading||areas.loading||usages.loading||!decks.data?.length} onChange={event=>{setDeck(event.target.value);setSearch('');setKind('');setPage(1)}}>{!selected&&<option value="">{decks.loading||areas.loading||usages.loading?'Đang đối chiếu boong…':'Chưa có boong'}</option>}{decks.data?.map(value=><option key={value.id} value={value.id}>Boong {value.number} · {value.name}</option>)}</select></Field></div>
   {usages.loading&&<Loading label="Đang đối chiếu phân loại khu vực…"/>}
   {usages.error&&<Notice title="Chưa đối chiếu được phân loại khu vực" tone="error"><Button onClick={usages.retry}>Thử lại phân loại</Button></Notice>}
   {selected&&isAdminWorkspace&&access.roles.includes('ADMIN')&&access.canDo('SHIP_MODEL_OBJECT_UPDATE')&&<AreaUsageSetup key={`${modelId}:${selected.id}`} shipId={shipId} deckId={selected.id} modelStatus={model.status} currentAreaIds={currentAreaIds} usagesVerified={usagesVerified} canEditUsage={canEditAreaUsage} onSavingChange={setClassificationBusy} query={usages}/>}
   {model.status==='READY'&&isAdminWorkspace&&access.canDo('POS_MANAGE')&&<ShipAreaPosConfig key={modelId} shipId={shipId} modelId={modelId} deckId={selected?.id??''} areasOnDeck={onDeck} allAreas={areas.data??[]} areaUsageById={areaUsageById} usagesVerified={usagesVerified}/>}
   {model.status==='DRAFT'&&<p>Bản nháp dùng để phân loại mục đích sử dụng khu vực. Sau khi lưu phân loại, kích hoạt mô hình Sẵn sàng để gắn dịch vụ và đăng ký POS.</p>}
   {decks.error&&<Notice title="Không tải được danh sách boong" tone="error">{decks.error}</Notice>}
   {!access.canDo('DECK_READ')&&<Empty title="Chưa có quyền xem boong"/>}
   {!decks.loading&&!decks.error&&decks.data?.length===0&&<Empty title="Tàu chưa có boong"/>}
   {selected&&areas.loading&&!areas.data&&<Loading label="Đang tải khu vực dịch vụ…"/>}
   {selected&&areas.error&&<Notice title="Không tải được khu vực dịch vụ" tone="error">{areas.error}</Notice>}
   {selected&&areas.data&&<>
    <div className={styles.filters} style={{ alignItems: 'end' }}>
     <Field htmlFor="service-area-search" label="Tìm khu vực dịch vụ"><input id="service-area-search" type="search" value={search} placeholder="Tên khu vực dịch vụ" onChange={event=>{setSearch(event.target.value);setPage(1)}}/></Field>
     <Field htmlFor="service-area-kind" label="Loại khu vực dịch vụ"><select id="service-area-kind" value={kind} onChange={event=>{setKind(event.target.value);setPage(1)}}><option value="">Tất cả loại</option>{kinds.map(value=><option key={value} value={value}>{areaKindLabel(value)}</option>)}</select></Field>
     {(search||kind)&&<Button tone="secondary" size="compact" autoWidth onClick={()=>{setSearch('');setKind('');setPage(1)}}>Xóa lọc</Button>}
    </div>
    {rows.length?<div className={styles.areaTable}><DataTable label="Danh sách khu vực dịch vụ" headers={['Tên khu vực dịch vụ','Loại khu vực dịch vụ']}>
      {pagination.items.map(area=><tr key={area.id}><th scope="row">{displayName(area)}</th><td>{areaKindLabel(area.kind)}</td></tr>)}
    </DataTable></div>:<Empty title={onDeck.length?'Không có khu vực dịch vụ phù hợp':'Boong chưa có khu vực dịch vụ'}/>}
    {rows.length > 0 && <FleetPagination pagination={pagination} onChange={setPage} label="khu vực"/>}
   </>}
   </>}
  </div>
 </Panel>
}
