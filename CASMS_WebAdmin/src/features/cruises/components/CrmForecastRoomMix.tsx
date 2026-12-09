import { useMemo } from 'react'
import { cabinTypeLabel } from '@/shared/i18n/business-copy'
import { Empty, Notice } from '@/shared/ui'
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
        <p>Chọn tàu có cấu hình phòng để lập cơ cấu phòng dự kiến cho phương án kinh tế.</p>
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

      <div className={styles.roomMix} role="group" aria-label="Cơ cấu phòng dự kiến theo loại phòng">
        {rows.map(row => {
          const fieldKey = `room:${row.cabinType}`
          const inputId = idPrefix ? `${idPrefix}-${fieldKey}` : fieldKey
          const fieldError = errors?.[fieldKey]
          const inv = row.inventory
          const prop = row.proposal
          const effectiveRate = prop?.enteredRoomAmountVnd ?? prop?.proposedRoomAmountVnd ?? null
          const capPerRoom = inv ? Math.max(1, Math.min(2, inv.maxCapacityPerRoom)) : 2
          const savedCount = savedRooms && Object.hasOwn(savedRooms, row.cabinType) ? savedRooms[row.cabinType] : null
          return <section key={row.cabinType} className={styles.roomCard} aria-label={cabinTypeLabel(row.cabinType)}>
            <h4>{cabinTypeLabel(row.cabinType)} <span className={styles.code}>{row.cabinType}</span></h4>
            <dl className={styles.roomFacts}>
              <div><dt>Phòng vật lý / Sẵn sàng</dt><dd>{inv ? <>{formatDecimal(inv.physicalCount, 'phòng')} / {formatDecimal(inv.sellableCount, 'phòng')}</> : 'Chưa xác minh'}</dd></div>
              <div><dt>Sức chứa dùng cho dự báo</dt><dd>{inv ? <>{capPerRoom} khách / phòng <span className={styles.muted}>(vật lý: {formatDecimal(inv.totalPhysicalCapacity, 'khách')})</span></> : 'Tối đa 2 khách / phòng; chưa xác minh tồn phòng'}</dd></div>
              <div><dt>Giá tham chiếu / Đề xuất cả chuyến</dt><dd>{effectiveRate != null ? <><strong>{formatMoney(effectiveRate, 'VND')}</strong>{prop?.nightlyAmountVnd != null && <div className={styles.muted}>{formatMoney(prop.nightlyAmountVnd, 'VND')} / đêm{prop.nights != null ? ` × ${prop.nights} đêm` : ''}</div>}{prop?.stale && <div className={styles.fieldError}>Giá đề xuất cần rà soát</div>}</> : 'Chưa có căn cứ giá'}</dd></div>
            </dl>
            <div className={styles.roomQuantity}>
              <label htmlFor={mode === 'edit' ? inputId : undefined}>Số phòng dự kiến (phòng)</label>
              {mode === 'edit' && onChange ? <div><input id={inputId} name={fieldKey} type="text" inputMode="numeric" maxLength={6}
                aria-label={`Số phòng dự kiến cho ${cabinTypeLabel(row.cabinType)}`} aria-invalid={Boolean(fieldError)} aria-describedby={fieldError ? `${inputId}-error` : undefined}
                className={styles.roomInput} value={values?.[fieldKey] ?? ''} onChange={event => onChange(row.cabinType, event.target.value)}/>
                {fieldError && <div id={`${inputId}-error`} className={styles.fieldError}>{fieldError}</div>}</div> : <strong>{savedCount == null ? 'Chưa nhập' : formatDecimal(savedCount, 'phòng')}</strong>}
            </div>
          </section>
        })}
      </div>

      <p className={styles.muted}>
        Tổng số phòng dự kiến: <strong>{formatDecimal(totals.totalRooms, 'phòng')}</strong>
        {' · '}
        Sức chứa dự báo theo quy tắc dự báo hiện hành (tối đa 2 khách/phòng):{' '}
        <strong>{totals.hasAllInventory ? formatDecimal(totals.totalRoomCap, 'khách') : `ước tính tối đa ${formatDecimal(totals.totalRoomCap, 'khách')}`}</strong>
        {expectedPassengers != null ? ` · Khách dự kiến của chuyến: ${formatDecimal(expectedPassengers, 'khách')}` : ''}
      </p>
    </div>
  )
}
