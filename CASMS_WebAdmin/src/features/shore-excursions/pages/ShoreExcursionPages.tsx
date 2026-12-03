import { PermissionLink as Link } from '@/shared/ui'
import { TechnicalDetails, RecordFacts } from '@/shared/ui'
import { useCallback, useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { journeyTime, validTimeZone } from '@/shared/lib/journey-time'
import {cruiseContextReturn} from '@/shared/lib/cruise-context'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Button, ButtonLink, DataTable, Empty, Field, Loading, Modal, Notice, PageHeader, Panel, Tabs } from '@/shared/ui'
import { shoreExcursionApi } from '../api/shore-excursion-api'
import { excursionContextApi } from '../api/excursion-context-api'
import { ExcursionActions, ExcursionAvailability } from '../components/ExcursionActions'
import { ExcursionDefinitionForm } from '../components/ExcursionDefinitionForm'
import { ExcursionForm } from '../components/ExcursionForm'
import { DefinitionBadge, ExcursionBadge, ShoreError, ShoreLayout } from '../components/ShoreUI'
import styles from '../components/ShoreExcursions.module.css'
import { useShoreMutation, useShoreRequest } from '../hooks/useShoreRequest'
import {
  canEditExcursion,
  definitionStatusLabels,
  definitionStatuses,
  displayTime,
  excursionStatuses,
  isUuid,
  statusLabels,
  type ExcursionDefinitionStatus,
  type ExcursionRequest,
  type ShoreExcursion,
  type ShoreExcursionDefinition,
  type ShoreExcursionDefinitionRequest,
} from '../model/shore-excursion'

const root = '/asm/catalog/excursions'
export function ShoreExcursionListPage() {
  const access = useSessionAccess()
  const navigate = useNavigate()
  const onboard = access.roles.includes('ONBOARD_STAFF') && !access.roles.some(role => !['ONBOARD_STAFF', 'PASSENGER'].includes(role))
  const isAsm = access.roles.includes('ACTIVITY_SERVICE_MANAGER') && !access.roles.some(role => ['ADMIN', 'CRUISE_MANAGER', 'OPERATIONS_MANAGER'].includes(role))
  const [search, setSearch] = useSearchParams()
  if (onboard) return <ScheduledExcursionList onboard />
  const explicitView = search.get('view')
  const view = explicitView === 'schedule' || (!explicitView && Boolean(search.get('cruiseStopId'))) ? 'schedule' : 'catalog'
  function changeView(next: 'catalog' | 'schedule') {
    const params = new URLSearchParams()
    params.set('view', next)
    setSearch(params, { preventScrollReset: true })
  }
  const canCreateDefinition = access.roles.includes('ACTIVITY_SERVICE_MANAGER') && access.canDo('EXCURSION_CREATE')
  const canCreateSchedule = access.canDo('EXCURSION_CREATE')
  return (
    <ShoreLayout>
      <PageHeader
        title={isAsm && view === 'catalog' ? 'Hoạt động và tour' : 'Tour trên bờ'}
        actions={
          view === 'catalog'
            ? canCreateDefinition && <ButtonLink to={`${root}/new`}>Tạo tour mẫu</ButtonLink>
            : canCreateSchedule && <ButtonLink to={`${root}/new?mode=schedule`}>Bố trí tour vào lần ghé</ButtonLink>
        }
      />
      {isAsm && view === 'catalog' ? (
        <Tabs
          id="asm-excursion-activity-catalog"
          label="Danh mục hoạt động và tour"
          value="excursions"
          onChange={next => {
            if (next === 'activities') navigate('/asm/catalog/activities')
          }}
          items={[
            { key: 'activities', label: 'Hoạt động trên tàu' },
            { key: 'excursions', label: 'Tour trên bờ' },
          ]}
        />
      ) : (
        <Tabs
          id="shore-excursions"
          label="Chế độ xem tour trên bờ"
          value={view}
          onChange={changeView}
          items={[
            { key: 'catalog', label: 'Danh mục tour trên bờ' },
            { key: 'schedule', label: 'Tour theo lần ghé cảng' },
          ]}
        />
      )}
      <section
        id={`shore-excursions-panel-${view}`}
        role="tabpanel"
        aria-labelledby={`shore-excursions-tab-${view}`}
        tabIndex={0}
        className={styles.listWorkspace}
      >
        {view === 'catalog' ? <DefinitionCatalogList /> : <ScheduledExcursionList onboard={false} embedded />}
      </section>
    </ShoreLayout>
  )
}

function DefinitionCatalogList() {
  const access = useSessionAccess()
  const canReadSuppliers = access.has('SUPPLIER_READ')
  const canReadDestinations = access.has('DESTINATION_READ')
  const destinations = useReadQuery(
    `excursion-def-filter-dests:${canReadDestinations}`,
    useCallback((signal: AbortSignal) => (canReadDestinations ? excursionContextApi.destinations(signal) : Promise.resolve([])), [canReadDestinations]),
  )
  const suppliers = useReadQuery(
    `excursion-def-filter-suppliers:${canReadSuppliers}`,
    useCallback((signal: AbortSignal) => (canReadSuppliers ? excursionContextApi.suppliers(signal) : Promise.resolve([])), [canReadSuppliers]),
  )
  const [search, setSearch] = useSearchParams()
  const keyword = search.get('q')?.trim() || ''
  const destinationId = search.get('destinationId')?.trim() || undefined
  const supplierId = search.get('supplierId')?.trim() || undefined
  const rawStatus = search.get('status') || undefined

  const load = useCallback((signal: AbortSignal) => {
    const status = definitionStatuses.find((item) => item === rawStatus)
    if ((rawStatus && !status) || (supplierId && !isUuid(supplierId)) || (destinationId && !isUuid(destinationId))) {
      throw new ApiError('Bộ lọc chưa hợp lệ. Vui lòng chọn lại giá trị trong danh sách.', 0)
    }
    return shoreExcursionApi.listDefinitions(
      { destinationId, supplierId, status, keyword: keyword || undefined },
      signal,
    )
  }, [destinationId, supplierId, rawStatus, keyword])
  const query = useShoreRequest(load)

  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const next = new URLSearchParams()
    next.set('view', 'catalog')
    for (const key of ['q', 'destinationId', 'supplierId', 'status']) {
      const value = String(values.get(key) ?? '').trim()
      if (value) next.set(key, value)
    }
    setSearch(next)
  }

  const hasFilters = Boolean(keyword || destinationId || supplierId || rawStatus)
  const items = query.data ?? []

  return (
    <>
      {[destinations, suppliers].map((lookup, index) =>
        lookup.error && (
          <Notice key={index} title={index === 0 ? 'Không tải được điểm đến để lọc' : 'Không tải được nhà cung cấp để lọc'} tone="warning">
            <p>{lookup.error.message}</p>
            <Button tone="secondary" size="compact" autoWidth onClick={lookup.retry}>Thử lại</Button>
          </Notice>
        ),
      )}
      <form key={search.toString()} noValidate onSubmit={filter}>
        <div className={styles.filters} style={{ alignItems: 'end' }}>
          <Field htmlFor="excursion-def-filter-q" label="Tìm kiếm">
            <input id="excursion-def-filter-q" name="q" type="search" defaultValue={keyword} placeholder="Tên tour hoặc mã tour…" />
          </Field>
          {canReadDestinations && (
            <Field htmlFor="excursion-def-filter-destination" label="Điểm đến">
              <select
                id="excursion-def-filter-destination"
                key={`${destinationId}:${destinations.data?.length}`}
                name="destinationId"
                defaultValue={destinationId}
                disabled={destinations.loading || Boolean(destinations.error)}
              >
                <option value="">Tất cả điểm đến</option>
                {destinations.data?.map((item) => (
                  <option key={item.destinationId} value={item.destinationId}>{item.destinationName}</option>
                ))}
              </select>
            </Field>
          )}
          {canReadSuppliers && (
            <Field htmlFor="excursion-def-filter-supplier" label="Nhà cung cấp">
              <select
                id="excursion-def-filter-supplier"
                key={`${supplierId}:${suppliers.data?.length}`}
                name="supplierId"
                defaultValue={supplierId}
                disabled={suppliers.loading || Boolean(suppliers.error)}
              >
                <option value="">Tất cả nhà cung cấp</option>
                {suppliers.data?.map((item) => (
                  <option key={item.supplierId} value={item.supplierId}>{item.supplierName}</option>
                ))}
              </select>
            </Field>
          )}
          <Field htmlFor="excursion-def-filter-status" label="Trạng thái danh mục">
            <select id="excursion-def-filter-status" name="status" defaultValue={rawStatus ?? ''}>
              <option value="">Tất cả</option>
              {definitionStatuses.map((value) => (
                <option key={value} value={value}>{definitionStatusLabels[value]}</option>
              ))}
            </select>
          </Field>
          <div className={styles.actions}>
            <Button type="submit" tone="secondary" autoWidth>Lọc</Button>
            {hasFilters && <Button tone="secondary" autoWidth onClick={() => setSearch({ view: 'catalog' })}>Xóa lọc</Button>}
          </div>
        </div>
      </form>
      {query.loading ? (
        <Loading label="Đang tải danh mục tour trên bờ…" />
      ) : query.error != null ? (
        <ShoreError title="Không tải được danh mục tour trên bờ" error={query.error} onRetry={query.reload} />
      ) : !items.length ? (
        <Empty title="Chưa có tour trên bờ phù hợp" />
      ) : (
        <DataTable
          label="Danh mục tour trên bờ"
          numericColumns={[3, 4, 5]}
          headers={['Mã / tên tour', 'Điểm đến', 'Nhà cung cấp', 'Thời lượng', 'Sức chứa mặc định', 'Giá tham chiếu', 'Trạng thái']}
        >
          {items.map((item) => (
            <tr key={item.definitionId}>
              <td>
                <Link className={styles.link} to={`${root}/${item.definitionId}?kind=definition`}>
                  {item.excursionName}
                </Link>
                <div>{item.excursionCode ?? '—'}</div>
              </td>
              <td>{item.destinationName ?? 'Chưa gắn điểm đến'}</td>
              <td>{item.supplierName}</td>
              <td data-numeric>{item.estimatedDurationMinutes != null ? `${item.estimatedDurationMinutes} phút` : '—'}</td>
              <td data-numeric>{item.defaultMaximumCapacity ?? '—'}</td>
              <td data-numeric>
                {item.defaultPrice == null
                  ? '—'
                  : `${item.defaultPrice.toLocaleString('vi-VN')}${item.currencyCode ? ` ${item.currencyCode}` : ''}`}
              </td>
              <td><DefinitionBadge status={item.status} /></td>
            </tr>
          ))}
        </DataTable>
      )}
    </>
  )
}

function ScheduledExcursionList({ onboard, embedded = false }: { onboard: boolean; embedded?: boolean }) {
  const access = useSessionAccess()
  const canReadSuppliers = access.has('SUPPLIER_READ')
  const canReadStops = !onboard && access.has('ITINERARY_READ') && access.has('CRUISE_STOP_READ') && access.has('PORT_READ')
  const stops = useReadQuery(`excursion-filter-stops:${access.userId}:${canReadStops}`, useCallback(signal => canReadStops ? excursionContextApi.stops(signal) : Promise.resolve([]), [canReadStops]))
  const suppliers = useReadQuery(
    `excursion-filter-suppliers:${canReadSuppliers}`,
    useCallback((signal: AbortSignal) => canReadSuppliers ? excursionContextApi.suppliers(signal) : Promise.resolve([]), [canReadSuppliers]),
  )
  const [search, setSearch] = useSearchParams()
  const keyword = search.get('q')?.trim() || ''
  const cruiseStopId = search.get('cruiseStopId')?.trim() || undefined
  const supplierId = search.get('supplierId')?.trim() || undefined
  const rawStatus = search.get('status') || undefined
  const load = useCallback((signal: AbortSignal) => {
    const status = excursionStatuses.find((item) => item === rawStatus)
    if ((rawStatus && !status) || (supplierId && !isUuid(supplierId)) || (cruiseStopId && !isUuid(cruiseStopId))) throw new ApiError('Bộ lọc chưa hợp lệ. Vui lòng chọn lại giá trị trong danh sách.', 0)
    return shoreExcursionApi.list({ cruiseStopId, supplierId, status }, signal)
  }, [cruiseStopId, supplierId, rawStatus])
  const query = useShoreRequest(load)
  const normalizedKeyword = keyword.toLocaleLowerCase('vi')
  const visibleItems = (query.data ?? []).filter(item =>
    !normalizedKeyword || [item.excursionName, item.excursionCode ?? '', item.supplierName]
      .some(value => value.toLocaleLowerCase('vi').includes(normalizedKeyword)),
  )
  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget), next = new URLSearchParams()
    if (!onboard) next.set('view', 'schedule')
    for (const key of ['q', 'cruiseStopId', 'supplierId', 'status']) { const value = String(values.get(key) ?? '').trim(); if (value) next.set(key, value) }
    setSearch(next)
  }
  const stopTimeZone = (stopId: string | null) => {
    const zone = stopId ? stops.data?.find(s => s.cruiseStopId === stopId)?.timeZoneId : null
    return validTimeZone(zone) ? zone : null
  }
  const formatExcursionTime = (instant: string, stopId: string | null) => {
    const zone = stopTimeZone(stopId)
    return zone ? journeyTime(instant, zone) : displayTime(instant)
  }
  const hasFilters = Boolean(keyword || cruiseStopId || supplierId || rawStatus)
  const body = <>
    {[stops, suppliers].map((lookup, index) => lookup.error && <Notice key={index} title={index===0?"Không tải được lần ghé cảng để lọc":"Không tải được nhà cung cấp để lọc"} tone="warning"><p>{lookup.error.message}</p><Button tone="secondary" size="compact" autoWidth onClick={lookup.retry}>Thử lại</Button></Notice>)}
    <section className={styles.listWorkspace} aria-label="Lịch tour trên bờ">
        <form key={search.toString()} noValidate onSubmit={filter}>
          <div className={styles.filters} style={{ alignItems: 'end' }}>
            <Field htmlFor="excursion-filter-q" label="Tìm kiếm">
              <input id="excursion-filter-q" name="q" type="search" defaultValue={keyword} placeholder="Tên tour, mã tour hoặc nhà cung cấp…" />
            </Field>
            {canReadStops ? <Field htmlFor="excursion-filter-stop" label="Điểm dừng">
              <select id="excursion-filter-stop" key={`${cruiseStopId}:${stops.data?.length}`} name="cruiseStopId" defaultValue={cruiseStopId} disabled={stops.loading || Boolean(stops.error)}><option value="">Tất cả điểm dừng</option>{stops.data?.map(item => <option key={item.cruiseStopId} value={item.cruiseStopId}>{item.label}</option>)}</select>
            </Field> : cruiseStopId && <input type="hidden" name="cruiseStopId" value={cruiseStopId}/>}
            {canReadSuppliers && (
              <Field htmlFor="excursion-filter-supplier" label="Nhà cung cấp">
                <select id="excursion-filter-supplier" key={`${supplierId}:${suppliers.data?.length}`} name="supplierId" defaultValue={supplierId} disabled={suppliers.loading || Boolean(suppliers.error)}><option value="">Tất cả nhà cung cấp</option>{suppliers.data?.map(item => <option key={item.supplierId} value={item.supplierId}>{item.supplierName}</option>)}</select>
              </Field>
            )}
            <Field htmlFor="excursion-filter-status" label="Trạng thái">
              <select id="excursion-filter-status" name="status" defaultValue={rawStatus ?? ''}><option value="">Tất cả</option>{excursionStatuses.map((value) => <option key={value} value={value}>{statusLabels[value]}</option>)}</select>
            </Field>
            <div className={styles.actions}>
              <Button type="submit" tone="secondary" autoWidth>Lọc</Button>
              {hasFilters && <Button tone="secondary" autoWidth onClick={() => setSearch(onboard ? {} : { view: 'schedule' })}>Xóa lọc</Button>}
            </div>
          </div>
        </form>
        {query.loading ? <Loading label="Đang tải chuyến tham quan…" /> : query.error != null ? <ShoreError title={onboard ? "Không tải được tour được phân công" : "Không tải được tour trên bờ"} error={query.error} onRetry={query.reload} /> : query.data && (
          !visibleItems.length ? <Empty title="Chưa có chuyến tham quan phù hợp" /> : <DataTable label="Danh sách chuyến tham quan bờ" numericColumns={[4]} headers={['Mã / tên', 'Nhà cung cấp', 'Bắt đầu', 'Trở về dự kiến', 'Chỗ còn lại', 'Trạng thái']}>
            {[...visibleItems].sort((a, b) => (Date.parse(b.createdAt ?? b.startTime) || 0) - (Date.parse(a.createdAt ?? a.startTime) || 0)).map((item) => <tr key={item.shoreExcursionId}><td><Link className={styles.link} to={`${root}/${item.shoreExcursionId}`}>{item.excursionName}</Link><div>{item.excursionCode ?? '—'}</div></td><td>{item.supplierName}</td><td>{formatExcursionTime(item.startTime, item.cruiseStopId)}</td><td>{formatExcursionTime(item.plannedReturnTime, item.cruiseStopId)}</td><td data-numeric>{item.availableCapacity} / {item.maximumCapacity}</td><td><ExcursionBadge status={item.status} /></td></tr>)}
          </DataTable>
        )}
    </section>
  </>
  if (embedded) return body
  return <ShoreLayout>
    <PageHeader title={onboard ? "Tour trên bờ được giao" : "Tour trên bờ"} actions={access.canDo("EXCURSION_CREATE") && <ButtonLink to={`${root}/new?mode=schedule`}>Bố trí tour vào lần ghé</ButtonLink>} />
    {body}
  </ShoreLayout>
}

export type ExcursionRegistrationContext = {
  kind: 'excursions'
  id: string
  cruiseId: string
  status: string
  startTime: string
  endTime: string
  canManageLifecycle?: boolean
  cruiseStatus?: string | null
}

export type ShoreExcursionDetailSlots = {
  renderRegistrations?: (props: { mode: 'registrations' | 'participation'; context: ExcursionRegistrationContext }) => ReactNode
  renderTourGroups?: (props: { excursionId: string; returnTo?: string }) => ReactNode
}

export function ShoreExcursionDetailPage(slots: ShoreExcursionDetailSlots = {}) {
  const { excursionId = '' } = useParams()
  const [params] = useSearchParams()
  const kind = params.get('kind')
  return <ExcursionDetailRouter key={`${excursionId}:${kind}`} id={excursionId} kind={kind} {...slots} />
}
function ExcursionDetailRouter({ id, kind, renderRegistrations, renderTourGroups }: { id: string; kind: string | null } & ShoreExcursionDetailSlots) {
  const load = useCallback(async (signal: AbortSignal): Promise<{ kind: 'scheduled'; item: ShoreExcursion } | { kind: 'definition'; item: ShoreExcursionDefinition }> => {
    if (kind === 'definition') {
      return { kind: 'definition', item: await shoreExcursionApi.getDefinition(id, signal) }
    }
    try {
      return { kind: 'scheduled', item: await shoreExcursionApi.get(id, signal) }
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        return { kind: 'definition', item: await shoreExcursionApi.getDefinition(id, signal) }
      }
      throw error
    }
  }, [id, kind])
  const query = useShoreRequest(load)
  if (query.loading) return <ShoreLayout><Link className={styles.link} to={root}>← Tour trên bờ</Link><Loading label="Đang tải chi tiết…" /></ShoreLayout>
  if (query.error != null) return <ShoreLayout><Link className={styles.link} to={root}>← Tour trên bờ</Link><ShoreError error={query.error} onRetry={query.reload} /></ShoreLayout>
  if (!query.data) return null
  if (query.data.kind === 'definition') return <DefinitionDetail item={query.data.item} onReload={query.reload} />
  return <ScheduledExcursionDetail item={query.data.item} onReload={query.reload} renderRegistrations={renderRegistrations} renderTourGroups={renderTourGroups} />
}

function DefinitionDetail({ item, onReload }: { item: ShoreExcursionDefinition; onReload: () => void }) {
  const access = useSessionAccess()
  const mutation = useShoreMutation()
  const canManageDefinition = access.roles.includes('ACTIVITY_SERVICE_MANAGER') && access.canDo('EXCURSION_UPDATE')
  const canLinkDestination = Boolean(!item.destinationId && canManageDefinition)
  const [destOpen, setDestOpen] = useState(false)
  const [destId, setDestId] = useState('')
  const [destBusy, setDestBusy] = useState(false)
  const [destError, setDestError] = useState('')
  const [destSuccess, setDestSuccess] = useState('')
  const destinations = useReadQuery(
    `excursion-destinations:${destOpen}`,
    useCallback((signal: AbortSignal) => (destOpen ? excursionContextApi.activeDestinations(signal) : Promise.resolve([])), [destOpen]),
  )
  async function saveDestination() {
    if (!destId || destBusy) return
    setDestBusy(true); setDestError('')
    try {
      await shoreExcursionApi.linkDefinitionDestination(item.definitionId, destId)
      setDestOpen(false)
      setDestSuccess('Đã cập nhật điểm đến cho tour tham quan mẫu.')
      onReload()
    } catch (cause) {
      setDestError(cause instanceof Error ? cause.message : 'Chưa cập nhật được điểm đến.')
    } finally {
      setDestBusy(false)
    }
  }
  async function updateStatus(nextStatus: ExcursionDefinitionStatus) {
    if (!canManageDefinition || mutation.busy) return
    const result = await mutation.run(signal => shoreExcursionApi.changeDefinitionStatus(item.definitionId, nextStatus, signal))
    if (result.ok) onReload()
  }
  const facts: [string, string | number][] = [
    ...(item.excursionCode ? [['Mã tour', item.excursionCode] as [string, string]] : []),
    ['Điểm đến', item.destinationName ?? 'Chưa gắn điểm đến'],
    ['Nhà cung cấp', item.supplierName],
    ['Thời lượng dự kiến', item.estimatedDurationMinutes != null ? `${item.estimatedDurationMinutes} phút` : 'Chưa cấu hình'],
    ['Số nhân viên phục vụ mặc định', item.defaultRequiredStaffCount ?? 'Chưa cấu hình'],
    ['Khách tối thiểu mặc định', item.defaultMinimumParticipants ?? '—'],
    ['Sức chứa mặc định', item.defaultMaximumCapacity ?? 'Chưa cấu hình'],
    ['Điểm tập trung dự kiến', item.defaultMeetingPoint ?? 'Chưa cấu hình'],
    ['Giá tham chiếu', item.defaultPrice == null ? 'Chưa cấu hình' : `${item.defaultPrice.toLocaleString('vi-VN')}${item.currencyCode ? ` ${item.currencyCode}` : ''}`],
    ...(item.description ? [['Mô tả', item.description] as [string, string]] : []),
    ...(item.notes ? [['Ghi chú', item.notes] as [string, string]] : []),
    ...(item.createdAt ? [['Ngày tạo', displayTime(item.createdAt)] as [string, string]] : []),
    ...(item.updatedAt ? [['Cập nhật', displayTime(item.updatedAt)] as [string, string]] : []),
  ]
  return (
    <ShoreLayout>
      <Link className={styles.link} to={root}>← Danh mục tour trên bờ</Link>
      {destSuccess && <Notice title="Đã cập nhật" tone="success">{destSuccess}</Notice>}
      {mutation.error != null && <ShoreError error={mutation.error} />}
      <PageHeader
        title={item.excursionName}
        description={item.excursionCode ?? undefined}
        actions={
          <div className={styles.detailToolbar}>
            <DefinitionBadge status={item.status} />
            <div className={styles.detailActions}>
              {canManageDefinition && (
                <ButtonLink tone="secondary" to={`${root}/${item.definitionId}/edit?kind=definition`}>Chỉnh sửa</ButtonLink>
              )}
              {canManageDefinition && item.status !== 'ACTIVE' && (
                <Button disabled={mutation.busy} onClick={() => void updateStatus('ACTIVE')}>Áp dụng</Button>
              )}
              {canManageDefinition && item.status === 'ACTIVE' && (
                <Button tone="secondary" disabled={mutation.busy} onClick={() => void updateStatus('INACTIVE')}>Ngừng áp dụng</Button>
              )}
              {item.status === 'ACTIVE' && access.canDo('EXCURSION_CREATE') && (
                <ButtonLink to={`${root}/new?mode=schedule&definitionId=${item.definitionId}`}>Bố trí vào lần ghé</ButtonLink>
              )}
              {canLinkDestination && (
                <Button tone="secondary" onClick={() => { setDestId(''); setDestError(''); setDestOpen(true) }}>Gắn điểm đến</Button>
              )}
              <Button tone="secondary" onClick={onReload}>Tải lại</Button>
            </div>
          </div>
        }
      />
      <Panel>
        <RecordFacts entries={facts} />
        <TechnicalDetails entries={[['Danh mục tour', item.definitionId], ['Điểm đến', item.destinationId], ['Nhà cung cấp', item.supplierId]]} />
      </Panel>
      {destOpen && (
        <Modal
          title="Gắn điểm đến cho tour danh mục"
          description={item.excursionName}
          busy={destBusy}
          onClose={() => { if (!destBusy) setDestOpen(false) }}
          footer={
            <>
              <Button tone="secondary" disabled={destBusy} data-overlay-dismiss onClick={() => setDestOpen(false)}>Hủy</Button>
              <Button busy={destBusy} disabled={destBusy || !destId || destinations.loading} onClick={() => void saveDestination()}>Lưu điểm đến</Button>
            </>
          }
        >
          <div style={{ display: 'grid', gap: '12px' }}>
            {destinations.loading && <Loading label="Đang tải danh sách điểm đến…" />}
            {destinations.error && <Notice title="Chưa tải được điểm đến" tone="error">{destinations.error.message}</Notice>}
            <Field htmlFor="excursion-def-dest" label="Điểm đến *">
              <select id="excursion-def-dest" value={destId} disabled={destBusy || destinations.loading} onChange={e => setDestId(e.target.value)}>
                <option value="">Chọn điểm đến</option>
                {(destinations.data ?? []).map(d => <option key={d.destinationId} value={d.destinationId}>{d.destinationName}{d.country ? ` · ${d.country}` : ''}</option>)}
              </select>
            </Field>
            {destError && <Notice title="Chưa lưu được" tone="error">{destError}</Notice>}
          </div>
        </Modal>
      )}
      <nav className={styles.relatedLinks} aria-label="Liên kết liên quan">
        <ButtonLink tone="secondary" size="compact" autoWidth to={`/asm/suppliers/${item.supplierId}`}>Nhà cung cấp</ButtonLink>
      </nav>
    </ShoreLayout>
  )
}

type ScheduledExcursionTab = 'overview' | 'registrations' | 'groups' | 'participation'

function ScheduledExcursionDetail({
  item,
  onReload,
  renderRegistrations,
  renderTourGroups,
}: {
  item: ShoreExcursion
  onReload: () => void
} & ShoreExcursionDetailSlots) {
  const access = useSessionAccess()
  const [searchParams, setSearchParams] = useSearchParams()
  const id = item.shoreExcursionId
  const rawCruiseId = searchParams.get('cruiseId')?.trim() ?? null
  const rawReturnTo = searchParams.get('returnTo')
  const safeReturnTo = rawReturnTo ? cruiseContextReturn(rawReturnTo, rawCruiseId) : null
  const rawTab = searchParams.get('tab')
  const activeTab: ScheduledExcursionTab =
    rawTab === 'registrations' || rawTab === 'groups' || rawTab === 'participation' || rawTab === 'overview'
      ? rawTab
      : 'overview'

  const setActiveTab = (next: string) => {
    const nextTab: ScheduledExcursionTab =
      next === 'registrations' || next === 'groups' || next === 'participation' || next === 'overview'
        ? next
        : 'overview'
    const nextParams = new URLSearchParams(searchParams)
    nextParams.set('tab', nextTab)
    setSearchParams(nextParams, { replace: true })
  }

  const backTarget = safeReturnTo
    || (rawCruiseId ? `/asm/programs/${encodeURIComponent(rawCruiseId)}` : `${root}?view=schedule`)
  const backLabel = safeReturnTo?.startsWith('/asm/programs') || safeReturnTo?.startsWith('/admin/program-operations') || rawCruiseId
    ? '← Quay lại điều hành chương trình'
    : safeReturnTo
      ? '← Quay lại chương trình chuyến'
      : '← Tour theo lần ghé cảng'
  const returnToGroups = `${root}/${encodeURIComponent(id)}?tab=groups${rawCruiseId ? `&cruiseId=${encodeURIComponent(rawCruiseId)}` : ''}`
  const registrationContext = {
    kind: 'excursions' as const,
    id,
    cruiseId: rawCruiseId ?? '',
    status: item.status,
    startTime: item.startTime,
    endTime: item.plannedReturnTime,
    canManageLifecycle: item.canManageLifecycle ?? undefined,
    cruiseStatus: item.cruiseStatus ?? undefined,
  }

  return <ShoreLayout>
    <Link className={styles.link} to={backTarget}>{backLabel}</Link>
    <PageHeader title={item.excursionName} description={item.excursionCode ?? undefined} actions={<div className={styles.detailToolbar}>
      <ExcursionBadge status={item.status} />
      <ExcursionActions excursion={item} onRefresh={onReload}>
        {canEditExcursion(item.status) && access.canDo('EXCURSION_UPDATE') && <ButtonLink tone="secondary" to={`${root}/${id}/edit`}>Chỉnh sửa</ButtonLink>}
        <Button tone="secondary" onClick={onReload}>Tải lại</Button>
      </ExcursionActions>
    </div>} />
    {!item.cruiseStopId ? (
      <>
        <ExcursionFacts item={item} />
        <Notice title="Tour chưa gắn với lần ghé cảng">Chưa có chuyến khởi hành để đăng ký hoặc điểm danh hành khách. Tour này không tự trở thành quyền lợi trong Gói du thuyền.</Notice>
        <nav className={styles.relatedLinks} aria-label="Liên kết liên quan">
          <ButtonLink tone="secondary" size="compact" autoWidth to={`/asm/suppliers/${item.supplierId}`}>Nhà cung cấp</ButtonLink>
          {item.definitionId && <ButtonLink tone="secondary" size="compact" autoWidth to={`${root}/${item.definitionId}?kind=definition`}>Tour gốc trong danh mục</ButtonLink>}
        </nav>
      </>
    ) : (
      <>
        <Tabs
          id="excursion-detail-tabs"
          label="Chi tiết tour trên bờ"
          value={activeTab}
          onChange={setActiveTab}
          items={[
            { key: 'overview', label: 'Tổng quan' },
            { key: 'registrations', label: 'Đăng ký' },
            { key: 'groups', label: 'Nhóm khách' },
            { key: 'participation', label: 'Tiến độ tham gia' },
          ]}
        />
        {activeTab === 'overview' && (
          <>
            <ExcursionFacts item={item} />
            <nav className={styles.relatedLinks} aria-label="Liên kết liên quan">
              <ButtonLink tone="secondary" size="compact" autoWidth to={`/asm/suppliers/${item.supplierId}`}>Nhà cung cấp</ButtonLink>
              {item.definitionId && <ButtonLink tone="secondary" size="compact" autoWidth to={`${root}/${item.definitionId}?kind=definition`}>Tour gốc trong danh mục</ButtonLink>}
              <ButtonLink tone="secondary" size="compact" autoWidth to={`/asm/catalog/tour-groups?excursionId=${item.shoreExcursionId}`}>Trang nhóm khách độc lập</ButtonLink>
              {(access.canDo('ACTIVITY_ATTENDANCE') || access.canDo('ACTIVITY_REGISTRATION')) && <ButtonLink tone="secondary" size="compact" autoWidth to={`/asm/activity-registrations?excursionId=${encodeURIComponent(id)}`}>Trang đăng ký độc lập</ButtonLink>}
            </nav>
            <ExcursionAvailability excursion={item} />
          </>
        )}
        {activeTab === 'registrations' && (
          renderRegistrations
            ? renderRegistrations({ mode: 'registrations', context: registrationContext })
            : (access.canDo('ACTIVITY_ATTENDANCE') || access.canDo('ACTIVITY_REGISTRATION')) && (
              <Panel title="Đăng ký tham gia">
                <ButtonLink to={`/asm/activity-registrations?excursionId=${encodeURIComponent(id)}`}>Mở đăng ký tour</ButtonLink>
              </Panel>
            )
        )}
        {activeTab === 'groups' && (
          renderTourGroups
            ? renderTourGroups({ excursionId: id, returnTo: returnToGroups })
            : (
              <Panel title="Nhóm khách">
                <ButtonLink to={`/asm/catalog/tour-groups?excursionId=${encodeURIComponent(id)}`}>Mở nhóm khách</ButtonLink>
              </Panel>
            )
        )}
        {activeTab === 'participation' && (
          renderRegistrations
            ? renderRegistrations({ mode: 'participation', context: registrationContext })
            : (access.canDo('ACTIVITY_ATTENDANCE') || access.canDo('ACTIVITY_REGISTRATION')) && (
              <Panel title="Tiến độ tham gia">
                <ButtonLink to={`/asm/activity-registrations?excursionId=${encodeURIComponent(id)}`}>Mở tiến độ tham gia</ButtonLink>
              </Panel>
            )
        )}
      </>
    )}
  </ShoreLayout>
}
function ExcursionFacts({ item }: { item: ShoreExcursion }) {
  const facts: [string, string | number][] = [
    ...(item.excursionCode ? [['Mã tour', item.excursionCode] as [string, string]] : []),
    ['Nhà cung cấp', item.supplierName],
    ['Bắt đầu', displayTime(item.startTime)], ['Trở về dự kiến', displayTime(item.plannedReturnTime)], ['Điểm tập trung', item.meetingPoint],
    ['Khách tối thiểu', item.minimumParticipants ?? '—'], ['Sức chứa', item.maximumCapacity], ['Số nhân viên phục vụ cần', item.requiredStaffCount], ['Đã đăng ký', item.registeredParticipants], ['Chỗ còn lại', item.availableCapacity],
    ['Giá', item.price === null ? 'Chưa cấu hình' : `${item.price.toLocaleString('vi-VN')}${item.currencyCode ? ` ${item.currencyCode}` : ''}`],
    ...(item.description ? [['Mô tả', item.description] as [string, string]] : []),
    ...(item.cancellationReason ? [['Lý do hủy', item.cancellationReason] as [string, string]] : []),
    ['Ngày tạo', displayTime(item.createdAt)], ['Cập nhật', displayTime(item.updatedAt)],
  ]
  return <Panel><RecordFacts entries={facts} /><TechnicalDetails entries={[["Tour trên bờ", item.shoreExcursionId], ["Danh mục gốc", item.definitionId], ["Lần ghé cảng", item.cruiseStopId], ["Nhà cung cấp", item.supplierId]]} /></Panel>
}

export function ShoreExcursionFormPage() {
  const access = useSessionAccess()
  const { excursionId } = useParams()
  const [params] = useSearchParams()
  const kind = params.get('kind')
  const mode = params.get('mode')
  const hasStopContext = Boolean(params.get('cruiseStopId') || params.get('cruiseId') || params.get('definitionId'))
  const canCreateDefinition = access.roles.includes('ACTIVITY_SERVICE_MANAGER') && access.canDo('EXCURSION_CREATE')
  const isDefinitionMode = excursionId
    ? kind === 'definition'
    : (kind === 'definition' || (mode !== 'schedule' && !hasStopContext && canCreateDefinition))
  const contextKey = JSON.stringify([excursionId, kind, mode, params.get('cruiseId'), params.get('cruiseStopId'), params.get('definitionId'), params.get('returnTo')])
  const returnTo = cruiseContextReturn(params.get('returnTo'), params.get('cruiseId'))
  return (
    <ShoreLayout>
      <Link className={styles.link} to={returnTo ?? (mode === 'schedule' ? `${root}?view=schedule` : root)}>
        ← {returnTo ? 'Chuyến khởi hành' : 'Tour trên bờ'}
      </Link>
      <PageHeader
        title={
          excursionId
            ? (isDefinitionMode ? 'Chỉnh sửa tour trên bờ' : 'Chỉnh sửa chuyến tham quan')
            : (isDefinitionMode ? 'Tạo tour trên bờ' : 'Bố trí tour vào lần ghé cảng')
        }
        actions={
          !excursionId && !hasStopContext && canCreateDefinition && (
            isDefinitionMode
              ? <ButtonLink tone="secondary" to={`${root}/new?mode=schedule`}>Bố trí cho lần ghé cảng</ButtonLink>
              : <ButtonLink tone="secondary" to={`${root}/new`}>Tạo tour trong danh mục</ButtonLink>
          )
        }
      />
      {excursionId
        ? <EditExcursionRouter key={contextKey} id={excursionId} kind={kind} />
        : isDefinitionMode
          ? <SaveDefinition key={contextKey} />
          : <SaveExcursion key={contextKey} />}
    </ShoreLayout>
  )
}
function EditExcursionRouter({ id, kind }: { id: string; kind: string | null }) {
  const load = useCallback(async (signal: AbortSignal): Promise<{ kind: 'scheduled'; item: ShoreExcursion } | { kind: 'definition'; item: ShoreExcursionDefinition }> => {
    if (kind === 'definition') return { kind: 'definition', item: await shoreExcursionApi.getDefinition(id, signal) }
    try {
      return { kind: 'scheduled', item: await shoreExcursionApi.get(id, signal) }
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        return { kind: 'definition', item: await shoreExcursionApi.getDefinition(id, signal) }
      }
      throw error
    }
  }, [id, kind])
  const query = useShoreRequest(load)
  if (query.loading) return <Loading label="Đang tải biểu mẫu…" />
  if (query.error != null) return <ShoreError error={query.error} onRetry={query.reload} />
  if (!query.data) return null
  if (query.data.kind === 'definition') return <SaveDefinition initial={query.data.item} />
  if (!canEditExcursion(query.data.item.status)) return <Notice title="Không thể chỉnh sửa">Chuyến tham quan ở trạng thái {statusLabels[query.data.item.status]}. <Link to={`${root}/${id}`}>Xem chi tiết</Link></Notice>
  return <SaveExcursion initial={query.data.item} />
}
function SaveDefinition({ initial }: { initial?: ShoreExcursionDefinition }) {
  const access = useSessionAccess()
  const navigate = useNavigate()
  const mutation = useShoreMutation()
  async function save(request: ShoreExcursionDefinitionRequest, allowLeave: () => void) {
    if (!access.roles.includes('ACTIVITY_SERVICE_MANAGER') || !access.canDo(initial ? 'EXCURSION_UPDATE' : 'EXCURSION_CREATE')) return
    const result = await mutation.run(async (signal) => {
      const saved = initial
        ? await shoreExcursionApi.updateDefinition(initial.definitionId, request, signal)
        : await shoreExcursionApi.createDefinition(request, signal)
      if (initial && saved.definitionId !== initial.definitionId) {
        throw new ApiError('Phản hồi chưa khớp danh mục tour vừa lưu. Đối chiếu trước khi gửi tiếp.', 502)
      }
      return saved
    })
    if (result.ok) {
      allowLeave()
      navigate(`${root}/${result.value.definitionId}?kind=definition`)
    }
  }
  return (
    <Panel title="Thông tin tour trên bờ (danh mục)">
      {mutation.error != null && <ShoreError error={mutation.error} />}
      {mutation.unknown && (
        <Notice title="Cần kiểm tra kết quả trước khi gửi lại" tone="warning">
          Chưa xác định được kết quả lưu. Đối chiếu danh mục tour trên bờ; thao tác gửi lại hiện bị khóa.
        </Notice>
      )}
      <ExcursionDefinitionForm initial={initial} busy={mutation.busy || mutation.unknown} pending={mutation.busy} onSave={save} />
    </Panel>
  )
}
function SaveExcursion({ initial }: { initial?: ShoreExcursion }) {
  const access = useSessionAccess()
  const navigate = useNavigate(), mutation = useShoreMutation(),[params]=useSearchParams()
  async function save(request: ExcursionRequest, allowLeave: () => void, definitionId?: string) {
    if (!access.canDo(initial ? 'EXCURSION_UPDATE' : 'EXCURSION_CREATE')) return
    const result = await mutation.run(async signal => {
      const saved = initial
        ? await shoreExcursionApi.update(initial.shoreExcursionId, request, signal)
        : definitionId
          ? await shoreExcursionApi.createFromDefinition({
              definitionId,
              cruiseStopId: request.cruiseStopId,
              startTime: request.startTime,
              plannedReturnTime: request.plannedReturnTime,
              meetingPoint: request.meetingPoint,
              minimumParticipants: request.minimumParticipants,
              maximumCapacity: request.maximumCapacity,
              requiredStaffCount: request.requiredStaffCount,
              price: request.price,
              currencyCode: request.currencyCode,
            }, signal)
          : await shoreExcursionApi.create(request, signal)
      if (saved.cruiseStopId !== request.cruiseStopId || initial && saved.shoreExcursionId !== initial.shoreExcursionId) throw new ApiError('Phản hồi chưa khớp chuyến tham quan hoặc lần ghé cảng. Đối chiếu kết quả trước khi gửi tiếp.', 502)
      return saved
    })
    if (result.ok) {allowLeave();navigate(cruiseContextReturn(params.get('returnTo'),params.get('cruiseId'))??`${root}/${result.value.shoreExcursionId}`)}
  }
  return <Panel title="Thông tin chuyến tham quan">{mutation.error != null && <ShoreError error={mutation.error} />}<>{mutation.unknown&&<Notice title="Cần kiểm tra kết quả trước khi gửi lại" tone="warning">Chưa xác định được kết quả lưu. Đối chiếu danh sách tour của lần ghé cảng; thao tác gửi lại hiện bị khóa.</Notice>}<ExcursionForm initial={initial} busy={mutation.busy||mutation.unknown} pending={mutation.busy} onSave={save} /></></Panel>
}


