import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { PermissionLink as Link } from '@/shared/ui'
import { useSessionAccess } from '@/shared/auth'
import { apiRequest, ApiError, useReadQuery } from '@/shared/api'
import { designNumber } from '@/shared/lib/design-number'
import { Badge, Button, ButtonLink, DataTable, Empty, Field, Loading, Notice, PageHeader, Panel, TechnicalDetails } from '@/shared/ui'
import { AdminShell } from '@/shared/ui/admin-shell'
import { viewerApi } from './api'
import { ModelCanvas } from './ModelCanvas'
import { cabinDeckLabel, serviceName, serviceType, cabinTypes, selectedAreas, selectedCabins, viewerErrorText, type Area, type AssetInfo, type Cabin, type Manifest, type ShipChoice } from './model'
import styles from './Viewer.module.css'
import {BleSetup} from './BleSetup'
import { PublicDisclosurePanel } from './PublicDisclosurePanel'
import { storedAssetPath, type StoredDesignAsset } from '@/shared/lib/stored-design-asset'

function Failure({error,retry,localized=false}:{error:Error;retry:()=>void;localized?:boolean}) { const text=localized?viewerErrorText(error.message):error.message;return <Notice title="Chưa tải được dữ liệu" tone="error">{text}<Button tone="text" onClick={retry}>Thử lại</Button>{text!==error.message&&<TechnicalDetails label="Chi tiết lỗi" entries={[["Thông tin chẩn đoán",error.message]]}/>}</Notice> }
function Facts({rows,localized=false}:{rows:Array<[string, string | number | undefined]>;localized?:boolean}) {return <dl className={styles.facts}>{rows.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{typeof value==='number'&&localized?designNumber(value):value??'Chưa cung cấp'}</dd></div>)}</dl>}
function CabinDetails({cabin,manifest,localized=false}:{cabin:Cabin;manifest:Manifest;localized?:boolean}) {return <><div className={styles.detailTitle}><h2>Phòng {cabin.cabinNumber}</h2><Badge label={cabinTypes[cabin.cabinType]??'Hạng phòng chưa có nhãn'}/></div><Facts localized={localized} rows={[
  ['Boong',cabinDeckLabel(manifest,cabin.deckId)],['Sức chứa',cabin.capacity!=null?`${localized?designNumber(cabin.capacity):cabin.capacity} khách`:undefined],['Hạng phòng',cabin.gradeName],['Phòng hỗ trợ người khuyết tật',cabin.isAccessible==null?undefined:cabin.isAccessible?'Có':'Không'],['Diện tích',cabin.areaSquareMetres!=null?`${localized?designNumber(cabin.areaSquareMetres):cabin.areaSquareMetres} m²`:undefined]
  ]}/></>}
type AreaUsage = {
  id: string
  area_usage: string
  model_status: string
  has_services: boolean
  cabin_id?: string | null
}

function AreaActivityUsage({ship,model,areaId}:{ship:string;model:string;areaId:string}) {
  const access = useSessionAccess()
  const canRead = access.has('SHIP_CONFIGURATION_READ') || (access.roles.includes('CRUISE_MANAGER') && access.has('CRUISE_UPDATE_DRAFT'))
  const canUpdate = access.roles.includes('ADMIN') && access.has('SHIP_MODEL_OBJECT_UPDATE')
  const root = '/ships/'+encodeURIComponent(ship)+'/areas'
  const query = useReadQuery('viewer-area-usage:'+access.userId+':'+ship+':'+model,
    useCallback(signal=>canRead ? apiRequest<AreaUsage[]>(root+'/usages',{signal,query:model?{shipModelId:model}:undefined}) : Promise.resolve([]),[canRead,root,model]))
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const lock = useRef(false)
  const area = query.data?.find(item=>item.id===areaId)
  const eligible = area && area.model_status==='DRAFT' && !area.cabin_id && !area.has_services
  async function configure() {
    if(!canUpdate||!eligible||query.loading||query.error||lock.current)return
    lock.current=true
    setBusy(true)
    setError('')
    try {
      await apiRequest(root+'/'+encodeURIComponent(areaId)+'/usage',{method:'PUT',body:{usage:'ACTIVITY_SPACE'}})
      query.retry()
    } catch(reason) {
      setError(reason instanceof Error?reason.message:'Chưa lưu được mục đích sử dụng.')
    } finally {
      setBusy(false)
      lock.current=false
    }
  }
  if(!canRead)return null
  return <section className={styles.serviceContents}>
    <h3>Mục đích sử dụng</h3>
    {query.loading&&<Loading label="Đang kiểm tra khu vực…" />}
    {query.error&&<Notice title="Chưa đọc được mục đích sử dụng" tone="error"><Button onClick={query.retry}>Thử lại</Button></Notice>}
    {area&&<>
      <p>{area.area_usage==='ACTIVITY_SPACE' ? 'Khu vực hoạt động' : area.area_usage==='SERVICE' ? 'Khu vực phục vụ dịch vụ' : 'Chưa phân loại mục đích sử dụng'}</p>
      {area.has_services&&area.area_usage!=='ACTIVITY_SPACE'&&<p>Khu vực đang được gán dịch vụ. Quản lý tàu cần gỡ phân công dịch vụ trước khi dùng cho hoạt động.</p>}
      {canUpdate&&eligible&&area.area_usage!=='ACTIVITY_SPACE'&&
        <Button tone="secondary" busy={busy} disabled={query.loading} onClick={()=>void configure()}>Đặt làm khu vực hoạt động</Button>}
    </>}
    {query.data&&!query.loading&&!area&&<p>Chưa tìm thấy cấu hình sử dụng của khu vực này.</p>}
    {error&&<Notice title="Chưa cập nhật được khu vực" tone="error">{error}</Notice>}
  </section>
}

function AreaDetails({area,manifest}:{area:Area;manifest:Manifest}) {
  return <><div className={styles.detailTitle}><h2>{serviceName(area)}</h2><Badge label={serviceType(area.kind)}/></div><Facts rows={[
    ['Loại dịch vụ',serviceType(area.kind)],['Boong',`${area.deckNumber} · ${[...manifest.decks,...manifest.serviceDecks??[]].find(d=>d.id===area.deckId)?.name??''}`]
  ]}/>{Boolean(area.interiorDetails?.length)&&<section className={styles.serviceContents}><h3>Tiện ích</h3><ul>{area.interiorDetails?.map(detail=><li key={detail}>{detail}</li>)}</ul></section>}</>
}
type ShipMappings = { decks: ReadonlySet<string>; cabins: ReadonlySet<string> }
function Explore({ ship, model, manifest, mappings, sourcePath, designWorkspace = false, summary }: {
  ship: string; model: string; manifest: Manifest; mappings?: ShipMappings; sourcePath?: (file: string) => string; designWorkspace?: boolean; summary?:ReactNode
}) {
  const [params,setParams]=useSearchParams()
  const [localDeck,setDeck]=useState(''),[localCabin,setCabin]=useState(''),[localArea,setArea]=useState(''),[localAreaSearch,setAreaSearch]=useState(''),[localSearch,setSearch]=useState(''),[localFull,setFull]=useState(false),[localList,setList]=useState<'rooms'|'services'>('rooms')
  const decks=[...manifest.decks,...manifest.serviceDecks??[]]
  const deckId=designWorkspace ? decks.find(d=>d.id===params.get('designDeck'))?.id??'' : localDeck
  const cabinId=designWorkspace ? manifest.cabins.find(c=>c.id===params.get('designCabin')&&c.deckId===deckId)?.id??'' : localCabin
  const areaId=designWorkspace ? manifest.areas?.find(a=>a.id===params.get('designArea')&&a.deckId===deckId)?.id??'' : localArea
  const search=designWorkspace?params.get('designRoomQ')??'':localSearch,areaSearch=designWorkspace?params.get('designAreaQ')??'':localAreaSearch
  const full=designWorkspace?params.get('designFull')==='true':localFull,list=designWorkspace?(params.get('designList')==='services'?'services':'rooms'):localList
  const remember=(values:Record<string,string>)=>{if(designWorkspace)setParams(current=>{const next=new URLSearchParams(current);for(const [key,value]of Object.entries(values)){if(value)next.set(key,value);else next.delete(key)}return next},{replace:true,preventScrollReset:true,flushSync:true})}
  const deck=decks.find(d=>d.id===deckId),cabin=manifest.cabins.find(c=>c.id===cabinId)
  const cabins=selectedCabins(manifest,deckId,search)
  const areas=selectedAreas(manifest,deckId,areaSearch),area=manifest.areas?.find(a=>a.id===areaId)
  const file=deck?.asset??(full?manifest.assets.full:manifest.assets.exterior??manifest.assets.full)
  const chooseDeck=(id:string)=>{setDeck(id);setCabin('');setArea('');setSearch('');setAreaSearch('');setList('rooms');remember({designDeck:id,designCabin:'',designArea:'',designRoomQ:'',designAreaQ:'',designList:''})}
  const chooseCabin=(value:Cabin)=>{setCabin(value.id);setArea('');setList('rooms');setDeck(value.deckId);remember({designDeck:value.deckId,designCabin:value.id,designArea:'',designList:''})}
  const chooseArea=(value:Area)=>{setArea(value.id);setCabin('');setList('services');setDeck(value.deckId);remember({designDeck:value.deckId,designArea:value.id,designCabin:'',designList:'services'})}
  const deckControl=<Field htmlFor="structure-deck" label="Boong"><select id="structure-deck" title={deck?`Boong ${deck.number} · ${deck.name}`:undefined} value={deckId} onChange={event=>chooseDeck(event.target.value)}><option value="">{designWorkspace?`Toàn tàu (${decks.length} boong${manifest.serviceDecks?.length?', gồm boong dịch vụ':''})`:'Toàn tàu'}</option>{[...decks].sort((a,b)=>a.number-b.number).map(d=><option key={d.id} value={d.id}>Boong {d.number} · {d.name}</option>)}</select></Field>
  const fullControl=!deck&&<label className={styles.toggle}><input type="checkbox" checked={full} onChange={event=>{setFull(event.target.checked);remember({designFull:event.target.checked?'true':''})}}/>Toàn bộ cấu trúc</label>
  const pick=(name:string)=>{const found=manifest.cabins.find(c=>c.nodeName===name);if(found){chooseCabin(found);return}const foundArea=manifest.areas?.find(a=>a.nodeName===name);if(foundArea)chooseArea(foundArea)}
  return <div className={`${styles.workspace} ${styles.vesselWorkspace} ${designWorkspace ? styles.designWorkspace : ''}`} data-has-deck={Boolean(deck)} data-has-object={Boolean(cabin||area)}>
    {designWorkspace&&<div className={styles.workspaceControls}>{summary}{deckControl}{fullControl}</div>}
    {(!designWorkspace||deck)&&<aside className={styles.structure} aria-label="Cấu trúc tàu"><div className={styles.panelLabel}><h2>{designWorkspace?`Boong ${deck?.number}`:'Cấu trúc tàu'}</h2></div>{designWorkspace&&deck&&<p className={styles.deckIdentity}>{deck.name}</p>}
      {!designWorkspace&&deckControl}
      {deck&&<><div className={styles.listSwitch} aria-label="Danh sách trên tàu"><button type="button" aria-pressed={list==='rooms'} onClick={()=>{setList('rooms');remember({designList:''})}}>Phòng</button><button type="button" aria-pressed={list==='services'} onClick={()=>{setList('services');remember({designList:'services'})}}>Khu vực dịch vụ</button></div>
      {list==='services'&&<>      <div className={styles.cabinHeading}><h3>Khu vực dịch vụ</h3><input type="search" aria-label="Tìm khu vực dịch vụ trên tàu" value={areaSearch} placeholder="Tên hoặc loại khu vực dịch vụ" onChange={event=>{setAreaSearch(event.target.value);remember({designAreaQ:event.target.value})}}/></div>
      <div className={`${styles.cabinList} ${styles.areaList}`} aria-label="Khu vực dịch vụ trên tàu">{areas.map(value=><button type="button" key={value.id} aria-pressed={areaId===value.id} onClick={()=>chooseArea(value)}><strong>{serviceName(value)}</strong></button>)}{!areas.length&&<p className={styles.note}>{manifest.areas===undefined?'Chưa có khu vực dịch vụ.':areaSearch?'Không có khu vực dịch vụ khớp tìm kiếm.':'Chưa có khu vực dịch vụ.'}</p>}</div>
</>}
      {list==='rooms'&&<>      <div className={styles.cabinHeading}><h3>Phòng</h3><input type="search" aria-label="Tìm phòng" value={search} placeholder="Số phòng hoặc loại phòng" onChange={event=>{setSearch(event.target.value);remember({designRoomQ:event.target.value})}}/></div>
      <div className={styles.cabinList} aria-label="Cabin trên boong">{cabins.map(value=><button type="button" key={value.id} aria-pressed={cabinId===value.id} onClick={()=>chooseCabin(value)}><strong>{value.cabinNumber}</strong><small>{cabinTypes[value.cabinType] ?? 'Chưa có hạng'} · {value.capacity} khách</small></button>)}{!cabins.length&&<p className={styles.note}>Không tìm thấy phòng.</p>}</div></>}
      </>}
    </aside>}
    <div className={styles.sceneColumn}>{!designWorkspace&&<div className={styles.sceneHeading}><div><h2>{deck ? `Boong ${deck.number} — ${deck.name}` : manifest.name}</h2></div>{fullControl}</div>}

      {file?<ModelCanvas key={`${model}:${file}`} workspace={designWorkspace} sourcePath={sourcePath?.(file)} ship={ship} model={model} file={file} autoFocusSelection selectionLabel={(area?serviceName(area):undefined)??(cabin?`Phòng ${cabin.cabinNumber}`:deck?.name)} selectionContext={deck?`Boong ${deck.number} · ${deck.name}`:undefined} selected={area?.nodeName??cabin?.nodeName??deck?.nodeName??''} onPick={pick}/>:<Notice title="Chưa có sơ đồ 3D" tone="warning">Không có dữ liệu hiển thị.</Notice>}
      {!designWorkspace&&<div className={styles.sceneLegend}><span><i/> {area?'Khu vực dịch vụ được chọn':cabin?'Phòng được chọn':'Đối tượng được chọn'}</span></div>}
    </div>
    {(!designWorkspace||deck)&&<aside className={styles.inspector} aria-label="Chi tiết đối tượng">{area?<><button type="button" className={styles.clearSelection} onClick={()=>{setArea('');remember({designArea:''})}}>← Thông tin boong</button><AreaDetails area={area} manifest={manifest}/>{ship && <AreaActivityUsage key={area.id} ship={ship} model={model} areaId={area.id}/>}</>:cabin?<><button type="button" className={styles.clearSelection} onClick={()=>{setCabin('');remember({designCabin:''})}}>← Thông tin boong</button><CabinDetails cabin={cabin} manifest={manifest} localized={designWorkspace}/></>:<><div className={styles.detailTitle}><h2>{deck ? 'Thông tin boong' : 'Thông số tàu'}</h2></div><Facts localized={designWorkspace} rows={deck?[
      ['Boong số',deck.number],['Cao độ',deck.elevationMetres!=null?`${designWorkspace?designNumber(deck.elevationMetres):deck.elevationMetres} m`:undefined],['Số khu vực dịch vụ',manifest.areas?.filter(a=>a.deckId===deck.id).length],['Số phòng',manifest.cabins.filter(c=>c.deckId===deck.id).length],
    ]:[['Số boong',decks.length],['Số khu vực dịch vụ',manifest.areas?.length],['Số phòng',manifest.cabins.length]]}/></>}
    {mappings && (cabin || deck) && <p role="status" className={styles.note}>
      {(cabin ? mappings.cabins.has(cabin.id) : deck && mappings.decks.has(deck.id)) ? 'Đã liên kết với cấu trúc của tàu' : 'Chưa có liên kết với cấu trúc của tàu'}
    </p>}</aside>}
  </div>
}
export function StoredDesignViewer({ design, workspace = false, summary, onCabinCount }: { design: StoredDesignAsset; workspace?: boolean; summary?:ReactNode; onCabinCount?:(count:number,version:string)=>void }) {
  const load = useCallback((signal: AbortSignal) => apiRequest<Manifest>(
    '/ship-model-assets/' + encodeURIComponent(design.modelKey) + '/preview',
    { query: { assetVersion: design.assetVersion }, signal }), [design.modelKey, design.assetVersion])
  const result = useReadQuery('design-scene:' + design.modelKey + ':' + design.assetVersion, load)
  useEffect(()=>{if(result.data&&onCabinCount)onCabinCount(result.data.cabins.length,design.modelKey+':'+design.assetVersion)},[result.data,onCabinCount,design.modelKey,design.assetVersion])
  if (result.loading) return <>{workspace&&summary}<Loading label="Đang mở mô hình thiết kế…" /></>
  if (result.error) return <>{workspace&&summary}<Failure error={result.error} retry={result.retry} localized={workspace} /></>
  return result.data && <Explore key={design.modelKey + ':' + design.assetVersion} ship="" model={design.assetVersion}
    manifest={result.data} sourcePath={file => storedAssetPath(design, file)} designWorkspace={workspace} summary={summary} />
}

export function ShipRecordViewer({ ship }: { ship: string }) {
  const load = useCallback(async (signal: AbortSignal) => {
    const shipPath = '/ships/' + encodeURIComponent(ship)
    let active: AssetInfo
    try {
      active = await apiRequest<AssetInfo>(shipPath + '/model', { signal })
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 404 && failure.serverMessage === 'No active model on this ship') return null
      throw failure
    }
    if (!active?.id) return null
    const path = shipPath + '/models/' + encodeURIComponent(active.id)
    const [manifest, decks, cabins] = await Promise.all([
      viewerApi.manifest(ship, active.id, signal),
      apiRequest<Array<{ modelDeckId: string }>>(path + '/deck-mappings', { signal }),
      apiRequest<Array<{ modelId: string }>>(path + '/cabin-mappings', { signal }),
    ])
    return {
      id: active.id, manifest,
      mappings: { decks: new Set(decks.map(deck => deck.modelDeckId)), cabins: new Set(cabins.map(cabin => cabin.modelId)) },
    }
  }, [ship])
  const result = useReadQuery('ship-record-viewer:' + ship, load)
  return <div className={styles.page}>
    {result.loading && <Loading label="Đang tải mô hình của tàu…" />}
    {result.error && <Failure error={result.error} retry={result.retry} />}
    {!result.loading && !result.error && (result.data ? <>
      <p>{result.data.mappings.decks.size} boong và {result.data.mappings.cabins.size} cabin đã liên kết với tàu.</p>
      <Explore key={ship + ':' + result.data.id} ship={ship} model={result.data.id} manifest={result.data.manifest}
        mappings={result.data.mappings} />
      <PublicDisclosurePanel key={'disclosure:' + ship + ':' + result.data.id} shipId={ship} modelId={result.data.id} />
    </> : <Panel><Empty title="Tàu chưa có mô hình 3D" /></Panel>)}
  </div>
}

function ModelDetail({ship,id}:{ship:string;id:string}) {
  const access = useSessionAccess()
  const canManage = (access.inWorkScope('ship-models') || access.inWorkScope('ship-import')) && access.canDo('BLE_ANCHOR_READ')
  const load = useCallback((signal:AbortSignal) => canManage ? viewerApi.manifest(ship,id,signal) : Promise.resolve(null), [canManage,ship,id])
  const manifest = useReadQuery(`positioning-manifest:${access.userId}:${ship}:${id}`,load)
  if (!canManage) return <Notice title="Chưa có quyền xem cấu hình thiết bị định vị" tone="warning">Tài khoản chưa được cấp quyền thiết lập định vị cho tàu.</Notice>
  return <>
    {manifest.loading && <Loading label="Đang tải dữ liệu bố trí thiết bị…" />}
    {manifest.error && <Failure error={manifest.error} retry={manifest.retry} />}
    {manifest.data && <BleSetup ship={ship} model={id} manifest={manifest.data} />}
  </>
}
function ShipModels({ ship, requested, onModel, renderHeader }: {
  ship: ShipChoice; requested: string; onModel: (id: string) => void; renderHeader: () => ReactNode
}) {
  const access = useSessionAccess()
  const load = useCallback((signal:AbortSignal) => viewerApi.models(ship.shipId,signal), [ship.shipId])
  const query = useReadQuery(`positioning-models:${access.userId}:${ship.shipId}`,load)
  const models = query.data ? [...query.data].sort((a,b) => Date.parse(b.createdAt)-Date.parse(a.createdAt)) : []
  const selected = requested ? models.find(model => model.shipModelId===requested) : models[0]
  return <>
    {renderHeader()}
    {query.loading && <Loading label="Đang tải dữ liệu tàu…" />}
    {query.error && <Failure error={query.error} retry={query.retry} />}
    {query.data?.length===0 && <Empty title="Tàu chưa có sơ đồ boong 3D">
      <p>Tàu này chưa có sơ đồ boong 3D để gắn thiết bị định vị.</p>
      <ButtonLink to={`/admin/ships/${ship.shipId}?tab=decks`} tone="secondary" size="compact" autoWidth>Xem cấu trúc boong tàu</ButtonLink>
    </Empty>}
    {requested && !selected && !query.loading && models.length>0 && <Notice title="Không tìm thấy dữ liệu bố trí đã chọn" tone="warning"><Button tone="text" onClick={() => onModel('')}>Dùng dữ liệu hiện hành</Button></Notice>}
    {selected && <ModelDetail key={`${ship.shipId}:${selected.shipModelId}:${selected.updatedAt}`} ship={ship.shipId} id={selected.shipModelId} />}
    {selected && <PublicDisclosurePanel key={`disclosure:${ship.shipId}:${selected.shipModelId}`} shipId={ship.shipId} modelId={selected.shipModelId} />}
  </>
}
export function ModelViewerPage() {
  const access = useSessionAccess(), [params,setParams] = useSearchParams()
  const canRead = access.canDo('SHIP_READ')
  const canReadTypes = access.roles.some(role => role==='ADMIN' || role==='SHIP_MANAGER')
  const load = useCallback((signal:AbortSignal) => canRead ? viewerApi.ships(signal) : Promise.resolve([]), [canRead])
  const loadTypes = useCallback((signal:AbortSignal) => canReadTypes ? viewerApi.shipTypes(signal) : Promise.resolve([]), [canReadTypes])
  const query = useReadQuery('positioning-ships:'+access.userId,load)
  const types = useReadQuery('positioning-types:'+access.userId,loadTypes)
  const typeFilter = params.get('legacy')==='true' ? 'legacy' : params.get('shipTypeId') ?? ''
  const shipId = params.get('ship') ?? ''
  const typeOptions = new Map((types.data ?? []).map(type => [type.shipTypeId, `${type.name} (${type.code})${type.status==='INACTIVE' ? ' · Ngừng sử dụng' : ''}`]))
  for (const row of query.data ?? []) {
    if (row.shipTypeId && !typeOptions.has(row.shipTypeId)) typeOptions.set(row.shipTypeId,row.shipTypeName || row.shipTypeCode || 'Loại tàu đã gắn')
  }
  const ships = (query.data ?? []).filter(row => !typeFilter || (typeFilter==='legacy' ? !row.shipTypeId : row.shipTypeId===typeFilter))
  const ship = ships.find(row => row.shipId===shipId)
  function listParams() {
    const next = new URLSearchParams(params)
    next.delete('ship'); next.delete('model')
    return next
  }
  const listQuery = listParams().toString()
  const listPath = '/admin/ship-models'+(listQuery ? '?'+listQuery : '')
  function selectShip(id:string) {
    const next = listParams()
    if (id) next.set('ship',id)
    return next
  }
  function changeType(value:string) {
    const next = listParams()
    next.delete('shipTypeId'); next.delete('legacy')
    if (value==='legacy') next.set('legacy','true')
    else if (value) next.set('shipTypeId',value)
    setParams(next)
  }
  const renderHeader = () => <div className={styles.lookupHeader}>
    <PageHeader title="Thiết bị định vị" />
    <div className={styles.shipSelector}>
      {typeOptions.size > 0 && (
        <Field htmlFor="positioning-type" label="Loại tàu">
          <select id="positioning-type" value={typeFilter} disabled={query.loading || types.loading} onChange={event => changeType(event.target.value)}>
            <option value="">Tất cả loại tàu</option>
            {[...typeOptions].sort((a,b) => a[1].localeCompare(b[1],'vi')).map(([id,label]) => <option key={id} value={id}>{label}</option>)}
            {typeFilter && typeFilter!=='legacy' && !typeOptions.has(typeFilter) && <option value={typeFilter}>Loại tàu không có trong danh mục</option>}
          </select>
        </Field>
      )}
      <Field htmlFor="viewer-ship" label="Chọn tàu">
        <select id="viewer-ship" value={ship?.shipId ?? ''} disabled={query.loading || !ships.length} onChange={event => setParams(selectShip(event.target.value))}>
          <option value="">Xem danh sách tàu</option>
          {ships.map(row => <option key={row.shipId} value={row.shipId}>{row.shipCode} · {row.shipName}</option>)}
        </select>
      </Field>
    </div>
  </div>
  return <AdminShell width="spatial"><div className={styles.page}>
    {!ship && renderHeader()}
    {query.loading && <Loading label="Đang tải tàu…" />}
    {query.error && <Failure error={query.error} retry={query.retry} />}
    {types.error && <Notice title="Chưa tải được danh mục loại tàu" tone="warning">Các loại đã gắn với tàu vẫn có thể tra cứu. <Button tone="text" onClick={types.retry}>Tải lại danh mục</Button></Notice>}
    {shipId && !ship && !query.loading && !query.error && <Notice title="Không tìm thấy tàu trong danh sách đang lọc" tone="warning">Tàu đã chọn không thuộc loại đang lọc hoặc phạm vi truy cập. <Link to={listPath}>Về danh sách tàu</Link></Notice>}
    {!canRead && <Notice title="Chưa có quyền đọc tàu" tone="warning">Tài khoản cần quyền đọc tàu để truy cập cấu hình định vị.</Notice>}
    {ship ? <ShipModels key={shipId} ship={ship} renderHeader={renderHeader} requested={params.get('model') ?? ''}
      onModel={model => { const next = selectShip(shipId); if (model) next.set('model',model); setParams(next) }} />
      : query.data && <section className={styles.shipList} aria-labelledby="viewer-ship-list-heading">
        <div className={styles.shipListHeading}><h2 id="viewer-ship-list-heading">Danh sách tàu{typeFilter ? ' theo loại' : ''}</h2><p>{ships.length} tàu</p></div>
        {ships.length ? <DataTable label="Danh sách tàu" headers={['Mã tàu','Tên tàu','Thao tác']}>
          {ships.map(row => <tr key={row.shipId}>
            <th scope="row" className={styles.shipCode}>{row.shipCode}</th>
            <td>{row.shipName}{row.shipTypeId && <span className={styles.shipTypeHint}>Loại tàu: {row.shipTypeName || typeOptions.get(row.shipTypeId) || row.shipTypeCode || '—'}</span>}</td>
            <td><Link className={styles.designLink} to={'/admin/ship-models?'+selectShip(row.shipId)} aria-label={'Thiết lập định vị tàu '+row.shipCode}>Thiết lập định vị</Link></td>
          </tr>)}
        </DataTable> : <Empty title={typeFilter ? 'Chưa có tàu thuộc loại đang chọn' : 'Chưa có tàu trong phạm vi truy cập'}>
          <p>{typeFilter ? 'Chọn loại tàu khác hoặc xóa bộ lọc để xem toàn bộ tàu.' : 'Hiện chưa có tàu nào trong phạm vi quản lý.'}</p>
          {typeFilter && <Button tone="secondary" size="compact" autoWidth onClick={() => changeType('')}>Xóa bộ lọc loại tàu</Button>}
        </Empty>}
      </section>}
  </div></AdminShell>
}
