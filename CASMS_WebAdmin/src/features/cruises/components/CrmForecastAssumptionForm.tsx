import { useMemo } from 'react'
import { cabinTypeLabel } from '@/shared/i18n/business-copy'
import { Notice, RecordFacts } from '@/shared/ui'
import { crmV3Api, type Assumption, type AssumptionInput } from '../api/crm-v3-api'
import {
  compareDecimals,
  decimalText,
  formatDecimal,
  formatMoney,
  readDecimalInput,
  readNonNegativeIntegerInput,
  readOccupancyInput,
  type RoomMixRow,
} from '../model/crm-v3-economics'
import { CrmRevisionEditor, CrmTextField } from './CrmEconomics'
import { CrmForecastRoomMix } from './CrmForecastRoomMix'
import styles from './CrmV3.module.css'

function formatRoomsBrief(rooms: Record<string, number> | null): string {
  if (!rooms || Object.keys(rooms).length === 0) return 'Chưa thiết lập'
  return Object.entries(rooms)
    .map(([code, count]) => `${cabinTypeLabel(code)}: ${formatDecimal(count, 'phòng')}`)
    .join(' · ')
}

function buildInitialValues(assumption: Assumption, rows: RoomMixRow[]): Record<string, string> {
  const base: Record<string, string> = {
    minimum: decimalText(assumption.minimumOperationalPassengers),
    fare: decimalText(assumption.forecastNetFareVnd),
    ancillary: decimalText(assumption.forecastAncillaryNetVnd),
    packageCount: assumption.forecastPackageCount == null ? '' : String(assumption.forecastPackageCount),
    packageNet: decimalText(assumption.forecastPackageNetVnd),
    avgOccupancy: decimalText(assumption.forecastAvgOccupancy),
    note: assumption.assumptionNote ?? '',
  }
  const saved = assumption.forecastRoomsByType ?? {}
  for (const row of rows) {
    const count = Object.hasOwn(saved, row.cabinType) ? saved[row.cabinType] : undefined
    base[`room:${row.cabinType}`] = count == null ? '' : String(count)
  }
  return base
}

export function CrmForecastAssumptionForm({
  cruiseId,
  assumption,
  latestAssumption,
  rows,
  isV3Mode,
  writable,
  inventoryAvailable,
  inventoryUnavailableReason,
  expectedPassengers,
  onClose,
  onSaved,
  onRead,
}: {
  cruiseId: string
  assumption: Assumption
  latestAssumption: Assumption | null
  rows: RoomMixRow[]
  isV3Mode: boolean
  writable: boolean
  inventoryAvailable: boolean
  inventoryUnavailableReason?: string
  expectedPassengers: number | null
  onClose: () => void
  onSaved: () => void
  onRead: () => void
}) {
  const initial = useMemo(() => buildInitialValues(assumption, rows), [assumption, rows])

  return (
    <CrmRevisionEditor
      title="Cập nhật giả định dự báo kinh tế"
      initial={initial}
      revision={assumption.revision}
      latestRevision={latestAssumption?.revision}
      writable={writable}
      review={latestAssumption && (
        <RecordFacts entries={[
          ['Cơ cấu phòng hiện tại', formatRoomsBrief(latestAssumption.forecastRoomsByType)],
          ['Số gói dự kiến hiện tại', latestAssumption.forecastPackageCount == null ? 'Chưa nhập' : formatDecimal(latestAssumption.forecastPackageCount, 'gói')],
          ['Doanh thu thuần mỗi gói hiện tại', latestAssumption.forecastPackageNetVnd == null ? 'Chưa nhập' : `${formatMoney(latestAssumption.forecastPackageNetVnd)} / gói`],
          ['Công suất phòng bình quân hiện tại', latestAssumption.forecastAvgOccupancy == null ? 'Chưa nhập' : `${formatDecimal(latestAssumption.forecastAvgOccupancy)} khách / phòng`],
          ['Khách tối thiểu vận hành hiện tại', formatDecimal(latestAssumption.minimumOperationalPassengers, 'khách')],
          ['Doanh thu phụ trợ thuần hiện tại', latestAssumption.forecastAncillaryNetVnd == null ? 'Chưa nhập' : `${formatMoney(latestAssumption.forecastAncillaryNetVnd)} / khách`],
          ['Căn cứ hiện tại', latestAssumption.assumptionNote ?? 'Chưa nhập'],
        ]} />
      )}
      onClose={onClose}
      onSaved={onSaved}
      onRead={onRead}
      validate={v => {
        const errors: Record<string, string> = {}

        // 1. Validate room mix counts
        for (const row of rows) {
          const key = `room:${row.cabinType}`
          const raw = (v[key] ?? '').trim()
          if (!raw) continue
          const count = readNonNegativeIntegerInput(raw)
          if (count == null) {
            errors[key] = 'Nhập số nguyên không âm (từ 0).'
            continue
          }
          if (row.inventory && count > row.inventory.physicalCount) {
            errors[key] = `Không vượt quá ${row.inventory.physicalCount} phòng vật lý.`
          }
        }

        // 2. Minimum operational passengers (positive integer when provided)
        const minimum = (v.minimum ?? '').trim()
        if (minimum && (readDecimalInput(minimum, 10, 0) == null || Number(minimum) > 2147483647)) {
          errors.minimum = 'Nhập số nguyên dương tối đa 2.147.483.647 khách.'
        }

        // 3. Package count & net amount consistency
        const rawPkgCount = (v.packageCount ?? '').trim()
        const rawPkgNet = (v.packageNet ?? '').trim()
        const parsedPkgCount = rawPkgCount ? readNonNegativeIntegerInput(rawPkgCount) : null
        const parsedPkgNet = rawPkgNet ? readDecimalInput(rawPkgNet, 15, 4) : null

        if (rawPkgCount) {
          if (parsedPkgCount == null) {
            errors.packageCount = 'Nhập số nguyên không âm (từ 0 gói).'
          } else if (expectedPassengers != null && parsedPkgCount > expectedPassengers) {
            errors.packageCount = `Số lượng gói không được vượt quá ${expectedPassengers} khách dự kiến.`
          }
        }
        if (rawPkgNet && parsedPkgNet == null) {
          errors.packageNet = 'Nhập số tiền từ 0, tối đa 15 chữ số nguyên và 4 chữ số thập phân.'
        }
        if (parsedPkgCount != null && parsedPkgCount > 0) {
          const positiveNet = parsedPkgNet != null && compareDecimals(parsedPkgNet, '0') === 1
          if (!positiveNet) {
            errors.packageNet = 'Khi có số lượng gói dự kiến lớn hơn 0, cần nhập doanh thu thuần mỗi gói lớn hơn 0 VND.'
          }
        } else if (parsedPkgNet != null && compareDecimals(parsedPkgNet, '0') === 1 && (parsedPkgCount == null || parsedPkgCount === 0)) {
          errors.packageCount = 'Cần nhập số lượng gói dự kiến lớn hơn 0 khi đã nhập đơn giá thuần mỗi gói.'
        }

        // 4. Average occupancy (0.01 - 2.00 when provided)
        const rawOcc = (v.avgOccupancy ?? '').trim()
        if (rawOcc && readOccupancyInput(rawOcc) == null) {
          errors.avgOccupancy = 'Nhập từ 0.01 đến 2.00 khách/phòng (tối đa 2 chữ số thập phân).'
        }

        // 5. Ancillary net per passenger
        const rawAnc = (v.ancillary ?? '').trim()
        if (rawAnc && readDecimalInput(rawAnc, 15, 4) == null) {
          errors.ancillary = 'Nhập từ 0, tối đa 15 chữ số nguyên và 4 chữ số thập phân.'
        }

        // 6. Legacy fare (only when non-V3)
        if (!isV3Mode) {
          const rawFare = (v.fare ?? '').trim()
          if (rawFare && readDecimalInput(rawFare, 15, 4) == null) {
            errors.fare = 'Nhập từ 0, tối đa 15 chữ số nguyên và 4 chữ số thập phân.'
          }
        }

        // 7. Required assumption note (max 2000 chars)
        const note = (v.note ?? '').trim()
        if (!note) {
          errors.note = 'Nhập căn cứ dự báo (bắt buộc).'
        } else if (note.length > 2000) {
          errors.note = 'Căn cứ dự báo tối đa 2000 ký tự.'
        }

        return errors
      }}
      save={(v, expectedRevision) => {
        const roomsMap: Record<string, number> = {}
        let hasAnyRoomEntry = false
        for (const row of rows) {
          const raw = (v[`room:${row.cabinType}`] ?? '').trim()
          if (!raw) continue
          const count = readNonNegativeIntegerInput(raw)
          if (count != null) {
            roomsMap[row.cabinType] = count
            hasAnyRoomEntry = true
          }
        }

        const rawPkgCount = (v.packageCount ?? '').trim()
        const rawPkgNet = (v.packageNet ?? '').trim()
        const rawOcc = (v.avgOccupancy ?? '').trim()
        const rawAnc = (v.ancillary ?? '').trim()
        const rawMin = (v.minimum ?? '').trim()

        const body: AssumptionInput = {
          expectedRevision,
          minimumOperationalPassengers: rawMin ? Number(rawMin) : null,
          forecastNetFareVnd: isV3Mode
            ? (decimalText(assumption.forecastNetFareVnd) || null)
            : (v.fare.trim() ? readDecimalInput(v.fare, 15, 4) : null),
          forecastAncillaryNetVnd: rawAnc ? readDecimalInput(rawAnc, 15, 4) : null,
          assumptionNote: v.note.trim(),
          forecastRoomsByType: hasAnyRoomEntry ? roomsMap : null,
          forecastPackageCount: rawPkgCount ? readNonNegativeIntegerInput(rawPkgCount) : null,
          forecastPackageNetVnd: rawPkgNet ? readDecimalInput(rawPkgNet, 15, 4) : null,
          forecastAvgOccupancy: rawOcc ? readOccupancyInput(rawOcc) : null,
        }
        return crmV3Api.saveAssumption(cruiseId, body)
      }}
    >
      {fields => (
        <>
          <div className={styles.formSection}>
            <h4 className={styles.groupTitle}>Cơ cấu phòng dự kiến (V3)</h4>
            <p className={styles.muted}>
              Nhập số phòng dự kiến cho từng loại phòng (số nguyên từ 0). Hệ thống tính doanh thu phòng theo giá đề xuất/tham chiếu của chuyến và giới hạn tối đa 2 khách/phòng.
            </p>
            <CrmForecastRoomMix
              rows={rows}
              mode="edit"
              savedRooms={assumption.forecastRoomsByType}
              values={fields.values}
              errors={fields.errors}
              idPrefix={fields.id('rooms')}
              onChange={(cabinType, value) => fields.change(`room:${cabinType}`, value)}
              inventoryAvailable={inventoryAvailable}
              inventoryUnavailableReason={inventoryUnavailableReason}
              expectedPassengers={expectedPassengers}
            />
          </div>

          <div className={styles.formSection}>
            <h4 className={styles.groupTitle}>Gói du thuyền, phụ trợ và chỉ tiêu vận hành</h4>
            <div className={styles.formSubGrid}>
              <CrmTextField
                fields={fields}
                name="packageCount"
                label="Số lượng gói dự kiến (gói)"
                inputMode="numeric"
                maxLength={10}
                hint={expectedPassengers != null ? `Số nguyên từ 0, tối đa ${expectedPassengers} khách dự kiến.` : 'Số nguyên từ 0.'}
              />
              <CrmTextField
                fields={fields}
                name="packageNet"
                label="Doanh thu thuần mỗi gói (VND / gói)"
                inputMode="decimal"
                maxLength={20}
                hint="Bắt buộc lớn hơn 0 khi số lượng gói dự kiến lớn hơn 0."
              />
              <CrmTextField
                fields={fields}
                name="ancillary"
                label="Doanh thu phụ trợ thuần (VND / khách)"
                inputMode="decimal"
                maxLength={20}
                hint="Tính trên mỗi khách dự kiến (sau khi loại các khoản thu hộ)."
              />
              <CrmTextField
                fields={fields}
                name="avgOccupancy"
                label="Công suất phòng bình quân (khách / phòng)"
                inputMode="decimal"
                maxLength={6}
                hint="Tùy chọn, từ 0.01 đến 2.00 khách/phòng. Chỉ lưu để theo dõi căn cứ."
              />
              <CrmTextField
                fields={fields}
                name="minimum"
                label="Khách tối thiểu vận hành (khách)"
                inputMode="numeric"
                maxLength={10}
                hint="Số nguyên dương (tùy chọn)."
              />
              {!isV3Mode && (
                <CrmTextField
                  fields={fields}
                  name="fare"
                  label="Doanh thu vé thuần mỗi khách (VND / khách)"
                  inputMode="decimal"
                  maxLength={20}
                  hint="Dùng cho chuyến lịch sử không áp dụng cơ cấu phòng V3."
                />
              )}
            </div>
            {isV3Mode && assumption.forecastNetFareVnd != null && (
              <Notice title="Đã lưu giả định vé thuần lịch sử" tone="neutral">
                <p>Giá trị lịch sử ({formatMoney(assumption.forecastNetFareVnd)} / khách) được giữ nguyên; dự báo V3 sử dụng cơ cấu phòng dự kiến ở trên.</p>
              </Notice>
            )}
          </div>

          <div className={styles.formSection}>
            <CrmTextField
              fields={fields}
              name="note"
              label="Căn cứ dự báo (bắt buộc, tối đa 2000 ký tự)"
              maxLength={2000}
              multiline
            />
          </div>
        </>
      )}
    </CrmRevisionEditor>
  )
}
