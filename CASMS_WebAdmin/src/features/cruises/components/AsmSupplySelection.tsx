import { useCallback, useRef, useState } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { businessErrorMessage } from '@/shared/api/business-errors'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Button, Field, Loading, Modal, Notice } from '@/shared/ui'
import { asmSupplyApi, selectionsFor, type SupplyOption, type SupplySelection, type SupplyTarget } from '../api/asm-v3-api'
import styles from './AsmV3.module.css'

function unitCostText({ unitCost, currency, unit }: Pick<SupplyOption, 'unitCost' | 'currency' | 'unit'>) {
  const amount = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 4 }).format(unitCost)
  return [amount, currency, unit ? '/ ' + unit : null].filter(Boolean).join(' ')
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
  return messages[cause.code ?? ''] ?? businessErrorMessage(cause.code, cause.message)
}

export function AsmSupplyRow({ rows, supplierNames, canEdit, onOpen }: {
  rows: SupplySelection[]
  supplierNames: ReadonlyMap<string, string>
  canEdit: boolean
  onOpen: () => void
}) {
  const active = rows.find(row => row.status !== 'CANCELLED')
  return <div className={styles.supply}>
    {active
      ? <span>Nguồn cung: {supplierNames.get(active.supplierId) ?? 'Đã chọn nhà cung cấp'} · {active.quantity.toLocaleString('vi-VN')} {active.unit} · Giá vốn {unitCostText(active)}</span>
      : <span>Chưa chọn nguồn cung</span>}
    {active && deliveryText(active) && <span>{deliveryText(active)}</span>}
    {active && active.status !== 'DRAFT' && <span>Nguồn cung đã khóa</span>}
    {rows.some(row => row.status === 'CANCELLED') && <span>Có lựa chọn đã hủy</span>}
    {(canEdit && (!active || active.status === 'DRAFT') || rows.length > 0) && <Button size="compact" tone="secondary" autoWidth onClick={onOpen}>
      {canEdit && !active ? 'Chọn nguồn cung' : 'Xem nguồn cung'}
    </Button>}
  </div>
}

type Pending =
  | { action: 'select'; offeringId: string; quantity: number }
  | { action: 'cancel'; assignmentId: string }

export function AsmSupplySelection({ cruiseId, target, rows, supplierNames, canEdit, onClose, onChanged }: {
  cruiseId: string
  target: SupplyTarget
  rows: SupplySelection[] | null
  supplierNames: ReadonlyMap<string, string>
  canEdit: boolean
  onClose: () => void
  onChanged: () => void
}) {
  const [offeringId, setOfferingId] = useState('')
  const [quantity, setQuantity] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState<Pending | null>(null)
  const [verified, setVerified] = useState<SupplySelection[]>(rows ?? [])
  const lock = useRef(false)
  const currentRows = rows ?? verified
  const active = currentRows.find(row => row.status !== 'CANCELLED')
  const choosing = canEdit && !active && !pending
  const options = useReadQuery('asm-supply-options:' + cruiseId + ':' + target.kind + ':' + target.id + ':' + choosing,
    useCallback(signal => choosing ? asmSupplyApi.options(cruiseId, target, signal) : Promise.resolve(null), [choosing, cruiseId, target]))
  const selected = options.data?.find(row => row.offeringId === offeringId && row.selectable)
  const normalized = quantity.trim().replace(',', '.')
  const numeric = Number(normalized)
  const quantityValid = /^\d{1,10}(?:\.\d{1,2})?$/.test(normalized) && numeric > 0 &&
    (selected?.maxQuantity == null || numeric <= selected.maxQuantity)
  const optionsFresh = !options.error && !options.loading && !options.refreshing

  async function reconcile(intent: Pending) {
    const all = selectionsFor(await asmSupplyApi.list(cruiseId), target)
    const matched = intent.action === 'select'
      ? all.some(row => row.status !== 'CANCELLED' && row.offeringId === intent.offeringId && row.quantity === intent.quantity)
      : all.some(row => row.assignmentId === intent.assignmentId && row.status === 'CANCELLED')
    setVerified(all)
    setPending(null)
    setConfirmCancel(false)
    onChanged()
    if (matched && intent.action === 'select') onClose()
    if (matched && intent.action === 'cancel') {
      setOfferingId('')
      setQuantity('')
      setError(all.some(row => row.status !== 'CANCELLED') ? 'Một lựa chọn khác đang có hiệu lực.' : '')
    }
    if (!matched) setError('Chưa xác nhận thay đổi theo dữ liệu hiện hành. Hãy kiểm tra lại lựa chọn trước khi tiếp tục.')
  }

  async function run(intent: Pending, retryRead = false) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      if (!retryRead) {
        if (intent.action === 'cancel') {
          const latest = selectionsFor(await asmSupplyApi.list(cruiseId), target)
          if (!latest.some(row => row.assignmentId === intent.assignmentId && row.status === 'DRAFT')) {
            setVerified(latest)
            setConfirmCancel(false)
            setError('Nguồn cung đã thay đổi. Kiểm tra lựa chọn hiện hành.')
            onChanged()
            return
          }
          await asmSupplyApi.cancel(cruiseId, target)
        } else {
          const result = await asmSupplyApi.select(cruiseId, target, intent.offeringId, normalized)
          if (!result?.assignmentId || result.offeringId !== intent.offeringId || result.quantity !== intent.quantity ||
              !selectionsFor([result], target).length || result.status === 'CANCELLED') throw new Error()
        }
      }
      setPending(intent)
      await reconcile(intent)
    } catch (cause) {
      if (retryRead || mutationOutcomeUnknown(cause) || cause instanceof ApiError && cause.status === 409) {
        setPending(intent)
        setError('Chưa xác nhận được kết quả. Đối chiếu với máy chủ trước khi tiếp tục.')
      } else {
        setError(errorText(cause))
        options.retry()
        onChanged()
      }
    } finally {
      setBusy(false)
      lock.current = false
    }
  }

  const formId = 'asm-supply-quantity-form'
  return <Modal title="Nguồn cung" description={target.name} busy={busy || !!pending} dirty={!!(offeringId || quantity) && !pending}
    onClose={onClose} footer={<>
      {!pending && <Button tone="secondary" onClick={confirmCancel ? () => setConfirmCancel(false) : onClose} disabled={busy}>{confirmCancel ? 'Quay lại' : 'Đóng'}</Button>}
      {pending && <Button onClick={() => void run(pending, true)} disabled={busy}>Đối chiếu lựa chọn</Button>}
      {!pending && canEdit && active?.status === 'DRAFT' && (confirmCancel
        ? <Button tone="danger" disabled={busy} onClick={() => void run({ action: 'cancel', assignmentId: active.assignmentId })}>Xác nhận hủy</Button>
        : <Button tone="secondary" disabled={busy} onClick={() => setConfirmCancel(true)}>Hủy để thay nguồn cung</Button>)}
      {choosing && <Button type="submit" form={formId} disabled={busy || !optionsFresh || !selected || !quantityValid}>Lưu lựa chọn</Button>}
    </>}>
    {error && <Notice title="Nguồn cung" tone="warning">{error}</Notice>}
    {active && <div className={styles.supply}>
      <p>{supplierNames.get(active.supplierId) ?? 'Nhà cung cấp đã chọn'} · {active.quantity.toLocaleString('vi-VN')} {active.unit}</p>
      <p>Giá vốn {unitCostText(active)}{deliveryText(active) ? ' · ' + deliveryText(active) : ''}</p>
      {active.costComponent === 'ALL_IN' && <p>Chi phí trọn gói</p>}
      {active.costComponent === 'DIRECT_NON_LABOR' && <p>Chi phí trực tiếp ngoài nhân công</p>}
    </div>}
    {confirmCancel && <Notice title="Hủy lựa chọn hiện tại?" tone="warning">Sau khi máy chủ xác nhận hủy, bạn có thể chọn phương án khác.</Notice>}
    {currentRows.filter(row => row.status === 'CANCELLED').map(row =>
      <p key={row.assignmentId}>Đã hủy · {supplierNames.get(row.supplierId) ?? 'Nguồn cung trước đó'} · {row.quantity.toLocaleString('vi-VN')} {row.unit}</p>)}
    {choosing && (options.loading || options.refreshing) && <Loading label="Đang tải phương án cung ứng…" />}
    {choosing && options.error && <Notice title="Không tải được phương án" tone="error">
      <p>{errorText(options.error)}</p><Button tone="secondary" size="compact" onClick={options.retry}>Tải lại</Button>
    </Notice>}
    {choosing && optionsFresh && options.data?.length === 0 && <Notice title="Chưa có phương án cung ứng phù hợp" tone="warning">Liên hệ Điều phối vận hành để kiểm tra hợp đồng hoặc điểm phục vụ.</Notice>}
    {choosing && optionsFresh && !!options.data?.length && <form id={formId} className={styles.supplyForm} onSubmit={event => {
      event.preventDefault()
      if (!busy && optionsFresh && selected && quantityValid) void run({ action: 'select', offeringId, quantity: numeric })
    }}>
      <fieldset disabled={busy} className={styles.options}>
        <legend>Phương án cung ứng</legend>
        {options.data.map(row => <label key={row.offeringId} className={styles.option}>
          <input type="radio" name="asm-offering" disabled={!row.selectable} checked={offeringId === row.offeringId}
            onChange={() => setOfferingId(row.offeringId)} />
          <span><strong>{row.supplierName} · {row.code}</strong>
            <span>Giá vốn {unitCostText(row)}{row.maxQuantity == null ? '' : ' · Tối đa ' + row.maxQuantity.toLocaleString('vi-VN')}</span>
            {row.costComponent === 'ALL_IN' && <span>Trọn gói</span>}
            {row.costComponent === 'DIRECT_NON_LABOR' && <span>Chi phí trực tiếp ngoài nhân công</span>}
            {deliveryText(row) && <span>{deliveryText(row)}</span>}
            {!row.selectable && <span>Phương án chưa đủ điều kiện chọn</span>}
          </span>
        </label>)}
      </fieldset>
      <Field label="Số lượng" htmlFor="asm-supply-quantity"
        error={quantity && !quantityValid ? 'Nhập số lớn hơn 0, tối đa 2 chữ số thập phân và trong giới hạn của phương án.' : undefined}
        hint={selected?.unit ? 'Đơn vị theo phương án: ' + selected.unit : undefined}>
        <input id="asm-supply-quantity" inputMode="decimal" value={quantity} disabled={busy} onChange={event => setQuantity(event.target.value)} />
      </Field>
    </form>}
  </Modal>
}
