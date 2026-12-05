import { Suspense, useCallback, useContext, useRef, useState } from 'react'
import { useLocation, useParams, useSearchParams } from 'react-router'
import { useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { activeWorkspacePrefix, workspaceFromPathname } from '@/shared/routing'
import { Badge, Button, ButtonLink, DataTable, Empty, Field, ListFooter, Loading, Modal, Notice, PageHeader, PermissionLink, Tabs, TechnicalDetails } from '@/shared/ui'
import { AdminShell } from '@/shared/ui/admin-shell'
import { shipTypesApi, shipError, type Page, type ShipType, type TypeStatus } from './api'
import { ShipViewerContext } from './viewer-context'
import { DesignVersionFacts } from './DesignVersionFacts'
import { manufacturingFields } from './design-metadata'
import { StatusBadge } from '../components/Common'
import { shipDeckCabinApi } from '../api/ship-deck-cabin-api'
import { readShipListFilters, readShipListPage } from '../model/ship-list-filters'
import { shipStatuses } from '../model/types'
import { designNumber } from '@/shared/lib/design-number'
import styles from './ShipWork.module.css'

export function TypeStatusBadge({ status }: { status: TypeStatus }) {
  return <Badge label={status === 'ACTIVE' ? 'Đang sử dụng' : 'Ngừng sử dụng'} tone={status === 'ACTIVE' ? 'success' : 'neutral'} />
}

export function PageControls({ page, label, onPage }: {
  page: Pick<Page<unknown>, 'number' | 'size' | 'totalElements' | 'totalPages'>
  label: string
  onPage: (value: number) => void
}) {
  if (!page.totalElements) return null
  const first = page.number * page.size + 1
  return <ListFooter summary={first + '–' + Math.min(page.totalElements, first + page.size - 1) + ' / ' + page.totalElements + ' ' + label}>
    <Button size="compact" tone="secondary" disabled={page.number === 0} onClick={() => onPage(page.number - 1)}>Trang trước</Button>
    <span aria-live="polite">Trang {page.number + 1} / {page.totalPages}</span>
    <Button size="compact" tone="secondary" disabled={page.number + 1 >= page.totalPages} onClick={() => onPage(page.number + 1)}>Trang sau</Button>
  </ListFooter>
}

export function DesignFacts({ type, localized = false }: { type: ShipType; localized?: boolean }) {
  return <dl className={styles.facts}>
    <div><dt>Mã loại</dt><dd>{type.code}</dd></div>
    <div><dt>Sức chứa thiết kế</dt><dd>{type.totalCapacity.toLocaleString('vi-VN')} khách</dd></div>
    <div><dt>Boong hành khách</dt><dd>{type.totalDecks}</dd></div>
    <div><dt>Kích thước</dt><dd>{localized ? designNumber(type.lengthMeters) : type.lengthMeters} m × {localized ? designNumber(type.beamMeters) : type.beamMeters} m</dd></div>
    <div><dt>Nhà sản xuất</dt><dd>{type.manufacturerName}</dd></div>
    <div><dt>Động cơ</dt><dd>{type.engineType}</dd></div>
  </dl>
}

export function ShipTypeCatalogPage() {
  const access = useSessionAccess()
  const [input, setInput] = useState('')
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<TypeStatus | undefined>()
  const [page, setPage] = useState(0)
  const load = useCallback((signal: AbortSignal) => shipTypesApi.list(page, q, status, signal), [page, q, status])
  const result = useReadQuery('type-catalog:' + [page, q, status, access.userId].join(':'), load)
  const clearFilters = () => { setInput(''); setQ(''); setStatus(undefined); setPage(0) }
  return <AdminShell><div className={`${styles.stack} ${styles.designPage}`}>
    <PageHeader title="Loại tàu"
      actions={<ButtonLink to="/admin/ship-types/new">Tạo loại tàu</ButtonLink>} />
    <section aria-label="Bộ lọc loại tàu">
      <form className={styles.catalogFilters} role="search" noValidate onSubmit={event => { event.preventDefault(); setQ(input.trim()); setPage(0) }}>
        <Field htmlFor="type-search" label="Tên hoặc mã loại tàu"><input type="search" placeholder="Nhập tên hoặc mã loại tàu" maxLength={100} value={input} onChange={event => setInput(event.target.value)} /></Field>
        <Field htmlFor="type-filter" label="Trạng thái"><select value={status ?? ''} onChange={event => {
          setStatus((event.target.value || undefined) as TypeStatus | undefined); setPage(0)
        }}><option value="">Tất cả trạng thái</option><option value="ACTIVE">Đang sử dụng</option><option value="INACTIVE">Ngừng sử dụng</option></select></Field>
        <div className={styles.filterActions}><Button type="submit" tone="secondary" autoWidth>Tìm kiếm</Button>
          {(input || q || status) && <Button tone="text" onClick={clearFilters}>Xóa bộ lọc</Button>}</div>
      </form>
    </section>
    {result.loading && <Loading label="Đang tải danh sách loại tàu…" />}
    {result.error && <Notice title="Chưa tải được danh sách loại tàu" tone="error">{shipError(result.error)} <Button tone="text" onClick={result.retry}>Thử lại</Button></Notice>}
    {result.data && <section className={`${styles.catalogList} ${styles.catalogTable}`} aria-labelledby="type-catalog-heading">
      <div className={styles.listHeading}><span id="type-catalog-heading">Kết quả</span><span aria-live="polite">{result.data.totalElements.toLocaleString('vi-VN')} loại tàu</span></div>
      {result.data.content.length ? <DataTable label="Danh sách loại tàu" numericColumns={[2, 3]}
        headers={['Loại tàu', 'Phiên bản thiết kế', 'Sức chứa', 'Số tàu sử dụng', 'Trạng thái', 'Thao tác']}>
        {result.data.content.map(type => <tr key={type.shipTypeId}>
          <th scope="row"><PermissionLink to={'/admin/ship-types/' + type.shipTypeId}>{type.name}</PermissionLink><small>{type.code}</small></th>
          <td className={styles.version}>{type.assetVersion}</td>
          <td className={styles.number}>{type.totalCapacity.toLocaleString('vi-VN')} khách · {type.totalDecks} boong</td>
          <td className={styles.number}>{type.shipCount.toLocaleString('vi-VN')}</td>
          <td><TypeStatusBadge status={type.status} /></td>
          <td><PermissionLink to={'/admin/ship-types/' + type.shipTypeId} aria-label={'Chi tiết loại tàu ' + type.name}>Chi tiết</PermissionLink></td>
        </tr>)}
      </DataTable> : <Empty title={q || status ? 'Không tìm thấy loại tàu phù hợp' : 'Chưa có loại tàu'}>
        {q || status ? 'Thử đổi từ khóa hoặc xóa bộ lọc để xem thêm kết quả.' : 'Tạo loại tàu từ tệp thiết kế đã được kiểm tra.'}
      </Empty>}
      {result.data.totalPages > 1 && <PageControls page={result.data} label="loại tàu" onPage={setPage} />}
    </section>}
  </div></AdminShell>
}

function ScopedVesselTotal({ id }: { id: string }) {
  const access = useSessionAccess()
  const load = useCallback((signal: AbortSignal) => shipDeckCabinApi.listShipPage(0, signal, { search: '', status: '', type: id }).then(page => page.totalElements), [id])
  const result = useReadQuery('type-vessel-total:' + access.userId + ':' + id, load)
  return <span>{result.data != null ? `trong ${result.data.toLocaleString('vi-VN')} tàu thuộc phạm vi xem` : result.error
    ? <>Chưa đọc được tổng số tàu. <Button tone="text" onClick={result.retry}>Thử lại tổng số</Button></> : 'đang đọc tổng số tàu…'}</span>
}

function TechnicalStructure({ type }: { type: ShipType }) {
  const load = useCallback((signal: AbortSignal) => shipTypesApi.preview(type, signal), [type])
  const result = useReadQuery('type-structure:' + type.modelKey + ':' + type.assetVersion, load)
  const manifest = result.data
  const serviceDecks = manifest && 'serviceDecks' in manifest && Array.isArray(manifest.serviceDecks) ? manifest.serviceDecks.length : 0
  return <section aria-labelledby="type-structure-heading"><h2 id="type-structure-heading">Cấu trúc thiết kế</h2>
    {result.loading && <Loading label="Đang đọc cấu trúc thiết kế…" />}
    {result.error && <Notice title="Chưa đọc được cấu trúc thiết kế" tone="error">{shipError(result.error)} <Button tone="text" onClick={result.retry}>Thử lại cấu trúc</Button></Notice>}
    {manifest && <dl className={styles.facts}>
      <div><dt>Tổng số boong</dt><dd>{manifest.decks.length + serviceDecks}</dd></div>
      <div><dt>Boong dịch vụ</dt><dd>{serviceDecks}</dd></div>
      <div><dt>Phòng</dt><dd>{manifest.cabins.length}</dd></div>
      <div><dt>Khu vực</dt><dd>{'areas' in manifest && Array.isArray(manifest.areas) ? manifest.areas.length : 'Chưa cung cấp'}</dd></div>
      {'revision' in manifest && typeof manifest.revision === 'string' && <div><dt>Phiên bản manifest</dt><dd>{manifest.revision}</dd></div>}
    </dl>}
  </section>
}

function TypeVessels({ id }: { id: string }) {
  const access = useSessionAccess()
  const { pathname } = useLocation()
  const shipPrefix = `${activeWorkspacePrefix(pathname, 'admin')}/ships/`
  const [params, setParams] = useSearchParams()
  const query = new URLSearchParams({ q: params.get('vesselQ') ?? '', status: params.get('vesselStatus') ?? '', shipTypeId: id })
  const { search, status } = readShipListFilters(query)
  const page = readShipListPage(new URLSearchParams({ page: params.get('vesselPage') ?? '0' }))
  const load = useCallback((signal: AbortSignal) => shipDeckCabinApi.listShipPage(page, signal, { search, status, type: id }), [id, page, search, status])
  const result = useReadQuery('type-ships:' + [access.userId, id, page, search, status].join(':'), load)
  const filtered = Boolean(search || status)
  const update = (q: string, state: string, nextPage = 0) => setParams(current => {
    const next = new URLSearchParams(current)
    for (const key of ['vesselQ', 'vesselStatus', 'vesselPage']) next.delete(key)
    if (q) next.set('vesselQ', q)
    if (state) next.set('vesselStatus', state)
    if (nextPage) next.set('vesselPage', String(nextPage))
    return next
  }, { preventScrollReset: true })
  return <section className={`${styles.catalogList} ${styles.typeVessels}`} aria-labelledby="type-vessels-heading">
    <h2 id="type-vessels-heading" className={styles.srOnly}>Danh sách tàu cùng loại</h2>
    <form key={search + ':' + status} className={styles.catalogFilters} role="search" aria-label="Tìm tàu cùng loại" onSubmit={event => {
      event.preventDefault()
      const values = new FormData(event.currentTarget)
      update(String(values.get('q') ?? '').trim(), String(values.get('status') ?? ''))
    }}>
      <Field htmlFor="related-vessel-search" label="Mã hoặc tên tàu"><input name="q" type="search" maxLength={100} defaultValue={search} placeholder="Nhập mã hoặc tên tàu" /></Field>
      <Field htmlFor="related-vessel-status" label="Trạng thái"><select name="status" defaultValue={status}><option value="">Tất cả trạng thái</option>{Object.entries(shipStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
      <div className={styles.filterActions}><Button type="submit" tone="secondary">Tìm kiếm</Button>{filtered && <Button tone="text" onClick={() => update('', '')}>Xóa bộ lọc</Button>}</div>
    </form>
    <div className={styles.vesselResults} role="status" aria-live="polite">
      {result.data && <><strong>{result.data.totalElements.toLocaleString('vi-VN')} {filtered ? 'kết quả' : 'tàu'}</strong>{filtered && <ScopedVesselTotal id={id} />}</>}
    </div>
    {(result.loading || result.refreshing) && <Loading label="Đang tải danh sách tàu cùng loại…" />}
    {result.error && <Notice title="Chưa tải được danh sách tàu" tone="error">{shipError(result.error)} <Button tone="text" onClick={result.retry}>Thử lại</Button></Notice>}
    {!!result.data?.content.length && <p className={styles.tableHint}>Vuốt ngang bảng để xem đầy đủ thông tin.</p>}
    {result.data?.content.length ? <DataTable label="Danh sách tàu cùng loại" headers={['Mã tàu', 'Tên tàu', 'Trạng thái', 'Thao tác']}>
      {result.data.content.map(ship => <tr key={ship.id}><td>{ship.code}</td><th scope="row">{ship.name}</th>
        <td><StatusBadge status={ship.status} /></td>
        <td><PermissionLink to={shipPrefix + ship.id} aria-label={'Chi tiết tàu ' + ship.name}>Xem tàu</PermissionLink></td>
      </tr>)}
    </DataTable> : result.data && <Empty title={filtered ? 'Không tìm thấy tàu phù hợp' : 'Chưa có tàu cùng loại trong phạm vi xem của bạn'}>
      {filtered && 'Thử thay đổi từ khóa hoặc trạng thái.'}
    </Empty>}
    {result.data && result.data.totalPages > 1 && <PageControls page={result.data} label="tàu" onPage={value => update(search, status, value)} />}
  </section>
}

function TypeDetail({ id }: { id: string }) {
  const access = useSessionAccess()
  const { pathname } = useLocation()
  const ws = workspaceFromPathname(pathname)
  const admin = ws === 'admin' || (ws !== 'ship-management' && access.roles.includes('ADMIN'))
  const DesignViewer = useContext(ShipViewerContext)?.DesignViewer
  const [cabinCount, setCabinCount] = useState<{ count: number; version: string } | null>(null)
  const readCabinCount = useCallback((count: number, version: string) => setCabinCount(previous => previous?.count === count && previous.version === version ? previous : { count, version }), [])
  const [params, setParams] = useSearchParams()
  const rawView = params.get('view')
  const view = rawView === 'vessels' && access.canDo('SHIP_READ')
    ? 'vessels'
    : (rawView === 'design' || rawView === 'technical')
      ? 'design'
      : 'overview'
  const views = [
    { key: 'overview', label: 'Tổng quan' },
    { key: 'design', label: 'Thiết kế và cấu trúc' },
    ...(access.canDo('SHIP_READ') ? [{ key: 'vessels', label: 'Tàu cùng loại' }] : []),
  ]
  const changeView = (key: string) => setParams(current => {
    const next = new URLSearchParams(current)
    if (key === 'overview') next.delete('view'); else next.set('view', key)
    return next
  }, { preventScrollReset: true })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [statusTarget, setStatusTarget] = useState<TypeStatus | null>(null)
  const [saved, setSaved] = useState(false)
  const saving = useRef(false)
  const load = useCallback((signal: AbortSignal) => shipTypesApi.detail(id, signal), [id])
  const result = useReadQuery('type-detail:' + id, load)
  const type = result.data
  const canExplore = admin && DesignViewer && access.canDo('SHIP_MODEL_READ')
  const overviewMetrics = type && <dl className={styles.overviewFacts} aria-label="Thông số chính">
    <div><dt>Sức chứa thiết kế</dt><dd>{type.totalCapacity.toLocaleString('vi-VN')} khách</dd></div>
    <div><dt>Boong hành khách</dt><dd>{type.totalDecks}</dd></div>
    <div><dt>Số tàu cùng loại</dt><dd>{type.shipCount.toLocaleString('vi-VN')}</dd></div>
    {canExplore && <div><dt>Cabin thiết kế</dt><dd>{cabinCount?.version === type.modelKey + ':' + type.assetVersion ? designNumber(cabinCount.count) : 'Chưa xác định'}</dd></div>}
  </dl>
  async function changeStatus() {
    if (saving.current || !statusTarget) return
    saving.current = true
    setBusy(true)
    setError('')
    try {
      await shipTypesApi.setStatus(id, statusTarget)
      setStatusTarget(null)
      setSaved(true)
      result.retry()
    } catch (failure) {
      setError(shipError(failure))
    } finally {
      setBusy(false)
      saving.current = false
    }
  }
  return <div className={`${styles.stack} ${styles.designPage} ${styles.detailWorkspace}`}>
    <header className={styles.detailHeader}>
      <nav aria-label="Đường dẫn loại tàu"><PermissionLink to={admin ? '/admin/ship-types' : '/ship-management/ships'}>← {admin ? 'Loại tàu' : 'Danh sách tàu'}</PermissionLink></nav>
      <div className={styles.detailHeaderRow}>
        <div className={styles.detailIdentity}><h1>{type?.name ?? 'Chi tiết loại tàu'}</h1>{type && <TypeStatusBadge status={type.status} />}</div>
        {type && <div className={styles.detailActions}>
          {admin && <Button tone="secondary" autoWidth onClick={() => { setError(''); setSaved(false); setStatusTarget(type.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE') }}>
            {type.status === 'ACTIVE' ? 'Ngừng sử dụng' : 'Bật sử dụng'}
          </Button>}
          {admin ? <ButtonLink to={'/admin/ship-types/' + id + '/edit'} autoWidth>Cập nhật thiết kế</ButtonLink>
            : type.status === 'ACTIVE' && access.canDo('SHIP_READ') && <ButtonLink to={'/ship-management/ships/new?type=' + id}>Tạo tàu từ loại này</ButtonLink>}
        </div>}
      </div>
    </header>
    {result.loading && <Loading />}
    {result.error && <Notice title="Chưa tải được loại tàu" tone="error">{shipError(result.error)} <Button tone="text" onClick={result.retry}>Thử lại</Button></Notice>}
    {saved && <Notice title="Đã cập nhật trạng thái loại tàu" tone="success">Thông tin đã được lưu.</Notice>}
    {type && <>
      <Tabs id="ship-type-views" label="Nội dung loại tàu" value={view} items={views} onChange={changeView} />
      {views.map(item => <section key={item.key} id={'ship-type-views-panel-' + item.key} role="tabpanel" aria-labelledby={'ship-type-views-tab-' + item.key} hidden={view !== item.key} tabIndex={0} className={styles.detailPanel}>
      {view === item.key && item.key === 'overview' && <>
        {overviewMetrics}
        <div className={styles.technicalIntro}><p>Thông số kỹ thuật chỉ đọc được thừa kế từ gói thiết kế loại tàu.</p></div>
        <div className={styles.typeDetailSections}>
          <section aria-labelledby="type-specs-heading"><h2 id="type-specs-heading">Thông số loại tàu</h2><DesignFacts type={type} localized /></section>
          <section aria-labelledby="type-manufacturing-heading"><h2 id="type-manufacturing-heading">Thông tin đóng tàu</h2>
            {manufacturingFields.some(({ key }) => type.manufacturingMetadata?.[key] != null && type.manufacturingMetadata[key] !== '')
              ? <DesignVersionFacts design={type} showReference={false} />
              : <p className={styles.sectionEmpty}>Tệp thiết kế chưa cung cấp thông tin đóng tàu.</p>}
          </section>
        </div>
        <TechnicalDetails label="Nguồn và phiên bản thiết kế" entries={[
          ['Mã mô hình', type.modelKey], ['Phiên bản gói thiết kế', type.assetVersion],
        ]} />
      </>}
      {view === item.key && item.key === 'design' && <>
        {canExplore && DesignViewer
          ? <Suspense fallback={<Loading label="Đang mở mô hình thiết kế…" />}><DesignViewer design={type} workspace summary={overviewMetrics} onCabinCount={readCabinCount} /></Suspense>
          : overviewMetrics}
        {admin && access.canDo('SHIP_MODEL_READ') && <TechnicalStructure type={type} />}
      </>}
      {view === item.key && item.key === 'vessels' && <TypeVessels id={id} />}
      </section>)}
    </>}
    {statusTarget && <Modal title={statusTarget === 'INACTIVE' ? 'Ngừng sử dụng loại tàu?' : 'Bật sử dụng loại tàu?'}
      onClose={() => { if (!saving.current) setStatusTarget(null) }} busy={busy} protectChanges={false}
      footer={<><Button tone="secondary" disabled={busy} onClick={() => setStatusTarget(null)}>Hủy</Button><Button tone={statusTarget === 'INACTIVE' ? 'danger' : 'primary'} busy={busy} onClick={() => void changeStatus()}>Xác nhận</Button></>}>
      <p>Chuyển loại tàu <strong>{type?.name}</strong> sang trạng thái <strong>{statusTarget === 'INACTIVE' ? 'Ngừng sử dụng' : 'Đang sử dụng'}</strong>?</p>
      {error && <Notice title="Chưa cập nhật được trạng thái" tone="error">{error}</Notice>}
    </Modal>}
  </div>
}

export function ShipTypeDetailPage() {
  const { typeId = '' } = useParams()
  return <AdminShell width="spatial"><TypeDetail id={typeId} key={typeId} /></AdminShell>
}
