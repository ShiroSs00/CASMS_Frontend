import { useSupplierReferenceOptions } from '../model/useSupplierReferenceOptions'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useSessionAccess } from '@/shared/auth'
import { Badge, Button, DataTable, Empty, Field, Loading, Modal, Notice, PageHeader, Panel } from '@/shared/ui'
import { AdminShell } from '@/shared/ui/admin-shell'
import { supplierV3Api, type ReferenceOption, type ShipReference } from '../api/supplier-v3-api'
import {
  workforceRequirementApi,
  type WorkforceRequirement,
  type WorkforceRequirementInput,
} from '../api/workforce-requirement-api'
import { formatIsoDate, formatSupplierV3Error } from '../model/supplier-v3'
import {
  entriesToRoleCounts,
  formatRoleCountsSummary,
  roleCountsToEntries,
  type RoleCountEntry,
} from '../model/role-counts'
import { RoleCountsEditor } from '../components/RoleCountsEditor'
import styles from '../components/SupplierOperations.module.css'

const statusMeta: Record<string, { label: string; tone: 'success' | 'warning' | 'neutral' | 'info' }> = {
  DRAFT: { label: 'Bản nháp', tone: 'neutral' },
  APPROVED: { label: 'Đã phê duyệt', tone: 'success' },
  ESTIMATE: { label: 'Ước tính', tone: 'warning' },
  RETIRED: { label: 'Ngừng áp dụng', tone: 'neutral' },
}

const trafficScopeLabels: Record<string, string> = {
  DOMESTIC: 'Nội địa',
  INTERNATIONAL: 'Quốc tế',
  ALL: 'Tất cả tuyến',
}

type CredentialRow = {
  key: string
  value: string
  rawValue?: unknown
  isComplex: boolean
}

function credentialMapToRows(map: Record<string, unknown> | undefined | null): CredentialRow[] {
  return Object.entries(map ?? {}).map(([key, val]) => {
    const isPrimitive = typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean'
    return {
      key,
      value: isPrimitive ? String(val) : JSON.stringify(val),
      rawValue: val,
      isComplex: !isPrimitive,
    }
  })
}

function rowsToCredentialMap(rows: CredentialRow[]): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const row of rows) {
    const k = row.key.trim()
    if (!k) continue
    if (row.isComplex) {
      try {
        out[k] = JSON.parse(row.value)
      } catch {
        out[k] = row.rawValue
      }
    } else if (row.value === 'true') {
      out[k] = true
    } else if (row.value === 'false') {
      out[k] = false
    } else if (row.value.trim() !== '' && /^-?\d+(?:\.\d+)?$/.test(row.value.trim())) {
      out[k] = Number(row.value.trim())
    } else {
      out[k] = row.value
    }
  }
  return out
}

export function WorkforceRequirementsPage() {
  const references=useSupplierReferenceOptions()
  const access = useSessionAccess()
  const isOps = access.roles.includes('OPERATIONS_MANAGER')
  const [rows, setRows] = useState<WorkforceRequirement[]>([])
  const [ships, setShips] = useState<ShipReference[]>([])
  const [shipTypes, setShipTypes] = useState<ReferenceOption[]>([])
  const [statusFilter, setStatusFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [catalogWarning, setCatalogWarning] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [actionSuccess, setActionSuccess] = useState<string | null>(null)
  const [busyKey, setBusyKey] = useState('')
  const [tick, setTick] = useState(0)
  const lock = useRef(false)

  const [editor, setEditor] = useState<'new' | WorkforceRequirement | null>(null)
  const [form, setForm] = useState({
    requirementCode: '',
    shipTypeId: '',
    shipId: '',
    trafficScope: 'DOMESTIC',
    maxServicePassengers: '100',
    minCrew: '5',
    minHousekeeping: '3',
    effectiveFrom: '',
    effectiveTo: '',
    evidence: '',
  })
  const [roleEntries, setRoleEntries] = useState<RoleCountEntry[]>([{ positionCode: 'CAPTAIN', count: '1' }])
  const [credentialRows, setCredentialRows] = useState<CredentialRow[]>([])

  const reload = useCallback(() => {
    setLoading(true)
    setError(null)
    setTick(t => t + 1)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void Promise.allSettled([
      workforceRequirementApi.list(statusFilter ? { status: statusFilter } : undefined, controller.signal),
      supplierV3Api.listShips(controller.signal),
      supplierV3Api.listShipTypeOptions(controller.signal),
    ]).then(([reqRes, shipRes, typeRes]) => {
      if (controller.signal.aborted) return
      if (reqRes.status === 'rejected') {
        setError(formatSupplierV3Error(reqRes.reason, 'Không thể tải danh sách định biên nhân lực tàu.'))
        setLoading(false)
        return
      }
      setRows(reqRes.value)
      const failedCatalogs: string[] = []
      if (shipRes.status === 'fulfilled') setShips(shipRes.value)
      else failedCatalogs.push('tàu')
      if (typeRes.status === 'fulfilled') setShipTypes(typeRes.value)
      else failedCatalogs.push('loại tàu')
      setCatalogWarning(
        failedCatalogs.length > 0
          ? `Chưa tải được danh mục tham chiếu (${failedCatalogs.join(', ')}). Tải lại trước khi chọn tàu/loại tàu.`
          : null,
      )
      setError(null)
      setLoading(false)
    })
    return () => controller.abort()
  }, [statusFilter, tick])

  const shipNameById = useMemo(() => new Map(ships.map(s => [s.id, `${s.name} (${s.code})`])), [ships])
  const shipTypeNameById = useMemo(() => new Map(shipTypes.map(t => [t.id, t.label])), [shipTypes])

  function openNew() {
    setActionError(null)
    setActionSuccess(null)
    setForm({
      requirementCode: '',
      shipTypeId: '',
      shipId: '',
      trafficScope: 'DOMESTIC',
      maxServicePassengers: '',
      minCrew: '',
      minHousekeeping: '',
      effectiveFrom: '',
      effectiveTo: '',
      evidence: '',
    })
    setRoleEntries([{ positionCode: 'CAPTAIN', count: '1' }])
    setCredentialRows([])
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
      effectiveFrom: item.effectiveFrom,
      effectiveTo: item.effectiveTo ?? '',
      evidence: item.evidence,
    })
    setRoleEntries(roleCountsToEntries(item.minimumRoleCounts))
    setCredentialRows(credentialMapToRows(item.credentialRequirements))
    setEditor(item)
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!isOps || lock.current) return
    const supported=[...(references.data?.crewPositions??[]),...(references.data?.housekeepingPositions??[])]
    if (!references.data || roleEntries.some(row=>!supported.includes(row.positionCode))) { setActionError('Chọn chức danh được máy chủ hỗ trợ. Các giá trị cũ được giữ để đối chiếu.'); return }
    const parsedRoles = entriesToRoleCounts(roleEntries)
    if (!parsedRoles) {
      setActionError('Định biên chức danh tối thiểu phải có ít nhất một chức danh với số lượng nguyên dương.')
      return
    }
    const payload: WorkforceRequirementInput = {
      requirementCode: form.requirementCode.trim(),
      shipTypeId: form.shipTypeId || null,
      shipId: form.shipId || null,
      trafficScope: form.trafficScope,
      maxServicePassengers: Number(form.maxServicePassengers),
      minCrew: Number(form.minCrew),
      minHousekeeping: Number(form.minHousekeeping),
      minimumRoleCounts: parsedRoles,
      credentialRequirements: rowsToCredentialMap(credentialRows),
      effectiveFrom: form.effectiveFrom,
      effectiveTo: form.effectiveTo.trim() || null,
      evidence: form.evidence.trim(),
    }
    lock.current = true
    setBusyKey('save')
    setActionError(null)
    setActionSuccess(null)
    try {
      if (editor === 'new') {
        await workforceRequirementApi.create(payload)
        setActionSuccess('Đã tạo định biên nhân lực mới.')
      } else if (editor) {
        await workforceRequirementApi.update(editor.requirementId, {
          ...payload,
          expectedRevision: editor.revision,
        })
        setActionSuccess(`Đã cập nhật định biên ${editor.requirementCode}.`)
      }
      setEditor(null)
      reload()
    } catch (err) {
      setActionError(formatSupplierV3Error(err, 'Không thể lưu định biên nhân lực tàu.'))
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
                <select
                  id="wr-status"
                  value={statusFilter}
                  onChange={e => {
                    setLoading(true)
                    setStatusFilter(e.target.value)
                  }}
                >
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
            {catalogWarning && <Notice title="Thiếu danh mục tham chiếu" tone="warning">{catalogWarning}</Notice>}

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
                headers={['Mã định biên', 'Phạm vi áp dụng', 'Định biên & Chứng chỉ', 'Hiệu lực', 'Trạng thái', 'Thao tác']}
              >
                {rows.map(item => {
                  const meta = statusMeta[item.status] ?? { label: item.status, tone: 'neutral' as const }
                  const editable = isOps && (item.status === 'DRAFT' || item.status === 'ESTIMATE')
                  const credCount = Object.keys(item.credentialRequirements ?? {}).length
                  const targetLabel = item.shipId
                    ? `Tàu: ${shipNameById.get(item.shipId) ?? 'Tàu đã chọn'}`
                    : item.shipTypeId
                      ? `Loại tàu: ${shipTypeNameById.get(item.shipTypeId) ?? 'Loại tàu đã chọn'}`
                      : 'Áp dụng chung'
                  return (
                    <tr key={item.requirementId}>
                      <th scope="row">
                        <div>{item.requirementCode}</div>
                        <div className={styles.muted}>Phiên bản {item.revision}</div>
                      </th>
                      <td>
                        <div>{trafficScopeLabels[item.trafficScope] ?? item.trafficScope} · Tối đa {item.maxServicePassengers} khách</div>
                        <div className={styles.muted}>{targetLabel}</div>
                      </td>
                      <td>
                        <div>{item.minCrew} thuyền viên · {item.minHousekeeping} buồng phòng</div>
                        <div className={styles.muted}>{formatRoleCountsSummary(item.minimumRoleCounts)}</div>
                        {credCount > 0 && (
                          <div className={styles.muted}>Điều kiện chứng chỉ: {credCount} mục</div>
                        )}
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
          <form id="workforce-req-form" className={styles.stack} onSubmit={e => void save(e)}>
            <div className={styles.formGrid}>
              <Field htmlFor="wr-code" label="Mã định biên *">
                <input id="wr-code" required value={form.requirementCode} onChange={e => setForm(f => ({ ...f, requirementCode: e.target.value }))} />
              </Field>
              <Field htmlFor="wr-scope" label="Phạm vi tuyến *">
                <select id="wr-scope" value={form.trafficScope} onChange={e => setForm(f => ({ ...f, trafficScope: e.target.value }))}>
                  <option value="DOMESTIC">Nội địa</option>
                  <option value="INTERNATIONAL">Quốc tế</option>
                  <option value="ALL">Tất cả tuyến</option>
                </select>
              </Field>
              <Field htmlFor="wr-ship" label="Áp dụng riêng cho tàu (tùy chọn)">
                <select id="wr-ship" value={form.shipId} onChange={e => setForm(f => ({ ...f, shipId: e.target.value }))}>
                  <option value="">Không giới hạn tàu cụ thể</option>
                  {ships.map(ship => (
                    <option key={ship.id} value={ship.id}>{ship.name} ({ship.code})</option>
                  ))}
                  {form.shipId && !ships.some(s => s.id === form.shipId) && (
                    <option value={form.shipId}>Tàu đã chọn</option>
                  )}
                </select>
              </Field>
              <Field htmlFor="wr-shiptype" label="Áp dụng theo loại tàu (tùy chọn)">
                <select id="wr-shiptype" value={form.shipTypeId} onChange={e => setForm(f => ({ ...f, shipTypeId: e.target.value }))}>
                  <option value="">Không giới hạn loại tàu</option>
                  {shipTypes.map(type => (
                    <option key={type.id} value={type.id}>{type.label}</option>
                  ))}
                  {form.shipTypeId && !shipTypes.some(t => t.id === form.shipTypeId) && (
                    <option value={form.shipTypeId}>Loại tàu đã chọn</option>
                  )}
                </select>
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
              <Field htmlFor="wr-from" label="Hiệu lực từ *">
                <input id="wr-from" type="date" required value={form.effectiveFrom} onChange={e => setForm(f => ({ ...f, effectiveFrom: e.target.value }))} />
              </Field>
              <Field htmlFor="wr-to" label="Hiệu lực đến">
                <input id="wr-to" type="date" value={form.effectiveTo} onChange={e => setForm(f => ({ ...f, effectiveTo: e.target.value }))} />
              </Field>
            </div>

            <RoleCountsEditor
              label="Định biên chức danh tối thiểu *"
              entries={roleEntries}
              onChange={setRoleEntries}
            />

            <div className={styles.stack}>
              <div className={styles.rowBetween}>
                <strong>Điều kiện chứng chỉ (bảo toàn khi cập nhật)</strong>
                <Button
                  size="compact"
                  tone="secondary"
                  autoWidth
                  onClick={() => setCredentialRows(prev => [...prev, { key: '', value: '', isComplex: false }])}
                >
                  Thêm điều kiện chứng chỉ
                </Button>
              </div>
              {credentialRows.length === 0 ? (
                <p className={styles.muted}>Chưa khai báo điều kiện chứng chỉ bổ sung.</p>
              ) : (
                credentialRows.map((row, idx) => (
                  <div key={idx} className={styles.actions}>
                    <input
                      aria-label={`Mã điều kiện chứng chỉ ${idx + 1}`}
                      placeholder="Khóa điều kiện (VD: captain_license)"
                      value={row.key}
                      onChange={e =>
                        setCredentialRows(prev => prev.map((r, i) => (i === idx ? { ...r, key: e.target.value } : r)))
                      }
                    />
                    <input
                      aria-label={`Giá trị điều kiện chứng chỉ ${idx + 1}`}
                      placeholder="Giá trị / yêu cầu"
                      value={row.value}
                      onChange={e =>
                        setCredentialRows(prev => prev.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r)))
                      }
                    />
                    <Button
                      size="compact"
                      tone="text"
                      autoWidth
                      onClick={() => setCredentialRows(prev => prev.filter((_, i) => i !== idx))}
                    >
                      Xóa
                    </Button>
                  </div>
                ))
              )}
            </div>

            <Field htmlFor="wr-evidence" label="Căn cứ định biên *">
              <textarea id="wr-evidence" rows={3} required value={form.evidence} onChange={e => setForm(f => ({ ...f, evidence: e.target.value }))} />
            </Field>
          </form>
        </Modal>
      )}
    </AdminShell>
  )
}
