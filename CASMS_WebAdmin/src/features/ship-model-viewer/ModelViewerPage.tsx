import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation, useSearchParams } from 'react-router'
import { PermissionLink as Link } from '@/shared/ui'
import { useSessionAccess } from '@/shared/auth'
import { activeWorkspacePrefix, workspaceFromPathname } from '@/shared/routing'
import { apiRequest, ApiError, useReadQuery } from '@/shared/api'
import { designNumber } from '@/shared/lib/design-number'
import { Badge, Button, DataTable, Empty, Field, Loading, Notice, PageHeader, Panel, TechnicalDetails } from '@/shared/ui'
import { AdminShell } from '@/shared/ui/admin-shell'
import { viewerApi } from './api'
import { bleApi } from './ble'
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
  const { pathname } = useLocation()
  const isAdminWorkspace = workspaceFromPathname(pathname) === 'admin'
  const canRead = access.has('SHIP_CONFIGURATION_READ') || (access.roles.includes('CRUISE_MANAGER') && access.has('CRUISE_UPDATE_DRAFT'))
  const canUpdate = isAdminWorkspace && access.roles.includes('ADMIN') && access.has('SHIP_MODEL_OBJECT_UPDATE')
  const root = '/ships/'+encodeURIComponent(ship)+'/areas'
  const query = useReadQuery('viewer-area-usage:'+access.userId+':'+ship+':'+model,
    useCallback(signal=>canRead ? apiRequest<AreaUsage[]>(root+'/usages',{signal,query:model?{shipModelId:model}:undefined}) : Promise.resolve([]),[canRead,root,model]))
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const lock = useRef(false)
  const area = query.data?.find(item=>item.id===areaId)
  const dataFresh = !query.loading && !query.refreshing && !query.stale && !query.error
  const canEditReady = access.has('SHIP_MODEL_PUBLISH')
  const eligible = Boolean(area && !area.cabin_id && (area.model_status==='DRAFT' || (area.model_status==='READY' && canEditReady)))
  async function updateUsage(nextUsage: 'OTHER' | 'SERVICE' | 'ACTIVITY_SPACE') {
    if(!canUpdate||!eligible||!dataFresh||lock.current||area?.area_usage===nextUsage)return
    lock.current=true
    setBusy(true)
    setError('')
    try {
      await apiRequest(root+'/'+encodeURIComponent(areaId)+'/usage',{method:'PUT',body:{usage:nextUsage}})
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
    <h3>Mục đích sử dụng cố định</h3>
    {query.loading&&<Loading label="Đang kiểm tra khu vực…" />}
    {query.error&&<Notice title="Chưa đọc được mục đích sử dụng" tone="error"><Button onClick={query.retry}>Thử lại</Button></Notice>}
    {area&&<>
      <p>{area.area_usage==='ACTIVITY_SPACE' ? 'Khu vực hoạt động (không gắn dịch vụ bán hàng)' : area.area_usage==='SERVICE' ? 'Khu vực phục vụ dịch vụ' : 'Chưa phân loại mục đích sử dụng'}</p>
      {area.has_services&&area.area_usage!=='ACTIVITY_SPACE'&&<p>Khu vực đang được gắn dịch vụ. Cần gỡ dịch vụ trước khi đổi phân loại sang khu vực hoạt động hoặc chưa phân loại.</p>}
      {canUpdate&&eligible&&(
        <div style={{display:'flex',flexWrap:'wrap',gap:'8px'}}>
          {area.area_usage!=='SERVICE'&&(
            <Button tone="secondary" size="compact" autoWidth busy={busy} disabled={!dataFresh} onClick={()=>void updateUsage('SERVICE')}>Đặt làm khu vực dịch vụ</Button>
          )}
          {area.area_usage!=='ACTIVITY_SPACE'&&!area.has_services&&(
            <Button tone="secondary" size="compact" autoWidth busy={busy} disabled={!dataFresh} onClick={()=>void updateUsage('ACTIVITY_SPACE')}>Đặt làm khu vực hoạt động</Button>
          )}
          {area.area_usage!=='OTHER'&&!area.has_services&&(
            <Button tone="text" size="compact" autoWidth busy={busy} disabled={!dataFresh} onClick={()=>void updateUsage('OTHER')}>Đặt về chưa phân loại</Button>
          )}
        </div>
      )}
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

export function ShipBlePanel({ shipId }: { shipId: string; shipCode?: string; shipName?: string }) {
  const access = useSessionAccess()
  const [refreshToken, setRefreshToken] = useState(0)
  const canReadBle = access.canDo('BLE_ANCHOR_READ')
  const loadActiveModel = useCallback(async (signal: AbortSignal): Promise<AssetInfo | null> => {
    try {
      const active = await bleApi.activeModel(shipId, signal)
      return active?.id ? active : null
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 404) return null
      throw failure
    }
  }, [shipId])
  const activeModelQuery = useReadQuery(
    `ship-ble-panel-model:${access.userId}:${shipId}:${refreshToken}`,
    loadActiveModel,
    `ship-ble-panel-model:${access.userId}:${shipId}`,
  )
  if (!canReadBle) {
    return (
      <Notice title="Chưa có quyền xem thiết bị định vị BLE" tone="warning">
        Tài khoản cần quyền đọc thiết bị định vị để xem cấu hình BLE của tàu này.
      </Notice>
    )
  }
  if (activeModelQuery.loading && activeModelQuery.data === null) {
    return <Loading label="Đang tải cấu hình thiết bị định vị BLE…" />
  }
  return (
    <BleSetup
      key={`${shipId}:${activeModelQuery.data?.id ?? 'no-model'}`}
      ship={shipId}
      modelId={activeModelQuery.data?.id ?? null}
      defaultViewMode="list"
      activeModelError={activeModelQuery.error}
      onRetryActiveModel={() => {
        setRefreshToken(n => n + 1)
        activeModelQuery.retry()
      }}
    />
  )
}

const SHIP_PAGE_SIZES = [10, 20, 50] as const

function ShipBleWorkspace({
  ship,
  ships,
  listPath,
  onSelectShip,
}: {
  ship: ShipChoice
  ships: ShipChoice[]
  listPath: string
  onSelectShip: (shipId: string) => void
}) {
  const access = useSessionAccess()
  const [refreshToken, setRefreshToken] = useState(0)
  const canManage = (access.inWorkScope('ship-models') || access.inWorkScope('ship-import')) && access.canDo('BLE_ANCHOR_READ')

  const loadActiveModel = useCallback(async (signal: AbortSignal): Promise<AssetInfo | null> => {
    try {
      const active = await bleApi.activeModel(ship.shipId, signal)
      return active?.id ? active : null
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 404) return null
      throw failure
    }
  }, [ship.shipId])

  const activeModelQuery = useReadQuery(
    `ble-active-model:${access.userId}:${ship.shipId}:${refreshToken}`,
    loadActiveModel,
    `ble-active-model:${access.userId}:${ship.shipId}`,
  )

  const handleRefresh = () => {
    setRefreshToken(n => n + 1)
    activeModelQuery.retry()
  }

  return (
    <div className={styles.page}>
      <nav className={styles.bleBreadcrumb} aria-label="Điều hướng thiết bị định vị">
        <Link to={listPath}>Thiết bị định vị</Link>
        <span aria-hidden="true">/</span>
        <span>{ship.shipCode} · {ship.shipName}</span>
      </nav>

      <div className={styles.bleDetailHeader}>
        <PageHeader title={`${ship.shipCode} · ${ship.shipName}`} />
        <div className={styles.bleDetailHeaderActions}>
          <div className={styles.bleShipSwitcher}>
            <Field htmlFor="viewer-ship-switch" label="Chuyển tàu">
              <select
                id="viewer-ship-switch"
                value={ship.shipId}
                onChange={event => onSelectShip(event.target.value)}
              >
                {ships.map(row => (
                  <option key={row.shipId} value={row.shipId}>
                    {row.shipCode} · {row.shipName}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Button
            tone="secondary"
            size="compact"
            autoWidth
            busy={activeModelQuery.refreshing}
            onClick={handleRefresh}
          >
            Làm mới
          </Button>
        </div>
      </div>

      {!canManage ? (
        <Notice title="Chưa có quyền xem cấu hình thiết bị định vị" tone="warning">
          Tài khoản chưa được cấp quyền thiết lập định vị cho tàu.
        </Notice>
      ) : activeModelQuery.loading && activeModelQuery.data === null ? (
        <Loading label="Đang kiểm tra mô hình đang áp dụng của tàu…" />
      ) : (
        <BleSetup
          key={`${ship.shipId}:${activeModelQuery.data?.id ?? 'no-model'}`}
          ship={ship.shipId}
          modelId={activeModelQuery.data?.id ?? null}
          activeModelError={activeModelQuery.error}
          onRetryActiveModel={activeModelQuery.retry}
          refreshToken={refreshToken}
        />
      )}
    </div>
  )
}

export function ModelViewerPage() {
  const access = useSessionAccess()
  const [params, setParams] = useSearchParams()
  const canRead = access.canDo('SHIP_READ')
  const canReadTypes = access.roles.some(role => role === 'ADMIN' || role === 'SHIP_MANAGER')
  const load = useCallback((signal: AbortSignal) => (canRead ? viewerApi.ships(signal) : Promise.resolve([])), [canRead])
  const loadTypes = useCallback((signal: AbortSignal) => (canReadTypes ? viewerApi.shipTypes(signal) : Promise.resolve([])), [canReadTypes])
  const query = useReadQuery('positioning-ships:' + access.userId, load)
  const types = useReadQuery('positioning-types:' + access.userId, loadTypes)

  const typeFilter = params.get('legacy') === 'true' ? 'legacy' : params.get('shipTypeId') ?? ''
  const searchQuery = params.get('q') ?? ''
  const parsedSize = Number(params.get('size'))
  const pageSize = SHIP_PAGE_SIZES.includes(parsedSize as (typeof SHIP_PAGE_SIZES)[number]) ? parsedSize : 10
  const parsedPage = Number(params.get('page'))
  const page = Number.isInteger(parsedPage) && parsedPage >= 0 ? parsedPage : 0
  const shipId = params.get('ship') ?? ''

  const typeOptions = new Map(
    (types.data ?? []).map(type => [
      type.shipTypeId,
      `${type.name} (${type.code})${type.status === 'INACTIVE' ? ' · Ngừng sử dụng' : ''}`,
    ]),
  )
  for (const row of query.data ?? []) {
    if (row.shipTypeId && !typeOptions.has(row.shipTypeId)) {
      typeOptions.set(row.shipTypeId, row.shipTypeName || row.shipTypeCode || 'Loại tàu đã gắn')
    }
  }

  const allShips = query.data ?? []
  const normalizedSearch = searchQuery.trim().toLowerCase()
  const filteredShips = allShips.filter(row => {
    if (typeFilter && (typeFilter === 'legacy' ? Boolean(row.shipTypeId) : row.shipTypeId !== typeFilter)) return false
    if (!normalizedSearch) return true
    return `${row.shipCode} ${row.shipName}`.toLowerCase().includes(normalizedSearch)
  })
  const selectedShip = allShips.find(row => row.shipId === shipId)
  const totalPages = Math.max(1, Math.ceil(filteredShips.length / pageSize))
  const safePage = Math.min(page, totalPages - 1)
  const pagedShips = filteredShips.slice(safePage * pageSize, (safePage + 1) * pageSize)

  function listParams() {
    const next = new URLSearchParams(params)
    next.delete('ship')
    next.delete('model')
    return next
  }

  const listQuery = listParams().toString()
  const { pathname } = useLocation()
  const modelRoot = `${activeWorkspacePrefix(pathname, 'ship-management')}/ship-models`
  const listPath = modelRoot + (listQuery ? '?' + listQuery : '')

  function selectShipParams(id: string) {
    const next = listParams()
    if (id) next.set('ship', id)
    return next
  }

  function updateListFilter(updates: { q?: string; type?: string; page?: number; size?: number }) {
    const next = listParams()
    if (updates.q !== undefined) {
      if (updates.q) next.set('q', updates.q)
      else next.delete('q')
    }
    if (updates.type !== undefined) {
      next.delete('shipTypeId')
      next.delete('legacy')
      if (updates.type === 'legacy') next.set('legacy', 'true')
      else if (updates.type) next.set('shipTypeId', updates.type)
    }
    if (updates.size !== undefined) {
      if (updates.size === 10) next.delete('size')
      else next.set('size', String(updates.size))
    }
    if (updates.page !== undefined) {
      if (updates.page <= 0) next.delete('page')
      else next.set('page', String(updates.page))
    }
    setParams(next, { replace: true })
  }

  const hasFilters = Boolean(searchQuery.trim() || typeFilter)

  return (
    <AdminShell width="spatial">
      <div className={styles.page}>
        {!selectedShip && (
          <PageHeader
            title="Thiết bị định vị"
            actions={
              <Button tone="secondary" size="compact" autoWidth busy={query.refreshing} onClick={query.retry}>
                Làm mới
              </Button>
            }
          />
        )}

        {query.loading && !query.data && <Loading label="Đang tải danh sách tàu…" />}
        {query.error && <Failure error={query.error} retry={query.retry} />}
        {types.error && (
          <Notice title="Chưa tải được danh mục loại tàu" tone="warning">
            Các loại đã gắn với tàu vẫn có thể tra cứu. <Button tone="text" onClick={types.retry}>Tải lại danh mục</Button>
          </Notice>
        )}
        {shipId && !selectedShip && !query.loading && !query.error && (
          <Notice title="Không tìm thấy tàu trong phạm vi truy cập" tone="warning">
            Tàu đã chọn không tồn tại hoặc không thuộc phạm vi quản lý. <Link to={listPath}>Về danh sách tàu</Link>
          </Notice>
        )}
        {!canRead && (
          <Notice title="Chưa có quyền đọc tàu" tone="warning">
            Tài khoản cần quyền đọc tàu để truy cập cấu hình định vị.
          </Notice>
        )}

        {selectedShip ? (
          <ShipBleWorkspace
            key={selectedShip.shipId}
            ship={selectedShip}
            ships={allShips}
            listPath={listPath}
            onSelectShip={nextId => setParams(selectShipParams(nextId))}
          />
        ) : query.data && (
          <Panel>
            <section className={styles.shipList} aria-labelledby="viewer-ship-list-heading">
              <div className={styles.bleFilterRow}>
                <Field htmlFor="positioning-search" label="Tìm tàu">
                  <input
                    id="positioning-search"
                    type="search"
                    placeholder="Nhập mã tàu hoặc tên tàu…"
                    value={searchQuery}
                    onChange={event => updateListFilter({ q: event.target.value, page: 0 })}
                  />
                </Field>
                {typeOptions.size > 0 && (
                  <Field htmlFor="positioning-type" label="Loại tàu">
                    <select
                      id="positioning-type"
                      value={typeFilter}
                      disabled={query.loading || types.loading}
                      onChange={event => updateListFilter({ type: event.target.value, page: 0 })}
                    >
                      <option value="">Tất cả loại tàu</option>
                      {[...typeOptions]
                        .sort((a, b) => a[1].localeCompare(b[1], 'vi'))
                        .map(([id, label]) => (
                          <option key={id} value={id}>{label}</option>
                        ))}
                      {typeFilter && typeFilter !== 'legacy' && !typeOptions.has(typeFilter) && (
                        <option value={typeFilter}>Loại tàu không có trong danh mục</option>
                      )}
                    </select>
                  </Field>
                )}
                <Field htmlFor="positioning-page-size" label="Số dòng / trang">
                  <select
                    id="positioning-page-size"
                    value={pageSize}
                    onChange={event => updateListFilter({ size: Number(event.target.value), page: 0 })}
                  >
                    {SHIP_PAGE_SIZES.map(size => (
                      <option key={size} value={size}>{size}</option>
                    ))}
                  </select>
                </Field>
                {hasFilters && (
                  <div>
                    <Button
                      tone="secondary"
                      size="compact"
                      autoWidth
                      onClick={() => updateListFilter({ q: '', type: '', page: 0 })}
                    >
                      Xóa bộ lọc
                    </Button>
                  </div>
                )}
              </div>

              <div className={styles.shipListHeading}>
                <h2 id="viewer-ship-list-heading">Danh sách tàu</h2>
                <p role="status">
                  {filteredShips.length === 0
                    ? `0 / ${allShips.length} tàu`
                    : `Hiển thị ${safePage * pageSize + 1}–${safePage * pageSize + pagedShips.length} / ${filteredShips.length} tàu`}
                </p>
              </div>

              {pagedShips.length ? (
                <>
                  <DataTable label="Danh sách tàu" headers={['Mã tàu', 'Tên tàu & loại tàu', 'Thao tác']}>
                    {pagedShips.map(row => (
                      <tr key={row.shipId}>
                        <th scope="row" className={styles.shipCode}>{row.shipCode}</th>
                        <td>
                          <strong>{row.shipName}</strong>
                          {row.shipTypeId && (
                            <span className={styles.shipTypeHint}>
                              {row.shipTypeName || typeOptions.get(row.shipTypeId) || row.shipTypeCode || '—'}
                            </span>
                          )}
                        </td>
                        <td>
                          <Link
                            className={styles.designLink}
                            to={`${modelRoot}?${selectShipParams(row.shipId).toString()}`}
                            aria-label={'Quản lý thiết bị tàu ' + row.shipCode}
                          >
                            Quản lý thiết bị
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </DataTable>

                  {totalPages > 1 && (
                    <div className={styles.blePaginationBar}>
                      <span className={styles.note} style={{ padding: 0 }}>
                        Trang {safePage + 1} / {totalPages}
                      </span>
                      <div className={styles.blePaginationControls}>
                        <Button
                          tone="secondary"
                          size="compact"
                          autoWidth
                          disabled={safePage === 0}
                          onClick={() => updateListFilter({ page: Math.max(0, safePage - 1) })}
                        >
                          Trang trước
                        </Button>
                        <Button
                          tone="secondary"
                          size="compact"
                          autoWidth
                          disabled={safePage + 1 >= totalPages}
                          onClick={() => updateListFilter({ page: Math.min(totalPages - 1, safePage + 1) })}
                        >
                          Trang sau
                        </Button>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <Empty title={hasFilters ? 'Không tìm thấy tàu phù hợp bộ lọc' : 'Chưa có tàu trong phạm vi truy cập'}>
                  <p>
                    {hasFilters
                      ? 'Thử đổi từ khóa tìm kiếm hoặc xóa bộ lọc để xem toàn bộ tàu.'
                      : 'Hiện chưa có tàu nào trong phạm vi quản lý.'}
                  </p>
                  {hasFilters && (
                    <Button
                      tone="secondary"
                      size="compact"
                      autoWidth
                      onClick={() => updateListFilter({ q: '', type: '', page: 0 })}
                    >
                      Xóa bộ lọc
                    </Button>
                  )}
                </Empty>
              )}
            </section>
          </Panel>
        )}
      </div>
    </AdminShell>
  )
}
