import { useEffect } from 'react'
import { useSessionAccess } from '@/shared/auth'
import { companyStaffMutationConfirmed, persistCompanyStaffPending, readCompanyStaffPending, type PendingCompanyStaffMutation } from '../model/workforce-pending'
import { useMemo, useRef, useState } from 'react'
import { ApiError } from '@/shared/api'
import { businessErrorMessage } from '@/shared/api/business-errors'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, DataTable, Empty, Field, Notice } from '@/shared/ui'
import { supplierWorkforceApi } from '../api/supplier-workforce-api'
import {
  formatManagerEditBlocker,
  roleLabel,
  type AssignedCompanyStaff,
  type AssignedManagers,
  type CompanyStaffOption,
  type ManagersOptions,
} from '../model/supplier-workforce'
import styles from './CrmWorkforceWorkspace.module.css'

function AssignedManagersContent({
  cruiseId,
  managerOptions,
  confirmedManagers,
  companyStaffOptions,
  assignedCompanyStaff,
  editable,
  canEditManagers,
  managerEditBlockers = [],
  summaryVerified = true,
  refreshing,
  onMutated,
}: {
  cruiseId: string
  managerOptions: ManagersOptions
  confirmedManagers: AssignedManagers
  companyStaffOptions: CompanyStaffOption[]
  assignedCompanyStaff: AssignedCompanyStaff[]
  editable: boolean
  canEditManagers: boolean | null
  managerEditBlockers?: string[]
  summaryVerified?: boolean
  refreshing: boolean
  onMutated: () => void
}) {
  const [financeId, setFinanceId] = useState(confirmedManagers.financeOfficerId ?? '')
  const [shipId, setShipId] = useState(confirmedManagers.shipManagerId ?? '')
  const [opsId, setOpsId] = useState(confirmedManagers.operationsManagerId ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [savedMsg, setSavedMsg] = useState('')
  const access = useSessionAccess()
  const actorId = access.userId ?? ''
  const [restored] = useState(() => readCompanyStaffPending(actorId, cruiseId))
  const pending = useRef<PendingCompanyStaffMutation | null>(restored.intent)
  const [uncertain, setUncertain] = useState(Boolean(restored.intent || restored.invalid))
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const isCurrent = () => mounted.current
  function remember(intent: PendingCompanyStaffMutation) {
    if (!actorId || !persistCompanyStaffPending(actorId, cruiseId, intent)) {
      setStaffError('Chưa lưu được yêu cầu để khôi phục an toàn. Vui lòng kiểm tra bộ nhớ phiên.'); return false
    }
    pending.current = intent; return true
  }
  function clearPending() {
    if (!isCurrent()) return
    persistCompanyStaffPending(actorId, cruiseId, null); pending.current = null; setUncertain(false)
  }
  async function confirmPending() {
    const intent = pending.current
    if (!intent || intent.actorId !== actorId || intent.cruiseId !== cruiseId) throw new ApiError('Chưa khôi phục được yêu cầu gốc để đối chiếu.', 502)
    const summary = await supplierWorkforceApi.summary(cruiseId)
    if (!isCurrent()) return false
    if (!companyStaffMutationConfirmed(intent, summary)) throw new ApiError('Kết quả đã lưu chưa khớp yêu cầu. Tiếp tục đối chiếu trước khi thao tác lại.', 502)
    clearPending(); setError(''); setStaffError(''); onMutated(); return true
  }
  async function reviewPending() {
    if (lock.current) return
    lock.current = true; setBusy(true)
    try { await confirmPending() } catch (cause) { if (isCurrent()) setStaffError(cause instanceof Error ? cause.message : 'Chưa đối chiếu được kết quả.') }
    finally { lock.current = false; if (isCurrent()) setBusy(false) }
  }

  const [staffUserId, setStaffUserId] = useState('')
  const [staffRole, setStaffRole] = useState('')
  const [staffBusy, setStaffBusy] = useState('')
  const [staffError, setStaffError] = useState('')
  const lock = useRef(false)

  const effectiveCanEditManagers = Boolean(editable && summaryVerified && canEditManagers === true)
  const managerPermissionUnknown = editable && (!summaryVerified || canEditManagers === null)

  const managersDirty =
    financeId !== (confirmedManagers.financeOfficerId ?? '')
    || shipId !== (confirmedManagers.shipManagerId ?? '')
    || opsId !== (confirmedManagers.operationsManagerId ?? '')

  const allSelected = Boolean(financeId && shipId && opsId)
  const distinctSelected = allSelected && new Set([financeId, shipId, opsId]).size === 3

  const missingRoleNames = useMemo(() => {
    const missing: string[] = []
    if (!financeId) missing.push('Nhân viên tài chính')
    if (!shipId) missing.push('Quản lý tàu')
    if (!opsId) missing.push('Quản lý vận hành tàu')
    return missing
  }, [financeId, shipId, opsId])

  const nameByUserId = useMemo(() => {
    const map = new Map<string, string>()
    for (const p of [...managerOptions.finance, ...managerOptions.ship, ...managerOptions.operations]) {
      map.set(p.userId, p.fullName)
    }
    for (const s of companyStaffOptions) {
      map.set(s.userId, s.fullName)
    }
    return map
  }, [managerOptions, companyStaffOptions])

  const selectedStaffOption = useMemo(
    () => companyStaffOptions.find(item => item.userId === staffUserId) ?? null,
    [companyStaffOptions, staffUserId],
  )
  const assignedStaffIds = useMemo(
    () => new Set(assignedCompanyStaff.map(item => item.userId)),
    [assignedCompanyStaff],
  )
  const availableCompanyStaff = useMemo(
    () => companyStaffOptions.filter(item => !assignedStaffIds.has(item.userId) && item.allowedRoles.length > 0),
    [companyStaffOptions, assignedStaffIds],
  )

  async function saveManagers() {
    if (!effectiveCanEditManagers || !managersDirty || lock.current || refreshing || uncertain) return
    if (!allSelected || !distinctSelected) {
      setError('Cần chọn 3 người phụ trách khác nhau cho Tài chính, Quản lý tàu và Quản lý vận hành.')
      return
    }
    if (!remember({ kind: 'MANAGERS', actorId, cruiseId, financeOfficerId: financeId, shipManagerId: shipId, operationsManagerId: opsId })) return
    lock.current = true
    setBusy(true)
    setError('')
    setSavedMsg('')
    try {
      await supplierWorkforceApi.updateManagers(cruiseId, {
        financeOfficerId: financeId,
        shipManagerId: shipId,
        operationsManagerId: opsId,
      })
      if (await confirmPending()) setSavedMsg('Đã lưu phân công ba người phụ trách chuyến.')
    } catch (cause) {
      if (!isCurrent()) return
      if (mutationOutcomeUnknown(cause)) setUncertain(true)
      else clearPending()
      if (cause instanceof ApiError && (cause.code === 'CRUISE_STAFFING_ALREADY_DISPATCHED' || cause.status === 409)) {
        setError(
          cause.code === 'CRUISE_STAFFING_ALREADY_DISPATCHED'
            ? formatManagerEditBlocker('CRUISE_STAFFING_ALREADY_DISPATCHED')
            : businessErrorMessage(cause.code, cause.message),
        )
        onMutated()
      } else {
        setError(cause instanceof ApiError ? businessErrorMessage(cause.code, cause.message) : 'Chưa lưu được người phụ trách chuyến.')
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function addCompanyStaff() {
    if (!editable || !staffUserId || !staffRole || lock.current || refreshing || uncertain) return
    if (!remember({ kind: 'ADD', actorId, cruiseId, userId: staffUserId, roleInCruise: staffRole })) return
    lock.current = true
    setStaffBusy('add')
    setStaffError('')
    try {
      await supplierWorkforceApi.selectCompanyStaff(cruiseId, {
        userId: staffUserId,
        roleInCruise: staffRole,
      })
      if (await confirmPending()) { setStaffUserId(''); setStaffRole('') }
    } catch (cause) {
      if (!isCurrent()) return
      if (mutationOutcomeUnknown(cause)) setUncertain(true)
      else clearPending()
      setStaffError(cause instanceof ApiError ? businessErrorMessage(cause.code, cause.message) : 'Chưa thêm được nhân sự nội bộ.')
    } finally {
      lock.current = false
      setStaffBusy('')
    }
  }

  async function removeCompanyStaff(userId: string) {
    if (!editable || lock.current || refreshing || uncertain) return
    if (!remember({ kind: 'REMOVE', actorId, cruiseId, userId })) return
    lock.current = true
    setStaffBusy(`del:${userId}`)
    setStaffError('')
    try {
      await supplierWorkforceApi.removeCompanyStaff(cruiseId, userId)
      await confirmPending()
    } catch (cause) {
      if (!isCurrent()) return
      if (mutationOutcomeUnknown(cause)) setUncertain(true)
      else clearPending()
      setStaffError(cause instanceof ApiError ? cause.message : 'Chưa gỡ được nhân sự nội bộ.')
    } finally {
      lock.current = false
      setStaffBusy('')
    }
  }

  return (
    <div className={styles.sectionGrid}>
      {uncertain && <Notice title="Chưa xác định kết quả phân công" tone="warning"><p>Đối chiếu yêu cầu đã gửi trước khi thao tác tiếp.</p><Button tone="secondary" disabled={busy} onClick={() => void reviewPending()}>Đối chiếu kết quả đã lưu</Button></Notice>}
      {error && (
        <Notice title="Chưa lưu được người phụ trách" tone="error">
          <p>{error}</p>
          {uncertain && (
            <Button tone="secondary" size="compact" autoWidth disabled={busy} onClick={() => void reviewPending()}>
              Tải lại trạng thái
            </Button>
          )}
        </Notice>
      )}
      {savedMsg && <Notice title="Đã xác nhận người phụ trách" tone="success">{savedMsg}</Notice>}

      {effectiveCanEditManagers ? (
        <>
          <div className={styles.managersGrid}>
            <Field
              htmlFor="v3-mgr-finance"
              label="Nhân viên tài chính *"
              hint={!refreshing && managerOptions.finance.length === 0
                ? 'Hiện chưa có ứng viên khả dụng cho vị trí này. Kiểm tra lại lịch phân công, quyền hoặc phạm vi tàu.'
                : undefined}
            >
              <select
                id="v3-mgr-finance"
                value={financeId}
                disabled={busy || refreshing || uncertain}
                onChange={e => { setFinanceId(e.target.value); setSavedMsg(''); setError('') }}
              >
                <option value="">Chọn Nhân viên tài chính</option>
                {financeId && !managerOptions.finance.some(p => p.userId === financeId) && (
                  <option value={financeId}>{nameByUserId.get(financeId) ?? 'Người phụ trách đã xác nhận'}</option>
                )}
                {managerOptions.finance.map(p => (
                  <option key={p.userId} value={p.userId}>{p.fullName}</option>
                ))}
              </select>
            </Field>
            <Field
              htmlFor="v3-mgr-ship"
              label="Quản lý tàu *"
              hint={!refreshing && managerOptions.ship.length === 0
                ? 'Hiện chưa có ứng viên khả dụng cho vị trí này. Kiểm tra lại lịch phân công, quyền hoặc phạm vi quản lý tàu.'
                : undefined}
            >
              <select
                id="v3-mgr-ship"
                value={shipId}
                disabled={busy || refreshing || uncertain}
                onChange={e => { setShipId(e.target.value); setSavedMsg(''); setError('') }}
              >
                <option value="">Chọn Quản lý tàu</option>
                {shipId && !managerOptions.ship.some(p => p.userId === shipId) && (
                  <option value={shipId}>{nameByUserId.get(shipId) ?? 'Người phụ trách đã xác nhận'}</option>
                )}
                {managerOptions.ship.map(p => (
                  <option key={p.userId} value={p.userId}>{p.fullName}</option>
                ))}
              </select>
            </Field>
            <Field
              htmlFor="v3-mgr-ops"
              label="Quản lý vận hành *"
              hint={!refreshing && managerOptions.operations.length === 0
                ? 'Hiện chưa có ứng viên khả dụng cho vị trí này. Kiểm tra lại lịch phân công, quyền hoặc phạm vi tàu.'
                : undefined}
            >
              <select
                id="v3-mgr-ops"
                value={opsId}
                disabled={busy || refreshing || uncertain}
                onChange={e => { setOpsId(e.target.value); setSavedMsg(''); setError('') }}
              >
                <option value="">Chọn Quản lý vận hành</option>
                {opsId && !managerOptions.operations.some(p => p.userId === opsId) && (
                  <option value={opsId}>{nameByUserId.get(opsId) ?? 'Người phụ trách đã xác nhận'}</option>
                )}
                {managerOptions.operations.map(p => (
                  <option key={p.userId} value={p.userId}>{p.fullName}</option>
                ))}
              </select>
            </Field>
          </div>

          {missingRoleNames.length > 0 && (
            <p className={styles.muted}>
              Cần phân công {missingRoleNames.join(', ')} để hoàn thiện danh sách người phụ trách.
            </p>
          )}

          {allSelected && !distinctSelected && (
            <Notice title="Trùng người phụ trách" tone="warning">
              Ba vị trí Phụ trách tài chính, Quản lý tàu và Quản lý vận hành phải là ba người khác nhau.
            </Notice>
          )}

          <div className={styles.formActions}>
            <div className={styles.chipList}>
              <Badge
                label={confirmedManagers.financeOfficerId ? `Tài chính: ${nameByUserId.get(confirmedManagers.financeOfficerId) ?? 'Đã xác nhận'}` : 'Tài chính: Chưa phân công'}
                tone={confirmedManagers.financeOfficerId ? 'success' : 'warning'}
              />
              <Badge
                label={confirmedManagers.shipManagerId ? `Quản lý tàu: ${nameByUserId.get(confirmedManagers.shipManagerId) ?? 'Đã xác nhận'}` : 'Quản lý tàu: Chưa phân công'}
                tone={confirmedManagers.shipManagerId ? 'success' : 'warning'}
              />
              <Badge
                label={confirmedManagers.operationsManagerId ? `Vận hành: ${nameByUserId.get(confirmedManagers.operationsManagerId) ?? 'Đã xác nhận'}` : 'Vận hành: Chưa phân công'}
                tone={confirmedManagers.operationsManagerId ? 'success' : 'warning'}
              />
            </div>
            <Button
              size="compact"
              autoWidth
              busy={busy}
              disabled={!managersDirty || !distinctSelected || busy || refreshing || uncertain}
              onClick={() => void saveManagers()}
            >
              Lưu người phụ trách
            </Button>
          </div>
        </>
      ) : (
        <div className={styles.sectionGrid}>
          <dl className={styles.facts}>
            <div>
              <dt>Phụ trách tài chính</dt>
              <dd>
                {confirmedManagers.financeOfficerId
                  ? (nameByUserId.get(confirmedManagers.financeOfficerId) ?? 'Đã phân công')
                  : 'Chưa phân công'}
              </dd>
            </div>
            <div>
              <dt>Quản lý tàu</dt>
              <dd>
                {confirmedManagers.shipManagerId
                  ? (nameByUserId.get(confirmedManagers.shipManagerId) ?? 'Đã phân công')
                  : 'Chưa phân công'}
              </dd>
            </div>
            <div>
              <dt>Quản lý vận hành</dt>
              <dd>
                {confirmedManagers.operationsManagerId
                  ? (nameByUserId.get(confirmedManagers.operationsManagerId) ?? 'Đã phân công')
                  : 'Chưa phân công'}
              </dd>
            </div>
          </dl>
          <Notice
            tone={managerPermissionUnknown ? 'warning' : 'info'}
            title={managerPermissionUnknown ? 'Chưa xác minh quyền chỉnh sửa người phụ trách' : 'Danh sách người phụ trách đang khóa chỉnh sửa'}
          >
            {managerPermissionUnknown ? (
              <p>Hệ thống chưa xác minh được quyền chỉnh sửa người phụ trách từ máy chủ. Hãy tải lại dữ liệu trước khi thao tác.</p>
            ) : managerEditBlockers.length > 0 ? (
              <ul className={styles.blockerList}>
                {managerEditBlockers.map(code => <li key={code}>{formatManagerEditBlocker(code)}</li>)}
              </ul>
            ) : (
              <p>Danh sách người phụ trách đã được xác nhận hoặc tài khoản hiện ở chế độ chỉ đọc.</p>
            )}
          </Notice>
        </div>
      )}

      <div className={styles.teamGroup}>
        <div className={styles.groupHeader}>
          <h3>Nhân sự nội bộ bổ sung (tùy chọn)</h3>
          <span className={styles.muted}>Chỉ áp dụng các vai trò được phép theo danh mục máy chủ trả về.</span>
        </div>
        {staffError && <Notice title="Chưa cập nhật được nhân sự nội bộ" tone="error">{staffError}</Notice>}
        {editable && availableCompanyStaff.length > 0 && (
          <div className={styles.companyStaffRow}>
            <Field htmlFor="v3-company-staff-user" label="Nhân sự nội bộ">
              <select
                id="v3-company-staff-user"
                value={staffUserId}
                disabled={Boolean(staffBusy) || refreshing || uncertain}
                onChange={e => {
                  const nextId = e.target.value
                  setStaffUserId(nextId)
                  const opt = companyStaffOptions.find(item => item.userId === nextId)
                  setStaffRole(opt?.allowedRoles[0] ?? '')
                }}
              >
                <option value="">Chọn nhân sự nội bộ</option>
                {availableCompanyStaff.map(opt => (
                  <option key={opt.userId} value={opt.userId}>{opt.fullName}</option>
                ))}
              </select>
            </Field>
            <Field htmlFor="v3-company-staff-role" label="Vai trò trên chuyến">
              <select
                id="v3-company-staff-role"
                value={staffRole}
                disabled={!selectedStaffOption || Boolean(staffBusy) || refreshing || uncertain}
                onChange={e => setStaffRole(e.target.value)}
              >
                <option value="">Chọn vai trò</option>
                {(selectedStaffOption?.allowedRoles ?? []).map(code => (
                  <option key={code} value={code}>{roleLabel(code)}</option>
                ))}
              </select>
            </Field>
            <Button
              tone="secondary"
              size="compact"
              autoWidth
              busy={staffBusy === 'add'}
              disabled={!staffUserId || !staffRole || Boolean(staffBusy) || refreshing || uncertain}
              onClick={() => void addCompanyStaff()}
            >
              Thêm nhân sự
            </Button>
          </div>
        )}
        {assignedCompanyStaff.length > 0 ? (
          <DataTable label="Nhân sự nội bộ bổ sung trên chuyến" headers={['Nhân sự', 'Vai trò trên chuyến', 'Thao tác']}>
            {assignedCompanyStaff.map(item => (
              <tr key={`${item.userId}:${item.roleInCruise}`}>
                <th scope="row">{nameByUserId.get(item.userId) ?? item.userId}</th>
                <td>{roleLabel(item.roleInCruise)}</td>
                <td>
                  {editable ? (
                    <Button
                      tone="text"
                      size="compact"
                      autoWidth
                      busy={staffBusy === `del:${item.userId}`}
                      disabled={Boolean(staffBusy) || refreshing || uncertain}
                      onClick={() => void removeCompanyStaff(item.userId)}
                    >
                      Gỡ
                    </Button>
                  ) : (
                    <span className={styles.muted}>Chỉ xem</span>
                  )}
                </td>
              </tr>
            ))}
          </DataTable>
        ) : (
          <Empty title="Chưa có nhân sự nội bộ bổ sung" />
        )}
      </div>
    </div>
  )
}

export function CrmAssignedManagers(props: Parameters<typeof AssignedManagersContent>[0]) {
  const access = useSessionAccess()
  return <AssignedManagersContent key={`${access.userId}:${props.cruiseId}`} {...props} />
}
