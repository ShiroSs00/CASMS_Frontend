import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { businessErrorMessage } from '@/shared/api/business-errors'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Button, Field, Loading, Modal, Notice } from '@/shared/ui'
import { useSessionAccess } from '@/shared/auth'
import { asmSupplyApi, selectionsFor, type SupplyOption, type SupplySelection, type SupplyTarget } from '../api/asm-v3-api'
import { cruiseMenuApi } from '../api/cruise-menu-api'
import { cruiseStaffApi } from '../api/cruise-staff-api'
import { formatDecimal } from '../model/crm-v3-economics'
import {
  classifySupplyOption,
  componentLabel,
  engagementLabel,
  estimatedSupplyAmount,
  formatSupplyAmount,
  needsPlanningEstimateFlag,
  optionMissingConditions,
  optionSelectable,
  quantityError,
  supplyErrorMessages,
  supplyKindLabels,
  type SupplyOptionCategory,
} from '../model/service-supply'
import styles from './AsmV3.module.css'

function unitCostText({ unitCost, currency, unit }: Pick<SupplySelection, 'unitCost' | 'currency' | 'unit'>) {
  return [formatSupplyAmount(unitCost, currency), unit ? '/ ' + unit : null].filter(Boolean).join(' ')
}

function deliveryText(row: Pick<SupplyOption, 'engagementType' | 'stationId'>) {
  if (row.engagementType === 'LONG_TERM') return row.stationId ? 'Dài hạn · Có điểm phục vụ' : 'Dài hạn · Chưa có điểm phục vụ'
  if (row.engagementType === 'SHORT_TERM') return 'Ngắn hạn'
  return row.stationId ? 'Có điểm phục vụ' : null
}

function errorText(cause: unknown) {
  if (!(cause instanceof ApiError)) return 'Chưa đọc được dữ liệu nguồn cung.'
  const messages: Record<string, string> = {
    CRUISE_SUPPLY_OFFERING_INVALID: 'Phương án này không còn phù hợp với thời gian hoặc phạm vi chương trình.',
    CRUISE_SUPPLY_STATION_REQUIRED: 'Phương án dài hạn cần điểm phục vụ hợp lệ trên tàu. Liên hệ Điều phối vận hành.',
    CRUISE_SUPPLY_ALREADY_SELECTED: 'Chương trình đã có lựa chọn nguồn cung. Hãy đối chiếu lựa chọn hiện hành.',
    CRUISE_SUPPLY_QUANTITY_EXCEEDED: 'Số lượng vượt giới hạn của phương án.',
    CRUISE_SUPPLY_SCOPE_FORBIDDEN: 'Bạn không còn quyền điều chỉnh nguồn cung của chuyến này.',
    SERVICE_SCHEDULE_HAS_SUPPLY: 'Lịch dịch vụ đang có nguồn cung. Đối chiếu lựa chọn hiện hành trước khi điều chỉnh.'
  }
  return supplyErrorMessages[cause.code ?? ''] ?? messages[cause.code ?? ''] ?? businessErrorMessage(cause.code, cause.message)
}

export function AsmSupplyRow({ name, rows, supplierNames, canEdit, onOpen }: {
  name: string
  rows: SupplySelection[]
  supplierNames: ReadonlyMap<string, string>
  canEdit: boolean
  onOpen: () => void
}) {
  const active = rows.find(row => row.status !== 'CANCELLED')
  const duplicate = rows.filter(row => row.status !== 'CANCELLED').length > 1
  return <section className={styles.supply} aria-label={`Nguồn cung · ${name}`}>
    {duplicate && <p role="status">Có nhiều lựa chọn hiện hành. Cần đối chiếu trước khi chỉnh sửa.</p>}
    {active
      ? <span>Nguồn cung: {(active.supplierId ? supplierNames.get(active.supplierId) : null) ?? 'Chưa xác minh tên nhà cung cấp'} · {formatDecimal(active.quantity)} {active.unit} · Giá vốn {unitCostText(active)} · Thành tiền dự kiến {estimatedSupplyAmount(active.quantity, active.unitCost, active.currency)}</span>
      : <span>Chưa chọn nguồn cung</span>}
    {active && deliveryText(active) && <span>{deliveryText(active)}</span>}
    {active && active.status !== 'DRAFT' && <span>Nguồn cung đã khóa</span>}
    {rows.some(row => row.status === 'CANCELLED') && <span>Có lựa chọn đã hủy</span>}
    {(canEdit && (!active || active.status === 'DRAFT') || rows.length > 0) && <Button size="compact" tone="secondary" autoWidth onClick={onOpen}>
      {canEdit && !active ? 'Chọn nguồn cung' : 'Xem nguồn cung'}
    </Button>}
  </section>
}

type Pending =
  | { action: 'select'; offeringId: string; quantity: number; allowPlanningEstimate: boolean }
  | { action: 'cancel'; assignmentId: string }

type OptionFilter = 'ALL' | SupplyOptionCategory

type SelectionProps = {
  cruiseId: string
  target: SupplyTarget
  rows: SupplySelection[] | null
  supplierNames: ReadonlyMap<string, string>
  canEdit: boolean
  allowPlanning?: boolean
  revision: number | undefined
  onClose: () => void
  onChanged: () => void
}
export function AsmSupplySelection(props: SelectionProps) {
  const access = useSessionAccess()
  return <AsmSupplySelectionInner key={JSON.stringify([access.userId, props.cruiseId, props.target.kind, props.target.id])} {...props}/>
}
function AsmSupplySelectionInner({ cruiseId, target, rows, supplierNames, canEdit, allowPlanning = false, revision, onClose, onChanged }: SelectionProps) {
  const access = useSessionAccess()
  const [offeringId, setOfferingId] = useState('')
  const [quantity, setQuantity] = useState('')
  const [optionFilter, setOptionFilter] = useState<OptionFilter>('ALL')
  const [guidanceUserId, setGuidanceUserId] = useState('')
  const [guidanceMessage, setGuidanceMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState<Pending | null>(null)
  const [forbidden, setForbidden] = useState(false)
  const [verified, setVerified] = useState<{ source: typeof rows; rows: SupplySelection[] } | null>(null)
  const lock = useRef(false)
  const currentRows = verified?.source === rows ? verified.rows : rows ?? []
  const active = currentRows.find(row => row.status !== 'CANCELLED')
  const writable = canEdit && !forbidden && rows !== null && currentRows.filter(row => row.status !== 'CANCELLED').length <= 1
  const includePlanning = writable && allowPlanning
  const canWriteNow = useRef(false)
  useLayoutEffect(() => {
    canWriteNow.current = writable
    return () => { canWriteNow.current = false }
  }, [writable])
  const choosing = writable && !active && !pending
  const optionsScope = 'asm-supply-options:' + access.userId + ':' + cruiseId + ':' + target.kind + ':' + target.id + ':plan=' + includePlanning
  const options = useReadQuery(optionsScope + ':' + revision + ':' + choosing,
    useCallback(signal => choosing ? asmSupplyApi.options(cruiseId, target, signal, includePlanning) : Promise.resolve(null), [choosing, cruiseId, includePlanning, target]),
    optionsScope)
  const draftOption = options.data?.find(row => row.offeringId === offeringId)
  const selected = options.data?.find(row => row.offeringId === offeringId && optionSelectable(row, target.kind, includePlanning))
  const selectedNeedsPlanningEstimate = selected ? needsPlanningEstimateFlag(selected, includePlanning) : false
  const normalized = quantity.trim().replace(',', '.')
  const numeric = Number(normalized)
  const quantityValid = quantityError(normalized) === null &&
    (selected?.maxQuantity == null || numeric <= selected.maxQuantity)
  const optionsFresh = !options.stale && !!options.data

  const categorizedOptions = (options.data ?? []).map(row => ({
    row,
    category: classifySupplyOption(row, target.kind, includePlanning),
    selectable: optionSelectable(row, target.kind, includePlanning),
    missingConditions: optionMissingConditions(row, target.kind),
  }))
  const planningCount = categorizedOptions.filter(item => item.category === 'PLANNING').length
  const operationalCount = categorizedOptions.filter(item => item.category === 'OPERATIONAL').length
  const ineligibleCount = categorizedOptions.filter(item => item.category === 'INELIGIBLE').length
  const visibleOptions = optionFilter === 'ALL'
    ? categorizedOptions
    : categorizedOptions.filter(item => item.category === optionFilter)

  async function reconcile(intent: Pending, knownRejected = false) {
    const all = selectionsFor(await asmSupplyApi.list(cruiseId), target)
    const matched = intent.action === 'select'
      ? all.filter(row => row.status !== 'CANCELLED').length === 1 && all.some(row => ['DRAFT', 'CONFIRMED'].includes(row.status) && row.offeringId === intent.offeringId && Number(row.quantity) === intent.quantity)
      : all.some(row => row.assignmentId === intent.assignmentId && row.status === 'CANCELLED')
    setVerified({ source: rows, rows: all })
    if (!matched && !knownRejected) {
      setError('Chưa xác nhận thay đổi theo dữ liệu hiện hành. Tiếp tục đối chiếu trước khi gửi yêu cầu khác.')
      onChanged()
      return
    }
    setPending(null)
    setConfirmCancel(false)
    onChanged()
    if (knownRejected) setError(supplyErrorMessages.CRUISE_SUPPLY_ALREADY_SELECTED)
    if (matched && intent.action === 'select') onClose()
    if (matched && intent.action === 'cancel') {
      setOfferingId('')
      setQuantity('')
      setError(all.some(row => row.status !== 'CANCELLED') ? 'Một lựa chọn khác đang có hiệu lực.' : '')
    }
  }

  async function run(intent: Pending, retryRead = false) {
    if (lock.current || !retryRead && (!writable || !!pending)) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      if (!retryRead) {
        if (intent.action === 'cancel') {
          const latest = selectionsFor(await asmSupplyApi.list(cruiseId), target)
          if (latest.filter(row => row.status !== 'CANCELLED').length !== 1 || !latest.some(row => row.assignmentId === intent.assignmentId && row.status === 'DRAFT')) {
            setVerified({ source: rows, rows: latest })
            setConfirmCancel(false)
            setError('Nguồn cung đã thay đổi. Kiểm tra lựa chọn hiện hành.')
            onChanged()
            return
          }
          if (!canWriteNow.current) {
            setError('Quyền chỉnh sửa hoặc dữ liệu lịch đã thay đổi. Đối chiếu trước khi hủy.')
            return
          }
          await asmSupplyApi.cancel(cruiseId, target)
        } else {
          const result = await asmSupplyApi.select(
            cruiseId,
            target,
            intent.offeringId,
            normalized,
            intent.allowPlanningEstimate ? { allowPlanningEstimate: true } : undefined,
          )
          if (!result?.assignmentId || result.offeringId !== intent.offeringId || Number(result.quantity) !== intent.quantity ||
              !selectionsFor([result], target).length || result.status === 'CANCELLED') throw new Error()
        }
      }
      setPending(intent)
      await reconcile(intent)
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409 && !retryRead) {
        setPending(intent)
        try { await reconcile(intent, true) } catch { setError('Nguồn cung đã thay đổi. Đọc lại dữ liệu trước khi thao tác tiếp.') }
      } else if (retryRead || mutationOutcomeUnknown(cause)) {
        setPending(intent)
        setError('Chưa xác nhận được kết quả. Đối chiếu với máy chủ trước khi tiếp tục.')
      } else {
        if (cause instanceof ApiError && [401, 403].includes(cause.status)) setForbidden(true)
        setError(errorText(cause))
        options.retry()
        onChanged()
      }
    } finally {
      setBusy(false)
      lock.current = false
    }
  }

  const canLoadInternalStaff = target.kind === 'ACTIVITY' && writable
  const internalStaffQuery = useReadQuery(
    `asm-internal-guidance-staff:${cruiseId}:${canLoadInternalStaff}`,
    useCallback(
      signal => (canLoadInternalStaff ? cruiseStaffApi.list(cruiseId, signal) : Promise.resolve(null)),
      [cruiseId, canLoadInternalStaff],
    ),
  )
  const eligibleInternalStaff = (internalStaffQuery.data ?? []).filter(
    row => row.status === 'ACTIVE' && row.roleInCruise !== 'ADMIN',
  )

  async function saveInternalGuidance() {
    if (!guidanceUserId || busy || lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    setGuidanceMessage('')
    try {
      await cruiseMenuApi.configureInternalGuidance(cruiseId, target.id, guidanceUserId)
      setGuidanceMessage('Đã cấu hình hướng dẫn nội bộ bằng nhân sự công ty cho hoạt động này.')
      onChanged()
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  const formId = 'asm-supply-quantity-form'
  return <Modal title="Nguồn cung" description={target.name} busy={busy || !!pending} dirty={!!(offeringId || quantity) && !pending}
    onClose={onClose} footer={<>
      {!pending && <Button tone="secondary" onClick={confirmCancel ? () => setConfirmCancel(false) : onClose} disabled={busy}>{confirmCancel ? 'Quay lại' : 'Đóng'}</Button>}
      {pending && <Button onClick={() => void run(pending, true)} disabled={busy}>Đối chiếu lựa chọn</Button>}
      {!pending && writable && active?.status === 'DRAFT' && (confirmCancel
        ? <Button tone="danger" disabled={busy} onClick={() => void run({ action: 'cancel', assignmentId: active.assignmentId })}>Xác nhận hủy</Button>
        : <Button tone="secondary" disabled={busy} onClick={() => setConfirmCancel(true)}>Hủy để thay nguồn cung</Button>)}
      {choosing && (
        <Button type="submit" form={formId} disabled={busy || !optionsFresh || !selected || !quantityValid}>
          {selectedNeedsPlanningEstimate ? 'Lưu nguồn cung dự kiến' : 'Lưu lựa chọn nguồn cung'}
        </Button>
      )}
    </>}>
    {error && <Notice title="Chưa hoàn tất thao tác" tone="warning">{error}</Notice>}
    {active && <div className={styles.supply}>
      <p>{(active.supplierId ? supplierNames.get(active.supplierId) : null) ?? 'Chưa xác minh tên nhà cung cấp'} · {formatDecimal(active.quantity)} {active.unit}</p>
      <p>Giá vốn {unitCostText(active)}{deliveryText(active) ? ' · ' + deliveryText(active) : ''}</p>
      <p>Thành tiền dự kiến {estimatedSupplyAmount(active.quantity, active.unitCost, active.currency)} · {componentLabel(active.costComponent)}</p>
    </div>}
    {confirmCancel && <Notice title="Hủy lựa chọn hiện tại?" tone="warning">Sau khi máy chủ xác nhận hủy, bạn có thể chọn phương án khác.</Notice>}
    {currentRows.filter(row => row.status === 'CANCELLED').map(row =>
      <p key={row.assignmentId}>Đã hủy · {(row.supplierId ? supplierNames.get(row.supplierId) : null) ?? 'Nguồn cung trước đó'} · {formatDecimal(row.quantity)} {row.unit} · Giá vốn {unitCostText(row)}</p>)}
    {!writable && !pending && <p role="status">Nguồn cung chỉ đọc. Đối chiếu phân công, trạng thái và dữ liệu hiện hành trước khi chỉnh sửa.</p>}
    {(!choosing || !optionsFresh || !options.data?.length) && !active && (offeringId || quantity) && <div className={styles.supply}>
      {offeringId && <p>Phương án đã chọn · {draftOption ? `${draftOption.supplierName} · ${draftOption.code}` : 'Chờ đối chiếu lại'}</p>}
      <Field label="Số lượng" htmlFor="asm-supply-quantity"><input id="asm-supply-quantity" value={quantity} disabled readOnly/></Field>
    </div>}
    {choosing && (options.loading || options.refreshing) && <Loading label="Đang tải phương án cung ứng…" />}
    {choosing && options.error && <Notice title="Không tải được phương án" tone="error">
      <p>{errorText(options.error)}</p><Button tone="secondary" size="compact" onClick={options.retry}>Tải lại</Button>
    </Notice>}
    {choosing && optionsFresh && options.data?.length === 0 && <Notice title="Chưa có phương án cung ứng phù hợp" tone="warning">Liên hệ Điều phối vận hành để kiểm tra hợp đồng hoặc điểm phục vụ.</Notice>}
    {canLoadInternalStaff && (
      <div className={styles.supply}>
        <strong>Hoặc cấu hình hướng dẫn nội bộ (nhân sự công ty)</strong>
        {guidanceMessage && <Notice title="Đã cấu hình hướng dẫn nội bộ" tone="success">{guidanceMessage}</Notice>}
        {internalStaffQuery.loading && <Loading label="Đang tải danh sách nhân sự công ty được phân công trên chuyến…" />}
        {internalStaffQuery.error && (
          <Notice title="Chưa tải được danh sách nhân sự nội bộ" tone="warning">
            {errorText(internalStaffQuery.error)}
          </Notice>
        )}
        {!internalStaffQuery.loading && !internalStaffQuery.error && (
          <>
            <Field
              htmlFor="asm-internal-guidance-user"
              label="Nhân sự công ty phụ trách hướng dẫn"
              hint="Chỉ áp dụng khi hoạt động danh mục cho phép hướng dẫn nội bộ và nhân sự đang được phân công hoạt động trên chuyến."
            >
              <select
                id="asm-internal-guidance-user"
                value={guidanceUserId}
                disabled={busy || eligibleInternalStaff.length === 0}
                onChange={e => setGuidanceUserId(e.target.value)}
              >
                <option value="">Chọn nhân sự phụ trách…</option>
                {eligibleInternalStaff.map(member => (
                  <option key={member.userId} value={member.userId}>
                    {member.fullName ? `${member.fullName} (${member.username})` : member.username}
                  </option>
                ))}
              </select>
            </Field>
            <Button
              size="compact"
              tone="secondary"
              autoWidth
              disabled={busy || !guidanceUserId}
              onClick={() => void saveInternalGuidance()}
            >
              Áp dụng hướng dẫn nội bộ
            </Button>
          </>
        )}
      </div>
    )}
    {choosing && optionsFresh && !!options.data?.length && <form id={formId} className={styles.supplyForm} onSubmit={event => {
      event.preventDefault()
      if (!busy && optionsFresh && selected && quantityValid) {
        void run({
          action: 'select',
          offeringId,
          quantity: numeric,
          allowPlanningEstimate: selectedNeedsPlanningEstimate,
        })
      }
    }}>
      <div className={styles.filterBar} role="group" aria-label="Lọc nhóm nguồn cung">
        <button
          type="button"
          className={`${styles.filterChip} ${optionFilter === 'ALL' ? styles.filterChipActive : ''}`}
          aria-pressed={optionFilter === 'ALL'}
          onClick={() => setOptionFilter('ALL')}
        >
          Tất cả ({categorizedOptions.length})
        </button>
        {planningCount > 0 && (
          <button
            type="button"
            className={`${styles.filterChip} ${optionFilter === 'PLANNING' ? styles.filterChipActive : ''}`}
            aria-pressed={optionFilter === 'PLANNING'}
            onClick={() => setOptionFilter('PLANNING')}
          >
            Lập dự toán ({planningCount})
          </button>
        )}
        {operationalCount > 0 && (
          <button
            type="button"
            className={`${styles.filterChip} ${optionFilter === 'OPERATIONAL' ? styles.filterChipActive : ''}`}
            aria-pressed={optionFilter === 'OPERATIONAL'}
            onClick={() => setOptionFilter('OPERATIONAL')}
          >
            Vận hành ({operationalCount})
          </button>
        )}
        {ineligibleCount > 0 && (
          <button
            type="button"
            className={`${styles.filterChip} ${optionFilter === 'INELIGIBLE' ? styles.filterChipActive : ''}`}
            aria-pressed={optionFilter === 'INELIGIBLE'}
            onClick={() => setOptionFilter('INELIGIBLE')}
          >
            Chưa đủ điều kiện ({ineligibleCount})
          </button>
        )}
      </div>
      <fieldset disabled={busy} className={styles.options}>
        <legend>
          {optionFilter === 'PLANNING'
            ? 'Nguồn cung phục vụ lập dự toán'
            : optionFilter === 'OPERATIONAL'
              ? 'Nguồn cung đủ điều kiện vận hành'
              : optionFilter === 'INELIGIBLE'
                ? 'Nguồn cung chưa đủ điều kiện sử dụng'
                : 'Phương án cung ứng'}
        </legend>
        {visibleOptions.map(({ row, category, selectable, missingConditions }) => {
          const isSelected = offeringId === row.offeringId
          const showStation = target.kind === 'SERVICE' && (row.engagementType === 'LONG_TERM' || row.stationId !== null)
          return (
            <label
              key={row.offeringId}
              className={`${styles.option} ${isSelected ? styles.optionSelected : ''} ${!selectable ? styles.optionDisabled : ''}`}
            >
              <input
                type="radio"
                name="asm-offering"
                disabled={!selectable}
                checked={isSelected}
                onChange={() => setOfferingId(row.offeringId)}
              />
              <span>
                <span className={styles.optionHeader}>
                  <strong>{row.supplierName} · {row.code}</strong>
                  <span
                    className={
                      category === 'OPERATIONAL'
                        ? styles.optionStatusOperational
                        : category === 'PLANNING'
                          ? styles.optionStatusPlanning
                          : styles.optionStatusIneligible
                    }
                  >
                    {category === 'OPERATIONAL'
                      ? 'Đủ điều kiện vận hành'
                      : category === 'PLANNING'
                        ? 'Dùng lập dự toán'
                        : 'Chưa đủ điều kiện'}
                  </span>
                </span>
                <span className={styles.optionMeta}>
                  <span>{supplyKindLabels[target.kind]} · {target.name}</span>
                  <span>
                    {engagementLabel(row.engagementType)} · {componentLabel(row.costComponent)}
                  </span>
                  <span className={styles.optionRow}>
                    <span>Đơn giá vốn ({row.unit})</span>
                    <span className={styles.optionPrice}>{unitCostText(row)}</span>
                  </span>
                  {row.maxQuantity != null && (
                    <span className={styles.optionRow}>
                      <span>Số lượng tối đa</span>
                      <span>{row.maxQuantity.toLocaleString('vi-VN')}</span>
                    </span>
                  )}
                  {showStation && (
                    <span className={styles.optionRow}>
                      <span>Điểm phục vụ</span>
                      <span>{row.stationId ? 'Đã bố trí' : 'Chưa bố trí'}</span>
                    </span>
                  )}
                </span>
                {missingConditions.length > 0 && (
                  <details className={styles.optionBlockers}>
                    <summary>Cần hoàn thiện trước khi vận hành ({missingConditions.length})</summary>
                    <ul>
                      {missingConditions.map(reason => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                  </details>
                )}
                {!selectable && missingConditions.length === 0 && (
                  <span className={styles.optionStatusIneligible}>Phương án chưa đủ điều kiện sử dụng</span>
                )}
              </span>
            </label>
          )
        })}
      </fieldset>
      {selectedNeedsPlanningEstimate && (
        <p className={styles.planningNote} role="status">
          Nguồn cung này dùng để tính ngân sách chuyến. Cần hoàn thiện điều kiện vận hành trước các bước xác nhận tiếp theo.
        </p>
      )}
      <Field label="Số lượng" htmlFor="asm-supply-quantity"
        error={quantity && !quantityValid ? 'Nhập số lớn hơn 0, tối đa 2 chữ số thập phân và trong giới hạn của phương án.' : undefined}
        hint={selected?.unit ? 'Đơn vị theo phương án: ' + selected.unit : undefined}>
        <input id="asm-supply-quantity" inputMode="decimal" value={quantity} disabled={busy} onChange={event => setQuantity(event.target.value)} />
      </Field>
      {selected && quantityValid && (
        <div className={styles.estimateSummary}>
          <span>Chi phí dự kiến</span>
          <strong className={styles.estimateValue}>{estimatedSupplyAmount(normalized, selected.unitCost, selected.currency)}</strong>
        </div>
      )}
    </form>}
  </Modal>
}
