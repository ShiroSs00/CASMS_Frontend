import { useCallback } from 'react'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Button, DataTable, Notice, Panel } from '@/shared/ui'
import { crmV3Api, programGroups, type CrmRead, type ProgramResults, type SupplyCosts } from '../api/crm-v3-api'
import { formatDecimal, formatMoney, supplyComponents } from '../model/crm-v3-economics'
import type { SupplyOccurrence } from '../model/service-supply'
import { CrmReadFeedback } from './CrmEconomics'
import { ProgramSupplyWorkspace } from './ProgramSupplyWorkspace'
import styles from './CrmV3.module.css'

type SupplyReferences = { suppliers: { id: string; name: string }[]; stops: { id: string; timeZoneId?: string | null }[] }

/** Costs/programs stay owned by the commercial parent; only selection details load here. */
export function CrmV3SupplySummary({ cruiseId, refreshKey, costs, program, detailsOpen, onDetailsChange, onSupplyRefreshed }: {
  cruiseId: string; refreshKey: string; costs: CrmRead<SupplyCosts>; program: CrmRead<ProgramResults>
  detailsOpen: boolean; onDetailsChange: (value: boolean) => void; onSupplyRefreshed?: () => void
}) {
  const access = useSessionAccess()
  const canReadSuppliers = detailsOpen && access.has('SUPPLIER_READ')
  const selectionKey = `crm-service-supply:${cruiseId}`
  const selections = useReadQuery(`${selectionKey}:${refreshKey}:${detailsOpen}`,
    useCallback(signal => detailsOpen ? crmV3Api.serviceSupply(cruiseId, signal) : Promise.resolve(null), [cruiseId, detailsOpen]), selectionKey)
  const suppliers = useReadQuery(`crm-supplier-names:${canReadSuppliers}`,
    useCallback(signal => canReadSuppliers ? crmV3Api.supplierNames(signal) : Promise.resolve(null), [canReadSuppliers]), 'crm-supplier-names')
  // Unique reference read supplies port timezones and names when SUPPLIER_READ is not granted.
  // No duplicate supply-costs, activities, excursions or serving-windows requests.
  const referenceKey = `crm-supply-references:${cruiseId}`
  const references = useReadQuery(`${referenceKey}:${refreshKey}:${detailsOpen}`, useCallback(async signal => {
    if (!detailsOpen) return null
    const value = await apiRequest<SupplyReferences>(`/cruise-plans/${encodeURIComponent(cruiseId)}/program-options`, { signal })
    if (!value || !Array.isArray(value.suppliers) || !value.suppliers.every(row => row && typeof row.id === 'string' && typeof row.name === 'string')
      || !Array.isArray(value.stops) || !value.stops.every(row => row && typeof row.id === 'string'
        && (row.timeZoneId == null || typeof row.timeZoneId === 'string'))) throw new ApiError('Chưa xác minh được đối tác và múi giờ chương trình.', 502)
    return value
  }, [cruiseId, detailsOpen]), referenceKey)
  const names = new Map((references.data?.suppliers ?? []).map(row => [row.id, row.name]))
  for (const row of suppliers.data ?? []) names.set(row.supplierId, row.supplierName)
  const occurrences: SupplyOccurrence[] = programGroups.flatMap(([kind]) => (program.data?.[kind].rows ?? []).map(row => {
    const zone = references.data?.stops.find(stop => stop.id === row.cruiseStopId)?.timeZoneId
    const timeVerified = kind !== 'excursions' && !row.cruiseStopId || Boolean(zone)
    return { ...row, kind: kind === 'activities' ? 'ACTIVITY' : kind === 'excursions' ? 'SHORE' : 'SERVICE',
      startsAt: timeVerified ? row.startsAt : undefined, endsAt: timeVerified ? row.endsAt : undefined, timeZoneId: zone }
  }))
  const data = costs.data
  return <Panel title="Giá vốn nguồn cung">
    <div className={styles.section}>
      <CrmReadFeedback query={costs} label="giá vốn nguồn cung" />
      {data && <>
        <p>{data.status === 'NO_SELECTIONS' ? 'Chưa có lựa chọn nguồn cung'
          : data.status === 'INCOMPLETE' ? `${data.missingPriceCount} lựa chọn còn thiếu giá vốn` : 'Đã có giá vốn cho các lựa chọn hiện hành'}</p>
        {data.status === 'INCOMPLETE' && <p>Tổng hiện có chỉ gồm các lựa chọn đủ dữ liệu giá vốn. Đây là dữ liệu một phần, chưa phải toàn bộ chi phí nguồn cung.</p>}
        <p>Giữ riêng từng tiền tệ và cấu phần; chi phí trọn gói đã bao gồm nhân công. Máy chủ tổng hợp giá vốn nguồn cung VND vào dự báo kinh tế chuyến (trả thiếu dữ liệu nếu thiếu giá hoặc khác tiền tệ); chi phí nhân lực thuê ngoài được theo dõi riêng ở mục Nhân lực thuê ngoài.</p>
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
          <CrmReadFeedback query={program} label="tên chương trình" />
          <CrmReadFeedback query={references} label="tham chiếu đối tác và múi giờ" />
          {programGroups.map(([kind, label]) => program.data?.[kind].error && <Notice key={kind} title={`Chưa xác minh được ${label.toLocaleLowerCase('vi')}`} tone="warning">
            {program.data[kind].error?.message}<Button tone="secondary" size="compact" onClick={program.retry}>Đọc lại tên chương trình</Button>
          </Notice>)}
          <ProgramSupplyWorkspace rows={selections.data ?? []} occurrences={occurrences} suppliers={Array.from(names, ([id, name]) => ({ id, name }))}
            loading={selections.loading || selections.refreshing} error={selections.error} stale={selections.stale || program.stale || references.stale}
            onRefresh={() => { selections.retry(); suppliers.retry(); references.retry(); costs.retry(); program.retry(); onSupplyRefreshed?.() }}/>
        </>}
      </details>
    </div>
  </Panel>
}
