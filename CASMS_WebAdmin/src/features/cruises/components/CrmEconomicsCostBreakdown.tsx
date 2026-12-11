import { Badge, DataTable, Empty, Notice, RecordFacts } from '@/shared/ui'
import type { SupplyCosts } from '../api/crm-v3-api'
import { formatDecimal, formatMoney, supplyComponents, supplyCostGroupLabel } from '../model/crm-v3-economics'
import styles from './CrmV3.module.css'

const summaryStatusMeta: Record<SupplyCosts['status'], { label: string; tone: 'success' | 'warning' | 'neutral' }> = {
  AVAILABLE: { label: 'Đã có giá vốn', tone: 'success' },
  INCOMPLETE: { label: 'Còn lựa chọn thiếu giá vốn', tone: 'warning' },
  NO_SELECTIONS: { label: 'Chưa có lựa chọn nguồn cung', tone: 'neutral' },
}

export function CrmEconomicsCostBreakdown({ data }: { data: SupplyCosts }) {
  const statusInfo = summaryStatusMeta[data.status] ?? { label: 'Chưa xác định trạng thái giá vốn', tone: 'neutral' as const }
  const hasGroups = data.costGroups.length > 0
  const hasTotals = data.totals.length > 0

  return (
    <div className={styles.viewsGrid}>
      <div className={styles.econHead}>
        <div className={styles.econTitleGroup}>
          <Badge label={statusInfo.label} tone={statusInfo.tone} />
          <span className={styles.muted}>
            {formatDecimal(data.missingPriceCount)} lựa chọn thiếu giá vốn
          </span>
        </div>
      </div>

      {data.totalCostVnd != null && (
        <RecordFacts entries={[
          ['Tổng chi phí hợp nhất từ hệ thống (VND)', formatMoney(data.totalCostVnd, 'VND')],
        ]} />
      )}

      <p className={styles.muted}>
        Hệ thống tự động tổng hợp chi phí đội nhân lực thuê ngoài, nguyên vật liệu thực đơn (khi chưa nằm trong gói trọn gói), bảo hiểm và nguồn cung hợp lệ vào dự báo kinh tế, đồng thời chống trùng lặp với dòng chi phí nhân công và bảo hiểm thủ công.
      </p>

      {data.status === 'INCOMPLETE' && data.missingPriceCount > 0 && (
        <Notice title="Còn nguồn cung chưa có đủ đơn giá hoặc cấu phần" tone="warning">
          <p>Hiện còn {formatDecimal(data.missingPriceCount)} lựa chọn nguồn cung thiếu đơn giá hoặc cấu phần chi phí. Dự báo kinh tế sẽ ở trạng thái thiếu dữ liệu cho đến khi bổ sung đầy đủ.</p>
        </Notice>
      )}

      {!hasGroups && !hasTotals ? (
        <Empty title="Chưa ghi nhận chi phí nguồn cung hoặc phân nhóm chi phí" />
      ) : (
        <>
          {hasGroups && (
            <div className={styles.section}>
              <h4 className={styles.groupTitle}>Phân nhóm chi phí hợp nhất (VND)</h4>
              <p className={styles.muted}>
                Góc nhìn theo nhóm nghiệp vụ tách riêng cố định và biến đổi bằng VND. Không cộng dồn bảng này với bảng tổng hợp theo cấu phần bên dưới.
              </p>
              <DataTable
                label="Phân nhóm chi phí hợp nhất bằng VND"
                headers={['Nhóm chi phí', 'Số mục', 'Cố định (VND)', 'Biến đổi (VND)', 'Tổng nhóm (VND)']}
                numericColumns={[1, 2, 3, 4]}
              >
                {data.costGroups.map(row => (
                  <tr key={row.group}>
                    <th scope="row">{supplyCostGroupLabel(row.group)}</th>
                    <td className={styles.number}>{formatDecimal(row.items)}</td>
                    <td className={styles.number}>{row.fixedVnd == null ? '—' : formatMoney(row.fixedVnd, 'VND')}</td>
                    <td className={styles.number}>{row.variableVnd == null ? '—' : formatMoney(row.variableVnd, 'VND')}</td>
                    <td className={styles.number}><strong>{formatMoney(row.amountVnd, 'VND')}</strong></td>
                  </tr>
                ))}
              </DataTable>
            </div>
          )}

          {hasTotals && (
            <div className={styles.section}>
              <h4 className={styles.groupTitle}>Tổng hợp nguồn cung theo cấu phần và tiền tệ</h4>
              <p className={styles.muted}>
                Góc nhìn riêng theo cấu phần hợp đồng nhà cung cấp (trọn gói hoặc trực tiếp ngoài nhân công) và nguyên tệ gốc, không quy đổi ngoại tệ phía giao diện.
              </p>
              <DataTable
                label="Giá vốn theo cấu phần và tiền tệ"
                headers={['Cấu phần chi phí', 'Tiền tệ', 'Giá vốn', 'Số lựa chọn']}
                numericColumns={[2, 3]}
              >
                {data.totals.map(row => (
                  <tr key={`${row.component}:${row.currency}`}>
                    <th scope="row">{supplyComponents[row.component] ?? row.component}</th>
                    <td>{row.currency}</td>
                    <td className={styles.number}>{formatMoney(row.amount, row.currency)}</td>
                    <td className={styles.number}>{formatDecimal(row.assignments)}</td>
                  </tr>
                ))}
              </DataTable>
            </div>
          )}
        </>
      )}
    </div>
  )
}
