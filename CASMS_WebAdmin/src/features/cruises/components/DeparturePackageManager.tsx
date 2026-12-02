import { useCallback, useMemo, useState } from 'react'
import { useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Badge, Button, DataTable, Empty, Field, Modal, Notice, Panel } from '@/shared/ui'
import { cruiseApi } from '../api/cruise-api'
import { departureManagementApi as api } from '../api/departure-management-api'
import { paginateCollection, summarizeSelectionScope, togglePageSelection } from '@/shared/lib/program-workspace'
import { DepartureCommand } from './DepartureCommand'
import { ReadState } from './DepartureData'

export function DeparturePackageManager({
  cruiseId,
  itineraryMode,
  onChanged,
}: {
  cruiseId: string
  itineraryMode?: 'FIXED' | 'CUSTOM'
  onChanged: () => void
}) {
  const access = useSessionAccess()
  const allowed = access.roles.includes('CRUISE_MANAGER') && access.has('CRUISE_UPDATE_DRAFT')
  const [selected, setSelected] = useState('')
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())

  const options = useReadQuery(
    `departure-package-options:${allowed}`,
    useCallback(signal => (allowed ? api.packageOptions(signal) : Promise.resolve([])), [allowed]),
  )
  const linked = useReadQuery(
    `departure-package-links:${cruiseId}`,
    useCallback(signal => cruiseApi.listPackages(cruiseId, signal), [cruiseId]),
  )

  const refresh = () => {
    linked.retry()
    options.retry()
    setSelected('')
    setDrawerOpen(false)
    onChanged()
  }

  const chosen = options.data?.find(v => v.id === selected)
  const exists = linked.data?.some(v => v.tourPackageId === selected)

  const filteredLinks = useMemo(() => {
    const list = linked.data ?? []
    const q = search.trim().toLowerCase()
    return list.filter(item => {
      if (statusFilter === 'ACTIVE' && !item.active) return false
      if (statusFilter === 'INACTIVE' && item.active) return false
      if (!q) return true
      return item.packageName.toLowerCase().includes(q)
    })
  }, [linked.data, search, statusFilter])

  const paged = paginateCollection(filteredLinks, page, pageSize)
  const pageIds = paged.items.map(item => item.cruiseTourPackageId)
  const selectionScope = summarizeSelectionScope(selectedIds, pageIds, filteredLinks.length)
  const availableToAssign = (options.data ?? []).filter(
    v => !linked.data?.some(row => row.tourPackageId === v.id),
  )

  return (
    <Panel title="Gói áp dụng cho chuyến khởi hành">
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '10px' }}>
        {itineraryMode && (
          <Badge
            tone={itineraryMode === 'FIXED' ? 'info' : 'neutral'}
            label={itineraryMode === 'FIXED' ? 'Chế độ lịch trình: FIXED (giữ nguyên gói nguồn)' : 'Chế độ lịch trình: CUSTOM'}
          />
        )}
        <Badge tone="neutral" label="Tách biệt với Định hướng gói sơ bộ (Stage A)" />
      </div>

      <Notice title="Liên kết gói chưa xác nhận quyền bán">
        Trạng thái áp dụng không đồng nghĩa Quản lý vận hành đã mở bán. Chưa có xác nhận giá, chính sách và phạm vi bán có hiệu lực.
      </Notice>

      <ReadState {...linked} />

      {(linked.data?.length ?? 0) > 0 && (
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', margin: '12px 0' }}>
          <input
            type="search"
            aria-label="Tìm gói áp dụng"
            placeholder="Tìm theo tên gói…"
            value={search}
            onChange={e => {
              setSearch(e.target.value)
              setPage(1)
            }}
          />
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }} role="group" aria-label="Lọc trạng thái gói">
            <Button size="compact" autoWidth tone={statusFilter === 'ALL' ? 'primary' : 'secondary'} onClick={() => { setStatusFilter('ALL'); setPage(1) }}>
              Tất cả ({linked.data?.length ?? 0})
            </Button>
            <Button size="compact" autoWidth tone={statusFilter === 'ACTIVE' ? 'primary' : 'secondary'} onClick={() => { setStatusFilter('ACTIVE'); setPage(1) }}>
              Đang áp dụng
            </Button>
            <Button size="compact" autoWidth tone={statusFilter === 'INACTIVE' ? 'primary' : 'secondary'} onClick={() => { setStatusFilter('INACTIVE'); setPage(1) }}>
              Đã ngừng
            </Button>
            {(search || statusFilter !== 'ALL') && (
              <Button size="compact" tone="text" autoWidth onClick={() => { setSearch(''); setStatusFilter('ALL'); setPage(1) }}>
                Xóa lọc
              </Button>
            )}
          </div>
        </div>
      )}

      {linked.data && filteredLinks.length > 0 && (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' }}>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
              <Button
                size="compact"
                autoWidth
                tone="secondary"
                onClick={() => setSelectedIds(prev => togglePageSelection(prev, pageIds, !selectionScope.allOnPageSelected))}
              >
                {selectionScope.allOnPageSelected ? `Bỏ chọn trang này (${pageIds.length})` : `Chọn trang này (${pageIds.length})`}
              </Button>
              {selectionScope.selectedAcrossPages > 0 && (
                <>
                  <Badge
                    tone="info"
                    label={`Trang này: ${selectionScope.selectedOnPage}/${selectionScope.pageCount} · Tổng qua các trang: ${selectionScope.selectedAcrossPages}`}
                  />
                  <Button size="compact" tone="text" autoWidth onClick={() => setSelectedIds(new Set())}>
                    Bỏ chọn tất cả
                  </Button>
                </>
              )}
            </div>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <label htmlFor="pkg-page-size">Dòng/trang:</label>
              <select id="pkg-page-size" value={pageSize} onChange={e => { setPageSize(Number(e.target.value)); setPage(1) }}>
                <option value={5}>5</option>
                <option value={10}>10</option>
                <option value={20}>20</option>
              </select>
            </div>
          </div>

          <DataTable label="Danh sách gói áp dụng cho chuyến" headers={['Chọn', 'Tên gói', 'Trạng thái', ...(allowed ? ['Thao tác'] : [])]}>
            {paged.items.map(v => (
              <tr key={v.cruiseTourPackageId}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`Chọn gói ${v.packageName}`}
                    checked={selectedIds.has(v.cruiseTourPackageId)}
                    onChange={e => setSelectedIds(prev => togglePageSelection(prev, [v.cruiseTourPackageId], e.target.checked))}
                  />
                </td>
                <td><strong>{v.packageName}</strong></td>
                <td>
                  <Badge label={v.active ? 'Đang áp dụng' : 'Đã ngừng áp dụng'} tone={v.active ? 'success' : 'neutral'} />
                </td>
                {allowed && (
                  <td>
                    <DepartureCommand
                      key={v.cruiseTourPackageId}
                      label="Gỡ gói"
                      tone="danger"
                      permissions={['CRUISE_UPDATE_DRAFT']}
                      run={() => api.removePackage(cruiseId, v.tourPackageId)}
                      onChanged={refresh}
                      explanation="Gỡ liên kết gói với chuyến khởi hành này; không xóa gói trong danh mục."
                    />
                  </td>
                )}
              </tr>
            ))}
          </DataTable>

          {paged.totalPages > 1 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '8px' }}>
              <span>Hiển thị {paged.startIndex}–{paged.endIndex} / {paged.totalItems} gói</span>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <Button size="compact" autoWidth tone="secondary" disabled={paged.page <= 1} onClick={() => setPage(paged.page - 1)}>Trước</Button>
                <span>Trang {paged.page}/{paged.totalPages}</span>
                <Button size="compact" autoWidth tone="secondary" disabled={paged.page >= paged.totalPages} onClick={() => setPage(paged.page + 1)}>Sau</Button>
              </div>
            </div>
          )}
        </>
      )}

      {linked.data && linked.data.length === 0 && <Empty title="Chưa có gói nào được gán cho chuyến khởi hành này" />}
      {linked.data && linked.data.length > 0 && filteredLinks.length === 0 && (
        <Empty title="Không có gói nào khớp với bộ lọc hiện tại" />
      )}

      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginTop: '12px' }}>
        {allowed && (
          <Button size="compact" autoWidth onClick={() => setDrawerOpen(true)}>
            + Gán gói cho chuyến khởi hành
          </Button>
        )}
        <Button tone="text" size="compact" autoWidth onClick={linked.retry}>
          Tải lại gói áp dụng
        </Button>
      </div>

      {!allowed && (
        <Notice title="Phần việc của Quản lý lịch trình">
          Liên kết gói legacy chỉ áp dụng cho Quản lý lịch trình khi chuyến chưa dùng Gói du thuyền thống nhất.
        </Notice>
      )}

      {drawerOpen && allowed && (
        <Modal
          variant="drawer"
          title="Gán gói cho chuyến khởi hành"
          description="Chỉ tạo liên kết gói cho chuyến nháp; không tự xác nhận mở bán hoặc thay đổi giá/snapshot thương mại."
          onClose={() => setDrawerOpen(false)}
          footer={
            <Button tone="secondary" onClick={() => setDrawerOpen(false)}>
              Đóng
            </Button>
          }
        >
          <ReadState {...options} />
          <Field htmlFor="departure-package-choice" label="Gói dịch vụ đang hoạt động">
            <select
              id="departure-package-choice"
              value={selected}
              disabled={options.loading || Boolean(options.error) || linked.loading || Boolean(linked.error)}
              onChange={e => setSelected(e.target.value)}
            >
              <option value="">Chọn gói để áp dụng ({availableToAssign.length} khả dụng)</option>
              {availableToAssign.map(v => (
                <option key={v.id} value={v.id}>
                  {v.code} · {v.name}
                </option>
              ))}
            </select>
          </Field>
          <div style={{ marginTop: '12px' }}>
            <DepartureCommand
              label="Xác nhận gán gói cho chuyến khởi hành"
              permissions={['CRUISE_UPDATE_DRAFT']}
              disabled={!chosen || exists || !linked.data || Boolean(options.error) || options.loading || linked.loading || Boolean(linked.error)}
              run={() => api.assignPackage(cruiseId, selected)}
              onChanged={refresh}
              explanation="Gán gói cho chuyến khởi hành không tự xác nhận mở bán hoặc giữ chỗ cho hành khách."
            />
          </div>
        </Modal>
      )}
    </Panel>
  )
}
