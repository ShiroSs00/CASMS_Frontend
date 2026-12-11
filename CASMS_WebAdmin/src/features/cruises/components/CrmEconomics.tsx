import { useCallback, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, DataTable, Empty, Field, Loading, Modal, Notice, Panel, RecordFacts, useFormChanges } from '@/shared/ui'
import { crmV3Api, type Assumption, type AssumptionResetGroup, type CabinProposal, type CostInput, type CostLine, type SupplyCosts } from '../api/crm-v3-api'
import { formatOperatingBudget, preparationApi, type OperatingBudget } from '../api/preparation-api'
import {
  buildRoomMixRows,
  compareCanonicalAssumptions,
  compareDecimals,
  decimalText,
  forecastModeLabel,
  forecastModeTone,
  formatCostCategoryStatus,
  formatDecimal,
  formatEconomicsBlocker,
  formatEconomicsWarning,
  formatMinPassengersBasis,
  formatMoney,
  formatPackageForecastBasis,
  formatPackagePriceBasis,
  formatPercent,
  formatRoomMixBasis,
  readDecimalInput,
  type AssumptionReadbackState,
} from '../model/crm-v3-economics'
import { CrmEconomicsCostBreakdown } from './CrmEconomicsCostBreakdown'
import { CrmForecastAssumptionForm } from './CrmForecastAssumptionForm'
import { CrmForecastRoomMix } from './CrmForecastRoomMix'
import styles from './CrmV3.module.css'

type ReadState = { loading: boolean; refreshing: boolean; error: Error | null; retry: () => void }
export type SharedQuery<T> = ReadState & { data: T | null; stale?: boolean }

export function CrmReadFeedback({ query, label }: { query: ReadState; label: string }) {
  if (query.error) return <Notice title={`Chưa tải được ${label}`} tone="error">
    <p>{query.error.message}</p><Button tone="secondary" size="compact" onClick={query.retry}>Tải lại</Button>
  </Notice>
  if (query.loading) return <Loading label={`Đang tải ${label}…`} />
  return query.refreshing ? <p role="status" className={styles.muted}>Đang cập nhật {label}…</p> : null
}

type EditorFields = {
  values: Record<string, string>; errors: Record<string, string>; change: (name: string, value: string) => void
  id: (name: string) => string
}

export function CrmRevisionEditor({ title, initial, revision, latestRevision, latestBasis, writable, review, onClose, onSaved, verifyAfterSave, onUnknownOutcome, onRead, validate, save, children }: {
  title: string; initial: Record<string, string>; revision: number; latestRevision: number | undefined
  latestBasis?: string; writable: boolean; review?: ReactNode; onClose: () => void; onSaved: () => void
  verifyAfterSave?: (savedResult: unknown, expectedRevision: number) => Promise<void>
  onUnknownOutcome?: (expectedRevision: number) => void
  onRead: () => void
  validate: (values: Record<string, string>) => Record<string, string>
  save: (values: Record<string, string>, revision: number) => Promise<unknown>
  children: (fields: EditorFields) => ReactNode
}) {
  const form = useId()
  const id = (name: string) => `${form}-${name}`
  const [values, setValues] = useState(initial)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [expected, setExpected] = useState(revision)
  const [basis, setBasis] = useState(latestBasis)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [needsReadback, setNeedsReadback] = useState(false)
  const lock = useRef(false)
  const dirty = Object.keys(values).some(key => values[key] !== initial[key])
  useFormChanges(dirty, busy)
  const changed = latestRevision != null && (latestRevision !== expected || latestBasis !== basis)
  const usable = writable && latestRevision != null

  return <Modal wide title={title} busy={busy} dirty={dirty} onClose={onClose} footer={<>
    <Button tone="secondary" data-overlay-dismiss onClick={onClose}>Hủy</Button>
    <Button type="submit" form={form} busy={busy} disabled={!usable || changed || needsReadback}>Lưu thay đổi</Button>
  </>}>
    <form id={form} className={styles.form} noValidate autoComplete="off" onSubmit={async event => {
      event.preventDefault()
      if (!usable || changed || needsReadback || lock.current) return
      const invalid = validate(values)
      setErrors(invalid)
      const first = Object.keys(invalid)[0]
      if (first) {
        const directEl = document.getElementById(id(first))
        const roomEl = first.startsWith('room:') ? document.getElementById(`${id('rooms')}-${first}`) : null
        ;(directEl ?? roomEl)?.focus()
        return
      }
      lock.current = true
      setBusy(true)
      setFailure('')
      try {
        const savedResult = await save(values, expected)
        if (verifyAfterSave) {
          await verifyAfterSave(savedResult, expected)
        } else {
          onSaved()
        }
        onClose()
      } catch (cause) {
        setFailure(cause instanceof Error ? cause.message : 'Chưa lưu được thay đổi.')
        if (mutationOutcomeUnknown(cause)) {
          if (onUnknownOutcome) {
            onUnknownOutcome(expected)
            onClose()
          } else {
            setNeedsReadback(true)
            onRead()
          }
        } else if (cause instanceof ApiError && [403, 409, 412].includes(cause.status)) {
          setNeedsReadback(true)
          onRead()
        }
      } finally {
        lock.current = false
        setBusy(false)
      }
    }}>
      <fieldset disabled={busy} className={styles.formGrid}>
        {children({ values, errors, id, change: (name, value) => {
          setValues(previous => ({ ...previous, [name]: value }))
          setErrors(previous => ({ ...previous, [name]: '' }))
        } })}
      </fieldset>
      {failure && <Notice title="Chưa xác nhận đã lưu" tone="error">{failure}</Notice>}
      {(changed || needsReadback) && <Notice title="Đối chiếu dữ liệu trước khi lưu lại" tone="warning">
        {review}
        <p>Nội dung đang nhập vẫn được giữ. Kiểm tra dữ liệu hiện hành trước khi gửi lại.</p>
        <div className={styles.head}>
          <Button tone="secondary" size="compact" disabled={busy} onClick={onRead}>Đọc lại dữ liệu</Button>
          <Button tone="secondary" size="compact" disabled={!usable || busy} onClick={() => {
            if (latestRevision == null) return
            setExpected(latestRevision)
            setBasis(latestBasis)
            setNeedsReadback(false)
            setFailure('')
          }}>Đã đối chiếu, tiếp tục sửa</Button>
        </div>
      </Notice>}
      {!usable && <p role="status">Chỉ xem khi chưa xác minh được dữ liệu mới nhất hoặc hồ sơ đang khóa chỉnh sửa.</p>}
    </form>
  </Modal>
}

export function CrmTextField({ fields, name, label, maxLength, hint, inputMode, multiline = false }: {
  fields: EditorFields; name: string; label: string; maxLength: number; hint?: string
  inputMode?: 'numeric' | 'decimal'; multiline?: boolean
}) {
  const id = fields.id(name)
  const error = fields.errors[name]
  const props = { id, name, maxLength, value: fields.values[name] ?? '', 'aria-invalid': Boolean(error),
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => fields.change(name, event.target.value) }
  return <Field htmlFor={id} label={label} error={error} hint={hint}>
    {multiline ? <textarea {...props} rows={4} /> : <input {...props} inputMode={inputMode} />}
  </Field>
}

const basisLabel = { FIXED: 'Cố định', VARIABLE: 'Biến đổi' }
const costStatus: Record<string, string> = { DRAFT: 'Dự toán', APPROVED: 'Đã duyệt' }
const forecastStatusMeta = {
  COMPLETE: { label: 'Đủ dữ liệu dự báo', tone: 'success' as const },
  INCOMPLETE: { label: 'Thiếu dữ liệu dự báo', tone: 'warning' as const },
  NO_FINITE_BREAK_EVEN: { label: 'Không có điểm hòa vốn hữu hạn', tone: 'error' as const },
}
const costFields = { category: 'Nhóm chi phí', unit: 'Đơn vị', description: 'Diễn giải', estimateBasis: 'Căn cứ dự toán' }

function costValues(line: CostLine | null): Record<string, string> {
  return {
    category: line?.category ?? '', description: line?.description ?? '', unit: line?.unit ?? '', basis: line?.basis ?? '',
    quantity: decimalText(line?.quantity), unitCost: decimalText(line?.unitCost), estimateBasis: line?.estimateBasis ?? '', changeReason: '',
  }
}

export function CrmEconomics({
  cruiseId,
  refreshKey,
  canEdit,
  onChanged,
  anchorId,
  shipId = null,
  shipCapacity = null,
  expectedPassengers = null,
  budgetQuery,
  supplyCostsQuery,
  cabinProposalsQuery,
  isV3Workflow,
  onBudget,
}: {
  cruiseId: string
  refreshKey: string
  canEdit: boolean
  onChanged: () => void
  anchorId?: string
  shipId?: string | null
  shipCapacity?: number | null
  expectedPassengers?: number | null
  budgetQuery?: SharedQuery<OperatingBudget>
  supplyCostsQuery?: SharedQuery<SupplyCosts>
  cabinProposalsQuery?: SharedQuery<CabinProposal[]>
  isV3Workflow?: boolean
  onBudget?: () => void
}) {
  const access = useSessionAccess()
  // HF05-D: Scope all economics queries by verified actor identity so session switches never reuse previous actor data.
  const actorScope = access.userId ?? 'anon'
  const lineKey = `crm-cost-lines:${actorScope}:${cruiseId}`
  const assumptionKey = `crm-economics-assumption:${actorScope}:${cruiseId}`
  const forecastKey = `crm-economics-forecast:${actorScope}:${cruiseId}`
  const supplyKey = `crm-supply-costs:${actorScope}:${cruiseId}`
  const cabinKey = `crm-cabin-rates:${actorScope}:${cruiseId}`
  const inventoryKey = `crm-cruise-inventory-summary:${actorScope}:${cruiseId}:${shipId ?? 'none'}`

  const lines = useReadQuery(`${lineKey}:${refreshKey}`, useCallback(signal => crmV3Api.costLines(cruiseId, signal), [cruiseId]), lineKey)
  const assumption = useReadQuery(`${assumptionKey}:${refreshKey}`, useCallback(signal => crmV3Api.assumption(cruiseId, signal), [cruiseId]), assumptionKey)
  const forecast = useReadQuery(`${forecastKey}:${refreshKey}`, useCallback(signal => crmV3Api.forecast(cruiseId, signal), [cruiseId]), forecastKey)

  const fallbackSupply = useReadQuery(
    `${supplyKey}:${refreshKey}:${Boolean(supplyCostsQuery)}`,
    useCallback(signal => (supplyCostsQuery ? Promise.resolve(null) : crmV3Api.supplyCosts(cruiseId, signal)), [cruiseId, supplyCostsQuery]),
    supplyKey,
  )
  const supplyCosts = supplyCostsQuery ?? fallbackSupply

  const fallbackProposals = useReadQuery(
    `${cabinKey}:${refreshKey}:${Boolean(cabinProposalsQuery)}`,
    useCallback(signal => (cabinProposalsQuery ? Promise.resolve(null) : crmV3Api.cabinProposals(cruiseId, signal)), [cruiseId, cabinProposalsQuery]),
    cabinKey,
  )
  const cabinProposals = cabinProposalsQuery ?? fallbackProposals

  // ECO-R1.1: GET /api/cruise/{cruiseId}/inventory-summary allows CRUISE_READ / BOOKING_READ / CRUISE_PREPARATION_SUBMIT / CRUISE_PREPARATION_CONFIRM (no CABIN_READ required).
  const canReadInventorySummary = Boolean(cruiseId) && (
    access.has('CRUISE_READ')
    || access.has('BOOKING_READ')
    || access.has('CRUISE_PREPARATION_SUBMIT')
    || access.has('CRUISE_PREPARATION_CONFIRM')
  )
  const inventoryQuery = useReadQuery(
    `${inventoryKey}:${refreshKey}:${canReadInventorySummary}`,
    useCallback(
      signal => (canReadInventorySummary ? crmV3Api.cruiseInventorySummary(cruiseId, shipId, signal) : Promise.resolve(null)),
      [canReadInventorySummary, cruiseId, shipId],
    ),
    inventoryKey,
  )

  const scopeKey = `${actorScope}:${cruiseId}:${shipId ?? 'none'}`
  const [costEditorState, setCostEditorState] = useState<{ scope: string; line: CostLine | null; initial: Record<string, string> } | null>(null)
  const [assumptionEditorState, setAssumptionEditorState] = useState<{ scope: string; assumption: Assumption; focusGroup: 'all' | AssumptionResetGroup } | null>(null)
  const [assumptionRecoveryState, setAssumptionRecoveryState] = useState<{ scope: string; recovery: AssumptionReadbackState } | null>(null)
  const [retryingReadback, setRetryingReadback] = useState(false)
  const [resettingGroup, setResettingGroup] = useState<string | null>(null)
  const [resetError, setResetError] = useState('')
  const [savedState, setSavedState] = useState<{ scope: string; message: string } | null>(null)

  // HF05-D: Synchronous actor/cruise/ship isolation without cascading effect setState.
  const costEditor = costEditorState?.scope === scopeKey ? costEditorState : null
  const assumptionEditor = assumptionEditorState?.scope === scopeKey ? assumptionEditorState : null
  const assumptionRecovery = assumptionRecoveryState?.scope === scopeKey ? assumptionRecoveryState.recovery : null
  const saved = savedState?.scope === scopeKey ? savedState.message : ''
  const setCostEditor = (next: { line: CostLine | null; initial: Record<string, string> } | null) =>
    setCostEditorState(next ? { scope: scopeKey, ...next } : null)
  const setAssumptionEditor = (next: Assumption | null, focusGroup: 'all' | AssumptionResetGroup = 'all') =>
    setAssumptionEditorState(next ? { scope: scopeKey, assumption: next, focusGroup } : null)
  const setAssumptionRecovery = (
    next: AssumptionReadbackState | null | ((prev: AssumptionReadbackState | null) => AssumptionReadbackState | null),
  ) => {
    setAssumptionRecoveryState(prev => {
      const current = prev?.scope === scopeKey ? prev.recovery : null
      const resolved = typeof next === 'function' ? next(current) : next
      return resolved ? { scope: scopeKey, recovery: resolved } : null
    })
  }
  const setSaved = (message: string) => setSavedState(message ? { scope: scopeKey, message } : null)

  const currentLine = lines.data?.find(line => line.lineKey === costEditor?.line?.lineKey)
  // HF05-E: Complete freshness gates before authorizing mutations.
  const linesWritable = Boolean(
    canEdit
    && access.userId
    && !lines.loading
    && !lines.refreshing
    && !lines.error
    && !lines.stale
    && lines.data,
  )
  const assumptionWritable = Boolean(
    canEdit
    && access.userId
    && !assumption.loading
    && !assumption.refreshing
    && !assumption.error
    && !assumption.stale
    && assumption.data
    && !assumptionRecovery,
  )
  const f = forecast.data
  const a = assumption.data

  const roomMixRows = useMemo(
    () => buildRoomMixRows(cabinProposals.data, inventoryQuery.data?.cabinTypeInventory ?? null, a?.forecastRoomsByType ?? null),
    [cabinProposals.data, inventoryQuery.data?.cabinTypeInventory, a?.forecastRoomsByType],
  )

  // Distinguish V3 room-mix workflow from historical legacy fare assumptions using verified workflow evidence, never dates.
  const isV3Mode = isV3Workflow !== undefined
    ? isV3Workflow
    : Boolean(
      (cabinProposals.data && cabinProposals.data.length > 0)
      || a?.forecastRoomsByType != null
      || a?.forecastNetFareVnd == null,
    )

  const inventoryAvailable = Boolean(
    canReadInventorySummary
    && inventoryQuery.data
    && !inventoryQuery.error
    && (!shipId || inventoryQuery.data.shipId === shipId),
  )
  const inventoryFresh = Boolean(
    inventoryAvailable
    && !inventoryQuery.loading
    && !inventoryQuery.refreshing
    && !inventoryQuery.stale,
  )
  const inventoryUnavailableReason = !shipId
    ? 'Chuyến chưa chọn tàu nên chưa có tổng hợp tồn phòng dự báo.'
    : !canReadInventorySummary
      ? 'Tài khoản hiện tại không có quyền đọc tổng hợp tồn phòng chuyến. Máy chủ sẽ kiểm tra giới hạn phòng đơn/đôi khi lưu và tính dự báo.'
      : inventoryQuery.error
        ? `Chưa tải được tổng hợp tồn phòng của chuyến (${inventoryQuery.error.message}). Máy chủ vẫn kiểm tra giới hạn phòng đơn/đôi khi lưu.`
        : undefined

  const incompleteReasons = useMemo(() => {
    if (!f || f.status !== 'INCOMPLETE') return []
    const reasons: string[] = []
    const pax = f.passengers ?? expectedPassengers
    if (pax == null || pax <= 0) {
      reasons.push('Chưa thiết lập số khách dự kiến hợp lệ của chuyến.')
    }
    if (supplyCosts.data?.status === 'INCOMPLETE' || (supplyCosts.data?.missingPriceCount ?? 0) > 0) {
      reasons.push(`Còn ${formatDecimal(supplyCosts.data?.missingPriceCount ?? 0)} lựa chọn nguồn cung thiếu đơn giá hoặc cấu phần chi phí.`)
    }
    if (f.fixedVnd == null) {
      reasons.push('Chưa có chi phí cố định (dòng chi phí thủ công hoặc chi phí nhân lực/nguồn cung cố định).')
    }
    if (isV3Mode) {
      const rooms = a?.forecastRoomsByType
      const totalRooms = rooms ? Object.values(rooms).reduce((sum, count) => sum + (count > 0 ? count : 0), 0) : 0
      if (totalRooms <= 0) {
        reasons.push('Chưa nhập cơ cấu phòng dự kiến (tổng số phòng phải lớn hơn 0).')
      } else if (cabinProposals.data?.some(row => (rooms?.[row.cabinType] ?? 0) > 0 && row.enteredRoomAmountVnd == null && row.proposedRoomAmountVnd == null)) {
        reasons.push('Còn loại phòng trong cơ cấu dự kiến chưa có giá phòng đề xuất hoặc giá tham chiếu.')
      }
    } else if (a?.forecastNetFareVnd == null || a?.forecastAncillaryNetVnd == null) {
      reasons.push('Chưa đủ giả định doanh thu vé thuần và phụ trợ thuần cho chuyến lịch sử.')
    }
    if (a?.forecastPackageCount != null && a.forecastPackageCount > 0 && (a.forecastPackageNetVnd == null || compareDecimals(a.forecastPackageNetVnd, '0') !== 1)) {
      reasons.push('Số lượng gói dự kiến lớn hơn 0 nhưng chưa có doanh thu thuần mỗi gói lớn hơn 0 VND.')
    }
    return reasons
  }, [f, expectedPassengers, supplyCosts.data, isV3Mode, a, cabinProposals.data])

  const warnings = useMemo(() => {
    const items: string[] = []
    if (!f) return items
    const pax = f.passengers
    const minOps = f.minimumOperationalPassengers ?? a?.minimumOperationalPassengers ?? null
    if (pax != null && minOps != null && pax < minOps) {
      items.push(`Số khách dự kiến (${formatDecimal(pax, 'khách')}) thấp hơn mức khách tối thiểu vận hành (${formatDecimal(minOps, 'khách')}).`)
    }
    if (pax != null && f.breakEvenPassengers != null && compareDecimals(pax, f.breakEvenPassengers) === -1) {
      items.push(`Số khách dự kiến (${formatDecimal(pax, 'khách')}) thấp hơn điểm hòa vốn (${formatDecimal(f.breakEvenPassengers, 'khách')}).`)
    }
    if (shipCapacity != null && f.breakEvenPassengers != null && compareDecimals(f.breakEvenPassengers, shipCapacity) === 1) {
      items.push(`Điểm hòa vốn (${formatDecimal(f.breakEvenPassengers, 'khách')}) vượt quá sức chứa đã xác minh của tàu (${formatDecimal(shipCapacity, 'khách')}).`)
    }
    const budgetAmount = budgetQuery?.data?.amountVnd ?? null
    if (budgetAmount && f.projectedCostVnd != null && compareDecimals(f.projectedCostVnd, budgetAmount) === 1) {
      items.push(`Chi phí dự toán (${formatMoney(f.projectedCostVnd)}) vượt quá ngân sách vận hành đã lưu (${formatOperatingBudget(budgetAmount)}).`)
    }
    if (f.status === 'NO_FINITE_BREAK_EVEN') {
      items.push('Phần đóng góp trên mỗi khách không dương nên không tồn tại điểm hòa vốn hữu hạn.')
    }
    if (f.status === 'INCOMPLETE') {
      items.push('Nguồn dữ liệu dự báo chưa đầy đủ; cần hoàn thiện các mục còn thiếu để hệ thống tính điểm hòa vốn.')
    }
    return items
  }, [f, a?.minimumOperationalPassengers, shipCapacity, budgetQuery?.data?.amountVnd])

  const refreshAfterAssumptionSave = (message = 'Đã xác minh độc lập giả định dự báo và làm mới dự báo kinh tế từ máy chủ.') => {
    setSaved(message)
    assumption.retry()
    forecast.retry()
    inventoryQuery.retry()
    supplyCosts.retry()
    onChanged()
  }

  // HF04-D/E/F: Independent GET assumption + GET forecast verification after accepted PUT (never re-sends PUT).
  const verifyAssumptionAfterSave = async (savedResult: unknown, expectedRevision: number) => {
    const accepted = savedResult as Assumption
    const controller = new AbortController()
    let readbackAssumption: Assumption
    try {
      readbackAssumption = await crmV3Api.assumption(cruiseId, controller.signal)
    } catch {
      setAssumptionRecovery({
        actorId: actorScope,
        cruiseId,
        expectedRevision,
        phase: 'ASSUMPTION_READBACK_PENDING',
        acceptedAssumption: accepted,
        message: 'Giả định đã được máy chủ tiếp nhận. Kết quả giả định và dự báo mới chưa được xác minh. Vui lòng tải lại dữ liệu trước khi thực hiện thay đổi tiếp theo.',
      })
      setSaved('')
      return
    }

    const cmp = compareCanonicalAssumptions(accepted, readbackAssumption)
    if (cmp === 'MISMATCHED') {
      setAssumptionRecovery({
        actorId: actorScope,
        cruiseId,
        expectedRevision,
        phase: 'ASSUMPTION_READBACK_PENDING',
        acceptedAssumption: accepted,
        message: 'Giả định đã được máy chủ tiếp nhận nhưng dữ liệu đọc lại chưa khớp phiên bản hoặc nội dung chuẩn hóa. Vui lòng tải lại dữ liệu trước khi thao tác tiếp.',
      })
      setSaved('')
      return
    }

    try {
      await crmV3Api.forecast(cruiseId, controller.signal)
    } catch {
      setAssumptionRecovery({
        actorId: actorScope,
        cruiseId,
        expectedRevision,
        phase: 'FORECAST_READBACK_PENDING',
        acceptedAssumption: accepted,
        message: 'Giả định đã được máy chủ tiếp nhận. Kết quả dự báo mới chưa được xác minh. Vui lòng tải lại dữ liệu trước khi thực hiện thay đổi tiếp theo.',
      })
      setSaved('')
      assumption.retry()
      return
    }

    setAssumptionRecovery(null)
    if (cmp === 'NEWER_CONCURRENT_UPDATE') {
      refreshAfterAssumptionSave(
        `Giả định đã được lưu (bản #${accepted.revision}), đồng thời hệ thống ghi nhận bản cập nhật mới hơn (#${readbackAssumption.revision}). Đã làm mới dự báo kinh tế theo dữ liệu hiện hành.`,
      )
    } else {
      refreshAfterAssumptionSave(
        `Đã xác minh độc lập giả định dự báo (bản #${readbackAssumption.revision}) và làm mới kết quả dự báo kinh tế từ máy chủ.`,
      )
    }
  }

  const handleUnknownAssumptionOutcome = (expectedRevision: number) => {
    setAssumptionRecovery({
      actorId: actorScope,
      cruiseId,
      expectedRevision,
      phase: 'SAVE_OUTCOME_UNKNOWN',
      acceptedAssumption: null,
      message: 'Chưa xác minh được kết quả lưu giả định từ máy chủ. Hệ thống khóa gửi lại để tránh trùng lặp — hãy bấm "Tải lại dữ liệu xác minh" (chỉ đọc GET).',
    })
    setSaved('')
  }

  // HF04-F/G: GET-only readback reconciliation (never sends PUT).
  const retryAssumptionReadback = async () => {
    if (!assumptionRecovery || retryingReadback) return
    setRetryingReadback(true)
    const controller = new AbortController()
    try {
      const latestAssumption = await crmV3Api.assumption(cruiseId, controller.signal)
      if (assumptionRecovery.phase === 'SAVE_OUTCOME_UNKNOWN') {
        if (latestAssumption.revision <= assumptionRecovery.expectedRevision) {
          setAssumptionRecovery({
            ...assumptionRecovery,
            message: `Máy chủ hiện vẫn ở phiên bản #${latestAssumption.revision} (không tăng sau bản #${assumptionRecovery.expectedRevision}), nhưng chưa đủ bằng chứng yêu cầu trước đã dừng hoàn toàn. Tiếp tục giữ khóa — bấm tải lại sau vài giây.`,
          })
          return
        }
        await crmV3Api.forecast(cruiseId, controller.signal)
        setAssumptionRecovery(null)
        refreshAfterAssumptionSave(
          `Đã quan sát thấy giả định ở phiên bản #${latestAssumption.revision} và làm mới dự báo từ máy chủ (không khẳng định quy kết tuyệt đối nếu có cập nhật đồng thời khác).`,
        )
        return
      }

      if (assumptionRecovery.acceptedAssumption) {
        const cmp = compareCanonicalAssumptions(assumptionRecovery.acceptedAssumption, latestAssumption)
        if (cmp === 'MISMATCHED') {
          setAssumptionRecovery({
            ...assumptionRecovery,
            phase: 'ASSUMPTION_READBACK_PENDING',
            message: 'Dữ liệu giả định đọc lại vẫn chưa khớp bản đã tiếp nhận. Tiếp tục giữ khóa cho tới khi đối chiếu nhất quán.',
          })
          return
        }
        await crmV3Api.forecast(cruiseId, controller.signal)
        setAssumptionRecovery(null)
        refreshAfterAssumptionSave(
          cmp === 'NEWER_CONCURRENT_UPDATE'
            ? `Đã đối chiếu giả định (bản hiện hành #${latestAssumption.revision} mới hơn bản đã lưu) và làm mới dự báo kinh tế từ máy chủ.`
            : `Đã xác minh độc lập giả định dự báo (bản #${latestAssumption.revision}) và làm mới kết quả dự báo kinh tế từ máy chủ.`,
        )
      }
    } catch {
      setAssumptionRecovery(prev => (prev ? {
        ...prev,
        message: prev.phase === 'SAVE_OUTCOME_UNKNOWN'
          ? 'Chưa đọc lại được dữ liệu xác minh từ máy chủ. Tiếp tục giữ khóa chống gửi trùng.'
          : 'Giả định đã được máy chủ tiếp nhận. Kết quả dự báo mới chưa được xác minh. Vui lòng tải lại dữ liệu trước khi thực hiện thay đổi tiếp theo.',
      } : null))
    } finally {
      setRetryingReadback(false)
    }
  }

  const refreshAfterCostSave = () => {
    setSaved('Đã lưu dòng chi phí vận hành.')
    lines.retry()
    forecast.retry()
    supplyCosts.retry()
    onChanged()
  }

  const statusMeta = f ? forecastStatusMeta[f.status] : null
  const canonicalBlockers = useMemo(() => {
    const merged = [...(f?.blockers ?? []), ...(a?.blockers ?? [])]
    return Array.from(new Set(merged))
  }, [f?.blockers, a?.blockers])

  const revenueBreakdown = useMemo(() => {
    if (!f) return []
    const items = [
      { key: 'room', label: 'Doanh thu phòng', value: f.roomRevenueVnd ?? null, barClass: styles.revenueBarRoom },
      { key: 'package', label: 'Gói dịch vụ', value: f.packageRevenueVnd ?? null, barClass: styles.revenueBarPackage },
      { key: 'ancillary', label: 'Phụ trợ', value: f.ancillaryRevenueVnd ?? null, barClass: styles.revenueBarAncillary },
      { key: 'menu', label: 'Thực đơn', value: f.projectedMenuRevenueVnd ?? null, barClass: styles.revenueBarMenu },
    ]
    const totalNum = f.totalRevenueVnd != null ? Number(decimalText(f.totalRevenueVnd)) : NaN
    const fallbackSum = items.reduce((sum, item) => {
      const n = item.value != null ? Number(decimalText(item.value)) : 0
      return sum + (Number.isFinite(n) && n > 0 ? n : 0)
    }, 0)
    const denom = Number.isFinite(totalNum) && totalNum > 0 ? totalNum : fallbackSum
    return items.map(item => {
      const num = item.value != null ? Number(decimalText(item.value)) : NaN
      const pct = denom > 0 && Number.isFinite(num) && num > 0 ? Math.min(100, Math.round((num / denom) * 100)) : 0
      return { ...item, pct }
    })
  }, [f])

  const handleResetAssumptionGroup = async (group: AssumptionResetGroup, label: string) => {
    if (!assumptionWritable || !a || resettingGroup) return
    setResettingGroup(group)
    setResetError('')
    try {
      const accepted = await crmV3Api.resetAssumptionGroup(cruiseId, group, a.revision)
      await verifyAssumptionAfterSave(accepted, a.revision)
      setSaved(`Đã khôi phục đề xuất tự động cho ${label} và cập nhật lại dự toán từ máy chủ.`)
    } catch (cause) {
      if (mutationOutcomeUnknown(cause)) {
        handleUnknownAssumptionOutcome(a.revision)
      } else {
        setResetError(cause instanceof Error ? cause.message : `Chưa khôi phục được đề xuất tự động cho ${label}.`)
        assumption.retry()
        forecast.retry()
      }
    } finally {
      setResettingGroup(null)
    }
  }

  const handleResetOperatingBudget = async () => {
    const budgetData = budgetQuery?.data
    if (!canEdit || !budgetData || !budgetData.canResetToAuto || resettingGroup) return
    setResettingGroup('operating-budget')
    setResetError('')
    try {
      await preparationApi.resetOperatingBudget(cruiseId, budgetData.revision)
      setSaved('Đã khôi phục ngân sách vận hành về đề xuất tự động từ máy chủ.')
      budgetQuery.retry()
      forecast.retry()
      assumption.retry()
      onChanged()
    } catch (cause) {
      setResetError(cause instanceof Error ? cause.message : 'Chưa khôi phục được ngân sách vận hành tự động.')
      budgetQuery.retry()
      forecast.retry()
    } finally {
      setResettingGroup(null)
    }
  }

  const effectiveRoomsMap = a?.effectiveRoomsByType ?? f?.effectiveRoomsByType ?? a?.forecastRoomsByType ?? null
  const effectiveRoomsTotal = useMemo(() => {
    if (f?.plannedRoomsTotal != null) return f.plannedRoomsTotal
    if (!effectiveRoomsMap) return null
    const sum = Object.values(effectiveRoomsMap).reduce((acc, n) => acc + (n > 0 ? n : 0), 0)
    return sum > 0 ? sum : null
  }, [f?.plannedRoomsTotal, effectiveRoomsMap])

  const roomMixMode = a?.roomMixMode ?? f?.roomMixMode ?? (a?.forecastRoomsByType != null ? 'MANUAL' : 'AUTO')
  const packageForecastMode = a?.packageForecastMode ?? f?.packageForecastMode ?? (a?.forecastPackageCount != null ? 'MANUAL' : 'AUTO')
  const operatingBudgetMode = budgetQuery?.data?.mode ?? f?.operatingBudgetMode ?? (budgetQuery?.data?.amountVnd != null ? 'MANUAL' : 'AUTO')
  const minPassengersMode = a?.minPassengersMode ?? f?.minPassengersMode ?? (a?.minimumOperationalPassengers != null ? 'MANUAL' : 'AUTO')

  const effectivePackageCount = a?.effectivePackageCount ?? f?.effectivePackageCount ?? a?.forecastPackageCount ?? null
  const effectiveBudgetAmount = budgetQuery?.data?.effectiveAmountVnd ?? budgetQuery?.data?.amountVnd ?? (f?.effectiveOperatingBudgetVnd != null ? decimalText(f.effectiveOperatingBudgetVnd) : null)
  const effectiveMinPassengers = a?.effectiveMinimumOperationalPassengers ?? f?.effectiveMinimumOperationalPassengers ?? f?.minimumOperationalPassengers ?? a?.minimumOperationalPassengers ?? null

  const backendWarnings = useMemo(() => {
    const codes = Array.from(new Set([...(f?.warnings ?? []), ...(a?.warnings ?? []), ...(budgetQuery?.data?.warnings ?? [])]))
    return codes.map(formatEconomicsWarning)
  }, [f?.warnings, a?.warnings, budgetQuery?.data?.warnings])

  const allWarnings = useMemo(() => Array.from(new Set([...backendWarnings, ...warnings])), [backendWarnings, warnings])

  const costCategories = useMemo(() => {
    const raw = f?.costCategories ?? supplyCosts.data?.costCategories ?? []
    if (raw.length === 0) return []
    const maxAmt = raw.reduce((max, item) => {
      const n = Number(decimalText(item.amountVnd)) || 0
      return n > max ? n : max
    }, 0)
    return raw.map(item => {
      const n = Number(decimalText(item.amountVnd)) || 0
      const pct = maxAmt > 0 && n > 0 ? Math.max(2, Math.min(100, Math.round((n / maxAmt) * 100))) : 0
      return { ...item, pct, numericAmount: n }
    })
  }, [f?.costCategories, supplyCosts.data?.costCategories])

  const profitSign = f?.projectedProfitVnd != null ? compareDecimals(f.projectedProfitVnd, '0') : null
  const marginSign = f?.profitMarginPercent != null ? compareDecimals(f.profitMarginPercent, '0') : null
  const milestoneMax = Math.max(
    f?.plannedRoomMaxCapacity ?? 0,
    f?.passengers ?? 0,
    effectiveMinPassengers ?? 0,
    f?.breakEvenPassengers != null ? Math.ceil(Number(decimalText(f.breakEvenPassengers)) || 0) : 0,
    shipCapacity ?? 0,
    1,
  )
  const expectedPct = f?.passengers != null ? Math.min(100, Math.round((f.passengers / milestoneMax) * 100)) : 0
  const belowBreakEven = Boolean(
    f?.passengers != null
    && f?.breakEvenPassengers != null
    && compareDecimals(f.passengers, f.breakEvenPassengers) === -1,
  )

  return <Panel title="Dự toán kinh tế chuyến" id={anchorId}>
    <div className={styles.section}>
      {saved && <p role="status">{saved}</p>}
      {resetError && <Notice title="Chưa khôi phục được đề xuất tự động" tone="error">{resetError}</Notice>}
      {assumptionRecovery && (
        <Notice
          title={
            assumptionRecovery.phase === 'SAVE_OUTCOME_UNKNOWN'
              ? 'Chưa xác minh được kết quả lưu giả định'
              : 'Giả định đã tiếp nhận — chờ xác minh dữ liệu đọc lại'
          }
          tone="warning"
          role="alert"
        >
          <p>{assumptionRecovery.message}</p>
          <Button
            type="button"
            tone="secondary"
            size="compact"
            autoWidth
            busy={retryingReadback}
            onClick={() => void retryAssumptionReadback()}
          >
            Tải lại dữ liệu xác minh
          </Button>
        </Notice>
      )}
      {!canEdit && <p className={styles.muted}>Quyền điều chỉnh phụ thuộc người phụ trách chuyến và trạng thái hồ sơ hiện tại.</p>}

      {/* 1. Tổng quan hiệu quả kinh tế */}
      <section className={styles.econBlock} aria-label="Tổng quan hiệu quả kinh tế">
        <div className={styles.econHead}>
          <div className={styles.econTitleGroup}>
            <h3>1. Tổng quan hiệu quả kinh tế</h3>
            {statusMeta && <Badge label={statusMeta.label} tone={statusMeta.tone} />}
          </div>
          <Button
            tone="text"
            size="compact"
            autoWidth
            onClick={() => { forecast.retry(); assumption.retry(); inventoryQuery.retry(); lines.retry(); supplyCosts.retry(); budgetQuery?.retry() }}
          >
            Làm mới dự toán
          </Button>
        </div>
        <CrmReadFeedback query={forecast} label="dự toán kinh tế" />
        {f && (
          <>
            <div className={styles.econSummaryGrid} aria-label="Chỉ số hiệu quả kinh tế dự kiến">
              <div className={styles.econKpiItem}>
                <span className={styles.econKpiLabel}>Doanh thu dự kiến</span>
                <span className={styles.econKpiValue}>{f.totalRevenueVnd == null ? 'Chưa xác định' : formatMoney(f.totalRevenueVnd)}</span>
              </div>
              <div className={styles.econKpiItem}>
                <span className={styles.econKpiLabel}>Chi phí dự kiến</span>
                <span className={styles.econKpiValue}>{f.projectedCostVnd == null ? 'Chưa xác định' : formatMoney(f.projectedCostVnd)}</span>
              </div>
              <div className={styles.econKpiItem}>
                <span className={styles.econKpiLabel}>Lợi nhuận dự kiến</span>
                <span className={`${styles.econKpiValue} ${profitSign === -1 ? styles.econProfitNegative : profitSign === 1 ? styles.econProfitPositive : ''}`}>
                  {f.projectedProfitVnd == null ? 'Chưa xác định' : formatMoney(f.projectedProfitVnd)}
                </span>
              </div>
              <div className={styles.econKpiItem}>
                <span className={styles.econKpiLabel}>Tỷ suất lợi nhuận</span>
                <span className={`${styles.econKpiValue} ${marginSign === -1 ? styles.econProfitNegative : marginSign === 1 ? styles.econProfitPositive : ''}`}>
                  {f.profitMarginPercent == null ? 'Chưa xác định' : formatPercent(f.profitMarginPercent)}
                </span>
              </div>
            </div>

            <div className={styles.econKpiGrid} aria-label="Quy mô khách và năng lực cabin">
              <div className={styles.econKpiItem}>
                <span className={styles.econKpiLabel}>Khách dự kiến</span>
                <span className={styles.econKpiValue}>{f.passengers == null ? 'Chưa xác định' : formatDecimal(f.passengers, 'khách')}</span>
              </div>
              <div className={styles.econKpiItem}>
                <span className={styles.econKpiLabel}>Sức chứa cơ cấu cabin</span>
                <span className={styles.econKpiValue}>{f.plannedRoomMaxCapacity == null ? 'Chưa xác định' : formatDecimal(f.plannedRoomMaxCapacity, 'khách')}</span>
              </div>
              <div className={styles.econKpiItem}>
                <span className={styles.econKpiLabel}>Công suất bình quân</span>
                <span className={styles.econKpiValue}>
                  {f.derivedAvgOccupancy == null ? 'Chưa xác định' : `${formatDecimal(f.derivedAvgOccupancy)} khách/phòng`}
                </span>
              </div>
              <div className={styles.econKpiItem}>
                <span className={styles.econKpiLabel}>Điểm hòa vốn</span>
                <span className={styles.econKpiValue}>
                  {f.status === 'NO_FINITE_BREAK_EVEN' ? 'Không hữu hạn' : f.breakEvenPassengers == null ? 'Chưa xác định' : formatDecimal(f.breakEvenPassengers, 'khách')}
                </span>
              </div>
            </div>
          </>
        )}
      </section>

      {/* 2. Phương án dự báo — 4 nhóm tự động / điều chỉnh thủ công độc lập */}
      <section className={styles.econBlock} aria-label="Phương án dự báo">
        <div className={styles.econHead}>
          <h3>2. Phương án dự báo</h3>
          <span className={styles.muted}>Hệ thống tự đề xuất theo dữ liệu thực tế; người quản lý có thể điều chỉnh từng nhóm độc lập.</span>
        </div>
        <CrmReadFeedback query={assumption} label="giả định dự báo" />

        <div className={styles.forecastPlanList}>
          {/* Card 1: Cơ cấu cabin dự kiến */}
          <article className={styles.forecastPlanCard} aria-label="Cơ cấu cabin dự kiến">
            <div className={styles.forecastPlanHead}>
              <div>
                <h4 className={styles.forecastPlanTitle}>Cơ cấu cabin dự kiến</h4>
                <p className={styles.forecastPlanValue}>
                  {effectiveRoomsTotal == null ? 'Chưa xác định' : formatDecimal(effectiveRoomsTotal, 'phòng')}
                </p>
              </div>
              <Badge label={forecastModeLabel(roomMixMode)} tone={forecastModeTone(roomMixMode)} />
            </div>
            <div className={styles.forecastPlanMeta}>
              <p className={styles.muted}>{formatRoomMixBasis(a?.roomMixBasis, roomMixMode)}</p>
              <div className={styles.forecastPlanActions}>
                {assumptionWritable && a && roomMixMode === 'MANUAL' && (
                  <Button
                    type="button"
                    tone="text"
                    size="compact"
                    autoWidth
                    busy={resettingGroup === 'room-mix'}
                    disabled={Boolean(resettingGroup)}
                    onClick={() => void handleResetAssumptionGroup('room-mix', 'cơ cấu cabin dự kiến')}
                  >
                    Khôi phục đề xuất
                  </Button>
                )}
                {assumptionWritable && a && (
                  <Button
                    type="button"
                    tone="secondary"
                    size="compact"
                    autoWidth
                    disabled={Boolean(resettingGroup)}
                    onClick={() => setAssumptionEditor(a, 'room-mix')}
                  >
                    Điều chỉnh
                  </Button>
                )}
              </div>
            </div>
          </article>

          {/* Card 2: Số gói dịch vụ dự kiến */}
          <article className={styles.forecastPlanCard} aria-label="Số gói dịch vụ dự kiến">
            <div className={styles.forecastPlanHead}>
              <div>
                <h4 className={styles.forecastPlanTitle}>Số gói dịch vụ dự kiến</h4>
                <p className={styles.forecastPlanValue}>
                  {effectivePackageCount == null ? 'Chưa xác định' : formatDecimal(effectivePackageCount, 'gói')}
                </p>
              </div>
              <Badge label={forecastModeLabel(packageForecastMode)} tone={forecastModeTone(packageForecastMode)} />
            </div>
            <div className={styles.forecastPlanMeta}>
              <p className={styles.muted}>
                {formatPackageForecastBasis(a?.packageForecastBasis ?? f?.packageForecastBasis, packageForecastMode)}
                {a?.effectivePackageNetVnd != null && compareDecimals(a.effectivePackageNetVnd, '0') === 1
                  ? ` · Đơn giá thuần: ${formatMoney(a.effectivePackageNetVnd)} / gói`
                  : ''}
              </p>
              <div className={styles.forecastPlanActions}>
                {assumptionWritable && a && packageForecastMode === 'MANUAL' && (
                  <Button
                    type="button"
                    tone="text"
                    size="compact"
                    autoWidth
                    busy={resettingGroup === 'package-forecast'}
                    disabled={Boolean(resettingGroup)}
                    onClick={() => void handleResetAssumptionGroup('package-forecast', 'số gói dịch vụ dự kiến')}
                  >
                    Khôi phục đề xuất
                  </Button>
                )}
                {assumptionWritable && a && (
                  <Button
                    type="button"
                    tone="secondary"
                    size="compact"
                    autoWidth
                    disabled={Boolean(resettingGroup)}
                    onClick={() => setAssumptionEditor(a, 'package-forecast')}
                  >
                    Điều chỉnh
                  </Button>
                )}
              </div>
            </div>
          </article>

          {/* Card 3: Ngân sách vận hành */}
          <article className={styles.forecastPlanCard} aria-label="Ngân sách vận hành">
            <div className={styles.forecastPlanHead}>
              <div>
                <h4 className={styles.forecastPlanTitle}>Ngân sách vận hành</h4>
                <p className={styles.forecastPlanValue}>
                  {effectiveBudgetAmount ? formatOperatingBudget(effectiveBudgetAmount) : 'Chưa xác định'}
                </p>
              </div>
              <Badge label={forecastModeLabel(operatingBudgetMode)} tone={forecastModeTone(operatingBudgetMode)} />
            </div>
            {budgetQuery?.error ? (
              <Notice title="Chưa xác minh được ngân sách vận hành" tone="warning">
                <p>{budgetQuery.error.message}</p>
                <Button tone="secondary" size="compact" autoWidth onClick={budgetQuery.retry}>Tải lại ngân sách</Button>
              </Notice>
            ) : (
              <div className={styles.forecastPlanMeta}>
                <p className={styles.muted}>
                  {budgetQuery?.data?.basisDescription
                    ?? (operatingBudgetMode === 'MANUAL'
                      ? 'Theo mức ngân sách người quản lý đã xác nhận'
                      : 'Theo chi phí dự toán và khoản dự phòng đã thiết lập')}
                  {operatingBudgetMode === 'MANUAL' && budgetQuery?.data?.recommendedAmountVnd
                    ? ` · Đề xuất hiện tại: ${formatOperatingBudget(budgetQuery.data.recommendedAmountVnd)}`
                    : ''}
                </p>
                <div className={styles.forecastPlanActions}>
                  {canEdit && budgetQuery?.data?.canResetToAuto && (
                    <Button
                      type="button"
                      tone="text"
                      size="compact"
                      autoWidth
                      busy={resettingGroup === 'operating-budget'}
                      disabled={Boolean(resettingGroup)}
                      onClick={() => void handleResetOperatingBudget()}
                    >
                      Khôi phục đề xuất
                    </Button>
                  )}
                  {onBudget && canEdit && (
                    <Button
                      type="button"
                      tone="secondary"
                      size="compact"
                      autoWidth
                      disabled={Boolean(resettingGroup)}
                      onClick={onBudget}
                    >
                      Điều chỉnh
                    </Button>
                  )}
                </div>
              </div>
            )}
          </article>

          {/* Card 4: Khách tối thiểu vận hành */}
          <article className={styles.forecastPlanCard} aria-label="Khách tối thiểu vận hành">
            <div className={styles.forecastPlanHead}>
              <div>
                <h4 className={styles.forecastPlanTitle}>Khách tối thiểu vận hành</h4>
                <p className={styles.forecastPlanValue}>
                  {effectiveMinPassengers == null ? 'Chưa xác định' : formatDecimal(effectiveMinPassengers, 'khách')}
                </p>
              </div>
              <Badge label={forecastModeLabel(minPassengersMode)} tone={forecastModeTone(minPassengersMode)} />
            </div>
            <div className={styles.forecastPlanMeta}>
              <p className={styles.muted}>
                {formatMinPassengersBasis(a?.minPassengersBasis ?? f?.minPassengersBasis, minPassengersMode)}
                {minPassengersMode === 'MANUAL' && (a?.recommendedMinimumOperationalPassengers ?? f?.recommendedMinimumOperationalPassengers) != null
                  ? ` · Đề xuất theo hòa vốn: ${formatDecimal(a?.recommendedMinimumOperationalPassengers ?? f?.recommendedMinimumOperationalPassengers, 'khách')}`
                  : ''}
              </p>
              <div className={styles.forecastPlanActions}>
                {assumptionWritable && a && minPassengersMode === 'MANUAL' && (
                  <Button
                    type="button"
                    tone="text"
                    size="compact"
                    autoWidth
                    busy={resettingGroup === 'minimum-passengers'}
                    disabled={Boolean(resettingGroup)}
                    onClick={() => void handleResetAssumptionGroup('minimum-passengers', 'khách tối thiểu vận hành')}
                  >
                    Khôi phục đề xuất
                  </Button>
                )}
                {assumptionWritable && a && (
                  <Button
                    type="button"
                    tone="secondary"
                    size="compact"
                    autoWidth
                    disabled={Boolean(resettingGroup)}
                    onClick={() => setAssumptionEditor(a, 'minimum-passengers')}
                  >
                    Điều chỉnh
                  </Button>
                )}
              </div>
            </div>
          </article>
        </div>

        <details>
          <summary>Chi tiết cơ cấu cabin theo từng hạng phòng</summary>
          <CrmReadFeedback query={cabinProposals} label="giá phòng đề xuất" />
          <CrmForecastRoomMix
            rows={roomMixRows}
            mode="read"
            savedRooms={effectiveRoomsMap}
            inventoryAvailable={inventoryAvailable}
            inventoryUnavailableReason={inventoryUnavailableReason}
            expectedPassengers={f?.passengers ?? expectedPassengers}
          />
          {a?.assumptionNote && (
            <p className={styles.text}><strong>Ghi chú căn cứ dự báo:</strong> {a.assumptionNote}</p>
          )}
        </details>
      </section>

      {/* 3. Cơ cấu doanh thu */}
      {f && (
        <section className={styles.econBlock} aria-label="Cơ cấu doanh thu dự kiến">
          <h3>3. Cơ cấu doanh thu</h3>
          <div className={styles.revenueBars} aria-label="Cơ cấu doanh thu dự kiến">
            {revenueBreakdown.map(item => (
              <div key={item.key} className={styles.revenueBarRow}>
                <div className={styles.revenueBarHead}>
                  <span>{item.label}</span>
                  <strong>{item.value == null ? 'Chưa xác định' : formatMoney(item.value)}</strong>
                </div>
                <div className={styles.revenueBarTrack} aria-hidden="true">
                  <div className={`${styles.revenueBarFill} ${item.barClass}`} style={{ width: `${item.pct}%` }} />
                </div>
              </div>
            ))}
          </div>
          <RecordFacts entries={[
            ['Doanh thu phụ trợ thuần giả định', a?.forecastAncillaryNetVnd == null ? 'Chưa thiết lập' : `${formatMoney(a.forecastAncillaryNetVnd)} / khách`],
            ...(f.packagePriceBasis ? [['Căn cứ đơn giá gói dịch vụ', formatPackagePriceBasis(f.packagePriceBasis)] as [string, string]] : []),
          ]} />
        </section>
      )}

      {/* 4. Cơ cấu chi phí dự kiến — 9 nhóm tổng hợp + chi tiết mở rộng */}
      <section className={styles.econBlock} aria-label="Cơ cấu chi phí dự kiến">
        <div className={styles.econHead}>
          <h3>4. Cơ cấu chi phí dự kiến</h3>
          {linesWritable && (
            <Button tone="secondary" size="compact" autoWidth onClick={() => setCostEditor({ line: null, initial: costValues(null) })}>
              Thêm dòng chi phí
            </Button>
          )}
        </div>
        <CrmReadFeedback query={supplyCosts} label="chi phí nguồn cung" />

        {costCategories.length > 0 ? (
          <div className={styles.costCategoryList} aria-label="9 nhóm chi phí dự kiến">
            {costCategories.map(cat => (
              <div key={cat.code} className={styles.costCategoryRow}>
                <div className={styles.costCategoryHead}>
                  <span className={styles.costCategoryLabel}>
                    {cat.labelVi}
                    {cat.dataStatus !== 'RECORDED' && (
                      <span className={styles.muted}> · {formatCostCategoryStatus(cat.dataStatus)}</span>
                    )}
                  </span>
                  <span className={styles.costCategoryAmount}>
                    {cat.dataStatus === 'INCOMPLETE' && cat.numericAmount === 0
                      ? 'Chưa đủ dữ liệu'
                      : formatMoney(cat.amountVnd, 'VND')}
                  </span>
                </div>
                <div className={styles.costCategoryTrack} aria-hidden="true">
                  <div
                    className={`${styles.costCategoryFill} ${cat.pct === 0 ? styles.costCategoryEmpty : ''}`}
                    style={{ width: `${cat.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Empty title="Chưa ghi nhận dữ liệu chi phí dự kiến" />
        )}

        {f && (
          <RecordFacts entries={[
            ['Chi phí cố định', formatMoney(f.fixedVnd)],
            ['Chi phí biến đổi bình quân', f.variablePerPassengerVnd == null ? 'Chưa xác định' : `${formatMoney(f.variablePerPassengerVnd)} / khách`],
            ['Phần đóng góp bù chi phí cố định', f.contributionVnd == null ? 'Chưa xác định' : `${formatMoney(f.contributionVnd)} / khách`],
            ['Doanh thu thuần bình quân cần đạt', f.requiredAverageNetVnd == null ? 'Chưa xác định' : `${formatMoney(f.requiredAverageNetVnd)} / khách`],
          ]} />
        )}

        <details>
          <summary>Chi tiết phân nhóm nguồn cung và đối soát cố định / biến đổi</summary>
          {supplyCosts.data ? <CrmEconomicsCostBreakdown data={supplyCosts.data} /> : <p className={styles.muted}>Chưa có dữ liệu nguồn cung.</p>}
        </details>

        <details>
          <summary>Dòng chi phí vận hành thủ công ({lines.data?.length ?? 0} dòng)</summary>
          <p className={styles.muted}>
            Các dòng chi phí thủ công được lưu giữ phục vụ kiểm toán. Khi nhà cung ứng đã dùng hợp đồng trọn gói, máy chủ tự động chống trùng lặp trong tổng chi phí dự toán — giao diện không tự cộng dồn bảng này vào tổng chi phí chuẩn.
          </p>
          <CrmReadFeedback query={lines} label="dòng chi phí" />
          {lines.data && (lines.data.length ? (
            <DataTable
              label="Dòng chi phí chuyến"
              headers={['Chi phí và căn cứ', 'Cách tính', 'Số lượng', 'Đơn giá', 'Dự toán', 'Trạng thái', 'Thao tác']}
              numericColumns={[2, 3, 4]}
            >
              {lines.data.map(line => (
                <tr key={line.lineKey}>
                  <th scope="row">
                    {line.description}
                    <p className={styles.muted}>{line.category}</p>
                    <p className={styles.text}>{line.estimateBasis}</p>
                  </th>
                  <td>{basisLabel[line.basis] ?? 'Chưa xác định'}</td>
                  <td className={styles.number}>{formatDecimal(line.quantity, line.unit)}</td>
                  <td className={styles.number}>{formatMoney(line.unitCost)}</td>
                  <td className={styles.number}>{formatMoney(line.estimatedVnd)}</td>
                  <td>
                    {costStatus[line.status] ?? 'Chưa xác định'}
                    {line.ownerRole !== 'CRUISE_MANAGER' && <p className={styles.muted}>Do bộ phận khác phụ trách</p>}
                  </td>
                  <td>
                    {linesWritable && line.ownerRole === 'CRUISE_MANAGER' && line.status === 'DRAFT' && (
                      <Button
                        tone="text"
                        size="compact"
                        aria-label={`Sửa chi phí ${line.description}`}
                        onClick={() => setCostEditor({ line, initial: costValues(line) })}
                      >
                        Sửa
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </DataTable>
          ) : (
            <Empty title="Chưa có dòng chi phí vận hành thủ công" />
          ))}
        </details>
      </section>

      {/* 5. Điều kiện kinh tế cần rà soát */}
      <section className={styles.econBlock} aria-label="Điều kiện kinh tế cần rà soát">
        <h3>5. Điều kiện kinh tế cần rà soát</h3>
        {f && (
          <>
            {canonicalBlockers.length > 0 && (
              <Notice title="Các điều kiện cần hoàn thiện từ máy chủ" tone="warning">
                <ul className={styles.warningList}>
                  {canonicalBlockers.map(code => <li key={code}>{formatEconomicsBlocker(code)}</li>)}
                </ul>
              </Notice>
            )}
            {f.status === 'INCOMPLETE' && canonicalBlockers.length === 0 && (
              <Notice title="Dự toán chưa đủ dữ liệu đầu vào" tone="warning">
                {incompleteReasons.length > 0 ? (
                  <ul className={styles.warningList}>
                    {incompleteReasons.map(reason => <li key={reason}>{reason}</li>)}
                  </ul>
                ) : (
                  <p>Hệ thống cần đủ dữ liệu chuyến nội địa VND, khách dự kiến, chi phí cố định, cơ cấu phòng và nguồn cung đã định giá để hoàn thiện dự toán.</p>
                )}
              </Notice>
            )}
            {f.status === 'NO_FINITE_BREAK_EVEN' && (
              <Notice title="Không có điểm hòa vốn hữu hạn" tone="error">
                <p>{f.breakEvenNote || 'Tổng doanh thu dự kiến không vượt chi phí biến đổi (phần đóng góp bù chi phí cố định ≤ 0). Cần rà soát lại cơ cấu phòng, giá phòng, gói dịch vụ hoặc chi phí biến đổi.'}</p>
              </Notice>
            )}

            <div className={styles.milestoneBox} aria-label="Các mốc vận hành">
              <div className={styles.milestoneBarWrap} aria-hidden="true">
                <div
                  className={`${styles.milestoneFill} ${belowBreakEven ? styles.milestoneFillWarn : ''}`}
                  style={{ width: `${expectedPct}%` }}
                />
              </div>
              <dl className={styles.milestoneLegend}>
                <div className={styles.milestoneStat}>
                  <dt>Khách tối thiểu vận hành</dt>
                  <dd>{effectiveMinPassengers == null ? 'Chưa xác định' : formatDecimal(effectiveMinPassengers, 'khách')}</dd>
                </div>
                <div className={styles.milestoneStat}>
                  <dt>Điểm hòa vốn</dt>
                  <dd>{f.status === 'NO_FINITE_BREAK_EVEN' ? 'Không hữu hạn' : f.breakEvenPassengers == null ? 'Chưa xác định' : formatDecimal(f.breakEvenPassengers, 'khách')}</dd>
                </div>
                <div className={styles.milestoneStat}>
                  <dt>Khách dự kiến</dt>
                  <dd>{f.passengers == null ? 'Chưa xác định' : formatDecimal(f.passengers, 'khách')}</dd>
                </div>
                <div className={styles.milestoneStat}>
                  <dt>Sức chứa cơ cấu cabin</dt>
                  <dd>{f.plannedRoomMaxCapacity == null ? 'Chưa xác định' : formatDecimal(f.plannedRoomMaxCapacity, 'khách')}</dd>
                </div>
              </dl>
              {f.breakEvenNote && <p className={styles.muted}>{f.breakEvenNote}</p>}
            </div>

            {allWarnings.length > 0 ? (
              <Notice title="Các lưu ý cần cân nhắc" tone="warning">
                <ul className={styles.warningList}>
                  {allWarnings.map(item => <li key={item}>{item}</li>)}
                </ul>
              </Notice>
            ) : canonicalBlockers.length === 0 && f.status === 'COMPLETE' ? (
              <Notice title="Các chỉ số dự toán hiện trong ngưỡng theo dõi" tone="success">
                <p>Số khách dự kiến đáp ứng mức tối thiểu vận hành, đạt điểm hòa vốn và chi phí dự toán không vượt ngân sách vận hành đang sử dụng.</p>
              </Notice>
            ) : null}
          </>
        )}
        {!f && <p className={styles.muted}>Chưa có kết quả dự toán để tổng hợp điều kiện rà soát.</p>}
      </section>
    </div>

    {costEditor && <CrmRevisionEditor title={costEditor.line ? 'Điều chỉnh dòng chi phí' : 'Thêm dòng chi phí'}
      initial={costEditor.initial} revision={costEditor.line?.revision ?? 0} latestRevision={costEditor.line ? currentLine?.revision : 0}
      writable={linesWritable && (!costEditor.line || currentLine?.ownerRole === 'CRUISE_MANAGER' && currentLine.status === 'DRAFT')}
      review={currentLine ? <p>{currentLine.description} · {formatDecimal(currentLine.quantity, currentLine.unit)} × {formatMoney(currentLine.unitCost)}</p> : <details><summary>Đối chiếu các dòng chi phí đã lưu</summary>{lines.data?.length ? <ul>{lines.data.map(line=><li key={line.lineKey}>{line.description} · {formatDecimal(line.quantity, line.unit)} × {formatMoney(line.unitCost)}</li>)}</ul> : <p>Chưa thấy dòng chi phí đã lưu.</p>}</details>}
      onClose={() => setCostEditor(null)} onSaved={refreshAfterCostSave} onRead={() => { lines.retry(); forecast.retry(); supplyCosts.retry() }}
      validate={values => {
        const errors: Record<string, string> = {}
        for (const [name, label] of Object.entries(costFields)) if (!values[name].trim()) errors[name] = `Nhập ${label.toLocaleLowerCase('vi')}.`
        if (!['FIXED', 'VARIABLE'].includes(values.basis)) errors.basis = 'Chọn cách tính chi phí.'
        if (readDecimalInput(values.quantity, 10) == null) errors.quantity = 'Nhập từ 0, tối đa 10 chữ số nguyên và 4 chữ số thập phân.'
        if (readDecimalInput(values.unitCost, 15) == null) errors.unitCost = 'Nhập từ 0, tối đa 15 chữ số nguyên và 4 chữ số thập phân.'
        if (costEditor.line && !values.changeReason.trim()) errors.changeReason = 'Nhập lý do điều chỉnh.'
        return errors
      }}
      save={(v, expectedRevision) => {
        const body: CostInput = { expectedRevision, category: v.category.trim(), description: v.description.trim(), unit: v.unit.trim(),
          basis: v.basis === 'VARIABLE' ? 'VARIABLE' : 'FIXED', quantity: readDecimalInput(v.quantity, 10)!,
          unitCost: readDecimalInput(v.unitCost, 15)!, estimateBasis: v.estimateBasis.trim(),
          ...(costEditor.line ? { lineKey: costEditor.line.lineKey, changeReason: v.changeReason.trim() } : {}) }
        return crmV3Api.saveCost(cruiseId, body)
      }}>
      {fields => <>
        <CrmTextField fields={fields} name="category" label="Nhóm chi phí (bắt buộc)" maxLength={30} />
        <CrmTextField fields={fields} name="unit" label="Đơn vị (bắt buộc)" maxLength={30} />
        <Field htmlFor={fields.id('basis')} label="Cách tính (bắt buộc)" error={fields.errors.basis}>
          <select id={fields.id('basis')} name="basis" value={fields.values.basis} onChange={event => fields.change('basis', event.target.value)}>
            <option value="">Chọn cách tính</option><option value="FIXED">Cố định</option><option value="VARIABLE">Biến đổi</option>
          </select>
        </Field>
        <CrmTextField fields={fields} name="quantity" label="Số lượng (bắt buộc)" inputMode="decimal" maxLength={15} />
        <CrmTextField fields={fields} name="unitCost" label="Đơn giá (VND, bắt buộc)" inputMode="decimal" maxLength={20} />
        <div className={styles.block}><CrmTextField fields={fields} name="description" label="Diễn giải (bắt buộc)" maxLength={2000} multiline /></div>
        <div className={styles.block}><CrmTextField fields={fields} name="estimateBasis" label="Căn cứ dự toán (bắt buộc)" maxLength={2000} multiline /></div>
        {costEditor.line && <div className={styles.block}><CrmTextField fields={fields} name="changeReason" label="Lý do điều chỉnh (bắt buộc)" maxLength={2000} multiline /></div>}
      </>}
    </CrmRevisionEditor>}

    {assumptionEditor && (
      <CrmForecastAssumptionForm
        cruiseId={cruiseId}
        actorId={access.userId}
        shipId={shipId}
        assumption={assumptionEditor.assumption}
        latestAssumption={a}
        rows={roomMixRows}
        isV3Mode={isV3Mode}
        writable={assumptionWritable}
        inventoryAvailable={inventoryAvailable}
        inventoryFresh={inventoryFresh}
        inventoryUnavailableReason={inventoryUnavailableReason}
        expectedPassengers={f?.passengers ?? expectedPassengers}
        focusGroup={assumptionEditor.focusGroup}
        onClose={() => setAssumptionEditor(null)}
        onSaved={() => refreshAfterAssumptionSave()}
        onVerifyAfterSave={verifyAssumptionAfterSave}
        onUnknownOutcome={handleUnknownAssumptionOutcome}
        onRead={() => { assumption.retry(); forecast.retry(); inventoryQuery.retry() }}
      />
    )}
  </Panel>
}
