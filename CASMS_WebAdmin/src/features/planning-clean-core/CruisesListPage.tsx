import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import {
  Badge,
  Button,
  DataTable,
  Empty,
  EntityIdentity,
  ListFilters,
  Loading,
  Notice,
  PageHeader,
  Panel,
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  CRUISE_STATUS_LABELS,
  SALE_STATE_LABELS,
  formatVnDateTime,
  listCruises,
  type CruiseDetail,
  type CruiseStatus,
} from './planning-api'
import styles from './PlanningWorkspace.module.css'

function statusTone(status: CruiseStatus): 'success' | 'warning' | 'error' | 'neutral' {
  if (status === 'APPROVED' || status === 'IN_PROGRESS' || status === 'COMPLETED') return 'success'
  if (status === 'PENDING_APPROVAL') return 'warning'
  if (status === 'CANCELLED') return 'error'
  return 'neutral'
}

export function CruisesListPage({
  actorMode,
}: {
  actorMode: 'cm' | 'asm' | 'ops'
}) {
  const navigate = useNavigate()
  const basePath = actorMode === 'cm' ? '/cm/cruises' : actorMode === 'asm' ? '/asm/cruises' : '/ops/cruises'
  const [cruises, setCruises] = useState<readonly CruiseDetail[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('ALL')

  useEffect(() => {
    const controller = new AbortController()
    listCruises({ signal: controller.signal })
      .then(items => {
        if (!controller.signal.aborted) {
          setCruises(items)
          setError(null)
          setLoading(false)
        }
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách chuyến du thuyền.')
        setLoading(false)
      })
    return () => controller.abort()
  }, [])

  const filtered = cruises.filter(c => {
    const matchesStatus = statusFilter === 'ALL' || c.status === statusFilter
    const q = query.trim().toLowerCase()
    const matchesQuery = !q || c.code.toLowerCase().includes(q) || c.title.toLowerCase().includes(q)
    return matchesStatus && matchesQuery
  })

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
        : 'Xem hồ sơ kế hoạch chuyến du thuyền, phê duyệt hoặc trả lại bản nháp và điều khiển trạng thái mở bán độc lập.'

  return (
    <div className={styles.stack}>
      <PageHeader
        title={title}
        description={description}
        actions={
          actorMode === 'cm' ? (
            <Button type="button" tone="primary" autoWidth onClick={() => navigate('/cm/cruises/new')}>
              Lập chuyến mới
            </Button>
          ) : undefined
        }
      />

      {error && <Notice tone="error" title="Không thể tải danh sách">{error}</Notice>}

      <Panel title={`Danh sách chuyến du thuyền (${filtered.length})`}>
        <div className={styles.stack}>
          <ListFilters
            label="Lọc danh sách chuyến du thuyền"
            actions={
              <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => { setQuery(''); setStatusFilter('ALL') }}>
                Đặt lại
              </Button>
            }
          >
            <input
              type="search"
              aria-label="Tìm chuyến du thuyền"
              placeholder="Tìm theo mã hoặc tên chuyến…"
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
            <select
              aria-label="Lọc theo trạng thái kế hoạch"
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
            >
              <option value="ALL">Tất cả trạng thái</option>
              <option value="DRAFT">Bản nháp</option>
              <option value="PENDING_APPROVAL">Chờ phê duyệt</option>
              <option value="APPROVED">Đã phê duyệt</option>
              <option value="IN_PROGRESS">Đang khởi hành</option>
              <option value="COMPLETED">Đã hoàn thành</option>
              <option value="CANCELLED">Đã hủy</option>
            </select>
          </ListFilters>

          {loading ? (
            <Loading label="Đang tải danh sách chuyến du thuyền…" />
          ) : filtered.length === 0 ? (
            <Empty title="Chưa có chuyến du thuyền nào trong phạm vi hiển thị" />
          ) : (
            <DataTable
              label="Danh sách chuyến du thuyền"
              headers={['Chuyến du thuyền', 'Khởi hành → Trở về', 'Sức chứa', 'Trạng thái kế hoạch', 'Trạng thái bán', 'Ghi chú rà soát', '']}
              numericColumns={[2]}
            >
              {filtered.map(c => (
                <tr key={c.id}>
                  <td className={styles.nowrap}>
                    <EntityIdentity name={c.title} code={c.code} />
                  </td>
                  <td className={styles.nowrap}>
                    {formatVnDateTime(c.departureAt)} → {formatVnDateTime(c.returnAt)}
                  </td>
                  <td className={styles.numericCell}>{c.effectiveMaxPassengers || c.maxPassengers} khách</td>
                  <td className={styles.nowrap}>
                    <Badge label={CRUISE_STATUS_LABELS[c.status]} tone={statusTone(c.status)} />
                  </td>
                  <td className={styles.nowrap}>
                    <Badge label={SALE_STATE_LABELS[c.saleState]} tone={c.saleState === 'OPEN' ? 'success' : 'neutral'} />
                  </td>
                  <td>
                    {c.latestReviewEvent?.decision === 'REJECTED' && c.latestReviewEvent.reason
                      ? `Trả lại: ${c.latestReviewEvent.reason}`
                      : c.blockers.length > 0
                        ? `${c.blockers.length} điểm cần hoàn thiện`
                        : '—'}
                  </td>
                  <td>
                    <Button type="button" tone="primary" size="compact" autoWidth onClick={() => navigate(`${basePath}/${c.id}`)}>
                      {actorMode === 'ops' ? 'Mở hồ sơ' : 'Mở kế hoạch'}
                    </Button>
                  </td>
                </tr>
              ))}
            </DataTable>
          )}
        </div>
      </Panel>
    </div>
  )
}
