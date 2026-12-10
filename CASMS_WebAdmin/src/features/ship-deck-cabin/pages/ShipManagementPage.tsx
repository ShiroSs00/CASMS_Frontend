import { ShipAreas } from '../components/ShipAreas'
import { ShipOverview } from '../components/ShipOverview'
import { ShipPosOverviewPanel } from '../components/ShipPosOverviewPanel'
import { Suspense, useCallback, useContext, useState } from 'react'
import { useLocation, useParams, useSearchParams } from 'react-router'
import { PermissionLink as Link } from '@/shared/ui'
import { useSessionAccess } from '@/shared/auth'
import { activeWorkspacePrefix } from '@/shared/routing'
import { ApiError } from '@/shared/api'
import { Badge, Button, ButtonLink, Empty, Loading, Notice, Panel, Tabs } from '@/shared/ui'
import { AdminShell } from '@/shared/ui/admin-shell'
import { shipDeckCabinApi } from '../api/ship-deck-cabin-api'
import { useFleetQuery } from '../hooks/useFleetQuery'
import { FleetDialogs, type FleetDialog } from '../components/FleetDialogs'
import { ShipArchiveAction } from '../components/ShipArchiveAction'
import { ShipInventory } from '../components/ShipInventory'
import { StatusBadge } from '../components/Common'
import { formatDate, type Ship } from '../model/types'
import { ShipSchedule } from '../components/ShipSchedule'
import { ShipProfilePanel, ShipRenameDialog } from '../ship-types/ShipProfilePanel'
import { OperationalRecords } from '../ship-types/OperationalRecords'
import { DesignVersionFacts } from '../ship-types/DesignVersionFacts'
import { manufacturingFields } from '../ship-types/design-metadata'
import { ShipViewerContext } from '../ship-types/viewer-context'
import styles from '../components/ShipManagement.module.css'

type StructureSubTab = 'decks' | 'cabins' | 'areas' | 'model'

function ShipReadinessCard({ ship, onOpenProfile, onOpenStructure }: { ship: Ship; onOpenProfile?: () => void; onOpenStructure?: () => void }) {
  const issues: Array<{ label: string; action?: { text: string; onClick: () => void } }> = []
  if (ship.shipTypeId && !ship.classificationExpiryDate) {
    issues.push({
      label: 'Chưa có hạn đăng kiểm hợp lệ trong hồ sơ vận hành.',
      action: onOpenProfile ? { text: 'Cập nhật hồ sơ vận hành', onClick: onOpenProfile } : undefined,
    })
  }
  if (ship.totalDecks < 1) {
    issues.push({
      label: 'Tàu cần tối thiểu 1 boong và 1 cabin trước khi chuyển sang Sẵn sàng hoạt động.',
      action: onOpenStructure ? { text: 'Kiểm tra cấu trúc tàu', onClick: onOpenStructure } : undefined,
    })
  }
  if (ship.status === 'MAINTENANCE') {
    issues.push({ label: 'Tàu đang ở trạng thái Bảo trì — chỉ chuyển sang Sẵn sàng hoạt động sau khi hoàn tất bảo trì và đủ hồ sơ.' })
  }
  if (ship.status === 'RETIRED') {
    issues.push({ label: 'Tàu đã ngừng hoạt động vĩnh viễn và không thể chuyển sang trạng thái khác.' })
  }
  if (ship.status === 'IN_SERVICE') {
    issues.push({ label: 'Tàu đang chạy chuyến; hệ thống sẽ tự động đưa về Sẵn sàng hoạt động sau khi chuyến hoàn tất.' })
  }

  return (
    <Panel title="Trạng thái sẵn sàng vận hành">
      {issues.length === 0 ? (
        <p className={styles.readinessOk}>
          Tàu đáp ứng các điều kiện cơ bản về trạng thái và hồ sơ đăng kiểm để sẵn sàng gán chuyến.
        </p>
      ) : (
        <ul className={styles.readinessList}>
          {issues.map(item => (
            <li key={item.label}>
              <span>{item.label}</span>
              {item.action && (
                <Button tone="text" size="compact" autoWidth onClick={item.action.onClick}>
                  {item.action.text}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

function ShipManagementContent({ id }: { id: string }) {
  const access = useSessionAccess()
  const viewerCtx = useContext(ShipViewerContext)
  const ShipRecordViewer = viewerCtx?.RecordViewer
  const BleDevicePanel = viewerCtx?.BleDevicePanel
  const [params, setParams] = useSearchParams()
  const { pathname, state } = useLocation()
  const wsBase = activeWorkspacePrefix(pathname, 'ship-management')
  const isAdminWorkspace = wsBase === '/admin'
  const listQuery = typeof state?.listQuery === 'string' ? state.listQuery : null
  const fleetPath = listQuery ? `${wsBase}/ships?${listQuery}` : `${wsBase}/ships`
  const [dialog, setDialog] = useState<FleetDialog | null>(null)
  const [saved, setSaved] = useState('')
  const [renaming, setRenaming] = useState(false)
  const load = useCallback(async (signal: AbortSignal): Promise<Ship | null> => {
    try {
      const value = await shipDeckCabinApi.get('ships', id, signal)
      if (!('code' in value)) throw new Error('Thông tin trả về không phải dữ liệu tàu.')
      return value
    } catch (error) { if (error instanceof ApiError && error.status === 404) return null; throw error }
  }, [id])
  const query = useFleetQuery(`ship-workspace:${access.userId}:${id}`, load, access.canDo('SHIP_READ'))
  const ship = query.data
  if (!ship) return <AdminShell>{query.loading ? <Loading label="Đang tải thông tin tàu…" /> : query.error ? <Notice title="Không tải được tàu" tone="error">
    {query.error} <Button tone="text" onClick={query.retry}>Thử lại</Button>
  </Notice> : <Empty title="Không tìm thấy tàu"><Link to={fleetPath}>Về danh sách tàu</Link></Empty>}</AdminShell>

  const requested = params.get('tab')
  const requestedSub = params.get('sub')
  const requestedDeck = params.get('deck') ?? ''
  const canViewModel = Boolean(ShipRecordViewer) && access.canDo('SHIP_MODEL_READ')
  const canViewSchedule = ['SHIP_CURRENT_CRUISE', 'SHIP_SCHEDULE_CHECK', 'SHIP_AFFECTED_CRUISES'].some(access.canDo)
  const canViewDecks = access.canDo('DECK_READ')
  const canViewCabins = access.canDo('CABIN_READ')
  const canViewAreas = !ship.archivedAt && access.canDo('SHIP_CONFIGURATION_READ')
  const canViewDevices = Boolean(BleDevicePanel && access.canDo('BLE_ANCHOR_READ')) || access.canDo('POS_MANAGE')
  const manager = !isAdminWorkspace && access.roles.includes('SHIP_MANAGER')
  const archived = Boolean(ship.archivedAt)

  const navigateTab = (nextTab: string, sub?: string) => {
    const next = new URLSearchParams(params)
    if (nextTab === 'overview') next.delete('tab')
    else next.set('tab', nextTab)
    if (sub) next.set('sub', sub)
    else next.delete('sub')
    setParams(next, { preventScrollReset: true })
  }

  // Resolve top-level tab & sub-tab cleanly for both Admin (4 tabs) and Ship Manager (5 tabs)
  let tab = 'overview'
  let structureSub: StructureSubTab = isAdminWorkspace ? (canViewModel ? 'model' : canViewDecks ? 'decks' : 'cabins') : (canViewDecks ? 'decks' : canViewCabins ? 'cabins' : canViewAreas ? 'areas' : 'model')

  if (isAdminWorkspace) {
    const adminTabs: Record<string, boolean> = {
      overview: true,
      structure: canViewModel || canViewDecks || canViewCabins,
      areas: canViewAreas,
      devices: !archived && canViewDevices,
    }
    if (requested === 'model' || requested === 'decks' || requested === 'cabins') {
      tab = adminTabs.structure ? 'structure' : 'overview'
      if (requested === 'model' && canViewModel) structureSub = 'model'
      else if (requested === 'decks' && canViewDecks) structureSub = 'decks'
      else if (requested === 'cabins' && canViewCabins) structureSub = 'cabins'
    } else if (requested && adminTabs[requested]) {
      tab = requested
    }
    if (tab === 'structure' && (requestedSub === 'model' || requestedSub === 'decks' || requestedSub === 'cabins')) {
      structureSub = requestedSub
    }
  } else {
    const smTabs: Record<string, boolean> = {
      overview: true,
      profile: Boolean(manager && ship.shipTypeId),
      structure: canViewDecks || canViewCabins || canViewAreas || canViewModel,
      devices: !archived && canViewDevices,
      schedule: !archived && canViewSchedule,
    }
    if (requested === 'decks' || requested === 'cabins' || requested === 'areas' || requested === 'model') {
      tab = smTabs.structure ? 'structure' : 'overview'
      if (requested === 'decks' && canViewDecks) structureSub = 'decks'
      else if (requested === 'cabins' && canViewCabins) structureSub = 'cabins'
      else if (requested === 'areas' && canViewAreas) structureSub = 'areas'
      else if (requested === 'model' && canViewModel) structureSub = 'model'
    } else if (requested && smTabs[requested]) {
      tab = requested
    }
    if (tab === 'structure' && (requestedSub === 'decks' || requestedSub === 'cabins' || requestedSub === 'areas' || requestedSub === 'model')) {
      structureSub = requestedSub
    }
  }

  const sections = isAdminWorkspace
    ? [
        { key: 'overview', label: 'Tổng quan kỹ thuật', visible: true },
        { key: 'structure', label: 'Cấu trúc và mô hình 3D', visible: canViewModel || canViewDecks || canViewCabins },
        { key: 'areas', label: 'Cấu hình khu vực', visible: canViewAreas },
        { key: 'devices', label: 'Thiết bị', visible: !archived && canViewDevices },
      ].filter(section => section.visible)
    : [
        { key: 'overview', label: 'Tổng quan', visible: true },
        { key: 'profile', label: 'Hồ sơ vận hành', visible: Boolean(manager && ship.shipTypeId) },
        { key: 'structure', label: 'Cấu trúc tàu', visible: canViewDecks || canViewCabins || canViewAreas || canViewModel },
        { key: 'devices', label: 'Thiết bị', visible: !archived && canViewDevices },
        { key: 'schedule', label: 'Lịch hoạt động', visible: !archived && canViewSchedule },
      ].filter(section => section.visible)

  const structureSubTabs: Array<{ key: StructureSubTab; label: string; visible: boolean }> = (isAdminWorkspace
    ? [
        { key: 'model' as const, label: 'Mô hình 3D', visible: canViewModel },
        { key: 'decks' as const, label: 'Boong', visible: canViewDecks },
        { key: 'cabins' as const, label: 'Cabin', visible: canViewCabins },
      ]
    : [
        { key: 'decks' as const, label: 'Boong', visible: canViewDecks },
        { key: 'cabins' as const, label: 'Cabin', visible: canViewCabins },
        { key: 'areas' as const, label: 'Khu vực', visible: canViewAreas },
        { key: 'model' as const, label: 'Mô hình 3D', visible: canViewModel },
      ]).filter(item => item.visible)

  const backToDesign = isAdminWorkspace && state?.from === 'design' && tab === 'structure'
  // Resolve stale or hand-edited deep links to a visible, authorized section.
  if (!structureSubTabs.some(item => item.key === structureSub) && structureSubTabs[0]) structureSub = structureSubTabs[0].key
  const back = backToDesign ? (ship.shipTypeId ? `${wsBase}/ship-types/${ship.shipTypeId}` : `${wsBase}/ships`) : fleetPath

  return <AdminShell contextNavigation={{ ariaLabel: 'Thông tin trong tàu', label: ship.name, description: ship.code, parentTo: `${wsBase}/ships`, parentHref: fleetPath, parentState: state, items: sections.map(section => ({
    label: section.label, to: `${wsBase}/ships/${id}` + (section.key === 'overview' ? '' : `?tab=${section.key}`), active: tab === section.key, state,
  })) }}><div className={`${styles.stack} ${styles.shipDetailPage}`}>
    <header className={styles.shipDetailHeading}>
      <div className={styles.detailToolbar}>
        <Link className={styles.backToFleet} to={back}><span aria-hidden="true">←</span> {backToDesign && ship.shipTypeId ? 'Chi tiết loại tàu' : 'Danh sách tàu'}</Link>
        <div className={styles.shipActions}>
          {!isAdminWorkspace && access.canDo('SHIP_REGULATION_READ') && <ButtonLink tone="secondary" to={`${wsBase}/ships/${id}/regulations`}>Quy định áp dụng</ButtonLink>}
          {!archived && manager && ship.status === 'DRAFT' && access.canDo('SHIP_ARCHIVE') && <ShipArchiveAction ship={ship} />}
          {!archived && !isAdminWorkspace && ship.status !== 'RETIRED' && access.canDo('SHIP_STATUS_CHANGE') && <Button tone="secondary" autoWidth disabled={query.loading} onClick={() => setDialog({ type: 'operation', kind: 'ships', item: ship, operation: 'status' })}>Cập nhật trạng thái</Button>}
          {!archived && manager && ship.shipTypeId && !access.canDo('SHIP_UPDATE') && <Button autoWidth onClick={() => setRenaming(true)}>Đổi tên</Button>}
          {!archived && !isAdminWorkspace && access.canDo('SHIP_UPDATE') && <Button autoWidth disabled={query.loading} onClick={() => { setSaved(''); setDialog({ type: 'edit', target: { kind: 'ships', item: ship } }) }}>{ship.shipTypeId ? 'Đổi tên' : 'Chỉnh sửa thông tin'}</Button>}
          {!archived && isAdminWorkspace && !ship.shipTypeId && access.canDo('SHIP_UPDATE') && <Button tone="secondary" autoWidth disabled={query.loading} onClick={() => { setSaved(''); setDialog({ type: 'edit', target: { kind: 'ships', item: ship } }) }}>Chỉnh sửa thông số tàu</Button>}
          {isAdminWorkspace && ship.shipTypeId && <ButtonLink tone="secondary" to={`/admin/ship-types/${ship.shipTypeId}`}>Xem loại tàu</ButtonLink>}
        </div>
      </div>
      <div className={styles.detailIdentity}><div><h1>{ship.name}</h1><span>{[ship.code, ship.shipTypeName || ship.shipTypeCode].filter(Boolean).join(' · ')}</span></div>{archived ? <Badge label="Đã lưu trữ" /> : <StatusBadge status={ship.status} />}</div>
    </header>
    {query.error && <Notice title="Chưa cập nhật được dữ liệu tàu" tone="error">{query.error}</Notice>}
    {saved && <Notice title="Đã lưu thay đổi" tone="success">{saved}</Notice>}
    {archived && <Notice title="Hồ sơ lưu trữ">Tàu được lưu trữ ngày {formatDate(ship.archivedAt)}. Hồ sơ ở chế độ tra cứu.</Notice>}
    <h2 className={styles.currentSectionHeading}>{sections.find(section => section.key === tab)?.label}</h2>

    {tab === 'overview' && <>
      {!isAdminWorkspace && !archived && (
        <ShipReadinessCard
          ship={ship}
          onOpenProfile={manager && ship.shipTypeId ? () => navigateTab('profile') : undefined}
          onOpenStructure={canViewDecks || canViewCabins ? () => navigateTab('structure', 'decks') : undefined}
        />
      )}
      <ShipOverview ship={ship} />
      {ship.shipTypeId && ship.designReference && manufacturingFields.some(({ key }) => ship.designReference?.manufacturingMetadata?.[key] != null) &&
        <section className={styles.typeInformation} aria-labelledby="ship-design-heading"><div className={styles.sectionHeading}>
          <h3 id="ship-design-heading">Thiết kế thừa kế từ loại tàu</h3><Link to={`${wsBase}/ship-types/${ship.shipTypeId}`}>{ship.shipTypeName || ship.shipTypeCode}</Link>
        </div><DesignVersionFacts design={ship.designReference} showReference={false} /></section>}
      {(ship.designReference?.assetVersion || ship.manifestModelId) && (
        <details className={styles.typeInformation}>
          <summary>Thông tin kỹ thuật</summary>
          <dl>
            {ship.designReference?.assetVersion && (
              <div><dt>Mã gói tài nguyên thiết kế</dt><dd><code style={{ overflowWrap: 'anywhere' }}>{ship.designReference.assetVersion}</code></dd></div>
            )}
            {ship.manifestModelId && (
              <div><dt>Mã mô hình hiển thị</dt><dd><code>{ship.manifestModelId}</code></dd></div>
            )}
          </dl>
        </details>
      )}
    </>}

    {tab === 'profile' && manager && ship.shipTypeId && <>
      <ShipProfilePanel id={id} readOnly={archived} />
      <OperationalRecords id={id} archived={archived} />
    </>}

    {tab === 'structure' && <>
      {structureSubTabs.length > 1 && (
        <Tabs id="ship-structure" label="Phân mục cấu trúc tàu" value={structureSub} items={structureSubTabs} onChange={next => navigateTab('structure', next)} />
      )}
      <section role={structureSubTabs.length > 1 ? 'tabpanel' : undefined} id={`ship-structure-panel-${structureSub}`} aria-labelledby={structureSubTabs.length > 1 ? `ship-structure-tab-${structureSub}` : undefined} tabIndex={0}>
      {structureSub === 'model' && ShipRecordViewer && <Suspense fallback={<Loading label="Đang mở khung xem mô hình 3D…" />}><ShipRecordViewer key={id} ship={id} /></Suspense>}
      {structureSub === 'areas' && <ShipAreas key={id} shipId={id} initialDeck={requestedDeck} />}
      {(structureSub === 'decks' || structureSub === 'cabins') && <ShipInventory key={`${id}:${structureSub}:${requestedDeck}`} ship={ship} view={structureSub} initialDeck={requestedDeck} onDialog={setDialog} />}
      </section>
    </>}

    {tab === 'areas' && <ShipAreas key={id} shipId={id} initialDeck={requestedDeck} />}

    {tab === 'devices' && <div className={styles.stack}>
      <ShipPosOverviewPanel
        shipId={id}
        mode={isAdminWorkspace ? 'admin' : 'readonly'}
        onOpenAreasTab={isAdminWorkspace && canViewAreas ? () => navigateTab('areas') : undefined}
      />
      {BleDevicePanel && access.canDo('BLE_ANCHOR_READ') && (
        <Panel title={isAdminWorkspace ? 'Thiết bị định vị BLE (Tra cứu)' : 'Thiết bị định vị BLE'}>
          <Suspense fallback={<Loading label="Đang tải thiết bị định vị BLE…" />}>
            <BleDevicePanel shipId={id} shipCode={ship.code} shipName={ship.name} />
          </Suspense>
        </Panel>
      )}
    </div>}

    {tab === 'schedule' && <ShipSchedule key={id} ship={ship} onDialog={setDialog} />}

    {renaming && !archived && <ShipRenameDialog id={id} initial={ship.name} onClose={() => setRenaming(false)} />}
    <FleetDialogs dialog={dialog} ship={ship} onChange={setDialog} onSaved={setSaved} />
  </div></AdminShell>
}
export function ShipManagementPage() { const { id = '' } = useParams(); return <ShipManagementContent key={id} id={id} /> }
