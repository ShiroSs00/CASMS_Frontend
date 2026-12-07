import { useId, useMemo, useState } from 'react'
import { Badge, Button, Field, Modal, Notice } from '@/shared/ui'
import type { AddWorkforceAssignmentInput } from '../api/supplier-workforce-api'
import {
  describeWorkforceBlocker,
  formatWorkforceDate,
  formatWorkforcePosition,
  formatWorkforceUnitCost,
  groupWorkforceAssignments,
  validateWorkforceSelection,
  WORKFORCE_DUTIES,
  WORKFORCE_DUTY_LABELS,
  type WorkforceAssignmentDetail,
  type WorkforceDuty,
  type WorkforceMemberOption,
  type WorkforceOfferingOption,
  type WorkforceSummary,
} from '../model/supplier-workforce'
import styles from './CrmWorkforceWorkspace.module.css'

const PAGE_SIZE = 12

const ASSIGNMENT_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Bản nháp',
  CONFIRMED: 'Đã xác nhận',
  CANCELLED: 'Đã hủy',
}

const DUTY_REQUIREMENT_HINTS: Record<WorkforceDuty, string> = {
  CAPTAIN: 'Yêu cầu đúng 1 người',
  SHIP_CREW: 'Yêu cầu tối thiểu 1 người',
  HOUSEKEEPING: 'Yêu cầu tối thiểu 1 người',
}

function buildMemberLookup(offerings: WorkforceOfferingOption[]) {
  const byId = new Map<string, WorkforceMemberOption>()
  const offeringById = new Map<string, WorkforceOfferingOption>()
  for (const off of offerings) {
    offeringById.set(off.offeringId, off)
    for (const m of off.members) {
      if (!byId.has(m.memberId)) byId.set(m.memberId, m)
    }
  }
  return { byId, offeringById }
}

export function CrmExternalWorkforce({
  summary,
  offerings,
  editable,
  busy,
  onAddAssignment,
  onRemoveAssignment,
}: {
  summary: WorkforceSummary | null
  offerings: WorkforceOfferingOption[]
  editable: boolean
  busy: boolean
  onAddAssignment: (input: AddWorkforceAssignmentInput) => Promise<boolean>
  onRemoveAssignment: (assignmentId: string) => Promise<boolean>
}) {
  const formId = useId()
  const [pickerDuty, setPickerDuty] = useState<WorkforceDuty | null>(null)
  const [selectedOfferingId, setSelectedOfferingId] = useState('')
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([])
  const [search, setSearch] = useState('')
  const [onlySelectable, setOnlySelectable] = useState(false)
  const [page, setPage] = useState(0)
  const [validationError, setValidationError] = useState('')
  const [confirmCancel, setConfirmCancel] = useState<WorkforceAssignmentDetail | null>(null)

  const grouped = useMemo(() => groupWorkforceAssignments(summary), [summary])
  const { byId: memberLookup, offeringById } = useMemo(() => buildMemberLookup(offerings), [offerings])

  const activeCaptainExists = grouped.activeByDuty.CAPTAIN.some(a => a.memberIds.length > 0)

  const pickerOfferings = useMemo(
    () => (pickerDuty ? offerings.filter(o => o.duty === pickerDuty) : []),
    [offerings, pickerDuty],
  )
  const currentOffering = pickerOfferings.find(o => o.offeringId === selectedOfferingId) ?? pickerOfferings[0] ?? null

  const filteredMembers = useMemo(() => {
    if (!currentOffering) return []
    const q = search.trim().toLowerCase()
    return currentOffering.members.filter(m => {
      if (onlySelectable && !m.selectable) return false
      if (!q) return true
      return m.fullName.toLowerCase().includes(q)
        || m.memberCode.toLowerCase().includes(q)
        || m.positionCode.toLowerCase().includes(q)
        || formatWorkforcePosition(m.positionCode).toLowerCase().includes(q)
    })
  }, [currentOffering, search, onlySelectable])

  const totalPages = Math.max(1, Math.ceil(filteredMembers.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages - 1)
  const pagedMembers = filteredMembers.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE)

  const openPickerForDuty = (duty: WorkforceDuty) => {
    const first = offerings.find(o => o.duty === duty)
    setPickerDuty(duty)
    setSelectedOfferingId(first?.offeringId ?? '')
    setSelectedMemberIds([])
    setSearch('')
    setOnlySelectable(false)
    setPage(0)
    setValidationError('')
  }

  const closePicker = () => {
    setPickerDuty(null)
    setSelectedMemberIds([])
    setValidationError('')
  }

  const toggleMember = (member: WorkforceMemberOption) => {
    if (!member.selectable || !pickerDuty) return
    setValidationError('')
    if (pickerDuty === 'CAPTAIN') {
      setSelectedMemberIds([member.memberId])
      return
    }
    setSelectedMemberIds(prev =>
      prev.includes(member.memberId) ? prev.filter(id => id !== member.memberId) : [...prev, member.memberId],
    )
  }

  const handleConfirmAdd = async () => {
    if (!pickerDuty) return
    const check = validateWorkforceSelection({
      offering: currentOffering,
      duty: pickerDuty,
      selectedMemberIds,
      existingActiveAssignments: [
        ...grouped.activeByDuty.CAPTAIN,
        ...grouped.activeByDuty.SHIP_CREW,
        ...grouped.activeByDuty.HOUSEKEEPING,
      ],
    })
    if (!check.valid) {
      setValidationError(check.reason ?? 'Thông tin phân công chưa hợp lệ.')
      return
    }
    const ok = await onAddAssignment({
      offeringId: currentOffering!.offeringId,
      duty: pickerDuty,
      memberIds: selectedMemberIds,
    })
    if (ok) {
      closePicker()
    }
  }

  return (
    <section aria-label="Nhân lực thuê ngoài" className={styles.sectionBlock}>
      <div className={styles.sectionHeader}>
        <div>
          <h3>Nhân lực thuê ngoài</h3>
          <p className={styles.muted}>Bố trí đủ cả 3 nhóm bắt buộc trước khi bàn giao: Thuyền trưởng, Thủy thủ đoàn và Nhân viên buồng phòng.</p>
        </div>
      </div>

      <div className={styles.dutyGroupList}>
        {WORKFORCE_DUTIES.map(duty => {
          const dutyAssignments = grouped.activeByDuty[duty]
          const dutyOfferings = offerings.filter(o => o.duty === duty)
          const activeCount = dutyAssignments.reduce((sum, a) => sum + a.memberIds.length, 0)
          const canAddForDuty = editable && dutyOfferings.length > 0 && !(duty === 'CAPTAIN' && activeCaptainExists)
          return (
            <article
              key={duty}
              id={`workforce-section-${duty}`}
              className={styles.dutyGroup}
              aria-label={`Nhóm ${WORKFORCE_DUTY_LABELS[duty]}`}
            >
              <div className={styles.dutyGroupHead}>
                <div className={styles.dutyGroupTitle}>
                  <strong>{WORKFORCE_DUTY_LABELS[duty]}</strong>
                  <Badge
                    label={activeCount > 0 ? `Đã bố trí · ${activeCount} người` : 'Chưa bố trí'}
                    tone={activeCount > 0 ? 'success' : 'neutral'}
                  />
                  <span className={styles.muted}>{DUTY_REQUIREMENT_HINTS[duty]}</span>
                </div>
                {canAddForDuty && (
                  <Button tone="secondary" size="compact" disabled={busy} onClick={() => openPickerForDuty(duty)}>
                    Thêm {WORKFORCE_DUTY_LABELS[duty].toLowerCase()}
                  </Button>
                )}
              </div>

              {duty === 'CAPTAIN' && activeCaptainExists && editable && (
                <p className={styles.muted}>
                  Mỗi chuyến chỉ bố trí 1 thuyền trưởng. Hủy phân công nháp hiện tại nếu cần thay đổi.
                </p>
              )}

              {dutyAssignments.length > 0 ? (
                <div className={styles.assignmentList}>
                  {dutyAssignments.map((assignment, idx) => {
                    const off = offeringById.get(assignment.offeringId)
                    const isDraft = assignment.status === 'DRAFT'
                    return (
                      <div key={assignment.assignmentId} className={styles.assignmentCard}>
                        <div className={styles.assignmentHead}>
                          <div className={styles.assignmentTitle}>
                            <strong>{off ? off.supplierName : `Phân công đã lưu #${idx + 1}`}</strong>
                            <span className={styles.muted}>
                              {off
                                ? `Đơn giá: ${formatWorkforceUnitCost(off.unitCost, off.currency, off.unit)}`
                                : 'Phân công lịch sử (không còn trong danh sách gói đang mở)'}
                            </span>
                          </div>
                          <div className={styles.btnGroup}>
                            <Badge
                              label={ASSIGNMENT_STATUS_LABELS[assignment.status] ?? assignment.status}
                              tone={isDraft ? 'info' : 'success'}
                            />
                            {editable && isDraft && (
                              <Button
                                tone="secondary"
                                size="compact"
                                disabled={busy}
                                onClick={() => setConfirmCancel(assignment)}
                              >
                                Hủy phân công
                              </Button>
                            )}
                          </div>
                        </div>
                        <ul className={styles.memberChipList} aria-label={`Thành viên nhóm ${WORKFORCE_DUTY_LABELS[duty]}`}>
                          {assignment.memberIds.map((memberId, mIdx) => {
                            const member = memberLookup.get(memberId)
                            return (
                              <li key={memberId} className={styles.memberChip}>
                                {member ? `${member.fullName} (${member.memberCode})` : `Thành viên đã lưu #${mIdx + 1}`}
                              </li>
                            )
                          })}
                        </ul>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <p className={styles.emptyInline}>
                  {dutyOfferings.length === 0
                    ? `Chưa phân công ${WORKFORCE_DUTY_LABELS[duty].toLowerCase()} · Chưa có nhà cung cấp hoặc gói hợp đồng hiệu lực cho nhóm này.`
                    : `Chưa phân công ${WORKFORCE_DUTY_LABELS[duty].toLowerCase()}.`}
                </p>
              )}
            </article>
          )
        })}
      </div>

      {grouped.cancelled.length > 0 && (
        <details className={styles.cancelledDisclosure}>
          <summary>Phân công đã hủy ({grouped.cancelled.length}) — không tính vào điều kiện sẵn sàng</summary>
          <div className={styles.assignmentList} style={{ marginTop: '8px' }}>
            {grouped.cancelled.map((item, idx) => (
              <article key={item.assignmentId} className={styles.assignmentCard}>
                <div className={styles.assignmentHead}>
                  <strong>{item.duty ? WORKFORCE_DUTY_LABELS[item.duty] : `Phân công #${idx + 1}`}</strong>
                  <Badge label="Đã hủy" tone="neutral" />
                </div>
                <span className={styles.muted}>Số thành viên trước khi hủy: {item.memberIds.length}</span>
              </article>
            ))}
          </div>
        </details>
      )}

      {pickerDuty && currentOffering && (
        <Modal
          variant="drawer"
          wide
          title={`Thêm ${WORKFORCE_DUTY_LABELS[pickerDuty].toLowerCase()}`}
          description={`${DUTY_REQUIREMENT_HINTS[pickerDuty]}. Máy chủ sẽ xác minh lại chứng chỉ và lịch trùng trước khi lưu.`}
          busy={busy}
          dirty={selectedMemberIds.length > 0}
          onClose={closePicker}
          footer={
            <>
              <Button type="button" tone="secondary" disabled={busy} onClick={closePicker}>Hủy</Button>
              <Button
                type="button"
                tone="primary"
                busy={busy}
                disabled={busy || selectedMemberIds.length === 0}
                onClick={() => void handleConfirmAdd()}
              >
                Xác nhận phân công ({selectedMemberIds.length})
              </Button>
            </>
          }
        >
          <div className={styles.drawerBody}>
            <Field htmlFor={`${formId}-offering`} label="Nhà cung cấp và gói nhân lực">
              <select
                id={`${formId}-offering`}
                value={currentOffering.offeringId}
                disabled={busy}
                onChange={e => {
                  setSelectedOfferingId(e.target.value)
                  setSelectedMemberIds([])
                  setPage(0)
                  setValidationError('')
                }}
              >
                {pickerOfferings.map(off => (
                  <option key={off.offeringId} value={off.offeringId}>
                    {off.supplierName}
                    {off.maxQuantity != null ? ` (tối đa ${off.maxQuantity} người)` : ''}
                  </option>
                ))}
              </select>
            </Field>

            <div className={styles.offeringSummary}>
              <div className={styles.offeringMeta}>
                <strong>{currentOffering.supplierName}</strong>
                <span className={styles.muted}>
                  Đơn giá: <strong>{formatWorkforceUnitCost(currentOffering.unitCost, currentOffering.currency, currentOffering.unit)}</strong>
                  {currentOffering.maxQuantity != null ? ` · Tối đa ${currentOffering.maxQuantity} người/phân công` : ''}
                </span>
              </div>
              <Badge label={`Đã chọn: ${selectedMemberIds.length}`} tone={selectedMemberIds.length > 0 ? 'info' : 'neutral'} />
            </div>

            <div className={styles.filterRow}>
              <Field htmlFor={`${formId}-search`} label="Tìm thành viên theo tên, mã hoặc chức danh">
                <input
                  id={`${formId}-search`}
                  type="search"
                  value={search}
                  placeholder="Nhập họ tên, mã hoặc chức danh…"
                  onChange={e => { setSearch(e.target.value); setPage(0) }}
                />
              </Field>
              <label className={styles.checkboxLabel} data-no-dirty>
                <input
                  type="checkbox"
                  checked={onlySelectable}
                  onChange={e => { setOnlySelectable(e.target.checked); setPage(0) }}
                />
                <span>Chỉ hiển thị nhân sự khả dụng</span>
              </label>
            </div>

            {pagedMembers.length > 0 ? (
              <ul className={styles.memberList} aria-label="Danh sách thành viên ứng viên">
                {pagedMembers.map(member => {
                  const checked = selectedMemberIds.includes(member.memberId)
                  const inputId = `${formId}-member-${member.memberId}`
                  return (
                    <li
                      key={member.memberId}
                      className={`${styles.memberOption} ${!member.selectable ? styles.memberOptionBlocked : ''}`}
                    >
                      <input
                        id={inputId}
                        type={pickerDuty === 'CAPTAIN' ? 'radio' : 'checkbox'}
                        name={`${formId}-captain-radio`}
                        checked={checked}
                        disabled={busy || !member.selectable}
                        onChange={() => toggleMember(member)}
                      />
                      <label htmlFor={inputId} className={styles.memberOptionBody}>
                        <div className={styles.memberOptionHead}>
                          <span>
                            <strong>{member.fullName}</strong>{' '}
                            <span className={styles.memberCode}>{member.memberCode}</span>
                          </span>
                          <Badge
                            label={member.selectable ? 'Có thể phân công' : 'Không thể chọn'}
                            tone={member.selectable ? 'success' : 'warning'}
                          />
                        </div>
                        <span className={styles.muted}>
                          Chức danh: {formatWorkforcePosition(member.positionCode)}
                          {pickerDuty !== 'HOUSEKEEPING' && ` · Hạn chứng chỉ: ${formatWorkforceDate(member.credentialValidUntil)}`}
                        </span>
                        {!member.selectable && member.blockers.length > 0 && (
                          <span className={styles.blockerText}>
                            Lý do: {member.blockers.map(describeWorkforceBlocker).join(' ')}
                          </span>
                        )}
                      </label>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p className={styles.emptyInline}>Không tìm thấy thành viên phù hợp bộ lọc hiện tại.</p>
            )}

            {totalPages > 1 && (
              <div className={styles.actionsRow}>
                <span className={styles.muted}>Trang {safePage + 1} / {totalPages} ({filteredMembers.length} thành viên)</span>
                <div className={styles.btnGroup}>
                  <Button type="button" tone="secondary" size="compact" disabled={safePage <= 0} onClick={() => setPage(p => Math.max(0, p - 1))}>Trang trước</Button>
                  <Button type="button" tone="secondary" size="compact" disabled={safePage >= totalPages - 1} onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))}>Trang sau</Button>
                </div>
              </div>
            )}

            {validationError && <Notice tone="warning" title="Chưa thể xác nhận phân công"><p>{validationError}</p></Notice>}
          </div>
        </Modal>
      )}

      {confirmCancel && (
        <Modal
          title="Xác nhận hủy phân công nháp"
          busy={busy}
          onClose={() => setConfirmCancel(null)}
          footer={
            <>
              <Button tone="secondary" disabled={busy} onClick={() => setConfirmCancel(null)}>Quay lại</Button>
              <Button
                tone="danger"
                busy={busy}
                disabled={busy}
                onClick={async () => {
                  const ok = await onRemoveAssignment(confirmCancel.assignmentId)
                  if (ok) setConfirmCancel(null)
                }}
              >
                Xác nhận hủy phân công
              </Button>
            </>
          }
        >
          <p>
            Hủy phân công nháp nhóm <strong>{confirmCancel.duty ? WORKFORCE_DUTY_LABELS[confirmCancel.duty] : 'nhân lực'}</strong> ({confirmCancel.memberIds.length} thành viên)? Thao tác này không tự tạo phân công thay thế; nếu cần đổi người, bạn sẽ tạo phân công mới sau khi hủy.
          </p>
        </Modal>
      )}
    </section>
  )
}
