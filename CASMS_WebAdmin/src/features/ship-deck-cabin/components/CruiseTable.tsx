import { domainStatus } from '@/shared/i18n/business-copy'
import { DataTable, Empty } from '@/shared/ui'
import { formatDate, type CruisePreview } from '../model/types'

export function CruiseTable({ rows, label = 'Các chuyến bị ảnh hưởng' }: { rows: CruisePreview[]; label?: string }) {
  return rows.length ? <DataTable label={label} headers={['Mã chuyến', 'Hành trình', 'Thời gian', 'Trạng thái']}>
    {rows.map((row) => <tr key={row.id}><td>{row.code}</td><td>{row.name}</td><td>{formatDate(row.departure)} → {formatDate(row.returnAt)}</td><td>{domainStatus('cruise',row.status)}</td></tr>)}
  </DataTable> : <Empty title="Không có chuyến bị ảnh hưởng trong khoảng thời gian đã chọn" />
}
