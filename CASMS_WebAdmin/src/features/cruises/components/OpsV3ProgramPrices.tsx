import { DataTable, Notice } from '@/shared/ui'
import { journeyTime } from '@/shared/lib/journey-time'
import { formatMoney } from '../model/crm-v3-economics'
import { snapshotProgramPrices } from '../model/ops-v3-review'

const kindLabels = { SERVICE: 'Dịch vụ', ACTIVITY: 'Hoạt động trên tàu', SHORE: 'Tour bờ' }
const units: Record<string, string> = { PERSON: 'Người', ITEM: 'Mặt hàng', SESSION: 'Lần phục vụ', PACKAGE: 'Gói', HOUR: 'Giờ' }
function time(value: string | null, zone: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Chưa xác minh thời gian'
  try { return journeyTime(value, zone ?? 'UTC') + (zone ? '' : ' UTC') } catch { return journeyTime(value, 'UTC') + ' UTC' }
}
export function OpsV3ProgramPrices({ snapshot }: { snapshot: unknown }) {
  const evidence = snapshotProgramPrices(snapshot)
  if (!evidence) return <p>Bản đã gửi chưa có mục giá bán chương trình V3.</p>
  return <section aria-label="Giá bán chương trình trong bản đã gửi">
    <h3>Giá bán chương trình trong bản đã gửi</h3>
    {!!evidence.invalid && <Notice title="Một số giá bán chưa xác minh được" tone="warning">Kiểm tra dữ liệu giá trong bản đã gửi.</Notice>}
    {evidence.prices.length > 0 ? <DataTable label="Giá bán chương trình V3" headers={['Chương trình','Loại','Thời gian','Giá bán','Đơn vị','Lý do điều chỉnh']} numericColumns={[3]}>
      {evidence.prices.map(row => <tr key={row.id}>
        <th scope="row">{row.name ?? 'Chưa xác minh tên chương trình'}</th><td>{kindLabels[row.kind]}</td>
        <td>{time(row.startsAt, row.zone)}{row.endsAt && <> – {time(row.endsAt, row.zone)}</>}</td>
        <td>{row.amount !== null && row.currency && /^[A-Z]{3}$/.test(row.currency) ? formatMoney(row.amount, row.currency) : 'Chưa xác minh giá'}</td>
        <td>{row.unit ? units[row.unit] ?? row.unit : 'Chưa xác minh'}</td><td>{row.reason ?? '—'}</td>
      </tr>)}
    </DataTable> : evidence.invalid === 0 && <p>Không có giá bán chương trình trong bản đã gửi.</p>}
  </section>
}
