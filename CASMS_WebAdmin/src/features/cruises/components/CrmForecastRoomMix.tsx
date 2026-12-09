import { useMemo } from 'react'
import { cabinTypeLabel } from '@/shared/i18n/business-copy'
import { Empty, Notice } from '@/shared/ui'
import {
  formatDecimal,
  formatMoney,
  maxCapacityForPlannedRooms,
  normalizeSavedRoomsMap,
  validateRoomMixDraft,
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
  const normalizedSaved = useMemo(() => normalizeSavedRoomsMap(savedRooms), [savedRooms])

  const effectiveValues = useMemo(() => {
    const map: Record<string, string> = {}
    for (const row of rows) {
      if (mode === 'edit') {
        map[`room:${row.cabinType}`] = values?.[`room:${row.cabinType}`] ?? ''
      } else {
        const count = Object.hasOwn(normalizedSaved.normalized, row.cabinType)
          ? normalizedSaved.normalized[row.cabinType]
          : undefined
        map[`room:${row.cabinType}`] = count == null ? '' : String(count)
      }
    }
    return map
  }, [rows, mode, values, normalizedSaved.normalized])

  const validation = useMemo(
    () =>
      validateRoomMixDraft({
        rows,
        values: effectiveValues,
        expectedPassengers,
        inventoryComplete: inventoryAvailable,
      }),
    [rows, effectiveValues, expectedPassengers, inventoryAvailable],
  )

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
        <Notice title="Chưa có tổng hợp tồn phòng sẵn sàng cho dự báo" tone="neutral">
          <p>{inventoryUnavailableReason || 'Chưa đọc được tổng hợp tồn phòng của chuyến. Bạn vẫn có thể nhập số phòng dự kiến; máy chủ sẽ kiểm tra giới hạn phòng đơn/đôi và công suất tối thiểu khi lưu.'}</p>
        </Notice>
      )}

      {(normalizedSaved.duplicateKeys.length > 0 || normalizedSaved.unsupportedEntries.length > 0 || normalizedSaved.invalidEntries.length > 0) && (
        <Notice title="Dữ liệu cơ cấu phòng đã lưu trước đây có mục cần đối chiếu" tone="warning">
          <ul className={styles.warningList}>
            {normalizedSaved.duplicateKeys.map(key => (
              <li key={`dup-${key}`}>Hạng phòng <strong>{key}</strong> bị trùng lặp sau khi chuẩn hóa khóa. Vui lòng rà soát và lưu lại cơ cấu chuẩn.</li>
            ))}
            {normalizedSaved.unsupportedEntries.map((entry, idx) => (
              <li key={`unsup-${idx}`}>Hạng phòng lịch sử <strong>{entry.rawKey}</strong> ({formatDecimal(entry.count, 'phòng')}) không thuộc 4 hạng phòng chuẩn (INTERIOR, OCEAN_VIEW, BALCONY, SUITE).</li>
            ))}
            {normalizedSaved.invalidEntries.map((entry, idx) => (
              <li key={`inv-${idx}`}>Hạng phòng <strong>{entry.rawKey}</strong> có số lượng không hợp lệ ({String(entry.count)}).</li>
            ))}
          </ul>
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
          const plannedCount = validation.countsByType[row.cabinType] ?? 0
          const savedCount = Object.hasOwn(normalizedSaved.normalized, row.cabinType)
            ? normalizedSaved.normalized[row.cabinType]
            : null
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
                      {formatDecimal(inv.physicalCount, 'phòng')} vật lý / {formatDecimal(inv.sellableCount, 'phòng')} vận hành
                      <div className={styles.muted}>Chưa có phân tách phòng đơn/đôi từ máy chủ</div>
                    </>
                  ) : inventoryAvailable ? (
                    <>0 phòng sẵn sàng cho loại phòng này</>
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
                      {inv.operationalSlotCapacity != null && (
                        <div className={styles.muted}>Sức chứa vận hành (chỗ): {formatDecimal(inv.operationalSlotCapacity, 'chỗ')}</div>
                      )}
                    </>
                  ) : inv ? (
                    <>
                      {inv.operationalSlotCapacity != null
                        ? `Sức chứa vận hành (chỗ): ${formatDecimal(inv.operationalSlotCapacity, 'chỗ')}`
                        : inv.totalPhysicalCapacity != null
                          ? `Sức chứa vật lý: ${formatDecimal(inv.totalPhysicalCapacity, 'khách')}`
                          : 'Chưa có dữ liệu sức chứa chi tiết từ máy chủ'}
                    </>
                  ) : 'Chưa xác minh tồn phòng'}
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

      {validation.summaryErrors.length > 0 && (
        <Notice title="Cơ cấu phòng dự kiến chưa hợp lệ với quy mô khách" tone="warning">
          <ul className={styles.warningList}>
            {validation.summaryErrors.map(msg => <li key={msg}>{msg}</li>)}
          </ul>
        </Notice>
      )}

      <p className={styles.muted}>
        Tổng số phòng dự kiến: <strong>{formatDecimal(validation.totalRooms, 'phòng')}</strong>
        {' · '}
        Sức chứa tối đa đã xác minh:{' '}
        <strong>{validation.hasAllLimits ? formatDecimal(validation.totalRoomCap, 'khách') : 'chưa xác minh đầy đủ (máy chủ kiểm tra khi lưu)'}</strong>
        {validation.derivedOccupancy != null && !validation.exceedsPassengers && (
          <>
            {' · '}
            Công suất bình quân ước tính: <strong>{formatDecimal(validation.derivedOccupancy, 'khách/phòng')}</strong>
          </>
        )}
        {expectedPassengers != null ? ` · Khách dự kiến của chuyến: ${formatDecimal(expectedPassengers, 'khách')}` : ' · Chưa thiết lập khách dự kiến'}
      </p>
    </div>
  )
}
