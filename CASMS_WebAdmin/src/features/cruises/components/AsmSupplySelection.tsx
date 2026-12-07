import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { businessErrorMessage } from '@/shared/api/business-errors'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Button, Field, Loading, Modal, Notice } from '@/shared/ui'
import { useSessionAccess } from '@/shared/auth'
import { asmSupplyApi, selectionsFor, type InternalGuidanceResult, type SupplyOption, type SupplySelection, type SupplyTarget } from '../api/asm-v3-api'
import { decodeActivities, type ScopedActivity } from '../api/scoped-activity'
import { formatDecimal } from '../model/crm-v3-economics'
import {
  componentLabel,
  estimatedSupplyAmount,
  formatSupplyAmount,
  longTermStationSummary,
  optionSelectable,
  quantityError,
  supplyErrorMessages,
  type ActivitySourceClassification,
} from '../model/service-supply'
import styles from './AsmV3.module.css'

function unitCostText({ unitCost, currency, unit }: Pick<SupplySelection, 'unitCost' | 'currency' | 'unit'>) {
  return [formatSupplyAmount(unitCost, currency), unit ? '/ ' + unit : null].filter(Boolean).join(' ')
}

function deliveryText(row: Pick<SupplyOption, 'engagementType' | 'stationId'>) {
  return longTermStationSummary(row.engagementType, row.stationId)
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

export function AsmSupplyRow({ name, rows, supplierNames, canEdit, onOpen, activityClassification, internalGuidanceStaffLabel }: {
  name: string
  rows: SupplySelection[]
  supplierNames: ReadonlyMap<string, string>
  canEdit: boolean
  onOpen: () => void
  activityClassification?: ActivitySourceClassification
  internalGuidanceStaffLabel?: string | null
}) {
  const active = rows.find(row => row.status !== 'CANCELLED')
  const duplicate = rows.filter(row => row.status !== 'CANCELLED').length > 1
  const status = activityClassification?.status
  const isInternalConfirmed = !active && status === 'INTERNAL_CONFIRMED'
  const isInternalUnverified = !active && status === 'INTERNAL_UNVERIFIED_READBACK'
  const isConflicting = status === 'CONFLICTING_EVIDENCE'
  return <section className={styles.supply} aria-label={`Nguồn cung · ${name}`}>
    {duplicate && <p role="status">Có nhiều lựa chọn hiện hành. Cần đối chiếu trước khi chỉnh sửa.</p>}
    {activityClassification?.contradictsCachedPut && (
      <p role="status">Dữ liệu máy chủ hiện hành khác với lần lưu hướng dẫn nội bộ trước đó; ưu tiên dữ liệu máy chủ.</p>
    )}
    {isConflicting
      ? <span>Xung đột nguồn tổ chức · Cần đối chiếu lại dữ liệu máy chủ trước khi thao tác</span>
      : active
        ? <span>Nguồn cung ngoài: {(active.supplierId ? supplierNames.get(active.supplierId) : null) ?? 'Chưa xác minh tên nhà cung cấp'} · {formatDecimal(active.quantity)} {active.unit} · Giá vốn {unitCostText(active)} · Thành tiền dự kiến {estimatedSupplyAmount(active.quantity, active.unitCost, active.currency)}</span>
        : isInternalConfirmed
          ? <span>Hướng dẫn nội bộ (nhân viên công ty · 0 VND){internalGuidanceStaffLabel ? ` · Phụ trách: ${internalGuidanceStaffLabel}` : ''}</span>
          : isInternalUnverified
            ? <span>Đã gán phụ trách · Chưa xác minh cờ nguồn nội bộ từ GET /activities{internalGuidanceStaffLabel ? ` · ${internalGuidanceStaffLabel}` : ''}</span>
            : <span>Chưa chọn nguồn cung</span>}
    {active && deliveryText(active) && <span>{deliveryText(active)}</span>}
    {active && active.status !== 'DRAFT' && <span>Nguồn cung đã khóa</span>}
    {rows.some(row => row.status === 'CANCELLED') && <span>Có lựa chọn đã hủy</span>}
    {(canEdit && (!active || active.status === 'DRAFT') || rows.length > 0 || isInternalConfirmed || isInternalUnverified || isConflicting) && <Button size="compact" tone="secondary" autoWidth onClick={onOpen}>
      {canEdit && !active && !isInternalConfirmed && !isInternalUnverified && !isConflicting ? 'Chọn nguồn cung' : 'Xem nguồn cung'}
    </Button>}
  </section>
}

export type PendingInternalGuidanceIntent = {
  action: 'internal_guidance'
  activityId: string
  responsibleUserId: string
  unresolvedReadback?: boolean
}

type Pending =
  | { action: 'select'; offeringId: string; quantity: number }
  | { action: 'cancel'; assignmentId: string }
  | PendingInternalGuidanceIntent

export type ActivityInternalGuidanceContext = {
  sourceActivityId?: string | null
  responsibleUserId?: string | null
  internalGuidanceSource?: boolean | null
  internalGuidanceAllowed?: boolean | null
  classification: ActivitySourceClassification
}

type SelectionProps = {
  cruiseId: string
  target: SupplyTarget
  rows: SupplySelection[] | null
  supplierNames: ReadonlyMap<string, string>
  canEdit: boolean
  revision: number | undefined
  activityContext?: ActivityInternalGuidanceContext
  pendingInternalGuidance?: PendingInternalGuidanceIntent | null
  onPendingInternalGuidanceChange?: (intent: PendingInternalGuidanceIntent | null) => void
  onInternalGuidanceSaved?: (result: InternalGuidanceResult) => void
  onClose: () => void
  onChanged: () => void
}
export function AsmSupplySelection(props: SelectionProps) {
  const access = useSessionAccess()
  return <AsmSupplySelectionInner key={JSON.stringify([access.userId, props.cruiseId, props.target.kind, props.target.id])} {...props}/>
}
function AsmSupplySelectionInner({
  cruiseId, target, rows, supplierNames, canEdit, revision, activityContext,
  pendingInternalGuidance, onPendingInternalGuidanceChange, onInternalGuidanceSaved, onClose, onChanged,
}: SelectionProps) {
  const access = useSessionAccess()
  const isActivity = target.kind === 'ACTIVITY'
  const classification = activityContext?.classification
  const externalBlocked = Boolean(isActivity && (classification?.blocksExternalSelection || pendingInternalGuidance))
  const [sourceMode, setSourceMode] = useState<'EXTERNAL' | 'INTERNAL'>(
    externalBlocked ? 'INTERNAL' : 'EXTERNAL',
  )
  const effectiveSourceMode: 'EXTERNAL' | 'INTERNAL' = externalBlocked ? 'INTERNAL' : sourceMode
  const [selectedStaffId, setSelectedStaffId] = useState(
    pendingInternalGuidance?.responsibleUserId ?? activityContext?.responsibleUserId ?? '',
  )
  const [offeringId, setOfferingId] = useState('')
  const [quantity, setQuantity] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [error, setError] = useState(
    pendingInternalGuidance?.unresolvedReadback
      ? 'Đang có yêu cầu lưu hướng dẫn nội bộ chưa xác minh được kết quả trong phiên này. Không tự gửi lại PUT; dùng nút làm mới chỉ đọc để đối chiếu.'
      : '',
  )
  const [localPending, setLocalPending] = useState<Pending | null>(null)
  const pending: Pending | null = localPending ?? (isActivity ? (pendingInternalGuidance ?? null) : null)
  const setPendingState = (next: Pending | null) => {
    if (next?.action === 'internal_guidance') {
      setLocalPending(null)
      onPendingInternalGuidanceChange?.(next)
    } else if (next === null) {
      setLocalPending(null)
      if (isActivity) onPendingInternalGuidanceChange?.(null)
    } else {
      setLocalPending(next)
    }
  }
  const [forbidden, setForbidden] = useState(false)
  const [verified, setVerified] = useState<{ source: typeof rows; rows: SupplySelection[] } | null>(null)
  const lock = useRef(false)
  const currentRows = verified?.source === rows ? verified.rows : rows ?? []
  const active = currentRows.find(row => row.status !== 'CANCELLED')
  const writable = canEdit && !forbidden && rows !== null && currentRows.filter(row => row.status !== 'CANCELLED').length <= 1
  const canWriteNow = useRef(false)
  useLayoutEffect(() => {
    canWriteNow.current = writable
    return () => { canWriteNow.current = false }
  }, [writable])
  const canSwitchInternal = isActivity && writable && !pending && (!active || active.status === 'DRAFT')
  const choosingExternal = effectiveSourceMode === 'EXTERNAL' && !externalBlocked && writable && !active && !pending
  const choosingInternal = isActivity && effectiveSourceMode === 'INTERNAL' && canSwitchInternal
  const canReadStaff = access.has('CRUISE_STAFF_READ')
  const staffScope = 'asm-internal-guidance-staff:' + access.userId + ':' + cruiseId
  const staffCandidates = useReadQuery(
    staffScope + ':' + revision + ':' + (choosingInternal && canReadStaff),
    useCallback(
      signal => (choosingInternal && canReadStaff ? asmSupplyApi.assignedStaffCandidates(cruiseId, signal) : Promise.resolve(null)),
      [choosingInternal, canReadStaff, cruiseId],
    ),
    staffScope,
  )
  const staffCandidatesFresh = Boolean(staffCandidates.data) && !staffCandidates.loading && !staffCandidates.refreshing && !staffCandidates.stale && !staffCandidates.error
  const staffForbidden = !canReadStaff || (staffCandidates.error instanceof ApiError && [401, 403].includes(staffCandidates.error.status))
  const catalogDisallowed = activityContext?.internalGuidanceAllowed === false
  const canSubmitInternal = Boolean(
    choosingInternal
    && !busy
    && !pending
    && !catalogDisallowed
    && staffCandidatesFresh
    && selectedStaffId
    && staffCandidates.data?.some(candidate => candidate.userId === selectedStaffId),
  )
  const optionsScope = 'asm-supply-options:' + access.userId + ':' + cruiseId + ':' + target.kind + ':' + target.id
  const options = useReadQuery(optionsScope + ':' + revision + ':' + choosingExternal,
    useCallback(signal => choosingExternal ? asmSupplyApi.options(cruiseId, target, signal) : Promise.resolve(null), [choosingExternal, cruiseId, target]),
    optionsScope)
  const draftOption = options.data?.find(row => row.offeringId === offeringId)
  const selected = options.data?.find(row => row.offeringId === offeringId && optionSelectable(row, target.kind))
  const normalized = quantity.trim().replace(',', '.')
  const numeric = Number(normalized)
  const quantityValid = quantityError(normalized) === null &&
    (selected?.maxQuantity == null || numeric <= selected.maxQuantity)
  const optionsFresh = !options.stale && !!options.data

  async function reconcileInternalGuidance(intent: Extract<Pending, { action: 'internal_guidance' }>) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      const [allSupply, allActivities] = await Promise.all([
        asmSupplyApi.list(cruiseId),
        apiRequest<ScopedActivity[]>(`/cruise-plans/${encodeURIComponent(cruiseId)}/activities`).then(list => decodeActivities(list, cruiseId)),
      ])
      const targetRows = selectionsFor(allSupply, target)
      setVerified({ source: rows, rows: targetRows })
      onChanged()
      const act = allActivities.find(item => item.id === intent.activityId)
      const hasActiveExternal = targetRows.some(r => r.status !== 'CANCELLED')
      const matchesFields = Boolean(
        act
        && !hasActiveExternal
        && act.responsibleUserId === intent.responsibleUserId
        && act.price === 0
        && act.currencyCode?.trim().toUpperCase() === 'VND',
      )
      if (act?.internalGuidanceSource === true && matchesFields) {
        onInternalGuidanceSaved?.({
          activityId: intent.activityId,
          internalGuidanceSource: true,
          responsibleUserId: intent.responsibleUserId,
          price: 0,
          currencyCode: 'VND',
        })
        setPendingState(null)
        onClose()
        return
      }
      if (act?.internalGuidanceSource === false) {
        setPendingState(null)
        setError('Máy chủ xác nhận hướng dẫn nội bộ chưa được áp dụng. Kiểm tra lại trước khi thao tác.')
        return
      }
      // GET /activities omits internalGuidanceSource (BE_CONTRACT_GAP) or state does not match:
      // Never claim complete persistence verification and never auto-replay PUT.
      setPendingState({ ...intent, unresolvedReadback: true })
      setError(
        matchesFields
          ? 'Dữ liệu đọc lại có nhân viên phụ trách và giá 0 VND nhưng GET /activities không trả cờ internalGuidanceSource (BE_CONTRACT_GAP), chưa thể xác minh hoàn tất lưu trữ. Hệ thống không tự gửi lại yêu cầu lưu.'
          : 'Chưa xác nhận được trạng thái hướng dẫn nội bộ sau lỗi không rõ kết quả. Hệ thống không tự gửi lại PUT; dùng nút làm mới chỉ đọc để đối chiếu.',
      )
    } catch {
      setPendingState({ ...intent, unresolvedReadback: true })
      setError('Chưa đọc được dữ liệu đối chiếu từ máy chủ. Hệ thống không tự gửi lại PUT; hãy thử làm mới chỉ đọc.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function saveInternalGuidance() {
    if (lock.current || !canSubmitInternal || !!pending) return
    lock.current = true
    setBusy(true)
    setError('')
    const intent: Extract<Pending, { action: 'internal_guidance' }> = {
      action: 'internal_guidance',
      activityId: target.id,
      responsibleUserId: selectedStaffId,
    }
    try {
      const result = await asmSupplyApi.configureInternalGuidance(cruiseId, target.id, selectedStaffId)
      setPendingState(null)
      onInternalGuidanceSaved?.(result)
      onChanged()
      onClose()
    } catch (cause) {
      const uncertain = mutationOutcomeUnknown(cause) || (cause instanceof ApiError && cause.status >= 500)
      if (uncertain) {
        setPendingState(intent)
        lock.current = false
        setBusy(false)
        await reconcileInternalGuidance(intent)
        return
      }
      if (cause instanceof ApiError && [401, 403].includes(cause.status)) setForbidden(true)
      setError(errorText(cause))
      onChanged()
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function reconcile(intent: Exclude<Pending, { action: 'internal_guidance' }>, knownRejected = false) {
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
    setPendingState(null)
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

  async function run(intent: Exclude<Pending, { action: 'internal_guidance' }>, retryRead = false) {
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
          const result = await asmSupplyApi.select(cruiseId, target, intent.offeringId, normalized)
          if (!result?.assignmentId || result.offeringId !== intent.offeringId || Number(result.quantity) !== intent.quantity ||
              !selectionsFor([result], target).length || result.status === 'CANCELLED') throw new Error()
        }
      }
      setPendingState(intent)
      await reconcile(intent)
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409 && !retryRead) {
        setPendingState(intent)
        try { await reconcile(intent, true) } catch { setError('Nguồn cung đã thay đổi. Đọc lại dữ liệu trước khi thao tác tiếp.') }
      } else if (retryRead || mutationOutcomeUnknown(cause)) {
        setPendingState(intent)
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

  const formId = 'asm-supply-quantity-form'
  const internalFormId = 'asm-internal-guidance-form'
  const isInternalPending = pending?.action === 'internal_guidance'
  const allowCloseWhilePending = Boolean(isInternalPending && pending.unresolvedReadback && !busy)
  return <Modal title="Nguồn cung" description={target.name} busy={busy || (!!pending && !allowCloseWhilePending)} dirty={!!(offeringId || quantity || (choosingInternal && selectedStaffId && selectedStaffId !== (activityContext?.responsibleUserId ?? ''))) && !pending}
    onClose={onClose} footer={<>
      {(!pending || allowCloseWhilePending) && <Button tone="secondary" onClick={confirmCancel ? () => setConfirmCancel(false) : onClose} disabled={busy}>{confirmCancel ? 'Quay lại' : 'Đóng'}</Button>}
      {pending && pending.action !== 'internal_guidance' && <Button onClick={() => void run(pending, true)} disabled={busy}>Đối chiếu lựa chọn</Button>}
      {isInternalPending && <Button tone="secondary" onClick={() => void reconcileInternalGuidance(pending)} disabled={busy}>Làm mới đối chiếu (chỉ đọc)</Button>}
      {!pending && effectiveSourceMode === 'EXTERNAL' && !externalBlocked && writable && active?.status === 'DRAFT' && (confirmCancel
        ? <Button tone="danger" disabled={busy} onClick={() => void run({ action: 'cancel', assignmentId: active.assignmentId })}>Xác nhận hủy</Button>
        : <Button tone="secondary" disabled={busy} onClick={() => setConfirmCancel(true)}>Hủy để thay nguồn cung</Button>)}
      {choosingExternal && <Button type="submit" form={formId} disabled={busy || !optionsFresh || !selected || !quantityValid}>Lưu lựa chọn</Button>}
      {choosingInternal && <Button type="submit" form={internalFormId} disabled={!canSubmitInternal}>Lưu hướng dẫn nội bộ</Button>}
    </>}>
    {error && <Notice title="Chưa hoàn tất thao tác" tone="warning">{error}</Notice>}
    {isInternalPending && (
      <Notice title="Đang chờ đối chiếu kết quả hướng dẫn nội bộ (chỉ đọc)" tone="warning">
        <p>Hệ thống giữ trạng thái chưa xác minh trong phiên hiện tại và khóa các thao tác ghi trùng hoặc xung đột. Không tự gửi lại PUT; trạng thái này không tự khôi phục sau khi tải lại toàn bộ trình duyệt.</p>
      </Notice>
    )}
    {classification?.contradictsCachedPut && (
      <Notice title="Dữ liệu máy chủ khác với kết quả lưu trước đó" tone="warning">
        <p>Dữ liệu hiện hành từ máy chủ đã thay đổi so với lần lưu hướng dẫn nội bộ trước đó. Hệ thống ưu tiên dữ liệu máy chủ.</p>
      </Notice>
    )}
    {externalBlocked && classification?.externalBlockReason && (
      <Notice title="Tạm khóa chọn nguồn cung ngoài" tone="info">
        <p>{classification.externalBlockReason}</p>
      </Notice>
    )}
    {canSwitchInternal && (
      <fieldset disabled={busy || !!pending} className={styles.options}>
        <legend>Hình thức tổ chức hoạt động</legend>
        <label className={styles.option}>
          <input type="radio" name="asm-activity-source-mode" disabled={externalBlocked} checked={effectiveSourceMode === 'EXTERNAL'} onChange={() => { if (!externalBlocked) { setSourceMode('EXTERNAL'); setError('') } }} />
          <span><strong>Nguồn cung ngoài (nhà cung cấp)</strong><span>{externalBlocked ? 'Không khả dụng khi hoạt động đang ở trạng thái hướng dẫn nội bộ hoặc chưa xác minh nguồn.' : 'Chọn gói cung ứng từ nhà cung cấp đã xác minh.'}</span></span>
        </label>
        <label className={styles.option}>
          <input type="radio" name="asm-activity-source-mode" checked={effectiveSourceMode === 'INTERNAL'} onChange={() => { setSourceMode('INTERNAL'); setError('') }} />
          <span><strong>Hướng dẫn nội bộ (nhân viên công ty · 0 VND)</strong><span>Sử dụng nhân viên công ty đã được CRM phân công vào chuyến.</span></span>
        </label>
      </fieldset>
    )}
    {choosingInternal && (
      <form id={internalFormId} className={styles.supplyForm} onSubmit={event => { event.preventDefault(); void saveInternalGuidance() }}>
        {active?.status === 'DRAFT' && (
          <Notice title="Sẽ hủy nguồn cung ngoài đang dự kiến" tone="warning">
            <p>Khi lưu hướng dẫn nội bộ, máy chủ sẽ tự động hủy lựa chọn nguồn cung ngoài ở trạng thái dự kiến và đặt giá bán hoạt động về 0 VND.</p>
          </Notice>
        )}
        {catalogDisallowed ? (
          <Notice title="Hoạt động danh mục không cho phép hướng dẫn nội bộ" tone="error">
            <p>Hoạt động nguồn chưa được bật cờ internal_guidance_allowed nên không thể cấu hình hướng dẫn nội bộ.</p>
          </Notice>
        ) : activityContext?.internalGuidanceAllowed == null && (
          <Notice title="Điều kiện danh mục do máy chủ xác minh" tone="info">
            <p>Dữ liệu GET danh sách hoạt động hiện chưa trả cờ internal_guidance_allowed; máy chủ sẽ kiểm tra điều kiện danh mục khi lưu.</p>
          </Notice>
        )}
        {staffForbidden ? (
          <Notice title="Chưa có quyền đọc danh sách nhân viên công ty của chuyến" tone="warning">
            <p>Cần quyền CRUISE_STAFF_READ để tải danh sách nhân viên công ty đã được CRM phân công vào chuyến. Hệ thống không tự tạo ứng viên thay thế.</p>
          </Notice>
        ) : (
          <>
            {(staffCandidates.loading || staffCandidates.refreshing) && <Loading label="Đang tải nhân viên công ty đã phân công cho chuyến…" />}
            {staffCandidates.error && (
              <Notice title="Chưa tải được danh sách nhân viên công ty" tone="error">
                <p>{errorText(staffCandidates.error)}</p>
                <Button tone="secondary" size="compact" onClick={staffCandidates.retry}>Tải lại</Button>
              </Notice>
            )}
            {staffCandidatesFresh && staffCandidates.data && staffCandidates.data.length === 0 && (
              <Notice title="Chưa có nhân viên công ty hợp lệ được phân công vào chuyến" tone="warning">
                <p>Yêu cầu Quản lý lịch trình (CRM) phân công nhân viên công ty đang hoạt động vào chuyến trước khi chọn hướng dẫn nội bộ.</p>
              </Notice>
            )}
            {staffCandidatesFresh && staffCandidates.data && staffCandidates.data.length > 0 && (
              <Field htmlFor="asm-internal-guidance-staff" label="Nhân viên công ty phụ trách hướng dẫn *" hint="Hiển thị nhân viên đang hoạt động trong danh sách phân công chuyến. DTO không trả vai trò tài khoản (ADMIN); máy chủ xác minh điều kiện cuối cùng khi lưu.">
                <select
                  id="asm-internal-guidance-staff"
                  value={selectedStaffId}
                  disabled={busy || catalogDisallowed}
                  onChange={event => setSelectedStaffId(event.target.value)}
                >
                  <option value="">Chọn nhân viên công ty</option>
                  {staffCandidates.data.map(candidate => (
                    <option key={candidate.userId} value={candidate.userId}>
                      {candidate.fullName}{candidate.roleInCruise ? ` · ${candidate.roleInCruise}` : ''}
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </>
        )}
      </form>
    )}
    {active && effectiveSourceMode === 'EXTERNAL' && <div className={styles.supply}>
      <p>{(active.supplierId ? supplierNames.get(active.supplierId) : null) ?? 'Chưa xác minh tên nhà cung cấp'} · {formatDecimal(active.quantity)} {active.unit}</p>
      <p>Giá vốn {unitCostText(active)}{deliveryText(active) ? ' · ' + deliveryText(active) : ''}</p>
      <p>Thành tiền dự kiến {estimatedSupplyAmount(active.quantity, active.unitCost, active.currency)} · {componentLabel(active.costComponent)}</p>
    </div>}
    {confirmCancel && effectiveSourceMode === 'EXTERNAL' && <Notice title="Hủy lựa chọn hiện tại?" tone="warning">Sau khi máy chủ xác nhận hủy, bạn có thể chọn phương án khác.</Notice>}
    {currentRows.filter(row => row.status === 'CANCELLED').map(row =>
      <p key={row.assignmentId}>Đã hủy · {(row.supplierId ? supplierNames.get(row.supplierId) : null) ?? 'Nguồn cung trước đó'} · {formatDecimal(row.quantity)} {row.unit} · Giá vốn {unitCostText(row)}</p>)}
    {!writable && !pending && <p role="status">Nguồn cung chỉ đọc. Đối chiếu phân công, trạng thái và dữ liệu hiện hành trước khi chỉnh sửa.</p>}
    {effectiveSourceMode === 'EXTERNAL' && !externalBlocked && (!choosingExternal || !optionsFresh || !options.data?.length) && !active && (offeringId || quantity) && <div className={styles.supply}>
      {offeringId && <p>Phương án đã chọn · {draftOption ? `${draftOption.supplierName} · ${draftOption.code}` : 'Chờ đối chiếu lại'}</p>}
      <Field label="Số lượng" htmlFor="asm-supply-quantity"><input id="asm-supply-quantity" value={quantity} disabled readOnly/></Field>
    </div>}
    {choosingExternal && (options.loading || options.refreshing) && <Loading label="Đang tải phương án cung ứng…" />}
    {choosingExternal && options.error && <Notice title="Không tải được phương án" tone="error">
      <p>{errorText(options.error)}</p><Button tone="secondary" size="compact" onClick={options.retry}>Tải lại</Button>
    </Notice>}
    {choosingExternal && optionsFresh && options.data?.length === 0 && <Notice title="Chưa có phương án cung ứng phù hợp" tone="warning">Liên hệ Điều phối vận hành để kiểm tra hợp đồng hoặc điểm phục vụ.</Notice>}
    {choosingExternal && optionsFresh && !!options.data?.length && <form id={formId} className={styles.supplyForm} onSubmit={event => {
      event.preventDefault()
      if (!busy && optionsFresh && selected && quantityValid) void run({ action: 'select', offeringId, quantity: numeric })
    }}>
      <fieldset disabled={busy} className={styles.options}>
        <legend>Phương án cung ứng</legend>
        {options.data.map(row => <label key={row.offeringId} className={styles.option}>
          <input type="radio" name="asm-offering" disabled={!optionSelectable(row, target.kind)} checked={offeringId === row.offeringId}
            onChange={() => setOfferingId(row.offeringId)} />
          <span><strong>{row.supplierName} · {row.code}</strong>
            <span>Giá vốn {unitCostText(row)}{row.maxQuantity == null ? '' : ' · Tối đa ' + row.maxQuantity.toLocaleString('vi-VN')}</span>
            <span>{componentLabel(row.costComponent)}</span>
            {deliveryText(row) && <span>{deliveryText(row)}</span>}
            {!optionSelectable(row, target.kind) && <span>Phương án chưa đủ điều kiện chọn</span>}
          </span>
        </label>)}
      </fieldset>
      <Field label="Số lượng" htmlFor="asm-supply-quantity"
        error={quantity && !quantityValid ? 'Nhập số lớn hơn 0, tối đa 2 chữ số thập phân và trong giới hạn của phương án.' : undefined}
        hint={selected?.unit ? 'Đơn vị theo phương án: ' + selected.unit : undefined}>
        <input id="asm-supply-quantity" inputMode="decimal" value={quantity} disabled={busy} onChange={event => setQuantity(event.target.value)} />
      </Field>
      {selected && quantityValid && <p>Thành tiền dự kiến: <strong>{estimatedSupplyAmount(normalized, selected.unitCost, selected.currency)}</strong>.</p>}
    </form>}
  </Modal>
}
