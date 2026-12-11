import { useCallback } from 'react'
import { useReadQuery } from '@/shared/api'
import { DataTable, Empty, Panel } from '@/shared/ui'
import { crmV3Api, type SupplyCosts } from '../api/crm-v3-api'
import { formatDecimal, formatMoney, supplyComponents } from '../model/crm-v3-economics'
import { CrmReadFeedback, type SharedQuery } from './CrmEconomics'
import { CrmEconomicsCostBreakdown } from './CrmEconomicsCostBreakdown'
import styles from './CrmV3.module.css'

const selectionStatus: Record<string, string> = { DRAFT: 'Đã chọn dự kiến', CONFIRMED: 'Đã xác nhận', CANCELLED: 'Đã hủy' }

export function CrmV3SupplySummary({
  cruiseId,
  refreshKey,
  providedCosts,
}: {
  cruiseId: string
  refreshKey: string
  providedCosts?: SharedQuery<SupplyCosts>
}) {
  const costsKey = `crm-supply-costs:${cruiseId}`
  const selectionKey = `crm-service-supply:${cruiseId}`
  const fallbackCosts = useReadQuery(
    `${costsKey}:${refreshKey}:${Boolean(providedCosts)}`,
    useCallback(signal => (providedCosts ? Promise.resolve(null) : crmV3Api.supplyCosts(cruiseId, signal)), [cruiseId, providedCosts]),
    costsKey,
  )
  const costs = providedCosts ?? fallbackCosts
  const selections = useReadQuery(`${selectionKey}:${refreshKey}`, useCallback(signal => crmV3Api.serviceSupply(cruiseId, signal), [cruiseId]), selectionKey)
  const data = costs.data

  return <Panel title="Kết quả và giá vốn nguồn cung">
    <div className={styles.section}>
      <CrmReadFeedback query={costs} label="giá vốn nguồn cung" />
      {data && <CrmEconomicsCostBreakdown data={data} />}
      <h3>Nguồn cung chương trình do Quản lý dịch vụ lựa chọn</h3>
      <CrmReadFeedback query={selections} label="kết quả lựa chọn nguồn cung" />
      {selections.data && (selections.data.length ? <DataTable label="Nguồn cung phục vụ chương trình"
        headers={['Nội dung phục vụ', 'Số lượng', 'Đơn giá vốn', 'Cấu phần chi phí', 'Trạng thái']} numericColumns={[1, 2]}>
        {selections.data.map(row => <tr key={row.assignmentId}>
          <th scope="row">{row.excursionId ? 'Tour trên bờ' : row.activityId ? 'Hoạt động trên tàu' : 'Dịch vụ'}</th>
          <td className={styles.number}>{formatDecimal(row.quantity, row.unit ?? '')}</td>
          <td className={styles.number}>{row.currency ? formatMoney(row.unitCost, row.currency) : 'Chưa có dữ liệu'}</td>
          <td>{row.costComponent && supplyComponents[row.costComponent] || 'Chưa nhập'}</td>
          <td>{selectionStatus[row.status] ?? 'Chưa xác định'}</td>
        </tr>)}
      </DataTable> : <Empty title="Chưa ghi nhận nguồn cung cho chương trình" />)}
    </div>
  </Panel>
}
