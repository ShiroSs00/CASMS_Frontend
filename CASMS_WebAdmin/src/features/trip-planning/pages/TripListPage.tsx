import { routes } from '@/shared/routing'
import { businessCopy } from '@/shared/i18n/business-copy'
import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useReadQuery } from '@/shared/api'
import { Badge, Button, ButtonLink, DataTable, Empty, Field, Loading, Notice, PageHeader } from '@/shared/ui'
import { usePlanning } from '../hooks'
import type { TripFilters } from '../api/gateway'
import { type Trip } from '../model/plan'
import styles from '../Planning.module.css'
import { versionContext, workingVersionLabel } from '../model/version-context'

export function TripListPage() {
  const { gateway, root, can } = usePlanning()
  const [params,setParams]=useSearchParams()
  const [page, setPage] = useState(()=>Math.max(0,Number(params.get('page'))||0))
  const [statusFilter, setStatusFilter] = useState(()=>params.get('status')??'')
  const [filters, setFilters] = useState<TripFilters>({ search: params.get('search')??'', durationGroup: (params.get('duration')??'') as TripFilters['durationGroup'], plannedScope: (params.get('scope')??'') as TripFilters['plannedScope'] })
  const [searchText, setSearchText] = useState(filters.search)
  useEffect(()=>{const next=new URLSearchParams();if(page)next.set('page',String(page));if(statusFilter)next.set('status',statusFilter);if(filters.search)next.set('search',filters.search);if(filters.durationGroup)next.set('duration',filters.durationGroup);if(filters.plannedScope)next.set('scope',filters.plannedScope);setParams(next,{replace:true})},[page,statusFilter,filters,setParams])

  const list = useReadQuery(
    `trips:${gateway.mode}:${page}:${statusFilter}:${JSON.stringify(filters)}`,
    useCallback(signal => gateway.list(page, statusFilter, signal, filters), [gateway, page, statusFilter, filters])
  )
  const filtered = Boolean(filters.search || filters.plannedScope || filters.durationGroup || statusFilter)

  function resetFilters() {
    setFilters({ search: '', durationGroup: '', plannedScope: '' })
    setStatusFilter('')
    setSearchText('')
    setPage(0)
  }


  return (
    <div className={styles.listWorkspace}>
      <PageHeader
        title="Khung chuyến"
        description="Quản lý danh mục khung chuyến, phiên bản lịch trình mẫu đã chốt và bản nháp đang biên tập."
        actions={can('TRIP_CREATE') && !gateway.readOnly ? <ButtonLink to={`${root}/new?${new URLSearchParams({list:params.toString()})}`}>Tạo khung chuyến</ButtonLink> : undefined}
      />
      <section className={`${styles.listPanel} ${styles.listCard}`} aria-label="Danh sách khung chuyến">
        <div className={styles.listToolbar}>
          <form
            className={`${styles.filters} ${styles.tripFilters}`}
            onSubmit={e => {
              e.preventDefault()
              setFilters(current => ({ ...current, search: searchText.trim() }))
              setPage(0)
            }}
          >
            <Field htmlFor="trip-search" label="Tìm khung chuyến">
              <input
                id="trip-search"
                type="search"
                placeholder="Mã hoặc tên khung chuyến"
                value={searchText}
                onChange={e => setSearchText(e.target.value)}
              />
            </Field>
            <Field htmlFor="trip-scope-filter" label="Loại hành trình">
              <select
                id="trip-scope-filter"
                value={filters.plannedScope}
                onChange={e => {
                  setFilters(current => ({ ...current, plannedScope: e.target.value as TripFilters['plannedScope'] }))
                  setPage(0)
                }}
              >
                <option value="">Tất cả loại hành trình</option>
                <option value="DOMESTIC">Trong nước</option>
                <option value="INTERNATIONAL">{businessCopy('source.scope.INTERNATIONAL')}</option>
              </select>
            </Field>
            <Field htmlFor="trip-duration-filter" label="Thời lượng">
              <select id="trip-duration-filter" value={filters.durationGroup} onChange={event => {
                setFilters(current => ({ ...current, durationGroup: event.target.value as TripFilters['durationGroup'] }))
                setPage(0)
              }}>
                <option value="">Tất cả thời lượng</option>
                <option value="SHORT">Ngắn ngày</option>
                <option value="LONG">Dài ngày</option>
              </select>
            </Field>
            <Field htmlFor="trip-status-filter" label="Trạng thái">
              <select
                id="trip-status-filter"
                value={statusFilter}
                onChange={e => {
                  setStatusFilter(e.target.value)
                  setPage(0)
                }}
              >
                <option value="">Tất cả</option>
                <option value="DRAFT">Bản nháp</option>
                <option value="READY">Đã chốt</option>
                <option value="ARCHIVED">Ngừng sử dụng</option>
              </select>
            </Field>
            <Button type="submit" tone="secondary" autoWidth>
              Tìm kiếm
            </Button>
          </form>

          <div className={styles.listToolbarMeta} role="status" aria-live="polite">
            <span>
              {list.loading
                ? 'Đang tải danh sách khung chuyến…'
                : list.data
                  ? <>Hiển thị <strong>{list.data.content.length}</strong> / <strong>{list.data.totalElements.toLocaleString('vi-VN')}</strong> khung chuyến{filtered ? ' phù hợp bộ lọc' : ''}</>
                  : 'Chưa có dữ liệu'}
            </span>
            {filtered && (
              <Button tone="text" size="compact" autoWidth onClick={resetFilters}>
                Xóa bộ lọc
              </Button>
            )}
          </div>
        </div>

        {list.loading ? (
          <div style={{ padding: '20px' }}><Loading label="Đang tải chuyến đi…" /></div>
        ) : list.error ? (
          <div style={{ padding: '20px' }}>
            <Notice title="Chưa tải được danh sách" tone="error">
              {list.error.message}
              <Button onClick={list.retry}>Thử lại</Button>
            </Notice>
          </div>
        ) : !list.data?.content.length ? (
          <div style={{ padding: '20px' }}>
            <Empty title={filtered ? 'Không tìm thấy chuyến phù hợp' : 'Chưa có chuyến đi'}>
              <p>
                {filtered
                  ? 'Thử đổi từ khóa hoặc xóa bộ lọc.'
                  : 'Bắt đầu bằng thông tin chuyến; lịch trình sẽ được tổ chức ngay trong chuyến đó.'}
              </p>
              {filtered ? (
                <Button tone="secondary" onClick={resetFilters}>
                  Xóa bộ lọc
                </Button>
              ) : (
                can('TRIP_CREATE') &&
                !gateway.readOnly && (
                  <Link className={styles.primaryLink} to={`${root}/new?${new URLSearchParams({list:params.toString()})}`}>
                    Tạo khung chuyến
                  </Link>
                )
              )}
            </Empty>
          </div>
        ) : (
          <div className={styles.listTableWrap}>
            <DataTable
              label="Khung chuyến"
              headers={['Khung chuyến', 'Phạm vi và thời lượng', 'Phiên bản đã chốt', 'Bản nháp', 'Cập nhật', 'Thao tác']}
            >
              {list.data.content.map(trip => (
                <TripListRow
                  key={trip.tripId}
                  trip={trip} listQuery={params.toString()}
                />
              ))}
            </DataTable>
          </div>
        )}

        {list.data && list.data.totalPages > 1 && (
          <div className={styles.pagination}>
            <span>
              {list.data.totalElements.toLocaleString('vi-VN')} khung chuyến · Trang {page + 1}/{Math.max(1, list.data.totalPages)}
            </span>
            <div className={styles.actions}>
              <Button
                tone="secondary"
                size="compact"
                disabled={page === 0 || list.loading}
                onClick={() => setPage(n => n - 1)}
              >
                Trang trước
              </Button>
              <Button
                tone="secondary"
                size="compact"
                disabled={list.loading || page + 1 >= list.data.totalPages}
                onClick={() => setPage(n => n + 1)}
              >
                Trang sau
              </Button>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}

function TripListRow({ trip, listQuery }: { trip: Trip; listQuery: string }) {
  const scheduleQuery=new URLSearchParams({list:listQuery})
  const { gateway, root, can } = usePlanning()

  const [inspectVersions, setInspectVersions] = useState(false)
  const contextMissing =
    Boolean(trip.structuralLockedAt || trip.status === 'READY') &&
    trip.latestVersionStatus !== 'PUBLISHED' &&
    !trip.versions

  const needsContext = inspectVersions && contextMissing
  const detail = useReadQuery(
    `trip-list-context:${gateway.mode}:${trip.tripId}:${trip.revision}`,
    useCallback(
      signal => (needsContext ? gateway.getTrip(trip.tripId, signal) : Promise.resolve(null)),
      [gateway, needsContext, trip.tripId]
    )
  )

  const versions = versionContext(detail.data?.versions ?? trip.versions)
  const published =
    versions.published?.versionNumber ??
    (trip.latestVersionStatus === 'PUBLISHED' ? trip.latestVersionNumber : undefined)
  const working =
    versions.working?.versionNumber ??
    (['DRAFT', 'IN_REVIEW'].includes(trip.latestVersionStatus ?? '') ? trip.latestVersionNumber : undefined)
  const isArchived = trip.status === 'ARCHIVED'
  const workingStatus = versions.working?.status ?? trip.latestVersionStatus
  const canContinueDraft = !isArchived && !gateway.readOnly && can('TRIP_PLAN_WRITE')
    && workingStatus === 'DRAFT'

  return (
    <tr>
      <th scope="row">
        <Link className={styles.tripName} to={`${root}/${trip.tripId}/schedule?${scheduleQuery}`}>
          {trip.name}
        </Link>
        <span className={styles.cellMeta}>
          {trip.tripCode}

        </span>
      </th>
      <td>
        {trip.durationDays} ngày
        <span className={styles.cellMeta}>
          {trip.info.scope === 'DOMESTIC'
            ? 'Trong nước'
            : trip.info.scope === 'INTERNATIONAL'
              ? businessCopy('source.scope.INTERNATIONAL')
              : 'Chưa xác định phạm vi'}
        </span>
      </td>
      <td>
        {isArchived ? <span className={styles.muted}>Đã ngừng sử dụng</span>
          : needsContext && detail.loading ? <span role="status">Đang xác minh mẫu…</span>
          : detail.error ? <div><span>Chưa tải được mẫu đã chốt.</span><Button tone="text" size="compact" onClick={detail.retry}>Tải lại</Button></div>
          : contextMissing && !inspectVersions ? <Button tone="text" size="compact" onClick={() => setInspectVersions(true)}>Đối chiếu phiên bản đã chốt</Button>
          : published !== undefined ? <div className={styles.versionCell}><Badge label={`Đã chốt · Bản ${published}`} tone="success"/><Link to={`${root}/${trip.tripId}/schedule?${scheduleQuery}&view=published`}>Xem phiên bản đã chốt</Link></div>
          : <span className={styles.muted}>—</span>}
      </td>
      <td>
        <div className={styles.tripNextTask}>
          {working!==undefined?<Badge label={`${workingVersionLabel(workingStatus??'DRAFT')} · Bản ${working}`} tone="warning"/>:<span>—</span>}
        </div>
      </td>
      <td>{trip.updatedAt ? new Date(trip.updatedAt).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '—'}</td>
      <td><div className={styles.tableActions}>
        <ButtonLink tone="secondary" size="compact" to={`${root}/${trip.tripId}/schedule?${scheduleQuery}`}>{canContinueDraft?'Tiếp tục bản nháp':'Xem lịch trình'}</ButtonLink>
        {versions.published && can('CRUISE_CREATE') && <ButtonLink tone="text" size="compact" to={routes.cruiseManagement.cruises.new({sourceVersionId:versions.published.versionId})}>Tạo chuyến khởi hành</ButtonLink>}
      </div></td>
    </tr>
  )
}
