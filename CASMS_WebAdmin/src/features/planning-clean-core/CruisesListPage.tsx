import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import {
  Badge,
  Button,
  DataTable,
  DateRangeCell,
  Empty,
  EntityIdentity,
  Field,
  ListFilters,
  ListFooter,
  Loading,
  Notice,
  PageHeader,
  Panel,
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { getCleanCoreServerNowMs, registerCleanCoreCleanupHook } from '@/shared/api/clean-core-session'
import {
  CRUISE_STATUS_LABELS,
  SALE_STATE_LABELS,
  formatVnDateTime,
  listCruises,
  type CruiseDetail,
  type CruiseStatus,
  type SaleState,
} from './planning-api'
import {
  cruiseStatusTone,
  formatCruiseEffectiveCapacity,
  getActiveReturnedPlanEvent,
  isReturnedReviewDecision,
  matchesVietnameseSearch,
  returnUrlStorageKey,
} from './planning-integrity'
import styles from './PlanningWorkspace.module.css'

const VALID_STATUS_FILTERS = new Set<string>(['ALL', 'DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'])
const VALID_SALE_FILTERS = new Set<string>([
  'ALL',
  ...Object.keys(SALE_STATE_LABELS).filter(k => k !== 'SOLD_OUT'),
])

function formatCapacityCell(c: CruiseDetail): string {
  return formatCruiseEffectiveCapacity(c)
}

function formatReviewNote(c: CruiseDetail): string {
  if (c.status === 'CANCELLED' || c.status === 'COMPLETED') {
    return '—'
  }
  const ev = c.latestReviewEvent
  if (c.status === 'DRAFT' && isReturnedReviewDecision(ev?.decision) && ev?.reason) {
    return `Trả về: ${ev.reason}`
  }
  if (c.blockers.length > 0) {
    return `${c.blockers.length} điểm cần hoàn thiện`
  }
  return '—'
}

function focusStorageKey(actorMode: 'cm' | 'asm' | 'ops'): string {
  return `casms.ui.cruisesList.lastId.${actorMode}`
}

registerCleanCoreCleanupHook(() => {
  try {
    for (const mode of ['cm', 'asm', 'ops'] as const) {
      window.sessionStorage.removeItem(focusStorageKey(mode))
      window.sessionStorage.removeItem(returnUrlStorageKey(mode))
    }
  } catch {
    // ignore storage errors
  }
})

export function CruisesListPage({
  actorMode,
}: {
  actorMode: 'cm' | 'asm' | 'ops'
}) {
  const navigate = useNavigate()
  const location = useLocation()
  const basePath = actorMode === 'cm' ? '/cm/cruises' : actorMode === 'asm' ? '/asm/cruises' : '/ops/cruises'
  const [cruises, setCruises] = useState<readonly CruiseDetail[]>([])
  const [loadedActor, setLoadedActor] = useState<'cm' | 'asm' | 'ops' | null>(null)
  const [settledKey, setSettledKey] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)
  const [renderNowMs, setRenderNowMs] = useState(() => getCleanCoreServerNowMs())
  const [params, setParams] = useSearchParams()
  const requestSeqRef = useRef(0)
  const requestKey = `${actorMode}|${reloadTick}`
  const loading = settledKey !== requestKey
  const visibleCruises = loadedActor === actorMode ? cruises : []

  const query = params.get('q') ?? ''
  const rawStatus = params.get('status') || 'ALL'
  const statusFilter = VALID_STATUS_FILTERS.has(rawStatus) ? rawStatus : 'ALL'
  const rawSale = params.get('sale') || 'ALL'
  const sale = VALID_SALE_FILTERS.has(rawSale) ? rawSale : 'ALL'
  const parsedPage = Number.parseInt(params.get('page') ?? '0', 10)
  const pageIndex = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 0

  function changeFilters(values: Record<string, string>) {
    const next = new URLSearchParams(params)
    next.delete('page')
    for (const [key, value] of Object.entries(values)) {
      if (!value || value === 'ALL') next.delete(key)
      else next.set(key, value)
    }
    setParams(next, { replace: true })
  }

  function setPageIndex(index: number) {
    const next = new URLSearchParams(params)
    const safe = Math.max(0, index)
    if (safe === 0) next.delete('page')
    else next.set('page', String(safe))
    setParams(next, { replace: true })
  }

  useEffect(() => {
    const seq = ++requestSeqRef.current
    const controller = new AbortController()
    listCruises({ signal: controller.signal })
      .then(items => {
        if (controller.signal.aborted || seq !== requestSeqRef.current) return
        setCruises(items)
        setLoadedActor(actorMode)
        setRenderNowMs(getCleanCoreServerNowMs())
        setError(null)
        setSettledKey(requestKey)
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== requestSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setCruises([])
        setLoadedActor(actorMode)
        setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách chuyến du thuyền.')
        setSettledKey(requestKey)
      })
    return () => controller.abort()
  }, [actorMode, requestKey])

  const filtered = visibleCruises.filter(c => {
    const matchesStatus = (statusFilter === 'ALL' || c.status === statusFilter) && (sale === 'ALL' || c.saleState === (sale as SaleState))
    const matchesQuery = !query.trim() || matchesVietnameseSearch(c.code, query) || matchesVietnameseSearch(c.title, query)
    return matchesStatus && matchesQuery
  })

  const pageCount = Math.max(1, Math.ceil(filtered.length / 20))
  const currentPage = Math.min(pageIndex, pageCount - 1)
  const start = currentPage * 20
  const pageRows = filtered.slice(start, start + 20)

  // Restore focus to previously opened cruise row when navigating Back
  useEffect(() => {
    if (loading || pageRows.length === 0) return
    try {
      const lastId = window.sessionStorage.getItem(focusStorageKey(actorMode))
      if (!lastId) return
      const btns = Array.from(document.querySelectorAll<HTMLButtonElement>(`[data-cruise-open-id="${lastId}"]`))
      const btn = btns.find(el => el.offsetParent !== null) ?? btns[0] ?? null
      if (btn) {
        btn.focus()
        window.sessionStorage.removeItem(focusStorageKey(actorMode))
      }
    } catch {
      // ignore storage errors
    }
  }, [loading, pageRows.length, actorMode])

  function openCruise(cruiseId: string) {
    const returnTo = `${basePath}${location.search}`
    try {
      window.sessionStorage.setItem(focusStorageKey(actorMode), cruiseId)
      window.sessionStorage.setItem(returnUrlStorageKey(actorMode), returnTo)
    } catch {
      // ignore storage errors
    }
    navigate(`${basePath}/${cruiseId}`, { state: { returnTo } })
  }

  const title =
    actorMode === 'cm'
      ? 'Chuyến du thuyền phụ trách'
      : actorMode === 'asm'
        ? 'Chuyến được phân công điều phối'
        : 'Phê duyệt kế hoạch & mở bán'

  const description =
    actorMode === 'cm'
      ? 'Lập kế hoạch hải trình, đội ngũ, giá phòng, dự toán hiệu quả và gửi phê duyệt cho các chuyến do bạn phụ trách.'
      : actorMode === 'asm'
        ? 'Xây dựng chương trình dịch vụ, hoạt động trên tàu/trên bờ và gói dịch vụ cho các chuyến được phân công.'
        : 'Xem hồ sơ kế hoạch chuyến du thuyền, phê duyệt hoặc trả về bản nháp và điều khiển trạng thái mở bán độc lập.'

  const pendingCount = actorMode === 'ops' ? visibleCruises.filter(c => c.status === 'PENDING_APPROVAL').length : 0
  const hasFilters = Boolean(query.trim() || statusFilter !== 'ALL' || sale !== 'ALL')
  const actionLabel = actorMode === 'ops' ? 'Mở hồ sơ' : 'Mở kế hoạch'

  return (
    <div className={styles.stack}>
      <PageHeader
        title={title}
        description={description}
        actions={
          actorMode === 'cm' ? (
            <Button
              type="button"
              tone="primary"
              autoWidth
              onClick={() => navigate('/cm/cruises/new', { state: { returnTo: `${basePath}${location.search}` } })}
            >
              Lập chuyến mới
            </Button>
          ) : undefined
        }
      />

      {error && (
        <Notice tone="error" title="Không thể tải danh sách">
          <div>{error}</div>
          <div style={{ marginTop: 8 }}>
            <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
              Thử lại
            </Button>
          </div>
        </Notice>
      )}

      <Panel title={`Danh sách chuyến du thuyền (${filtered.length})`}>
        <div className={styles.stack}>
          <ListFilters
            label="Lọc danh sách chuyến du thuyền"
            actions={
              <div className={styles.actionRow}>
                {actorMode === 'ops' && (
                  <Button
                    type="button"
                    tone={statusFilter === 'PENDING_APPROVAL' ? 'primary' : 'secondary'}
                    size="compact"
                    autoWidth
                    onClick={() => changeFilters({ status: statusFilter === 'PENDING_APPROVAL' ? 'ALL' : 'PENDING_APPROVAL' })}
                  >
                    Chờ phê duyệt ({pendingCount})
                  </Button>
                )}
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  disabled={!hasFilters}
                  onClick={() => changeFilters({ q: '', status: '', sale: '' })}
                >
                  Đặt lại
                </Button>
              </div>
            }
          >
            <Field htmlFor="cruise-q" label="Mã hoặc tên chuyến">
              <input
                id="cruise-q"
                type="search"
                aria-label="Tìm chuyến du thuyền"
                placeholder="Tìm theo mã hoặc tên chuyến…"
                value={query}
                onChange={e => changeFilters({ q: e.target.value })}
              />
            </Field>
            <Field htmlFor="cruise-status" label="Trạng thái kế hoạch">
              <select
                id="cruise-status"
                aria-label="Lọc theo trạng thái kế hoạch"
                value={statusFilter}
                onChange={e => changeFilters({ status: e.target.value })}
              >
                <option value="ALL">Tất cả</option>
                <option value="DRAFT">Bản nháp</option>
                <option value="PENDING_APPROVAL">Chờ phê duyệt</option>
                <option value="APPROVED">Đã phê duyệt</option>
                <option value="IN_PROGRESS">Đang vận hành</option>
                <option value="COMPLETED">Đã hoàn thành</option>
                <option value="CANCELLED">Đã hủy</option>
              </select>
            </Field>
            <Field htmlFor="cruise-sale" label="Trạng thái bán">
              <select
                id="cruise-sale"
                aria-label="Trạng thái mở bán"
                value={sale}
                onChange={e => changeFilters({ sale: e.target.value })}
              >
                <option value="ALL">Tất cả</option>
                {Object.entries(SALE_STATE_LABELS)
                  .filter(([code]) => code !== 'SOLD_OUT')
                  .map(([code, name]) => (
                    <option key={code} value={code}>{name}</option>
                  ))}
              </select>
            </Field>
          </ListFilters>

          {hasFilters && (
            <div className={styles.metaText} role="status" aria-live="polite">
              Đang lọc:
              {query.trim() ? ` Từ khóa "${query.trim()}"` : ''}
              {statusFilter !== 'ALL' ? ` · Kế hoạch: ${CRUISE_STATUS_LABELS[statusFilter as CruiseStatus]}` : ''}
              {sale !== 'ALL' ? ` · Bán: ${SALE_STATE_LABELS[sale as SaleState]}` : ''}
              {' '}({filtered.length} / {visibleCruises.length} chuyến)
            </div>
          )}

          {error ? null : loading ? (
            <Loading label="Đang tải danh sách chuyến du thuyền…" />
          ) : filtered.length === 0 ? (
            <Empty title={visibleCruises.length ? 'Không có chuyến phù hợp bộ lọc hiện tại' : 'Chưa có chuyến trong phạm vi phụ trách'}>
              {visibleCruises.length > 0 && (
                <p style={{ margin: '8px 0 0' }}>Chọn “Đặt lại” để xem lại toàn bộ danh sách chuyến trong phạm vi của bạn.</p>
              )}
            </Empty>
          ) : (
            <>
              <div className={styles.desktopTableOnly}>
                <DataTable
                  label="Danh sách chuyến du thuyền"
                  headers={['Chuyến du thuyền', 'Khởi hành / Trở về', 'Sức chứa', 'Trạng thái kế hoạch', 'Trạng thái bán', 'Ghi chú rà soát', 'Thao tác']}
                  numericColumns={[2]}
                  compact
                  stickyLastColumn
                >
                  {pageRows.map(c => {
                    const returnedEv = getActiveReturnedPlanEvent(c)
                    const noteText = formatReviewNote(c)
                    const saleOverdue =
                      c.status === 'APPROVED'
                      && c.saleState === 'NOT_YET_OPEN'
                      && Boolean(c.saleOpenAt)
                      && Date.parse(c.saleOpenAt) <= renderNowMs
                    return (
                    <tr key={c.id}>
                      <td style={{ maxWidth: 220 }}>
                        <EntityIdentity name={c.title} code={c.code} />
                      </td>
                      <td>
                        <DateRangeCell from={formatVnDateTime(c.departureAt)} to={formatVnDateTime(c.returnAt)} />
                      </td>
                      <td className={styles.numericCell}>{formatCapacityCell(c)}</td>
                      <td>
                        <div className={styles.actionRow} style={{ gap: 4 }}>
                          <Badge label={CRUISE_STATUS_LABELS[c.status]} tone={cruiseStatusTone(c.status)} />
                          {returnedEv && <Badge label="Cần chỉnh sửa" tone="warning" />}
                        </div>
                      </td>
                      <td>
                        <div className={styles.actionRow} style={{ gap: 4 }}>
                          <Badge label={SALE_STATE_LABELS[c.saleState]} tone={c.saleState === 'OPEN' ? 'success' : 'neutral'} />
                          {saleOverdue && <Badge label="Quá giờ mở bán" tone="warning" />}
                        </div>
                      </td>
                      <td title={noteText !== '—' ? noteText : undefined} style={{ minWidth: 145, maxWidth: 220 }}>
                        {noteText.length > 64 ? `${noteText.slice(0, 64)}…` : noteText}
                      </td>
                      <td className={styles.nowrap}>
                        <Button
                          type="button"
                          tone="secondary"
                          size="compact"
                          autoWidth
                          data-cruise-open-id={c.id}
                          onClick={() => openCruise(c.id)}
                        >
                          {actionLabel}
                        </Button>
                      </td>
                    </tr>
                    )
                  })}
                </DataTable>
              </div>

              <div className={styles.mobileCardList} aria-label="Danh sách chuyến du thuyền (giao diện di động)">
                {pageRows.map(c => {
                  const returnedEv = getActiveReturnedPlanEvent(c)
                  const noteText = formatReviewNote(c)
                  const saleOverdue =
                    c.status === 'APPROVED'
                    && c.saleState === 'NOT_YET_OPEN'
                    && Boolean(c.saleOpenAt)
                    && Date.parse(c.saleOpenAt) <= renderNowMs
                  return (
                  <div key={c.id} className={styles.readinessCard}>
                    <div className={styles.cardHeaderRow}>
                      <EntityIdentity name={c.title} code={c.code} />
                      <div className={styles.actionRow} style={{ gap: 4 }}>
                        <Badge label={CRUISE_STATUS_LABELS[c.status]} tone={cruiseStatusTone(c.status)} />
                        {returnedEv && <Badge label="Cần chỉnh sửa" tone="warning" />}
                      </div>
                    </div>
                    <div className={styles.metaText} style={{ marginTop: 6 }}>
                      {formatVnDateTime(c.departureAt)} → {formatVnDateTime(c.returnAt)}
                    </div>
                    {noteText !== '—' && (
                      <div className={styles.metaText} style={{ marginTop: 4 }}>
                        <strong>Ghi chú rà soát:</strong> {noteText.length > 96 ? `${noteText.slice(0, 96)}…` : noteText}
                      </div>
                    )}
                    <div className={styles.actionRow} style={{ marginTop: 8, justifyContent: 'space-between' }}>
                      <div className={styles.actionRow}>
                        <Badge label={`Bán: ${SALE_STATE_LABELS[c.saleState]}`} tone={c.saleState === 'OPEN' ? 'success' : 'neutral'} />
                        {saleOverdue && <Badge label="Quá giờ mở bán" tone="warning" />}
                        <span className={styles.metaText}>{formatCapacityCell(c)}</span>
                      </div>
                      <Button
                        type="button"
                        tone="secondary"
                        size="compact"
                        autoWidth
                        data-cruise-open-id={c.id}
                        onClick={() => openCruise(c.id)}
                      >
                        {actionLabel}
                      </Button>
                    </div>
                  </div>
                  )
                })}
              </div>

              <ListFooter summary={<>Hiển thị {start + 1}–{Math.min(start + 20, filtered.length)} / {filtered.length} chuyến</>}>
                <Button type="button" tone="secondary" size="compact" autoWidth disabled={currentPage === 0} onClick={() => setPageIndex(currentPage - 1)}>Trang trước</Button>
                <span>Trang {currentPage + 1} / {pageCount}</span>
                <Button type="button" tone="secondary" size="compact" autoWidth disabled={currentPage + 1 >= pageCount} onClick={() => setPageIndex(currentPage + 1)}>Trang sau</Button>
              </ListFooter>
            </>
          )}
        </div>
      </Panel>
    </div>
  )
}
