import { useCallback, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { usePageActivation } from '@/shared/lib/usePageActivation'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { SHIP_TIME_ZONE, zonedInput } from '@/shared/lib/journey-time'
import { routes } from '@/shared/routing'
import { Badge, Button, ButtonLink, DataTable, Empty, Field, Loading, Modal, Notice, PageHeader, Tabs } from '@/shared/ui'
import { cruiseApi } from '../api/cruise-api'
import { readAsmHandoff, respondAsmHandoff, type AsmHandoffIntent } from '../api/asm-v3-api'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { formatOperatingBudget } from '../api/preparation-api'
import { cruiseStatusLabels } from '../model/cruise-view'
import type { CruiseWorkTask } from './CruiseWorkHandoff'
import { CruiseFrame } from './CruiseUI'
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

function formatDateHeading(isoDate: string): string {
  const [y, m, d] = isoDate.split('-')
  return y && m && d ? `${d}/${m}/${y}` : isoDate
}

function formatCompactSchedule(startIso?: string | null, endIso?: string | null): { primary: string; secondary: string | null } {
  if (!startIso || !Number.isFinite(Date.parse(startIso))) {
    return { primary: 'Chưa có lịch', secondary: null }
  }
  const s = zonedInput(startIso, SHIP_TIME_ZONE)
  const sDate = formatDateHeading(s.slice(0, 10))
  const sClock = s.slice(11, 16)
  if (!endIso || !Number.isFinite(Date.parse(endIso))) {
    return { primary: `${sDate} ${sClock}`, secondary: null }
  }
  const e = zonedInput(endIso, SHIP_TIME_ZONE)
  const eDate = formatDateHeading(e.slice(0, 10))
  const eClock = e.slice(11, 16)
  if (sDate === eDate) return { primary: sDate, secondary: `${sClock} – ${eClock}` }
  return { primary: `${sDate} – ${eDate}`, secondary: `${sClock} → ${eClock}` }
}

function taskDateKey(iso?: string | null): string {
  if (!iso || !Number.isFinite(Date.parse(iso))) return ''
  try {
    return zonedInput(iso, SHIP_TIME_ZONE).slice(0, 10)
  } catch {
    return iso.slice(0, 10)
  }
}

export function AsmPreparationInbox() {
  const access = useSessionAccess()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const canReadCruises = access.has('CRUISE_READ')

  const mode = params.get('mode') === 'cruises' && canReadCruises ? 'cruises' : params.get('mode') === 'history' ? 'history' : 'inbox'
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
    `asm-assigned-cruises:${access.userId}:${mode}:${page}:${search}:${departureDate}`,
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

  const [previewTaskKey, setPreviewTaskKey] = useState<string | null>(null)
  const [acceptBusy, setAcceptBusy] = useState(false)
  const [acceptError, setAcceptError] = useState<string | null>(null)
  const acceptLock = useRef(false)

  const updateParams = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) {
      if (!v || v === 'ALL') next.delete(k)
      else next.set(k, v)
    }
    setParams(next, { replace: true, preventScrollReset: true })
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
      if (task.group !== 'ASM') continue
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

  const previewTask = previewTaskKey ? taskByCruiseId.get(previewTaskKey) ?? null : null

  const filteredTasks = useMemo(() => {
    const kw = search.trim().toLocaleLowerCase('vi')
    return deduplicatedTasks.filter(task => {
      if ((task.status === 'COMPLETED') !== (mode === 'history')) return false
      if (statusFilter !== 'ALL' && task.status !== statusFilter) return false
      if (departureDate && taskDateKey(task.departureAt) !== departureDate) return false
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
  }, [deduplicatedTasks, statusFilter, departureDate, search, mode])

  const totalInboxPages = Math.max(1, Math.ceil(filteredTasks.length / PAGE_SIZE))
  const safeInboxPage = Math.min(page, totalInboxPages)
  const visibleInboxTasks = filteredTasks.slice((safeInboxPage - 1) * PAGE_SIZE, safeInboxPage * PAGE_SIZE)

  const currentReturnUrl = `${routes.asm.preparation.list()}${params.toString() ? `?${params.toString()}` : ''}`
  const hasInboxFilters = Boolean(search.trim() || statusFilter !== 'ALL' || departureDate)
  const hasCruiseFilters = Boolean(search.trim() || departureDate)

  function openTaskDrawer(task: CruiseWorkTask) {
    setAcceptError(null)
    setPreviewTaskKey(task.cruiseId)
  }

  const sessionActorId = access.userId?.trim() ?? ''

  async function acceptAndOpen(task: CruiseWorkTask) {
    if (!task.canAccept || task.status !== 'PENDING' || !sessionActorId || inboxQuery.stale || acceptLock.current) return
    acceptLock.current = true
    setAcceptBusy(true)
    setAcceptError(null)
    const intent: AsmHandoffIntent = {
      cruiseId: task.cruiseId,
      action: 'ACCEPT',
      revision: task.revision,
      response: '',
      actorId: sessionActorId,
    }
    try {
      await respondAsmHandoff(intent)
      retryInbox()
      if (mode === 'cruises') retryCruises()
      setPreviewTaskKey(null)
      navigate(routes.asm.preparation.detail(task.cruiseId, { returnTo: currentReturnUrl }), {
        state: { cruiseCode: task.cruiseCode },
      })
    } catch (cause) {
      if (mutationOutcomeUnknown(cause)) {
        const outcome = await readAsmHandoff(intent).catch(() => null)
        if (outcome === 'confirmed') {
          retryInbox()
          if (mode === 'cruises') retryCruises()
          setPreviewTaskKey(null)
          navigate(routes.asm.preparation.detail(task.cruiseId, { returnTo: currentReturnUrl }), {
            state: { cruiseCode: task.cruiseCode },
          })
          return
        }
        setAcceptError('Chưa xác nhận được trạng thái tiếp nhận trên máy chủ. Danh sách đã được làm mới để đối chiếu.')
        retryInbox()
      } else if (cause instanceof ApiError && cause.code === 'HANDOFF_CHANGED') {
        setAcceptError('Trạng thái yêu cầu vừa thay đổi trên máy chủ. Danh sách đã được làm mới, hãy kiểm tra lại trước khi thao tác.')
        retryInbox()
      } else if (cause instanceof ApiError && cause.status === 401) {
        setAcceptError('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại rồi thử tiếp nhận.')
      } else if (cause instanceof ApiError && cause.status === 403) {
        setAcceptError('Tài khoản hiện không có quyền tiếp nhận yêu cầu chuẩn bị cho chuyến này.')
      } else {
        setAcceptError(cause instanceof Error ? cause.message : 'Chưa thể tiếp nhận yêu cầu chuẩn bị.')
      }
    } finally {
      acceptLock.current = false
      setAcceptBusy(false)
    }
  }

  const inboxReady = inboxQuery.data != null && !inboxQuery.error

  return (
    <CruiseFrame>
      <div className={asmStyles.workspace}>
        <PageHeader
          title="Chuẩn bị chuyến"
          actions={
            <Button tone="secondary" size="compact" autoWidth onClick={refreshAll}>
              Làm mới
            </Button>
          }
        />

        {(
          <Tabs
            id="asm-prep-mode"
            label="Chế độ danh sách chuẩn bị chuyến"
            value={mode === 'cruises' ? 'inbox' : mode}
            onChange={next => {
              updateParams({ mode: next === 'inbox' ? null : next, status: null, q: null, departureDate: null, page: null })
            }}
            items={[
              { key: 'inbox', label: 'Công việc cần xử lý' },
              { key: 'history', label: 'Lịch sử bàn giao' },
            ]}
          />
        )}

        {canReadCruises && <div><Button tone="text" autoWidth onClick={() => updateParams({ mode: mode === 'cruises' ? null : 'cruises', page: null, status: null })}>{mode === 'cruises' ? 'Về công việc cần xử lý' : 'Tra cứu chuyến chưa có yêu cầu bàn giao'}</Button>{mode === 'cruises' && <p className={asmStyles.mutedNote}>Danh sách theo quyền đọc. Quyền cấu hình được xác minh khi mở từng chuyến.</p>}</div>}
        {mode !== 'cruises' && (
          <div className={asmStyles.tabPanel}>
            <div className={asmStyles.inboxToolbar} role="search" aria-label="Lọc yêu cầu chuẩn bị">
              <div className={asmStyles.toolbarSearch}>
                <Field htmlFor="asm-inbox-search" label="Tìm chuyến">
                  <input
                    id="asm-inbox-search"
                    type="search"
                    placeholder="Tên chuyến, mã chuyến, tàu hoặc phụ trách…"
                    value={search}
                    onChange={e => updateParams({ q: e.target.value, page: null })}
                  />
                </Field>
              </div>
              <div className={asmStyles.toolbarSelect}>
                <Field htmlFor="asm-inbox-status" label="Trạng thái">
                  <select
                    id="asm-inbox-status"
                    value={statusFilter}
                    onChange={e => updateParams({ status: e.target.value, page: null })}
                  >
                    <option value="ALL">Tất cả trạng thái</option>
                    <option value="PENDING">{statuses.PENDING}</option>
                    <option value="IN_PROGRESS">{statuses.IN_PROGRESS}</option>
                    <option value="RETURNED">{statuses.RETURNED}</option>

                  </select>
                </Field>
              </div>
              <div className={asmStyles.toolbarDate}>
                <Field htmlFor="asm-inbox-date" label="Ngày khởi hành">
                  <input
                    id="asm-inbox-date"
                    type="date"
                    value={departureDate}
                    onChange={e => updateParams({ departureDate: e.target.value || null, page: null })}
                  />
                </Field>
              </div>
              {hasInboxFilters && (
                <div className={asmStyles.toolbarActions}>
                  <Button
                    tone="secondary"
                    size="compact"
                    autoWidth
                    onClick={() => updateParams({ q: null, status: null, departureDate: null, page: null })}
                  >
                    Xóa lọc
                  </Button>
                </div>
              )}
            </div>

            {inboxQuery.loading && !inboxQuery.data && <Loading label="Đang tải danh sách yêu cầu chuẩn bị…" />}
            {inboxQuery.error && (
              <Notice tone="error" title="Chưa tải được danh sách yêu cầu chuẩn bị">
                <p>{inboxQuery.error.message}</p>
                <Button tone="secondary" size="compact" autoWidth onClick={inboxQuery.retry}>
                  Tải lại
                </Button>
              </Notice>
            )}

            {inboxReady && deduplicatedTasks.length === 0 && (
              <Empty title="Chưa có yêu cầu chuẩn bị chuyến nào">
                {canReadCruises && (
                  <Button
                    tone="secondary"
                    size="compact"
                    autoWidth
                    onClick={() => updateParams({ mode: 'cruises', page: null })}
                  >
                    Tra cứu chuyến chưa có yêu cầu
                  </Button>
                )}
              </Empty>
            )}

            {inboxReady && deduplicatedTasks.length > 0 && visibleInboxTasks.length === 0 && (
              <Empty title="Không có yêu cầu phù hợp bộ lọc">
                <Button
                  tone="secondary"
                  size="compact"
                  autoWidth
                  onClick={() => updateParams({ q: null, status: null, departureDate: null, page: null })}
                >
                  Xóa lọc
                </Button>
              </Empty>
            )}

            {inboxReady && visibleInboxTasks.length > 0 && (
              <>
                <DataTable
                  label="Danh sách yêu cầu chuẩn bị chuyến"
                  headers={['Chuyến khởi hành', 'Tàu', 'Thời gian (UTC+7)', 'Phụ trách', 'Trạng thái', 'Thao tác']}
                >
                  {visibleInboxTasks.map(task => {
                    const detailUrl = routes.asm.preparation.detail(task.cruiseId, { returnTo: currentReturnUrl })
                    const schedule = formatCompactSchedule(task.departureAt, task.returnAt)
                    const needsAcceptFirst = task.status === 'PENDING' && task.canAccept
                    return (
                      <tr key={`${task.cruiseId}:${task.revision}`}>
                        <th scope="row">
                          {needsAcceptFirst ? (
                            <button
                              type="button"
                              className={asmStyles.tableTitleLink}
                              onClick={() => openTaskDrawer(task)}
                            >
                              {task.cruiseName}
                            </button>
                          ) : (
                            <Link className={asmStyles.tableTitleLink} to={detailUrl}>
                              {task.cruiseName}
                            </Link>
                          )}
                          <span className={asmStyles.tableSubCode}>{task.cruiseCode}</span>
                        </th>
                        <td>{task.shipName ?? 'Chưa phân công tàu'}</td>
                        <td>
                          <span>{schedule.primary}</span>
                          {schedule.secondary && <span className={asmStyles.tableSubCode}>{schedule.secondary}</span>}
                        </td>
                        <td>
                          {task.assignee ? (
                            <span className={asmStyles.avatarRow}>
                              <span className={asmStyles.avatarBadge} aria-hidden="true">
                                {staffInitials(task.assignee)}
                              </span>
                              <span>{task.assignee}</span>
                            </span>
                          ) : task.status === 'IN_PROGRESS' || task.status === 'COMPLETED' || Boolean(task.assigneeId) ? (
                            <span className={asmStyles.tableSubCode}>Đã tiếp nhận</span>
                          ) : (
                            <span className={asmStyles.tableSubCode}>Chưa tiếp nhận</span>
                          )}
                        </td>
                        <td>
                          <Badge label={statuses[task.status]} tone={statusTones[task.status]} />
                        </td>
                        <td>
                          {needsAcceptFirst ? (
                            <Button
                              tone="primary"
                              size="compact"
                              autoWidth
                              onClick={() => openTaskDrawer(task)}
                            >
                              Xem yêu cầu
                            </Button>
                          ) : (
                            <ButtonLink
                              to={detailUrl}
                              tone={task.status === 'RETURNED' ? 'primary' : 'secondary'}
                              size="compact"
                              autoWidth
                            >
                              {task.status === 'RETURNED'
                                ? 'Bổ sung ngay'
                                : task.status === 'IN_PROGRESS'
                                  ? 'Tiếp tục chuẩn bị'
                                  : 'Xem chi tiết'}
                            </ButtonLink>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </DataTable>

                {totalInboxPages > 1 && (
                  <div className={asmStyles.paginationBar}>
                    <span>
                      Trang {safeInboxPage} / {totalInboxPages} · {filteredTasks.length} yêu cầu
                    </span>
                    <div className={asmStyles.actionsRow}>
                      <Button
                        tone="secondary"
                        size="compact"
                        autoWidth
                        disabled={safeInboxPage <= 1}
                        onClick={() => updateParams({ page: safeInboxPage - 1 <= 1 ? null : String(safeInboxPage - 1) })}
                      >
                        Trước
                      </Button>
                      <Button
                        tone="secondary"
                        size="compact"
                        autoWidth
                        disabled={safeInboxPage >= totalInboxPages}
                        onClick={() => updateParams({ page: String(safeInboxPage + 1) })}
                      >
                        Sau
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {mode === 'cruises' && canReadCruises && (
          <div className={asmStyles.tabPanel}>
            <div className={asmStyles.inboxToolbar} role="search" aria-label="Lọc chuyến chưa có yêu cầu">
              <div className={asmStyles.toolbarSearch}>
                <Field htmlFor="asm-cruises-search" label="Tìm chuyến">
                  <input
                    id="asm-cruises-search"
                    type="search"
                    placeholder="Tên hoặc mã chuyến…"
                    value={search}
                    onChange={e => updateParams({ q: e.target.value, page: null })}
                  />
                </Field>
              </div>
              <div className={asmStyles.toolbarDate}>
                <Field htmlFor="asm-cruises-date" label="Ngày khởi hành">
                  <input
                    id="asm-cruises-date"
                    type="date"
                    value={departureDate}
                    onChange={e => updateParams({ departureDate: e.target.value || null, page: null })}
                  />
                </Field>
              </div>
              {hasCruiseFilters && (
                <div className={asmStyles.toolbarActions}>
                  <Button
                    tone="secondary"
                    size="compact"
                    autoWidth
                    onClick={() => updateParams({ q: null, departureDate: null, page: null })}
                  >
                    Xóa lọc
                  </Button>
                </div>
              )}
            </div>

            {cruisesQuery.loading && !cruisesQuery.data && <Loading label="Đang tải danh sách chuyến chưa có yêu cầu…" />}
            {cruisesQuery.error && (
              <Notice tone="error" title="Chưa tải được danh sách chuyến">
                <p>{cruisesQuery.error.message}</p>
                <Button tone="secondary" size="compact" autoWidth onClick={cruisesQuery.retry}>
                  Tải lại
                </Button>
              </Notice>
            )}

            {cruisesQuery.data && cruisesQuery.data.items.length === 0 && (
              <Empty title={hasCruiseFilters ? 'Không có chuyến phù hợp bộ lọc' : 'Chưa có chuyến trong phạm vi đọc'} />
            )}

            {cruisesQuery.data && cruisesQuery.data.items.length > 0 && (
              <>
                <DataTable
                  label="Danh sách chuyến chưa có yêu cầu"
                  headers={['Chuyến khởi hành', 'Tàu', 'Thời gian (UTC+7)', 'Trạng thái chuyến', 'Bàn giao dịch vụ', 'Thao tác']}
                >
                  {cruisesQuery.data.items.filter(item => !taskByCruiseId.has(item.cruise.cruiseId)).map(item => {
                    const cruise = item.cruise
                    const linkedTask = taskByCruiseId.get(cruise.cruiseId)
                    const needsAcceptFirst = Boolean(linkedTask && linkedTask.status === 'PENDING' && linkedTask.canAccept)
                    const canContinuePrep = Boolean(linkedTask && (linkedTask.status === 'IN_PROGRESS' || linkedTask.status === 'RETURNED') && linkedTask.canRespond)
                    const isOperationalPhase = cruise.status === 'IN_PROGRESS' || cruise.status === 'COMPLETED'
                    const detailUrl = routes.asm.preparation.detail(cruise.cruiseId, { returnTo: currentReturnUrl })
                    const opsUrl = routes.asm.programs.detail(cruise.cruiseId)
                    const schedule = formatCompactSchedule(cruise.departureDatetime, cruise.returnDatetime)
                    return (
                      <tr key={cruise.cruiseId}>
                        <th scope="row">
                          {needsAcceptFirst && linkedTask ? (
                            <button
                              type="button"
                              className={asmStyles.tableTitleLink}
                              onClick={() => openTaskDrawer(linkedTask)}
                            >
                              {cruise.cruiseName}
                            </button>
                          ) : (
                            <Link className={asmStyles.tableTitleLink} to={detailUrl}>
                              {cruise.cruiseName}
                            </Link>
                          )}
                          <span className={asmStyles.tableSubCode}>{cruise.cruiseCode}</span>
                        </th>
                        <td>{item.ship?.shipName ?? 'Chưa phân công tàu'}</td>
                        <td>
                          <span>{schedule.primary}</span>
                          {schedule.secondary && <span className={asmStyles.tableSubCode}>{schedule.secondary}</span>}
                        </td>
                        <td>
                          <Badge label={cruiseStatusLabels[cruise.status]} tone={cruise.status === 'IN_PROGRESS' ? 'warning' : cruise.status === 'COMPLETED' ? 'success' : 'info'} />
                        </td>
                        <td>
                          {linkedTask ? (
                            <Badge label={statuses[linkedTask.status]} tone={statusTones[linkedTask.status]} />
                          ) : (
                            <span className={asmStyles.tableSubCode}>Chưa có yêu cầu</span>
                          )}
                        </td>
                        <td>
                          <div className={asmStyles.actionsRow}>
                            {needsAcceptFirst && linkedTask ? (
                              <Button tone="primary" size="compact" autoWidth onClick={() => openTaskDrawer(linkedTask)}>
                                Xem yêu cầu
                              </Button>
                            ) : canContinuePrep ? (
                              <ButtonLink to={detailUrl} tone="primary" size="compact" autoWidth>
                                Tiếp tục chuẩn bị
                              </ButtonLink>
                            ) : isOperationalPhase ? (
                              <>
                                <ButtonLink to={opsUrl} tone="secondary" size="compact" autoWidth>
                                  Xem chương trình
                                </ButtonLink>
                                <ButtonLink to={detailUrl} tone="text" size="compact" autoWidth>
                                  Xem chi tiết
                                </ButtonLink>
                              </>
                            ) : (
                              <ButtonLink to={detailUrl} tone="secondary" size="compact" autoWidth>
                                Xem chi tiết
                              </ButtonLink>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </DataTable>

                {cruisesQuery.data.pageCount > 1 && (
                  <div className={asmStyles.paginationBar}>
                    <span>
                      Trang {cruisesQuery.data.page} / {cruisesQuery.data.pageCount} · {cruisesQuery.data.total} chuyến
                    </span>
                    <div className={asmStyles.actionsRow}>
                      <Button
                        tone="secondary"
                        size="compact"
                        autoWidth
                        disabled={cruisesQuery.data.page <= 1}
                        onClick={() => updateParams({ page: cruisesQuery.data!.page - 1 <= 1 ? null : String(cruisesQuery.data!.page - 1) })}
                      >
                        Trước
                      </Button>
                      <Button
                        tone="secondary"
                        size="compact"
                        autoWidth
                        disabled={cruisesQuery.data.page >= cruisesQuery.data.pageCount}
                        onClick={() => updateParams({ page: String(cruisesQuery.data!.page + 1) })}
                      >
                        Sau
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {previewTask && (
        <Modal
          variant="drawer"
          title="Yêu cầu chuẩn bị chuyến"
          description={`${previewTask.cruiseName} · ${previewTask.cruiseCode}`}
          busy={acceptBusy}
          protectChanges={false}
          onClose={() => {
            if (!acceptBusy) {
              setPreviewTaskKey(null)
              setAcceptError(null)
            }
          }}
          footer={
            <>
              <Button
                tone="secondary"
                disabled={acceptBusy}
                data-overlay-dismiss
                onClick={() => {
                  setPreviewTaskKey(null)
                  setAcceptError(null)
                }}
              >
                Đóng
              </Button>
              {previewTask.canAccept ? (
                <Button busy={acceptBusy} disabled={inboxQuery.stale} onClick={() => void acceptAndOpen(previewTask)}>
                  Tiếp nhận & mở chuẩn bị
                </Button>
              ) : (
                <ButtonLink
                  to={routes.asm.preparation.detail(previewTask.cruiseId, { returnTo: currentReturnUrl })}
                >
                  Mở chi tiết chuyến
                </ButtonLink>
              )}
            </>
          }
        >
          <div className={asmStyles.drawerBody}>
            <div className={asmStyles.actionsRow}>
              <Badge label={statuses[previewTask.status]} tone={statusTones[previewTask.status]} />
              {previewTask.assignee && (
                <span className={asmStyles.avatarRow}>
                  <span className={asmStyles.avatarBadge} aria-hidden="true">{staffInitials(previewTask.assignee)}</span>
                  <span>Phụ trách: <strong>{previewTask.assignee}</strong></span>
                </span>
              )}
            </div>

            <dl className={asmStyles.drawerFacts}>
              <div>
                <dt>Chuyến khởi hành</dt>
                <dd>{previewTask.cruiseName} ({previewTask.cruiseCode})</dd>
              </div>
              <div>
                <dt>Tàu</dt>
                <dd>
                  {previewTask.shipName ?? 'Chưa phân công tàu'}
                  {previewTask.shipCapacity != null ? ` · ${previewTask.shipCapacity} khách` : ''}
                </dd>
              </div>
              <div>
                <dt>Thời gian (UTC+7)</dt>
                <dd>{formatCompactSchedule(previewTask.departureAt, previewTask.returnAt).primary}</dd>
              </div>
              {previewTask.expectedPassengerCount != null && (
                <div>
                  <dt>Khách dự kiến</dt>
                  <dd>{previewTask.expectedPassengerCount} hành khách</dd>
                </div>
              )}
              {previewTask.operatingBudgetVnd && (
                <div>
                  <dt>Ngân sách vận hành</dt>
                  <dd>{formatOperatingBudget(previewTask.operatingBudgetVnd)}</dd>
                </div>
              )}
            </dl>

            <div className={asmStyles.dossierBox}>
              <h3 className={asmStyles.dossierTitle}>Nội dung yêu cầu</h3>
              <p className={asmStyles.briefText}>{previewTask.request || 'Chưa có mô tả bổ sung.'}</p>
            </div>

            {previewTask.response && (
              <div className={asmStyles.dossierBox}>
                <h3 className={asmStyles.dossierTitle}>Phản hồi gần nhất</h3>
                <p className={asmStyles.briefText}>{previewTask.response}</p>
              </div>
            )}

            {acceptError && (
              <Notice tone="error" title="Chưa thể tiếp nhận yêu cầu">
                <p>{acceptError}</p>
              </Notice>
            )}
          </div>
        </Modal>
      )}
    </CruiseFrame>
  )
}
