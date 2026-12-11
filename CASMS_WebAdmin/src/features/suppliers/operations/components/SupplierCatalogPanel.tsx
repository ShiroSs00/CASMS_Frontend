import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { ActionOverflowMenu, Button, DataTable, Empty, Field, Loading, Modal, Notice, Panel } from '@/shared/ui'
import controls from '@/shared/ui/Controls.module.css'
import { supplierV3Api } from '../api/supplier-v3-api'
import { supplierMenuApi, type SupplierMenu } from '../api/supplier-menu-api'
import { formatContractStatus, formatCostComponent, formatIsoDate, formatOfferingUnit, formatSupplierV3Error, supplierBlockerLabel, type SupplierClassificationDto, type SupplierContractDto, type SupplierOfferingDto } from '../model/supplier-v3'
import { CATALOG_ERROR_MESSAGES, formatCatalogMoney as formatMoney, formatProductUnit, type SupplyCatalogView } from '../model/supply-catalog'
import { evaluateMenuCatalogueCreationEligibility, supportsSupplierMenus } from '../model/supplier-role-policy'
import { SupplierOfferingsPanel } from './SupplierOfferingsPanel'
import { SupplierAggregateEditor } from './SupplierAggregateEditor'
import styles from './SupplierOperations.module.css'

type Props = { supplierId: string; classification: SupplierClassificationDto; contracts: SupplierContractDto[]; selectedContractId: string; onSelectContract: (contractId: string) => void; canUpdate: boolean; onOpenStations: (contractId: string, offeringId: string) => void; onChanged?: () => void; initialView?: 'offerings' | 'menus' }
type CatalogRow = {key:string;name:string;code:string;type:'SERVICE'|'ACTIVITY'|'PRODUCT'|'EXCURSION';unit:string;cost:string;max:string;component:string;blockers:string[]|null;life:string;offeringId:string;menuId?:string;technical:Array<[string,string]>}
const catalogueError = (error: unknown, fallback: string) => { const code=error&&typeof error==='object'&&'code'in error?String(error.code):''; return CATALOG_ERROR_MESSAGES[code]??formatSupplierV3Error(error,fallback) }
const menuStatusLabel = (value: string) => ({DRAFT:'Bản nháp',ESTIMATE:'Ước tính',ACTIVE:'Đang áp dụng',RETIRED:'Ngừng áp dụng'}[value] ?? 'Chưa xác định')
export function SupplierCatalogPanel(props: Props) {
  const contract = props.contracts.find(c=>c.contractId===props.selectedContractId) ?? props.contracts.find(c=>c.status==='DRAFT') ?? props.contracts[0]
  if (!contract) return <Panel title="Danh mục cung ứng"><Empty title="Chưa có hợp đồng cung ứng">Tạo hợp đồng bản nháp trước khi thiết lập danh mục.</Empty></Panel>
  return <ContractCatalog key={`${props.supplierId}:${contract.contractId}`} {...props} contract={contract} />
}
function ContractCatalog({supplierId,classification,contracts,contract,onSelectContract,canUpdate,onOpenStations,onChanged}: Props & {contract:SupplierContractDto}) {
  const navigate=useNavigate()
  const catalogRoute=(menuId?:string,edit=false)=>`/operations/suppliers/${encodeURIComponent(supplierId)}/catalog/${encodeURIComponent(contract.contractId)}/${menuId?encodeURIComponent(menuId)+(edit?'/edit':''):'new'}`
  const showMenus = supportsSupplierMenus(classification)
  const [tick,setTick]=useState(0)
  const [state,setState]=useState<{key:number;catalog:SupplyCatalogView|null;offerings:SupplierOfferingDto[];menus:SupplierMenu[];error:string}>({key:-1,catalog:null,offerings:[],menus:[],error:''})
  const [search,setSearch]=useState('')
  const [type,setType]=useState('ALL')
  const [availability,setAvailability]=useState('ALL')
  const [manageOpen,setManageOpen]=useState(new URLSearchParams(window.location.search).get('manage')==='offerings')
  const [editor,setEditor]=useState<{menu?:SupplierMenu;retire?:boolean}|null>(null)
  const mutationLock=useRef(false)
  const [activateTarget,setActivateTarget]=useState<SupplierMenu|null>(null)
  const [newVersion,setNewVersion]=useState<SupplierMenu|null>(null)
  const [detail,setDetail]=useState<{name:string;values:Array<[string,string]>}|null>(null)
  const [mutationError,setMutationError]=useState('')
  const [busy,setBusy]=useState(false)
  const [unknown,setUnknown]=useState(false)
  const refresh=()=>{setTick(t=>t+1);onChanged?.()}
  useEffect(()=>{
    const controller=new AbortController()
    void Promise.all([
      supplierV3Api.supplyCatalog(supplierId,contract.contractId,controller.signal),
      supplierV3Api.listOfferings(supplierId,contract.contractId,controller.signal),
      showMenus?supplierMenuApi.list(supplierId,undefined,controller.signal):Promise.resolve([]),
    ]).then(([catalog,offerings,menus])=>{
      if(controller.signal.aborted)return
      const related=new Set(offerings.map(o=>o.offeringId))
      setState({key:tick,catalog,offerings,menus:menus.filter(m=>related.has(m.offeringId??'') || (m.programItems??[]).some(p=>related.has(p.offeringId))),error:''})
    }).catch((error:unknown)=>{if(!controller.signal.aborted)setState({key:tick,catalog:null,offerings:[],menus:[],error:formatSupplierV3Error(error,'Không tải được danh mục cung ứng. Dữ liệu chưa được xác định.')})})
    return()=>controller.abort()
  },[supplierId,contract.contractId,tick,showMenus,classification.capabilities])
  const loading=state.key!==tick
  const catalog=state.catalog
  const programRows=[...(classification.capabilities.includes('ONBOARD_SERVICE')?catalog?.services??[]:[]),...(classification.capabilities.includes('ONBOARD_ACTIVITY')?catalog?.activities??[]:[])]
  const rows: CatalogRow[]=programRows.map(p=>({key:`offering:${p.offeringId}`,name:p.contextName,code:p.offeringCode,type:p.contextType==='ACTIVITY'?'ACTIVITY':'SERVICE',unit:p.unit,cost:formatMoney(p.unitCost,p.currency),max:p.maxQuantity==null?'Không giới hạn':String(p.maxQuantity),component:formatCostComponent(p.costComponent==='ALL_IN'||p.costComponent==='DIRECT_NON_LABOR'?p.costComponent:null),blockers:p.blockers,life:formatContractStatus(p.contractStatus),offeringId:p.offeringId,menuId:p.menuIds[0],technical:[['Mục cung ứng',p.offeringId],['Hợp đồng',p.contractId],['Ngữ cảnh',p.contextId]] as Array<[string,string]>}))
  for(const p of showMenus?catalog?.products??[]:[])rows.push({key:`product:${p.menuItemId}`,name:p.displayName,code:p.itemCode,type:'PRODUCT',unit:p.unitCode,cost:formatMoney(p.unitCostVnd,'VND'),max:'Theo phân công chuyến',component:'Sản phẩm thực đơn',blockers:p.blockers,life:menuStatusLabel(p.menuStatus),offeringId:p.offeringId??'',menuId:p.menuId,technical:[['Sản phẩm',p.productId],['Mục thực đơn',p.menuItemId],['Thực đơn',p.menuId],['Phiên bản',String(p.menuVersion)],['Ngữ cảnh',p.contextId],['Giá bán tham khảo',formatMoney(p.referenceSalePriceVnd,'VND')],['Thuế',p.taxCode??'Chưa khai báo'],['Giá gồm thuế',p.taxIncluded?'Có':'Không'],['Cho phép sử dụng',p.enabled?'Có':'Không']]})
  for(const e of classification.capabilities.includes('SHORE_TOUR')?catalog?.excursions??[]:[]){
    const verifiedName=e.excursionName.trim()
    const nameLabel=verifiedName || (e.definitionStatus==='MISSING'?'Chưa tìm thấy định nghĩa tour':'Máy chủ chưa cung cấp tên tour')
    const excursionLabel=e.destinationName?`${nameLabel} · ${e.destinationName}`:nameLabel
    const defStatusLabel=({ACTIVE:'Đang áp dụng',DRAFT:'Bản nháp',INACTIVE:'Tạm ngưng',RETIRED:'Ngừng áp dụng'} as Record<string,string>)[e.definitionStatus]??e.definitionStatus
    rows.push({
      key:`tour:${e.offeringId}`,
      name:excursionLabel,
      code:`${e.offeringCode} · ${e.contractCode}`,
      type:'EXCURSION',
      unit:e.unit,
      cost:formatMoney(e.unitCost,e.currency),
      max:e.maxQuantity==null?'Không giới hạn':String(e.maxQuantity),
      component:formatCostComponent(e.costComponent==='ALL_IN'||e.costComponent==='DIRECT_NON_LABOR'?e.costComponent:null),
      blockers:e.blockers,
      life:formatContractStatus(e.contractStatus),
      offeringId:e.offeringId,
      menuId:undefined,
      technical:[
        ['Tour trên bờ',e.excursionName],
        ['Mã tour',e.excursionCode??'Chưa khai báo'],
        ['Trạng thái định nghĩa tour',defStatusLabel],
        ['Điểm đến',e.destinationName??'Chưa khai báo'],
        ['Hợp đồng cung ứng',`${e.contractCode} (${formatContractStatus(e.contractStatus)})`],
        ['Lập kế hoạch',e.planningReady?'Đủ điều kiện lập kế hoạch':'Cần hoàn thiện'],
        ['Vận hành',e.operationalReady?'Đủ điều kiện vận hành':'Cần hoàn thiện'],
        ['Mục cung ứng',e.offeringId],
        ['Mã định nghĩa tour',e.excursionId],
      ],
    })
  }
  const filtered=rows.filter(p=>(type==='ALL'||p.type===type)&&(availability==='ALL'||(availability==='BLOCKED'?Boolean(p.blockers?.length):p.blockers!==null&&p.blockers.length===0))&&`${p.name} ${p.code}`.toLocaleLowerCase('vi').includes(search.toLocaleLowerCase('vi')))
  const eligible=state.offerings.filter(o=>Boolean(o.serviceId||o.activityId))
  const menuEligibility=evaluateMenuCatalogueCreationEligibility({classification,contract,offerings:state.offerings,catalog})
  const canCreateMenu=menuEligibility.eligible
  const createNewVersion=async()=>{
    if(!newVersion||busy||unknown||!canUpdate||mutationLock.current)return
    mutationLock.current=true
    setBusy(true);setMutationError('')
    try { const created=await supplierMenuApi.createNewVersion(supplierId,newVersion.menuId);const latest=await supplierMenuApi.get(supplierId,created.menuId);setNewVersion(null);refresh();navigate(catalogRoute(latest.menuId,true)) }
    catch(error){if(mutationOutcomeUnknown(error))setUnknown(true);setMutationError(catalogueError(error,'Không thể tạo phiên bản danh mục.'))}
    finally{mutationLock.current=false;setBusy(false)}
  }
  const activate=async()=>{
    if(!activateTarget||!canUpdate||unknown||mutationLock.current)return
    mutationLock.current=true;setBusy(true);setMutationError('')
    try { await supplierMenuApi.activate(supplierId,activateTarget.menuId,activateTarget.version);await Promise.all([supplierMenuApi.get(supplierId,activateTarget.menuId),supplierV3Api.readiness(supplierId)]);setActivateTarget(null);refresh() }
    catch(error){if(mutationOutcomeUnknown(error))setUnknown(true);setMutationError(catalogueError(error,'Không thể kích hoạt danh mục.'))}
    finally{mutationLock.current=false;setBusy(false)}
  }
  return <div className={styles.tabPanel}>
    <Panel className={styles.catalogDirectory} title="Danh mục cung ứng" subtitle={`${contract.code} · v${contract.version} · ${formatIsoDate(contract.validFrom)} – ${formatIsoDate(contract.validTo)} · ${formatContractStatus(contract.status)}`} actions={<div className={styles.actionRow}>
      {canUpdate&&!showMenus&&classification.capabilities.includes('SHORE_TOUR')&&contract.status==='DRAFT'&&<Button onClick={()=>setManageOpen(true)}>Thêm mục cung ứng</Button>}
      {canUpdate&&showMenus&&<Button disabled={loading||Boolean(state.error)||unknown||!canCreateMenu} onClick={()=>navigate(catalogRoute())}>Tạo danh mục thực đơn</Button>}
      <ActionOverflowMenu label="Thao tác danh mục cung ứng" disabled={loading||busy} items={[{id:'refresh',label:'Làm mới dữ liệu',onSelect:refresh},...(canUpdate?[{id:'manage',label:showMenus?'Quản lý mục hợp đồng':'Thiết lập mục hợp đồng',onSelect:()=>setManageOpen(true)}]:[])]}/>
    </div>}>
      {!showMenus&&<p className={styles.subtext}>Tour trên bờ được thiết lập trực tiếp theo mục hợp đồng, không dùng danh mục thực đơn.</p>}
      {showMenus&&!loading&&!state.error&&!canCreateMenu&&menuEligibility.reason&&<p className={styles.subtext}>{menuEligibility.reason}</p>}
      <div className={styles.catalogToolbar}>
        <Field label="Hợp đồng" htmlFor="unified-contract"><select id="unified-contract" className={controls.select} value={contract.contractId} onChange={e=>onSelectContract(e.target.value)}>{contracts.map(c=><option key={c.contractId} value={c.contractId}>{c.code} · v{c.version} · {formatContractStatus(c.status)}</option>)}</select></Field>
        <Field label="Tìm tên hoặc mã" htmlFor="unified-search"><input id="unified-search" type="search" className={controls.input} value={search} onChange={e=>setSearch(e.target.value)}/></Field>
        <Field label="Loại cung ứng" htmlFor="unified-type"><select id="unified-type" className={controls.select} value={type} onChange={e=>setType(e.target.value)}><option value="ALL">Tất cả loại phù hợp</option>{classification.capabilities.includes('ONBOARD_SERVICE')&&<option value="SERVICE">Dịch vụ</option>}{classification.capabilities.includes('ONBOARD_ACTIVITY')&&<option value="ACTIVITY">Hoạt động</option>}{showMenus&&<option value="PRODUCT">Sản phẩm</option>}{classification.capabilities.includes('SHORE_TOUR')&&<option value="EXCURSION">Tour trên bờ</option>}</select></Field>
        <Field label="Điều kiện sử dụng" htmlFor="unified-status"><select id="unified-status" className={controls.select} value={availability} onChange={e=>setAvailability(e.target.value)}><option value="ALL">Tất cả</option><option value="AVAILABLE">Không có vướng mắc được báo</option><option value="BLOCKED">Cần hoàn thiện</option></select></Field>
      </div>
      {loading?<Loading label="Đang tải danh mục cung ứng…"/>:state.error?<Notice tone="error" title="Chưa xác định danh mục"><p>{state.error}</p><Button tone="secondary" onClick={refresh}>Thử lại</Button></Notice>:<>
        <p className={styles.subtext}>{filtered.length} mục · Giá và hạn mức riêng theo từng mục.<span className={styles.catalogScrollHint}> Vuốt ngang bảng để xem thêm; thao tác ở cột cuối.</span></p>
        {filtered.length===0?<Empty title="Chưa có mục cung ứng phù hợp">Thử bộ lọc khác hoặc thiết lập danh mục cho hợp đồng.</Empty>:<div className={`${styles.tableScroll} ${styles.catalogTable}`}><DataTable label="Danh mục cung ứng thống nhất" headers={['Tên cung ứng','Loại','Đơn vị','Giá theo mục','Hạn mức','Trạng thái','Thao tác']} numericColumns={[3,4]}>
          {filtered.map(p=><tr key={p.key}><th scope="row"><button type="button" className={styles.catalogName} onClick={()=>setDetail({name:p.name,values:[['Thành phần chi phí',p.component],...(p.blockers??[]).map(b=>['Điều kiện',supplierBlockerLabel(b)] as [string,string]),...p.technical]})}>{p.name}</button><div className={styles.subtext}>{p.code}</div></th><td>{{SERVICE:'Dịch vụ',ACTIVITY:'Hoạt động',PRODUCT:'Sản phẩm',EXCURSION:'Tour trên bờ'}[p.type]}</td><td>{p.type==='PRODUCT'?formatProductUnit(p.unit):formatOfferingUnit(p.unit)}</td><td data-numeric="true"><span className={styles.subtext}>Giá vốn</span><div>{p.cost}</div>{p.type==='PRODUCT'&&<><span className={styles.subtext}>Tham khảo</span><div>{p.technical.find(([label])=>label==='Giá bán tham khảo')?.[1]}</div></>}</td><td data-numeric="true">{p.max}</td><td><div className={styles.statusStack}><span>{p.life}</span><span className={styles.subtext}>{p.blockers?.length?`Cần hoàn thiện: ${supplierBlockerLabel(p.blockers[0])}`:p.blockers===null?'Chưa đánh giá':'Đủ điều kiện sử dụng'}</span></div></td><td><Button tone="text" size="compact" autoWidth onClick={()=>setDetail({name:p.name,values:[['Thành phần chi phí',p.component],...(p.blockers??[]).map(b=>['Điều kiện',supplierBlockerLabel(b)] as [string,string]),...p.technical]})}>Xem chi tiết</Button><ActionOverflowMenu label={`Thao tác ${p.name}`} items={[...(canUpdate&&p.type!=='PRODUCT'?[{id:'manage',label:'Quản lý mục hợp đồng',onSelect:()=>setManageOpen(true)}]:[]),...(canUpdate&&p.menuId&&state.menus.some(m=>m.menuId===p.menuId&&m.status==='DRAFT')?[{id:'edit-menu',label:'Chỉnh sửa danh mục',onSelect:()=>navigate(catalogRoute(p.menuId,true))}]:[])]}/></td></tr>)}
        </DataTable></div>}
        {showMenus&&state.menus.length>0&&<section aria-label="Phiên bản danh mục"><h3>Phiên bản danh mục</h3><div className={styles.tableScroll}><DataTable label="Phiên bản danh mục" headers={['Danh mục','Phiên bản','Hiệu lực','Vòng đời','Thao tác']}>
          {state.menus.map(m=><tr key={m.menuId}><th scope="row"><button className={styles.catalogName} onClick={()=>navigate(catalogRoute(m.menuId))}>{m.menuName}</button><div className={styles.subtext}>{m.menuCode}</div></th><td>v{m.version}</td><td>{formatIsoDate(m.effectiveFrom)} – {formatIsoDate(m.effectiveTo)}</td><td>{menuStatusLabel(m.status)}</td><td><Button tone="text" size="compact" autoWidth onClick={()=>navigate(catalogRoute(m.menuId))}>Xem chi tiết</Button><ActionOverflowMenu label={`Thao tác danh mục ${m.menuName} v${m.version}`} disabled={busy||unknown} items={[
            ...(canUpdate&&m.status==='DRAFT'?[{id:'edit',label:'Chỉnh sửa bản nháp',onSelect:()=>navigate(catalogRoute(m.menuId,true))}]:[]),
            ...(canUpdate&&m.status==='DRAFT'?[{id:'activate',label:'Kích hoạt danh mục',onSelect:()=>{setMutationError('');setActivateTarget(m)}}]:[]),
            ...(canUpdate&&m.status!=='DRAFT'?[{id:'version',label:'Tạo phiên bản mới',onSelect:()=>{setMutationError('');setNewVersion(m)}}]:[]),
            ...(canUpdate&&m.status!=='RETIRED'?[{id:'retire',label:'Ngừng danh mục',danger:true,onSelect:()=>setEditor({menu:m,retire:true})}]:[]),
          ]}/></td></tr>)}
        </DataTable></div></section>}
      </>}
    </Panel>
    {detail&&<Modal title={detail.name} onClose={()=>setDetail(null)}><dl className={styles.defList}>{detail.values.map(([label,value])=><div key={`${label}:${value}`} className={`${styles.defItem} ${styles.fullSpan}`}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></Modal>}
    {manageOpen&&<Modal large title="Quản lý mục hợp đồng" onClose={()=>{setManageOpen(false);refresh()}}><SupplierOfferingsPanel supplierId={supplierId} classification={classification} contracts={[contract]} selectedContractId={contract.contractId} onSelectContract={()=>undefined} canUpdate={canUpdate} onOpenStations={onOpenStations} onChanged={refresh}/></Modal>}
    {editor&&<SupplierAggregateEditor supplierId={supplierId} classification={classification} contract={contract} offerings={eligible} menu={editor.menu} retire={editor.retire} canUpdate={canUpdate} onClose={()=>setEditor(null)} onSaved={refresh}/>}
    {activateTarget&&<Modal title={`Kích hoạt ${activateTarget.menuName}?`} busy={busy} onClose={()=>setActivateTarget(null)}><p>Chỉ kích hoạt khi hợp đồng, thời hạn, mục cung ứng và sản phẩm đáp ứng điều kiện máy chủ.</p>{mutationError&&<Notice tone="error" title={unknown?'Chưa xác định kết quả':'Chưa thể kích hoạt'}>{mutationError}</Notice>}<div className={styles.actionRowEnd}><Button tone="secondary" disabled={busy} onClick={()=>setActivateTarget(null)}>Hủy</Button><Button busy={busy} disabled={unknown} onClick={()=>void activate()}>Kích hoạt danh mục</Button></div></Modal>}
    {newVersion&&<Modal title={`Tạo phiên bản mới của ${newVersion.menuName}?`} busy={busy} onClose={()=>setNewVersion(null)}><p>Phiên bản mới ở trạng thái nháp. Lịch sử và phiên bản đã ban hành được giữ nguyên.</p>{mutationError&&<Notice tone="error" title={unknown?'Chưa xác định kết quả tạo':'Không thể tạo phiên bản'}>{mutationError}</Notice>}<div className={styles.actionRowEnd}><Button tone="secondary" disabled={busy} onClick={()=>setNewVersion(null)}>Hủy</Button><Button busy={busy} disabled={unknown} onClick={()=>void createNewVersion()}>Tạo phiên bản nháp</Button></div></Modal>}
  </div>
}
