import { useCallback } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { Badge, Button, DataTable, Empty, Loading, Notice } from '@/shared/ui'
import { crmDossierApi } from '../api/crm-dossier-api'
import { formatDecimal, formatMoney } from '../model/crm-v3-economics'
import { decodeV3DossierSnapshot } from '../model/v3-dossier-snapshot'
import styles from './CrmV3.module.css'

const statusLabels: Record<string, string> = {
  DRAFT: 'Dự kiến',
  CONFIRMED: 'Đã xác nhận',
  CANCELLED: 'Đã hủy',
}

export function CrmDossierMenus({
  cruiseId,
  refreshKey,
  snapshot,
  historical = false,
}: {
  cruiseId: string
  refreshKey: string
  snapshot?: unknown
  historical?: boolean
}) {
  const key = `crm-dossier-menus:${cruiseId}`
  const query = useReadQuery(
    `${key}:${refreshKey}:${!historical}`,
    useCallback(signal => (!historical ? crmDossierApi.menus(cruiseId, signal) : Promise.resolve(null)), [cruiseId, historical]),
    key,
  )

  const snapshotMenus = decodeV3DossierSnapshot(snapshot).menuPricesV3

  if (historical) {
    return (
      <div className={styles.section}>
        <p className={styles.muted}>Bản chụp thực đơn và giá bán đã lưu trong hồ sơ nộp duyệt (chỉ xem).</p>
        {snapshotMenus.length > 0 ? (
          <DataTable
            label="Bản chụp thực đơn và giá bán"
            headers={['Món / Thực đơn', 'Nhà cung cấp', 'Giá vốn', 'Giá bán duyệt', 'SL dự kiến / Giới hạn']}
            numericColumns={[2, 3, 4]}
          >
            {snapshotMenus.map(item => (
              <tr key={item.selectionId}>
                <th scope="row">
                  <div>{item.displayName ?? item.itemCode ?? 'Món thực đơn'}</div>
                  <div className={styles.code}>
                    {item.menuCode ?? '—'}{item.menuVersion != null ? ` v${item.menuVersion}` : ''}
                    {item.portionDescription ? ` · ${item.portionDescription}` : ''}
                  </div>
                </th>
                <td>{item.supplierName ?? '—'}</td>
                <td className={styles.number}>{formatMoney(item.unitCostVnd ?? null, item.currency ?? 'VND')}</td>
                <td className={styles.number}>
                  {formatMoney(item.saleAmountVnd ?? null, item.currency ?? 'VND')}
                  {item.taxCode && <div className={styles.muted}>{item.taxIncluded ? 'Đã gồm thuế' : 'Chưa gồm thuế'} ({item.taxCode})</div>}
                </td>
                <td className={styles.number}>
                  {item.plannedQuantity != null ? formatDecimal(item.plannedQuantity) : '—'}
                  {item.stockLimit != null ? ` / ${formatDecimal(item.stockLimit)}` : ''}
                </td>
              </tr>
            ))}
          </DataTable>
        ) : (
          <p className={styles.muted}>Hồ sơ lịch sử này không ghi nhận bản chụp thực đơn nhà cung cấp.</p>
        )}
      </div>
    )
  }

  if (query.loading && !query.data) return <Loading label="Đang tải thực đơn và giá bán…" />
  if (query.error && !query.data) {
    const isForbidden = query.error instanceof ApiError && query.error.status === 403
    return (
      <Notice title={isForbidden ? 'Không có quyền xem thực đơn chuyến' : 'Chưa tải được thực đơn và giá bán'} tone={isForbidden ? 'warning' : 'error'}>
        <p>{query.error.message}</p>
        {!isForbidden && <Button tone="secondary" size="compact" autoWidth onClick={query.retry}>Thử lại</Button>}
      </Notice>
    )
  }

  const items = query.data ?? []

  return (
    <div className={styles.section}>
      <div className={styles.econHead}>
        <div className={styles.econTitleGroup}>
          <h4>Thực đơn nhà cung cấp và giá bán đề xuất</h4>
          <Badge label={`${items.length} món`} tone={items.length > 0 ? 'info' : 'neutral'} />
        </div>
        <Button tone="text" size="compact" autoWidth busy={query.refreshing} onClick={query.retry}>
          Tải lại thực đơn
        </Button>
      </div>

      <p className={styles.muted}>
        Thực đơn và giá bán đề xuất do Bộ phận Dịch vụ (ASM) lựa chọn từ hợp đồng nhà cung cấp. Màn hình này chỉ hiển thị bằng chứng phục vụ rà soát hồ sơ.
      </p>

      {items.length > 0 ? (
        <DataTable
          label="Thực đơn và giá bán V3"
          headers={['Món & Thực đơn', 'Nhà cung cấp', 'Giá vốn (VND)', 'Giá bán đề xuất', 'SL dự kiến / Tồn giới hạn', 'Trạng thái']}
          numericColumns={[2, 3, 4]}
        >
          {items.map(item => (
            <tr key={item.selectionId}>
              <th scope="row">
                <div>{item.displayName ?? item.itemCode ?? item.productCode ?? 'Món thực đơn'}</div>
                <div className={styles.code}>
                  {item.menuCode ?? '—'} v{item.menuVersionSnapshot}
                  {item.portionDescription ? ` · ${item.portionDescription}` : ''}
                </div>
              </th>
              <td>{item.supplierName ?? '—'}</td>
              <td className={styles.number}>{formatMoney(item.unitCostSnapshotVnd, 'VND')}</td>
              <td className={styles.number}>
                <strong>{formatMoney(item.proposedSaleAmountVnd, 'VND')}</strong>
                {item.proposedSaleReason && <div className={styles.muted}>{item.proposedSaleReason}</div>}
                {item.taxCode && <div className={styles.muted}>{item.taxIncluded ? 'Đã gồm thuế' : 'Chưa gồm thuế'} ({item.taxCode})</div>}
              </td>
              <td className={styles.number}>
                {item.plannedQuantity != null ? formatDecimal(item.plannedQuantity, item.unitCode ?? '') : '—'}
                {item.stockLimit != null ? ` / Giới hạn ${formatDecimal(item.stockLimit)}` : ''}
              </td>
              <td>{statusLabels[item.status] ?? item.status}</td>
            </tr>
          ))}
        </DataTable>
      ) : (
        <Empty title="Chưa có món thực đơn nhà cung cấp nào được chọn cho chuyến này" />
      )}

      {snapshotMenus.length > 0 && (
        <div className={styles.econBlock}>
          <h4>Bản chụp giá thực đơn đã gửi ({snapshotMenus.length} món)</h4>
          <p className={styles.muted}>Dữ liệu đóng băng tại thời điểm nộp hồ sơ gần nhất (chỉ xem).</p>
          <DataTable
            label="Bản chụp giá thực đơn"
            headers={['Món / Thực đơn', 'Nhà cung cấp', 'Giá vốn', 'Giá bán đã gửi']}
            numericColumns={[2, 3]}
          >
            {snapshotMenus.map(item => (
              <tr key={item.selectionId}>
                <th scope="row">{item.displayName ?? item.itemCode ?? 'Món'} ({item.menuCode ?? '—'})</th>
                <td>{item.supplierName ?? '—'}</td>
                <td className={styles.number}>{formatMoney(item.unitCostVnd ?? null, item.currency ?? 'VND')}</td>
                <td className={styles.number}>{formatMoney(item.saleAmountVnd ?? null, item.currency ?? 'VND')}</td>
              </tr>
            ))}
          </DataTable>
        </div>
      )}
    </div>
  )
}
