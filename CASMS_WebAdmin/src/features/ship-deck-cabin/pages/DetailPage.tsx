import {CruisePackageCabinMapping} from '@/domain/cruise-package'
import { PermissionLink as Link } from '@/shared/ui'
import { useSessionAccess } from '@/shared/auth'
import { entityPermission, operationPermission } from '../model/permissions'
import { useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import { Button, Modal, Notice, PageHeader, Panel } from '@/shared/ui'
import { AdminShell } from '@/shared/ui/admin-shell'
import { useApiQuery, useEntity, useMutation } from '../hooks/useAdminData'
import { shipDeckCabinApi } from '../api/ship-deck-cabin-api'
import { entityName, kindLabels } from '../model/types'
import type { Entity, EntityKind } from '../model/types'
import { DataState, NotFound } from '../components/Common'
import { ShipInfo, DeckInfo, CabinInfo } from '../components/EntityDetails'
import { OperationDialog, type Operation } from '../components/OperationDialog'
import styles from '../components/Management.module.css'

function DeckOwnershipDialog({ item, onClose }: { item: Entity; onClose: () => void }) {
  const ships = useApiQuery('deck-ownership-ships', shipDeckCabinApi.listShips)
  return <OperationDialog item={item} kind="decks" operation="ownership" ships={ships.data ?? []} shipChoicesState={ships} onClose={onClose} />
}

function DetailPage({ kind }: { kind: EntityKind }) {
  const access = useSessionAccess()
  const { id = '' } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const entity = useEntity(kind, id)
  const [operation, setOperation] = useState<Operation | null>(null)
  const [deleting, setDeleting] = useState(false)
  const mutation = useMutation()
  if (entity.loading || entity.error) return <DataState loading={entity.loading} error={entity.error} retry={entity.retry} />
  const item = entity.data
  if (!item) return <NotFound back={`/admin/${kind}`} />
  const open = (next: Operation) => { if (!access.canDo(operationPermission(kind, next))) return; mutation.clear(); setOperation(next) }
  const hostId = 'shipId' in item ? item.shipId : ''
  const hasShipChecks = 'code' in item && (access.canDo(operationPermission(kind, 'schedule')) || access.canDo(operationPermission(kind, 'ready')) || access.canDo(operationPermission(kind, 'affected')))
  const hasDeckChecks = kind === 'decks' && access.canDo(operationPermission(kind, 'ownership'))
  const hasCabinChecks = 'deckId' in item && (access.canDo(operationPermission(kind, 'availability')) || (item.status === 'AVAILABLE' && access.canDo(operationPermission(kind, 'block'))) || (item.status !== 'AVAILABLE' && item.status !== 'OCCUPIED' && access.canDo(operationPermission(kind, 'release'))))
  const hasValidate = access.canDo(operationPermission(kind, 'validate'))
  const hasOperationsBar = hasShipChecks || hasDeckChecks || hasCabinChecks || hasValidate
  return <>
    <PageHeader title={entityName(item)}
      actions={<>
        <Button tone="secondary" size="compact" autoWidth onClick={() => navigate(`/admin/${kind}${hostId ? `?ship=${hostId}` : ''}`)}>Về danh sách</Button>
        {'code' in item && access.canDo('SHIP_REGULATION_READ') && <Link className={styles.link} to={`/admin/ships/${id}/regulations`}>Quy định áp dụng</Link>}
        {'status' in item && access.canDo(operationPermission(kind, 'status')) && <Button tone="secondary" size="compact" autoWidth onClick={() => open('status')}>Đổi trạng thái</Button>}
        {access.canDo(entityPermission(kind, 'UPDATE')) && <Link className={styles.link} to={`/admin/${kind}/${id}/edit`}>Chỉnh sửa</Link>}
      </>} />
    {(location.state as { saved?: boolean } | null)?.saved && <Notice title="Đã lưu thay đổi" tone="success">Thông tin đã được cập nhật trong hệ thống.</Notice>}
    {'code' in item ? <ShipInfo ship={item} /> : 'deckId' in item ? <CabinInfo cabin={item} /> : <DeckInfo deck={item} />}
    {hasOperationsBar && <Panel title="Kiểm tra và thao tác vận hành">
      <div className={styles.actions}>
        {'code' in item && <>
          {access.canDo(operationPermission(kind, 'schedule')) && <Button tone="secondary" size="compact" autoWidth onClick={() => open('schedule')}>Kiểm tra lịch trống</Button>}
          {access.canDo(operationPermission(kind, 'ready')) && <Button tone="secondary" size="compact" autoWidth onClick={() => open('ready')}>Kiểm tra sẵn sàng</Button>}
          {access.canDo(operationPermission(kind, 'affected')) && <Button tone="secondary" size="compact" autoWidth onClick={() => open('affected')}>Chuyến bị ảnh hưởng</Button>}
        </>}
        {hasDeckChecks && <Button tone="secondary" size="compact" autoWidth onClick={() => open('ownership')}>Kiểm tra thuộc tàu</Button>}
        {hasValidate && <Button tone="secondary" size="compact" autoWidth onClick={() => open('validate')}>Kiểm tra cấu hình</Button>}
        {'deckId' in item && <>
          {access.canDo(operationPermission(kind, 'availability')) && <Button tone="secondary" size="compact" autoWidth onClick={() => open('availability')}>Kiểm tra cabin</Button>}
          {item.status === 'AVAILABLE' && access.canDo(operationPermission(kind, 'block')) && <Button tone="secondary" size="compact" autoWidth onClick={() => open('block')}>Khóa cabin</Button>}
          {item.status !== 'AVAILABLE' && item.status !== 'OCCUPIED' && access.canDo(operationPermission(kind, 'release')) && <Button tone="secondary" size="compact" autoWidth onClick={() => open('release')}>Mở cabin</Button>}
        </>}
      </div>
    </Panel>}
    {kind==='ships'&&<CruisePackageCabinMapping shipId={id}/>}
    {access.canDo(entityPermission(kind, 'DELETE')) && <Panel title={`Xóa ${kindLabels[kind]} chưa sử dụng`}>
      <p className={styles.muted}>Chỉ xóa đối tượng chưa sử dụng. Hệ thống sẽ kiểm tra các dữ liệu liên quan trước khi xóa.</p>
      {access.canDo(entityPermission(kind, 'DELETE')) && <Button tone="danger" disabled={!access.canDo(entityPermission(kind, 'DELETE'))} onClick={() => { mutation.clear(); setDeleting(true) }}>Xóa chưa sử dụng</Button>}
    </Panel>}
    {operation && access.canDo(operationPermission(kind, operation)) && (kind === 'decks' && operation === 'ownership'
      ? <DeckOwnershipDialog item={item} onClose={() => setOperation(null)} />
      : <OperationDialog item={item} kind={kind} ships={'code' in item ? [item] : []} operation={operation} onClose={() => setOperation(null)} />)}
    {deleting && access.canDo(entityPermission(kind, 'DELETE')) && <Modal title={`Xóa ${kindLabels[kind]} chưa sử dụng?`} busy={mutation.busy} onClose={() => setDeleting(false)} footer={<>
      <Button tone="secondary" disabled={mutation.busy} onClick={() => setDeleting(false)} data-overlay-dismiss>Hủy</Button>
      <Button tone="danger" busy={mutation.busy} disabled={mutation.busy} onClick={() => void mutation.run(async () => { if (!access.canDo(entityPermission(kind, 'DELETE'))) return; await shipDeckCabinApi.deleteUnused(kind, id); navigate(`/admin/${kind}${hostId ? `?ship=${hostId}` : ''}`) })}>{mutation.busy ? 'Đang xóa…' : 'Xóa'}</Button>
    </>}>
      <div className={styles.stack}><Notice title={entityName(item)} tone="warning">Xác nhận xóa đối tượng này khỏi hệ thống. Thao tác có thể bị từ chối khi còn dữ liệu liên quan.</Notice>
        {mutation.error && <Notice title="Xóa thất bại" tone="error">{mutation.error}</Notice>}
      </div>
    </Modal>}
  </>
}
export function ShipDetailPage() { const { id } = useParams(); return <AdminShell><DetailPage key={id} kind="ships" /></AdminShell> }
export function DeckDetailPage() { const { id } = useParams(); return <AdminShell><DetailPage key={id} kind="decks" /></AdminShell> }
export function CabinDetailPage() { const { id } = useParams(); return <AdminShell><DetailPage key={id} kind="cabins" /></AdminShell> }
