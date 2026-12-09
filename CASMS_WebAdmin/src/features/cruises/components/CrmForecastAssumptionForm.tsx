import { useMemo } from 'react'
import { cabinTypeLabel } from '@/shared/i18n/business-copy'
import { Button, Notice, RecordFacts } from '@/shared/ui'
import { crmV3Api, type Assumption, type AssumptionInput } from '../api/crm-v3-api'
import {
  computeRoomMixCapacity,
  decimalText,
  evaluatePackageAssumption,
  formatDecimal,
  formatEconomicsBlocker,
  formatMoney,
  positivePricePackageOptions,
  readDecimalInput,
  readNonNegativeIntegerInput,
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
  actorId = null,
  shipId = null,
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
  actorId?: string | null
  shipId?: string | null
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
  const activeAssumption = latestAssumption ?? assumption
  const packageOptions = useMemo(() => activeAssumption.packageOptions ?? [], [activeAssumption.packageOptions])
  const pricedOptions = useMemo(() => positivePricePackageOptions(packageOptions), [packageOptions])
  const suggestedPackageCount = activeAssumption.suggestedPackageCount ?? null

  const latestBasis = useMemo(() => {
    const invKey = rows
      .map(row => `${row.cabinType}:${row.inventory?.availableSingleCabins ?? 'x'}/${row.inventory?.availableDoubleCabins ?? 'x'}/${row.inventory?.maxForecastRooms ?? row.inventory?.physicalCount ?? 'x'}:${row.proposal?.revision ?? 'x'}:${row.proposal?.stale ? '1' : '0'}`)
      .join(',')
    const pkgKey = packageOptions
      .map(opt => `${opt.packageId}:${decimalText(opt.netPriceVnd)}:${opt.status}`)
      .join(',')
    return [
      actorId ?? '',
      cruiseId,
      shipId ?? '',
      expectedPassengers ?? '',
      latestAssumption?.revision ?? '',
      suggestedPackageCount ?? '',
      invKey,
      pkgKey,
    ].join('|')
  }, [actorId, cruiseId, shipId, expectedPassengers, latestAssumption?.revision, suggestedPackageCount, rows, packageOptions])

  return (
    <CrmRevisionEditor
      title="Cập nhật giả định dự báo kinh tế"
      initial={initial}
      revision={assumption.revision}
      latestRevision={latestAssumption?.revision}
      latestBasis={latestBasis}
      writable={writable}
      review={latestAssumption && (
        <RecordFacts entries={[
          ['Cơ cấu phòng hiện tại', formatRoomsBrief(latestAssumption.forecastRoomsByType)],
          ['Số gói dự kiến hiện tại', latestAssumption.forecastPackageCount == null ? 'Chưa nhập' : formatDecimal(latestAssumption.forecastPackageCount, 'gói')],
          ['Doanh thu thuần mỗi gói hiện tại', latestAssumption.forecastPackageNetVnd == null ? 'Chưa nhập (áp dụng quy tắc máy chủ)' : `${formatMoney(latestAssumption.forecastPackageNetVnd)} / gói`],
          ['Công suất bình quân tự tính hiện tại', latestAssumption.derivedAvgOccupancy == null ? 'Chưa xác định' : `${formatDecimal(latestAssumption.derivedAvgOccupancy)} khách / phòng`],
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
        const countsByType: Record<string, number> = {}

        // 1. Validate room mix counts against canonical forecast limits
        for (const row of rows) {
          const key = `room:${row.cabinType}`
          const raw = (v[key] ?? '').trim()
          if (!raw) {
            countsByType[row.cabinType] = 0
            continue
          }
          const count = readNonNegativeIntegerInput(raw)
          if (count == null) {
            errors[key] = 'Nhập số nguyên không âm (từ 0).'
            continue
          }
          countsByType[row.cabinType] = count
          const maxRooms = row.inventory?.hasForecastLimits && row.inventory.maxForecastRooms != null
            ? row.inventory.maxForecastRooms
            : row.inventory?.physicalCount ?? null
          if (maxRooms != null && count > maxRooms) {
            errors[key] = row.inventory?.hasForecastLimits
              ? `Không vượt quá ${maxRooms} phòng sẵn sàng cho dự báo.`
              : `Không vượt quá ${maxRooms} phòng vật lý.`
          }
        }

        const capSummary = computeRoomMixCapacity(rows, countsByType, expectedPassengers)
        if (
          capSummary.totalRooms > 0
          && capSummary.hasAllLimits
          && expectedPassengers != null
          && capSummary.totalRoomCap < expectedPassengers
        ) {
          const firstRowKey = rows[0] ? `room:${rows[0].cabinType}` : 'note'
          if (!errors[firstRowKey]) {
            errors[firstRowKey] = `Tổng sức chứa cơ cấu phòng (${capSummary.totalRoomCap} khách) thấp hơn ${expectedPassengers} khách dự kiến.`
          }
        }

        // 2. Minimum operational passengers (positive integer when provided)
        const minimum = (v.minimum ?? '').trim()
        if (minimum && (readDecimalInput(minimum, 10, 0) == null || Number(minimum) > 2147483647)) {
          errors.minimum = 'Nhập số nguyên dương tối đa 2.147.483.647 khách.'
        }

        // 3. Package count & net amount consistency (ECO-R1.3 Cases A–E)
        const pkgValidation = evaluatePackageAssumption({
          rawPkgCount: v.packageCount ?? '',
          rawPkgNet: v.packageNet ?? '',
          packageOptions,
          expectedPassengers,
        })
        if (pkgValidation.packageCountError) errors.packageCount = pkgValidation.packageCountError
        if (pkgValidation.packageNetError) errors.packageNet = pkgValidation.packageNetError

        // 4. Ancillary net per passenger
        const rawAnc = (v.ancillary ?? '').trim()
        if (rawAnc && readDecimalInput(rawAnc, 15, 4) == null) {
          errors.ancillary = 'Nhập từ 0, tối đa 15 chữ số nguyên và 4 chữ số thập phân.'
        }

        // 5. Legacy fare (only when non-V3)
        if (!isV3Mode) {
          const rawFare = (v.fare ?? '').trim()
          if (rawFare && readDecimalInput(rawFare, 15, 4) == null) {
            errors.fare = 'Nhập từ 0, tối đa 15 chữ số nguyên và 4 chữ số thập phân.'
          }
        }

        // 6. Required assumption note (max 2000 chars)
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
        const rawAnc = (v.ancillary ?? '').trim()
        const rawMin = (v.minimum ?? '').trim()

        // ECO-R1.2: forecastAvgOccupancy is derived by Backend (never sent as manual override).
        // ECO-BE-02: Backend persists forecastPackageNetVnd amount only (never sends forecastPackageId).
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
          forecastAvgOccupancy: null,
        }
        return crmV3Api.saveAssumption(cruiseId, body)
      }}
    >
      {fields => {
        const liveCounts: Record<string, number> = {}
        for (const row of rows) {
          const parsed = readNonNegativeIntegerInput(fields.values[`room:${row.cabinType}`] ?? '')
          liveCounts[row.cabinType] = parsed ?? 0
        }
        const liveCapacity = computeRoomMixCapacity(rows, liveCounts, expectedPassengers)
        const pkgEval = evaluatePackageAssumption({
          rawPkgCount: fields.values.packageCount ?? '',
          rawPkgNet: fields.values.packageNet ?? '',
          packageOptions,
          expectedPassengers,
        })

        return (
          <>
            {activeAssumption.blockers.length > 0 && (
              <div className={styles.formSection}>
                <Notice title="Các điều kiện giả định cần xử lý từ máy chủ" tone="warning">
                  <ul className={styles.warningList}>
                    {activeAssumption.blockers.map(code => (
                      <li key={code}>{formatEconomicsBlocker(code)}</li>
                    ))}
                  </ul>
                </Notice>
              </div>
            )}

            <div className={styles.formSection}>
              <h4 className={styles.groupTitle}>Cơ cấu phòng dự kiến</h4>
              <p className={styles.muted}>
                Nhập số phòng dự kiến cho từng loại phòng (số nguyên từ 0). Sức chứa tối đa tuân theo quy tắc phòng đơn/đôi của máy chủ; công suất bình quân được tự tính từ số khách dự kiến chia tổng số phòng dự kiến.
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
              <RecordFacts entries={[
                [
                  'Công suất bình quân (tự tính, chỉ đọc)',
                  liveCapacity.derivedOccupancy != null
                    ? `${formatDecimal(liveCapacity.derivedOccupancy)} khách / phòng`
                    : 'Nhập số phòng dự kiến > 0 để tự tính',
                ],
              ]} />
            </div>

            <div className={styles.formSection}>
              <div className={styles.econHead}>
                <h4 className={styles.groupTitle}>Gói dịch vụ, phụ trợ và chỉ tiêu vận hành</h4>
                {suggestedPackageCount != null && (
                  <Button
                    type="button"
                    tone="secondary"
                    size="compact"
                    autoWidth
                    onClick={() => fields.change('packageCount', String(suggestedPackageCount))}
                  >
                    Áp dụng số gói gợi ý ({formatDecimal(suggestedPackageCount, 'gói')})
                  </Button>
                )}
              </div>

              {packageOptions.length > 0 && (
                <div className={styles.packageOptionBox} role="group" aria-label="Danh sách gói dịch vụ làm căn cứ đơn giá">
                  <p className={styles.muted}>
                    Gói dịch vụ hiện có trên chuyến (chọn một gói để điền nhanh đơn giá thuần mỗi gói; hệ thống lưu giá trị VND đã chọn):
                  </p>
                  <div className={styles.packageOptionList}>
                    {packageOptions.map(opt => {
                      const hasPrice = opt.netPriceVnd != null && positivePricePackageOptions([opt]).length > 0
                      return (
                        <div key={opt.packageId} className={styles.packageOptionRow}>
                          <div>
                            <strong>{opt.packageName}</strong>{' '}
                            <span className={styles.code}>{opt.packageCode}</span>
                            <div className={styles.muted}>
                              {hasPrice ? `${formatMoney(opt.netPriceVnd, 'VND')} / gói` : 'Chưa có đơn giá dương'}
                            </div>
                          </div>
                          {hasPrice && (
                            <Button
                              type="button"
                              tone="secondary"
                              size="compact"
                              autoWidth
                              onClick={() => fields.change('packageNet', decimalText(opt.netPriceVnd))}
                            >
                              Chọn làm căn cứ giá
                            </Button>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              <div className={styles.formSubGrid}>
                <CrmTextField
                  fields={fields}
                  name="packageCount"
                  label="Số lượng gói dự kiến (gói)"
                  inputMode="numeric"
                  maxLength={10}
                  hint={
                    expectedPassengers != null
                      ? `Số nguyên từ 0 (nhập 0 để không tính doanh thu gói), tối đa ${expectedPassengers} khách dự kiến.`
                      : 'Số nguyên từ 0.'
                  }
                />
                <CrmTextField
                  fields={fields}
                  name="packageNet"
                  label="Doanh thu thuần mỗi gói (VND / gói)"
                  inputMode="decimal"
                  maxLength={20}
                  hint={pkgEval.effectiveBasisHint}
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
              {pricedOptions.length === 1 && !(fields.values.packageNet ?? '').trim() && (readNonNegativeIntegerInput(fields.values.packageCount ?? '') ?? 0) > 0 && (
                <Notice title="Tự động áp dụng đơn giá gói duy nhất" tone="info">
                  <p>
                    Khi để trống đơn giá thuần mỗi gói, máy chủ sẽ dùng đơn giá của gói duy nhất{' '}
                    <strong>{pricedOptions[0].packageName} ({pricedOptions[0].packageCode})</strong>:{' '}
                    <strong>{formatMoney(pricedOptions[0].netPriceVnd, 'VND')} / gói</strong>.
                  </p>
                </Notice>
              )}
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
        )
      }}
    </CrmRevisionEditor>
  )
}
