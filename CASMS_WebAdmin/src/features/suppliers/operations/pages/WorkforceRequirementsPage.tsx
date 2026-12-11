import { resolveRequirementLifecycle } from '@/shared/lib/workforce-roles'
import { WorkforceRequirementEvidence } from '../components/WorkforceRequirementEvidence'
import { useSupplierReferenceOptions } from '../model/useSupplierReferenceOptions'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useSessionAccess } from '@/shared/auth'
import { Badge, Button, DataTable, Empty, Field, Loading, Modal, Notice, PageHeader, Panel } from '@/shared/ui'
import { AdminShell } from '@/shared/ui/admin-shell'
import { supplierV3Api, type ReferenceOption, type ShipReference } from '../api/supplier-v3-api'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import {
  workforceRequirementApi,
  workforceRequirementBlockerLabel,
  type WorkforceRequirement,
  type WorkforceRequirementInput,
} from '../api/workforce-requirement-api'
import { formatIsoDate, formatSupplierV3Error } from '../model/supplier-v3'
import {
  entriesToRoleCounts,
  roleCountsToEntries,
  type RoleCountEntry,
} from '../model/role-counts'
import { RoleCountsEditor } from '../components/RoleCountsEditor'
import styles from '../components/SupplierOperations.module.css'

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
  const [search, setSearch] = useState('')
  const [targetFilter, setTargetFilter] = useState('')
  const [scopeFilter, setScopeFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [catalogWarning, setCatalogWarning] = useState<string | null>(null)
  const [shipsFailed, setShipsFailed] = useState(false)
  const [shipTypesFailed, setShipTypesFailed] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [saveErrorCode, setSaveErrorCode] = useState('')
  const [actionSuccess, setActionSuccess] = useState<string | null>(null)
  const [busyKey, setBusyKey] = useState('')
  const [saveUnknown, setSaveUnknown] = useState(false)
  const saveRecovery = useRef<{ code: string; minRevision: number; apply: boolean } | null>(null)
  const [tick, setTick] = useState(0)
  const lock = useRef(false)

  const [detailTarget, setDetailTarget] = useState<WorkforceRequirement | null>(null)
  const [editor, setEditor] = useState<'new' | WorkforceRequirement | null>(null)
  const [approveTarget, setApproveTarget] = useState<WorkforceRequirement | null>(null)
  const [approveLoading, setApproveLoading] = useState(false)
  const [approveVerified, setApproveVerified] = useState(false)
  const [approveError, setApproveError] = useState<string | null>(null)
  const [approveUnknown, setApproveUnknown] = useState(false)
  const approveRequestIdRef = useRef(0)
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
      workforceRequirementApi.list(undefined, controller.signal),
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
      const recovery = saveRecovery.current
      if (recovery && reqRes.value.some(row => row.requirementCode === recovery.code && row.revision >= recovery.minRevision && (!recovery.apply || ['ACTIVE','APPROVED'].includes(row.status)))) {
        saveRecovery.current = null
        setSaveUnknown(false)
      }
      const failedCatalogs: string[] = []
      if (shipRes.status === 'fulfilled') {
        setShips(shipRes.value)
        setShipsFailed(false)
      } else {
        setShipsFailed(true)
        failedCatalogs.push('tàu')
      }
      if (typeRes.status === 'fulfilled') {
        setShipTypes(typeRes.value)
        setShipTypesFailed(false)
      } else {
        setShipTypesFailed(true)
        failedCatalogs.push('loại tàu')
      }
      setCatalogWarning(
        failedCatalogs.length > 0
          ? `Chưa tải được danh mục tham chiếu (${failedCatalogs.join(', ')}). Tải lại trước khi tạo hoặc đổi tàu/loại tàu áp dụng.`
          : null,
      )
      setError(null)
      setLoading(false)
    })
    return () => controller.abort()
  }, [tick])

  const shipNameById = useMemo(() => new Map(ships.map(s => [s.id, `${s.name} (${s.code})`])), [ships])
  const shipTypeNameById = useMemo(() => new Map(shipTypes.map(t => [t.id, t.label])), [shipTypes])

  const visibleRows = rows.filter(item => {
    const lifecycle = resolveRequirementLifecycle(item).kind
    const text = [item.requirementCode, item.evidence, shipNameById.get(item.shipId ?? ''), shipTypeNameById.get(item.shipTypeId ?? '')].join(' ').toLocaleLowerCase('vi')
    return (!search.trim() || text.includes(search.trim().toLocaleLowerCase('vi')))
      && (!targetFilter || item.shipId === targetFilter || item.shipTypeId === targetFilter)
      && (!scopeFilter || item.trafficScope === scopeFilter)
      && (!statusFilter || lifecycle === statusFilter || statusFilter === 'APPROVED' && lifecycle === 'ACTIVE')
  })

  async function viewVersion(id: string) {
    try { setDetailTarget(await workforceRequirementApi.detail(id)) }
    catch (cause) { setActionError(formatSupplierV3Error(cause, 'Chưa tải được phiên bản định biên.')) }
  }

  function openNew() {
    setActionError(null)
    setSaveErrorCode('')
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
    setSaveErrorCode('')
    setActionSuccess(null)
    setForm({
      requirementCode: ['ACTIVE','APPROVED'].includes(item.status) ? '' : item.requirementCode,
      shipTypeId: item.shipTypeId ?? '',
      shipId: item.shipId ?? '',
      trafficScope: item.trafficScope,
      maxServicePassengers: String(item.maxServicePassengers),
      minCrew: String(item.minCrew),
      minHousekeeping: String(item.minHousekeeping),
      effectiveFrom: ['ACTIVE','APPROVED'].includes(item.status) ? item.effectiveTo ?? '' : item.effectiveFrom,
      effectiveTo: ['ACTIVE','APPROVED'].includes(item.status) ? '' : item.effectiveTo ?? '',
      evidence: item.evidence,
    })
    setRoleEntries(roleCountsToEntries(item.minimumRoleCounts))
    setCredentialRows(credentialMapToRows(item.credentialRequirements))
    setEditor(item)
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!isOps || lock.current || saveUnknown) return
    const intent = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('data-intent') === 'SAVE_AND_APPLY' ? 'SAVE_AND_APPLY' : 'SAVE_DRAFT'
    const supported=[...(references.data?.crewPositions??[]),...(references.data?.housekeepingPositions??[])]
    if (!references.data || roleEntries.some(row=>!supported.includes(row.positionCode))) { setActionError('Chọn chức danh được máy chủ hỗ trợ. Các giá trị cũ được giữ để đối chiếu.'); return }
    const parsedRoles = entriesToRoleCounts(roleEntries)
    if (!parsedRoles) {
      setActionError('Định biên chức danh tối thiểu phải có ít nhất một chức danh với số lượng nguyên dương.')
      return
    }
    const payload: WorkforceRequirementInput = {
      requirementCode: form.requirementCode.trim(),
      intent,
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
    setSaveErrorCode('')
    setActionError(null)
    setActionSuccess(null)
    try {
      const saved = editor === 'new'
        ? await workforceRequirementApi.create(payload)
        : editor && ['ACTIVE','APPROVED'].includes(editor.status)
          ? await workforceRequirementApi.successor(editor.requirementId, { ...payload, expectedRevision: editor.revision })
          : editor ? await workforceRequirementApi.update(editor.requirementId, { ...payload, expectedRevision: editor.revision }) : null
      if (!saved) return
      const fresh = await workforceRequirementApi.detail(saved.requirementId)
      if (fresh.revision < saved.revision || intent === 'SAVE_AND_APPLY' && fresh.status !== 'ACTIVE') {
        throw new Error('Chưa xác minh được kết quả lưu và áp dụng. Tải lại danh sách để đối chiếu.')
      }
      setActionSuccess(intent === 'SAVE_AND_APPLY' ? 'Đã lưu và xác nhận áp dụng định biên theo thời gian hiệu lực.' : 'Đã lưu bản nháp định biên.')
      setEditor(null)
      reload()
    } catch (err) {
      if (mutationOutcomeUnknown(err)) {
        saveRecovery.current = { code: payload.requirementCode, minRevision: editor && editor !== 'new' && !['ACTIVE','APPROVED'].includes(editor.status) ? editor.revision + 1 : 1, apply: intent === 'SAVE_AND_APPLY' }
        setSaveUnknown(true)
      }
      const code = err && typeof err === 'object' && 'code' in err && typeof err.code === 'string' ? err.code : ''
      setSaveErrorCode(code)
      setActionError(code.startsWith('WORKFORCE_') ? workforceRequirementBlockerLabel(code) : formatSupplierV3Error(err, 'Không thể lưu định biên nhân lực tàu.'))
    } finally {
      lock.current = false
      setBusyKey('')
    }
  }

  async function loadApproveDetail(item: WorkforceRequirement) {
    const requestId = ++approveRequestIdRef.current
    setApproveError(null)
    setApproveUnknown(false)
    setApproveVerified(false)
    setApproveTarget(item)
    setApproveLoading(true)
    try {
      const fresh = await workforceRequirementApi.detail(item.requirementId)
      if (approveRequestIdRef.current !== requestId) return
      if (fresh.requirementId !== item.requirementId) {
        setApproveError('Dữ liệu chi tiết định biên không khớp bản ghi đang chọn. Vui lòng thử lại.')
        return
      }
      setApproveTarget(fresh)
      setApproveVerified(true)
    } catch (err) {
      if (approveRequestIdRef.current !== requestId) return
      setApproveVerified(false)
      setApproveError(formatSupplierV3Error(err, 'Không tải được chi tiết mới nhất của định biên trước khi phê duyệt.'))
    } finally {
      if (approveRequestIdRef.current === requestId) {
        setApproveLoading(false)
      }
    }
  }

  function closeApproveModal() {
    approveRequestIdRef.current += 1
    setApproveTarget(null)
    setApproveVerified(false)
    setApproveLoading(false)
    setApproveError(null)
    setApproveUnknown(false)
  }

  function openApprove(item: WorkforceRequirement) {
    if (!isOps || !item.canApprove) return
    setActionError(null)
    setActionSuccess(null)
    void loadApproveDetail(item)
  }

  async function confirmApprove() {
    if (!isOps || !approveTarget || approveLoading || !approveVerified || !approveTarget.canApprove || approveUnknown || lock.current) return
    const targetId = approveTarget.requirementId
    const targetRevision = approveTarget.revision
    lock.current = true
    setBusyKey(`approve:${targetId}`)
    setApproveError(null)
    setActionError(null)
    setActionSuccess(null)
    try {
      const approved = await workforceRequirementApi.approve(targetId, targetRevision)
      closeApproveModal()
      setActionSuccess(`Đã xác nhận áp dụng định biên ${approved.requirementCode} (phiên bản ${approved.businessVersion ?? 1}).`)
      reload()
    } catch (err) {
      if (mutationOutcomeUnknown(err)) {
        setApproveUnknown(true)
        setApproveVerified(false)
        setApproveError('Kết nối gián đoạn trước khi máy chủ xác nhận phê duyệt. Hãy tải lại chi tiết để đối chiếu trước khi thử lại.')
      } else {
        setApproveVerified(false)
        setApproveError(formatSupplierV3Error(err, 'Không thể phê duyệt định biên nhân lực.'))
        reload()
      }
    } finally {
      lock.current = false
      setBusyKey('')
    }
  }

  async function runAction(item: WorkforceRequirement, action: 'retire') {
    if (!isOps || lock.current) return
    lock.current = true
    setBusyKey(`${action}:${item.requirementId}`)
    setActionError(null)
    setActionSuccess(null)
    try {
      await workforceRequirementApi.retire(item.requirementId)
      setActionSuccess(`Đã ngừng áp dụng định biên ${item.requirementCode}.`)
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
              <Button size="compact" autoWidth onClick={openNew} disabled={shipsFailed || shipTypesFailed}>
                Tạo định biên
              </Button>
            ) : undefined
          }
        />

        <Panel title="Danh mục định biên áp dụng cho tàu và loại tàu">
          <div className={styles.stack}>
            <div className={styles.rowBetween}>
              <Field htmlFor="wr-search" label="Tìm định biên"><input id="wr-search" type="search" value={search} onChange={e => setSearch(e.target.value)} /></Field>
              <Field htmlFor="wr-target-filter" label="Tàu hoặc loại tàu"><select id="wr-target-filter" value={targetFilter} onChange={e => setTargetFilter(e.target.value)}><option value="">Tất cả</option>{ships.map(ship => <option key={ship.id} value={ship.id}>{ship.name}</option>)}{shipTypes.map(type => <option key={type.id} value={type.id}>{type.label}</option>)}</select></Field>
              <Field htmlFor="wr-scope-filter" label="Phạm vi vận hành"><select id="wr-scope-filter" value={scopeFilter} onChange={e => setScopeFilter(e.target.value)}><option value="">Tất cả</option><option value="DOMESTIC">Nội địa</option><option value="INTERNATIONAL">Quốc tế</option><option value="ALL">Tất cả tuyến</option></select></Field>
              <Field htmlFor="wr-status" label="Trạng thái">
                <select
                  id="wr-status"
                  value={statusFilter}
                  onChange={e => {
                    setStatusFilter(e.target.value)
                  }}
                >
                  <option value="">Tất cả</option>
                  <option value="DRAFT">Bản nháp</option>
                  <option value="SCHEDULED">Chờ áp dụng</option>
                  <option value="APPROVED">Đang áp dụng</option>
                  <option value="EXPIRED">Hết hiệu lực</option>
                  <option value="ESTIMATE">Định biên tham khảo</option>
                  <option value="RETIRED">Ngừng áp dụng</option>
                </select>
              </Field>
              <Button tone="text" size="compact" autoWidth onClick={reload}>Tải lại</Button>
            </div>

            {actionSuccess && <Notice title="Đã cập nhật" tone="success">{actionSuccess}</Notice>}
            {actionError && <Notice title="Chưa hoàn tất thao tác" tone="error">{actionError}</Notice>}
            {catalogWarning && (
              <Notice title="Thiếu danh mục tham chiếu" tone="warning">
                <p>{catalogWarning}</p>
                <div className={styles.actionRow} style={{ marginTop: 'var(--space-2)' }}>
                  <Button tone="secondary" size="compact" autoWidth onClick={reload}>
                    Tải lại danh mục
                  </Button>
                </div>
              </Notice>
            )}

            {loading ? (
              <Loading label="Đang tải danh sách định biên…" />
            ) : error ? (
              <Notice title="Chưa tải được định biên nhân lực" tone="error">
                <p>{error}</p>
                <Button tone="secondary" size="compact" autoWidth onClick={reload}>Thử lại</Button>
              </Notice>
            ) : visibleRows.length === 0 ? (
              <Empty title="Chưa có định biên nhân lực phù hợp bộ lọc" />
            ) : (
              <DataTable
                label="Danh sách định biên nhân lực"
                headers={['Mã định biên', 'Phạm vi áp dụng', 'Định biên & Chứng chỉ', 'Hiệu lực', 'Trạng thái', 'Thao tác']}
              >
                {visibleRows.map(item => {
                  const meta = resolveRequirementLifecycle(item)
                  const canEditRow = isOps && item.canEdit
                  const canApproveRow = isOps && item.canApprove
                  const credCount = Object.keys(item.credentialRequirements ?? {}).length
                  const targetLabel = item.shipId
                    ? `Tàu: ${shipNameById.get(item.shipId) ?? (shipsFailed ? 'Chưa tải được tên tàu' : 'Không tìm thấy tàu trong danh mục')}`
                    : item.shipTypeId
                      ? `Loại tàu: ${shipTypeNameById.get(item.shipTypeId) ?? (shipTypesFailed ? 'Chưa tải được tên loại tàu' : 'Không tìm thấy loại tàu trong danh mục')}`
                      : 'Chưa gắn tàu hoặc loại tàu'
                  return (
                    <tr key={item.requirementId}>
                      <th scope="row">
                        <div>{item.requirementCode}</div>
                        <div className={styles.muted}>Phiên bản {item.businessVersion ?? 1}</div>
                      </th>
                      <td>
                        <div>{trafficScopeLabels[item.trafficScope] ?? item.trafficScope} · Tối đa {item.maxServicePassengers} khách</div>
                        <div className={styles.muted}>{targetLabel}</div>
                      </td>
                      <td>
                        <div>{item.minCrew} thuyền viên · {item.minHousekeeping} buồng phòng</div>
                        <Button tone="text" size="compact" autoWidth onClick={() => setDetailTarget(item)}>Xem chức danh và chứng chỉ</Button>
                        {credCount > 0 && (
                          <div className={styles.muted}>Điều kiện chứng chỉ: {credCount} mục</div>
                        )}
                      </td>
                      <td>{formatIsoDate(item.effectiveFrom)} – {item.effectiveTo ? formatIsoDate(item.effectiveTo) : 'Không giới hạn'}</td>
                      <td className={styles.requirementStatusCell}>
                        <Badge label={meta.badgeLabel} tone={meta.badgeTone} />
                        {item.blockers.length > 0 && (
                          <div className={styles.muted} style={{ marginTop: 'var(--space-1)' }}>
                            <strong>Cần hoàn thiện ({item.blockers.length}):</strong>{' '}
                            {workforceRequirementBlockerLabel(item.blockers[0])}
                            {item.blockers.length > 1 && (
                              <details style={{ marginTop: 'var(--space-1)' }}>
                                <summary>Xem thêm {item.blockers.length - 1} điều kiện</summary>
                                <ul style={{ margin: 'var(--space-1) 0 0', paddingLeft: 'var(--space-4)' }}>
                                  {item.blockers.slice(1).map(code => (
                                    <li key={code}>{workforceRequirementBlockerLabel(code)}</li>
                                  ))}
                                </ul>
                              </details>
                            )}
                          </div>
                        )}
                      </td>
                      <td>
                        <div className={styles.actions}>
                          {canEditRow && (
                            <Button tone="text" size="compact" autoWidth onClick={() => openEdit(item)}>Sửa</Button>
                          )}
                          {canApproveRow && (
                            <Button
                              tone="secondary"
                              size="compact"
                              autoWidth
                              busy={busyKey === `approve:${item.requirementId}`}
                              onClick={() => void openApprove(item)}
                            >
                              Xác nhận áp dụng
                            </Button>
                          )}
                          {isOps && ['ACTIVE','APPROVED'].includes(item.status) && <Button tone="text" size="compact" autoWidth onClick={() => openEdit(item)}>Tạo phiên bản mới</Button>}
                          {isOps && ['ACTIVE','APPROVED'].includes(item.status) && (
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

      {detailTarget && (() => {
        const detailLifecycle = resolveRequirementLifecycle(detailTarget)
        return (
          <Modal wide title={`Định biên ${detailTarget.requirementCode}`} onClose={() => setDetailTarget(null)} protectChanges={false} footer={<Button tone="secondary" onClick={() => setDetailTarget(null)}>Đóng</Button>}>
            <div className={styles.requirementStatusHead}>
              <span>Phiên bản {detailTarget.businessVersion ?? 1} · {trafficScopeLabels[detailTarget.trafficScope] ?? detailTarget.trafficScope} · Tối đa {detailTarget.maxServicePassengers} khách</span>
              <Badge label={detailLifecycle.badgeLabel} tone={detailLifecycle.badgeTone} />
            </div>
            <section aria-label="Lịch sử phiên bản">
              <h4>Lịch sử phiên bản</h4>
              {detailTarget.predecessorId && <Button tone="text" onClick={() => void viewVersion(detailTarget.predecessorId!)}>Xem phiên bản trước</Button>}
              {rows.filter(row => row.predecessorId === detailTarget.requirementId).map(row => <Button key={row.requirementId} tone="text" onClick={() => void viewVersion(row.requirementId)}>Xem phiên bản {row.businessVersion ?? 1} · {row.requirementCode}</Button>)}
              {!detailTarget.predecessorId && !rows.some(row => row.predecessorId === detailTarget.requirementId) && <p>Chưa có phiên bản liên kết.</p>}
            </section>
            {detailLifecycle.validityTitle && (
              <Notice title={detailLifecycle.validityTitle} tone="warning">
                {detailLifecycle.validityMessage && <p>{detailLifecycle.validityMessage}</p>}
              </Notice>
            )}
            <p>{detailTarget.minCrew} thuyền viên · {detailTarget.minHousekeeping} buồng phòng</p>
            <p>Hiệu lực: {formatIsoDate(detailTarget.effectiveFrom)} – {detailTarget.effectiveTo ? formatIsoDate(detailTarget.effectiveTo) : 'Không giới hạn'}</p>
            <WorkforceRequirementEvidence roles={detailTarget.minimumRoleCounts} credentials={detailTarget.credentialRequirements ?? {}} />
            <p>Căn cứ: {detailTarget.evidence || 'Chưa khai báo'}</p>
          </Modal>
        )
      })()}
      {editor && (
        <Modal
          wide
          title={editor === 'new' ? 'Tạo định biên nhân lực' : ['ACTIVE','APPROVED'].includes(editor.status) ? 'Phiên bản định biên mới' : `Chỉnh sửa định biên ${editor.requirementCode}`}
          busy={busyKey === 'save'}
          onClose={() => setEditor(null)}
          footer={
            <>
              <Button tone="secondary" onClick={() => setEditor(null)}>Hủy</Button>
              <Button tone="secondary" type="submit" form="workforce-req-form" data-intent="SAVE_DRAFT" disabled={saveUnknown || busyKey === 'save'}>Lưu bản nháp</Button>
              <Button type="submit" form="workforce-req-form" data-intent="SAVE_AND_APPLY" disabled={saveUnknown} busy={busyKey === 'save'}>Lưu và áp dụng</Button>
            </>
          }
        >
          <form id="workforce-req-form" className={styles.stack} onSubmit={e => void save(e)}>
            {actionError && <Notice title="Chưa lưu được định biên" tone="error">{actionError}</Notice>}
            {saveUnknown && <Notice title="Chưa xác định kết quả lưu" tone="warning">Kết nối bị gián đoạn. Tải lại danh sách và đối chiếu mã định biên trước khi gửi lại.
              <Button tone="secondary" type="button" onClick={() => { setEditor(null); reload() }}>Đối chiếu danh sách</Button>
            </Notice>}
            {editor !== 'new' && ['ACTIVE','APPROVED'].includes(editor.status) && <Notice title="Bảo toàn phiên bản đã áp dụng">Nhập mã phiên bản mới. Thời gian áp dụng không được chồng lấn phiên bản trước; bản cũ và hồ sơ chuyến đã chốt được giữ nguyên.</Notice>}
            <p>Lưu bản nháp để tiếp tục chỉnh sửa. Lưu và áp dụng sẽ kiểm tra đầy đủ điều kiện và ghi nhận người xác nhận.</p>
            <h3>Phạm vi áp dụng</h3>
            <div className={styles.formGrid}>
              <Field error={(saveErrorCode === 'WORKFORCE_REQUIREMENT_DUPLICATE' || saveErrorCode === 'WORKFORCE_REQUIREMENT_REVISION_STALE') ? actionError ?? undefined : undefined} htmlFor="wr-code" label="Mã định biên *">
                <input id="wr-code" required value={form.requirementCode} onChange={e => setForm(f => ({ ...f, requirementCode: e.target.value }))} />
              </Field>
              <Field htmlFor="wr-scope" label="Phạm vi tuyến *">
                <select id="wr-scope" value={form.trafficScope} onChange={e => setForm(f => ({ ...f, trafficScope: e.target.value }))}>
                  <option value="DOMESTIC">Nội địa</option>
                  <option value="INTERNATIONAL">Quốc tế</option>
                  <option value="ALL">Tất cả tuyến</option>
                </select>
              </Field>
              <Field error={(saveErrorCode === 'WORKFORCE_REQUIREMENT_TARGET_REQUIRED' || saveErrorCode === 'WORKFORCE_REQUIREMENT_SHIP_NOT_FOUND') ? actionError ?? undefined : undefined} htmlFor="wr-ship" label="Áp dụng riêng cho tàu (chọn tàu hoặc loại tàu)">
                <select
                  id="wr-ship"
                  value={form.shipId}
                  onChange={e => {
                    const shipId = e.target.value
                    setForm(f => ({ ...f, shipId, shipTypeId: shipId ? '' : f.shipTypeId }))
                  }}
                >
                  <option value="">Không giới hạn tàu cụ thể</option>
                  {ships.map(ship => (
                    <option key={ship.id} value={ship.id}>{ship.name} ({ship.code})</option>
                  ))}
                  {form.shipId && !ships.some(s => s.id === form.shipId) && (
                    <option value={form.shipId}>Tàu đã chọn</option>
                  )}
                </select>
              </Field>
              <Field error={(saveErrorCode === 'WORKFORCE_REQUIREMENT_TARGET_REQUIRED' || saveErrorCode === 'WORKFORCE_REQUIREMENT_SHIP_TYPE_NOT_FOUND') ? actionError ?? undefined : undefined} htmlFor="wr-shiptype" label="Áp dụng theo loại tàu (chọn tàu hoặc loại tàu)">
                <select
                  id="wr-shiptype"
                  value={form.shipTypeId}
                  onChange={e => {
                    const shipTypeId = e.target.value
                    setForm(f => ({ ...f, shipTypeId, shipId: shipTypeId ? '' : f.shipId }))
                  }}
                >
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
            </div>
            <h3>Nhu cầu nhân lực tối thiểu</h3>
            <div className={styles.formGrid}>
              <Field htmlFor="wr-crew" label="Thuyền viên tối thiểu *">
                <input id="wr-crew" type="number" min={1} required value={form.minCrew} onChange={e => setForm(f => ({ ...f, minCrew: e.target.value }))} />
              </Field>
              <Field htmlFor="wr-hk" label="Buồng phòng tối thiểu *">
                <input id="wr-hk" type="number" min={1} required value={form.minHousekeeping} onChange={e => setForm(f => ({ ...f, minHousekeeping: e.target.value }))} />
              </Field>
            </div>

            <RoleCountsEditor
              label="Định biên chức danh tối thiểu *"
              entries={roleEntries}
              onChange={setRoleEntries}
            />

            <h3>Điều kiện vận hành</h3>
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

            <Field error={(saveErrorCode === 'WORKFORCE_REQUIREMENT_EVIDENCE_REQUIRED') ? actionError ?? undefined : undefined} htmlFor="wr-evidence" label="Căn cứ định biên *">
              <textarea id="wr-evidence" rows={3} required value={form.evidence} onChange={e => setForm(f => ({ ...f, evidence: e.target.value }))} />
            </Field>
            <h3>Hiệu lực</h3>
            <div className={styles.formGrid}>
              <Field error={(saveErrorCode === 'WORKFORCE_REQUIREMENT_DATES_INVALID' || saveErrorCode === 'WORKFORCE_REQUIREMENT_SCOPE_OVERLAP') ? actionError ?? undefined : undefined} htmlFor="wr-from" label="Hiệu lực từ *">
                <input id="wr-from" type="date" required value={form.effectiveFrom} onChange={e => setForm(f => ({ ...f, effectiveFrom: e.target.value }))} />
              </Field>
              <Field error={(saveErrorCode === 'WORKFORCE_REQUIREMENT_DATES_INVALID' || saveErrorCode === 'WORKFORCE_REQUIREMENT_SCOPE_OVERLAP') ? actionError ?? undefined : undefined} htmlFor="wr-to" label="Hiệu lực đến">
                <input id="wr-to" type="date" value={form.effectiveTo} onChange={e => setForm(f => ({ ...f, effectiveTo: e.target.value }))} />
              </Field>
            </div>
          </form>
        </Modal>
      )}

      {approveTarget && (
        <Modal
          title={`Xác nhận áp dụng định biên ${approveTarget.requirementCode}?`}
          busy={busyKey === `approve:${approveTarget.requirementId}`}
          onClose={closeApproveModal}
          footer={
            <>
              <Button tone="secondary" disabled={busyKey === `approve:${approveTarget.requirementId}`} onClick={closeApproveModal}>
                Hủy
              </Button>
              {approveUnknown ? (
                <Button
                  tone="secondary"
                  onClick={() => {
                    void loadApproveDetail(approveTarget)
                    reload()
                  }}
                >
                  Tải lại để đối chiếu
                </Button>
              ) : (
                <Button
                  busy={busyKey === `approve:${approveTarget.requirementId}`}
                  disabled={approveLoading || !approveVerified || !approveTarget.canApprove}
                  onClick={() => void confirmApprove()}
                >
                  Xác nhận áp dụng
                </Button>
              )}
            </>
          }
        >
          {approveLoading ? (
            <Loading label="Đang đối chiếu phiên bản và điều kiện phê duyệt từ máy chủ…" />
          ) : (
            <div className={styles.stack}>
              {approveError && (
                <Notice tone="error" title="Không thể phê duyệt định biên">
                  <p>{approveError}</p>
                  {!approveVerified && (
                    <div className={styles.actionRow} style={{ marginTop: 'var(--space-2)' }}>
                      <Button tone="secondary" size="compact" autoWidth onClick={() => void loadApproveDetail(approveTarget)}>
                        Thử lại tải chi tiết
                      </Button>
                    </div>
                  )}
                </Notice>
              )}
              {approveTarget.blockers.length > 0 && (
                <Notice tone="warning" title="Cần hoàn thiện trước khi phê duyệt">
                  <ul style={{ margin: 0, paddingLeft: 'var(--space-4)' }}>
                    {approveTarget.blockers.map(code => (
                      <li key={code}>{workforceRequirementBlockerLabel(code)}</li>
                    ))}
                  </ul>
                </Notice>
              )}
              <dl className={styles.defList}>
                <div className={styles.defItem}>
                  <dt>Đối tượng áp dụng</dt>
                  <dd>
                    {approveTarget.shipId
                      ? `Tàu: ${shipNameById.get(approveTarget.shipId) ?? 'Tàu đã chọn'}`
                      : approveTarget.shipTypeId
                        ? `Loại tàu: ${shipTypeNameById.get(approveTarget.shipTypeId) ?? 'Loại tàu đã chọn'}`
                        : 'Chưa gắn tàu hoặc loại tàu'}
                  </dd>
                </div>
                <div className={styles.defItem}>
                  <dt>Phạm vi &amp; hiệu lực</dt>
                  <dd>
                    {trafficScopeLabels[approveTarget.trafficScope] ?? approveTarget.trafficScope} ·{' '}
                    {formatIsoDate(approveTarget.effectiveFrom)} – {approveTarget.effectiveTo ? formatIsoDate(approveTarget.effectiveTo) : 'Không giới hạn'}
                  </dd>
                </div>
                <div className={styles.defItem}>
                  <dt>Định mức nhân sự</dt>
                  <dd>{approveTarget.minCrew} thuyền viên · {approveTarget.minHousekeeping} buồng phòng · <WorkforceRequirementEvidence roles={approveTarget.minimumRoleCounts} credentials={approveTarget.credentialRequirements ?? {}} /></dd>
                </div>
                <div className={styles.defItem}>
                  <dt>Căn cứ</dt>
                  <dd>{approveTarget.evidence || 'Chưa khai báo'}</dd>
                </div>
              </dl>
            </div>
          )}
        </Modal>
      )}
    </AdminShell>
  )
}
