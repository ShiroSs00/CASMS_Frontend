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
  activitySupplyBlockerLabels,
  canConfigureInternalGuidance,
  classifyInternalGuidanceStaff,
  formatActivitySupplyBlocker,
  formatInternalGuidanceBlocker,
  guidanceSuccessTitle,
  internalGuidanceSourceLabel,
  isInternalGuidanceNoOp,
  reconcileActivityMutation,
  resolveCanonicalActivitySource,
  type GuidanceMutationIntent,
} from '../model/internal-guidance'
import { roleLabel } from '../model/supplier-workforce'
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
  return activitySupplyBlockerLabels[cause.code ?? '']
    ?? supplyErrorMessages[cause.code ?? '']
    ?? messages[cause.code ?? '']
    ?? businessErrorMessage(cause.code, cause.message)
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
  pendingGuidanceIntent?: GuidanceMutationIntent | null
  onPendingGuidanceIntentChange?: (intent: GuidanceMutationIntent | null) => void
  onClose: () => void
  onChanged: () => void
}
export function AsmSupplySelection(props: SelectionProps) {
  const access = useSessionAccess()
  return <AsmSupplySelectionInner key={JSON.stringify([access.userId, props.cruiseId, props.target.kind, props.target.id])} {...props}/>
}
function AsmSupplySelectionInner({
  cruiseId,
  target,
  rows,
  supplierNames,
  canEdit,
  allowPlanning = false,
  revision,
  pendingGuidanceIntent: liftedPendingIntent,
  onPendingGuidanceIntentChange,
  onClose,
  onChanged,
}: SelectionProps) {
  const access = useSessionAccess()
  const [offeringId, setOfferingId] = useState('')
  const [quantity, setQuantity] = useState('')
  const [optionFilter, setOptionFilter] = useState<OptionFilter>('ALL')
  const [guidanceUserId, setGuidanceUserId] = useState('')
  const [guidanceFeedback, setGuidanceFeedback] = useState<{ title: string; body: string } | null>(null)
  const [localPendingGuidance, setLocalPendingGuidance] = useState<GuidanceMutationIntent | null>(null)
  const [activityActionMode, setActivityActionMode] = useState<'change_staff' | 'switch_external' | 'switch_internal' | null>(null)
  const [confirmSwitch, setConfirmSwitch] = useState<GuidanceMutationIntent | null>(null)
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
  const pendingGuidance = onPendingGuidanceIntentChange ? (liftedPendingIntent ?? null) : localPendingGuidance
  const setPendingGuidance = useCallback((next: GuidanceMutationIntent | null) => {
    if (onPendingGuidanceIntentChange) onPendingGuidanceIntentChange(next)
    else setLocalPendingGuidance(next)
  }, [onPendingGuidanceIntentChange])
  const hasAnyPending = Boolean(pending || pendingGuidance)
  const canWriteNow = useRef(false)
  useLayoutEffect(() => {
    canWriteNow.current = writable
    return () => { canWriteNow.current = false }
  }, [writable])
  const choosing = writable && !active && !hasAnyPending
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
    if (lock.current || !retryRead && (!writable || hasAnyPending)) return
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

  const isActivityTarget = target.kind === 'ACTIVITY'
  const canReadActivitySupply = isActivityTarget && access.status === 'ready'
  const activityReadbackScope = `asm-activity-supply-readback:${access.userId}:${cruiseId}:${target.id}`
  const activityReadbackQuery = useReadQuery(
    `${activityReadbackScope}:${revision}:${canReadActivitySupply}`,
    useCallback(
      signal => (canReadActivitySupply ? cruiseMenuApi.activitySupplyReadback(cruiseId, target.id, signal) : Promise.resolve(null)),
      [canReadActivitySupply, cruiseId, target.id],
    ),
    activityReadbackScope,
  )
  const activityReadback = activityReadbackQuery.data?.activityId === target.id ? activityReadbackQuery.data : null
  const activityReadbackFresh = Boolean(
    canReadActivitySupply
    && !activityReadbackQuery.stale
    && !activityReadbackQuery.loading
    && !activityReadbackQuery.refreshing
    && !activityReadbackQuery.error
    && activityReadback,
  )
  const canonicalSource = activityReadbackFresh && rows !== null
    ? resolveCanonicalActivitySource(activityReadback, currentRows)
    : 'UNVERIFIED'

  const hasStaffReadPermission = access.status === 'ready' && access.roles.includes('ACTIVITY_SERVICE_MANAGER') && access.has('CRUISE_STAFF_READ')
  const canLoadInternalStaff = Boolean(
    isActivityTarget
    && writable
    && hasStaffReadPermission
    && activityReadbackFresh
    && activityReadback?.internalGuidanceAllowed === true
    && activityReadback?.canEdit === true,
  )
  const internalStaffScope = `asm-internal-guidance-staff:${access.userId}:${cruiseId}:${target.id}`
  const internalStaffQuery = useReadQuery(
    `${internalStaffScope}:${revision}:${canLoadInternalStaff}`,
    useCallback(
      signal => (canLoadInternalStaff ? cruiseStaffApi.list(cruiseId, signal) : Promise.resolve(null)),
      [cruiseId, canLoadInternalStaff],
    ),
    internalStaffScope,
  )
  const internalStaffFresh = Boolean(
    canLoadInternalStaff
    && !internalStaffQuery.stale
    && !internalStaffQuery.loading
    && !internalStaffQuery.refreshing
    && !internalStaffQuery.error
    && Array.isArray(internalStaffQuery.data),
  )
  const allCruiseStaff = internalStaffFresh ? (internalStaffQuery.data ?? []) : []
  const eligibleInternalStaff = allCruiseStaff.filter(row => classifyInternalGuidanceStaff(row) === 'ELIGIBLE')
  const ineligibleInternalStaff = allCruiseStaff.filter(row => classifyInternalGuidanceStaff(row) !== 'ELIGIBLE')
  const selectedGuidanceStaff = eligibleInternalStaff.find(row => row.userId === guidanceUserId) ?? null
  const effectiveGuidanceUserId = selectedGuidanceStaff?.userId ?? ''
  const selectedStaffIsNoOp = Boolean(
    selectedGuidanceStaff && isInternalGuidanceNoOp(activityReadback, selectedGuidanceStaff.userId),
  )
  const canSwitchExternalToInternal = Boolean(
    canonicalSource === 'EXTERNAL'
    && active?.status === 'DRAFT'
    && activityReadback?.internalGuidanceAllowed === true
    && activityReadback?.canEdit === true,
  )
  const canSubmitInternalGuidance = canConfigureInternalGuidance({
    writable: writable && !hasAnyPending && (canonicalSource !== 'EXTERNAL' || active?.status === 'DRAFT'),
    readbackFresh: activityReadbackFresh,
    readback: activityReadback,
    staffFresh: internalStaffFresh,
    selectedStaff: selectedGuidanceStaff,
  }) && !selectedStaffIsNoOp

  const showExternalForm = choosing && (!isActivityTarget || canonicalSource !== 'INTERNAL' || activityActionMode === 'switch_external')

  async function reconcileGuidance(intent: GuidanceMutationIntent) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    setGuidanceFeedback(null)
    try {
      const [latestReadback, allSupply] = await Promise.all([
        cruiseMenuApi.activitySupplyReadback(cruiseId, intent.activityId),
        asmSupplyApi.list(cruiseId),
      ])
      const activityRows = selectionsFor(allSupply, target)
      setVerified({ source: rows, rows: activityRows })
      const outcome = reconcileActivityMutation(intent, latestReadback, activityRows)
      if (outcome === 'APPLIED') {
        setPendingGuidance(null)
        setConfirmSwitch(null)
        setActivityActionMode(null)
        setOfferingId('')
        setQuantity('')
        const priceNote = latestReadback.salePrice != null
          ? formatSupplyAmount(latestReadback.salePrice, latestReadback.currencyCode)
          : 'Chưa có giá bán'
        setGuidanceFeedback({
          title: guidanceSuccessTitle(intent),
          body: intent.kind === 'internal'
            ? `Đã xác nhận nhân sự phụ trách ${intent.responsibleUserLabel} với giá hoạt động 0 đ.`
            : `Đã xác nhận nhà cung cấp ${intent.supplierName}. Giá hoạt động hiện tại: ${priceNote}.`,
        })
        activityReadbackQuery.retry()
        internalStaffQuery.retry()
        onChanged()
      } else if (outcome === 'STILL_ORIGINAL') {
        setError('Dữ liệu máy chủ hiện vẫn ở trạng thái cũ nhưng chưa chứng minh yêu cầu trước đã kết thúc hoàn toàn. Hệ thống tiếp tục giữ khóa thao tác ghi để tránh gửi trùng — vui lòng bấm "Đối chiếu dữ liệu từ máy chủ" lại sau vài giây hoặc liên hệ hỗ trợ kỹ thuật nếu trạng thái không đổi.')
        activityReadbackQuery.retry()
        internalStaffQuery.retry()
      } else if (outcome === 'CONFLICT') {
        setError('Trạng thái hoạt động hoặc nguồn cung trên máy chủ đang thay đổi khác dự kiến hoặc có xung đột. Hệ thống tiếp tục giữ khóa thao tác ghi — vui lòng kiểm tra dữ liệu hiện hành, bấm "Đối chiếu dữ liệu từ máy chủ" lại sau hoặc liên hệ hỗ trợ kỹ thuật.')
        activityReadbackQuery.retry()
        internalStaffQuery.retry()
      } else {
        setError('Chưa xác minh được kết quả từ máy chủ. Hệ thống tiếp tục giữ khóa thao tác ghi để tránh trùng lặp — vui lòng bấm "Đối chiếu dữ liệu từ máy chủ" lại sau.')
      }
    } catch {
      setError('Chưa xác nhận được kết quả thay đổi phương thức hướng dẫn. Không tự động gửi lại — vui lòng thử đối chiếu lại.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function executeGuidanceIntent(intent: GuidanceMutationIntent) {
    if (lock.current || busy || !writable || hasAnyPending) return
    lock.current = true
    setBusy(true)
    setError('')
    setGuidanceFeedback(null)
    try {
      if (intent.kind === 'internal') {
        await cruiseMenuApi.configureInternalGuidance(cruiseId, intent.activityId, intent.responsibleUserId)
      } else {
        const result = await asmSupplyApi.select(
          cruiseId,
          target,
          intent.offeringId,
          String(intent.quantity),
          intent.allowPlanningEstimate ? { allowPlanningEstimate: true } : undefined,
        )
        if (!result?.assignmentId || result.offeringId !== intent.offeringId || Number(result.quantity) !== intent.quantity
          || !selectionsFor([result], target).length || result.status === 'CANCELLED') {
          throw new ApiError('Phản hồi chọn nhà cung cấp không khớp dữ liệu đã gửi.', 502)
        }
      }
      const [latestReadback, allSupply] = await Promise.all([
        cruiseMenuApi.activitySupplyReadback(cruiseId, intent.activityId),
        asmSupplyApi.list(cruiseId),
      ])
      const activityRows = selectionsFor(allSupply, target)
      setVerified({ source: rows, rows: activityRows })
      const outcome = reconcileActivityMutation(intent, latestReadback, activityRows)
      if (outcome !== 'APPLIED') {
        setPendingGuidance(intent)
        setConfirmSwitch(null)
        setError('Chưa xác nhận được kết quả thay đổi phương thức hướng dẫn.')
        activityReadbackQuery.retry()
        return
      }
      setPendingGuidance(null)
      setConfirmSwitch(null)
      setActivityActionMode(null)
      setOfferingId('')
      setQuantity('')
      const priceNote = latestReadback.salePrice != null
        ? formatSupplyAmount(latestReadback.salePrice, latestReadback.currencyCode)
        : 'Chưa có giá bán'
      setGuidanceFeedback({
        title: guidanceSuccessTitle(intent),
        body: intent.kind === 'internal'
          ? `Nhân sự phụ trách: ${intent.responsibleUserLabel}. Giá hoạt động khi sử dụng hướng dẫn nội bộ: 0 đ.`
          : `Nhà cung cấp: ${intent.supplierName}. Giá hoạt động hiện tại: ${priceNote}.`,
      })
      activityReadbackQuery.retry()
      internalStaffQuery.retry()
      onChanged()
    } catch (cause) {
      if (cause instanceof ApiError && [401, 403].includes(cause.status)) {
        setForbidden(true)
        setConfirmSwitch(null)
        setError(errorText(cause))
      } else if (cause instanceof ApiError && cause.status === 404) {
        setConfirmSwitch(null)
        setError('Hoạt động không còn tồn tại trong lịch hiện hành. Đang tải lại dữ liệu chuyến.')
        onChanged()
      } else if (cause instanceof ApiError && cause.status === 409) {
        setConfirmSwitch(null)
        setError(errorText(cause))
        activityReadbackQuery.retry()
        options.retry()
        onChanged()
      } else if (mutationOutcomeUnknown(cause)) {
        setPendingGuidance(intent)
        setConfirmSwitch(null)
        setError('Chưa xác nhận được kết quả thay đổi phương thức hướng dẫn.')
      } else {
        setConfirmSwitch(null)
        setError(errorText(cause))
        activityReadbackQuery.retry()
        internalStaffQuery.retry()
        options.retry()
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  function requestInternalGuidanceSubmit() {
    if (!canSubmitInternalGuidance || !selectedGuidanceStaff) return
    setGuidanceFeedback(null)
    const staffDisplay = selectedGuidanceStaff.fullName
      ? `${selectedGuidanceStaff.fullName} (${selectedGuidanceStaff.username})`
      : selectedGuidanceStaff.username
    const intent: GuidanceMutationIntent = {
      kind: 'internal',
      actorId: access.userId ?? 'anon',
      cruiseId,
      activityId: target.id,
      previousSource: canonicalSource,
      requestedSource: 'INTERNAL',
      responsibleUserId: selectedGuidanceStaff.userId,
      responsibleUserLabel: staffDisplay,
      previousAssignmentId: active?.assignmentId ?? null,
      revision,
    }
    if (canonicalSource === 'EXTERNAL') {
      setConfirmSwitch(intent)
      return
    }
    void executeGuidanceIntent(intent)
  }

  function requestExternalSupplySubmit() {
    if (busy || !optionsFresh || !selected || !quantityValid || hasAnyPending) return
    setGuidanceFeedback(null)
    if (isActivityTarget && canonicalSource === 'INTERNAL') {
      setConfirmSwitch({
        kind: 'external',
        actorId: access.userId ?? 'anon',
        cruiseId,
        activityId: target.id,
        previousSource: 'INTERNAL',
        requestedSource: 'EXTERNAL',
        offeringId: selected.offeringId,
        supplierId: selected.supplierId,
        supplierName: selected.supplierName,
        quantity: numeric,
        allowPlanningEstimate: selectedNeedsPlanningEstimate,
        previousAssignmentId: null,
        revision,
      })
      return
    }
    if (isActivityTarget) {
      void executeGuidanceIntent({
        kind: 'external',
        actorId: access.userId ?? 'anon',
        cruiseId,
        activityId: target.id,
        previousSource: canonicalSource,
        requestedSource: 'EXTERNAL',
        offeringId: selected.offeringId,
        supplierId: selected.supplierId,
        supplierName: selected.supplierName,
        quantity: numeric,
        allowPlanningEstimate: selectedNeedsPlanningEstimate,
        previousAssignmentId: null,
        revision,
      })
      return
    }
    void run({
      action: 'select',
      offeringId,
      quantity: numeric,
      allowPlanningEstimate: selectedNeedsPlanningEstimate,
    })
  }

  const formId = 'asm-supply-quantity-form'
  return <Modal title="Nguồn cung" description={target.name} busy={busy} dirty={!!(offeringId || quantity) && !hasAnyPending}
    onClose={onClose} footer={<>
      {confirmSwitch ? (
        <>
          <Button tone="secondary" onClick={() => setConfirmSwitch(null)} disabled={busy}>Hủy bỏ</Button>
          <Button onClick={() => void executeGuidanceIntent(confirmSwitch)} disabled={busy}>
            {confirmSwitch.kind === 'internal' ? 'Xác nhận chuyển sang hướng dẫn nội bộ' : 'Xác nhận chuyển sang nhà cung cấp'}
          </Button>
        </>
      ) : (
        <>
          <Button tone="secondary" onClick={confirmCancel ? () => setConfirmCancel(false) : onClose} disabled={busy}>{confirmCancel ? 'Quay lại' : 'Đóng'}</Button>
          {pending && <Button onClick={() => void run(pending, true)} disabled={busy}>Đối chiếu lựa chọn</Button>}
          {pendingGuidance && <Button onClick={() => void reconcileGuidance(pendingGuidance)} disabled={busy}>Đối chiếu dữ liệu từ máy chủ</Button>}
          {!hasAnyPending && writable && active?.status === 'DRAFT' && (confirmCancel
            ? <Button tone="danger" disabled={busy} onClick={() => void run({ action: 'cancel', assignmentId: active.assignmentId })}>Xác nhận hủy</Button>
            : <Button tone="secondary" disabled={busy} onClick={() => setConfirmCancel(true)}>Hủy để thay nguồn cung</Button>)}
          {showExternalForm && (
            <Button type="submit" form={formId} disabled={busy || !optionsFresh || !selected || !quantityValid}>
              {isActivityTarget && canonicalSource === 'INTERNAL'
                ? 'Chuyển sang nhà cung cấp'
                : selectedNeedsPlanningEstimate ? 'Lưu nguồn cung dự kiến' : 'Lưu lựa chọn nguồn cung'}
            </Button>
          )}
        </>
      )}
    </>}>
    {pendingGuidance ? (
      <Notice title="Chưa xác nhận được kết quả thay đổi" tone="warning">
        {error && error !== 'Chưa xác nhận được kết quả thay đổi phương thức hướng dẫn.'
          ? error
          : 'Yêu cầu trước có thể vẫn đang được xử lý. Vui lòng đối chiếu dữ liệu từ máy chủ trước khi tiếp tục thay đổi phương thức hướng dẫn.'}
      </Notice>
    ) : error ? (
      <Notice title={pending ? 'Chưa xác nhận được kết quả lưu' : 'Chưa hoàn tất thao tác'} tone="warning">
        {error}
      </Notice>
    ) : null}
    {confirmSwitch && (
      <section className={styles.confirmBox} role="region" aria-label={confirmSwitch.kind === 'internal' ? 'Chuyển sang hướng dẫn nội bộ?' : 'Chuyển sang nhà cung cấp bên ngoài?'}>
        <strong>{confirmSwitch.kind === 'internal' ? 'Chuyển sang hướng dẫn nội bộ?' : 'Chuyển sang nhà cung cấp bên ngoài?'}</strong>
        {confirmSwitch.kind === 'internal' ? (
          <>
            <p>Nhà cung cấp hiện tại: <strong>{(active?.supplierId ? supplierNames.get(active.supplierId) : null) ?? 'Nhà cung cấp bên ngoài'}</strong>{active ? ` · Chi phí dự kiến ${estimatedSupplyAmount(active.quantity, active.unitCost, active.currency)}` : ''}.</p>
            <p>Nhân sự phụ trách mới: <strong>{confirmSwitch.responsibleUserLabel}</strong>.</p>
            <p>Nguồn cung bên ngoài hiện hành ở trạng thái có thể hủy sẽ được thay thế bằng nhân viên công ty. Giá hoạt động được cập nhật theo quy định hướng dẫn nội bộ.</p>
          </>
        ) : (
          <>
            <p>Nhân sự phụ trách hiện tại: <strong>{activityReadback?.responsibleUserName ?? 'Nhân viên công ty'}</strong>.</p>
            <p>Nhà cung cấp mới: <strong>{confirmSwitch.supplierName}</strong> · Số lượng <strong>{confirmSwitch.quantity}</strong>{selected ? ` · Đơn giá vốn ${unitCostText(selected)} · Chi phí dự kiến ${estimatedSupplyAmount(String(confirmSwitch.quantity), selected.unitCost, selected.currency)}` : ''}.</p>
            <p>Nhân viên hướng dẫn nội bộ sẽ không còn phụ trách hoạt động này. Hệ thống sẽ cập nhật nguồn cung và giá bán theo dữ liệu hiện hành.</p>
          </>
        )}
      </section>
    )}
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
    {isActivityTarget && (
      <section className={styles.guidanceCard} aria-label="Phương thức tổ chức hướng dẫn">
        <div className={styles.optionHeader}>
          <strong>Phương thức tổ chức hướng dẫn</strong>
          <span className={canonicalSource === 'INTERNAL' || canonicalSource === 'EXTERNAL' ? styles.optionStatusOperational : styles.optionStatusIneligible}>
            {internalGuidanceSourceLabel(canonicalSource)}
          </span>
        </div>

        {(activityReadbackQuery.loading || activityReadbackQuery.refreshing) && (
          <Loading label="Đang đối chiếu trạng thái nguồn cung và hướng dẫn của hoạt động…" />
        )}

        {activityReadbackQuery.error && (
          <Notice title="Chưa xác minh được phương thức hướng dẫn" tone="warning">
            <p>{errorText(activityReadbackQuery.error)}</p>
            <Button size="compact" tone="secondary" autoWidth onClick={activityReadbackQuery.retry}>
              Tải lại trạng thái hoạt động
            </Button>
          </Notice>
        )}

        {activityReadbackFresh && activityReadback && (
          <>
            <div className={styles.optionMeta}>
              <span><strong>Phương thức tổ chức hiện tại:</strong> {internalGuidanceSourceLabel(canonicalSource)}</span>
              {activityReadback.internalGuidanceSource && (
                <>
                  <span>
                    Nhân sự phụ trách hiện tại:{' '}
                    <strong>{activityReadback.responsibleUserName ?? 'Chưa rõ tên nhân sự'}</strong>
                  </span>
                  <span>
                    Giá hoạt động khi sử dụng hướng dẫn nội bộ:{' '}
                    <strong>
                      {activityReadback.salePrice != null
                        ? (Number(activityReadback.salePrice) === 0 ? '0 đ' : formatSupplyAmount(activityReadback.salePrice, activityReadback.currencyCode))
                        : 'Chưa có dữ liệu'}
                    </strong>
                  </span>
                </>
              )}
              {canonicalSource === 'EXTERNAL' && (
                <span>
                  Giá bán hoạt động hiện tại:{' '}
                  <strong>
                    {activityReadback.salePrice != null
                      ? formatSupplyAmount(activityReadback.salePrice, activityReadback.currencyCode)
                      : 'Chưa có dữ liệu'}
                  </strong>
                </span>
              )}
            </div>

            {activityReadback.eligibilityBlocker && (
              <Notice
                title={activityReadback.eligibilityBlocker === 'V3_PROGRAM_SUPPLY_REQUIRED'
                  ? 'Hoạt động chưa có nguồn cung hoặc hướng dẫn'
                  : 'Cấu hình hướng dẫn hiện chưa hợp lệ'}
                tone={activityReadback.eligibilityBlocker === 'V3_PROGRAM_SUPPLY_REQUIRED' ? 'info' : 'warning'}
              >
                {formatActivitySupplyBlocker(activityReadback.eligibilityBlocker)}
              </Notice>
            )}

            {guidanceFeedback && <Notice title={guidanceFeedback.title} tone="success">{guidanceFeedback.body}</Notice>}

            {!hasAnyPending && writable && activityReadback.canEdit && canonicalSource === 'INTERNAL' && (
              <fieldset className={styles.guidanceModeGroup} disabled={busy}>
                <legend><strong>Điều chỉnh phương thức tổ chức</strong></legend>
                <label className={styles.guidanceModeOption}>
                  <input
                    type="radio"
                    name="asm-guidance-action-mode"
                    checked={activityActionMode === 'change_staff'}
                    onChange={() => { setActivityActionMode('change_staff'); setConfirmSwitch(null); setGuidanceFeedback(null) }}
                  />
                  <span>Thay đổi nhân viên phụ trách</span>
                </label>
                <label className={styles.guidanceModeOption}>
                  <input
                    type="radio"
                    name="asm-guidance-action-mode"
                    checked={activityActionMode === 'switch_external'}
                    onChange={() => { setActivityActionMode('switch_external'); setConfirmSwitch(null); setGuidanceFeedback(null) }}
                  />
                  <span>Chuyển sang nhà cung cấp bên ngoài</span>
                </label>
              </fieldset>
            )}

            {!hasAnyPending && writable && canSwitchExternalToInternal && activityActionMode !== 'switch_internal' && (
              <Button
                size="compact"
                tone="secondary"
                autoWidth
                disabled={busy}
                onClick={() => { setActivityActionMode('switch_internal'); setConfirmSwitch(null); setGuidanceFeedback(null) }}
              >
                Chuyển sang hướng dẫn nội bộ
              </Button>
            )}

            {!activityReadback.internalGuidanceAllowed ? (
              <p className={styles.optionMeta}>
                Hoạt động danh mục này không cho phép hướng dẫn nội bộ. Bạn vẫn có thể chọn nhà cung cấp bên ngoài bên dưới.
              </p>
            ) : !activityReadback.canEdit || !writable ? (
              <p className={styles.optionMeta} role="status">
                Hướng dẫn nội bộ hiện ở chế độ chỉ xem theo trạng thái hoạt động hoặc quyền chỉnh sửa của chuyến.
              </p>
            ) : (canonicalSource === 'UNCONFIGURED' || canonicalSource === 'CONFLICT'
                || (canonicalSource === 'INTERNAL' && activityActionMode === 'change_staff')
                || (canonicalSource === 'EXTERNAL' && activityActionMode === 'switch_internal')) ? (
              <div className={styles.guidanceSection}>
                <strong>Hướng dẫn bằng nhân viên công ty</strong>
                {!hasStaffReadPermission ? (
                  <Notice title="Thiếu quyền xem danh sách nhân sự chuyến" tone="warning">
                    Tài khoản hiện tại không có quyền đọc danh sách nhân sự được phân công (CRUISE_STAFF_READ) nên chưa thể chọn nhân sự hướng dẫn nội bộ.
                  </Notice>
                ) : (internalStaffQuery.loading || internalStaffQuery.refreshing) ? (
                  <Loading label="Đang tải danh sách nhân sự công ty được phân công trên chuyến…" />
                ) : internalStaffQuery.error ? (
                  <Notice title="Chưa tải được danh sách nhân sự nội bộ" tone="warning">
                    <p>{errorText(internalStaffQuery.error)}</p>
                    <Button size="compact" tone="secondary" autoWidth onClick={internalStaffQuery.retry}>
                      Tải lại danh sách nhân sự
                    </Button>
                  </Notice>
                ) : !internalStaffFresh ? (
                  <p className={styles.optionMeta} role="status">
                    Chưa xác minh được điều kiện nhân sự công ty. Tải lại trước khi chọn.
                  </p>
                ) : allCruiseStaff.length === 0 ? (
                  <Notice title="Chuyến chưa có nhân sự công ty được phân công" tone="info">
                    Quản lý lịch trình cần rà soát và phân công nhân sự phù hợp cho chuyến.
                  </Notice>
                ) : (
                  <>
                    {eligibleInternalStaff.length === 0 ? (
                      <Notice title="Chưa có nhân sự công ty đủ điều kiện phụ trách hướng dẫn" tone="warning">
                        Quản lý lịch trình cần rà soát và phân công nhân sự phù hợp cho chuyến.
                      </Notice>
                    ) : (
                      <>
                        <Field
                          htmlFor="asm-internal-guidance-user"
                          label="Nhân sự công ty phụ trách hướng dẫn"
                          hint={selectedStaffIsNoOp
                            ? 'Nhân sự này đang phụ trách và cấu hình hướng dẫn nội bộ hiện đã hợp lệ.'
                            : 'Chỉ hiển thị nhân sự đã được máy chủ xác minh đủ điều kiện phụ trách hướng dẫn trên chuyến.'}
                        >
                          <select
                            id="asm-internal-guidance-user"
                            value={effectiveGuidanceUserId}
                            disabled={busy || hasAnyPending}
                            onChange={e => { setGuidanceUserId(e.target.value); setConfirmSwitch(null); setGuidanceFeedback(null) }}
                          >
                            <option value="">Chọn nhân sự phụ trách…</option>
                            {eligibleInternalStaff.map(member => (
                              <option key={member.userId} value={member.userId}>
                                {member.fullName ? `${member.fullName} (${member.username})` : member.username} · {roleLabel(member.roleInCruise)}
                              </option>
                            ))}
                          </select>
                        </Field>
                        <Button
                          size="compact"
                          tone={showExternalForm ? 'secondary' : 'primary'}
                          autoWidth
                          disabled={busy || !canSubmitInternalGuidance || Boolean(confirmSwitch)}
                          onClick={requestInternalGuidanceSubmit}
                        >
                          {canonicalSource === 'EXTERNAL'
                            ? 'Chuyển sang hướng dẫn nội bộ'
                            : canonicalSource === 'INTERNAL'
                              ? 'Lưu nhân viên phụ trách'
                              : 'Áp dụng hướng dẫn nội bộ'}
                        </Button>
                      </>
                    )}

                    {ineligibleInternalStaff.length > 0 && (
                      <details className={styles.optionBlockers}>
                        <summary>Nhân sự chưa phù hợp với công việc hướng dẫn ({ineligibleInternalStaff.length})</summary>
                        <ul>
                          {ineligibleInternalStaff.map(member => (
                            <li key={member.cruiseStaffId}>
                              <strong>{member.fullName ? `${member.fullName} (${member.username})` : member.username}</strong>
                              {' · '}{roleLabel(member.roleInCruise)} — {formatInternalGuidanceBlocker(member.internalGuidanceBlocker)}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </>
                )}
              </div>
            ) : null}
          </>
        )}
      </section>
    )}
    {showExternalForm && optionsFresh && !!options.data?.length && <form id={formId} className={styles.supplyForm} onSubmit={event => {
      event.preventDefault()
      requestExternalSupplySubmit()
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
                onChange={() => { setOfferingId(row.offeringId); setGuidanceFeedback(null) }}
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
        <input id="asm-supply-quantity" inputMode="decimal" value={quantity} disabled={busy} onChange={event => { setQuantity(event.target.value); setGuidanceFeedback(null) }} />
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
