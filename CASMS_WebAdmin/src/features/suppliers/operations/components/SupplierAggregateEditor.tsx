import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { getApiBaseUrl } from '@/shared/api/client'
import { useSessionAccess } from '@/shared/auth'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Button, ButtonLink, Field, Loading, Modal, Notice, PageHeader, useUnsavedFormGuard } from '@/shared/ui'
import { VietnameseDateField } from '@/shared/components/DateTime24Field'
import controls from '@/shared/ui/Controls.module.css'
import { supplierV3Api, type ReferenceOption, type ProductReference, type ShipReference } from '../api/supplier-v3-api'
import { supplierMenuApi, type SupplierMenu, type SupplierMenuItemInput } from '../api/supplier-menu-api'
import { formatOfferingUnit, formatSupplierV3Error, FULFILLMENT_MODE_LABELS, COST_COMPONENT_LABELS, type SupplierContractDto, type SupplierClassificationDto, type SupplierOfferingDto } from '../model/supplier-v3'
import { aggregateDraftPayload, type CatalogProgramDraft, type CatalogHeaderDraft } from '../model/aggregate-draft'
import { aggregateIntentScope, createAggregateIntent, readAggregateIntent, resolveAggregateIntent, type AggregateIntent } from '../model/aggregate-intent'
import { CATALOG_ERROR_MESSAGES, formatCatalogMoney as formatMoney, formatProductUnit, type AggregateMenuRequest } from '../model/supply-catalog'
import { useSupplierReferenceOptions } from '../model/useSupplierReferenceOptions'
import styles from './SupplierOperations.module.css'

type LocalProduct = SupplierMenuItemInput & { localMenuItemId?: string }
type Library = { services: ReferenceOption[]; activities: ReferenceOption[]; products: ProductReference[]; ships: ShipReference[]; taxes: Array<{ taxCode: string; label: string; active: boolean }> }
const emptyLibrary: Library = { services: [], activities: [], products: [], ships: [], taxes: [] }
const errorText = (error: unknown) => {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
  return CATALOG_ERROR_MESSAGES[code] ?? formatSupplierV3Error(error, 'Không thể lưu danh mục. Bản nhập được giữ lại.')
}
function offeringDraft(offering: SupplierOfferingDto, library: Library): CatalogProgramDraft {
  const kind = offering.serviceId ? 'SERVICE' : 'ACTIVITY'
  const contextId = offering.serviceId ?? offering.activityId ?? ''
  return { offeringId: offering.offeringId, kind, contextId, name: (kind === 'SERVICE' ? library.services : library.activities).find(p => p.id === contextId)?.label ?? 'Chưa xác định tên mục cung ứng', code: offering.code, unit: offering.unit, unitCost: String(offering.unitCost), currency: offering.currency as CatalogProgramDraft['currency'], maxQuantity: offering.maxQuantity == null ? '' : String(offering.maxQuantity), costComponent: offering.costComponent ?? 'ALL_IN', fulfillmentMode: offering.fulfillmentMode ?? 'SERVICE_ONLY', menuGoodsIncludedInContract: offering.menuGoodsIncludedInContract === true, shipId: offering.shipId ?? '', areaId: offering.areaId ?? '', terms: offering.terms ?? '' }
}
function ProgramConfiguration({ value, ships, units, locked, onChange }: { value: CatalogProgramDraft; ships: ShipReference[]; units: string[]; locked: boolean; onChange: (value: CatalogProgramDraft) => void }) {
  const fieldId = useId()
  const [areaState, setAreaState] = useState<{ shipId: string; rows: Awaited<ReturnType<typeof supplierV3Api.listShipAreas>>; error: string }>({ shipId: '', rows: [], error: '' })
  useEffect(() => {
    if (!value.shipId) return
    const controller = new AbortController()
    void supplierV3Api.listShipAreas(value.shipId, controller.signal).then(rows => { if (!controller.signal.aborted) setAreaState({ shipId: value.shipId, rows, error: '' }) }).catch((error: unknown) => { if (!controller.signal.aborted) setAreaState({ shipId: value.shipId, rows: [], error: formatSupplierV3Error(error, 'Không tải được khu vực.') }) })
    return () => controller.abort()
  }, [value.shipId, value.offeringId])
  if (value.offeringId) return <dl className={styles.catalogFacts}>{[['Đơn giá vốn',formatMoney(value.unitCost,value.currency)],['Đơn vị',formatOfferingUnit(value.unit)],['Hạn mức',value.maxQuantity || 'Không giới hạn'],['Chi phí',COST_COMPONENT_LABELS[value.costComponent]],['Hình thức',FULFILLMENT_MODE_LABELS[value.fulfillmentMode]],['Tàu',ships.find(s=>s.id===value.shipId)?.name ?? (value.shipId ? 'Chưa tải được tên tàu' : 'Mọi tàu phù hợp')],['Khu vực',value.areaId ? areaState.rows.find(area=>area.id===value.areaId)?.name ?? 'Chưa tải được tên khu vực' : 'Không giới hạn']].map(([label,text])=><div key={label}><dt>{label}</dt><dd>{text}</dd></div>)}</dl>
  return <fieldset disabled={locked} className={styles.catalogFields}>
    <Field htmlFor={`${fieldId}-program-1`} label="Mã mục cung ứng *"><input id={`${fieldId}-program-1`} className={controls.input} maxLength={80} value={value.code} onChange={e => onChange({ ...value, code: e.target.value })} required /></Field>
    <Field htmlFor={`${fieldId}-program-2`} label="Hình thức cung ứng"><select id={`${fieldId}-program-2`} className={controls.select} value={value.fulfillmentMode} onChange={e => onChange({ ...value, fulfillmentMode: e.target.value as CatalogProgramDraft['fulfillmentMode'], menuGoodsIncludedInContract: e.target.value === 'SERVICE_ONLY' ? false : value.menuGoodsIncludedInContract })}>{Object.entries(FULFILLMENT_MODE_LABELS).map(([code,label]) => <option key={code} value={code}>{label}</option>)}</select></Field>
    <Field htmlFor={`${fieldId}-program-3`} label="Đơn vị tính *"><select id={`${fieldId}-program-3`} className={controls.select} value={value.unit} onChange={e => onChange({ ...value, unit: e.target.value })} required><option value="">Chọn đơn vị</option>{units.map(code => <option key={code} value={code}>{formatOfferingUnit(code)}</option>)}</select></Field>
    <Field htmlFor={`${fieldId}-program-4`} label="Đơn giá vốn *"><input id={`${fieldId}-program-4`} type="number" min={0} step="any" className={controls.input} value={value.unitCost} onChange={e => onChange({ ...value, unitCost: e.target.value })} required /></Field>
    <Field htmlFor={`${fieldId}-program-5`} label="Tiền tệ"><select id={`${fieldId}-program-5`} className={controls.select} value={value.currency} onChange={e => onChange({ ...value, currency: e.target.value as CatalogProgramDraft['currency'] })}><option value="VND">VND</option><option value="USD">USD</option></select></Field>
    <Field htmlFor={`${fieldId}-program-6`} label="Hạn mức (tùy chọn)"><input id={`${fieldId}-program-6`} type="number" min={1} step={1} className={controls.input} value={value.maxQuantity} onChange={e => onChange({ ...value, maxQuantity: e.target.value })} /></Field>
    <Field htmlFor={`${fieldId}-program-7`} label="Thành phần chi phí"><select id={`${fieldId}-program-7`} className={controls.select} value={value.costComponent} onChange={e => onChange({ ...value, costComponent: e.target.value as CatalogProgramDraft['costComponent'] })}>{Object.entries(COST_COMPONENT_LABELS).map(([code,label]) => <option key={code} value={code}>{label}</option>)}</select></Field>
    <Field htmlFor={`${fieldId}-program-8`} label="Tàu áp dụng"><select id={`${fieldId}-program-8`} className={controls.select} value={value.shipId} onChange={e => onChange({ ...value, shipId: e.target.value, areaId: '' })}><option value="">Mọi tàu phù hợp</option>{ships.map(ship => <option key={ship.id} value={ship.id}>{ship.name} ({ship.code})</option>)}</select></Field>
    <Field htmlFor={`${fieldId}-program-9`} label="Khu vực áp dụng" error={areaState.shipId === value.shipId ? areaState.error : undefined}><select id={`${fieldId}-program-9`} className={controls.select} value={value.areaId} disabled={!value.shipId || areaState.shipId !== value.shipId} onChange={e => onChange({ ...value, areaId: e.target.value })}><option value="">Không giới hạn khu vực</option>{(areaState.shipId === value.shipId ? areaState.rows : []).map(area => <option key={area.id} value={area.id}>{area.name ?? 'Khu vực chưa đặt tên'} · {area.deckName}</option>)}</select></Field>
    {value.fulfillmentMode !== 'SERVICE_ONLY' && <Field htmlFor={`${fieldId}-program-10`} label="Chi phí sản phẩm"><label><input id={`${fieldId}-program-10`} type="checkbox" checked={value.menuGoodsIncludedInContract} onChange={e => onChange({ ...value, menuGoodsIncludedInContract: e.target.checked })} /> Đã bao gồm nguyên vật liệu trong hợp đồng</label></Field>}
    <Field htmlFor={`${fieldId}-program-11`} label="Điều khoản riêng"><textarea id={`${fieldId}-program-11`} className={controls.textarea} value={value.terms} onChange={e => onChange({ ...value, terms: e.target.value })} /></Field>
  </fieldset>
}
export function SupplierAggregateEditor({ supplierId, classification, contract, offerings, menu, retire = false, canUpdate, onClose, onSaved }: { supplierId: string; classification: SupplierClassificationDto; contract: SupplierContractDto; offerings: SupplierOfferingDto[]; menu?: SupplierMenu; retire?: boolean; canUpdate: boolean; onClose: () => void; onSaved: () => void }) {
  const fieldId = useId()
  const access = useSessionAccess()
  const [initial] = useState(() => ({ menu, offerings, capabilities: classification.capabilities }))
  const scope = aggregateIntentScope(getApiBaseUrl(), access.userId ?? '', supplierId)
  const references = useSupplierReferenceOptions()
  const [intentState, setIntentState] = useState<{ pending: AggregateIntent | null; error: string }>(() => {
    try { return { pending: readAggregateIntent(sessionStorage, scope), error: '' } } catch (error) { return { pending: null, error: error instanceof Error ? error.message : 'Không đọc được yêu cầu đang chờ.' } }
  })
  const [libraryState, setLibraryState] = useState<{ data: Library | null; error: string }>({ data: null, error: '' })
  const [header, setHeader] = useState<CatalogHeaderDraft>({ menuCode: menu?.menuCode ?? '', menuName: menu?.menuName ?? '', effectiveFrom: menu?.effectiveFrom ?? '', effectiveTo: menu?.effectiveTo ?? '', evidence: menu?.evidence ?? '' })
  const [programs, setPrograms] = useState<CatalogProgramDraft[]>([])
  const [products, setProducts] = useState<LocalProduct[]>(() => (menu?.items ?? []).map(p => ({ localMenuItemId:p.menuItemId,productId:p.productId,itemCode:p.itemCode,displayName:p.displayName,portionDescription:p.portionDescription,unitCode:p.unitCode,unitCostVnd:p.unitCostVnd,referenceSalePriceVnd:p.referenceSalePriceVnd,taxCode:p.taxCode,taxIncluded:p.taxIncluded,enabled:p.enabled,evidence:p.evidence })))
  const [type, setType] = useState<'SERVICE' | 'ACTIVITY' | 'PRODUCT'>(classification.capabilities.includes('ONBOARD_SERVICE') ? 'SERVICE' : 'ACTIVITY')
  const [itemEditor,setItemEditor]=useState<{kind:'PROGRAM';index:number;value:CatalogProgramDraft}|{kind:'PRODUCT';index:number;value:LocalProduct}|null>(null)
  const [itemDirty,setItemDirty]=useState(false)
  const [search, setSearch] = useState('')
  const [expectedVersion,setExpectedVersion] = useState(menu?.version ?? 0)
  const [latestMenu,setLatestMenu] = useState<SupplierMenu|null>(null)
  const [stale,setStale] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [dateIncomplete, setDateIncomplete] = useState({ from: false, to: false })
  const guard = useUnsavedFormGuard(dirty || itemDirty || Boolean(intentState.pending), busy)
  const lock = useRef(false)
  useEffect(() => {
    const controller = new AbortController()
    void Promise.all([
      initial.capabilities.includes('ONBOARD_SERVICE') ? supplierV3Api.listServiceOptions(controller.signal) : Promise.resolve([]),
      initial.capabilities.includes('ONBOARD_ACTIVITY') ? supplierV3Api.listActivityCatalogOptions(controller.signal) : Promise.resolve([]),
      supplierV3Api.products(controller.signal), supplierV3Api.listShips(controller.signal), supplierV3Api.listTaxRateOptions(controller.signal),
    ]).then(([services, activities, products, ships, taxes]) => {
      if (controller.signal.aborted) return
      const data = { services, activities, products, ships, taxes }
      const ids = [...new Set([initial.menu?.offeringId, ...(initial.menu?.programItems ?? []).map(p => p.offeringId)].filter((id): id is string => Boolean(id)))]
      const linked = ids.map(id => initial.offerings.find(p => p.offeringId === id))
      if (linked.some(p => !p)) { setLibraryState({ data: null, error: 'Có mục cung ứng không còn trong danh sách hiện hành. Không thể tự bỏ liên kết lịch sử. Hãy đối chiếu với vận hành.' }); return }
      setPrograms(linked.map(p => offeringDraft(p!, data)))
      setLibraryState({ data, error: '' })
    }).catch((error: unknown) => { if (!controller.signal.aborted) setLibraryState({ data: null, error: formatSupplierV3Error(error, 'Không tải được thư viện nguồn cung.') }) })
    return () => controller.abort()
  }, [initial])
  const library = libraryState.data ?? emptyLibrary
  const pending = intentState.pending
  const locked = busy || Boolean(pending || intentState.error) || !canUpdate
  const primary = programs[0]
  const allowProducts = Boolean(primary && primary.fulfillmentMode !== 'SERVICE_ONLY')
  const updateProgram = (index: number, next: CatalogProgramDraft) => {
    if (products.length && index === 0 && next.fulfillmentMode === 'SERVICE_ONLY') { setError('Bỏ các sản phẩm đã chọn trước khi chuyển sang chỉ cung ứng dịch vụ.'); return false }
    setDirty(true); setPrograms(rows => index===rows.length?[...rows,next]:rows.map((p,i) => i === index ? next : p)); return true
  }
  const addProgram = (option: ReferenceOption, kind: 'SERVICE' | 'ACTIVITY', offering?: SupplierOfferingDto) => {
    if (primary && primary.kind !== kind) { setError('Mỗi danh mục chỉ liên kết các mục cùng loại dịch vụ hoặc hoạt động với ngữ cảnh chính.'); return }
    setError(''); setDirty(true)
    const next = offering ? offeringDraft(offering, library) : { kind, contextId: option.id, name: option.label, code:'', unit:'', unitCost:'', currency:'VND' as const, maxQuantity:'', costComponent:'ALL_IN' as const, fulfillmentMode:'SERVICE_ONLY' as const, menuGoodsIncludedInContract:false, shipId:'', areaId:'', terms:'' }
    if(offering)setPrograms(rows => [...rows,next]);else setItemEditor({kind:'PROGRAM',index:programs.length,value:next})
  }
  const savePayload = async (payload?: AggregateMenuRequest) => {
    if (!canUpdate || !access.userId || lock.current || intentState.error || pending && pending.scope !== scope) return
    lock.current = true; setBusy(true); setError('')
    let intent = pending
    let receiptReceived = false
    try {
      intent ??= createAggregateIntent(sessionStorage, scope, payload!)
      const storedBody=JSON.parse(intent.payload) as AggregateMenuRequest
      if('contractId' in storedBody && storedBody.contractId!==contract.contractId)throw new Error('Yêu cầu đang chờ thuộc hợp đồng khác. Mở hợp đồng đó để đối chiếu trước khi lưu.')
      setIntentState({ pending: intent, error: '' })
      const saved = await supplierMenuApi.saveAggregate(supplierId, JSON.parse(intent.payload) as AggregateMenuRequest, intent.key)
      receiptReceived = true
      // A replay is an operation receipt. Read all mutable sources again before clearing the intent.
      await Promise.all([supplierMenuApi.get(supplierId,saved.menuId), supplierV3Api.supplyCatalog(supplierId,contract.contractId), supplierV3Api.readiness(supplierId)])
      resolveAggregateIntent(sessionStorage,intent)
      setIntentState({ pending:null,error:'' }); setDirty(false); guard.allowLeave(); onSaved(); onClose()
    } catch (cause: unknown) {
      const code = cause && typeof cause === 'object' && 'code' in cause ? String(cause.code) : ''
      if (intent && !receiptReceived && !mutationOutcomeUnknown(cause) && !['IDEMPOTENCY_CONFLICT','IDEMPOTENCY_IN_PROGRESS'].includes(code)) {
        try { resolveAggregateIntent(sessionStorage,intent); setIntentState({pending:null,error:''}) } catch { setIntentState({pending:intent,error:'Không cập nhật được yêu cầu đang chờ. Không lưu yêu cầu mới.'}) }
      }
      setStale(code==='SUPPLIER_MENU_VERSION_STALE')
      setError(errorText(cause))
    } finally { lock.current=false; setBusy(false) }
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (pending) { void savePayload(); return }
    if (!retire && (dateIncomplete.from || dateIncomplete.to)) {
      setError('Vui lòng nhập ngày hiệu lực hợp lệ theo định dạng dd/MM/yyyy trước khi lưu.')
      return
    }
    try {
      const body = retire && menu ? { menuId: menu.menuId, expectedVersion, retire: true as const } : aggregateDraftPayload(header, programs, products, contract.contractId, references.data, menu ? {menuId:menu.menuId,version:expectedVersion}:undefined)
      void savePayload(body)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Kiểm tra dữ liệu danh mục.') }
  }
  const filtered = (rows: ReferenceOption[]) => rows.filter(p => (p.label+' '+(p.secondary??'')).toLocaleLowerCase('vi').includes(search.toLocaleLowerCase('vi')))
  const patchProduct = (_index: number, patch: Partial<SupplierMenuItemInput>) => {setItemDirty(true);setItemEditor(item=>item?.kind==='PRODUCT'?{...item,value:{...item.value,...patch}}:item)}
  const addProduct=(p:ProductReference)=>{const value:SupplierMenuItemInput={productId:p.id,itemCode:products.some(row=>row.productId===p.id)?'':p.code,displayName:p.name,portionDescription:'',unitCode:'',unitCostVnd:'',referenceSalePriceVnd:p.currency==='VND'?p.price:'',taxCode:null,taxIncluded:false,enabled:true,evidence:header.evidence};setItemEditor({kind:'PRODUCT',index:products.length,value})}
  const applyItem=(event:FormEvent)=>{event.preventDefault();if(!itemEditor)return;if(itemEditor.kind==='PROGRAM'){if(!updateProgram(itemEditor.index,itemEditor.value))return}else{const item=itemEditor;setProducts(rows=>item.index===rows.length?[...rows,item.value]:rows.map((p,i)=>i===item.index?item.value:p));setDirty(true)}setItemEditor(null);setItemDirty(false)}
  const actions=<div className={styles.actionRowEnd}><Button tone="secondary" data-overlay-dismiss disabled={busy} onClick={onClose}>Hủy</Button><Button form={`${fieldId}-form`} type="submit" busy={busy} tone={retire?'danger':'primary'} disabled={!canUpdate || Boolean(intentState.error) || !pending && !retire && (!libraryState.data || !references.data)}>{pending?'Kiểm tra lại yêu cầu':retire?'Ngừng danh mục':menu?'Lưu thay đổi':'Lưu bản nháp'}</Button></div>
  if(retire)return <Modal title={`Ngừng danh mục ${menu?.menuName ?? ''}?`} busy={busy} dirty={Boolean(pending)} onClose={onClose} footer={actions}><form id={`${fieldId}-form`} onSubmit={submit}>{error&&<Notice tone="error" title="Chưa thể ngừng danh mục">{error}</Notice>}<p>Danh mục không còn xuất hiện trong lựa chọn mới. Lịch sử phân công và giá đã ghi nhận được giữ lại.</p></form></Modal>
  return <div className={styles.catalogBuilder}>
    <PageHeader title="Thiết lập danh mục cung ứng" description={`${classification.supplierName} · ${contract.code} · v${contract.version} · ${menu ? `Phiên bản ${menu.version}` : 'Bản nháp mới'}`} />
    {guard.prompt}
    <form id={`${fieldId}-form`} onSubmit={submit} className={styles.catalogBuilderForm}>
      {error && <Notice tone="error" title="Chưa thể lưu danh mục">{error}</Notice>}
      {stale && <Notice tone="warning" title="Đối chiếu phiên bản mới"><Button tone="secondary" disabled={busy} onClick={()=>{void supplierMenuApi.get(supplierId,menu!.menuId).then(setLatestMenu).catch((cause:unknown)=>setError(errorText(cause)))}}>Tải phiên bản để đối chiếu</Button>{latestMenu&&<><p>Máy chủ: {latestMenu.menuName} · v{latestMenu.version}. Bản nhập: {header.menuName}.</p><Button tone="secondary" disabled={latestMenu.status!=='DRAFT'} onClick={()=>{setExpectedVersion(latestMenu.version);setStale(false);setError('')}}>Dùng phiên bản mới và giữ bản nhập</Button></>}</Notice>}
      {intentState.error && <Notice tone="error" title="Cần đối chiếu yêu cầu đang chờ">{intentState.error}</Notice>}
      {pending && <Notice tone="warning" title="Có yêu cầu đang chờ đối chiếu">Nội dung đã gửi được giữ nguyên. Kiểm tra lại sẽ gửi đúng mã và nội dung cũ; không tạo thêm mục cung ứng.</Notice>}
      {retire ? <p>Danh mục sẽ không còn xuất hiện trong lựa chọn mới. Lịch sử phân công và giá đã ghi nhận được giữ lại.</p> : <>
        {libraryState.error && <Notice tone="error" title="Không tải được thư viện">{libraryState.error}</Notice>}
        {references.error && <Notice tone="error" title="Không tải được đơn vị">{references.error}</Notice>}
        {!libraryState.data && !libraryState.error ? <Loading label="Đang tải thư viện nguồn cung…" /> : <>
          <fieldset disabled={locked} className={styles.catalogMetadata}>
            <Field label="Tên danh mục *" htmlFor="aggregate-name"><input id="aggregate-name" className={controls.input} value={header.menuName} onChange={e=>{setDirty(true);setHeader(h=>({...h,menuName:e.target.value}))}} required /></Field>
            <Field label="Mã danh mục (tùy chọn)" htmlFor="aggregate-code"><input id="aggregate-code" className={controls.input} value={header.menuCode} disabled={Boolean(menu)} onChange={e=>{setDirty(true);setHeader(h=>({...h,menuCode:e.target.value}))}} /></Field>
            <VietnameseDateField id="aggregate-from" label="Hiệu lực từ ngày *" value={header.effectiveFrom} disabled={locked} required onDraftChange={()=>setDirty(true)} onIncompleteChange={inc=>setDateIncomplete(prev=>({...prev,from:inc}))} onChange={value=>{setDirty(true);setHeader(h=>({...h,effectiveFrom:value}))}} />
            <VietnameseDateField id="aggregate-to" label="Hiệu lực đến ngày" value={header.effectiveTo} disabled={locked} onDraftChange={()=>setDirty(true)} onIncompleteChange={inc=>setDateIncomplete(prev=>({...prev,to:inc}))} onChange={value=>{setDirty(true);setHeader(h=>({...h,effectiveTo:value}))}} />
            <Field label="Căn cứ áp dụng *" htmlFor="aggregate-evidence"><textarea id="aggregate-evidence" rows={2} className={controls.textarea} value={header.evidence} onChange={e=>{setDirty(true);setHeader(h=>({...h,evidence:e.target.value}))}} required /></Field>
          </fieldset>
          <nav className={styles.catalogSectionNav} aria-label="Các vùng thiết lập"><a href="#catalog-library">Thư viện nguồn cung</a><a href="#catalog-selection">Đã chọn ({programs.length+products.length})</a></nav>
          <div className={styles.aggregateColumns}>
            <section id="catalog-library" aria-labelledby="catalog-library-heading"><h3 id="catalog-library-heading">Thư viện nguồn cung</h3>
              <div className={styles.actionRow} role="group" aria-label="Loại nguồn cung">
                {classification.capabilities.includes('ONBOARD_SERVICE') && <Button tone={type==='SERVICE'?'primary':'secondary'} size="compact" onClick={()=>setType('SERVICE')} aria-pressed={type==='SERVICE'}>Dịch vụ</Button>}
                {classification.capabilities.includes('ONBOARD_ACTIVITY') && <Button tone={type==='ACTIVITY'?'primary':'secondary'} size="compact" onClick={()=>setType('ACTIVITY')} aria-pressed={type==='ACTIVITY'}>Hoạt động</Button>}
                {allowProducts && <Button tone={type==='PRODUCT'?'primary':'secondary'} size="compact" onClick={()=>setType('PRODUCT')} aria-pressed={type==='PRODUCT'}>Sản phẩm</Button>}
              </div>
              <Field label="Tìm trong thư viện" htmlFor="aggregate-search"><input id="aggregate-search" type="search" className={controls.input} value={search} onChange={e=>setSearch(e.target.value)} /></Field>
              <ul className={styles.catalogLibrary}>
                {(type==='PRODUCT' && allowProducts ? library.products.filter(p=>(p.name+' '+p.code).toLocaleLowerCase('vi').includes(search.toLocaleLowerCase('vi'))) : []).map(p=><li key={p.id}><div><strong>{p.name}</strong><div className={styles.subtext}>{p.code} · Giá tham khảo: {formatMoney(p.price,p.currency)}{products.some(row=>row.productId===p.id)&&<div>Đã thêm · {products.filter(row=>row.productId===p.id).length} quy cách</div>}</div></div><Button size="compact" tone="secondary" disabled={locked} onClick={()=>addProduct(p)}>{products.some(row=>row.productId===p.id)?'Thêm quy cách khác':'Thêm sản phẩm'}</Button></li>)}
                {(type==='SERVICE'||type==='ACTIVITY' ? filtered(type==='SERVICE'?library.services:library.activities) : []).map(option=>{
                  const existing=offerings.filter(o=>type==='SERVICE'?o.serviceId===option.id:o.activityId===option.id)
                  return <li key={option.id}><div><strong>{option.label}</strong>{existing.map(o=><div key={o.offeringId} className={styles.catalogLibraryChoice}><span>{o.code} · {formatMoney(o.unitCost,o.currency)} / {formatOfferingUnit(o.unit)}</span><Button size="compact" tone="secondary" disabled={locked || programs.some(p=>p.offeringId===o.offeringId)} onClick={()=>addProgram(option,type==='SERVICE'?'SERVICE':'ACTIVITY',o)}>{programs.some(p=>p.offeringId===o.offeringId)?'Đã thêm':'Chọn mục hiện có'}</Button></div>)}
                    {contract.status==='DRAFT' && <Button size="compact" tone="text" disabled={locked || programs.some(p=>!p.offeringId && p.kind===type && p.contextId===option.id)} onClick={()=>addProgram(option,type==='SERVICE'?'SERVICE':'ACTIVITY')}>Thêm mục mới</Button>}
                  </div></li>
                })}
              </ul>
            </section>
            <section id="catalog-selection" aria-labelledby="catalog-selection-heading"><h3 id="catalog-selection-heading">Danh mục đang thiết lập <span className={styles.subtext}>({programs.length+products.length} mục)</span></h3>
              {!programs.length && <p className={styles.subtext}>Chọn dịch vụ hoặc hoạt động bên trái. Mục đầu tiên xác định ngữ cảnh sản phẩm.</p>}
              <ul className={styles.catalogSelectionList}>
              {programs.map((p,index)=><li key={p.offeringId ?? `${p.kind}:${p.contextId}`}><div><strong>{p.name}</strong><p className={styles.subtext}>{index===0?'Ngữ cảnh chính · ':''}{p.code || 'Mục mới'} · {formatMoney(p.unitCost,p.currency)} / {formatOfferingUnit(p.unit)} · {FULFILLMENT_MODE_LABELS[p.fulfillmentMode]}<br/>{p.kind==='SERVICE'?'Dịch vụ':'Hoạt động'} · Hạn mức: {p.maxQuantity || 'Không giới hạn'} · Bản nháp</p></div><div className={styles.actionRow}><Button tone="secondary" size="compact" disabled={locked} onClick={()=>setItemEditor({kind:'PROGRAM',index,value:{...p}})}>Chỉnh sửa</Button><Button tone="text" size="compact" disabled={locked} aria-label={`Bỏ ${p.name}`} onClick={()=>{if(index===0 && products.length){setError('Bỏ sản phẩm đã chọn trước khi thay ngữ cảnh chính.');return}setDirty(true);setPrograms(rows=>rows.filter((_,i)=>i!==index))}}>Bỏ mục</Button></div></li>)}
              {products.map((p,index)=><li key={`${p.productId}:${index}`}><div><strong>{p.displayName}</strong><p className={styles.subtext}>{p.itemCode} · {p.portionDescription} · {formatProductUnit(p.unitCode)}<br/>Vốn: {formatMoney(p.unitCostVnd,'VND')} · Tham khảo: {formatMoney(p.referenceSalePriceVnd,'VND')} · {p.enabled?'Cho phép sử dụng':'Tạm ngưng'}</p></div><div className={styles.actionRow}><Button tone="secondary" size="compact" disabled={locked} onClick={()=>setItemEditor({kind:'PRODUCT',index,value:{...p}})}>Chỉnh sửa</Button><Button tone="text" size="compact" disabled={locked} aria-label={`Bỏ ${p.displayName}`} onClick={()=>{setDirty(true);setProducts(rows=>rows.filter((_,i)=>i!==index))}}>Bỏ sản phẩm</Button></div></li>)}
              </ul>
            </section>
          </div>
          <p className={styles.subtext}>Đơn giá được quản lý riêng theo từng mục. Danh mục không có giá bán tổng bắt buộc. Lưu bản nháp không kích hoạt danh mục.</p>
        </>}
      </>}

    </form>
    <footer className={styles.catalogActionBar}><div><strong>{programs.length+products.length} mục · {programs.filter(p=>p.kind==='SERVICE').length} dịch vụ · {programs.filter(p=>p.kind==='ACTIVITY').length} hoạt động · {products.length} sản phẩm</strong><div className={styles.subtext}>{dirty?'Có thay đổi chưa lưu':'Bản nháp chưa kích hoạt'}</div></div>{actions}</footer>
    {itemEditor&&<Modal wide title={itemEditor.kind==='PROGRAM'?itemEditor.value.name:itemEditor.value.displayName} onClose={()=>{setItemEditor(null);setItemDirty(false)}} footer={<><Button tone="secondary" data-overlay-dismiss onClick={()=>{setItemEditor(null);setItemDirty(false)}}>Hủy</Button><Button type="submit" form={`${fieldId}-item-form`} disabled={locked}>Áp dụng vào bản nháp</Button></>}>
      <form id={`${fieldId}-item-form`} onSubmit={applyItem}>{itemEditor.kind==='PROGRAM'?<><ProgramConfiguration value={itemEditor.value} units={references.data?.units??[]} ships={library.ships} locked={locked} onChange={value=>{setItemDirty(true);setItemEditor({...itemEditor,value})}}/>{itemEditor.value.offeringId&&<><p className={styles.subtext}>Điều kiện hợp đồng được giữ nguyên trong danh mục này.</p><ButtonLink tone="secondary" to={`/operations/suppliers/${encodeURIComponent(supplierId)}?tab=catalog&contractId=${encodeURIComponent(contract.contractId)}&manage=offerings`}>Mở mục hợp đồng để chỉnh sửa</ButtonLink></>}</>:((p,index)=>(<fieldset disabled={locked} className={styles.catalogFields}>
                  <Field htmlFor={`${fieldId}-product-${index}-12`} label="Mã mục *"><input id={`${fieldId}-product-${index}-12`} className={controls.input} value={p.itemCode} onChange={e=>patchProduct(index,{itemCode:e.target.value})} required /></Field>
                  <Field htmlFor={`${fieldId}-product-${index}-13`} label="Tên hiển thị *"><input id={`${fieldId}-product-${index}-13`} className={controls.input} value={p.displayName} onChange={e=>patchProduct(index,{displayName:e.target.value})} required /></Field>
                  <Field htmlFor={`${fieldId}-product-${index}-14`} label="Quy cách / khẩu phần *"><input id={`${fieldId}-product-${index}-14`} className={controls.input} value={p.portionDescription} onChange={e=>patchProduct(index,{portionDescription:e.target.value})} required /></Field>
                  <Field htmlFor={`${fieldId}-product-${index}-15`} label="Đơn vị sản phẩm *"><input id={`${fieldId}-product-${index}-15`} className={controls.input} value={p.unitCode} onChange={e=>patchProduct(index,{unitCode:e.target.value})} required /></Field>
                  <Field htmlFor={`${fieldId}-product-${index}-16`} label="Giá vốn (VND) *"><input id={`${fieldId}-product-${index}-16`} type="number" min={0} step="any" className={controls.input} value={p.unitCostVnd} onChange={e=>patchProduct(index,{unitCostVnd:e.target.value})} required /></Field>
                  <Field htmlFor={`${fieldId}-product-${index}-17`} label="Giá bán tham khảo (VND) *"><input id={`${fieldId}-product-${index}-17`} type="number" min="0.0001" step="any" className={controls.input} value={p.referenceSalePriceVnd} onChange={e=>patchProduct(index,{referenceSalePriceVnd:e.target.value})} required /></Field>
                  <Field htmlFor={`${fieldId}-product-${index}-18`} label="Thuế"><select id={`${fieldId}-product-${index}-18`} className={controls.select} value={p.taxCode??''} onChange={e=>patchProduct(index,{taxCode:e.target.value||null})}><option value="">Chưa chọn thuế</option>{library.taxes.filter(t=>t.active || t.taxCode===p.taxCode).map(t=><option key={t.taxCode} value={t.taxCode}>{t.label}</option>)}{p.taxCode && !library.taxes.some(t=>t.taxCode===p.taxCode) && <option value={p.taxCode}>{p.taxCode} — dữ liệu hiện có</option>}</select></Field>
                  <Field htmlFor={`${fieldId}-product-${index}-19`} label="Căn cứ sản phẩm *"><input id={`${fieldId}-product-${index}-19`} className={controls.input} value={p.evidence} onChange={e=>patchProduct(index,{evidence:e.target.value})} required /></Field>
                  <label><input type="checkbox" checked={p.taxIncluded} onChange={e=>patchProduct(index,{taxIncluded:e.target.checked})} /> Giá đã gồm thuế</label>
                  <label><input type="checkbox" checked={p.enabled} onChange={e=>patchProduct(index,{enabled:e.target.checked})} /> Cho phép sử dụng sản phẩm</label>
                </fieldset>))(itemEditor.value,itemEditor.index)}</form>
    </Modal>}
  </div>
}
