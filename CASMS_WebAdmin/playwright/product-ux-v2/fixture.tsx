// Synthetic component fixture. No authentication or production mutations.
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { Tabs } from '../../src/shared/ui/Tabs'
import { PageHeader, Field, Button, Panel } from '../../src/shared/ui/AdminUI'
import { SourcePicker } from '../../src/features/trip-planning/components/SourcePicker'
import { SupplierOfferingsPanel } from '../../src/features/suppliers/operations/components/SupplierOfferingsPanel'
import { SupplierStationsPanel } from '../../src/features/suppliers/operations/components/SupplierStationsPanel'
import { setSessionAccess } from '../../src/shared/auth'
import { setApiAccessToken } from '../../src/shared/api'
import '../../src/styles/fonts.css'
import '../../src/styles/tokens.css'
import '../../src/styles/reset.css'
import '../../src/styles/global.css'

const items = [{ key: 'overview', label: 'Tổng quan' }, { key: 'schedule', label: 'Lịch trình' }, { key: 'coordination', label: 'Phối hợp chuyến' }, { key: 'packages', label: 'Gói và giá' }, { key: 'dossier', label: 'Hồ sơ xét duyệt' }]
function Fixture() {
  const [tab, setTab] = useState('overview')
  const [selected, setSelected] = useState('')
  return <main style={{ maxWidth: '72rem', margin: 'auto', padding: 'var(--space-4)' }}>
    <p>Kiểm chứng thành phần · Dữ liệu giả lập</p>
    <PageHeader title="Chuẩn bị chuyến Vịnh Hạ Long" breadcrumbItems={[{ label: 'Chuyến khởi hành', to: '/' }]} actions={<Button>Lưu thay đổi</Button>} />
    <Tabs id="ux-fixture" label="Nội dung chuyến khởi hành" value={tab} items={items} onChange={setTab} />
    {items.map(item => <section key={item.key} id={`ux-fixture-panel-${item.key}`} role="tabpanel" aria-labelledby={`ux-fixture-tab-${item.key}`} hidden={tab !== item.key} tabIndex={0}>
      <Panel title={item.label}><p>Nội dung kiểm chứng của {item.label.toLocaleLowerCase('vi')}.</p></Panel>
    </section>)}
    <Panel title="Chọn cảng khởi hành"><SourcePicker id="port" label="Cảng khởi hành" placeholder="Chọn cảng" emptyMessage="Chưa có cảng" value={selected} options={[{id:'port-1',label:'HL — Cảng Hạ Long',name:'Cảng Hạ Long'},{id:'port-2',label:'DN — Cảng Đà Nẵng',name:'Cảng Đà Nẵng'}]} loading={false} loadError="" readOnly={false} retry={()=>{}} onBlur={()=>{}} onChange={setSelected} /></Panel>
    <Field htmlFor="contact" label="Người liên hệ" hint="Tên người phụ trách chuyến"><input id="existing-contact" defaultValue="Nguyễn An" /></Field>
  </main>
}
const supplier = new URLSearchParams(location.search).has('supplier')
const stations = new URLSearchParams(location.search).get('supplier') === 'stations'
if (supplier) {
  setSessionAccess({status:'ready',userId:'synthetic-ux-v2',roles:['OPERATIONS_MANAGER'],permissions:['SUPPLIER_READ','SUPPLIER_UPDATE','SERVICE_READ','ACTIVITY_READ','EXCURSION_READ','SHIP_READ','SHIP_CONFIGURATION_READ'],error:''})
  setApiAccessToken('synthetic-local-fixture-only')
}
const element = supplier ? <main style={{maxWidth:'72rem',margin:'auto',padding:'var(--space-4)'}}>
  <h1>Nguồn cung ứng · Dữ liệu giả lập</h1>
  {stations ? <SupplierStationsPanel supplierId="00000000-0000-4000-8000-000000000001"
    classification={{supplierId:'00000000-0000-4000-8000-000000000001',supplierName:'Đối tác kiểm chứng',status:'ACTIVE',verificationStatus:'VERIFIED',engagementType:'LONG_TERM',capabilities:['ONBOARD_SERVICE']}}
    contracts={[{contractId:'00000000-0000-4000-8000-000000000002',code:'FIXTURE-CONTRACT',version:1,status:'ACTIVE',engagementType:'LONG_TERM',validFrom:'2031-01-01',validTo:'2031-12-31',terms:'Dữ liệu giả lập',previousContractId:null,signedOn:'2031-01-01',documentRef:'FIXTURE'}]} canUpdate /> : <SupplierOfferingsPanel supplierId="00000000-0000-4000-8000-000000000001"
    classification={{supplierId:'00000000-0000-4000-8000-000000000001',supplierName:'Đối tác kiểm chứng',status:'ACTIVE',verificationStatus:'VERIFIED',engagementType:'LONG_TERM',capabilities:['ONBOARD_SERVICE','ONBOARD_ACTIVITY','SHORE_TOUR']}}
    contracts={[{contractId:'00000000-0000-4000-8000-000000000002',code:'FIXTURE-CONTRACT',version:1,status:'DRAFT',engagementType:'LONG_TERM',validFrom:'2031-01-01',validTo:'2031-12-31',terms:'Dữ liệu giả lập',previousContractId:null,signedOn:null,documentRef:null}]}
    selectedContractId="00000000-0000-4000-8000-000000000002" onSelectContract={()=>{}} canUpdate onOpenStations={()=>{}} />}
</main> : <Fixture />
createRoot(document.getElementById('root')!).render(<RouterProvider router={createMemoryRouter([{ path: '*', element }])} />)
