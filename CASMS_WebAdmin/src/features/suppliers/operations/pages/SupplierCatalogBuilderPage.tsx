import { useNavigate, useParams } from 'react-router'
import { useSessionAccess } from '@/shared/auth'
import { ButtonLink, Loading, Notice, PageHeader } from '@/shared/ui'
import { AdminShell } from '@/shared/ui/admin-shell'
import { SupplierAggregateEditor } from '../components/SupplierAggregateEditor'
import { evaluateMenuCatalogueCreationEligibility } from '../model/supplier-role-policy'
import { useSupplierCatalogContext } from './useSupplierCatalogContext'
import styles from '../components/SupplierOperations.module.css'
export function SupplierCatalogBuilderPage() {
  const {supplierId='',contractId='',menuId}=useParams(),navigate=useNavigate(),access=useSessionAccess()
  const allowed=access.can({mode:'ALL',roles:['OPERATIONS_MANAGER'],permissions:['SUPPLIER_READ','SUPPLIER_UPDATE']})
  return <AdminShell><div className={styles.page}>{allowed?<Builder key={`${supplierId}:${contractId}:${menuId??'new'}`} supplierId={supplierId} contractId={contractId} menuId={menuId} onReturn={()=>navigate(`/operations/suppliers/${encodeURIComponent(supplierId)}?tab=catalog&contractId=${encodeURIComponent(contractId)}`)}/>:<Notice tone="error" title="Không có quyền thiết lập danh mục">Cần quyền đọc và cập nhật nhà cung ứng trong không gian vận hành.</Notice>}</div></AdminShell>
}
function Builder({supplierId,contractId,menuId,onReturn}:{supplierId:string;contractId:string;menuId?:string;onReturn:()=>void}) {
  const context=useSupplierCatalogContext(supplierId,contractId,menuId)
  if(context.loading)return <Loading label="Đang tải nhà cung ứng, hợp đồng và danh mục…"/>
  if(!context.data)return <><PageHeader title="Thiết lập danh mục"/><Notice tone="error" title="Không thể mở danh mục">{context.error}</Notice><ButtonLink tone="secondary" to={`/operations/suppliers/${encodeURIComponent(supplierId)}?tab=catalog`}>Trở về danh mục</ButtonLink></>
  const {classification,contract,offerings,menu}=context.data
  const createEligibility=evaluateMenuCatalogueCreationEligibility({classification,contract,offerings})
  if(menu && menu.status!=='DRAFT')return <Notice tone="warning" title="Danh mục không thể chỉnh sửa">Mở bản nháp hợp lệ hoặc tạo phiên bản mới từ danh mục đã ban hành.</Notice>
  if(!menu && !createEligibility.eligible)return <Notice tone="warning" title="Chưa đủ điều kiện tạo danh mục thực đơn">{createEligibility.reason??'Mở bản nháp hợp lệ hoặc tạo phiên bản mới từ danh mục đã ban hành.'}</Notice>
  return <SupplierAggregateEditor supplierId={supplierId} classification={classification} contract={contract} offerings={offerings} menu={menu} canUpdate onClose={onReturn} onSaved={()=>undefined}/>
}
