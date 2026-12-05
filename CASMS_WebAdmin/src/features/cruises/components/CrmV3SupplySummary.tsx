import { useCallback } from 'react'
import { useReadQuery } from '@/shared/api'
import { DataTable, Empty, Panel } from '@/shared/ui'
import { crmV3Api } from '../api/crm-v3-api'
import { formatDecimal, formatMoney, supplyComponents } from '../model/crm-v3-economics'
import { CrmReadFeedback } from './CrmEconomics'
import styles from './CrmV3.module.css'

const summaryStatus = { AVAILABLE: 'Đã có giá vốn', INCOMPLETE: 'Còn lựa chọn thiếu giá vốn', NO_SELECTIONS: 'Chưa có lựa chọn nguồn cung' }
const selectionStatus: Record<string, string> = { DRAFT: 'Đã chọn dự kiến', CONFIRMED: 'Đã xác nhận', CANCELLED: 'Đã hủy' }

export function CrmV3SupplySummary({ cruiseId, refreshKey }: { cruiseId: string; refreshKey: string }) {
  const costsKey = `crm-supply-costs:${cruiseId}`
  const selectionKey = `crm-service-supply:${cruiseId}`
  const costs = useReadQuery(`${costsKey}:${refreshKey}`, useCallback(signal => crmV3Api.supplyCosts(cruiseId, signal), [cruiseId]), costsKey)
  const selections = useReadQuery(`${selectionKey}:${refreshKey}`, useCallback(signal => crmV3Api.serviceSupply(cruiseId, signal), [cruiseId]), selectionKey)
  const data = costs.data

  return <Panel title="Kết quả và giá vốn nguồn cung">
    <div className={styles.section}>
      <CrmReadFeedback query={costs} label="giá vốn nguồn cung" />
      {data && <>
        <p>{summaryStatus[data.status] ?? 'Chưa xác định trạng thái giá vốn'} · {formatDecimal(data.missingPriceCount)} lựa chọn thiếu giá</p>
        {data.totals.length > 0 && <DataTable label="Giá vốn theo cấu phần và tiền tệ" headers={['Cấu phần chi phí', 'Tiền tệ', 'Giá vốn', 'Số lựa chọn']} numericColumns={[2, 3]}>
          {data.totals.map(row => <tr key={`${row.component}:${row.currency}`}>
            <th scope="row">{supplyComponents[row.component] ?? 'Chưa xác định cấu phần'}</th><td>{row.currency}</td>
            <td>{formatMoney(row.amount, row.currency)}</td><td>{formatDecimal(row.assignments)}</td>
          </tr>)}
        </DataTable>}
      </>}
      <h3>Nguồn cung chương trình do ASM chọn</h3>
      <CrmReadFeedback query={selections} label="kết quả lựa chọn nguồn cung" />
      {selections.data && (selections.data.length ? <DataTable label="Nguồn cung phục vụ chương trình"
        headers={['Nội dung phục vụ', 'Số lượng', 'Đơn giá vốn', 'Cấu phần chi phí', 'Trạng thái']} numericColumns={[1, 2]}>
        {selections.data.map(row => <tr key={row.assignmentId}>
          <th scope="row">{row.excursionId ? 'Tour trên bờ' : row.activityId ? 'Hoạt động trên tàu' : 'Dịch vụ'}</th>
          <td>{formatDecimal(row.quantity, row.unit ?? '')}</td>
          <td>{row.currency ? formatMoney(row.unitCost, row.currency) : 'Chưa có dữ liệu'}</td>
          <td>{row.costComponent && supplyComponents[row.costComponent] || 'Chưa nhập'}</td>
          <td>{selectionStatus[row.status] ?? 'Chưa xác định'}</td>
        </tr>)}
      </DataTable> : <Empty title="Chưa ghi nhận nguồn cung cho chương trình" />)}
    </div>
  </Panel>
}
