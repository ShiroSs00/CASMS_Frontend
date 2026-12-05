import { useCallback } from 'react'
import { useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { DataTable, Empty, Panel } from '@/shared/ui'
import { crmV3Api, programGroups, type CrmRead, type ProgramResults, type SupplyCosts, type SupplySelection } from '../api/crm-v3-api'
import { formatDecimal, formatMoney, supplyComponents } from '../model/crm-v3-economics'
import { CrmReadFeedback } from './CrmEconomics'
import styles from './CrmV3.module.css'

export function CrmV3SupplySummary({ cruiseId, refreshKey, costs, program, detailsOpen, onDetailsChange }: {
  cruiseId: string; refreshKey: string; costs: CrmRead<SupplyCosts>; program: CrmRead<ProgramResults>
  detailsOpen: boolean; onDetailsChange: (value: boolean) => void
}) {
  const access = useSessionAccess()
  const canReadSuppliers = detailsOpen && access.has('SUPPLIER_READ')
  const selectionKey = `crm-service-supply:${cruiseId}`
  const selections = useReadQuery(`${selectionKey}:${refreshKey}:${detailsOpen}`,
    useCallback(signal => detailsOpen ? crmV3Api.serviceSupply(cruiseId, signal) : Promise.resolve(null), [cruiseId, detailsOpen]), selectionKey)
  const suppliers = useReadQuery(`crm-supplier-names:${canReadSuppliers}`,
    useCallback(signal => canReadSuppliers ? crmV3Api.supplierNames(signal) : Promise.resolve(null), [canReadSuppliers]), 'crm-supplier-names')
  const data = costs.data
  const names = new Map((suppliers.data ?? []).map(row => [row.supplierId, row.supplierName]))
  const programs = programGroups.map(([kind]) => new Map((program.data?.[kind].rows ?? []).map(row => [row.id, row.name])))
  const active = selections.data?.filter(row => row.status === 'DRAFT' || row.status === 'CONFIRMED') ?? []
  const cancelled = selections.data?.filter(row => row.status === 'CANCELLED') ?? []
  const other = selections.data?.filter(row => !['CANCELLED', 'DRAFT', 'CONFIRMED'].includes(row.status)) ?? []

  function selectionTable(rows: SupplySelection[], label: string) {
    return <DataTable label={label} headers={['Chương trình', 'Nhà cung cấp', 'Số lượng', 'Đơn giá vốn', 'Cấu phần', 'Trạng thái']} numericColumns={[2, 3]}>
      {rows.map(row => {
        const name = row.activityId ? programs[0].get(row.activityId)
          : row.excursionId ? programs[1].get(row.excursionId) : row.serviceScheduleId ? programs[2].get(row.serviceScheduleId) : undefined
        const engagement = row.engagementType === 'LONG_TERM' ? 'Dài hạn' : row.engagementType === 'SHORT_TERM' ? 'Ngắn hạn' : 'Chưa xác minh hình thức hợp tác'
        return <tr key={row.assignmentId}>
          <th scope="row">{name ?? 'Chưa xác minh tên chương trình'}<p className={styles.muted}>
            {row.excursionId ? 'Tour trên bờ' : row.activityId ? 'Hoạt động trên tàu' : 'Dịch vụ'}
          </p></th>
          <td>{(row.supplierId ? names.get(row.supplierId) : null) ?? 'Chưa xác minh tên nhà cung cấp'}<p>{engagement}</p>
            {row.offeringId && <p className={styles.muted}>Đã chọn nguồn cung</p>}
            {row.stationId && <p className={styles.muted}>Đã gắn điểm phục vụ</p>}</td>
          <td>{formatDecimal(row.quantity, row.unit ?? '')}</td>
          <td>{row.currency ? formatMoney(row.unitCost, row.currency) : 'Chưa có dữ liệu'}</td>
          <td>{row.costComponent && supplyComponents[row.costComponent] || 'Chưa xác định'}</td>
          <td>{row.status === 'CONFIRMED' ? 'Đã xác nhận' : row.status === 'DRAFT' ? 'Dự kiến' : row.status === 'CANCELLED' ? 'Đã hủy' : 'Chưa xác định'}</td>
        </tr>
      })}
    </DataTable>
  }

  return <Panel title="Giá vốn nguồn cung">
    <div className={styles.section}>
      <CrmReadFeedback query={costs} label="giá vốn nguồn cung" />
      {data && <>
        <p>{data.status === 'NO_SELECTIONS' ? 'Chưa có lựa chọn nguồn cung'
          : data.status === 'INCOMPLETE' ? `${data.missingPriceCount} lựa chọn còn thiếu giá vốn` : 'Đã có giá vốn cho các lựa chọn hiện hành'}</p>
        {data.totals.length > 0 && <DataTable label="Giá vốn theo cấu phần và tiền tệ" headers={['Cấu phần chi phí', 'Tiền tệ', 'Giá vốn', 'Số lựa chọn']} numericColumns={[2, 3]}>
          {data.totals.map(row => <tr key={`${row.component}:${row.currency}`}>
            <th scope="row">{supplyComponents[row.component] ?? 'Chưa xác định cấu phần'}</th><td>{row.currency}</td>
            <td>{formatMoney(row.amount, row.currency)}</td><td>{formatDecimal(row.assignments)}</td>
          </tr>)}
        </DataTable>}
      </>}
      <details open={detailsOpen} onToggle={event => onDetailsChange(event.currentTarget.open)}>
        <summary>Chi tiết nguồn cung chương trình</summary>
        {detailsOpen && <>
          <CrmReadFeedback query={selections} label="lựa chọn nguồn cung" />
          {canReadSuppliers && <CrmReadFeedback query={suppliers} label="tên nhà cung cấp" />}
          {program.loading && <p role="status">Đang đối chiếu tên chương trình…</p>}
          {active.length ? selectionTable(active, 'Nguồn cung đang áp dụng hoặc dự kiến')
            : selections.data && !selections.error && <Empty title="Chưa ghi nhận lựa chọn nguồn cung hiện hành" />}
          {cancelled.length > 0 && <details><summary>Lựa chọn đã hủy ({cancelled.length})</summary>{selectionTable(cancelled, 'Nguồn cung đã hủy')}</details>}
          {other.length > 0 && <details><summary>Lựa chọn chưa xác định trạng thái ({other.length})</summary>{selectionTable(other, 'Nguồn cung chưa xác định trạng thái')}</details>}
        </>}
      </details>
    </div>
  </Panel>
}
