import { useEffect, useState, type FormEvent } from 'react'
import {
  Badge,
  Button,
  DataTable,
  Empty,
  Field,
  Loading,
  Modal,
  Notice,
  PageHeader,
  Panel,
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  createRouteLeg,
  isRouteLegEffectiveOnDate,
  listRouteLegs,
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

function formatYmdVi(ymd: string | null | undefined): string {
  if (!ymd) return '—'
  const parts = ymd.split('-')
  if (parts.length !== 3) return ymd
  return `${parts[2]}/${parts[1]}/${parts[0]}`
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
  return Number(trimmed)
}

export function RouteLegsPage({
  canManage,
  loadPorts,
}: {
  canManage: boolean
  loadPorts: (signal?: AbortSignal) => Promise<readonly PlanningPortOption[]>
}) {
  const [reloadTick, setReloadTick] = useState(0)
  const [statusFilter, setStatusFilter] = useState<'' | 'CONFIRMED' | 'DRAFT' | 'RETIRED'>('')
  const [legs, setLegs] = useState<readonly RouteLegView[]>([])
  const [ports, setPorts] = useState<readonly PlanningPortOption[]>([])
  const [settledKey, setSettledKey] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const [openCreate, setOpenCreate] = useState(false)
  const [originPortId, setOriginPortId] = useState('')
  const [destinationPortId, setDestinationPortId] = useState('')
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

  const requestKey = `${reloadTick}|${statusFilter}`
  const loading = settledKey !== requestKey
  const todayIct = todayYmdIct()

  useEffect(() => {
    const controller = new AbortController()
    Promise.all([
      listRouteLegs({
        status: statusFilter || undefined,
        signal: controller.signal,
      }),
      loadPorts(controller.signal).catch(() => [] as readonly PlanningPortOption[]),
    ])
      .then(([legList, portList]) => {
        if (!controller.signal.aborted) {
          setLegs(legList)
          setPorts(portList)
          setError(null)
          setSettledKey(requestKey)
        }
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách chặng di chuyển.')
        setSettledKey(requestKey)
      })
    return () => controller.abort()
  }, [requestKey, statusFilter, loadPorts])

  function invalidateDraftPreview() {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('casms:draft-preview-invalidate', { detail: { source: 'route-legs' } }))
    }
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault()
    if (saving) return

    if (!originPortId || !destinationPortId || originPortId === destinationPortId) {
      setFormError('Vui lòng chọn cảng đi và cảng đến khác nhau.')
      return
    }

    const travel = parseStrictNonNegativeInt(travelMinutes)
    if (travel === null || Number.isNaN(travel) || travel < 1 || travel > 525600) {
      setFormError('Thời gian xác nhận phải là số nguyên từ 1 đến 525.600 phút.')
      return
    }

    const buffer = parseStrictNonNegativeInt(bufferMinutes)
    if (buffer === null || Number.isNaN(buffer) || buffer < 0 || buffer > 100000) {
      setFormError('Thời gian dự phòng phải là số nguyên từ 0 đến 100.000 phút (không để trống).')
      return
    }

    const optReserve = parseStrictNonNegativeInt(optionalReserveMinutes)
    if (optionalReserveMinutes.trim() !== '' && (optReserve === null || Number.isNaN(optReserve) || optReserve < 0 || optReserve > 100000)) {
      setFormError('Dự phòng bổ sung phải là số nguyên từ 0 đến 100.000 phút.')
      return
    }

    let parsedDistance: number | null = null
    if (distanceNm.trim() !== '') {
      const numDist = Number(distanceNm.trim().replace(',', '.'))
      if (!Number.isFinite(numDist) || numDist <= 0 || numDist > 999999.99) {
        setFormError('Khoảng cách hải trình (NM) phải lớn hơn 0 và không vượt quá 999.999,99 NM.')
        return
      }
      parsedDistance = Math.round(numDist * 100) / 100
    }

    // R1.1-01: Mandatory for BOTH DRAFT and CONFIRMED
    if (!effectiveFrom.trim() || !effectiveTo.trim()) {
      setFormError('Vui lòng nhập đầy đủ ngày bắt đầu và ngày kết thúc hiệu lực.')
      return
    }
    if (effectiveTo < effectiveFrom) {
      setFormError('Ngày kết thúc hiệu lực không được trước ngày bắt đầu hiệu lực.')
      return
    }
    if (!sourceRef.trim()) {
      setFormError('Vui lòng nhập tài liệu hoặc nguồn xác nhận của chặng.')
      return
    }
    if (!confirmedBy.trim()) {
      setFormError('Vui lòng nhập đơn vị xác nhận bên ngoài.')
      return
    }
    const confirmedAtIso = toIctOffsetTimestamp(confirmedAtLocal)
    if (!confirmedAtIso) {
      setFormError('Vui lòng nhập thời điểm xác nhận thực tế (không được để trống).')
      return
    }

    setSaving(true)
    setFormError(null)
    try {
      const created = await createRouteLeg({
        originPortId,
        destinationPortId,
        confirmedTravelMinutes: travel,
        planningBufferMinutes: buffer,
        bufferClassification,
        optionalReserveMinutes: optReserve,
        distanceNauticalMiles: parsedDistance,
        effectiveFrom: effectiveFrom.trim(),
        effectiveTo: effectiveTo.trim(),
        status: targetStatus,
        sourceReference: sourceRef.trim(),
        confirmedByExternal: confirmedBy.trim(),
        confirmedAt: confirmedAtIso,
      })
      const statusLabel = ROUTE_LEG_STATUS_LABELS[created.status] ?? created.status
      setFeedback(`Đã lưu chặng ${created.originPortCode} → ${created.destinationPortCode} (${statusLabel}, v${created.version}).`)
      setOpenCreate(false)
      invalidateDraftPreview()
      setReloadTick(t => t + 1)
    } catch (err) {
      setFormError(err instanceof CleanCoreApiError ? err.message : 'Không thể tạo chặng di chuyển.')
    } finally {
      setSaving(false)
    }
  }

  async function handleRetire(leg: RouteLegView) {
    if (saving) return
    setSaving(true)
    try {
      await retireRouteLeg({ id: leg.id })
      setFeedback(`Đã ngừng sử dụng chặng ${leg.originPortCode} → ${leg.destinationPortCode} (phiên bản ${leg.version}).`)
      invalidateDraftPreview()
      setReloadTick(t => t + 1)
    } catch (err) {
      setError(err instanceof CleanCoreApiError ? err.message : 'Không thể ngừng sử dụng chặng di chuyển.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={styles.stack}>
      <PageHeader
        title="Chặng di chuyển"
        description="Quản lý các chặng hải trình một chiều giữa các cảng gồm khoảng cách (NM), thời gian xác nhận, dự phòng và thời hạn hiệu lực."
        actions={
          canManage ? (
            <Button
              type="button"
              tone="primary"
              autoWidth
              disabled={ports.length < 2}
              onClick={() => {
                setOriginPortId(ports[0]?.id ?? '')
                setDestinationPortId(ports[1]?.id ?? '')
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
                setFormError(null)
                setOpenCreate(true)
              }}
            >
              Thêm chặng di chuyển
            </Button>
          ) : undefined
        }
      />

      {feedback && <Notice tone="success" title="Đã cập nhật">{feedback}</Notice>}
      {error && <Notice tone="error" title="Không thể tải dữ liệu">{error}</Notice>}

      <Panel title={`Danh sách chặng di chuyển (${legs.length})`}>
        <div className={styles.actionRow} style={{ marginBottom: 12 }}>
          <Field htmlFor="rl-status-filter" label="Lọc theo trạng thái">
            <select
              id="rl-status-filter"
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value as '' | 'CONFIRMED' | 'DRAFT' | 'RETIRED')}
            >
              <option value="">Tất cả trạng thái</option>
              <option value="CONFIRMED">Đã xác nhận</option>
              <option value="DRAFT">Bản nháp</option>
              <option value="RETIRED">Đã ngừng sử dụng</option>
            </select>
          </Field>
        </div>

        {loading && legs.length === 0 ? (
          <Loading label="Đang tải chặng di chuyển…" />
        ) : legs.length === 0 ? (
          <Empty title="Chưa có chặng di chuyển phù hợp">
            <p style={{ margin: '8px 0 0' }}>
              Cần khai báo chặng di chuyển đã xác nhận cùng khoảng cách hải trình (NM) để lập lịch trình.
            </p>
          </Empty>
        ) : (
          <DataTable
            label="Danh sách chặng di chuyển"
            headers={[
              'Cảng đi → Cảng đến',
              'Khoảng cách',
              'Di chuyển & dự phòng',
              'Hiệu lực',
              'Trạng thái',
              'Thao tác',
            ]}
            numericColumns={[1]}
          >
            {legs.map(leg => {
              const effectiveToday = isRouteLegEffectiveOnDate(leg, todayIct)
              const statusLabel = ROUTE_LEG_STATUS_LABELS[leg.status] ?? leg.status
              return (
                <tr key={leg.id}>
                  <td>
                    <div>
                      <strong>{leg.originPortCode} → {leg.destinationPortCode}</strong>{' '}
                      <span className={styles.metaText}>v{leg.version}</span>
                    </div>
                    {(leg.sourceReference || leg.confirmedByExternal) && (
                      <div className={styles.metaText}>
                        {leg.sourceReference ?? leg.confirmedByExternal}
                      </div>
                    )}
                  </td>
                  <td className={styles.numericCell}>
                    {leg.distanceNauticalMiles !== null ? (
                      <strong>{leg.distanceNauticalMiles} NM</strong>
                    ) : (
                      <span style={{ color: 'var(--warn, #995700)' }}>
                        Chưa xác minh
                      </span>
                    )}
                  </td>
                  <td>
                    <div>
                      Thời gian xác nhận: <strong>{leg.confirmedTravelMinutes} phút</strong>
                    </div>
                    <div className={styles.metaText}>
                      Dự phòng: {leg.planningBufferMinutes} phút ({leg.bufferClassification === 'MANDATORY' ? 'Bắt buộc' : 'Bổ sung'})
                      {leg.optionalReserveMinutes !== null ? ` · Dự phòng bổ sung: ${leg.optionalReserveMinutes} phút` : ''}
                    </div>
                  </td>
                  <td>
                    <div>
                      {leg.effectiveFrom || leg.effectiveTo
                        ? `${formatYmdVi(leg.effectiveFrom)} → ${formatYmdVi(leg.effectiveTo)}`
                        : '—'}
                    </div>
                    {leg.status === 'CONFIRMED' && !effectiveToday && (
                      <div style={{ fontSize: '0.78rem', color: 'var(--warn, #995700)' }}>
                        Ngoài hạn hiệu lực
                      </div>
                    )}
                  </td>
                  <td className={styles.nowrap}>
                    <Badge label={statusLabel} tone={routeLegStatusTone(leg.status)} />
                  </td>
                  <td className={styles.nowrap}>
                    {canManage && leg.status !== 'RETIRED' ? (
                      <Button
                        type="button"
                        tone="secondary"
                        size="compact"
                        autoWidth
                        disabled={saving}
                        onClick={() => void handleRetire(leg)}
                      >
                        Ngừng sử dụng
                      </Button>
                    ) : (
                      <span className={styles.metaText}>—</span>
                    )}
                  </td>
                </tr>
              )
            })}
          </DataTable>
        )}
      </Panel>

      {openCreate && (
        <Modal
          title="Thêm chặng di chuyển"
          description="Khai báo tuyến một chiều từ cảng đi đến cảng đến. Mọi trường hiệu lực và xác nhận đều bắt buộc."
          onClose={() => { if (!saving) setOpenCreate(false) }}
          busy={saving}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={saving} onClick={() => setOpenCreate(false)}>Hủy</Button>
              <Button type="submit" form="cc-route-leg-form" tone="primary" autoWidth busy={saving}>
                {targetStatus === 'DRAFT' ? 'Lưu bản nháp' : 'Lưu & xác nhận tuyến'}
              </Button>
            </div>
          }
        >
          <form id="cc-route-leg-form" className={styles.formStack} onSubmit={handleCreate} noValidate>
            {formError && <Notice tone="error" title="Không thể lưu chặng">{formError}</Notice>}
            <Field htmlFor="rl-status" label="Trạng thái lưu *">
              <select
                id="rl-status"
                value={targetStatus}
                onChange={e => setTargetStatus(e.target.value as 'CONFIRMED' | 'DRAFT')}
                disabled={saving}
              >
                <option value="CONFIRMED">Đã xác nhận</option>
                <option value="DRAFT">Bản nháp</option>
              </select>
            </Field>
            <div className={styles.formGrid}>
              <Field htmlFor="rl-origin" label="Cảng đi *">
                <select id="rl-origin" value={originPortId} onChange={e => setOriginPortId(e.target.value)} disabled={saving}>
                  {ports.map(p => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}
                </select>
              </Field>
              <Field htmlFor="rl-dest" label="Cảng đến *">
                <select id="rl-dest" value={destinationPortId} onChange={e => setDestinationPortId(e.target.value)} disabled={saving}>
                  {ports.map(p => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}
                </select>
              </Field>
            </div>
            <div className={styles.formGrid}>
              <Field htmlFor="rl-dist" label="Khoảng cách hải trình (NM)" hint="Số dương tối đa 999.999,99 NM; bỏ trống nếu chưa xác minh">
                <input id="rl-dist" type="number" step="0.01" min="0.01" max="999999.99" placeholder="VD: 60" value={distanceNm} onChange={e => setDistanceNm(e.target.value)} disabled={saving} />
              </Field>
              <Field htmlFor="rl-travel" label="Thời gian xác nhận (phút) *" hint="Số nguyên 1 – 525.600 phút">
                <input id="rl-travel" type="number" min={1} max={525600} step={1} placeholder="VD: 220" value={travelMinutes} onChange={e => setTravelMinutes(e.target.value)} disabled={saving} />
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
              <Field htmlFor="rl-buffer" label="Thời gian dự phòng (phút) *" hint="Số nguyên 0 – 100.000 phút (0 là hợp lệ)">
                <input id="rl-buffer" type="number" min={0} max={100000} step={1} placeholder="VD: 30 hoặc 0" value={bufferMinutes} onChange={e => setBufferMinutes(e.target.value)} disabled={saving} />
              </Field>
              <Field htmlFor="rl-opt-reserve" label="Dự phòng bổ sung (phút)" hint="Tùy chọn, số nguyên 0 – 100.000 phút">
                <input id="rl-opt-reserve" type="number" min={0} max={100000} step={1} placeholder="Để trống nếu không có" value={optionalReserveMinutes} onChange={e => setOptionalReserveMinutes(e.target.value)} disabled={saving} />
              </Field>
            </div>
            <div className={styles.formGrid}>
              <Field htmlFor="rl-from" label="Hiệu lực từ ngày *">
                <input id="rl-from" type="date" value={effectiveFrom} onChange={e => setEffectiveFrom(e.target.value)} disabled={saving} />
              </Field>
              <Field htmlFor="rl-to" label="Hiệu lực đến ngày *">
                <input id="rl-to" type="date" value={effectiveTo} onChange={e => setEffectiveTo(e.target.value)} disabled={saving} />
              </Field>
            </div>
            <div className={styles.formGrid}>
              <Field htmlFor="rl-source" label="Tài liệu / nguồn xác nhận *">
                <input id="rl-source" type="text" placeholder="VD: Hải đồ số 04/2026" value={sourceRef} onChange={e => setSourceRef(e.target.value)} disabled={saving} />
              </Field>
              <Field htmlFor="rl-by" label="Đơn vị xác nhận bên ngoài *">
                <input id="rl-by" type="text" placeholder="VD: Cảng vụ Hàng hải" value={confirmedBy} onChange={e => setConfirmedBy(e.target.value)} disabled={saving} />
              </Field>
              <Field htmlFor="rl-confirmed-at" label="Thời điểm xác nhận thực tế (ICT) *" hint="Nhập thời điểm xác nhận thực tế từ đơn vị xác nhận">
                <input id="rl-confirmed-at" type="datetime-local" value={confirmedAtLocal} onChange={e => setConfirmedAtLocal(e.target.value)} disabled={saving} />
              </Field>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
