import { useId, useState } from 'react'
import { Badge, Button, DataTable, Empty, Field, ListFooter, Loading, Notice, Panel } from '@/shared/ui'
import { journeyTime } from '@/shared/lib/journey-time'
import { formatDecimal } from '../model/crm-v3-economics'
import type { CompletionIssue } from '../api/asm-v3-api'
import { componentLabel, estimatedSupplyAmount, formatSupplyAmount, longTermStationSummary, selectionKind, selectionOccurrenceId,
  supplyKindLabels, supplyStatusLabels, type ServiceSupplySelection, type SupplyOccurrence } from '../model/service-supply'
import styles from './ServiceSupply.module.css'

export function ProgramSupplyWorkspace({ rows, occurrences, suppliers = [], issues = [], loading, error, stale, onRefresh, onOpen, compact = false }: {
  rows: ServiceSupplySelection[]; occurrences: SupplyOccurrence[]; suppliers?: readonly { id: string; name: string }[]
  issues?: CompletionIssue[] | null; loading: boolean; error: Error | null; stale: boolean; compact?: boolean
  onRefresh: () => void; onOpen?: (target: SupplyOccurrence) => void
}) {
  const id = useId()
  const [expanded, setExpanded] = useState(false)
  const [search, setSearch] = useState(''), [kind, setKind] = useState('ALL'), [status, setStatus] = useState('CURRENT')
  const [page, setPage] = useState(1)
  const occurrenceFor = (row: ServiceSupplySelection) => occurrences.find(item => item.kind === selectionKind(row) && item.id === selectionOccurrenceId(row))
  const supplierNames = new Map(suppliers.map(item => [item.id, item.name]))
  const supplierFor = (row: ServiceSupplySelection) => row.supplierId ? supplierNames.get(row.supplierId) : undefined
  const filtered = !compact || expanded ? rows.filter(row => (kind === 'ALL' || selectionKind(row) === kind)
    && (status === 'ALL' || (status === 'CURRENT' ? ['DRAFT', 'CONFIRMED'].includes(row.status)
      : status === 'UNKNOWN' ? !['DRAFT', 'CONFIRMED', 'CANCELLED'].includes(row.status) : row.status === status))
    && `${occurrenceFor(row)?.name ?? ''} ${supplierFor(row) ?? ''} ${row.offeringId ?? ''} ${row.assignmentId}`.toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi'))) : []
  const pages = Math.max(1, Math.ceil(filtered.length / 10)), currentPage = Math.min(page, pages)
  const missing = new Map<string, CompletionIssue>()
  for (const issue of issues ?? []) {
    if ((issue.code === 'V3_PROGRAM_SUPPLY_REQUIRED' || issue.code === 'V3_INTERNAL_GUIDANCE_INVALID') && issue.id) {
      missing.set(`${issue.kind}:${issue.id}:${issue.code}`, issue)
    }
  }
  const summary = issues === null ? 'Đang đối chiếu điều kiện nguồn cung' : missing.size
    ? `${missing.size} chương trình cần nguồn cung hoặc hướng dẫn nội bộ` : 'Không có yêu cầu bổ sung nguồn cung khi bàn giao'
  const visibleIssues = compact
    ? Array.from(missing.values())
    : (issues ?? []).filter(item => item.code === 'V3_PROGRAM_SUPPLY_REQUIRED' || item.code === 'V3_INTERNAL_GUIDANCE_INVALID')
  const table = (!compact || expanded) && <>
    {visibleIssues.length > 0 && <Notice title={compact ? 'Chương trình cần nguồn cung' : `Còn ${visibleIssues.length} điều kiện nguồn cung từ hệ thống`} tone="warning"><ul>{visibleIssues.map((issue, index) => {
      const target = occurrences.find(item => item.kind === issue.kind && item.id === issue.id)
      return <li key={`${issue.kind}:${issue.id}:${index}`}>{target?.name ? `${target.name}: ` : ''}{issue.message} {target && onOpen && <Button size="compact" tone="secondary" disabled={stale} onClick={() => onOpen(target)}>Kiểm tra nguồn cung</Button>}</li>
    })}</ul></Notice>}
    <div className={styles.toolbar}>
      <Field htmlFor={`${id}-search`} label="Tìm nguồn cung"><input id={`${id}-search`} type="search" value={search} onChange={event => { setSearch(event.target.value); setPage(1) }}/></Field>
      <Field htmlFor={`${id}-kind`} label="Loại chương trình"><select id={`${id}-kind`} value={kind} onChange={event => { setKind(event.target.value); setPage(1) }}><option value="ALL">Tất cả</option>{Object.entries(supplyKindLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
      <Field htmlFor={`${id}-status`} label="Lịch sử và trạng thái"><select id={`${id}-status`} value={status} onChange={event => { setStatus(event.target.value); setPage(1) }}><option value="CURRENT">Nguồn cung hiện hành</option><option value="ALL">Tất cả, gồm lịch sử</option>{Object.entries(supplyStatusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}<option value="UNKNOWN">Chưa xác định trạng thái</option></select></Field>
      <Button tone="secondary" disabled={loading} onClick={onRefresh}>Làm mới tổng quan</Button>
    </div>
    {loading && <Loading label="Đang đọc nguồn cung chương trình…"/>}
    {error && <Notice title="Chưa xác minh được tổng quan nguồn cung" tone="error">{error.message}<Button tone="secondary" onClick={onRefresh}>Thử lại</Button></Notice>}
    {stale && !loading && <p role="status">Dữ liệu đang cần đối chiếu lại. Các thao tác ghi bị khóa.</p>}
    {!loading && !error && (!filtered.length ? <Empty title="Không có lựa chọn nguồn cung khớp bộ lọc"/> : <>
      <DataTable label="Nguồn cung của ba loại chương trình" headers={['Chương trình', 'Đối tác / offering', 'Số lượng cung ứng', 'Đơn giá vốn', 'Thành tiền dự kiến', 'Cấu phần', 'Trạng thái', 'Chi tiết']} numericColumns={[2, 3, 4]}>
        {filtered.slice((currentPage - 1) * 10, currentPage * 10).map(row => {
          const occurrence = occurrenceFor(row), type = selectionKind(row)
          return <tr key={row.assignmentId}>
            <th scope="row"><span>{occurrence?.name ?? 'Chương trình không còn trong nguồn đọc hiện tại'}</span><p className={styles.secondary}>{type ? supplyKindLabels[type] : 'Chưa xác minh loại chương trình'}</p>
              {occurrence?.startsAt && <p>{journeyTime(occurrence.startsAt, occurrence.timeZoneId ?? undefined)}{occurrence.endsAt ? ` – ${journeyTime(occurrence.endsAt, occurrence.timeZoneId ?? undefined)}` : ''}</p>}</th>
            <td>{supplierFor(row) ?? (compact ? 'Chưa xác minh tên nhà cung cấp' : 'Chưa có tên đối tác trong nguồn đọc hiện tại')}<p className={styles.secondary}>{longTermStationSummary(row.engagementType, row.stationId) ?? 'Chưa có dữ liệu'}</p>
              {!compact && <details><summary>Tham chiếu offering và lựa chọn</summary><p className={styles.identifier}>Offering: {row.offeringId ?? 'Chưa có tham chiếu'}<br/>Đối tác: {row.supplierId ?? 'Chưa có tham chiếu'}<br/>Lựa chọn: {row.assignmentId}{row.stationId ? <><br/>Điểm phục vụ: {row.stationId}</> : null}<br/>Trạng thái đã nhận: {row.status}</p></details>}
            </td>
            <td>{formatDecimal(row.quantity, row.unit ?? '')}</td><td>{formatSupplyAmount(row.unitCost, row.currency)}</td><td>{estimatedSupplyAmount(row.quantity, row.unitCost, row.currency)}</td>
            <td>{componentLabel(row.costComponent)}</td><td><Badge label={supplyStatusLabels[row.status] ?? 'Chưa xác định'} tone={row.status === 'CONFIRMED' ? 'success' : 'neutral'}/></td>
            <td>{occurrence && onOpen && row.status !== 'CANCELLED' ? <Button tone="secondary" size="compact" disabled={stale} onClick={() => onOpen(occurrence)}>Xem nguồn cung</Button> : row.status === 'CANCELLED' ? 'Lịch sử · chỉ xem' : 'Chỉ xem'}</td>
          </tr>
        })}
      </DataTable>
      <ListFooter summary={`${filtered.length} lựa chọn · Trang ${currentPage}/${pages}`}><div className={styles.actions}><Button tone="secondary" size="compact" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}>Trước</Button><Button tone="secondary" size="compact" disabled={currentPage >= pages} onClick={() => setPage(currentPage + 1)}>Sau</Button></div></ListFooter>
    </>)}
  </>
  if (compact) return <details className={styles.workspace} onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary className={styles.summary}><strong>Tổng quan nguồn cung</strong><span>{summary}</span></summary>
    {expanded && <div className={styles.form}>{table}</div>}
  </details>
  const counts = (['SERVICE', 'ACTIVITY', 'SHORE'] as const).map(type => ({ type,
    count: new Set(rows.filter(row => selectionKind(row) === type && ['DRAFT', 'CONFIRMED'].includes(row.status)).map(selectionOccurrenceId)).size }))
  return <Panel title="Tổng quan nguồn cung chương trình" subtitle="Giá vốn được giữ theo từng lựa chọn. Sức chứa khách và số lượng cung ứng là hai thông tin riêng." className={styles.workspace}>
    <p>{loading||error||stale?'Chưa xác minh số chương trình đã chọn nguồn cung.':`${counts.map(item => `${supplyKindLabels[item.type]}: ${item.count}`).join(' · ')} đã chọn nguồn cung`}</p>
    {table}
    <p>Giá vốn không thay thế giá bán. Tổng dự kiến chưa được cộng vào dự báo kinh tế; giữ riêng từng tiền tệ và cấu phần chi phí.</p>
  </Panel>
}
