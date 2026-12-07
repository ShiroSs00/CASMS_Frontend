import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useSessionAccess } from '@/shared/auth'
import { AdminShell } from '@/shared/ui/admin-shell'
import { Badge, Button, DataTable, Empty, Field, Loading, Modal, Notice, PageHeader, Panel } from '@/shared/ui'
import { formatIsoDate, formatSupplierV3Error } from '../model/supplier-v3'
import {
  workforceRequirementApi,
  type WorkforceRequirement,
  type WorkforceRequirementInput,
} from '../api/workforce-requirement-api'
import styles from '../components/SupplierOperations.module.css'

const statusMeta: Record<string, { label: string; tone: 'success' | 'warning' | 'neutral' | 'error' }> = {
  APPROVED: { label: 'Đã phê duyệt', tone: 'success' },
  DRAFT: { label: 'Bản nháp', tone: 'warning' },
  ESTIMATE: { label: 'Ước tính', tone: 'neutral' },
  RETIRED: { label: 'Ngừng áp dụng', tone: 'error' },
}

function parseRoleCounts(raw: string): Record<string, number> | null {
  const result: Record<string, number> = {}
  const entries = raw.split(',').map(s => s.trim()).filter(Boolean)
  if (entries.length === 0) return null
  for (const entry of entries) {
    const [role, countStr] = entry.split(':').map(s => s.trim())
    const count = Number(countStr)
    if (!role || !Number.isSafeInteger(count) || count <= 0) return null
    result[role.toUpperCase()] = count
  }
  return result
}

function formatRoleCounts(map: Record<string, number>): string {
  return Object.entries(map).map(([k, v]) => `${k}:${v}`).join(', ')
}

export function WorkforceRequirementsPage() {
  const access = useSessionAccess()
  const isOps = access.roles.includes('OPERATIONS_MANAGER')

  const [rows, setRows] = useState<WorkforceRequirement[]>([])
  const [statusFilter, setStatusFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busyKey, setBusyKey] = useState('')
  const [actionError, setActionError] = useState<string | null>(null)
  const [actionSuccess, setActionSuccess] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const [editor, setEditor] = useState<WorkforceRequirement | 'new' | null>(null)
  const lock = useRef(false)

  const [form, setForm] = useState({
    requirementCode: '',
    shipTypeId: '',
    shipId: '',
    trafficScope: 'DOMESTIC',
    maxServicePassengers: '100',
    minCrew: '1',
    minHousekeeping: '1',
    minimumRoleCounts: 'CAPTAIN:1',
    effectiveFrom: '',
    effectiveTo: '',
    evidence: '',
  })

  const reload = useCallback(() => {
    setLoading(true)
    setError(null)
    setTick(t => t + 1)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void workforceRequirementApi
      .list(statusFilter ? { status: statusFilter } : undefined, controller.signal)
      .then(data => {
        if (controller.signal.aborted) return
        setRows(data)
        setError(null)
        setLoading(false)
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setError(formatSupplierV3Error(err, 'Không thể tải danh sách định biên nhân lực tàu.'))
        setLoading(false)
      })
    return () => controller.abort()
  }, [statusFilter, tick])

  function openNew() {
    setActionError(null)
    setActionSuccess(null)
    setForm({
      requirementCode: '',
      shipTypeId: '',
      shipId: '',
      trafficScope: 'DOMESTIC',
      maxServicePassengers: '100',
      minCrew: '1',
      minHousekeeping: '1',
      minimumRoleCounts: 'CAPTAIN:1',
      effectiveFrom: '',
      effectiveTo: '',
      evidence: '',
    })
    setEditor('new')
  }

  function openEdit(item: WorkforceRequirement) {
    setActionError(null)
    setActionSuccess(null)
    setForm({
      requirementCode: item.requirementCode,
      shipTypeId: item.shipTypeId ?? '',
      shipId: item.shipId ?? '',
      trafficScope: item.trafficScope,
      maxServicePassengers: String(item.maxServicePassengers),
      minCrew: String(item.minCrew),
      minHousekeeping: String(item.minHousekeeping),
      minimumRoleCounts: formatRoleCounts(item.minimumRoleCounts),
      effectiveFrom: item.effectiveFrom,
      effectiveTo: item.effectiveTo ?? '',
      evidence: item.evidence,
    })
    setEditor(item)
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!isOps || lock.current) return
    const parsedRoles = parseRoleCounts(form.minimumRoleCounts)
    if (!parsedRoles) {
      setActionError('Định biên chức danh cần theo dạng CHUC_DANH:SO_LUONG (ví dụ CAPTAIN:1, DECK_HAND:3).')
      return
    }
    if (!form.requirementCode.trim() || !form.effectiveFrom || !form.evidence.trim()) {
      setActionError('Nhập mã định biên, ngày hiệu lực và căn cứ phê duyệt.')
      return
    }
    const body: WorkforceRequirementInput = {
      requirementCode: form.requirementCode.trim(),
      shipTypeId: form.shipTypeId.trim() || null,
      shipId: form.shipId.trim() || null,
      trafficScope: form.trafficScope,
      maxServicePassengers: Number(form.maxServicePassengers),
      minCrew: Number(form.minCrew),
      minHousekeeping: Number(form.minHousekeeping),
      minimumRoleCounts: parsedRoles,
      effectiveFrom: form.effectiveFrom,
      effectiveTo: form.effectiveTo || null,
      evidence: form.evidence.trim(),
      ...(editor && editor !== 'new' ? { expectedRevision: editor.revision } : {}),
    }
    lock.current = true
    setBusyKey('save')
    setActionError(null)
    try {
      if (editor === 'new') {
        await workforceRequirementApi.create(body)
        setActionSuccess('Đã tạo định biên nhân lực nháp.')
      } else if (editor) {
        await workforceRequirementApi.update(editor.requirementId, body)
        setActionSuccess('Đã cập nhật định biên nhân lực.')
      }
      setEditor(null)
      reload()
    } catch (err) {
      setActionError(formatSupplierV3Error(err, 'Không thể lưu định biên nhân lực.'))
    } finally {
      lock.current = false
      setBusyKey('')
    }
  }

  async function runAction(item: WorkforceRequirement, action: 'approve' | 'retire') {
    if (!isOps || lock.current) return
    lock.current = true
    setBusyKey(`${action}:${item.requirementId}`)
    setActionError(null)
    setActionSuccess(null)
    try {
      if (action === 'approve') {
        await workforceRequirementApi.approve(item.requirementId, item.revision)
        setActionSuccess(`Đã phê duyệt định biên ${item.requirementCode}.`)
      } else {
        await workforceRequirementApi.retire(item.requirementId)
        setActionSuccess(`Đã ngừng áp dụng định biên ${item.requirementCode}.`)
      }
      reload()
    } catch (err) {
      setActionError(formatSupplierV3Error(err, 'Không thể cập nhật trạng thái định biên.'))
    } finally {
      lock.current = false
      setBusyKey('')
    }
  }

  return (
    <AdminShell>
      <div className={styles.page}>
        <PageHeader
          title="Định biên nhân lực tàu"
          actions={
            isOps ? (
              <Button size="compact" autoWidth onClick={openNew}>
                Tạo định biên
              </Button>
            ) : undefined
          }
        />

        <Panel title="Danh mục định biên áp dụng cho tàu và loại tàu">
          <div className={styles.stack}>
            <div className={styles.rowBetween}>
              <Field htmlFor="wr-status" label="Trạng thái">
                <select id="wr-status" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
                  <option value="">Tất cả</option>
                  <option value="DRAFT">Bản nháp</option>
                  <option value="APPROVED">Đã phê duyệt</option>
                  <option value="ESTIMATE">Ước tính</option>
                  <option value="RETIRED">Ngừng áp dụng</option>
                </select>
              </Field>
              <Button tone="text" size="compact" autoWidth onClick={reload}>Tải lại</Button>
            </div>

            {actionSuccess && <Notice title="Đã cập nhật" tone="success">{actionSuccess}</Notice>}
            {actionError && <Notice title="Chưa hoàn tất thao tác" tone="error">{actionError}</Notice>}

            {loading ? (
              <Loading label="Đang tải danh sách định biên…" />
            ) : error ? (
              <Notice title="Chưa tải được định biên nhân lực" tone="error">
                <p>{error}</p>
                <Button tone="secondary" size="compact" autoWidth onClick={reload}>Thử lại</Button>
              </Notice>
            ) : rows.length === 0 ? (
              <Empty title="Chưa có định biên nhân lực phù hợp bộ lọc" />
            ) : (
              <DataTable
                label="Danh sách định biên nhân lực"
                headers={['Mã định biên', 'Phạm vi & Hành khách', 'Tối thiểu thuyền viên / Buồng phòng', 'Hiệu lực', 'Trạng thái', 'Thao tác']}
                numericColumns={[2]}
              >
                {rows.map(item => {
                  const meta = statusMeta[item.status] ?? { label: item.status, tone: 'neutral' as const }
                  const editable = isOps && (item.status === 'DRAFT' || item.status === 'ESTIMATE')
                  return (
                    <tr key={item.requirementId}>
                      <th scope="row">
                        <div>{item.requirementCode}</div>
                        <div className={styles.muted}>Phiên bản {item.revision}</div>
                      </th>
                      <td>
                        <div>{item.trafficScope} · Tối đa {item.maxServicePassengers} khách</div>
                        <div className={styles.muted}>{item.shipId ? `Tàu: ${item.shipId}` : item.shipTypeId ? `Loại tàu: ${item.shipTypeId}` : 'Chung'}</div>
                      </td>
                      <td>
                        <div>{item.minCrew} thuyền viên · {item.minHousekeeping} buồng phòng</div>
                        <div className={styles.muted}>{formatRoleCounts(item.minimumRoleCounts)}</div>
                      </td>
                      <td>{formatIsoDate(item.effectiveFrom)} – {item.effectiveTo ? formatIsoDate(item.effectiveTo) : 'Không giới hạn'}</td>
                      <td><Badge label={meta.label} tone={meta.tone} /></td>
                      <td>
                        <div className={styles.actions}>
                          {editable && (
                            <>
                              <Button tone="text" size="compact" autoWidth onClick={() => openEdit(item)}>Sửa</Button>
                              <Button
                                tone="secondary"
                                size="compact"
                                autoWidth
                                busy={busyKey === `approve:${item.requirementId}`}
                                onClick={() => void runAction(item, 'approve')}
                              >
                                Phê duyệt
                              </Button>
                            </>
                          )}
                          {isOps && item.status === 'APPROVED' && (
                            <Button
                              tone="text"
                              size="compact"
                              autoWidth
                              busy={busyKey === `retire:${item.requirementId}`}
                              onClick={() => void runAction(item, 'retire')}
                            >
                              Ngừng áp dụng
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </DataTable>
            )}
          </div>
        </Panel>
      </div>

      {editor && (
        <Modal
          wide
          title={editor === 'new' ? 'Tạo định biên nhân lực' : `Chỉnh sửa định biên ${editor.requirementCode}`}
          busy={busyKey === 'save'}
          onClose={() => setEditor(null)}
          footer={
            <>
              <Button tone="secondary" onClick={() => setEditor(null)}>Hủy</Button>
              <Button type="submit" form="workforce-req-form" busy={busyKey === 'save'}>Lưu định biên</Button>
            </>
          }
        >
          <form id="workforce-req-form" className={styles.formGrid} onSubmit={e => void save(e)}>
            <Field htmlFor="wr-code" label="Mã định biên *">
              <input id="wr-code" required value={form.requirementCode} onChange={e => setForm(f => ({ ...f, requirementCode: e.target.value }))} />
            </Field>
            <Field htmlFor="wr-scope" label="Phạm vi tuyến *">
              <select id="wr-scope" value={form.trafficScope} onChange={e => setForm(f => ({ ...f, trafficScope: e.target.value }))}>
                <option value="DOMESTIC">Nội địa</option>
                <option value="INTERNATIONAL">Quốc tế</option>
                <option value="ALL">Tất cả</option>
              </select>
            </Field>
            <Field htmlFor="wr-ship" label="Mã tàu (tùy chọn)">
              <input id="wr-ship" value={form.shipId} onChange={e => setForm(f => ({ ...f, shipId: e.target.value }))} />
            </Field>
            <Field htmlFor="wr-shiptype" label="Mã loại tàu (tùy chọn)">
              <input id="wr-shiptype" value={form.shipTypeId} onChange={e => setForm(f => ({ ...f, shipTypeId: e.target.value }))} />
            </Field>
            <Field htmlFor="wr-pax" label="Hành khách phục vụ tối đa *">
              <input id="wr-pax" type="number" min={1} required value={form.maxServicePassengers} onChange={e => setForm(f => ({ ...f, maxServicePassengers: e.target.value }))} />
            </Field>
            <Field htmlFor="wr-crew" label="Thuyền viên tối thiểu *">
              <input id="wr-crew" type="number" min={1} required value={form.minCrew} onChange={e => setForm(f => ({ ...f, minCrew: e.target.value }))} />
            </Field>
            <Field htmlFor="wr-hk" label="Buồng phòng tối thiểu *">
              <input id="wr-hk" type="number" min={1} required value={form.minHousekeeping} onChange={e => setForm(f => ({ ...f, minHousekeeping: e.target.value }))} />
            </Field>
            <Field htmlFor="wr-roles" label="Chức danh tối thiểu *" hint="Ví dụ: CAPTAIN:1, DECK_HAND:3">
              <input id="wr-roles" required value={form.minimumRoleCounts} onChange={e => setForm(f => ({ ...f, minimumRoleCounts: e.target.value }))} />
            </Field>
            <Field htmlFor="wr-from" label="Hiệu lực từ *">
              <input id="wr-from" type="date" required value={form.effectiveFrom} onChange={e => setForm(f => ({ ...f, effectiveFrom: e.target.value }))} />
            </Field>
            <Field htmlFor="wr-to" label="Hiệu lực đến">
              <input id="wr-to" type="date" value={form.effectiveTo} onChange={e => setForm(f => ({ ...f, effectiveTo: e.target.value }))} />
            </Field>
            <Field htmlFor="wr-evidence" label="Căn cứ định biên *">
              <textarea id="wr-evidence" rows={3} required value={form.evidence} onChange={e => setForm(f => ({ ...f, evidence: e.target.value }))} />
            </Field>
          </form>
        </Modal>
      )}
    </AdminShell>
  )
}
