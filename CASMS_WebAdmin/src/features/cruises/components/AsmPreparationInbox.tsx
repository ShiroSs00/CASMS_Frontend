import { useCallback, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { usePageActivation } from '@/shared/lib/usePageActivation'
import { apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { journeyTime } from '@/shared/lib/journey-time'
import { Badge, Button, ButtonLink, DataTable, Empty, Field, Loading, Notice, PageHeader, Panel, Tabs } from '@/shared/ui'
import { cruiseApi } from '../api/cruise-api'
import { cruiseStatusLabels } from '../model/cruise-view'
import type { CruiseWorkTask } from './CruiseWorkHandoff'
import { CruiseFrame } from './CruiseUI'
import styles from '../staffing/Staffing.module.css'
import asmStyles from './AsmCruiseWorkspace.module.css'

const PAGE_SIZE = 10

const statuses: Record<CruiseWorkTask['status'], string> = {
  PENDING: 'Chờ tiếp nhận',
  IN_PROGRESS: 'Đang chuẩn bị',
  COMPLETED: 'Đã bàn giao',
  RETURNED: 'Cần bổ sung',
}

const statusTones: Record<CruiseWorkTask['status'], 'neutral' | 'warning' | 'success'> = {
  PENDING: 'neutral',
  IN_PROGRESS: 'warning',
  COMPLETED: 'success',
  RETURNED: 'warning',
}

function staffInitials(name: string): string {
  const parts = name.replace(/[_.-]+/g, ' ').trim().split(/\s+/).filter(Boolean)
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
  return name.slice(0, 2).toUpperCase()
}

function actionLabel(status: CruiseWorkTask['status']): string {
  switch (status) {
    case 'PENDING':
      return 'Tiếp nhận & chuẩn bị'
    case 'RETURNED':
      return 'Bổ sung ngay'
    case 'IN_PROGRESS':
      return 'Tiếp tục chuẩn bị'
    case 'COMPLETED':
      return 'Xem chi tiết'
  }
}

export function AsmPreparationInbox() {
  const access = useSessionAccess()
  const [params, setParams] = useSearchParams()
  const canReadCruises = access.has('CRUISE_READ')

  const mode = params.get('mode') === 'cruises' && canReadCruises ? 'cruises' : 'inbox'
  const search = params.get('q') ?? ''
  const rawStatus = params.get('status') ?? 'ALL'
  const statusFilter: 'ALL' | CruiseWorkTask['status'] =
    rawStatus === 'PENDING' || rawStatus === 'IN_PROGRESS' || rawStatus === 'RETURNED' || rawStatus === 'COMPLETED'
      ? rawStatus
      : 'ALL'
  const departureDate = params.get('departureDate') ?? ''
  const parsedPage = Number(params.get('page') ?? '1')
  const page = Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1

  const inboxQuery = useReadQuery(
    `cruise-work-inbox:${access.userId}`,
    useCallback(signal => apiRequest<CruiseWorkTask[]>('/cruise-work/inbox', { signal }), []),
  )

  const cruisesQuery = useReadQuery(
    `asm-configurable-cruises:${access.userId}:${mode}:${page}:${search}:${departureDate}`,
    useCallback(
      signal => {
        if (mode !== 'cruises' || !canReadCruises) return Promise.resolve(null)
        return cruiseApi.list(
          {
            search: search.trim(),
            status: '',
            cruiseType: '',
            departureDate,
            shipId: '',
            page,
            pageSize: PAGE_SIZE,
          },
          signal,
        )
      },
      [mode, canReadCruises, page, search, departureDate],
    ),
  )

  const [searchInput, setSearchInput] = useState(search)

  const updateParams = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) {
      if (!v) next.delete(k)
      else next.set(k, v)
    }
    setParams(next, { preventScrollReset: true })
  }

  const retryInbox = inboxQuery.retry
  const retryCruises = cruisesQuery.retry
  const refreshAll = useCallback(() => {
    retryInbox()
    if (mode === 'cruises') retryCruises()
  }, [retryInbox, mode, retryCruises])

  usePageActivation(refreshAll)

  // Deduplicate by cruiseId for ASM so the same cruise never appears multiple times.
  const deduplicatedTasks = useMemo(() => {
    const map = new Map<string, CruiseWorkTask>()
    for (const task of inboxQuery.data ?? []) {
      const existing = map.get(task.cruiseId)
      if (!existing || (task.group === 'ASM' && existing.group !== 'ASM')) {
        map.set(task.cruiseId, task)
      }
    }
    const priority = (s: CruiseWorkTask['status']) =>
      s === 'RETURNED' ? 0 : s === 'PENDING' ? 1 : s === 'IN_PROGRESS' ? 2 : 3
    return [...map.values()].sort((a, b) => {
      const diff = priority(a.status) - priority(b.status)
      if (diff !== 0) return diff
      return (Date.parse(b.departureAt ?? '') || 0) - (Date.parse(a.departureAt ?? '') || 0)
        || b.cruiseCode.localeCompare(a.cruiseCode, 'vi', { numeric: true })
    })
  }, [inboxQuery.data])

  const taskByCruiseId = useMemo(
    () => new Map(deduplicatedTasks.map(task => [task.cruiseId, task] as const)),
    [deduplicatedTasks],
  )

  const statusCounts = useMemo(
    () => ({
      PENDING: deduplicatedTasks.filter(t => t.status === 'PENDING').length,
      IN_PROGRESS: deduplicatedTasks.filter(t => t.status === 'IN_PROGRESS').length,
      RETURNED: deduplicatedTasks.filter(t => t.status === 'RETURNED').length,
      COMPLETED: deduplicatedTasks.filter(t => t.status === 'COMPLETED').length,
    }),
    [deduplicatedTasks],
  )

  const filteredTasks = useMemo(() => {
    const kw = search.trim().toLocaleLowerCase('vi')
    return deduplicatedTasks.filter(task => {
      if (statusFilter !== 'ALL' && task.status !== statusFilter) return false
      if (departureDate && (!task.departureAt || !task.departureAt.startsWith(departureDate))) return false
      if (!kw) return true
      return [
        task.cruiseCode,
        task.cruiseName,
        task.shipName ?? '',
        task.assignee ?? '',
      ]
        .join(' ')
        .toLocaleLowerCase('vi')
        .includes(kw)
    })
  }, [deduplicatedTasks, statusFilter, departureDate, search])

  const totalInboxPages = Math.max(1, Math.ceil(filteredTasks.length / PAGE_SIZE))
  const safeInboxPage = Math.min(page, totalInboxPages)
  const visibleInboxTasks = filteredTasks.slice((safeInboxPage - 1) * PAGE_SIZE, safeInboxPage * PAGE_SIZE)

  const currentReturnUrl = `/admin/preparation-requests${params.toString() ? `?${params.toString()}` : ''}`
  const hasInboxFilters = Boolean(search.trim() || statusFilter !== 'ALL' || departureDate)
  const hasCruiseFilters = Boolean(search.trim() || departureDate)

  return (
    <CruiseFrame>
      <div className={styles.workspace}>
        <div className={styles.stack}>
          <PageHeader
            title="Chuẩn bị chuyến"
            actions={
              <Button tone="secondary" size="compact" autoWidth onClick={refreshAll}>
                Làm mới
              </Button>
            }
          />

          {canReadCruises && (
            <Tabs
              id="asm-prep-mode"
              label="Chế độ danh sách chuẩn bị chuyến"
              value={mode}
              onChange={next => {
                setSearchInput('')
                updateParams({ mode: next === 'inbox' ? null : next, status: null, q: null, departureDate: null, page: null })
              }}
              items={[
                { key: 'inbox', label: `Yêu cầu chuẩn bị (${deduplicatedTasks.length})` },
                { key: 'cruises', label: 'Chuyến được phép cấu hình' },
              ]}
            />
          )}

          {mode === 'inbox' && (
            <Panel>
              <div className={styles.section}>
                <div className={asmStyles.inboxStatusRow} role="tablist" aria-label="Lọc theo trạng thái công việc">
                  <Button
                    size="compact"
                    autoWidth
                    tone={statusFilter === 'ALL' ? 'primary' : 'secondary'}
                    onClick={() => updateParams({ status: null, page: null })}
                  >
                    Tất cả ({deduplicatedTasks.length})
                  </Button>
                  <Button
                    size="compact"
                    autoWidth
                    tone={statusFilter === 'PENDING' ? 'primary' : 'secondary'}
                    onClick={() => updateParams({ status: 'PENDING', page: null })}
                  >
                    {statuses.PENDING} ({statusCounts.PENDING})
                  </Button>
                  <Button
                    size="compact"
                    autoWidth
                    tone={statusFilter === 'IN_PROGRESS' ? 'primary' : 'secondary'}
                    onClick={() => updateParams({ status: 'IN_PROGRESS', page: null })}
                  >
                    {statuses.IN_PROGRESS} ({statusCounts.IN_PROGRESS})
                  </Button>
                  <Button
                    size="compact"
                    autoWidth
                    tone={statusFilter === 'RETURNED' ? 'primary' : 'secondary'}
                    onClick={() => updateParams({ status: 'RETURNED', page: null })}
                  >
                    {statuses.RETURNED} ({statusCounts.RETURNED})
                  </Button>
                  <Button
                    size="compact"
                    autoWidth
                    tone={statusFilter === 'COMPLETED' ? 'primary' : 'secondary'}
                    onClick={() => updateParams({ status: 'COMPLETED', page: null })}
                  >
                    {statuses.COMPLETED} ({statusCounts.COMPLETED})
                  </Button>
                </div>

                <form
                  className={asmStyles.inboxToolbar}
                  onSubmit={e => {
                    e.preventDefault()
                    updateParams({ q: searchInput.trim() || null, page: null })
                  }}
                >
                  <Field htmlFor="asm-inbox-search" label="Tìm chuyến">
                    <input
                      id="asm-inbox-search"
                      type="search"
                      placeholder="Tên chuyến, mã chuyến hoặc tàu…"
                      value={searchInput}
                      onChange={e => {
                        setSearchInput(e.target.value)
                        updateParams({ q: e.target.value.trim() || null, page: null })
                      }}
                    />
                  </Field>
                  <Field htmlFor="asm-inbox-date" label="Ngày khởi hành">
                    <input
                      id="asm-inbox-date"
                      type="date"
                      value={departureDate}
                      onChange={e => updateParams({ departureDate: e.target.value || null, page: null })}
                    />
                  </Field>
                  {hasInboxFilters && (
                    <Button
                      tone="secondary"
                      size="compact"
                      autoWidth
                      onClick={() => {
                        setSearchInput('')
                        updateParams({ q: null, status: null, departureDate: null, page: null })
                      }}
                    >
                      Xóa bộ lọc
                    </Button>
                  )}
                </form>

                {inboxQuery.loading && !inboxQuery.data && <Loading label="Đang tải danh sách yêu cầu chuẩn bị…" />}
                {inboxQuery.error && (
                  <Notice tone="error" title="Chưa tải được danh sách yêu cầu chuẩn bị">
                    <p>{inboxQuery.error.message}</p>
                    <Button tone="secondary" size="compact" autoWidth onClick={inboxQuery.retry}>
                      Tải lại
                    </Button>
                  </Notice>
                )}

                {inboxQuery.data && deduplicatedTasks.length === 0 && (
                  <Empty title="Chưa có yêu cầu chuẩn bị chuyến nào">
                    {canReadCruises && (
                      <Button
                        tone="secondary"
                        size="compact"
                        autoWidth
                        onClick={() => updateParams({ mode: 'cruises', page: null })}
                      >
                        Xem danh sách chuyến được phép cấu hình
                      </Button>
                    )}
                  </Empty>
                )}

                {inboxQuery.data && deduplicatedTasks.length > 0 && visibleInboxTasks.length === 0 && (
                  <Empty title="Không có yêu cầu phù hợp bộ lọc">
                    <Button
                      tone="secondary"
                      size="compact"
                      autoWidth
                      onClick={() => {
                        setSearchInput('')
                        updateParams({ q: null, status: null, departureDate: null, page: null })
                      }}
                    >
                      Xóa bộ lọc
                    </Button>
                  </Empty>
                )}

                {inboxQuery.data && visibleInboxTasks.length > 0 && (
                  <>
                    <DataTable
                      label="Danh sách công việc chuẩn bị chuyến"
                      headers={['Chuyến khởi hành', 'Tàu', 'Ngày khởi hành', 'Người phụ trách', 'Trạng thái công việc', 'Thao tác']}
                    >
                      {visibleInboxTasks.map(task => {
                        const detailUrl = `/admin/cruises/${encodeURIComponent(task.cruiseId)}?work=program&returnTo=${encodeURIComponent(currentReturnUrl)}`
                        return (
                          <tr key={`${task.cruiseId}:${task.revision}`}>
                            <th scope="row">
                              <Link className={asmStyles.tableTitleLink} to={detailUrl}>
                                {task.cruiseName}
                              </Link>
                              <span className={asmStyles.tableSubCode}>{task.cruiseCode}</span>
                            </th>
                            <td>{task.shipName ?? 'Chưa phân công tàu'}</td>
                            <td>
                              {task.departureAt ? (
                                <>
                                  {journeyTime(task.departureAt)}
                                  {task.returnAt && (
                                    <span className={asmStyles.tableSubCode}>→ {journeyTime(task.returnAt)}</span>
                                  )}
                                </>
                              ) : (
                                'Chưa có lịch'
                              )}
                            </td>
                            <td>
                              {task.assignee ? (
                                <span className={asmStyles.avatarRow}>
                                  <span className={asmStyles.avatarBadge} aria-hidden="true">
                                    {staffInitials(task.assignee)}
                                  </span>
                                  <span>{task.assignee}</span>
                                </span>
                              ) : (
                                <span className={asmStyles.tableSubCode}>Chưa tiếp nhận</span>
                              )}
                            </td>
                            <td>
                              <Badge label={statuses[task.status]} tone={statusTones[task.status]} />
                            </td>
                            <td>
                              <ButtonLink
                                to={detailUrl}
                                tone={task.status === 'PENDING' || task.status === 'RETURNED' ? 'primary' : 'secondary'}
                                size="compact"
                                autoWidth
                              >
                                {actionLabel(task.status)}
                              </ButtonLink>
                            </td>
                          </tr>
                        )
                      })}
                    </DataTable>

                    <div className={asmStyles.paginationBar}>
                      <span>
                        Hiển thị {(safeInboxPage - 1) * PAGE_SIZE + 1}–{(safeInboxPage - 1) * PAGE_SIZE + visibleInboxTasks.length} / {filteredTasks.length} chuyến
                      </span>
                      {totalInboxPages > 1 && (
                        <div className={asmStyles.actionsRow}>
                          <Button
                            tone="secondary"
                            size="compact"
                            autoWidth
                            disabled={safeInboxPage <= 1}
                            onClick={() => updateParams({ page: safeInboxPage - 1 <= 1 ? null : String(safeInboxPage - 1) })}
                          >
                            Trang trước
                          </Button>
                          <span>Trang {safeInboxPage}/{totalInboxPages}</span>
                          <Button
                            tone="secondary"
                            size="compact"
                            autoWidth
                            disabled={safeInboxPage >= totalInboxPages}
                            onClick={() => updateParams({ page: String(safeInboxPage + 1) })}
                          >
                            Trang sau
                          </Button>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            </Panel>
          )}

          {mode === 'cruises' && canReadCruises && (
            <Panel>
              <div className={styles.section}>
                <form
                  className={asmStyles.inboxToolbar}
                  onSubmit={e => {
                    e.preventDefault()
                    updateParams({ q: searchInput.trim() || null, page: null })
                  }}
                >
                  <Field htmlFor="asm-cruises-search" label="Tìm chuyến">
                    <input
                      id="asm-cruises-search"
                      type="search"
                      placeholder="Tên hoặc mã chuyến…"
                      value={searchInput}
                      onChange={e => setSearchInput(e.target.value)}
                    />
                  </Field>
                  <Field htmlFor="asm-cruises-date" label="Ngày khởi hành">
                    <input
                      id="asm-cruises-date"
                      type="date"
                      value={departureDate}
                      onChange={e => updateParams({ departureDate: e.target.value || null, page: null })}
                    />
                  </Field>
                  <Button type="submit" tone="secondary" size="compact" autoWidth>
                    Tìm kiếm
                  </Button>
                  {hasCruiseFilters && (
                    <Button
                      tone="text"
                      size="compact"
                      autoWidth
                      onClick={() => {
                        setSearchInput('')
                        updateParams({ q: null, departureDate: null, page: null })
                      }}
                    >
                      Xóa bộ lọc
                    </Button>
                  )}
                </form>

                {cruisesQuery.loading && !cruisesQuery.data && <Loading label="Đang tải danh sách chuyến…" />}
                {cruisesQuery.error && (
                  <Notice tone="error" title="Chưa tải được danh sách chuyến">
                    <p>{cruisesQuery.error.message}</p>
                    <Button tone="secondary" size="compact" autoWidth onClick={cruisesQuery.retry}>
                      Tải lại
                    </Button>
                  </Notice>
                )}

                {cruisesQuery.data && cruisesQuery.data.items.length === 0 && (
                  <Empty title="Không có chuyến phù hợp" />
                )}

                {cruisesQuery.data && cruisesQuery.data.items.length > 0 && (
                  <>
                    <DataTable
                      label="Danh sách chuyến được phép cấu hình"
                      headers={['Chuyến khởi hành', 'Tàu', 'Ngày khởi hành', 'Trạng thái chuyến', 'Công việc ASM', 'Thao tác']}
                    >
                      {cruisesQuery.data.items.map(item => {
                        const cruise = item.cruise
                        const linkedTask = taskByCruiseId.get(cruise.cruiseId)
                        const detailUrl = linkedTask
                          ? `/admin/cruises/${encodeURIComponent(cruise.cruiseId)}?work=program&returnTo=${encodeURIComponent(currentReturnUrl)}`
                          : `/admin/cruises/${encodeURIComponent(cruise.cruiseId)}?returnTo=${encodeURIComponent(currentReturnUrl)}`
                        return (
                          <tr key={cruise.cruiseId}>
                            <th scope="row">
                              <Link className={asmStyles.tableTitleLink} to={detailUrl}>
                                {cruise.cruiseName}
                              </Link>
                              <span className={asmStyles.tableSubCode}>{cruise.cruiseCode}</span>
                            </th>
                            <td>{item.ship?.shipName ?? 'Chưa gán tàu'}</td>
                            <td>
                              {journeyTime(cruise.departureDatetime)}
                              <span className={asmStyles.tableSubCode}>→ {journeyTime(cruise.returnDatetime)}</span>
                            </td>
                            <td>
                              <Badge label={cruiseStatusLabels[cruise.status]} tone="info" />
                            </td>
                            <td>
                              {linkedTask ? (
                                <Badge label={statuses[linkedTask.status]} tone={statusTones[linkedTask.status]} />
                              ) : (
                                <span className={asmStyles.tableSubCode}>Chưa có bàn giao</span>
                              )}
                            </td>
                            <td>
                              <ButtonLink to={detailUrl} tone="secondary" size="compact" autoWidth>
                                Mở không gian chuẩn bị
                              </ButtonLink>
                            </td>
                          </tr>
                        )
                      })}
                    </DataTable>

                    <div className={asmStyles.paginationBar}>
                      <span>
                        Hiển thị {(cruisesQuery.data.page - 1) * cruisesQuery.data.pageSize + 1}–{Math.min(cruisesQuery.data.page * cruisesQuery.data.pageSize, cruisesQuery.data.total)} / {cruisesQuery.data.total} chuyến
                      </span>
                      {cruisesQuery.data.pageCount > 1 && (
                        <div className={asmStyles.actionsRow}>
                          <Button
                            tone="secondary"
                            size="compact"
                            autoWidth
                            disabled={cruisesQuery.data.page <= 1}
                            onClick={() => updateParams({ page: cruisesQuery.data!.page - 1 <= 1 ? null : String(cruisesQuery.data!.page - 1) })}
                          >
                            Trang trước
                          </Button>
                          <span>Trang {cruisesQuery.data.page}/{cruisesQuery.data.pageCount}</span>
                          <Button
                            tone="secondary"
                            size="compact"
                            autoWidth
                            disabled={cruisesQuery.data.page >= cruisesQuery.data.pageCount}
                            onClick={() => updateParams({ page: String(cruisesQuery.data!.page + 1) })}
                          >
                            Trang sau
                          </Button>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            </Panel>
          )}
        </div>
      </div>
    </CruiseFrame>
  )
}
