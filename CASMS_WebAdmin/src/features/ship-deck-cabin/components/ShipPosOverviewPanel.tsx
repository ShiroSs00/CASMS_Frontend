import { useCallback } from 'react'
import { apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Badge, Button, DataTable, Empty, Loading, Notice, Panel } from '@/shared/ui'
import { serviceAreaName, serviceType } from '@/shared/i18n/service-area-copy'
import { readShipServiceAreas } from '../api/ship-areas-api'
import styles from './ShipManagement.module.css'

type PosTerminalRow = {
  terminalId: string
  shipId: string
  areaId: string
  code: string
  name: string
  permissions: string[]
  enabled: boolean
}

export function ShipPosOverviewPanel({
  shipId,
  mode,
  onOpenAreasTab,
}: {
  shipId: string
  mode: 'admin' | 'readonly'
  onOpenAreasTab?: () => void
}) {
  const access = useSessionAccess()
  const canReadPos = access.canDo('POS_MANAGE')

  const terminalsQuery = useReadQuery(
    `ship-devices-pos:${access.userId}:${shipId}:${canReadPos}`,
    useCallback(
      async signal => {
        if (!canReadPos) return [] as PosTerminalRow[]
        return apiRequest<PosTerminalRow[]>(`/ships/${encodeURIComponent(shipId)}/pos-terminals`, { signal })
      },
      [shipId, canReadPos],
    ),
  )

  const areasQuery = useReadQuery(
    `ship-devices-areas:${access.userId}:${shipId}:${canReadPos}`,
    useCallback(
      async signal => {
        if (!canReadPos || !access.canDo('SHIP_CONFIGURATION_READ')) return []
        return readShipServiceAreas(shipId, signal)
      },
      [shipId, canReadPos, access],
    ),
  )

  const areaNameById = new Map(
    (areasQuery.data ?? []).map(area => [
      area.id,
      serviceAreaName({
        name: area.name ?? (area.kind ? serviceType(area.kind) : 'Khu vực chưa đặt tên'),
        kind: area.kind ?? '',
      }),
    ]),
  )

  return (
    <Panel title="Máy POS trên tàu">
      <div className={styles.stack}>
        {!canReadPos ? (
          <Notice title="Tài khoản hiện tại không có quyền xem danh mục thiết bị bán hàng nguồn" tone="info">
            Liên hệ Quản trị viên để được cấp quyền quản lý thiết bị bán hàng nếu cần tra cứu danh mục nguồn. Quản lý tàu vẫn xem và chọn thiết bị bán hàng hợp lệ theo khu vực trực tiếp trong mục Phương án phục vụ chuyến.
          </Notice>
        ) : (
          <>
            <div className={styles.deviceHeaderRow}>
              <p className={styles.muted}>
                {mode === 'admin'
                  ? 'Danh sách máy POS nguồn đã đăng ký cho tàu. Thêm hoặc gắn POS theo khu vực tại mục Cấu hình khu vực.'
                  : 'Trạng thái sẵn sàng của các máy POS nguồn trên tàu (chỉ đọc). Việc gắn POS cho chuyến thực hiện tại Phương án phục vụ chuyến.'}
              </p>
              <div className={styles.deviceHeaderActions}>
                <Button tone="secondary" size="compact" autoWidth busy={terminalsQuery.refreshing} onClick={terminalsQuery.retry}>
                  Làm mới
                </Button>
                {mode === 'admin' && onOpenAreasTab && (
                  <Button size="compact" autoWidth onClick={onOpenAreasTab}>
                    Cấu hình POS theo khu vực
                  </Button>
                )}
              </div>
            </div>

            {terminalsQuery.loading && !terminalsQuery.data && <Loading label="Đang tải danh sách máy POS…" />}
            {terminalsQuery.error && (
              <Notice title="Chưa tải được danh sách máy POS" tone="error">
                {terminalsQuery.error.message}{' '}
                <Button tone="text" onClick={terminalsQuery.retry}>Thử lại</Button>
              </Notice>
            )}
            {terminalsQuery.data && (
              terminalsQuery.data.length > 0 ? (
                <DataTable label="Danh sách máy POS của tàu" headers={['Mã POS', 'Tên máy POS', 'Khu vực gắn', 'Trạng thái']}>
                  {terminalsQuery.data.map(term => (
                    <tr key={term.terminalId}>
                      <th scope="row">{term.code}</th>
                      <td>{term.name}</td>
                      <td>{areaNameById.get(term.areaId) ?? 'Khu vực đã liên kết'}</td>
                      <td>
                        <Badge
                          label={term.enabled ? 'Đang hoạt động' : 'Tạm ngưng'}
                          tone={term.enabled ? 'success' : 'neutral'}
                        />
                      </td>
                    </tr>
                  ))}
                </DataTable>
              ) : (
                <Empty title="Tàu chưa có máy POS nguồn">
                  {mode === 'admin'
                    ? 'Mở tab Cấu hình khu vực để gắn dịch vụ và đăng ký máy POS cho từng khu vực 3D.'
                    : 'Liên hệ Quản trị hệ thống để đăng ký nguồn máy POS cho tàu.'}
                </Empty>
              )
            )}
          </>
        )}
      </div>
    </Panel>
  )
}
