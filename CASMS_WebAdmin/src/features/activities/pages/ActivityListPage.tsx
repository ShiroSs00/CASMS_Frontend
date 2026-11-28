import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'

import { useReadQuery } from '@/shared/api'
import { Badge, Button, ButtonLink, CollectionSummary, DataTable, Empty, Field, ListFilters, Loading, Modal, Notice, PageHeader, Panel, Tabs } from '@/shared/ui'
import { useSessionAccess } from '@/shared/auth'
import { activityApi } from '../api/activity-api'
import { ActivityFrame, ActivityState } from '../components/ActivityUI'
import { activityTime, activityStatusLabels } from '../model/activity'
import styles from '../components/Activities.module.css'
import { AssignedActivityWorkspace } from '../components/AssignedActivityWorkspace'

export function ActivityListPage() {
  const access = useSessionAccess()
  return access.roles.includes('ONBOARD_STAFF') ? <AssignedActivityWorkspace /> : <ManagedActivityList />
}
function ManagedActivityList() {
  const access = useSessionAccess()
  const navigate = useNavigate()
  const query = useReadQuery('activities', activityApi.list)
  const cruises = useReadQuery('activity-cruises', activityApi.cruises)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [cruiseFilter, setCruiseFilter] = useState('')
  const catalog = useReadQuery(`activity-catalog:${access.userId}`, activityApi.catalog)
  const [params, setParams] = useSearchParams()
  const view = params.get('view') === 'schedule' ? 'schedule' : 'catalog'
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerSearch, setPickerSearch] = useState('')
  function changeView(next: 'catalog' | 'schedule') {
    const query = new URLSearchParams(params)
    query.set('view', next)
    setSearch('')
    setParams(query, { preventScrollReset: true })
  }

  const cruiseMap = useMemo(() => {
    const map = new Map<string, { code: string; name: string; departure: string }>()
    for (const item of cruises.data ?? []) {
      map.set(item.cruiseId, {
        code: item.cruiseCode,
        name: item.cruiseName,
        departure: item.departureDatetime,
      })
    }
    return map
  }, [cruises.data])

  const normalizedSearch = search.trim().toLocaleLowerCase('vi')
  const catalogItems = [...(catalog.data?.filter(item =>
    `${item.code} ${item.name}`.toLocaleLowerCase('vi').includes(normalizedSearch),
  ) ?? [])].sort((a, b) => b.code.localeCompare(a.code, 'vi', { numeric: true }))

  const items = [...(query.data?.filter(item => {
    if (status && item.status !== status) return false
    if (cruiseFilter && item.cruiseId !== cruiseFilter) return false
    const cruiseInfo = item.cruiseId ? cruiseMap.get(item.cruiseId) : undefined
    const hay = `${item.code} ${item.name} ${cruiseInfo?.code ?? ''} ${cruiseInfo?.name ?? ''}`.toLocaleLowerCase('vi')
    return hay.includes(normalizedSearch)
  }) ?? [])].sort((a, b) => (Date.parse(b.startTime ?? '') || 0) - (Date.parse(a.startTime ?? '') || 0))

  const pickerCruises = useMemo(() => {
    const q = pickerSearch.trim().toLocaleLowerCase('vi')
    return (cruises.data ?? []).filter(item => {
      if (!q) return true
      return `${item.cruiseCode} ${item.cruiseName}`.toLocaleLowerCase('vi').includes(q)
    })
  }, [cruises.data, pickerSearch])

  const canCreate = access.canDo('ACTIVITY_CREATE')

  return (
    <ActivityFrame>
      <PageHeader
        breadcrumb="QUẢN LÝ HOẠT ĐỘNG VÀ DỊCH VỤ"
        title="Hoạt động trên tàu"
        actions={
          <>
            <ButtonLink tone="secondary" to="/admin/activity-registrations">
              Đăng ký & điểm danh
            </ButtonLink>
            {canCreate && (
              view === 'catalog' ? (
                <ButtonLink to="/admin/activities/new">
                  Tạo hoạt động mẫu
                </ButtonLink>
              ) : (
                <Button
                  autoWidth
                  onClick={() => {
                    setPickerSearch('')
                    setPickerOpen(true)
                  }}
                >
                  Xếp lịch cho chuyến
                </Button>
              )
            )}
          </>
        }
      />

      <Tabs id="activities" label="Chế độ xem hoạt động" value={view} onChange={changeView}
        items={[
          { key: 'catalog', label: 'Danh mục hoạt động' },
          { key: 'schedule', label: 'Hoạt động theo chuyến' },
        ]} />
      <section id={`activities-panel-${view}`} role="tabpanel" aria-labelledby={`activities-tab-${view}`} tabIndex={0}
        className={styles.listResults}
      >
        {view === 'catalog' ? (
          <>
            <Panel title="Danh sách hoạt động mẫu">
              <ListFilters
                label="Tìm trong kho hoạt động mẫu"
                actions={
                  search ? (
                    <Button tone="secondary" onClick={() => setSearch('')}>
                      Xóa lọc
                    </Button>
                  ) : undefined
                }
              >
                <Field htmlFor="activity-catalog-search" label="Tên hoặc mã hoạt động">
                  <input
                    id="activity-catalog-search"
                    type="search"
                    placeholder="VD: Yoga, Lớp nấu ăn, Biểu diễn nhạc..."
                    value={search}
                    onChange={event => setSearch(event.target.value)}
                  />
                </Field>
              </ListFilters>
              <ActivityState {...catalog} />
              {catalog.data && !catalogItems.length && (
                <Empty title={search ? 'Không có hoạt động mẫu khớp tìm kiếm' : 'Chưa có hoạt động nào trong kho mẫu'}>
                  <p>
                    {search
                      ? 'Thử tìm bằng tên hoặc mã khác.'
                      : access.canDo('ACTIVITY_CREATE')
                        ? 'Tạo hoạt động mẫu trước để có thể chọn nhanh khi xếp lịch chương trình cho từng chuyến khởi hành.'
                        : 'Chưa có hoạt động mẫu nào được thiết lập cho chuyến của bạn.'}
                  </p>
                </Empty>
              )}
              {catalogItems.length > 0 && (
                <DataTable label="Kho hoạt động mẫu" headers={['Hoạt động mẫu', 'Sức chứa mặc định', 'Giá tham chiếu', 'Thao tác']}>
                  {catalogItems.map(item => (
                    <tr key={item.id}>
                      <td>
                        <span className={styles.recordName}>{item.name}</span>
                        <span className={styles.recordCode}>{item.code}</span>
                      </td>
                      <td>{item.capacity ?? 'Chưa cấu hình'}</td>
                      <td>{item.price == null ? 'Chưa cấu hình' : `${item.price.toLocaleString('vi-VN')} ${item.currencyCode ?? ''}`}</td>
                      <td>
                        <ButtonLink tone="secondary" size="compact" autoWidth to={`/admin/activities/${item.id}`}>Chi tiết</ButtonLink>
                      </td>
                    </tr>
                  ))}
                </DataTable>
              )}
            </Panel>
          </>
        ) : (
          <>
            <CollectionSummary
              count={query.loading || query.error ? null : query.data?.length ?? null}
              visible={items.length}
              filtered={Boolean(search || status || cruiseFilter)}
              label="Buổi hoạt động theo chuyến"
            />
            <Panel title="Tìm kiếm & bộ lọc">
              <ListFilters
                label="Bộ lọc hoạt động theo chuyến"
                actions={
                  <Button
                    tone="secondary"
                    disabled={!search && !status && !cruiseFilter}
                    onClick={() => {
                      setSearch('')
                      setStatus('')
                      setCruiseFilter('')
                    }}
                  >
                    Xóa bộ lọc
                  </Button>
                }
              >
                <Field htmlFor="activity-search" label="Tên hoạt động hoặc mã chuyến">
                  <input
                    id="activity-search"
                    type="search"
                    placeholder="Tìm hoạt động hoặc mã chuyến (CR-...)…"
                    value={search}
                    onChange={event => setSearch(event.target.value)}
                  />
                </Field>
                <Field htmlFor="activity-cruise-filter" label="Chuyến khởi hành">
                  <select
                    id="activity-cruise-filter"
                    value={cruiseFilter}
                    onChange={event => setCruiseFilter(event.target.value)}
                  >
                    <option value="">Tất cả các chuyến</option>
                    {(cruises.data ?? []).map(item => (
                      <option key={item.cruiseId} value={item.cruiseId}>
                        {item.cruiseCode} · {item.cruiseName}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field htmlFor="activity-status" label="Trạng thái">
                  <select id="activity-status" value={status} onChange={event => setStatus(event.target.value)}>
                    <option value="">Tất cả</option>
                    {Object.entries(activityStatusLabels).map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                </Field>
              </ListFilters>
            </Panel>

            <Panel title="Danh sách lịch hoạt động theo chuyến">
              <ActivityState {...query} />
              {query.data && !items.length && (
                <Empty title={query.data.length ? 'Không có hoạt động khớp bộ lọc' : 'Chưa có buổi hoạt động nào được xếp lịch theo chuyến'}>
                  {!query.data.length && canCreate && (
                    <Button
                      size="compact"
                      autoWidth
                      onClick={() => {
                        setPickerSearch('')
                        setPickerOpen(true)
                      }}
                    >
                      Xếp lịch cho chuyến
                    </Button>
                  )}
                </Empty>
              )}
              {query.data && items.length > 0 && (
                <DataTable
                  label="Lịch hoạt động theo chuyến"
                  headers={['Hoạt động', 'Chuyến khởi hành', 'Thời gian', 'Địa điểm', 'Sức chứa', 'Trạng thái', 'Thao tác']}
                >
                  {items.map(item => {
                    const cruiseInfo = item.cruiseId ? cruiseMap.get(item.cruiseId) : undefined
                    return (
                      <tr key={item.id}>
                        <td>
                          <span className={styles.recordName}>{item.name}</span>
                          <span className={styles.recordCode}>{item.code}</span>
                        </td>
                        <td>
                          {cruiseInfo ? (
                            <>
                              <span className={styles.recordName}>{cruiseInfo.code}</span>
                              <span className={styles.recordCode}>{cruiseInfo.name}</span>
                            </>
                          ) : (
                            <span className={styles.recordCode}>Chưa gắn chuyến</span>
                          )}
                        </td>
                        <td>
                          {activityTime(item.startTime)}
                          <span className={styles.recordCode}>đến {activityTime(item.endTime)}</span>
                        </td>
                        <td>{item.location || 'Chưa xác định'}</td>
                        <td>{item.capacity}</td>
                        <td>
                          <Badge
                            label={activityStatusLabels[item.status] ?? item.status}
                            tone={
                              item.status === 'CANCELLED'
                                ? 'error'
                                : item.status === 'COMPLETED'
                                  ? 'success'
                                  : item.status === 'IN_PROGRESS'
                                    ? 'info'
                                    : 'neutral'
                            }
                          />
                        </td>
                        <td>
                          <div className={styles.rowActions}>
                            <ButtonLink tone="secondary" size="compact" autoWidth to={`/admin/activities/${item.id}`}>Chi tiết</ButtonLink>
                            {item.cruiseId && (
                              <ButtonLink
                                tone="secondary"
                                size="compact"
                                to={`/admin/cruises/${encodeURIComponent(item.cruiseId)}?work=program&programKind=activities`}
                              >
                                Chương trình
                              </ButtonLink>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </DataTable>
              )}
            </Panel>
          </>
        )}
      </section>

      {pickerOpen && (
        <Modal
          title="Chọn chuyến khởi hành để xếp lịch hoạt động"
          description="Chọn chuyến cần cấu hình để mở thẳng mục Hoạt động trên tàu trong Chương trình của chuyến."
          protectChanges={false}
          onClose={() => setPickerOpen(false)}
          footer={<Button tone="secondary" onClick={() => setPickerOpen(false)}>Đóng</Button>}
        >
          <div className={styles.cruisePicker}>
            <Field htmlFor="activity-cruise-picker-search" label="Tìm chuyến khởi hành">
              <input
                id="activity-cruise-picker-search"
                type="search"
                placeholder="Nhập mã chuyến (CR-...) hoặc tên chuyến…"
                value={pickerSearch}
                onChange={event => setPickerSearch(event.target.value)}
              />
            </Field>
            {cruises.loading && <Loading label="Đang tải danh sách chuyến khởi hành…" />}
            {cruises.error && (
              <Notice tone="error" title="Chưa tải được danh sách chuyến">
                <Button tone="secondary" size="compact" autoWidth onClick={cruises.retry}>Thử lại</Button>
              </Notice>
            )}
            {cruises.data && !pickerCruises.length && (
              <Empty title="Không tìm thấy chuyến phù hợp" />
            )}
            {pickerCruises.length > 0 && (
              <ul className={styles.cruisePickerList}>
                {pickerCruises.map(item => (
                  <li key={item.cruiseId} className={styles.cruisePickerItem}>
                    <div className={styles.cruisePickerMeta}>
                      <strong>{item.cruiseCode} · {item.cruiseName}</strong>
                      <span>Khởi hành: {activityTime(item.departureDatetime)}</span>
                    </div>
                    <Button
                      size="compact"
                      autoWidth
                      onClick={() => {
                        setPickerOpen(false)
                        navigate(`/admin/cruises/${encodeURIComponent(item.cruiseId)}?work=program&programKind=activities&openCreate=1`)
                      }}
                    >
                      Xếp lịch hoạt động →
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Modal>
      )}
    </ActivityFrame>
  )
}
