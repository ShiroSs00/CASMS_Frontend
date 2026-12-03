import { useMemo, useState } from 'react'
import { Badge, Button, DataTable, Empty, Field, Loading, Notice } from '@/shared/ui'
import { compareHrDeparturePriority, describeTrackingRow, formatHrDateTime } from './hr-staffing-model'
import { staffingError, type StaffingRequest } from './staffing-api'
import styles from './HrStaffingWorkspace.module.css'

const PAGE_SIZE = 20

const READABLE_HR_STATUSES = new Set([
  'SENT_TO_HR',
  'HR_SUBMITTED',
  'SHIP_CONFIRMED',
  'PLANNER_CONFIRMED',
  'HR_APPROVED',
  'OPS_APPROVED',
])

export function StaffingTrackingTab({
  items,
  loading,
  error,
  inboxError = false,
  onRetry,
  searchQuery,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  conditionFilter,
  onConditionFilterChange,
  onOpenRequest,
}: {
  items: readonly StaffingRequest[]
  loading: boolean
  error: unknown
  inboxError?: boolean
  onRetry: () => void
  searchQuery: string
  onSearchChange: (value: string) => void
  statusFilter: string
  onStatusFilterChange: (value: string) => void
  conditionFilter: 'ALL' | 'NEEDS_REVIEW' | 'NORMAL'
  onConditionFilterChange: (value: 'ALL' | 'NEEDS_REVIEW' | 'NORMAL') => void
  onOpenRequest: (request: StaffingRequest) => void
}) {
  const [page, setPage] = useState(1)

  const analyzed = useMemo(
    () =>
      items
        .map(request => ({
          request,
          tracking: describeTrackingRow(request),
        }))
        .sort((a, b) => compareHrDeparturePriority(a.request, b.request)),
    [items],
  )

  const statusOptions = useMemo(() => {
    const map = new Map<string, string>()
    for (const entry of analyzed) {
      if (!map.has(entry.request.status)) {
        map.set(entry.request.status, entry.tracking.recordStatusLabel)
      }
    }
    return [...map.entries()]
  }, [analyzed])

  const normalizedQuery = searchQuery.trim().toLocaleLowerCase('vi')
  const filtered = useMemo(
    () =>
      analyzed.filter(({ request, tracking }) => {
        if (statusFilter && request.status !== statusFilter) return false
        if (conditionFilter === 'NEEDS_REVIEW' && !tracking.needsReview) return false
        if (conditionFilter === 'NORMAL' && tracking.needsReview) return false
        if (!normalizedQuery) return true
        return (
          request.cruiseName.toLocaleLowerCase('vi').includes(normalizedQuery) ||
          request.cruiseCode.toLocaleLowerCase('vi').includes(normalizedQuery)
        )
      }),
    [analyzed, statusFilter, conditionFilter, normalizedQuery],
  )

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const paged = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)
  const hasFilters = Boolean(searchQuery.trim() || statusFilter || conditionFilter !== 'ALL')

  function resetFilters() {
    onSearchChange('')
    onStatusFilterChange('')
    onConditionFilterChange('ALL')
    setPage(1)
  }

  return (
    <div className={styles.panelSurface}>
      {items.length > 0 && (
        <section className={styles.toolbar} aria-label="Bộ lọc theo dõi phương án">
          <div className={styles.searchField}>
            <Field htmlFor="hr-tracking-search" label="Tìm kiếm chuyến khởi hành">
              <input
                id="hr-tracking-search"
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
          <Field htmlFor="hr-tracking-status" label="Trạng thái hồ sơ">
            <select
              id="hr-tracking-status"
              value={statusFilter}
              onChange={event => {
                onStatusFilterChange(event.target.value)
                setPage(1)
              }}
            >
              <option value="">Tất cả trạng thái</option>
              {statusOptions.map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field htmlFor="hr-tracking-condition" label="Tình trạng hiện tại">
            <select
              id="hr-tracking-condition"
              value={conditionFilter}
              onChange={event => {
                onConditionFilterChange(event.target.value as 'ALL' | 'NEEDS_REVIEW' | 'NORMAL')
                setPage(1)
              }}
            >
              <option value="ALL">Tất cả</option>
              <option value="NEEDS_REVIEW">Cần rà soát</option>
              <option value="NORMAL">Không có cảnh báo</option>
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
            Hiển thị {filtered.length} / {items.length} phương án đang theo dõi
          </span>
        </div>
      )}

      {inboxError && (
        <Notice tone="warning" title="Chưa đối chiếu được hàng chờ phân công">
          <p>Danh sách phân công nhân viên đang gặp lỗi tải dữ liệu. Một số phương án chờ phân công được tạm ẩn khỏi tab Theo dõi để tránh nhầm chế độ chỉ đọc.</p>
          <Button tone="secondary" size="compact" autoWidth onClick={onRetry}>
            Tải lại dữ liệu
          </Button>
        </Notice>
      )}

      {loading ? (
        <Loading label="Đang tải danh sách theo dõi phương án…" />
      ) : error ? (
        <Notice tone="error" title="Chưa tải được danh sách theo dõi phương án">
          <p>{staffingError(error)}</p>
          <Button tone="secondary" size="compact" autoWidth onClick={onRetry}>
            Thử lại
          </Button>
        </Notice>
      ) : items.length === 0 ? (
        <Empty title="Chưa có phương án nào đang theo dõi">
          <p>Các phương án đã gửi xét duyệt hoặc đã phê duyệt trong phạm vi theo dõi sẽ hiển thị tại đây.</p>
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
            label="Danh sách theo dõi phương án nhân sự"
            headers={[
              'Chuyến khởi hành',
              'Thời gian',
              'Trạng thái hồ sơ',
              'Tình trạng hiện tại',
              'Bước xử lý',
              'Thao tác',
            ]}
          >
            {paged.map(({ request, tracking }) => {
              const depLabel = formatHrDateTime(request.departure)
              const retLabel = formatHrDateTime(request.returning)
              const canViewDetail = READABLE_HR_STATUSES.has(request.status)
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
                    <Badge label={tracking.recordStatusLabel} tone={tracking.recordStatusTone} />
                  </td>
                  <td>
                    {tracking.needsReview ? (
                      <div className={styles.metricStack}>
                        <Badge label="Cần rà soát" tone="warning" />
                        {tracking.primaryIssue && (
                          <span className={styles.metricSub}>
                            {tracking.primaryIssue}
                            {tracking.extraIssueCount > 0 ? ` (+${tracking.extraIssueCount} vấn đề khác)` : ''}
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className={styles.metricSub}>
                        {request.status === 'OPS_APPROVED' ? 'Đáp ứng theo dữ liệu hiện có' : 'Đang xử lý'}
                      </span>
                    )}
                  </td>
                  <td>
                    <span className={styles.ownerText}>{tracking.currentStepLabel}</span>
                  </td>
                  <td className={styles.actionCell}>
                    {canViewDetail ? (
                      <Button
                        tone="secondary"
                        size="compact"
                        autoWidth
                        onClick={() => onOpenRequest(request)}
                      >
                        Xem chi tiết
                      </Button>
                    ) : (
                      <span className={styles.metricSub}>Chưa đến bước</span>
                    )}
                  </td>
                </tr>
              )
            })}
          </DataTable>

          {filtered.length > PAGE_SIZE && (
            <nav className={styles.pagination} aria-label="Phân trang theo dõi phương án">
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
