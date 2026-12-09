import { useMemo } from 'react'
import { cabinTypeLabel } from '@/shared/i18n/business-copy'
import { Empty, Notice } from '@/shared/ui'
import {
  computeRoomMixCapacity,
  formatDecimal,
  formatMoney,
  maxCapacityForPlannedRooms,
  type RoomMixRow,
} from '../model/crm-v3-economics'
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
  const countsByType = useMemo(() => {
    const map: Record<string, number> = {}
    for (const row of rows) {
      const rawCount = mode === 'edit'
        ? Number((values?.[`room:${row.cabinType}`] ?? '').trim())
        : (savedRooms?.[row.cabinType] ?? 0)
      map[row.cabinType] = Number.isSafeInteger(rawCount) && rawCount > 0 ? rawCount : 0
    }
    return map
  }, [rows, mode, values, savedRooms])

  const totals = useMemo(
    () => computeRoomMixCapacity(rows, countsByType, expectedPassengers),
    [rows, countsByType, expectedPassengers],
  )

  if (rows.length === 0) {
    return (
      <Empty title="Chưa có danh sách loại phòng của tàu">
        <p>Chọn tàu có cấu hình phòng để lập cơ cấu phòng dự kiến cho phương án kinh tế.</p>
      </Empty>
    )
  }

  const insufficientCapacity = Boolean(
    totals.totalRooms > 0
    && totals.hasAllLimits
    && expectedPassengers != null
    && totals.totalRoomCap < expectedPassengers,
  )

  return (
    <div className={styles.section}>
      {!inventoryAvailable && (
        <Notice title="Chưa có tổng hợp tồn phòng sẵn sàng cho dự báo" tone="neutral">
          <p>{inventoryUnavailableReason || 'Chưa đọc được tổng hợp tồn phòng của chuyến. Bạn vẫn có thể nhập số phòng dự kiến; máy chủ sẽ kiểm tra giới hạn phòng đơn/đôi và công suất tối thiểu khi lưu.'}</p>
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
          const plannedCount = countsByType[row.cabinType] ?? 0
          const savedCount = savedRooms && Object.hasOwn(savedRooms, row.cabinType) ? savedRooms[row.cabinType] : null
          const plannedCapForRow = inv && inv.hasForecastLimits && inv.availableDoubleCabins != null
            ? maxCapacityForPlannedRooms(plannedCount, inv.availableDoubleCabins)
            : null
          return <section key={row.cabinType} className={styles.roomCard} aria-label={cabinTypeLabel(row.cabinType)}>
            <h4>{cabinTypeLabel(row.cabinType)} <span className={styles.code}>{row.cabinType}</span></h4>
            <dl className={styles.roomFacts}>
              <div>
                <dt>Phòng đơn / Phòng đôi sẵn sàng</dt>
                <dd>
                  {inv && inv.hasForecastLimits ? (
                    <>
                      <strong>{formatDecimal(inv.availableSingleCabins, 'đơn')} / {formatDecimal(inv.availableDoubleCabins, 'đôi')}</strong>
                      <div className={styles.muted}>Giới hạn dự báo: tối đa {formatDecimal(inv.maxForecastRooms, 'phòng')}</div>
                    </>
                  ) : inv ? (
                    <>
                      {formatDecimal(inv.physicalCount, 'phòng')} vật lý / {formatDecimal(inv.sellableCount, 'phòng')} sẵn sàng
                      <div className={styles.muted}>Chưa có phân tách phòng đơn/đôi từ máy chủ</div>
                    </>
                  ) : 'Chưa xác minh'}
                </dd>
              </div>
              <div>
                <dt>Sức chứa tối đa cho dự báo</dt>
                <dd>
                  {inv && inv.hasForecastLimits ? (
                    <>
                      Tối đa {formatDecimal(inv.maxForecastPassengers, 'khách')}
                      {plannedCapForRow != null && plannedCount > 0 && (
                        <div className={styles.muted}>Cơ cấu đã chọn ({plannedCount} phòng): tối đa {formatDecimal(plannedCapForRow, 'khách')}</div>
                      )}
                    </>
                  ) : inv ? (
                    <>Tối đa {Math.max(1, Math.min(2, inv.maxCapacityPerRoom))} khách / phòng <span className={styles.muted}>(vật lý: {formatDecimal(inv.totalPhysicalCapacity, 'khách')})</span></>
                  ) : 'Tối đa 2 khách / phòng; chưa xác minh tồn phòng'}
                </dd>
              </div>
              <div>
                <dt>Giá tham chiếu / Đề xuất cả chuyến</dt>
                <dd>
                  {effectiveRate != null ? (
                    <>
                      <strong>{formatMoney(effectiveRate, 'VND')}</strong>
                      {prop?.nightlyAmountVnd != null && (
                        <div className={styles.muted}>{formatMoney(prop.nightlyAmountVnd, 'VND')} / đêm{prop.nights != null ? ` × ${prop.nights} đêm` : ''}</div>
                      )}
                      {prop?.stale && <div className={styles.fieldError}>Giá đề xuất cần rà soát</div>}
                    </>
                  ) : 'Chưa có căn cứ giá'}
                </dd>
              </div>
            </dl>
            <div className={styles.roomQuantity}>
              <label htmlFor={mode === 'edit' ? inputId : undefined}>Số phòng dự kiến (phòng)</label>
              {mode === 'edit' && onChange ? <div><input id={inputId} name={fieldKey} type="text" inputMode="numeric" maxLength={6}
                aria-label={`Số phòng dự kiến cho ${cabinTypeLabel(row.cabinType)}`} aria-invalid={Boolean(fieldError)} aria-describedby={fieldError ? `${inputId}-error` : undefined}
                className={styles.roomInput} value={values?.[fieldKey] ?? ''} onChange={event => onChange(row.cabinType, event.target.value)} />
                {fieldError && <div id={`${inputId}-error`} className={styles.fieldError}>{fieldError}</div>}</div> : <strong>{savedCount == null ? 'Chưa nhập' : formatDecimal(savedCount, 'phòng')}</strong>}
            </div>
          </section>
        })}
      </div>

      {insufficientCapacity && (
        <Notice title="Sức chứa cơ cấu phòng chưa đủ cho số khách dự kiến" tone="warning">
          <p>
            Cơ cấu phòng hiện tại ({formatDecimal(totals.totalRooms, 'phòng')}) chỉ đáp ứng tối đa{' '}
            <strong>{formatDecimal(totals.totalRoomCap, 'khách')}</strong> theo quy tắc phòng đơn/đôi, thấp hơn{' '}
            <strong>{formatDecimal(expectedPassengers, 'khách')}</strong> dự kiến của chuyến.
          </p>
        </Notice>
      )}

      <p className={styles.muted}>
        Tổng số phòng dự kiến: <strong>{formatDecimal(totals.totalRooms, 'phòng')}</strong>
        {' · '}
        Sức chứa cơ cấu phòng:{' '}
        <strong>{totals.hasAllLimits ? formatDecimal(totals.totalRoomCap, 'khách') : `ước tính tối đa ${formatDecimal(totals.totalRoomCap, 'khách')}`}</strong>
        {totals.derivedOccupancy != null && (
          <>
            {' · '}
            Công suất bình quân ước tính: <strong>{formatDecimal(totals.derivedOccupancy, 'khách/phòng')}</strong>
          </>
        )}
        {expectedPassengers != null ? ` · Khách dự kiến của chuyến: ${formatDecimal(expectedPassengers, 'khách')}` : ''}
      </p>
    </div>
  )
}
