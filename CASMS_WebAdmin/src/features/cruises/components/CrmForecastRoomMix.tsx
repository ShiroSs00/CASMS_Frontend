import { useMemo } from 'react'
import { cabinTypeLabel } from '@/shared/i18n/business-copy'
import { DataTable, Empty, Notice } from '@/shared/ui'
import { formatDecimal, formatMoney, type RoomMixRow } from '../model/crm-v3-economics'
import styles from './CrmV3.module.css'

export function CrmForecastRoomMix({
  rows,
  mode,
  savedRooms,
  values,
  errors,
  idPrefix,
  onChange,
  inventoryAvailable,
  inventoryUnavailableReason,
  expectedPassengers,
}: {
  rows: RoomMixRow[]
  mode: 'read' | 'edit'
  savedRooms: Record<string, number> | null
  values?: Record<string, string>
  errors?: Record<string, string>
  idPrefix?: string
  onChange?: (cabinType: string, value: string) => void
  inventoryAvailable: boolean
  inventoryUnavailableReason?: string
  expectedPassengers: number | null
}) {
  const totals = useMemo(() => {
    let totalRooms = 0
    let totalRoomCap = 0
    let hasAllInventory = rows.length > 0 && inventoryAvailable
    for (const row of rows) {
      const rawCount = mode === 'edit'
        ? Number((values?.[`room:${row.cabinType}`] ?? '').trim())
        : (savedRooms?.[row.cabinType] ?? 0)
      const count = Number.isSafeInteger(rawCount) && rawCount > 0 ? rawCount : 0
      totalRooms += count
      if (row.inventory) {
        const capPerRoom = Math.max(1, Math.min(2, row.inventory.maxCapacityPerRoom))
        totalRoomCap += count * capPerRoom
      } else {
        hasAllInventory = false
        totalRoomCap += count * 2
      }
    }
    return { totalRooms, totalRoomCap, hasAllInventory }
  }, [rows, mode, values, savedRooms, inventoryAvailable])

  if (rows.length === 0) {
    return (
      <Empty title="Chưa có danh sách loại phòng của tàu">
        <p>Chọn tàu có cấu hình phòng để lập cơ cấu phòng dự kiến cho phương án kinh tế V3.</p>
      </Empty>
    )
  }

  return (
    <div className={styles.section}>
      {!inventoryAvailable && (
        <Notice title="Chưa có kiểm đếm phòng vật lý chi tiết" tone="neutral">
          <p>{inventoryUnavailableReason || 'Phiên hiện tại chưa có quyền đọc danh sách phòng vật lý theo tàu. Bạn vẫn có thể nhập số phòng dự kiến; hệ thống sẽ kiểm tra sức chứa và số phòng thực tế trên máy chủ khi lưu và tính dự báo.'}</p>
        </Notice>
      )}

      <DataTable
        label="Cơ cấu phòng dự kiến theo loại phòng"
        headers={[
          'Loại phòng',
          'Phòng vật lý / Sẵn sàng',
          'Sức chứa tối đa (V3)',
          'Giá tham chiếu / Đề xuất cả chuyến',
          'Số phòng dự kiến (phòng)',
        ]}
        numericColumns={[1, 2, 3, 4]}
      >
        {rows.map(row => {
          const fieldKey = `room:${row.cabinType}`
          const inputId = idPrefix ? `${idPrefix}-${fieldKey}` : fieldKey
          const fieldError = errors?.[fieldKey]
          const inv = row.inventory
          const prop = row.proposal
          const effectiveRate = prop?.enteredRoomAmountVnd ?? prop?.proposedRoomAmountVnd ?? null
          const v3CapPerRoom = inv ? Math.max(1, Math.min(2, inv.maxCapacityPerRoom)) : 2
          const savedCount = savedRooms && Object.hasOwn(savedRooms, row.cabinType) ? savedRooms[row.cabinType] : null

          return (
            <tr key={row.cabinType}>
              <th scope="row">
                <div>{cabinTypeLabel(row.cabinType)}</div>
                <span className={styles.code}>{row.cabinType}</span>
              </th>
              <td className={styles.number}>
                {inv ? (
                  <div>
                    <strong>{formatDecimal(inv.physicalCount, 'phòng')}</strong>
                    <div className={styles.muted}>Sẵn sàng bán: {formatDecimal(inv.sellableCount)}</div>
                  </div>
                ) : (
                  <span className={styles.muted}>Chưa xác minh</span>
                )}
              </td>
              <td className={styles.number}>
                {inv ? (
                  <div>
                    <span>{v3CapPerRoom} khách / phòng</span>
                    <div className={styles.muted}>Vật lý: {formatDecimal(inv.totalPhysicalCapacity, 'khách')}</div>
                  </div>
                ) : (
                  <span className={styles.muted}>Tối đa 2 khách / phòng</span>
                )}
              </td>
              <td className={styles.number}>
                {effectiveRate != null ? (
                  <div>
                    <strong>{formatMoney(effectiveRate, 'VND')}</strong>
                    {prop?.nightlyAmountVnd != null && (
                      <div className={styles.muted}>
                        {formatMoney(prop.nightlyAmountVnd, 'VND')} / đêm{prop.nights != null ? ` × ${prop.nights} đêm` : ''}
                      </div>
                    )}
                    {prop?.stale && <div className={styles.fieldError}>Giá đề xuất cần rà soát</div>}
                  </div>
                ) : (
                  <span className={styles.muted}>Chưa có căn cứ giá</span>
                )}
              </td>
              <td className={styles.number}>
                {mode === 'edit' && onChange ? (
                  <div>
                    <input
                      id={inputId}
                      name={fieldKey}
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      aria-label={`Số phòng dự kiến cho ${cabinTypeLabel(row.cabinType)}`}
                      aria-invalid={Boolean(fieldError)}
                      className={styles.roomInput}
                      value={values?.[fieldKey] ?? ''}
                      onChange={event => onChange(row.cabinType, event.target.value)}
                    />
                    {fieldError && <div className={styles.fieldError}>{fieldError}</div>}
                  </div>
                ) : (
                  <strong>{savedCount == null ? 'Chưa nhập' : formatDecimal(savedCount, 'phòng')}</strong>
                )}
              </td>
            </tr>
          )
        })}
      </DataTable>

      <p className={styles.muted}>
        Tổng số phòng dự kiến: <strong>{formatDecimal(totals.totalRooms, 'phòng')}</strong>
        {' · '}
        Sức chứa dự báo theo quy tắc V3 (tối đa 2 khách/phòng):{' '}
        <strong>{totals.hasAllInventory ? formatDecimal(totals.totalRoomCap, 'khách') : `ước tính tối đa ${formatDecimal(totals.totalRoomCap, 'khách')}`}</strong>
        {expectedPassengers != null ? ` · Khách dự kiến của chuyến: ${formatDecimal(expectedPassengers, 'khách')}` : ''}
      </p>
    </div>
  )
}
