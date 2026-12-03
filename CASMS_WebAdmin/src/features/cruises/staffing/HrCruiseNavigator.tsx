import { RefreshCw } from 'lucide-react'
import { Button, Empty, Loading, Notice } from '@/shared/ui'
import { HrPagination } from '@/shared/ui/HrPagination'
import {
  formatHrDate,
  hrCruiseFilterLabels,
  type HrCruiseFilter,
  type HrCruiseRow,
} from './hr-staffing-model'
import styles from './HrStaffingWorkspace.module.css'

const NAV_PAGE_OPTIONS = [10, 20] as const

const FILTER_OPTIONS: readonly HrCruiseFilter[] = [
  'ALL',
  'NEEDS_ASSIGNMENT',
  'NEEDS_REVIEW',
  'WAITING_OTHERS',
  'APPROVED',
]

function formatCompactDateRange(dep: string | null, ret: string | null): string | null {
  const d1 = formatHrDate(dep)
  const d2 = formatHrDate(ret)
  if (!d1 && !d2) return null
  if (d1 && !d2) return d1
  if (!d1 && d2) return d2
  if (d1 === d2) return d1
  const [day1, mon1, yr1] = d1.split('/')
  const [day2, mon2, yr2] = d2.split('/')
  if (yr1 === yr2 && mon1 === mon2) return `${day1}–${day2}/${mon1}/${yr1}`
  return `${d1} – ${d2}`
}

export function HrCruiseNavigator({
  rows,
  filteredTotal,
  selectedCruiseId,
  loading,
  refreshing = false,
  allFailed,
  failedSources,
  errorMessage,
  searchQuery,
  statusFilter,
  page,
  pageSize,
  onSearchChange,
  onStatusFilterChange,
  onPageChange,
  onPageSizeChange,
  onSelectCruise,
  onRefresh,
}: {
  rows: readonly HrCruiseRow[]
  filteredTotal: number
  selectedCruiseId: string
  loading: boolean
  refreshing?: boolean
  allFailed: boolean
  failedSources: readonly string[]
  errorMessage: string
  searchQuery: string
  statusFilter: HrCruiseFilter
  page: number
  pageSize: number
  onSearchChange: (value: string) => void
  onStatusFilterChange: (value: HrCruiseFilter) => void
  onPageChange: (nextPage: number) => void
  onPageSizeChange: (nextSize: number) => void
  onSelectCruise: (row: HrCruiseRow) => void
  onRefresh: () => void
}) {
  const hasFilters = Boolean(searchQuery.trim() || statusFilter !== 'ALL')
  const showExactCount = failedSources.length === 0 && !loading && !allFailed

  return (
    <aside className={styles.navigator} aria-label="Danh sách chuyến khởi hành">
      <div className={styles.navHeader}>
        <div className={styles.navTitleRow}>
          <div className={styles.navTitleGroup}>
            <h2 className={styles.navTitle}>Chuyến khởi hành</h2>
            {showExactCount && (
              <span className={styles.navCount} aria-label={`${filteredTotal} chuyến`}>
                {filteredTotal}
              </span>
            )}
          </div>
          <Button
            tone="text"
            size="compact"
            autoWidth
            aria-label={refreshing ? 'Đang làm mới danh sách chuyến' : 'Làm mới danh sách chuyến'}
            title="Làm mới"
            onClick={onRefresh}
          >
            <RefreshCw size={14} className={refreshing ? styles.refreshSpin : undefined} aria-hidden="true" />
            <span>Làm mới</span>
          </Button>
        </div>

        <div className={styles.navControls}>
          <input
            aria-label="Tìm chuyến"
            type="search"
            className={styles.navInput}
            placeholder="Tên hoặc mã chuyến"
            value={searchQuery}
            onChange={event => onSearchChange(event.target.value)}
          />
          <div className={styles.navFilterRow}>
            <select
              aria-label="Tình trạng"
              className={styles.navSelect}
              value={statusFilter}
              onChange={event => onStatusFilterChange(event.target.value as HrCruiseFilter)}
            >
              {FILTER_OPTIONS.map(opt => (
                <option key={opt} value={opt}>
                  {hrCruiseFilterLabels[opt]}
                </option>
              ))}
            </select>
            {hasFilters && (
              <Button
                tone="text"
                size="compact"
                autoWidth
                onClick={() => {
                  onSearchChange('')
                  onStatusFilterChange('ALL')
                }}
              >
                Xóa lọc
              </Button>
            )}
          </div>
        </div>
      </div>

      {failedSources.length > 0 && !allFailed && (
        <div className={styles.navAlert}>
          <Notice tone="warning" title="Danh sách chưa đầy đủ">
            <p>Chưa tải được: {failedSources.join(', ')}.</p>
            <Button tone="secondary" size="compact" autoWidth onClick={onRefresh}>
              Thử lại
            </Button>
          </Notice>
        </div>
      )}

      <div className={styles.navListRegion}>
        {loading && rows.length === 0 ? (
          <div className={styles.navStatePad}>
            <Loading label="Đang tải chuyến…" />
          </div>
        ) : allFailed ? (
          <div className={styles.navStatePad}>
            <Notice tone="error" title="Chưa tải được danh sách">
              <p>{errorMessage}</p>
              <Button tone="secondary" size="compact" autoWidth onClick={onRefresh}>
                Thử lại
              </Button>
            </Notice>
          </div>
        ) : rows.length === 0 ? (
          <div className={styles.navStatePad}>
            <Empty title={hasFilters ? 'Không có chuyến khớp bộ lọc' : 'Chưa có chuyến trong phạm vi'}>
              {hasFilters && (
                <Button
                  tone="secondary"
                  size="compact"
                  autoWidth
                  onClick={() => {
                    onSearchChange('')
                    onStatusFilterChange('ALL')
                  }}
                >
                  Xóa lọc
                </Button>
              )}
            </Empty>
          </div>
        ) : (
          <ul className={styles.navList} role="list">
            {rows.map(row => {
              const selected = row.cruiseId === selectedCruiseId
              const dateRange = formatCompactDateRange(row.departure, row.returning)
              const statusToneClass =
                row.statusTone === 'warning'
                  ? styles.navStatusWarn
                  : row.statusTone === 'success'
                    ? styles.navStatusSuccess
                    : styles.navStatusNeutral

              return (
                <li key={row.cruiseId}>
                  <button
                    type="button"
                    aria-current={selected ? 'true' : undefined}
                    className={`${styles.navItem} ${selected ? styles.navItemSelected : ''}`}
                    onClick={() => onSelectCruise(row)}
                  >
                    <span className={styles.navItemName} title={row.cruiseName}>
                      {row.cruiseName}
                    </span>
                    <span className={styles.navItemMeta}>
                      {dateRange ? `${row.cruiseCode} · ${dateRange}` : row.cruiseCode}
                    </span>
                    {row.statusLabel && (
                      <span className={`${styles.navItemStatus} ${statusToneClass}`}>
                        {row.statusLabel}
                      </span>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      {filteredTotal > 0 && (
        <div className={styles.navFooter}>
          <HrPagination
            page={page}
            pageSize={pageSize}
            totalItems={filteredTotal}
            pageSizeOptions={NAV_PAGE_OPTIONS}
            itemLabel="chuyến"
            ariaLabel="Phân trang danh sách chuyến"
            compact
            onPageChange={onPageChange}
            onPageSizeChange={onPageSizeChange}
          />
        </div>
      )}
    </aside>
  )
}
