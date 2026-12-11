import { useMemo } from 'react'
import { cabinTypeLabel } from '@/shared/i18n/business-copy'
import { Button, Notice, RecordFacts } from '@/shared/ui'
import { crmV3Api, type Assumption, type AssumptionInput } from '../api/crm-v3-api'
import {
  decimalText,
  evaluatePackageAssumption,
  formatDecimal,
  formatEconomicsBlocker,
  formatMoney,
  normalizeSavedRoomsMap,
  positivePricePackageOptions,
  readDecimalInput,
  readNonNegativeIntegerInput,
  validateMinimumOperationalPassengers,
  validateRoomMixDraft,
  type RoomMixRow,
} from '../model/crm-v3-economics'
import { CrmRevisionEditor, CrmTextField } from './CrmEconomics'
import { CrmForecastRoomMix } from './CrmForecastRoomMix'
import styles from './CrmV3.module.css'

function formatRoomsBrief(rooms: Record<string, number> | null): string {
  const norm = normalizeSavedRoomsMap(rooms).normalized
  if (Object.keys(norm).length === 0) return 'Chưa thiết lập'
  return Object.entries(norm)
    .map(([code, count]) => `${cabinTypeLabel(code)}: ${formatDecimal(count, 'phòng')}`)
    .join(' · ')
}

function buildInitialValues(assumption: Assumption, rows: RoomMixRow[]): Record<string, string> {
  const effectiveMin = assumption.minPassengersMode === 'AUTO'
    ? (assumption.effectiveMinimumOperationalPassengers ?? assumption.recommendedMinimumOperationalPassengers ?? assumption.minimumOperationalPassengers)
    : assumption.minimumOperationalPassengers
  const effectivePkgCount = assumption.packageForecastMode === 'AUTO'
    ? (assumption.effectivePackageCount ?? assumption.recommendedPackageCount ?? assumption.forecastPackageCount)
    : assumption.forecastPackageCount
  const effectivePkgNet = assumption.packageForecastMode === 'AUTO'
    ? (assumption.effectivePackageNetVnd ?? assumption.recommendedPackageNetVnd ?? assumption.forecastPackageNetVnd)
    : assumption.forecastPackageNetVnd
  const base: Record<string, string> = {
    minimum: decimalText(effectiveMin),
    fare: decimalText(assumption.forecastNetFareVnd),
    ancillary: decimalText(assumption.forecastAncillaryNetVnd),
    packageCount: effectivePkgCount == null ? '' : String(effectivePkgCount),
    packageNet: decimalText(effectivePkgNet),
    note: assumption.assumptionNote ?? '',
  }
  // HF01-C + ECO-R2: Prefill from manual saved rooms when MANUAL, or from Backend recommendation when AUTO.
  const sourceRooms = assumption.roomMixMode === 'AUTO'
    ? (assumption.effectiveRoomsByType ?? assumption.recommendedRoomsByType ?? assumption.forecastRoomsByType)
    : assumption.forecastRoomsByType
  const saved = normalizeSavedRoomsMap(sourceRooms).normalized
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
  inventoryFresh = inventoryAvailable,
  inventoryUnavailableReason,
  expectedPassengers,
  focusGroup = 'all',
  onClose,
  onSaved,
  onVerifyAfterSave,
  onUnknownOutcome,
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
  inventoryFresh?: boolean
  inventoryUnavailableReason?: string
  expectedPassengers: number | null
  focusGroup?: 'all' | 'room-mix' | 'package-forecast' | 'minimum-passengers'
  onClose: () => void
  onSaved: () => void
  onVerifyAfterSave?: (savedResult: unknown, expectedRevision: number) => Promise<void>
  onUnknownOutcome?: (expectedRevision: number) => void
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
      inventoryFresh ? 'inv-fresh' : 'inv-unverified',
      invKey,
      pkgKey,
    ].join('|')
  }, [actorId, cruiseId, shipId, expectedPassengers, latestAssumption?.revision, suggestedPackageCount, inventoryFresh, rows, packageOptions])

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
      verifyAfterSave={onVerifyAfterSave}
      onUnknownOutcome={onUnknownOutcome}
      onRead={onRead}
      validate={v => {
        const errors: Record<string, string> = {}

        // 1. HF01-A/D: Canonical room mix validation (matches CrmForecastRoomMix & Backend evaluateRoomMix)
        const roomValidation = validateRoomMixDraft({
          rows,
          values: v,
          expectedPassengers,
          inventoryComplete: inventoryAvailable,
        })
        Object.assign(errors, roomValidation.fieldErrors)
        if (roomValidation.summaryErrors.length > 0) {
          const firstRowKey = rows[0] ? `room:${rows[0].cabinType}` : 'note'
          if (!errors[firstRowKey]) {
            errors[firstRowKey] = roomValidation.summaryErrors[0]
          }
        }

        // 2. HF01-B: Minimum operational passengers (empty allowed; otherwise positive integer > 0)
        const minError = validateMinimumOperationalPassengers(v.minimum ?? '')
        if (minError) {
          errors.minimum = minError
        }

        // 3. HF02-A/B: Package count & net amount consistency aligned with CruisePreparationService.saveForecastAssumption
        const pkgValidation = evaluatePackageAssumption({
          rawPkgCount: v.packageCount ?? '',
          rawPkgNet: v.packageNet ?? '',
          packageOptions,
          expectedPassengers,
          totalPlannedRooms: roomValidation.totalRooms,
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
        const parsedPkgCount = rawPkgCount ? readNonNegativeIntegerInput(rawPkgCount) : null
        // HF02-A Case 1: When count === 0, normalize outgoing net to "0" matching Backend normalization.
        const outgoingPkgNet = parsedPkgCount === 0
          ? '0'
          : (rawPkgNet ? readDecimalInput(rawPkgNet, 15, 4) : null)

        const roomChanged = rows.some(row => (v[`room:${row.cabinType}`] ?? '') !== (initial[`room:${row.cabinType}`] ?? ''))
        const pkgChanged = (v.packageCount ?? '') !== (initial.packageCount ?? '')
          || (v.packageNet ?? '') !== (initial.packageNet ?? '')
        const minChanged = (v.minimum ?? '') !== (initial.minimum ?? '')

        const nextRoomMode = (focusGroup === 'room-mix' || roomChanged)
          ? (hasAnyRoomEntry ? 'MANUAL' as const : 'AUTO' as const)
          : (assumption.roomMixMode ?? (hasAnyRoomEntry ? 'MANUAL' as const : 'AUTO' as const))
        const nextPkgMode = (focusGroup === 'package-forecast' || pkgChanged)
          ? (parsedPkgCount != null || outgoingPkgNet != null ? 'MANUAL' as const : 'AUTO' as const)
          : (assumption.packageForecastMode ?? (parsedPkgCount != null || outgoingPkgNet != null ? 'MANUAL' as const : 'AUTO' as const))
        const nextMinMode = (focusGroup === 'minimum-passengers' || minChanged)
          ? (rawMin ? 'MANUAL' as const : 'AUTO' as const)
          : (assumption.minPassengersMode ?? (rawMin ? 'MANUAL' as const : 'AUTO' as const))

        // ECO-R1.2 + ECO-R2: Preserve untouched groups' modes so editing one group never overrides others.
        const body: AssumptionInput = {
          expectedRevision,
          minimumOperationalPassengers: nextMinMode === 'MANUAL' ? (rawMin ? Number(rawMin) : null) : null,
          forecastNetFareVnd: isV3Mode
            ? (decimalText(assumption.forecastNetFareVnd) || null)
            : (v.fare.trim() ? readDecimalInput(v.fare, 15, 4) : null),
          forecastAncillaryNetVnd: rawAnc ? readDecimalInput(rawAnc, 15, 4) : null,
          assumptionNote: v.note.trim(),
          forecastRoomsByType: nextRoomMode === 'MANUAL' && hasAnyRoomEntry ? roomsMap : null,
          forecastPackageCount: nextPkgMode === 'MANUAL' ? parsedPkgCount : null,
          forecastPackageNetVnd: nextPkgMode === 'MANUAL' ? outgoingPkgNet : null,
          forecastAvgOccupancy: null,
          roomMixMode: nextRoomMode,
          packageForecastMode: nextPkgMode,
          minPassengersMode: nextMinMode,
          forecastPackageId: nextPkgMode === 'MANUAL' ? (assumption.forecastPackageId ?? null) : null,
        }
        return crmV3Api.saveAssumption(cruiseId, body)
      }}
    >
      {fields => {
        const liveRoomCheck = validateRoomMixDraft({
          rows,
          values: fields.values,
          expectedPassengers,
          inventoryComplete: inventoryAvailable,
        })
        const pkgEval = evaluatePackageAssumption({
          rawPkgCount: fields.values.packageCount ?? '',
          rawPkgNet: fields.values.packageNet ?? '',
          packageOptions,
          expectedPassengers,
          totalPlannedRooms: liveRoomCheck.totalRooms,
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
                  liveRoomCheck.derivedOccupancy != null && !liveRoomCheck.exceedsPassengers
                    ? `${formatDecimal(liveRoomCheck.derivedOccupancy)} khách / phòng`
                    : 'Nhập cơ cấu phòng hợp lệ (> 0 phòng và ≤ khách dự kiến) để tự tính',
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
                      ? `Số nguyên từ 0 (nhập 0 để không tính doanh thu gói; để trống để máy chủ áp dụng mặc định theo tổng phòng khi đủ điều kiện), tối đa ${expectedPassengers} khách dự kiến.`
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
                  hint="Số nguyên dương lớn hơn 0 (tùy chọn)."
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

              {pkgEval.normalizedZeroNet && (
                <Notice title="Không tính doanh thu gói dịch vụ (0 gói)" tone="neutral">
                  <p>Số lượng gói dự kiến bằng 0: máy chủ sẽ chuẩn hóa đơn giá gói về 0 VND và không tính doanh thu gói dịch vụ.</p>
                </Notice>
              )}

              {pkgEval.autoCountDefaultApplied && (
                <Notice title="Mặc định số lượng gói theo cơ cấu phòng" tone="info">
                  <p>
                    Khi để trống số lượng gói, máy chủ có thể mặc định theo tổng số phòng dự kiến ({formatDecimal(pkgEval.predictedEffectiveCount, 'gói')}). Giá trị chính thức sẽ được xác minh từ máy chủ sau khi lưu.
                  </p>
                </Notice>
              )}

              {pkgEval.autoPriceApplied && pricedOptions.length === 1 && (
                <Notice title="Tự động sử dụng đơn giá của gói dịch vụ duy nhất" tone="info">
                  <p>
                    Tự động sử dụng đơn giá của gói dịch vụ duy nhất{' '}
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
