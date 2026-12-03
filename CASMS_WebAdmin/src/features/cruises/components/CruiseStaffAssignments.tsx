import { useCallback, useRef, useState, type FormEvent } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { businessErrorMessage } from '@/shared/api/business-errors'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { journeyTime } from '@/shared/lib/journey-time'
import { Badge, Button, DataTable, Empty, Field, Loading, Notice, Panel, UnsavedForms, useFormChanges } from '@/shared/ui'
import { cruiseStaffApi } from '../api/cruise-staff-api'
import { displayEmployeeIdentityWithSecondary, displayEmployeeName } from '../staffing/employee-identity'
import { operationsStaffRole, operationsStaffStatus } from '../model/operations-workflow'
import { DepartureCommand } from './DepartureCommand'
import styles from './CruiseStaffAssignments.module.css'

function StaffAssignmentsWorkspace({ cruiseId, onChanged, embedded = false, refreshKey = 0 }: { cruiseId: string; onChanged?: () => void; embedded?: boolean; refreshKey?: number }) {
  const access = useSessionAccess()
  const canRead = access.canDo('CRUISE_STAFF_READ')
  const canAssign = access.canDo('CRUISE_STAFF_ASSIGN')
  const canRemove = access.canDo('CRUISE_STAFF_REMOVE')

  const list = useReadQuery(
    `cruise-staff:${access.userId}:${cruiseId}:${canRead}:${refreshKey}`,
    useCallback(signal => (canRead ? cruiseStaffApi.list(cruiseId, signal) : Promise.resolve([])), [cruiseId, canRead])
  )
  const options = useReadQuery(
    `cruise-staff-options:${access.userId}:${cruiseId}:${canAssign}:${refreshKey}`,
    useCallback(signal => (canAssign ? cruiseStaffApi.options(cruiseId, signal) : Promise.resolve(null)), [cruiseId, canAssign])
  )

  const [userId, setUserId] = useState('')
  const [role, setRole] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [busy, setBusy] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const lock = useRef(false)

  const assignedIds = new Set(list.data?.filter(row => row.status === 'ACTIVE').map(row => row.userId))
  const availableUsers = options.data?.users.filter(user => !assignedIds.has(user.userId)) ?? []
  const selected = availableUsers.find(user => user.userId === userId)

  useFormChanges(Boolean(userId || role || notes), busy)

  const refresh = () => {
    list.retry()
    options.retry()
    onChanged?.()
  }

  async function assign(e: FormEvent) {
    e.preventDefault()
    if (
      lock.current ||
      uncertain ||
      !canAssign ||
      list.loading ||
      list.refreshing ||
      list.error ||
      options.loading ||
      options.refreshing ||
      options.error ||
      !options.data ||
      !selected?.allowedRoles.includes(role) ||
      list.data?.some(r => r.userId === userId && r.status === 'ACTIVE')
    ) {
      return
    }

    lock.current = true
    setBusy(true)
    setError('')
    setSuccess('')

    try {
      await cruiseStaffApi.assign(cruiseId, { userId, roleInCruise: role, notes })
      setSuccess('Đã phân công nhân sự cho chuyến khởi hành. Hồ sơ chuẩn bị và điều kiện sẵn sàng cần đối chiếu lại.')
      setUserId('')
      setRole('')
      setNotes('')
      refresh()
    } catch (reason) {
      if (mutationOutcomeUnknown(reason)) setUncertain(true)
      setError(businessErrorMessage(reason instanceof ApiError ? reason.code : undefined, reason instanceof Error ? reason.message : ''))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  if (!canRead) {
    return (
      <Notice title="Chưa có quyền xem nhân sự chuyến khởi hành">
        Không thể kết luận chuyến chưa có nhân sự khi chưa đọc được dữ liệu.
      </Notice>
    )
  }

  const activeRows = list.data?.filter(r => r.status === 'ACTIVE') ?? []
  const activeCount = activeRows.length
  const totalCount = list.data?.length ?? 0
  const hasEndedRows = Boolean(list.data?.some(r => Boolean(r.endedAt)))
  const hasOnboardStaff = activeRows.some(r => r.roleInCruise === 'ONBOARD_STAFF')
  const summaryText = list.loading
    ? 'Đang tải danh sách nhân sự…'
    : activeCount > 0
      ? totalCount > activeCount
        ? `${activeCount} nhân sự đang hoạt động · ${totalCount} lượt phân công`
        : `${activeCount} nhân sự đang hoạt động`
      : 'Chưa có nhân sự nào được phân công cho chuyến này'

  const content = (
    <div className={styles.container}>
      {(!embedded || list.data?.length) ? (
        <div className={styles.headerToolbar}>
          <p className={styles.metaSummary}>{summaryText}</p>
          {!embedded && (
            <Button tone="secondary" size="compact" autoWidth disabled={busy || list.loading} onClick={refresh}>
              Cập nhật danh sách
            </Button>
          )}
        </div>
      ) : null}

      {/* Global Notices */}
      {list.error && (
        <Notice title="Chưa tải được danh sách phân công" tone="error">
          <p>{list.error.message}</p>
          <Button tone="secondary" size="compact" autoWidth onClick={list.retry}>Tải lại</Button>
        </Notice>
      )}
      {error && <Notice title="Chưa phân công được" tone="error">{error}</Notice>}
      {success && <Notice title="Đã lưu phân công" tone="success">{success}</Notice>}
      {uncertain && (
        <Notice title="Chưa xác định kết quả phân công" tone="warning">
          <p>Đối chiếu danh sách đã lưu trước khi tạo yêu cầu mới. Biểu mẫu gửi lại đang khóa.</p>
          <Button tone="secondary" size="compact" autoWidth onClick={refresh}>Tải lại để đối chiếu</Button>
        </Notice>
      )}

      {/* Staff Table Section */}
      <section className={styles.staffTableSection} aria-label="Danh sách phân công nhân sự">
        {list.loading && <Loading label="Đang tải danh sách nhân sự…" />}
        {!list.loading && !list.error && list.data?.length === 0 && (
          <Empty title="Chuyến chưa được phân công nhân sự" />
        )}

        {!list.loading && !list.error && Boolean(list.data?.length) && (
          <div className={styles.tableWrap}>
            <DataTable
              label="Phân công và lịch sử nhân sự"
              headers={hasEndedRows
                ? ['Nhân sự', 'Vai trò trên chuyến', 'Trạng thái', 'Phân công', 'Kết thúc', 'Thao tác']
                : ['Nhân sự', 'Vai trò trên chuyến', 'Trạng thái', 'Phân công', 'Thao tác']}
            >
              {list.data?.map(row => {
                const identity = displayEmployeeIdentityWithSecondary(row)
                return (
                <tr key={row.cruiseStaffId}>
                  <td>
                    <div className={styles.staffIdentity}>
                      <span className={styles.staffName}>{identity.primary}</span>
                      {identity.secondary && <span className={styles.staffNote}>{identity.secondary}</span>}
                      {row.notes && <span className={styles.staffNote}>{row.notes}</span>}
                    </div>
                  </td>
                  <td>
                    <span className={styles.roleName}>{operationsStaffRole(row.roleInCruise)}</span>
                  </td>
                  <td>
                    <Badge
                      label={operationsStaffStatus(row.status)}
                      tone={row.status === 'ACTIVE' ? 'success' : 'neutral'}
                    />
                  </td>
                  <td>
                    <div className={styles.timeInfo}>
                      <span className={styles.timeVal}>{journeyTime(row.assignedAt)}</span>
                      <span className={styles.timeActor}>{row.assignedByName ?? 'Hệ thống'}</span>
                    </div>
                  </td>
                  {hasEndedRows && (
                    <td>
                      {row.endedAt ? (
                        <div className={styles.timeInfo}>
                          <span className={styles.timeVal}>{journeyTime(row.endedAt)}</span>
                          <span className={styles.timeActor}>{row.endedByName ?? 'Hệ thống'}</span>
                        </div>
                      ) : (
                        <span className={styles.mutedText}>—</span>
                      )}
                    </td>
                  )}
                  <td>
                    {row.status === 'ACTIVE' && canRemove && (
                      <DepartureCommand
                        label="Gỡ phân công"
                        size="compact"
                        tone="danger"
                        triggerTone="secondary"
                        permissions={['CRUISE_STAFF_REMOVE']}
                        disabled={busy || list.loading || list.refreshing || Boolean(list.error)}
                        run={reason => cruiseStaffApi.remove(cruiseId, row.cruiseStaffId, row.userId, reason)}
                        onChanged={refresh}
                        explanation={`Gỡ phân công ${displayEmployeeName(row)} (${operationsStaffRole(row.roleInCruise)}) khỏi chuyến khởi hành này. Lịch sử phân công vẫn được giữ lại; phương án nhân sự và điều kiện sẵn sàng của chuyến sẽ được đánh giá lại.`}
                      />
                    )}
                  </td>
                </tr>
                )
              })}
            </DataTable>
          </div>
        )}
      </section>

      {/* New Assignment Form Section */}
      {canAssign && (
        <section className={embedded ? styles.assignmentFlat : styles.assignmentCard} aria-label="Phân công nhân sự mới">
          <div className={styles.cardHeader}>
            <h3 className={styles.cardTitle}>Bổ sung nhân sự vào chuyến</h3>
            <p className={styles.cardSubtitle}>
              {!list.loading && !hasOnboardStaff
                ? 'Chuyến cần tối thiểu 1 Nhân viên phục vụ trên tàu để phục vụ dịch vụ và xuất bến.'
                : 'Chỉ tài khoản có vai trò Nhân viên phục vụ trên tàu mới xếp được vào dịch vụ và ca hoạt động.'}
            </p>
          </div>

          {options.loading && <Loading label="Đang tải tài khoản khả dụng…" />}
          {options.error && (
            <Notice title="Chưa tải được tài khoản để phân công" tone="error">
              <p>{options.error.message}</p>
              <Button tone="secondary" size="compact" autoWidth onClick={options.retry}>Thử lại</Button>
            </Notice>
          )}

          {!options.loading && !options.error && options.data && availableUsers.length === 0 && (
            <p className={styles.emptyCandidates}>
              Không còn tài khoản khả dụng chưa phân công cho chuyến này.
            </p>
          )}

          {availableUsers.length > 0 && (
            <form className={styles.assignmentForm} onSubmit={assign}>
              <div className={styles.formRowGrid}>
                <Field htmlFor="cruise-staff-user" label="Nhân viên">
                  <select
                    id="cruise-staff-user"
                    required
                    disabled={busy || uncertain || options.loading}
                    value={userId}
                    onChange={e => {
                      const nextId = e.target.value
                      const picked = availableUsers.find(u => u.userId === nextId)
                      setUserId(nextId)
                      setRole(picked?.allowedRoles.length === 1 ? picked.allowedRoles[0] : '')
                    }}
                  >
                    <option value="">Chọn nhân viên ({availableUsers.length})</option>
                    {availableUsers.map(u => {
                      const info = displayEmployeeIdentityWithSecondary(u)
                      const label = info.secondary ? `${info.primary} (${info.secondary})` : info.primary
                      return (
                        <option key={u.userId} value={u.userId}>
                          {u.allowedRoles.includes('ONBOARD_STAFF') ? `${label} · Phục vụ trên tàu` : label}
                        </option>
                      )
                    })}
                  </select>
                </Field>

                <Field htmlFor="cruise-staff-role" label="Vai trò trên chuyến">
                  <select
                    id="cruise-staff-role"
                    required
                    disabled={!selected || busy || uncertain || options.loading}
                    value={role}
                    onChange={e => setRole(e.target.value)}
                  >
                    <option value="">
                      {selected ? 'Chọn vai trò' : 'Chọn nhân viên trước'}
                    </option>
                    {selected?.allowedRoles.map(value => (
                      <option key={value} value={value}>
                        {operationsStaffRole(value)}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>

              <Field htmlFor="cruise-staff-notes" label="Ghi chú (tùy chọn)">
                <textarea
                  id="cruise-staff-notes"
                  rows={2}
                  placeholder="Ghi chú nhiệm vụ hoặc ca trực nếu cần"
                  value={notes}
                  disabled={busy || uncertain}
                  onChange={e => setNotes(e.target.value)}
                />
              </Field>

              <div className={styles.formFooter}>
                <Button
                  type="submit"
                  tone={embedded ? 'secondary' : 'primary'}
                  autoWidth
                  disabled={
                    busy ||
                    uncertain ||
                    list.loading ||
                    list.refreshing ||
                    Boolean(list.error) ||
                    options.loading ||
                    options.refreshing ||
                    Boolean(options.error) ||
                    !selected?.allowedRoles.includes(role)
                  }
                >
                  {busy ? 'Đang bổ sung…' : 'Bổ sung vào chuyến'}
                </Button>
              </div>
            </form>
          )}
        </section>
      )}
    </div>
  )

  if (embedded) return content
  return (
    <Panel title="Nhân sự chuyến khởi hành">
      {content}
    </Panel>
  )
}

export function CruiseStaffAssignments(props: { cruiseId: string; onChanged?: () => void; embedded?: boolean; refreshKey?: number }) {
  return (
    <UnsavedForms>
      <StaffAssignmentsWorkspace {...props} />
    </UnsavedForms>
  )
}
