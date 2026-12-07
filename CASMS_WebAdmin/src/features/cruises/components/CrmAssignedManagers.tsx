import { useMemo, useRef, useState } from 'react'
import { ApiError } from '@/shared/api'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, DataTable, Empty, Field, Notice } from '@/shared/ui'
import { supplierWorkforceApi } from '../api/supplier-workforce-api'
import {
  roleLabel,
  type AssignedCompanyStaff,
  type AssignedManagers,
  type CompanyStaffOption,
  type ManagersOptions,
} from '../model/supplier-workforce'
import styles from './CrmWorkforceWorkspace.module.css'

export function CrmAssignedManagers({
  cruiseId,
  managerOptions,
  confirmedManagers,
  companyStaffOptions,
  assignedCompanyStaff,
  editable,
  refreshing,
  onMutated,
}: {
  cruiseId: string
  managerOptions: ManagersOptions
  confirmedManagers: AssignedManagers
  companyStaffOptions: CompanyStaffOption[]
  assignedCompanyStaff: AssignedCompanyStaff[]
  editable: boolean
  refreshing: boolean
  onMutated: () => void
}) {
  const [financeId, setFinanceId] = useState(confirmedManagers.financeOfficerId ?? '')
  const [shipId, setShipId] = useState(confirmedManagers.shipManagerId ?? '')
  const [opsId, setOpsId] = useState(confirmedManagers.operationsManagerId ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [savedMsg, setSavedMsg] = useState('')
  const [uncertain, setUncertain] = useState(false)

  const [staffUserId, setStaffUserId] = useState('')
  const [staffRole, setStaffRole] = useState('')
  const [staffBusy, setStaffBusy] = useState('')
  const [staffError, setStaffError] = useState('')
  const lock = useRef(false)

  const managersDirty =
    financeId !== (confirmedManagers.financeOfficerId ?? '')
    || shipId !== (confirmedManagers.shipManagerId ?? '')
    || opsId !== (confirmedManagers.operationsManagerId ?? '')

  const allSelected = Boolean(financeId && shipId && opsId)
  const distinctSelected = allSelected && new Set([financeId, shipId, opsId]).size === 3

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
    if (!editable || lock.current || refreshing || uncertain) return
    if (!allSelected || !distinctSelected) {
      setError('Cần chọn 3 người phụ trách khác nhau cho Tài chính, Quản lý tàu và Quản lý vận hành.')
      return
    }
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
      setSavedMsg('Đã lưu phân công ba người phụ trách chuyến.')
      onMutated()
    } catch (cause) {
      if (mutationOutcomeUnknown(cause)) setUncertain(true)
      setError(cause instanceof ApiError ? cause.message : 'Chưa lưu được người phụ trách chuyến.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function addCompanyStaff() {
    if (!editable || !staffUserId || !staffRole || lock.current || refreshing || uncertain) return
    lock.current = true
    setStaffBusy('add')
    setStaffError('')
    try {
      await supplierWorkforceApi.selectCompanyStaff(cruiseId, {
        userId: staffUserId,
        roleInCruise: staffRole,
      })
      setStaffUserId('')
      setStaffRole('')
      onMutated()
    } catch (cause) {
      if (mutationOutcomeUnknown(cause)) setUncertain(true)
      setStaffError(cause instanceof ApiError ? cause.message : 'Chưa thêm được nhân sự nội bộ.')
    } finally {
      lock.current = false
      setStaffBusy('')
    }
  }

  async function removeCompanyStaff(userId: string) {
    if (!editable || lock.current || refreshing || uncertain) return
    lock.current = true
    setStaffBusy(`del:${userId}`)
    setStaffError('')
    try {
      await supplierWorkforceApi.removeCompanyStaff(cruiseId, userId)
      onMutated()
    } catch (cause) {
      if (mutationOutcomeUnknown(cause)) setUncertain(true)
      setStaffError(cause instanceof ApiError ? cause.message : 'Chưa gỡ được nhân sự nội bộ.')
    } finally {
      lock.current = false
      setStaffBusy('')
    }
  }

  return (
    <div className={styles.sectionGrid}>
      {error && (
        <Notice title="Chưa lưu được người phụ trách" tone="error">
          <p>{error}</p>
          {uncertain && (
            <Button tone="secondary" size="compact" autoWidth onClick={() => { setUncertain(false); setError(''); onMutated() }}>
              Tải lại trạng thái
            </Button>
          )}
        </Notice>
      )}
      {savedMsg && <Notice title="Đã xác nhận người phụ trách" tone="success">{savedMsg}</Notice>}

      <div className={styles.managersGrid}>
        <Field htmlFor="v3-mgr-finance" label="Tài chính phụ trách *">
          <select
            id="v3-mgr-finance"
            value={financeId}
            disabled={!editable || busy || refreshing || uncertain}
            onChange={e => { setFinanceId(e.target.value); setSavedMsg(''); setError('') }}
          >
            <option value="">Chọn Tài chính</option>
            {managerOptions.finance.map(p => (
              <option key={p.userId} value={p.userId}>{p.fullName}</option>
            ))}
          </select>
        </Field>
        <Field htmlFor="v3-mgr-ship" label="Quản lý tàu phụ trách *">
          <select
            id="v3-mgr-ship"
            value={shipId}
            disabled={!editable || busy || refreshing || uncertain}
            onChange={e => { setShipId(e.target.value); setSavedMsg(''); setError('') }}
          >
            <option value="">Chọn Quản lý tàu</option>
            {managerOptions.ship.map(p => (
              <option key={p.userId} value={p.userId}>{p.fullName}</option>
            ))}
          </select>
        </Field>
        <Field htmlFor="v3-mgr-ops" label="Quản lý vận hành phụ trách *">
          <select
            id="v3-mgr-ops"
            value={opsId}
            disabled={!editable || busy || refreshing || uncertain}
            onChange={e => { setOpsId(e.target.value); setSavedMsg(''); setError('') }}
          >
            <option value="">Chọn Quản lý vận hành</option>
            {managerOptions.operations.map(p => (
              <option key={p.userId} value={p.userId}>{p.fullName}</option>
            ))}
          </select>
        </Field>
      </div>

      {allSelected && !distinctSelected && (
        <Notice title="Trùng người phụ trách" tone="warning">
          Ba vị trí Tài chính, Quản lý tàu và Quản lý vận hành phải là ba người khác nhau.
        </Notice>
      )}

      <div className={styles.formActions}>
        <div className={styles.chipList}>
          <Badge
            label={confirmedManagers.financeOfficerId ? `Tài chính: ${nameByUserId.get(confirmedManagers.financeOfficerId) ?? 'Đã xác nhận'}` : 'Tài chính: Chưa lưu'}
            tone={confirmedManagers.financeOfficerId ? 'success' : 'warning'}
          />
          <Badge
            label={confirmedManagers.shipManagerId ? `Quản lý tàu: ${nameByUserId.get(confirmedManagers.shipManagerId) ?? 'Đã xác nhận'}` : 'Quản lý tàu: Chưa lưu'}
            tone={confirmedManagers.shipManagerId ? 'success' : 'warning'}
          />
          <Badge
            label={confirmedManagers.operationsManagerId ? `Vận hành: ${nameByUserId.get(confirmedManagers.operationsManagerId) ?? 'Đã xác nhận'}` : 'Vận hành: Chưa lưu'}
            tone={confirmedManagers.operationsManagerId ? 'success' : 'warning'}
          />
        </div>
        {editable && (
          <Button
            size="compact"
            autoWidth
            busy={busy}
            disabled={!managersDirty || !distinctSelected || busy || refreshing || uncertain}
            onClick={() => void saveManagers()}
          >
            Lưu người phụ trách
          </Button>
        )}
      </div>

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
