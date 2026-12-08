import { useCallback } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { Badge, Button, DataTable, Empty, Loading, Notice } from '@/shared/ui'
import { crmDossierApi } from '../api/crm-dossier-api'
import styles from './CrmV3.module.css'

const statusLabels: Record<string, { label: string; tone: 'success' | 'warning' | 'neutral' }> = {
  CONFIRMED: { label: 'Đã xác nhận vị trí', tone: 'success' },
  PENDING: { label: 'Chờ Quản lý tàu duyệt', tone: 'warning' },
  RETURNED: { label: 'Cần điều chỉnh', tone: 'warning' },
}

export function CrmDossierPlacement({
  cruiseId,
  refreshKey,
}: {
  cruiseId: string
  refreshKey: string
}) {
  const key = `crm-dossier-placement:${cruiseId}`
  const query = useReadQuery(
    `${key}:${refreshKey}`,
    useCallback(signal => crmDossierApi.serviceLocations(cruiseId, signal), [cruiseId]),
    key,
  )

  if (query.loading && !query.data) return <Loading label="Đang tải vị trí phục vụ và máy POS…" />
  if (query.error && !query.data) {
    const isForbidden = query.error instanceof ApiError && query.error.status === 403
    return (
      <Notice title={isForbidden ? 'Không có quyền xem vị trí phục vụ' : 'Chưa tải được vị trí phục vụ và POS'} tone={isForbidden ? 'warning' : 'error'}>
        <p>{query.error.message}</p>
        {!isForbidden && <Button tone="secondary" size="compact" autoWidth onClick={query.retry}>Thử lại</Button>}
      </Notice>
    )
  }

  const data = query.data
  if (!data) return <Empty title="Chưa có dữ liệu vị trí phục vụ" />

  return (
    <div className={styles.section}>
      <div className={styles.econHead}>
        <div className={styles.econTitleGroup}>
          <h4>Vị trí phục vụ dịch vụ và máy POS</h4>
          <Badge
            label={data.shipAssigned ? `${data.requests.length} dịch vụ` : 'Chưa gán tàu'}
            tone={data.shipAssigned ? 'info' : 'warning'}
          />
        </div>
        <Button tone="text" size="compact" autoWidth busy={query.refreshing} onClick={query.retry}>
          Tải lại vị trí
        </Button>
      </div>

      <p className={styles.muted}>
        Phân biệt rõ vị trí đề xuất ban đầu (do ASM gửi) và vị trí triển khai thực tế kèm máy POS (do Quản lý tàu xác nhận). CRM chỉ xem để rà soát hồ sơ.
      </p>

      {data.deckBlocker && (
        <Notice title="Lưu ý cấu trúc boong / tàu" tone="warning">
          <p>{data.deckBlocker}</p>
        </Notice>
      )}
      {data.assignmentBlocker && (
        <Notice title="Lưu ý phân bổ vị trí POS" tone="warning">
          <p>{data.assignmentBlocker}</p>
        </Notice>
      )}

      {data.requests.length > 0 ? (
        <DataTable
          label="Vị trí phục vụ dịch vụ và máy POS"
          headers={['Dịch vụ', 'Đề xuất ban đầu', 'Vị trí xác nhận thực tế', 'Máy POS', 'Trạng thái rà soát']}
        >
          {data.requests.map(item => {
            const meta = statusLabels[item.status] ?? { label: 'Chưa xác định', tone: 'neutral' as const }
            const actual = item.actualPlacement
            const posDisplay = actual?.terminalName
              ?? (actual && actual.valid && actual.areaId && !actual.terminalId
                ? 'Không sử dụng máy POS (chỉ khu vực)'
                : 'Chưa gắn POS')
            return (
              <tr key={item.serviceId}>
                <th scope="row">
                  <div>{item.serviceName}</div>
                  {item.note && <div className={styles.muted}>Ghi chú ASM: {item.note}</div>}
                </th>
                <td>{item.deckName ?? 'Chưa đề xuất boong'}</td>
                <td>
                  {actual ? (
                    <div>
                      <strong>{actual.areaName ?? '—'}</strong>
                      {actual.deckName && <div className={styles.muted}>Boong: {actual.deckName}</div>}
                      {!actual.valid && <div className={styles.fieldError}>Vị trí hiện không còn hợp lệ</div>}
                    </div>
                  ) : (
                    <span className={styles.muted}>Chưa có bố trí thực tế</span>
                  )}
                </td>
                <td>{posDisplay}</td>
                <td>
                  <Badge label={meta.label} tone={meta.tone} />
                  {item.reviewNote && <div className={styles.muted}>{item.reviewNote}</div>}
                </td>
              </tr>
            )
          })}
        </DataTable>
      ) : (
        <Empty title="Chưa có yêu cầu bố trí vị trí dịch vụ cho chuyến này" />
      )}
    </div>
  )
}
