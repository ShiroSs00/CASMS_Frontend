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
  listRouteLegs,
  retireRouteLeg,
  type RouteLegView,
} from './planning-api'
import styles from './PlanningWorkspace.module.css'

export type PlanningPortOption = {
  id: string
  code: string
  name: string
  countryCode: string
}

export function RouteLegsPage({
  canManage,
  loadPorts,
}: {
  canManage: boolean
  loadPorts: (signal?: AbortSignal) => Promise<readonly PlanningPortOption[]>
}) {
  const [reloadTick, setReloadTick] = useState(0)
  const [legs, setLegs] = useState<readonly RouteLegView[]>([])
  const [ports, setPorts] = useState<readonly PlanningPortOption[]>([])
  const [settledTick, setSettledTick] = useState(-1)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const [openCreate, setOpenCreate] = useState(false)
  const [originPortId, setOriginPortId] = useState('')
  const [destinationPortId, setDestinationPortId] = useState('')
  const [travelMinutes, setTravelMinutes] = useState('120')
  const [bufferMinutes, setBufferMinutes] = useState('30')
  const [distanceNm, setDistanceNm] = useState('')
  const [effectiveFrom, setEffectiveFrom] = useState('')
  const [effectiveTo, setEffectiveTo] = useState('')
  const [sourceRef, setSourceRef] = useState('')
  const [confirmedBy, setConfirmedBy] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const loading = settledTick !== reloadTick

  useEffect(() => {
    const controller = new AbortController()
    Promise.all([
      listRouteLegs({ signal: controller.signal }),
      loadPorts(controller.signal).catch(() => [] as readonly PlanningPortOption[]),
    ])
      .then(([legList, portList]) => {
        if (!controller.signal.aborted) {
          setLegs(legList)
          setPorts(portList)
          setError(null)
          setSettledTick(reloadTick)
        }
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách chặng di chuyển.')
        setSettledTick(reloadTick)
      })
    return () => controller.abort()
  }, [reloadTick, loadPorts])

  async function handleCreate(e: FormEvent) {
    e.preventDefault()
    if (saving) return
    const travel = Number(travelMinutes)
    const buffer = Number(bufferMinutes)
    if (!originPortId || !destinationPortId || originPortId === destinationPortId) {
      setFormError('Vui lòng chọn cảng đi và cảng đến khác nhau.')
      return
    }
    if (!Number.isInteger(travel) || travel <= 0 || !Number.isInteger(buffer) || buffer < 0) {
      setFormError('Thời gian di chuyển xác nhận phải lớn hơn 0 và thời gian dự phòng không âm.')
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
        distanceNauticalMiles: distanceNm.trim() ? Number(distanceNm) : null,
        effectiveFrom: effectiveFrom || null,
        effectiveTo: effectiveTo || null,
        sourceReference: sourceRef || null,
        confirmedByExternal: confirmedBy || null,
      })
      setFeedback(`Đã đăng ký chặng có hướng ${created.originPortCode} → ${created.destinationPortCode} (${created.requiredSailingMinutes} phút).`)
      setOpenCreate(false)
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
      setFeedback(`Đã ngừng áp dụng chặng ${leg.originPortCode} → ${leg.destinationPortCode} (phiên bản ${leg.version}).`)
      setReloadTick(t => t + 1)
    } catch (err) {
      setError(err instanceof CleanCoreApiError ? err.message : 'Không thể ngừng áp dụng chặng di chuyển.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={styles.stack}>
      <PageHeader
        title="Chặng di chuyển đã xác nhận"
        description="Quản lý các chặng hải trình một chiều (A → B) với thời gian di chuyển đã xác nhận, thời gian dự phòng và nguồn xác nhận. Không tự suy diễn chiều ngược lại."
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
                setTravelMinutes('120')
                setBufferMinutes('30')
                setDistanceNm('')
                setEffectiveFrom('')
                setEffectiveTo('')
                setSourceRef('')
                setConfirmedBy('')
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
        {loading && legs.length === 0 ? (
          <Loading label="Đang tải chặng di chuyển…" />
        ) : legs.length === 0 ? (
          <Empty title="Chưa có chặng di chuyển nào được xác nhận">
            <p style={{ margin: '8px 0 0' }}>
              Cần khai báo ít nhất một chặng di chuyển có hướng giữa các cảng để lập khung chuyến và kiểm tra khả thi hải trình.
            </p>
          </Empty>
        ) : (
          <DataTable
            label="Danh sách chặng di chuyển"
            headers={['Chặng (có hướng)', 'Phiên bản', 'Di chuyển', 'Dự phòng', 'Tổng tối thiểu', 'Hiệu lực', 'Nguồn xác nhận', 'Trạng thái', '']}
            numericColumns={[1, 2, 3, 4]}
          >
            {legs.map(leg => (
              <tr key={leg.id}>
                <td className={styles.nowrap}>
                  <strong>{leg.originPortCode} → {leg.destinationPortCode}</strong>
                </td>
                <td className={styles.numericCell}>v{leg.version}</td>
                <td className={styles.numericCell}>{leg.confirmedTravelMinutes} phút</td>
                <td className={styles.numericCell}>{leg.planningBufferMinutes} phút</td>
                <td className={styles.numericCell}><strong>{leg.requiredSailingMinutes} phút</strong></td>
                <td className={styles.nowrap}>
                  {leg.effectiveFrom || leg.effectiveTo ? `${leg.effectiveFrom ?? '—'} → ${leg.effectiveTo ?? '—'}` : 'Không giới hạn'}
                </td>
                <td>{leg.sourceReference ?? leg.confirmedByExternal ?? '—'}</td>
                <td className={styles.nowrap}>
                  <Badge
                    label={leg.status === 'ACTIVE' ? 'Đang áp dụng' : 'Ngừng áp dụng'}
                    tone={leg.status === 'ACTIVE' ? 'success' : 'neutral'}
                  />
                </td>
                <td>
                  {canManage && leg.status === 'ACTIVE' && (
                    <Button type="button" tone="secondary" size="compact" autoWidth disabled={saving} onClick={() => void handleRetire(leg)}>
                      Ngừng áp dụng
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </DataTable>
        )}
      </Panel>

      {openCreate && (
        <Modal
          title="Thêm chặng di chuyển có hướng"
          onClose={() => { if (!saving) setOpenCreate(false) }}
          busy={saving}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={saving} onClick={() => setOpenCreate(false)}>Hủy</Button>
              <Button type="submit" form="cc-route-leg-form" tone="primary" autoWidth busy={saving}>Lưu chặng</Button>
            </div>
          }
        >
          <form id="cc-route-leg-form" className={styles.formStack} onSubmit={handleCreate} noValidate>
            {formError && <Notice tone="error" title="Không thể lưu chặng">{formError}</Notice>}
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
              <Field htmlFor="rl-travel" label="Thời gian di chuyển xác nhận (phút) *">
                <input id="rl-travel" type="number" min={1} value={travelMinutes} onChange={e => setTravelMinutes(e.target.value)} disabled={saving} />
              </Field>
              <Field htmlFor="rl-buffer" label="Thời gian dự phòng lập kế hoạch (phút) *">
                <input id="rl-buffer" type="number" min={0} value={bufferMinutes} onChange={e => setBufferMinutes(e.target.value)} disabled={saving} />
              </Field>
              <Field htmlFor="rl-dist" label="Quãng đường (hải lý, tùy chọn)">
                <input id="rl-dist" type="number" step="0.1" value={distanceNm} onChange={e => setDistanceNm(e.target.value)} disabled={saving} />
              </Field>
            </div>
            <div className={styles.formGrid}>
              <Field htmlFor="rl-from" label="Hiệu lực từ ngày">
                <input id="rl-from" type="date" value={effectiveFrom} onChange={e => setEffectiveFrom(e.target.value)} disabled={saving} />
              </Field>
              <Field htmlFor="rl-to" label="Hiệu lực đến ngày">
                <input id="rl-to" type="date" value={effectiveTo} onChange={e => setEffectiveTo(e.target.value)} disabled={saving} />
              </Field>
            </div>
            <div className={styles.formGrid}>
              <Field htmlFor="rl-source" label="Tài liệu / nguồn xác nhận">
                <input id="rl-source" type="text" value={sourceRef} onChange={e => setSourceRef(e.target.value)} disabled={saving} />
              </Field>
              <Field htmlFor="rl-by" label="Đơn vị xác nhận">
                <input id="rl-by" type="text" value={confirmedBy} onChange={e => setConfirmedBy(e.target.value)} disabled={saving} />
              </Field>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
