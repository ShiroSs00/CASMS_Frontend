import { useMemo, useState } from 'react'
import { Badge, Button, DataTable, Empty, Field, Loading, Notice } from '@/shared/ui'
import {
  analyzeHrStaffingProgress,
  compareHrDeparturePriority,
  formatHrDateTime,
  hrProgressFilterLabels,
  type HrProgressFilter,
} from './hr-staffing-model'
import { staffingError, type StaffingRequest } from './staffing-api'
import styles from './HrStaffingWorkspace.module.css'

const PAGE_SIZE = 20

const PROGRESS_FILTER_OPTIONS: readonly HrProgressFilter[] = [
  'ALL',
  'UNASSIGNED',
  'IN_PROGRESS',
  'CHECKED_COVERED',
  'NEEDS_REVIEW',
]

export function EmployeeAssignmentTab({
  items,
  loading,
  error,
  onRetry,
  searchQuery,
  onSearchChange,
  progressFilter,
  onProgressFilterChange,
  onOpenRequest,
  onSwitchToTracking,
  trackingCount,
}: {
  items: readonly StaffingRequest[]
  loading: boolean
  error: unknown
  onRetry: () => void
  searchQuery: string
  onSearchChange: (value: string) => void
  progressFilter: HrProgressFilter
  onProgressFilterChange: (value: HrProgressFilter) => void
  onOpenRequest: (request: StaffingRequest) => void
  onSwitchToTracking: () => void
  trackingCount: number | null
}) {
  const [page, setPage] = useState(1)

  const analyzedItems = useMemo(
    () =>
      items
        .map(request => ({
          request,
          progress: analyzeHrStaffingProgress(request),
        }))
        .sort((a, b) => compareHrDeparturePriority(a.request, b.request)),
    [items],
  )

  const normalizedQuery = searchQuery.trim().toLocaleLowerCase('vi')
  const filtered = useMemo(
    () =>
      analyzedItems.filter(({ request, progress }) => {
        if (progressFilter !== 'ALL' && progress.bucket !== progressFilter) return false
        if (!normalizedQuery) return true
        return (
          request.cruiseName.toLocaleLowerCase('vi').includes(normalizedQuery) ||
          request.cruiseCode.toLocaleLowerCase('vi').includes(normalizedQuery)
        )
      }),
    [analyzedItems, progressFilter, normalizedQuery],
  )

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const paged = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)
  const hasFilters = Boolean(searchQuery.trim() || progressFilter !== 'ALL')

  function resetFilters() {
    onSearchChange('')
    onProgressFilterChange('ALL')
    setPage(1)
  }

  return (
    <div className={styles.panelSurface}>
      {items.length > 0 && (
        <section className={styles.toolbar} aria-label="Bộ lọc phân công nhân viên">
          <div className={styles.searchField}>
            <Field htmlFor="hr-assign-search" label="Tìm kiếm chuyến khởi hành">
              <input
                id="hr-assign-search"
                type="search"
                placeholder="Tên hoặc mã chuyến…"
                value={searchQuery}
                onChange={event => {
                  onSearchChange(event.target.value)
                  setPage(1)
                }}
              />
            </Field>
          </div>
          <Field htmlFor="hr-assign-progress-filter" label="Tiến độ phân công">
            <select
              id="hr-assign-progress-filter"
              value={progressFilter}
              onChange={event => {
                onProgressFilterChange(event.target.value as HrProgressFilter)
                setPage(1)
              }}
            >
              {PROGRESS_FILTER_OPTIONS.map(option => (
                <option key={option} value={option}>
                  {hrProgressFilterLabels[option]}
                </option>
              ))}
            </select>
          </Field>
          {hasFilters && (
            <div className={styles.toolbarActions}>
              <Button tone="secondary" autoWidth onClick={resetFilters}>
                Xóa lọc
              </Button>
            </div>
          )}
        </section>
      )}

      {!loading && !error && items.length > 0 && (
        <div className={styles.resultsBar}>
          <span>
            Hiển thị {filtered.length} / {items.length} phương án chờ phân công
          </span>
        </div>
      )}

      {loading ? (
        <Loading label="Đang tải danh sách phương án chờ phân công…" />
      ) : error ? (
        <Notice tone="error" title="Chưa tải được danh sách phương án chờ phân công">
          <p>{staffingError(error)}</p>
          <Button tone="secondary" size="compact" autoWidth onClick={onRetry}>
            Thử lại
          </Button>
        </Notice>
      ) : items.length === 0 ? (
        <Empty title="Chưa có phương án nào chờ phân công nhân viên">
          <p>Phương án sẽ xuất hiện tại đây sau khi Quản lý tàu hoàn tất bố trí khu vực và chuyển sang Quản lý nhân sự.</p>
          {trackingCount !== null && trackingCount > 0 && (
            <Button tone="secondary" size="compact" autoWidth onClick={onSwitchToTracking}>
              Xem tab Theo dõi ({trackingCount})
            </Button>
          )}
        </Empty>
      ) : filtered.length === 0 ? (
        <Empty title="Không tìm thấy phương án khớp bộ lọc">
          <Button tone="secondary" size="compact" autoWidth onClick={resetFilters}>
            Xóa bộ lọc
          </Button>
        </Empty>
      ) : (
        <>
          <DataTable
            label="Danh sách phương án chờ phân công nhân viên"
            headers={[
              'Chuyến khởi hành',
              'Thời gian',
              'Nhu cầu phân công',
              'Tiến độ dịch vụ & khu vực',
              'Khung giờ',
              'Thao tác',
            ]}
          >
            {paged.map(({ request, progress }) => {
              const depLabel = formatHrDateTime(request.departure)
              const retLabel = formatHrDateTime(request.returning)
              const demandParts = [
                progress.serviceCount > 0 ? `${progress.serviceCount} dịch vụ` : null,
                progress.areaCount > 0 ? `${progress.areaCount} khu vực` : null,
              ].filter(Boolean)

              const progressBadge = progress.shipPlanStale
                ? { label: 'Phương án cần cập nhật', tone: 'warning' as const }
                : progress.bucket === 'NEEDS_REVIEW'
                  ? { label: 'Cần rà soát', tone: 'warning' as const }
                  : progress.bucket === 'CHECKED_COVERED'
                    ? { label: 'Đủ theo nhu cầu đã kiểm tra', tone: 'success' as const }
                    : progress.bucket === 'UNASSIGNED'
                      ? { label: 'Chưa phân công', tone: 'neutral' as const }
                      : { label: 'Đang phân công', tone: 'warning' as const }

              const actionLabel = progress.shipPlanStale
                ? 'Rà soát'
                : request.status !== 'SENT_TO_HR'
                  ? 'Xem chi tiết'
                  : progress.bucket === 'CHECKED_COVERED'
                    ? 'Hoàn thiện phương án'
                    : 'Phân công'

              return (
                <tr key={request.id}>
                  <td>
                    <div className={styles.cruiseCell}>
                      <span className={styles.cruiseName}>{request.cruiseName}</span>
                      <span className={styles.cruiseCode}>{request.cruiseCode}</span>
                    </div>
                  </td>
                  <td>
                    {depLabel || retLabel ? (
                      <>
                        <span className={styles.scheduleText}>{depLabel || '—'}</span>
                        {retLabel && <span className={styles.scheduleSub}>đến {retLabel}</span>}
                      </>
                    ) : (
                      <span className={styles.metricSub}>—</span>
                    )}
                  </td>
                  <td>
                    <div className={styles.metricStack}>
                      <span className={styles.metricPrimary}>
                        {demandParts.length > 0 ? demandParts.join(' · ') : 'Không có nhu cầu'}
                      </span>
                      {progress.totalSlotsRequired > 0 && (
                        <span className={styles.metricSub}>
                          {progress.totalSlotsAssigned}/{progress.totalSlotsRequired} lượt phân công
                        </span>
                      )}
                    </div>
                  </td>
                  <td>
                    <div className={styles.metricStack}>
                      <Badge label={progressBadge.label} tone={progressBadge.tone} />
                      {progress.shipPlanStale ? (
                        <span className={styles.metricSub}>Cần trả về Quản lý tàu</span>
                      ) : progress.totalSlotsGap > 0 ? (
                        <span className={styles.metricSub}>Thiếu {progress.totalSlotsGap} lượt phân công</span>
                      ) : progress.totalNeedGroups > 0 ? (
                        <span className={styles.metricSub}>
                          {progress.coveredNeedGroups}/{progress.totalNeedGroups} nhóm đạt
                        </span>
                      ) : null}
                    </div>
                  </td>
                  <td>
                    {progress.hasWindowData && progress.totalWindowCount > 0 ? (
                      <div className={styles.metricStack}>
                        <Badge
                          label={
                            progress.uncoveredWindowCount > 0
                              ? `Thiếu ${progress.uncoveredWindowCount}/${progress.totalWindowCount}`
                              : `Đủ ${progress.totalWindowCount} khung giờ`
                          }
                          tone={progress.uncoveredWindowCount > 0 ? 'warning' : 'success'}
                        />
                      </div>
                    ) : (
                      <span className={styles.metricSub}>Không áp dụng</span>
                    )}
                  </td>
                  <td className={styles.actionCell}>
                    <Button
                      tone="secondary"
                      size="compact"
                      autoWidth
                      onClick={() => onOpenRequest(request)}
                    >
                      {actionLabel}
                    </Button>
                  </td>
                </tr>
              )
            })}
          </DataTable>

          {filtered.length > PAGE_SIZE && (
            <nav className={styles.pagination} aria-label="Phân trang danh sách phân công nhân viên">
              <span>
                Hiển thị {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)} / {filtered.length} phương án
              </span>
              <div className={styles.paginationControls}>
                <Button
                  tone="secondary"
                  size="compact"
                  autoWidth
                  disabled={safePage <= 1}
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                >
                  Trang trước
                </Button>
                <span>
                  Trang {safePage} / {totalPages}
                </span>
                <Button
                  tone="secondary"
                  size="compact"
                  autoWidth
                  disabled={safePage >= totalPages}
                  onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                >
                  Trang sau
                </Button>
              </div>
            </nav>
          )}
        </>
      )}
    </div>
  )
}
