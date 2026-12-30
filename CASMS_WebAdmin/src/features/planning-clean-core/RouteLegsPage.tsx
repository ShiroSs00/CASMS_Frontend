import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  Badge,
  Button,
  CleanCoreDateInput,
  CleanCoreDateTimeInput,
  DataTable,
  Empty,
  Field,
  ListFooter,
  Loading,
  Modal,
  Notice,
  PageHeader,
  Panel,
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  createRouteLeg,
  formatDurationVi,
  formatInstantVi24h,
  formatLocalDateVi,
  formatPlanningSourceVi,
  isRouteLegEffectiveOnDate,
  listRouteLegs,
  parseStrictLocalDate,
  retireRouteLeg,
  ROUTE_LEG_STATUS_LABELS,
  type RouteLegBufferClassification,
  type RouteLegView,
} from './planning-api'
import { toIctOffsetTimestamp } from './draft-leg-preview-helpers'
import styles from './PlanningWorkspace.module.css'

export type PlanningPortOption = {
  id: string
  code: string
  name: string
  countryCode: string
  pointKind?: string
  shoreAccessConfirmed?: boolean
  status?: string
}

function todayYmdIct(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

function nowDateTimeLocalIct(): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date())
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`
}

function routeLegStatusTone(status: string): 'success' | 'warning' | 'neutral' {
  if (status === 'CONFIRMED') return 'success'
  if (status === 'DRAFT') return 'warning'
  return 'neutral'
}

function parseStrictNonNegativeInt(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (!/^\d+$/.test(trimmed)) return Number.NaN
  const value = Number(trimmed)
  return Number.isSafeInteger(value) ? value : Number.NaN
}

function parseStrictDistanceNm(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const normalized = trimmed.replace(',', '.')
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return Number.NaN
  const value = Number(normalized)
  if (!Number.isFinite(value) || value <= 0 || value > 999999.99) return Number.NaN
  return Math.round(value * 100) / 100
}

function formatScopeLabel(leg: RouteLegView): string {
  if (leg.shipId) return 'Riêng theo tàu'
  if (leg.shipModelVersionId) return 'Theo phiên bản mô hình tàu'
  return 'Dùng chung toàn đội tàu'
}

function expectedMinimumMinutes(
  travelMinutes: number,
  planningBufferMinutes: number,
  classification: RouteLegBufferClassification,
): number {
  return classification === 'MANDATORY'
    ? travelMinutes + planningBufferMinutes
    : travelMinutes
}

function expectedOptionalTotalMinutes(
  planningBufferMinutes: number,
  optionalReserveMinutes: number | null,
  classification: RouteLegBufferClassification,
): number {
  const reserve = optionalReserveMinutes ?? 0
  return classification === 'OPTIONAL'
    ? planningBufferMinutes + reserve
    : reserve
}

function getEffectivenessTag(leg: RouteLegView, todayIct: string): { label: string; tone: 'warning' | 'neutral' } | null {
  if (leg.status !== 'CONFIRMED') return null
  const from = parseStrictLocalDate(leg.effectiveFrom)
  const to = parseStrictLocalDate(leg.effectiveTo)
  if (!from || !to) {
    return { label: 'Chưa xác minh hiệu lực', tone: 'warning' }
  }
  if (todayIct < from.ymd) return { label: 'Chưa đến hạn', tone: 'neutral' }
  if (todayIct > to.ymd) return { label: 'Hết hiệu lực', tone: 'warning' }
  return null
}

type FieldErrors = Partial<Record<
  | 'originPortId'
  | 'destinationPortId'
  | 'distanceNm'
  | 'travelMinutes'
  | 'bufferMinutes'
  | 'optionalReserveMinutes'
  | 'effectiveFrom'
  | 'effectiveTo'
  | 'sourceRef'
  | 'confirmedBy'
  | 'confirmedAtLocal',
  string
>>

const FIELD_INPUT_IDS: Record<keyof FieldErrors, string> = {
  originPortId: 'rl-origin',
  destinationPortId: 'rl-dest',
  distanceNm: 'rl-dist',
  travelMinutes: 'rl-travel',
  bufferMinutes: 'rl-buffer',
  optionalReserveMinutes: 'rl-opt-reserve',
  effectiveFrom: 'rl-from',
  effectiveTo: 'rl-to',
  sourceRef: 'rl-source',
  confirmedBy: 'rl-by',
  confirmedAtLocal: 'rl-confirmed-at',
}

export function RouteLegsPage({
  canManage,
  loadPorts,
  loadShips,
}: {
  canManage: boolean
  loadPorts: (signal?: AbortSignal) => Promise<readonly PlanningPortOption[]>
  loadShips?: (signal?: AbortSignal) => Promise<readonly { id: string; code: string; name: string }[]>
}) {
  const [reloadTick, setReloadTick] = useState(0)
  const [portsReloadTick, setPortsReloadTick] = useState(0)
  const [statusFilter, setStatusFilter] = useState<'' | 'CONFIRMED' | 'DRAFT' | 'RETIRED'>('')
  const [onDateFilter, setOnDateFilter] = useState('')
  const [pageIndex, setPageIndex] = useState(0)
  const [recentIds, setRecentIds] = useState<string[]>([])
  const [recentOnly, setRecentOnly] = useState(false)
  const [fromPort, setFromPort] = useState('')
  const [toPort, setToPort] = useState('')
  const [detailId, setDetailId] = useState('')
  const [retireTarget, setRetireTarget] = useState<RouteLegView | null>(null)
  const [legs, setLegs] = useState<readonly RouteLegView[]>([])
  const [ports, setPorts] = useState<readonly PlanningPortOption[]>([])
  const [portsLoaded, setPortsLoaded] = useState(false)
  const [portsError, setPortsError] = useState<string | null>(null)
  const [settledKey, setSettledKey] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [postCreateReloadPending, setPostCreateReloadPending] = useState<RouteLegView | null>(null)

  const [openCreate, setOpenCreate] = useState(false)
  const [originPortId, setOriginPortId] = useState('')
  const [destinationPortId, setDestinationPortId] = useState('')
  const [scopeShipId, setScopeShipId] = useState('')
  const [ships, setShips] = useState<readonly { id: string; code: string; name: string }[]>([])
  const [targetStatus, setTargetStatus] = useState<'CONFIRMED' | 'DRAFT'>('CONFIRMED')
  const [travelMinutes, setTravelMinutes] = useState('')
  const [bufferClassification, setBufferClassification] = useState<RouteLegBufferClassification>('OPTIONAL')
  const [bufferMinutes, setBufferMinutes] = useState('')
  const [optionalReserveMinutes, setOptionalReserveMinutes] = useState('')
  const [distanceNm, setDistanceNm] = useState('')
  const [effectiveFrom, setEffectiveFrom] = useState('')
  const [effectiveTo, setEffectiveTo] = useState('')
  const [sourceRef, setSourceRef] = useState('')
  const [confirmedBy, setConfirmedBy] = useState('')
  const [confirmedAtLocal, setConfirmedAtLocal] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [postTimeoutNotice, setPostTimeoutNotice] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})

  const legsRequestSeqRef = useRef(0)
  const portsRequestSeqRef = useRef(0)
  const createLockRef = useRef(false)
  const retireLockRef = useRef(false)
  const lastTriggerRef = useRef<HTMLButtonElement | null>(null)

  const requestKey = `${reloadTick}|${statusFilter}`
  const loading = settledKey !== requestKey
  const todayIct = todayYmdIct()

  useEffect(() => {
    const seq = ++portsRequestSeqRef.current
    const controller = new AbortController()
    loadPorts(controller.signal)
      .then(portList => {
        if (controller.signal.aborted || seq !== portsRequestSeqRef.current) return
        setPorts(portList)
        setPortsLoaded(true)
        setPortsError(null)
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== portsRequestSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setPortsLoaded(true)
        setPortsError(
          err instanceof CleanCoreApiError
            ? `Chưa tải được danh sách cảng: ${err.message}`
            : 'Chưa tải được danh sách cảng.',
        )
      })
    return () => controller.abort()
  }, [loadPorts, portsReloadTick])

  useEffect(() => {
    const seq = ++legsRequestSeqRef.current
    const controller = new AbortController()
    listRouteLegs({
      status: statusFilter || undefined,
      signal: controller.signal,
    })
      .then(legList => {
        if (controller.signal.aborted || seq !== legsRequestSeqRef.current) return
        setLegs(legList)
        setError(null)
        setPostCreateReloadPending(null)
        setSettledKey(requestKey)
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== legsRequestSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách chặng di chuyển.')
        setSettledKey(requestKey)
      })
    return () => controller.abort()
  }, [requestKey, statusFilter])

  useEffect(() => {
    if (!canManage || !loadShips) return
    const controller = new AbortController()
    loadShips(controller.signal)
      .then(list => {
        if (!controller.signal.aborted) setShips(list)
      })
      .catch(() => {
        // Optional scope list — non-blocking
      })
    return () => controller.abort()
  }, [canManage, loadShips])

  const portById = useMemo(() => new Map(ports.map(p => [p.id, p])), [ports])
  const activePorts = useMemo(() => ports.filter(p => p.status !== 'RETIRED'), [ports])

  const portDisplayName = useCallback(
    (id: string, fallbackCode: string) => portById.get(id)?.name ?? fallbackCode,
    [portById],
  )

  function invalidateDraftPreview() {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('casms:draft-preview-invalidate', { detail: { source: 'route-legs' } }))
    }
  }

  function closeDetailModal() {
    setDetailId('')
    if (lastTriggerRef.current) {
      const target = lastTriggerRef.current
      window.requestAnimationFrame(() => target.focus())
    }
  }

  function clearFieldError(key: keyof FieldErrors) {
    setFieldErrors(prev => (prev[key] ? { ...prev, [key]: undefined } : prev))
  }

  function focusFirstFieldError(nextErrors: FieldErrors) {
    const order: (keyof FieldErrors)[] = [
      'originPortId',
      'destinationPortId',
      'distanceNm',
      'travelMinutes',
      'bufferMinutes',
      'optionalReserveMinutes',
      'effectiveFrom',
      'effectiveTo',
      'sourceRef',
      'confirmedBy',
      'confirmedAtLocal',
    ]
    for (const key of order) {
      if (nextErrors[key]) {
        const el = document.getElementById(FIELD_INPUT_IDS[key])
        el?.focus()
        return
      }
    }
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault()
    if (createLockRef.current || saving) return

    const nextErrors: FieldErrors = {}

    if (!originPortId) {
      nextErrors.originPortId = 'Vui lòng chọn cảng đi.'
    }
    if (!destinationPortId) {
      nextErrors.destinationPortId = 'Vui lòng chọn cảng đến.'
    } else if (originPortId && originPortId === destinationPortId) {
      nextErrors.destinationPortId = 'Cảng đến phải khác cảng đi.'
    }

    const parsedDistance = parseStrictDistanceNm(distanceNm)
    if (distanceNm.trim() !== '' && (parsedDistance === null || Number.isNaN(parsedDistance))) {
      nextErrors.distanceNm = 'Khoảng cách phải lớn hơn 0, không quá 999.999,99 hải lý và tối đa 2 chữ số thập phân.'
    }

    const travel = parseStrictNonNegativeInt(travelMinutes)
    if (travel === null || Number.isNaN(travel) || travel < 1 || travel > 525600) {
      nextErrors.travelMinutes = 'Thời gian di chuyển đã xác nhận phải là số nguyên từ 1 đến 525.600 phút.'
    }

    const buffer = parseStrictNonNegativeInt(bufferMinutes)
    if (buffer === null || Number.isNaN(buffer) || buffer < 0 || buffer > 100000) {
      nextErrors.bufferMinutes = 'Thời gian dự phòng lập kế hoạch phải là số nguyên từ 0 đến 100.000 phút.'
    }

    const optReserve = parseStrictNonNegativeInt(optionalReserveMinutes)
    if (optionalReserveMinutes.trim() !== '' && (optReserve === null || Number.isNaN(optReserve) || optReserve < 0 || optReserve > 100000)) {
      nextErrors.optionalReserveMinutes = 'Dự phòng bổ sung phải là số nguyên từ 0 đến 100.000 phút.'
    }

    const validFrom = parseStrictLocalDate(effectiveFrom.trim())
    const validTo = parseStrictLocalDate(effectiveTo.trim())
    if (!validFrom) {
      nextErrors.effectiveFrom = 'Vui lòng nhập ngày bắt đầu hiệu lực hợp lệ.'
    }
    if (!validTo) {
      nextErrors.effectiveTo = 'Vui lòng nhập ngày kết thúc hiệu lực hợp lệ.'
    } else if (validFrom && validTo.ymd < validFrom.ymd) {
      nextErrors.effectiveTo = 'Ngày kết thúc hiệu lực không được trước ngày bắt đầu hiệu lực.'
    }

    const trimmedSource = sourceRef.trim()
    if (!trimmedSource) {
      nextErrors.sourceRef = 'Vui lòng nhập tài liệu hoặc nguồn xác nhận của chặng.'
    } else if (trimmedSource.length > 500) {
      nextErrors.sourceRef = 'Tài liệu / nguồn xác nhận không vượt quá 500 ký tự.'
    }

    const trimmedConfirmedBy = confirmedBy.trim()
    if (!trimmedConfirmedBy) {
      nextErrors.confirmedBy = 'Vui lòng nhập đơn vị xác nhận bên ngoài.'
    } else if (trimmedConfirmedBy.length > 200) {
      nextErrors.confirmedBy = 'Đơn vị xác nhận không vượt quá 200 ký tự.'
    }

    const confirmedAtIso = toIctOffsetTimestamp(confirmedAtLocal)
    if (!confirmedAtIso) {
      nextErrors.confirmedAtLocal = 'Vui lòng nhập thời điểm xác nhận thực tế.'
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors)
      setFormError('Vui lòng kiểm tra lại các trường đánh dấu lỗi trước khi lưu.')
      focusFirstFieldError(nextErrors)
      return
    }

    createLockRef.current = true
    setSaving(true)
    setFieldErrors({})
    setFormError(null)
    setPostTimeoutNotice(false)
    try {
      const created = await createRouteLeg({
        originPortId,
        destinationPortId,
        shipId: scopeShipId || null,
        confirmedTravelMinutes: travel!,
        planningBufferMinutes: buffer!,
        bufferClassification,
        optionalReserveMinutes: optReserve,
        distanceNauticalMiles: parsedDistance,
        effectiveFrom: validFrom!.ymd,
        effectiveTo: validTo!.ymd,
        status: targetStatus,
        sourceReference: trimmedSource,
        confirmedByExternal: trimmedConfirmedBy,
        confirmedAt: confirmedAtIso!,
      })
      const statusLabel = ROUTE_LEG_STATUS_LABELS[created.status] ?? 'Đang cập nhật'
      setFeedback(`Đã lưu chặng ${created.originPortCode} → ${created.destinationPortCode} (${statusLabel}, phiên bản ${created.version}).`)
      setPostCreateReloadPending(created)
      setRecentIds(ids => [created.id, ...ids.filter(id => id !== created.id)])
      setFromPort('')
      setToPort('')
      setOnDateFilter('')
      setStatusFilter('')
      setPageIndex(0)
      setOpenCreate(false)
      invalidateDraftPreview()
      setReloadTick(t => t + 1)
    } catch (err) {
      if (err instanceof CleanCoreApiError && (err.kind === 'timeout' || err.kind === 'network')) {
        setPostTimeoutNotice(true)
        setFormError('Yêu cầu tạo chặng chưa nhận được phản hồi từ máy chủ. Vui lòng tải lại danh sách để đối chiếu trước khi thao tác tiếp, không gửi lại ngay để tránh tạo trùng phiên bản.')
      } else {
        setFormError(err instanceof CleanCoreApiError ? err.message : 'Không thể tạo chặng di chuyển.')
      }
    } finally {
      createLockRef.current = false
      setSaving(false)
    }
  }

  async function confirmRetire() {
    if (!retireTarget || retireLockRef.current || saving) return
    retireLockRef.current = true
    setSaving(true)
    setFormError(null)
    try {
      await retireRouteLeg({ id: retireTarget.id })
      setFeedback(`Đã ngừng sử dụng chặng ${retireTarget.originPortCode} → ${retireTarget.destinationPortCode} (phiên bản ${retireTarget.version}).`)
      setRetireTarget(null)
      invalidateDraftPreview()
      setReloadTick(t => t + 1)
    } catch (err) {
      setFormError(err instanceof CleanCoreApiError ? err.message : 'Không thể ngừng sử dụng chặng di chuyển.')
    } finally {
      retireLockRef.current = false
      setSaving(false)
    }
  }

  const onDateValid = onDateFilter.trim() === '' || parseStrictLocalDate(onDateFilter.trim()) !== null
  const results = useMemo(
    () =>
      legs.filter(leg => {
        if (fromPort && fromPort !== leg.originPortId) return false
        if (toPort && toPort !== leg.destinationPortId) return false
        if (recentOnly && !recentIds.includes(leg.id)) return false
        if (onDateFilter.trim() !== '') {
          if (!onDateValid) return false
          if (!isRouteLegEffectiveOnDate(leg, onDateFilter.trim())) return false
        }
        return true
      }),
    [legs, fromPort, toPort, recentOnly, recentIds, onDateFilter, onDateValid],
  )

  const detail = legs.find(leg => leg.id === detailId) ?? null
  const hasActiveFilters = Boolean(fromPort || toPort || statusFilter || onDateFilter || recentOnly)

  const pageCount = Math.max(1, Math.ceil(results.length / 20))
  const currentPage = Math.min(pageIndex, pageCount - 1)
  const start = currentPage * 20

  // Live preview numbers in Create Modal
  const previewTravel = parseStrictNonNegativeInt(travelMinutes)
  const previewBuffer = parseStrictNonNegativeInt(bufferMinutes)
  const previewReserve = parseStrictNonNegativeInt(optionalReserveMinutes)
  const canPreviewMinutes =
    previewTravel !== null && !Number.isNaN(previewTravel) && previewTravel >= 1 &&
    previewBuffer !== null && !Number.isNaN(previewBuffer) && previewBuffer >= 0 &&
    (optionalReserveMinutes.trim() === '' || (previewReserve !== null && !Number.isNaN(previewReserve) && previewReserve >= 0))
  const previewMinMinutes = canPreviewMinutes
    ? expectedMinimumMinutes(previewTravel!, previewBuffer!, bufferClassification)
    : null
  const previewExtraMinutes = canPreviewMinutes
    ? expectedOptionalTotalMinutes(previewBuffer!, previewReserve, bufferClassification)
    : null

  const createDisabled = Boolean(portsError) || !portsLoaded || ports.length < 2

  return (
    <div className={styles.stack}>
      <PageHeader
        title="Chặng di chuyển"
        description={
          canManage
            ? 'Quản lý các chặng hải trình một chiều giữa các cảng gồm khoảng cách (hải lý), thời gian di chuyển đã xác nhận, dự phòng và thời hạn hiệu lực.'
            : 'Tra cứu các chặng hải trình một chiều giữa các cảng gồm khoảng cách (hải lý), thời gian di chuyển đã xác nhận, dự phòng và thời hạn hiệu lực.'
        }
        actions={
          canManage ? (
            <Button
              type="button"
              tone="primary"
              autoWidth
              disabled={createDisabled}
              onClick={() => {
                setOriginPortId('')
                setDestinationPortId('')
                setScopeShipId('')
                setTargetStatus('CONFIRMED')
                setTravelMinutes('')
                setBufferClassification('OPTIONAL')
                setBufferMinutes('')
                setOptionalReserveMinutes('')
                setDistanceNm('')
                setEffectiveFrom('')
                setEffectiveTo('')
                setSourceRef('')
                setConfirmedBy('')
                setConfirmedAtLocal('')
                setFieldErrors({})
                setFormError(null)
                setPostTimeoutNotice(false)
                setOpenCreate(true)
              }}
            >
              Thêm chặng di chuyển
            </Button>
          ) : undefined
        }
      />

      {feedback && <Notice tone="success" title="Đã cập nhật">{feedback}</Notice>}
      {postCreateReloadPending && error && (
        <Notice tone="warning" title="Chặng đã lưu nhưng chưa tải lại được danh sách">
          <div>
            Chặng {postCreateReloadPending.originPortCode} → {postCreateReloadPending.destinationPortCode} (phiên bản {postCreateReloadPending.version}) đã được ghi nhận trên máy chủ. Vui lòng tải lại danh sách, không tạo lại.
          </div>
          <div style={{ marginTop: 8 }}>
            <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
              Tải lại danh sách
            </Button>
          </div>
        </Notice>
      )}
      {portsError && (
        <Notice tone="warning" title="Chưa tải được danh sách cảng">
          <div>
            {portsError} Các chặng hiện có vẫn được hiển thị theo mã cảng. Chức năng thêm chặng tạm khóa cho đến khi tải lại thành công danh sách cảng.
          </div>
          <div style={{ marginTop: 8 }}>
            <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setPortsReloadTick(t => t + 1)}>
              Thử lại tải cảng
            </Button>
          </div>
        </Notice>
      )}
      {error && !postCreateReloadPending && (
        <Notice tone="error" title="Không thể tải dữ liệu">
          <div>{error}</div>
          <div style={{ marginTop: 8 }}>
            <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
              Thử lại
            </Button>
          </div>
        </Notice>
      )}

      <Panel title={`Danh sách chặng di chuyển (${results.length})`}>
        <div className={styles.actionRow} style={{ marginBottom: 12, alignItems: 'flex-end' }}>
          <Field htmlFor="rl-from-filter" label="Cảng đi">
            <select id="rl-from-filter" value={fromPort} onChange={e => { setFromPort(e.target.value); setPageIndex(0) }}>
              <option value="">Tất cả cảng đi</option>
              {ports.map(p => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.code}){p.status === 'RETIRED' ? ' — Đã ngừng' : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field htmlFor="rl-to-filter" label="Cảng đến">
            <select id="rl-to-filter" value={toPort} onChange={e => { setToPort(e.target.value); setPageIndex(0) }}>
              <option value="">Tất cả cảng đến</option>
              {ports.map(p => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.code}){p.status === 'RETIRED' ? ' — Đã ngừng' : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field htmlFor="rl-status-filter" label="Trạng thái">
            <select
              id="rl-status-filter"
              value={statusFilter}
              onChange={e => { setStatusFilter(e.target.value as typeof statusFilter); setPageIndex(0) }}
            >
              <option value="">Tất cả trạng thái</option>
              <option value="CONFIRMED">Đã xác nhận</option>
              <option value="DRAFT">Bản nháp</option>
              <option value="RETIRED">Đã ngừng sử dụng</option>
            </select>
          </Field>
          <Field htmlFor="rl-date-filter" label="Ngày áp dụng" error={!onDateValid ? 'Ngày áp dụng không hợp lệ.' : undefined}>
            <CleanCoreDateInput
              id="rl-date-filter"
              emitSentinels
              value={onDateFilter}
              onChangeIso={next => { setOnDateFilter(next); setPageIndex(0) }}
            />
          </Field>
          {recentIds.length > 0 && (
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 36 }}>
              <input type="checkbox" checked={recentOnly} onChange={e => { setRecentOnly(e.target.checked); setPageIndex(0) }} />
              Vừa tạo trong phiên này
            </label>
          )}
          <Button
            type="button"
            tone="text"
            autoWidth
            onClick={() => {
              setFromPort('')
              setToPort('')
              setStatusFilter('')
              setOnDateFilter('')
              setRecentOnly(false)
              setPageIndex(0)
            }}
          >
            Đặt lại
          </Button>
        </div>

        {error ? null : loading ? (
          <Loading label="Đang tải chặng di chuyển…" />
        ) : legs.length === 0 && !hasActiveFilters ? (
          <Empty title="Chưa có chặng di chuyển nào">
            <p style={{ margin: '8px 0 0' }}>
              {canManage ? 'Chọn “Thêm chặng di chuyển” để khai báo chặng đầu tiên.' : 'Hiện chưa có chặng di chuyển trong hệ thống.'}
            </p>
          </Empty>
        ) : results.length === 0 ? (
          <Empty title="Không tìm thấy chặng di chuyển phù hợp">
            <p style={{ margin: '8px 0 0' }}>
              Chọn “Đặt lại” để xem lại tất cả các chặng trong phạm vi của bạn.
            </p>
          </Empty>
        ) : (
          <>
            <div className={styles.desktopTableOnly}>
              <DataTable
                label="Danh sách chặng di chuyển"
                headers={[
                  'Chặng',
                  'Khoảng cách',
                  'Thời gian tối thiểu',
                  'Hiệu lực',
                  'Trạng thái',
                  'Thao tác',
                ]}
                numericColumns={[1]}
                compact
                stickyLastColumn
              >
                {results.slice(start, start + 20).map(leg => {
                  const effTag = getEffectivenessTag(leg, todayIct)
                  const statusLabel = ROUTE_LEG_STATUS_LABELS[leg.status] ?? 'Đang cập nhật'
                  const originName = portDisplayName(leg.originPortId, leg.originPortCode)
                  const destName = portDisplayName(leg.destinationPortId, leg.destinationPortCode)
                  const expectedMin = expectedMinimumMinutes(
                    leg.confirmedTravelMinutes,
                    leg.planningBufferMinutes,
                    leg.bufferClassification,
                  )
                  const durationMismatch = leg.requiredSailingMinutes !== expectedMin

                  return (
                    <tr key={leg.id}>
                      <td>
                        <div>
                          <strong>{originName} → {destName}</strong>
                        </div>
                        <div className={styles.metaText}>
                          {leg.originPortCode} → {leg.destinationPortCode} · Phiên bản {leg.version}
                          {leg.shipId || leg.shipModelVersionId ? ` · ${formatScopeLabel(leg)}` : ''}
                        </div>
                        {recentIds.includes(leg.id) && <Badge tone="info" label="Vừa tạo" />}
                      </td>
                      <td className={styles.numericCell}>
                        {leg.distanceNauticalMiles !== null ? (
                          <strong>{leg.distanceNauticalMiles} hải lý</strong>
                        ) : (
                          <span className={styles.metaText}>Chưa có dữ liệu</span>
                        )}
                      </td>
                      <td>
                        <div>
                          <strong>{formatDurationVi(leg.requiredSailingMinutes)}</strong>
                        </div>
                        {durationMismatch && (
                          <div style={{ fontSize: '0.78rem', color: 'var(--warn, #995700)' }}>
                            Cần kiểm tra thời gian
                          </div>
                        )}
                      </td>
                      <td>
                        <div>
                          {`${formatLocalDateVi(leg.effectiveFrom)} – ${formatLocalDateVi(leg.effectiveTo)}`}
                        </div>
                        {effTag && (
                          <div style={{ fontSize: '0.78rem', color: effTag.tone === 'warning' ? 'var(--warn, #995700)' : 'var(--text-muted, #525252)' }}>
                            {effTag.label}
                          </div>
                        )}
                      </td>
                      <td className={styles.nowrap}>
                        <Badge label={statusLabel} tone={routeLegStatusTone(leg.status)} />
                      </td>
                      <td className={styles.nowrap}>
                        <div className={styles.actionRow}>
                          <Button
                            type="button"
                            tone="secondary"
                            size="compact"
                            autoWidth
                            onClick={e => {
                              lastTriggerRef.current = e.currentTarget
                              setDetailId(leg.id)
                            }}
                          >
                            Chi tiết
                          </Button>
                          {canManage && leg.status !== 'RETIRED' ? (
                            <Button
                              type="button"
                              tone="danger"
                              size="compact"
                              autoWidth
                              disabled={saving}
                              onClick={e => {
                                lastTriggerRef.current = e.currentTarget
                                setRetireTarget(leg)
                              }}
                            >
                              Ngừng sử dụng
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </DataTable>
            </div>

            <div className={styles.mobileCardList} aria-label="Danh sách chặng di chuyển (giao diện di động)">
              {results.slice(start, start + 20).map(leg => {
                const effTag = getEffectivenessTag(leg, todayIct)
                const statusLabel = ROUTE_LEG_STATUS_LABELS[leg.status] ?? 'Đang cập nhật'
                const originName = portDisplayName(leg.originPortId, leg.originPortCode)
                const destName = portDisplayName(leg.destinationPortId, leg.destinationPortCode)
                return (
                  <div key={leg.id} className={styles.readinessCard}>
                    <div className={styles.cardHeaderRow}>
                      <div>
                        <strong>{originName} → {destName}</strong>
                        <div className={styles.metaText}>
                          {leg.originPortCode} → {leg.destinationPortCode} · Phiên bản {leg.version}
                        </div>
                      </div>
                      <Badge label={statusLabel} tone={routeLegStatusTone(leg.status)} />
                    </div>
                    <div className={styles.metaText} style={{ marginTop: 6 }}>
                      {leg.distanceNauticalMiles !== null ? `${leg.distanceNauticalMiles} hải lý · ` : ''}
                      Tối thiểu: <strong>{formatDurationVi(leg.requiredSailingMinutes)}</strong> · Hiệu lực: {formatLocalDateVi(leg.effectiveFrom)} – {formatLocalDateVi(leg.effectiveTo)}
                      {effTag ? ` (${effTag.label})` : ''}
                    </div>
                    <div className={styles.actionRow} style={{ marginTop: 8 }}>
                      <Button
                        type="button"
                        tone="secondary"
                        size="compact"
                        autoWidth
                        onClick={e => {
                          lastTriggerRef.current = e.currentTarget
                          setDetailId(leg.id)
                        }}
                      >
                        Chi tiết
                      </Button>
                      {canManage && leg.status !== 'RETIRED' && (
                        <Button
                          type="button"
                          tone="danger"
                          size="compact"
                          autoWidth
                          disabled={saving}
                          onClick={e => {
                            lastTriggerRef.current = e.currentTarget
                            setRetireTarget(leg)
                          }}
                        >
                          Ngừng sử dụng
                        </Button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
            <ListFooter summary={<>Hiển thị {start + 1}–{Math.min(start + 20, results.length)} / {results.length} chặng</>}>
              <Button type="button" tone="secondary" size="compact" autoWidth disabled={currentPage === 0} onClick={() => setPageIndex(currentPage - 1)}>Trang trước</Button>
              <span>Trang {currentPage + 1} / {pageCount}</span>
              <Button type="button" tone="secondary" size="compact" autoWidth disabled={currentPage + 1 >= pageCount} onClick={() => setPageIndex(currentPage + 1)}>Trang sau</Button>
            </ListFooter>
          </>
        )}
      </Panel>

      {detail && (() => {
        const expectedMin = expectedMinimumMinutes(
          detail.confirmedTravelMinutes,
          detail.planningBufferMinutes,
          detail.bufferClassification,
        )
        const extraOptional = expectedOptionalTotalMinutes(
          detail.planningBufferMinutes,
          detail.optionalReserveMinutes,
          detail.bufferClassification,
        )
        const durationMismatch = detail.requiredSailingMinutes !== expectedMin
        const effTag = getEffectivenessTag(detail, todayIct)
        return (
          <Modal
            title="Chi tiết chặng di chuyển"
            protectChanges={false}
            onClose={closeDetailModal}
            footer={<Button type="button" autoWidth onClick={closeDetailModal}>Đóng</Button>}
          >
            <div className={styles.stack} style={{ gap: 8 }}>
              <div>
                <strong>
                  {portDisplayName(detail.originPortId, detail.originPortCode)} ({detail.originPortCode}) → {portDisplayName(detail.destinationPortId, detail.destinationPortCode)} ({detail.destinationPortCode})
                </strong>
              </div>
              <div className={styles.metaText}>
                Phiên bản {detail.version} · {formatScopeLabel(detail)} · {ROUTE_LEG_STATUS_LABELS[detail.status] ?? 'Chưa rõ trạng thái'}
                {effTag ? ` · ${effTag.label}` : ''}
              </div>
              {durationMismatch && (
                <Notice tone="warning" title="Cần kiểm tra thời gian tối thiểu">
                  Thời gian tối thiểu hệ thống ghi nhận ({detail.requiredSailingMinutes} phút) khác với phép tính từ thời gian di chuyển và dự phòng ({expectedMin} phút).
                </Notice>
              )}
              <p style={{ margin: 0 }}>
                Khoảng cách: <strong>{detail.distanceNauticalMiles === null ? 'Chưa có dữ liệu' : `${detail.distanceNauticalMiles} hải lý`}</strong>
              </p>
              <p style={{ margin: 0 }}>
                Thời gian di chuyển đã xác nhận: <strong>{detail.confirmedTravelMinutes} phút</strong>
              </p>
              <p style={{ margin: 0 }}>
                Dự phòng lập kế hoạch: <strong>{detail.planningBufferMinutes} phút</strong> ({detail.bufferClassification === 'MANDATORY' ? 'Bắt buộc' : 'Bổ sung'})
              </p>
              <p style={{ margin: 0 }}>
                Dự phòng bổ sung: <strong>{detail.optionalReserveMinutes === null ? 'Chưa khai báo' : `${detail.optionalReserveMinutes} phút`}</strong> · Tổng dự phòng bổ sung: <strong>{extraOptional} phút</strong>
              </p>
              <p style={{ margin: 0 }}>
                Thời gian tối thiểu:{' '}
                <strong>{formatDurationVi(detail.requiredSailingMinutes)}</strong>
                {detail.requiredSailingMinutes >= 60 ? ` (${detail.requiredSailingMinutes} phút)` : ''}
              </p>
              <p style={{ margin: 0 }}>
                Hiệu lực: <strong>{formatLocalDateVi(detail.effectiveFrom)} – {formatLocalDateVi(detail.effectiveTo)}</strong>
              </p>
              <p style={{ margin: 0 }}>
                Nguồn xác nhận: <strong>{formatPlanningSourceVi(detail.sourceReference || detail.confirmedByExternal).label}</strong>
              </p>
              {detail.confirmedByExternal && (() => {
                const parsedExternal = formatPlanningSourceVi(detail.confirmedByExternal)
                const isSyntheticExternal = /synthetic|simulation|not actual|demo|seed/i.test(detail.confirmedByExternal)
                return (
                  <p style={{ margin: 0 }}>
                    Đơn vị / người xác nhận: <strong>{isSyntheticExternal ? parsedExternal.label : detail.confirmedByExternal}</strong>
                  </p>
                )
              })()}
              <p style={{ margin: 0 }}>
                Xác nhận lúc: <strong>{formatInstantVi24h(detail.confirmedAt)}</strong>
              </p>
            </div>
          </Modal>
        )
      })()}

      {retireTarget && (
        <Modal
          title="Xác nhận ngừng sử dụng chặng"
          description="Thao tác này không thể hoàn tác. Các lịch trình đã lưu trước đó vẫn giữ tham chiếu lịch sử."
          onClose={() => { if (!saving) { setFormError(null); setRetireTarget(null) } }}
          busy={saving}
          protectChanges={false}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={saving} onClick={() => { setFormError(null); setRetireTarget(null) }}>Hủy</Button>
              <Button type="button" tone="danger" autoWidth busy={saving} onClick={() => void confirmRetire()}>
                Xác nhận ngừng sử dụng
              </Button>
            </div>
          }
        >
          <div className={styles.stack} style={{ gap: 6 }}>
            {formError && <Notice tone="error" title="Không thể ngừng sử dụng chặng">{formError}</Notice>}
            <p style={{ margin: 0 }}>
              <strong>
                {portDisplayName(retireTarget.originPortId, retireTarget.originPortCode)} ({retireTarget.originPortCode}) → {portDisplayName(retireTarget.destinationPortId, retireTarget.destinationPortCode)} ({retireTarget.destinationPortCode})
              </strong>
            </p>
            <p className={styles.metaText} style={{ margin: 0 }}>
              Phiên bản {retireTarget.version} · {formatScopeLabel(retireTarget)}
            </p>
            <p className={styles.metaText} style={{ margin: 0 }}>
              Hiệu lực: {formatLocalDateVi(retireTarget.effectiveFrom)} – {formatLocalDateVi(retireTarget.effectiveTo)}
            </p>
          </div>
        </Modal>
      )}

      {openCreate && (
        <Modal
          title="Thêm chặng di chuyển"
          description="Khai báo tuyến một chiều từ cảng đi đến cảng đến. Mọi trường hiệu lực và xác nhận đều bắt buộc."
          onClose={() => { if (!saving) setOpenCreate(false) }}
          busy={saving}
          dirty={Boolean(
            originPortId
            || destinationPortId
            || scopeShipId
            || travelMinutes.trim()
            || bufferMinutes.trim()
            || optionalReserveMinutes.trim()
            || distanceNm.trim()
            || effectiveFrom.trim()
            || effectiveTo.trim()
            || sourceRef.trim()
            || confirmedBy.trim()
            || confirmedAtLocal.trim(),
          )}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={saving} onClick={() => setOpenCreate(false)}>Hủy</Button>
              <Button type="submit" form="cc-route-leg-form" tone="primary" autoWidth busy={saving}>
                {targetStatus === 'DRAFT' ? 'Lưu bản nháp' : 'Lưu & xác nhận tuyến'}
              </Button>
            </div>
          }
        >
          <form id="cc-route-leg-form" className={styles.formStack} onSubmit={handleCreate} noValidate>
            {formError && (
              <Notice tone={postTimeoutNotice ? 'warning' : 'error'} title={postTimeoutNotice ? 'Chưa xác nhận được kết quả lưu' : 'Không thể lưu chặng'}>
                <div>{formError}</div>
                {postTimeoutNotice && (
                  <div style={{ marginTop: 8 }}>
                    <Button
                      type="button"
                      tone="secondary"
                      size="compact"
                      autoWidth
                      onClick={() => {
                        setOpenCreate(false)
                        setReloadTick(t => t + 1)
                      }}
                    >
                      Đóng và tải lại danh sách để đối chiếu
                    </Button>
                  </div>
                )}
              </Notice>
            )}
            <div className={styles.formGrid}>
              <Field
                htmlFor="rl-status"
                label="Trạng thái lưu *"
                hint={
                  targetStatus === 'DRAFT'
                    ? 'Bản nháp chỉ dùng lưu tham khảo (không thể kích hoạt trực tiếp về sau); muốn áp dụng cho khung chuyến cần tạo phiên bản ở trạng thái Đã xác nhận.'
                    : 'Chặng Đã xác nhận sẽ sẵn sàng áp dụng cho khung chuyến và kiểm tra khả thi lịch trình.'
                }
              >
                <select
                  id="rl-status"
                  value={targetStatus}
                  onChange={e => setTargetStatus(e.target.value as 'CONFIRMED' | 'DRAFT')}
                  disabled={saving}
                >
                  <option value="CONFIRMED">Đã xác nhận</option>
                  <option value="DRAFT">Bản nháp (chỉ tham khảo)</option>
                </select>
              </Field>
              {ships.length > 0 && (
                <Field htmlFor="rl-scope-ship" label="Phạm vi áp dụng tàu (tùy chọn)">
                  <select
                    id="rl-scope-ship"
                    value={scopeShipId}
                    onChange={e => setScopeShipId(e.target.value)}
                    disabled={saving}
                  >
                    <option value="">Dùng chung toàn đội tàu</option>
                    {ships.map(s => (
                      <option key={s.id} value={s.id}>{s.name} ({s.code})</option>
                    ))}
                  </select>
                </Field>
              )}
            </div>
            <div className={styles.formGrid}>
              <Field htmlFor="rl-origin" label="Cảng đi *" error={fieldErrors.originPortId}>
                <select
                  id="rl-origin"
                  value={originPortId}
                  onChange={e => {
                    setOriginPortId(e.target.value)
                    clearFieldError('originPortId')
                    clearFieldError('destinationPortId')
                  }}
                  disabled={saving}
                >
                  <option value="">-- Chọn cảng đi --</option>
                  {activePorts.map(p => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}
                </select>
              </Field>
              <Field htmlFor="rl-dest" label="Cảng đến *" error={fieldErrors.destinationPortId}>
                <select
                  id="rl-dest"
                  value={destinationPortId}
                  onChange={e => {
                    setDestinationPortId(e.target.value)
                    clearFieldError('destinationPortId')
                  }}
                  disabled={saving}
                >
                  <option value="">-- Chọn cảng đến --</option>
                  {activePorts.map(p => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}
                </select>
              </Field>
            </div>
            <div className={styles.formGrid}>
              <Field
                htmlFor="rl-dist"
                label="Khoảng cách hải trình (hải lý)"
                hint="Số dương tối đa 999.999,99 hải lý, tối đa 2 chữ số thập phân; bỏ trống nếu chưa có dữ liệu"
                error={fieldErrors.distanceNm}
              >
                <input
                  id="rl-dist"
                  type="text"
                  inputMode="decimal"
                  placeholder="VD: 12.5"
                  value={distanceNm}
                  onChange={e => { setDistanceNm(e.target.value); clearFieldError('distanceNm') }}
                  disabled={saving}
                />
              </Field>
              <Field
                htmlFor="rl-travel"
                label="Thời gian di chuyển đã xác nhận (phút) *"
                hint="Số nguyên từ 1 đến 525.600 phút"
                error={fieldErrors.travelMinutes}
              >
                <input
                  id="rl-travel"
                  type="text"
                  inputMode="numeric"
                  placeholder="VD: 72"
                  value={travelMinutes}
                  onChange={e => { setTravelMinutes(e.target.value); clearFieldError('travelMinutes') }}
                  disabled={saving}
                />
              </Field>
            </div>
            <div className={styles.formGrid}>
              <Field htmlFor="rl-buffer-class" label="Loại dự phòng *">
                <select
                  id="rl-buffer-class"
                  value={bufferClassification}
                  onChange={e => setBufferClassification(e.target.value as RouteLegBufferClassification)}
                  disabled={saving}
                >
                  <option value="OPTIONAL">Bổ sung</option>
                  <option value="MANDATORY">Bắt buộc</option>
                </select>
              </Field>
              <Field
                htmlFor="rl-buffer"
                label="Thời gian dự phòng lập kế hoạch (phút) *"
                hint="Số nguyên từ 0 đến 100.000 phút"
                error={fieldErrors.bufferMinutes}
              >
                <input
                  id="rl-buffer"
                  type="text"
                  inputMode="numeric"
                  placeholder="VD: 20 hoặc 0"
                  value={bufferMinutes}
                  onChange={e => { setBufferMinutes(e.target.value); clearFieldError('bufferMinutes') }}
                  disabled={saving}
                />
              </Field>
              <Field
                htmlFor="rl-opt-reserve"
                label="Dự phòng bổ sung (phút)"
                hint="Tùy chọn, số nguyên 0 – 100.000 phút"
                error={fieldErrors.optionalReserveMinutes}
              >
                <input
                  id="rl-opt-reserve"
                  type="text"
                  inputMode="numeric"
                  placeholder="Để trống nếu không có"
                  value={optionalReserveMinutes}
                  onChange={e => { setOptionalReserveMinutes(e.target.value); clearFieldError('optionalReserveMinutes') }}
                  disabled={saving}
                />
              </Field>
            </div>

            {previewMinMinutes !== null && previewExtraMinutes !== null && (
              <div className={styles.readinessCard} data-testid="route-leg-create-preview">
                <strong>Xem trước thời gian chặng</strong>
                <div className={styles.metaText} style={{ marginTop: 4 }}>
                  Hướng: {originPortId ? portDisplayName(originPortId, originPortId) : 'Chưa chọn'} → {destinationPortId ? portDisplayName(destinationPortId, destinationPortId) : 'Chưa chọn'}
                </div>
                <div className={styles.metaText} style={{ marginTop: 4 }}>
                  Thời gian tối thiểu: <strong>{previewMinMinutes} phút</strong> ({formatDurationVi(previewMinMinutes)}) · Dự phòng bổ sung: <strong>{previewExtraMinutes} phút</strong>
                </div>
              </div>
            )}

            <div className={styles.formGrid}>
              <Field htmlFor="rl-from" label="Hiệu lực từ ngày *" error={fieldErrors.effectiveFrom}>
                <CleanCoreDateInput
                  id="rl-from"
                  emitSentinels
                  value={effectiveFrom}
                  onChangeIso={next => {
                    setEffectiveFrom(next)
                    clearFieldError('effectiveFrom')
                    clearFieldError('effectiveTo')
                  }}
                  disabled={saving}
                />
              </Field>
              <Field htmlFor="rl-to" label="Hiệu lực đến ngày *" error={fieldErrors.effectiveTo}>
                <CleanCoreDateInput
                  id="rl-to"
                  emitSentinels
                  value={effectiveTo}
                  onChangeIso={next => {
                    setEffectiveTo(next)
                    clearFieldError('effectiveTo')
                  }}
                  disabled={saving}
                />
              </Field>
            </div>
            <div className={styles.formGrid}>
              <Field htmlFor="rl-source" label="Tài liệu / nguồn xác nhận *" error={fieldErrors.sourceRef}>
                <input
                  id="rl-source"
                  type="text"
                  maxLength={500}
                  placeholder="VD: Hải đồ số 04/2026"
                  value={sourceRef}
                  onChange={e => { setSourceRef(e.target.value); clearFieldError('sourceRef') }}
                  disabled={saving}
                />
              </Field>
              <Field htmlFor="rl-by" label="Đơn vị xác nhận bên ngoài *" error={fieldErrors.confirmedBy}>
                <input
                  id="rl-by"
                  type="text"
                  maxLength={200}
                  placeholder="VD: Cảng vụ Hàng hải"
                  value={confirmedBy}
                  onChange={e => { setConfirmedBy(e.target.value); clearFieldError('confirmedBy') }}
                  disabled={saving}
                />
              </Field>
              <Field htmlFor="rl-confirmed-at" label="Xác nhận lúc (giờ Việt Nam) *" hint="Nhập thời điểm xác nhận thực tế" error={fieldErrors.confirmedAtLocal}>
                <div className={styles.stack} style={{ gap: 6 }}>
                  <CleanCoreDateTimeInput
                    id="rl-confirmed-at"
                    emitSentinels
                    value={confirmedAtLocal}
                    onChangeLocal={next => {
                      setConfirmedAtLocal(next)
                      clearFieldError('confirmedAtLocal')
                    }}
                    disabled={saving}
                  />
                  <div>
                    <Button
                      type="button"
                      tone="text"
                      size="compact"
                      autoWidth
                      disabled={saving}
                      onClick={() => {
                        setConfirmedAtLocal(nowDateTimeLocalIct())
                        clearFieldError('confirmedAtLocal')
                      }}
                    >
                      Lấy giờ hiện tại (ICT)
                    </Button>
                  </div>
                </div>
              </Field>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
