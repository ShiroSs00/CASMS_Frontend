import { useMemo, useState } from 'react'
import { Badge, Button, DataTable, Empty, Field, Loading, Notice } from '@/shared/ui'
import { staffingError } from './staffing-api'
import { ShipManagerAssignmentModal, type ShipManagerQueueItem } from './ShipManagerAssignmentModal'
import styles from './HrStaffingWorkspace.module.css'

const PAGE_SIZE = 20

export function ShipManagerAssignmentTab({
  items,
  loading,
  error,
  onRetry,
  onAssigned,
  searchQuery,
  onSearchChange,
  onSwitchTab,
  assignableCount,
  trackingCount,
}: {
  items: readonly ShipManagerQueueItem[]
  loading: boolean
  error: unknown
  onRetry: () => void
  onAssigned: (summary: string) => void
  searchQuery: string
  onSearchChange: (value: string) => void
  onSwitchTab: (tab: 'assign' | 'tracking') => void
  assignableCount: number | null
  trackingCount: number | null
}) {
  const [selectedCruise, setSelectedCruise] = useState<ShipManagerQueueItem | null>(null)
  const [page, setPage] = useState(1)

  const normalizedQuery = searchQuery.trim().toLocaleLowerCase('vi')
  const filtered = useMemo(() => {
    if (!normalizedQuery) return items
    return items.filter(
      item =>
        item.cruiseName.toLocaleLowerCase('vi').includes(normalizedQuery) ||
        item.cruiseCode.toLocaleLowerCase('vi').includes(normalizedQuery),
    )
  }, [items, normalizedQuery])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const paged = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  return (
    <div className={styles.panelSurface}>
      {items.length > 0 && (
        <section className={styles.toolbar} aria-label="Tìm kiếm chuyến chưa có Quản lý tàu">
          <div className={styles.searchField}>
            <Field htmlFor="hr-ship-manager-search" label="Tìm kiếm chuyến khởi hành">
              <input
                id="hr-ship-manager-search"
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
          {searchQuery.trim() && (
            <div className={styles.toolbarActions}>
              <Button
                tone="secondary"
                autoWidth
                onClick={() => {
                  onSearchChange('')
                  setPage(1)
                }}
              >
                Xóa lọc
              </Button>
            </div>
          )}
        </section>
      )}

      {!loading && !error && items.length > 0 && (
        <div className={styles.resultsBar}>
          <span>
            Hiển thị {filtered.length} / {items.length} chuyến cần phân công Quản lý tàu
          </span>
        </div>
      )}

      {loading ? (
        <Loading label="Đang tải danh sách chuyến chưa có Quản lý tàu…" />
      ) : error ? (
        <Notice tone="error" title="Chưa tải được danh sách chuyến cần Quản lý tàu">
          <p>{staffingError(error)}</p>
          <Button tone="secondary" size="compact" autoWidth onClick={onRetry}>
            Thử lại
          </Button>
        </Notice>
      ) : items.length === 0 ? (
        <Empty title="Tất cả chuyến đã có Quản lý tàu phụ trách">
          <p>Khi có chuyến khởi hành mới cần phân công Quản lý tàu, chuyến sẽ xuất hiện tại đây.</p>
          {assignableCount !== null && assignableCount > 0 ? (
            <Button tone="secondary" size="compact" autoWidth onClick={() => onSwitchTab('assign')}>
              Chuyển sang tab Nhân viên ({assignableCount})
            </Button>
          ) : trackingCount !== null && trackingCount > 0 ? (
            <Button tone="secondary" size="compact" autoWidth onClick={() => onSwitchTab('tracking')}>
              Xem tab Theo dõi ({trackingCount})
            </Button>
          ) : null}
        </Empty>
      ) : filtered.length === 0 ? (
        <Empty title="Không tìm thấy chuyến khớp từ khóa">
          <Button
            tone="secondary"
            size="compact"
            autoWidth
            onClick={() => {
              onSearchChange('')
              setPage(1)
            }}
          >
            Xóa lọc
          </Button>
        </Empty>
      ) : (
        <>
          <DataTable
            label="Danh sách chuyến khởi hành cần phân công Quản lý tàu"
            headers={['Chuyến khởi hành', 'Tình trạng phân công', 'Thao tác']}
          >
            {paged.map(cruise => (
              <tr key={cruise.cruiseId}>
                <td>
                  <div className={styles.cruiseCell}>
                    <span className={styles.cruiseName}>{cruise.cruiseName}</span>
                    <span className={styles.cruiseCode}>{cruise.cruiseCode}</span>
                  </div>
                </td>
                <td>
                  <Badge label="Chờ phân công" tone="warning" />
                </td>
                <td className={styles.actionCell}>
                  <Button
                    tone="secondary"
                    size="compact"
                    autoWidth
                    onClick={() => setSelectedCruise(cruise)}
                  >
                    Phân công
                  </Button>
                </td>
              </tr>
            ))}
          </DataTable>

          {filtered.length > PAGE_SIZE && (
            <nav className={styles.pagination} aria-label="Phân trang danh sách Quản lý tàu">
              <span>
                Hiển thị {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)} / {filtered.length} chuyến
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

      {selectedCruise && (
        <ShipManagerAssignmentModal
          cruise={selectedCruise}
          onClose={() => setSelectedCruise(null)}
          onAssigned={summary => {
            setSelectedCruise(null)
            onAssigned(summary)
          }}
        />
      )}
    </div>
  )
}
