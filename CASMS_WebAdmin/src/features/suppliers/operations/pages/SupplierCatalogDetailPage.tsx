import { useParams } from 'react-router'
import { useSessionAccess } from '@/shared/auth'
import { ButtonLink, DataTable, Loading, Notice, PageHeader, Panel } from '@/shared/ui'
import { AdminShell } from '@/shared/ui/admin-shell'
import { formatIsoDate, FULFILLMENT_MODE_LABELS, formatOfferingUnit } from '../model/supplier-v3'
import { formatCatalogMoney, formatProductUnit } from '../model/supply-catalog'
import { useSupplierCatalogContext } from './useSupplierCatalogContext'
import styles from '../components/SupplierOperations.module.css'
export function SupplierCatalogDetailPage(){
 const {supplierId='',contractId='',menuId=''}=useParams(),access=useSessionAccess()
 const state=useSupplierCatalogContext(supplierId,contractId,menuId)
 const base=`/operations/suppliers/${encodeURIComponent(supplierId)}/catalog/${encodeURIComponent(contractId)}/${encodeURIComponent(menuId)}`
 const menu=state.data?.menu
 const primary=state.data?.offerings.find(o=>o.offeringId===menu?.offeringId)
 return <AdminShell><div className={styles.page}>{state.loading?<Loading label="Đang tải chi tiết danh mục…"/>:!state.data||!menu?<Notice tone="error" title="Không thể mở danh mục">{state.error}</Notice>:<>
  <PageHeader title={menu.menuName} description={`${menu.menuCode} · Phiên bản ${menu.version}`} actions={<div className={styles.actionRow}><ButtonLink tone="secondary" to={`/operations/suppliers/${encodeURIComponent(supplierId)}?tab=catalog&contractId=${encodeURIComponent(contractId)}`}>Trở về danh mục</ButtonLink>{menu.status==='DRAFT'&&access.can({mode:'ALL',permissions:['SUPPLIER_UPDATE'],roles:['OPERATIONS_MANAGER']})&&<ButtonLink to={`${base}/edit`}>Chỉnh sửa danh mục</ButtonLink>}</div>}/>
  <Panel title="Thông tin danh mục"><dl className={styles.catalogFacts}><div><dt>Nhà cung ứng</dt><dd>{state.data.classification.supplierName}</dd></div><div><dt>Hợp đồng</dt><dd>{state.data.contract.code} · v{state.data.contract.version}</dd></div><div><dt>Vòng đời danh mục</dt><dd>{{DRAFT:'Bản nháp',ACTIVE:'Đang áp dụng',RETIRED:'Ngừng áp dụng',ESTIMATE:'Ước tính'}[menu.status]??'Chưa xác định'}</dd></div><div><dt>Hiệu lực</dt><dd>{formatIsoDate(menu.effectiveFrom)} – {formatIsoDate(menu.effectiveTo)}</dd></div><div><dt>Căn cứ áp dụng</dt><dd>{menu.evidence}</dd></div></dl></Panel>
  <Panel title="Dịch vụ và hoạt động">{primary&&<dl className={styles.catalogFacts}><div><dt>Ngữ cảnh sản phẩm</dt><dd>{menu.serviceName??menu.activityName??primary.code}</dd></div><div><dt>Giá vốn</dt><dd>{formatCatalogMoney(primary.unitCost,primary.currency)} / {formatOfferingUnit(primary.unit)}</dd></div><div><dt>Hình thức</dt><dd>{FULFILLMENT_MODE_LABELS[primary.fulfillmentMode??'SERVICE_ONLY']}</dd></div><div><dt>Hạn mức</dt><dd>{primary.maxQuantity??'Không giới hạn'}</dd></div></dl>}<p className={styles.subtext}>Sản phẩm thuộc ngữ cảnh {menu.serviceName??menu.activityName??'chương trình chính'}. Các mục chương trình giữ nguyên điều kiện hợp đồng của từng mục.</p><ul className={styles.catalogSelectionList}>{(menu.programItems??[]).map(p=><li key={p.offeringId}><strong>{p.offeringCode}</strong><span>{FULFILLMENT_MODE_LABELS[p.fulfillmentMode as keyof typeof FULFILLMENT_MODE_LABELS]??'Chưa xác định hình thức'}</span><span>{formatCatalogMoney(p.unitCost,p.currency)} / {formatOfferingUnit(p.unit)}</span></li>)}</ul></Panel>
  <Panel title={`Sản phẩm (${menu.items.length})`}><div className={styles.tableScroll}><DataTable label="Sản phẩm trong danh mục" headers={['Sản phẩm','Quy cách','Đơn vị','Giá vốn','Giá bán tham khảo','Trạng thái']} numericColumns={[3,4]}>{menu.items.map(p=><tr key={p.menuItemId}><th scope="row">{p.displayName}<div className={styles.subtext}>{p.itemCode}</div></th><td>{p.portionDescription}</td><td>{formatProductUnit(p.unitCode)}</td><td>{formatCatalogMoney(p.unitCostVnd,'VND')}</td><td>{formatCatalogMoney(p.referenceSalePriceVnd,'VND')}</td><td>{p.enabled?'Cho phép sử dụng':'Tạm ngưng'}</td></tr>)}</DataTable></div></Panel>
 </>}</div></AdminShell>
}
