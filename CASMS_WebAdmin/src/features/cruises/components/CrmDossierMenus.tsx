import { useCallback } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { Badge, Button, DataTable, Empty, Loading, Notice } from '@/shared/ui'
import { crmDossierApi } from '../api/crm-dossier-api'
import { formatDecimal, formatMoney } from '../model/crm-v3-economics'
import styles from './CrmV3.module.css'

type SnapshotMenuItem = {
  selection_id?: string
  menu_code?: string
  menu_version?: number
  item_code?: string
  display_name?: string
  portion_description?: string
  unit_code?: string
  supplier_name?: string
  unit_cost_vnd?: string | number
  sale_amount_vnd?: string | number
  currency?: string
  planned_quantity?: number
  stock_limit?: number
  tax_code?: string
  tax_included?: boolean
  area_id?: string | null
  terminal_id?: string | null
  menu_goods_included_in_contract?: boolean | null
}

const statusLabels: Record<string, string> = {
  DRAFT: 'Dự kiến',
  CONFIRMED: 'Đã xác nhận',
  CANCELLED: 'Đã hủy',
}

function readSnapshotMenus(snapshot: unknown): SnapshotMenuItem[] {
  if (!snapshot || typeof snapshot !== 'object' || !('menuPricesV3' in snapshot)) return []
  const raw = (snapshot as { menuPricesV3?: unknown }).menuPricesV3
  return Array.isArray(raw) ? (raw as SnapshotMenuItem[]) : []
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

  const snapshotMenus = readSnapshotMenus(snapshot)

  if (historical) {
    return (
      <div className={styles.section}>
        <p className={styles.muted}>Bản chụp thực đơn và giá bán V3 đã lưu trong hồ sơ nộp duyệt (chỉ xem).</p>
        {snapshotMenus.length > 0 ? (
          <DataTable
            label="Bản chụp thực đơn và giá bán V3"
            headers={['Món / Thực đơn', 'Nhà cung cấp', 'Giá vốn', 'Giá bán duyệt', 'SL dự kiến / Giới hạn']}
            numericColumns={[2, 3, 4]}
          >
            {snapshotMenus.map((item, idx) => (
              <tr key={item.selection_id ?? `${item.item_code ?? 'menu'}-${idx}`}>
                <th scope="row">
                  <div>{item.display_name ?? item.item_code ?? 'Món thực đơn'}</div>
                  <div className={styles.code}>
                    {item.menu_code ?? '—'}{item.menu_version != null ? ` v${item.menu_version}` : ''}
                    {item.portion_description ? ` · ${item.portion_description}` : ''}
                  </div>
                </th>
                <td>{item.supplier_name ?? '—'}</td>
                <td className={styles.number}>{formatMoney(item.unit_cost_vnd ?? null, item.currency ?? 'VND')}</td>
                <td className={styles.number}>
                  {formatMoney(item.sale_amount_vnd ?? null, item.currency ?? 'VND')}
                  {item.tax_code && <div className={styles.muted}>{item.tax_included ? 'Đã gồm thuế' : 'Chưa gồm thuế'} ({item.tax_code})</div>}
                </td>
                <td className={styles.number}>
                  {item.planned_quantity != null ? formatDecimal(item.planned_quantity) : '—'}
                  {item.stock_limit != null ? ` / ${formatDecimal(item.stock_limit)}` : ''}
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

  if (query.loading && !query.data) return <Loading label="Đang tải thực đơn và giá bán V3…" />
  if (query.error && !query.data) {
    const isForbidden = query.error instanceof ApiError && query.error.status === 403
    return (
      <Notice title={isForbidden ? 'Không có quyền xem thực đơn chuyến' : 'Chưa tải được thực đơn và giá bán V3'} tone={isForbidden ? 'warning' : 'error'}>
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
            label="Bản chụp giá thực đơn V3"
            headers={['Món / Thực đơn', 'Nhà cung cấp', 'Giá vốn', 'Giá bán đã gửi']}
            numericColumns={[2, 3]}
          >
            {snapshotMenus.map((item, idx) => (
              <tr key={item.selection_id ?? `${item.item_code ?? 'snap'}-${idx}`}>
                <th scope="row">{item.display_name ?? item.item_code ?? 'Món'} ({item.menu_code ?? '—'})</th>
                <td>{item.supplier_name ?? '—'}</td>
                <td className={styles.number}>{formatMoney(item.unit_cost_vnd ?? null, item.currency ?? 'VND')}</td>
                <td className={styles.number}>{formatMoney(item.sale_amount_vnd ?? null, item.currency ?? 'VND')}</td>
              </tr>
            ))}
          </DataTable>
        </div>
      )}
    </div>
  )
}
