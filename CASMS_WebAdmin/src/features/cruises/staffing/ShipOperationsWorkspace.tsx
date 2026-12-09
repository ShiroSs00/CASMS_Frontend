import { useCallback, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { usePageActivation } from '@/shared/lib/usePageActivation'
import { Badge, Button, DataTable, Empty, Loading, Notice, PageHeader, Panel } from '@/shared/ui'
import { CruiseFrame } from '../components/CruiseUI'
import type { CruiseWorkTask } from '../components/CruiseWorkHandoff'
import { staffingApi } from './staffing-api'
import {
  aggregateShipOperations,
  type ServiceLocationInboxItem,
} from './ship-operations-model'
import { ShipOperationsDetail, type ShipOperationSection } from './ShipOperationsDetail'
import styles from './Staffing.module.css'

const PAGE_SIZE_OPTIONS = [10, 20, 50] as const

const clock = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Asia/Ho_Chi_Minh',
  hourCycle: 'h23',
})

function formatRange(start: string | null, end: string | null, unknownFallback = 'Chưa có lịch khởi hành') {
  if (!start) return unknownFallback
  const s = new Date(start)
  if (Number.isNaN(s.getTime())) return unknownFallback
  if (!end) return clock.format(s)
  const e = new Date(end)
  return Number.isNaN(e.getTime()) ? clock.format(s) : `${clock.format(s)} – ${clock.format(e)}`
}

const loadHandoffInbox = (signal: AbortSignal) => apiRequest<CruiseWorkTask[]>('/cruise-work/inbox', { signal })
const loadLocationInbox = (signal: AbortSignal) =>
  apiRequest<ServiceLocationInboxItem[]>('/cruise/service-locations/inbox', { signal })

export function ShipOperationsWorkspace() {
  const access = useSessionAccess()
  const [searchParams, setSearchParams] = useSearchParams()

  const handoffQuery = useReadQuery(`ship-ops-handoff:${access.userId}`, loadHandoffInbox)
  const locationQuery = useReadQuery(`ship-ops-locations:${access.userId}`, loadLocationInbox)
  const staffingInboxQuery = useReadQuery(`ship-ops-staffing-inbox:${access.userId}`, staffingApi.inbox)
  const staffingPipelineQuery = useReadQuery(`ship-ops-staffing-pipeline:${access.userId}`, staffingApi.pipeline)

  const [search, setSearch] = useState('')
  const [bucketFilter, setBucketFilter] = useState<'PENDING' | 'NEEDS_REVIEW' | 'TRACKING' | 'ALL'>('PENDING')
  const [pageSize, setPageSize] = useState<number>(10)
  const [page, setPage] = useState(0)

  const retryHandoff = handoffQuery.retry
  const retryLocations = locationQuery.retry
  const retryStaffingInbox = staffingInboxQuery.retry
  const retryStaffingPipeline = staffingPipelineQuery.retry

  const refreshAll = useCallback(() => {
    retryHandoff()
    retryLocations()
    retryStaffingInbox()
    retryStaffingPipeline()
  }, [retryHandoff, retryLocations, retryStaffingInbox, retryStaffingPipeline])

  usePageActivation(refreshAll, true, 'STAFFING_')

  const rows = useMemo(
    () =>
      aggregateShipOperations({
        handoffTasks: handoffQuery.data ?? [],
        serviceLocations: locationQuery.data ?? [],
        staffingInbox: staffingInboxQuery.data ?? [],
        staffingPipeline: staffingPipelineQuery.data ?? [],
      }),
    [handoffQuery.data, locationQuery.data, staffingInboxQuery.data, staffingPipelineQuery.data],
  )

  const requestedCruiseId = searchParams.get('cruiseId') ?? ''
  const requestedRequestId = searchParams.get('requestId') ?? ''
  const requestedServiceId = searchParams.get('serviceId') ?? ''
  const rawSection = searchParams.get('section')
  const requestedSection: ShipOperationSection =
    rawSection === 'service-locations' || rawSection === 'handoff' || rawSection === 'staffing'
      ? rawSection
      : 'staffing'

  const selectedCruise = useMemo(() => {
    if (requestedCruiseId) {
      return rows.find(item => item.cruiseId === requestedCruiseId) ?? null
    }
    if (requestedRequestId) {
      return rows.find(item => item.staffingRequests.some(req => req.id === requestedRequestId)) ?? null
    }
    return null
  }, [rows, requestedCruiseId, requestedRequestId])

  const detailCruiseId = selectedCruise?.cruiseId ?? requestedCruiseId
  const inDetail = Boolean(detailCruiseId || requestedRequestId)

  function openCruise(cruiseId: string, section: ShipOperationSection = 'staffing', requestId?: string, serviceId?: string) {
    const next = new URLSearchParams()
    if (cruiseId) next.set('cruiseId', cruiseId)
    if (requestId) next.set('requestId', requestId)
    if (serviceId) next.set('serviceId', serviceId)
    next.set('section', section)
    setSearchParams(next)
  }

  function closeDetail() {
    setSearchParams(new URLSearchParams())
  }

  const anyLoading =
    handoffQuery.loading || locationQuery.loading || staffingInboxQuery.loading || staffingPipelineQuery.loading
  const anyRefreshing =
    handoffQuery.refreshing || locationQuery.refreshing || staffingInboxQuery.refreshing || staffingPipelineQuery.refreshing

  const sourceErrors = [
    staffingInboxQuery.error ? 'Hàng chờ phương án tàu' : null,
    staffingPipelineQuery.error ? 'Tiến độ chuẩn bị chuyến' : null,
    locationQuery.error ? 'Dịch vụ cần bố trí' : null,
    handoffQuery.error ? 'Xác nhận tàu độc lập' : null,
  ].filter((item): item is string => Boolean(item))

  const allFailed = sourceErrors.length === 4

  if (inDetail) {
    return (
      <CruiseFrame>
        <div className={styles.workspace}>
          <ShipOperationsDetail
            key={`${access.userId}:${requestedCruiseId || requestedRequestId}`}
            cruise={selectedCruise}
            cruiseId={detailCruiseId}
            requestedRequestId={requestedRequestId}
            requestedServiceId={requestedServiceId}
            initialSection={requestedSection}
            inboxRequests={staffingInboxQuery.stale || staffingInboxQuery.error || staffingInboxQuery.loading || staffingInboxQuery.refreshing ? null : staffingInboxQuery.data}
            staffingContextFresh={
              !staffingInboxQuery.loading
              && !staffingInboxQuery.refreshing
              && !staffingInboxQuery.stale
              && !staffingInboxQuery.error
              && !staffingPipelineQuery.loading
              && !staffingPipelineQuery.refreshing
              && !staffingPipelineQuery.stale
              && !staffingPipelineQuery.error
            }
            contextLoading={anyLoading && !selectedCruise}
            contextUnavailable={sourceErrors.length > 0 && !selectedCruise}
            onBack={closeDetail}
            onChanged={refreshAll}
            onPlacementChanged={retryLocations}
            onSelectSection={(section, options) => {
              const next = new URLSearchParams(searchParams)
              next.set('section', section)
              if (options?.requestId) next.set('requestId', options.requestId)
              if (options?.serviceId) next.set('serviceId', options.serviceId)
              else if (options && 'serviceId' in options) next.delete('serviceId')
              setSearchParams(next)
            }}
          />
        </div>
      </CruiseFrame>
    )
  }

  const counts = {
    PENDING: rows.filter(r => r.bucket === 'ACTIONABLE' || r.bucket === 'NEEDS_REVIEW').length,
    NEEDS_REVIEW: rows.filter(r => r.needsReview).length,
    TRACKING: rows.filter(r => r.bucket === 'TRACKING').length,
    ALL: rows.length,
  }

  const kw = search.trim().toLowerCase()
  const filtered = rows.filter(row => {
    if (bucketFilter === 'PENDING' && row.bucket !== 'ACTIONABLE' && row.bucket !== 'NEEDS_REVIEW') return false
    if (bucketFilter === 'NEEDS_REVIEW' && !row.needsReview) return false
    if (bucketFilter === 'TRACKING' && row.bucket !== 'TRACKING') return false
    if (!kw) return true
    const haystack = `${row.cruiseCode} ${row.cruiseName} ${row.shipName ?? ''} ${row.statusLabel}`.toLowerCase()
    return haystack.includes(kw)
  })

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const safePage = Math.min(page, totalPages - 1)
  const visibleRows = filtered.slice(safePage * pageSize, (safePage + 1) * pageSize)
  const hasFilters = Boolean(kw || bucketFilter !== 'PENDING')

  return (
    <CruiseFrame>
      <div className={styles.workspace}>
        <div className={styles.stack}>
          <PageHeader
            title="Phương án phục vụ chuyến"
            description="Xác nhận khu vực hoạt động, máy POS, bố trí dịch vụ và bàn giao sẵn sàng tàu cho từng chuyến khởi hành."
            actions={
              <Button tone="secondary" size="compact" autoWidth busy={anyRefreshing} onClick={refreshAll}>
                Làm mới
              </Button>
            }
          />

          {sourceErrors.length > 0 && (
            <Notice
              tone={allFailed ? 'error' : 'warning'}
              title={allFailed ? 'Chưa tải được dữ liệu phương án phục vụ chuyến' : 'Một số nguồn dữ liệu chưa tải được'}
            >
              <p>
                Không thể tải: {sourceErrors.join(', ')}. Danh sách bên dưới có thể chưa đầy đủ — hãy thử tải lại trước khi kết luận không có công việc.
              </p>
              <Button tone="secondary" size="compact" autoWidth onClick={refreshAll}>
                Thử lại
              </Button>
            </Notice>
          )}

          <Panel>
            <div className={styles.section}>
              <div className={styles.inboxToolbar}>
                <div className={styles.inboxTabs} role="group" aria-label="Lọc theo trạng thái xử lý">
                  <Button
                    size="compact"
                    autoWidth
                    aria-pressed={bucketFilter === 'PENDING'}
                    tone={bucketFilter === 'PENDING' ? 'primary' : 'secondary'}
                    onClick={() => { setBucketFilter('PENDING'); setPage(0) }}
                  >
                    Cần xử lý ({counts.PENDING})
                  </Button>
                  <Button
                    size="compact"
                    autoWidth
                    aria-pressed={bucketFilter === 'NEEDS_REVIEW'}
                    tone={bucketFilter === 'NEEDS_REVIEW' ? 'primary' : 'secondary'}
                    onClick={() => { setBucketFilter('NEEDS_REVIEW'); setPage(0) }}
                  >
                    Cần rà soát ({counts.NEEDS_REVIEW})
                  </Button>
                  <Button
                    size="compact"
                    autoWidth
                    aria-pressed={bucketFilter === 'TRACKING'}
                    tone={bucketFilter === 'TRACKING' ? 'primary' : 'secondary'}
                    onClick={() => { setBucketFilter('TRACKING'); setPage(0) }}
                  >
                    Đang theo dõi ({counts.TRACKING})
                  </Button>
                  <Button
                    size="compact"
                    autoWidth
                    aria-pressed={bucketFilter === 'ALL'}
                    tone={bucketFilter === 'ALL' ? 'primary' : 'secondary'}
                    onClick={() => { setBucketFilter('ALL'); setPage(0) }}
                  >
                    Tất cả ({counts.ALL})
                  </Button>
                </div>

                <div className={styles.inboxSearch} style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <input
                    type="search"
                    aria-label="Tìm chuyến theo mã, tên chuyến hoặc tên tàu"
                    placeholder="Tìm mã chuyến, tên chuyến, tên tàu…"
                    value={search}
                    onChange={event => { setSearch(event.target.value); setPage(0) }}
                  />
                  {hasFilters && (
                    <Button
                      tone="secondary"
                      size="compact"
                      autoWidth
                      onClick={() => { setSearch(''); setBucketFilter('ALL'); setPage(0) }}
                    >
                      Xóa lọc
                    </Button>
                  )}
                </div>
              </div>

              {anyLoading && rows.length === 0 ? (
                <Loading label="Đang tải danh sách chuyến thuộc tàu bạn phụ trách…" />
              ) : allFailed ? null : rows.length === 0 ? (
                <Empty title="Chưa có phương án phục vụ chuyến nào thuộc phạm vi của bạn">
                  <p>
                    Khi Quản lý lịch trình hoặc Quản lý dịch vụ gửi yêu cầu chuẩn bị khu vực, đề nghị boong dịch vụ hoặc xác nhận tàu cho tàu bạn phụ trách, chuyến sẽ hiển thị tại đây.
                  </p>
                </Empty>
              ) : filtered.length === 0 ? (
                <Empty title="Không có chuyến nào phù hợp bộ lọc hiện tại">
                  <Button
                    tone="secondary"
                    size="compact"
                    autoWidth
                    onClick={() => { setSearch(''); setBucketFilter('ALL'); setPage(0) }}
                  >
                    Xóa bộ lọc
                  </Button>
                </Empty>
              ) : (
                <>
                  <div className={styles.resultsHead}>
                    <span className={styles.resultCount} role="status">
                      Hiển thị {safePage * pageSize + 1}–{safePage * pageSize + visibleRows.length} / {filtered.length} chuyến
                    </span>
                    <label
                      htmlFor="ship-ops-page-size"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: 'var(--text-secondary)' }}
                    >
                      <span>Số dòng / trang</span>
                      <select
                        id="ship-ops-page-size"
                        value={pageSize}
                        style={{ width: 'auto', minWidth: '72px', minHeight: '36px' }}
                        onChange={e => { setPageSize(Number(e.target.value)); setPage(0) }}
                      >
                        {PAGE_SIZE_OPTIONS.map(size => (
                          <option key={size} value={size}>{size}</option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <DataTable
                    label="Danh sách phương án vận hành theo chuyến"
                    headers={['Chuyến khởi hành', 'Lịch trình & tàu', 'Đầu việc cần xử lý', 'Trạng thái phương án', 'Thao tác']}
                  >
                    {visibleRows.map(row => {
                      const defaultSection: ShipOperationSection = row.hasActionableStaffing
                        ? 'staffing'
                        : row.hasActionableLocations
                          ? 'service-locations'
                          : row.hasActionableHandoff
                            ? 'handoff'
                            : row.primaryStaffing
                              ? 'staffing'
                              : 'service-locations'
                      return (
                        <tr key={row.cruiseId}>
                          <td>
                            <span className={styles.tableCellTitle}>{row.cruiseName}</span>
                            <span className={styles.tableCellSub}>{row.cruiseCode || 'Chưa có mã chuyến'}</span>
                          </td>
                          <td>
                            <span className={styles.tableCellSub}>
                              {formatRange(
                                row.departureAt,
                                row.returnAt,
                                sourceErrors.length > 0 ? 'Chưa xác minh lịch' : 'Chưa có lịch khởi hành',
                              )}
                            </span>
                            {row.shipName && <span className={styles.tableCellSub}>{row.shipName}</span>}
                          </td>
                          <td>
                            {row.actionLabels.length > 0 ? (
                              <div className={styles.rowMeta}>
                                {row.actionLabels.map(label => (
                                  <Badge
                                    key={label}
                                    label={label}
                                    tone={row.isActionable ? 'warning' : 'info'}
                                  />
                                ))}
                              </div>
                            ) : (
                              <span className={styles.tableCellSub}>Không có thao tác chờ</span>
                            )}
                          </td>
                          <td>
                            <div className={styles.rowMeta}>
                              <Badge label={row.statusLabel} tone={row.statusTone} />
                              {row.needsReview && <Badge label="Cần rà soát lại" tone="warning" />}
                            </div>
                            {(row.missingHeadcount > 0 || row.uncoveredWindows > 0) && (
                              <span className={styles.tableCellSub}>
                                {[
                                  row.missingHeadcount > 0 ? `Thiếu ${row.missingHeadcount} người` : null,
                                  row.uncoveredWindows > 0 ? `${row.uncoveredWindows} khung giờ chưa đủ` : null,
                                ].filter(Boolean).join(' · ')}
                              </span>
                            )}
                          </td>
                          <td>
                            <Button
                              tone={row.isActionable ? 'primary' : 'secondary'}
                              size="compact"
                              autoWidth
                              className={styles.tableActionBtn}
                              onClick={() => openCruise(row.cruiseId, defaultSection, row.primaryStaffing?.id)}
                            >
                              {row.isActionable ? 'Xử lý' : 'Xem chi tiết'}
                            </Button>
                          </td>
                        </tr>
                      )
                    })}
                  </DataTable>

                  {totalPages > 1 && (
                    <div className={styles.resultsHead}>
                      <span className={styles.resultCount}>Trang {safePage + 1} / {totalPages}</span>
                      <div className={styles.inlineActions}>
                        <Button
                          tone="secondary"
                          size="compact"
                          autoWidth
                          disabled={safePage === 0}
                          onClick={() => setPage(p => Math.max(0, p - 1))}
                        >
                          Trang trước
                        </Button>
                        <Button
                          tone="secondary"
                          size="compact"
                          autoWidth
                          disabled={safePage + 1 >= totalPages}
                          onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))}
                        >
                          Trang sau
                        </Button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </Panel>
        </div>
      </div>
    </CruiseFrame>
  )
}
