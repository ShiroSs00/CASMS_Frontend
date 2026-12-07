import { useId, useState } from 'react'
import { Badge, Button, Field, Modal, Notice } from '@/shared/ui'
import type { AddCompanyStaffInput } from '../api/supplier-workforce-api'
import {
  COMPANY_STAFF_ROLE_LABELS,
  validateCompanyStaffSelection,
  type WorkforceAssignedCompanyStaff,
  type WorkforceCompanyStaffOption,
} from '../model/supplier-workforce'
import styles from './CrmWorkforceWorkspace.module.css'

function staffDisplayName(userId: string, candidates: WorkforceCompanyStaffOption[]): string {
  const match = candidates.find(c => c.userId === userId)
  return match ? match.fullName : 'Nhân viên nội bộ đã phân công'
}

function roleLabel(role: string): string {
  return COMPANY_STAFF_ROLE_LABELS[role] ?? role
}

export function CrmCompanyStaff({
  assigned,
  candidates,
  editable,
  busy,
  onAdd,
  onRemove,
}: {
  assigned: WorkforceAssignedCompanyStaff[]
  candidates: WorkforceCompanyStaffOption[]
  editable: boolean
  busy: boolean
  onAdd: (input: AddCompanyStaffInput) => Promise<boolean>
  onRemove: (userId: string) => Promise<boolean>
}) {
  const formId = useId()
  const [adding, setAdding] = useState(false)
  const [selectedUserId, setSelectedUserId] = useState('')
  const [selectedRole, setSelectedRole] = useState('')
  const [error, setError] = useState('')
  const [confirmRemove, setConfirmRemove] = useState<WorkforceAssignedCompanyStaff | null>(null)

  const assignedIds = new Set(assigned.map(a => a.userId))
  const availableCandidates = candidates.filter(c => !assignedIds.has(c.userId))
  const currentCandidate = availableCandidates.find(c => c.userId === selectedUserId) ?? null

  const handleCandidateChange = (userId: string) => {
    setSelectedUserId(userId)
    const found = availableCandidates.find(c => c.userId === userId)
    setSelectedRole(found?.allowedRoles[0] ?? '')
    setError('')
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    const check = validateCompanyStaffSelection({
      candidate: currentCandidate,
      roleInCruise: selectedRole,
      existingCompanyStaff: assigned,
    })
    if (!check.valid) {
      setError(check.reason ?? 'Thông tin nhân viên nội bộ chưa hợp lệ.')
      return
    }
    const ok = await onAdd({ userId: currentCandidate!.userId, roleInCruise: selectedRole })
    if (ok) {
      setSelectedUserId('')
      setSelectedRole('')
      setAdding(false)
    }
  }

  return (
    <section id="workforce-section-company-staff" aria-label="Nhân viên nội bộ" className={styles.sectionBlock}>
      <div className={styles.sectionHeader}>
        <div>
          <h3>Nhân viên nội bộ</h3>
          <p className={styles.muted}>Bố trí thêm nhân sự công ty tham gia chuyến (tùy chọn theo nhu cầu vận hành).</p>
        </div>
        {editable && !adding && availableCandidates.length > 0 && (
          <Button tone="secondary" size="compact" disabled={busy} onClick={() => { setAdding(true); setError('') }}>
            Thêm nhân viên nội bộ
          </Button>
        )}
      </div>

      {assigned.length > 0 ? (
        <ul className={styles.staffList}>
          {assigned.map(member => (
            <li key={`${member.userId}:${member.roleInCruise}`} className={styles.staffRow}>
              <div>
                <strong>{staffDisplayName(member.userId, candidates)}</strong>
                <p className={styles.muted}>{roleLabel(member.roleInCruise)}</p>
              </div>
              <div className={styles.btnGroup}>
                <Badge label="Đã phân công" tone="info" />
                {editable && (
                  <Button
                    tone="secondary"
                    size="compact"
                    disabled={busy}
                    onClick={() => setConfirmRemove(member)}
                  >
                    Gỡ khỏi chuyến
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.emptyInline}>Chưa có nhân viên nội bộ nào được thêm vào chuyến.</p>
      )}

      {adding && (
        <form onSubmit={e => void handleSubmit(e)} className={styles.pickerBox} noValidate>
          <div className={styles.filterRow}>
            <Field htmlFor={`${formId}-user`} label="Chọn nhân viên nội bộ">
              <select
                id={`${formId}-user`}
                value={selectedUserId}
                disabled={busy}
                onChange={e => handleCandidateChange(e.target.value)}
              >
                <option value="">-- Chọn nhân viên --</option>
                {availableCandidates.map(c => (
                  <option key={c.userId} value={c.userId}>{c.fullName}</option>
                ))}
              </select>
            </Field>
            <Field htmlFor={`${formId}-role`} label="Vai trò trong chuyến">
              <select
                id={`${formId}-role`}
                value={selectedRole}
                disabled={busy || !currentCandidate}
                onChange={e => { setSelectedRole(e.target.value); setError('') }}
              >
                <option value="">-- Chọn vai trò --</option>
                {(currentCandidate?.allowedRoles ?? []).map(r => (
                  <option key={r} value={r}>{roleLabel(r)}</option>
                ))}
              </select>
            </Field>
          </div>
          {error && <Notice tone="warning" title="Chưa thể thêm nhân viên"><p>{error}</p></Notice>}
          <div className={styles.actionsRow}>
            <span className={styles.muted}>Vai trò được lọc theo danh sách cho phép từ máy chủ.</span>
            <div className={styles.btnGroup}>
              <Button type="button" tone="secondary" size="compact" disabled={busy} onClick={() => setAdding(false)}>Hủy</Button>
              <Button type="submit" tone="primary" size="compact" busy={busy} disabled={busy || !currentCandidate || !selectedRole}>Xác nhận thêm</Button>
            </div>
          </div>
        </form>
      )}

      {confirmRemove && (
        <Modal
          title="Gỡ nhân viên nội bộ khỏi chuyến"
          busy={busy}
          onClose={() => setConfirmRemove(null)}
          footer={
            <>
              <Button tone="secondary" disabled={busy} onClick={() => setConfirmRemove(null)}>Quay lại</Button>
              <Button
                tone="danger"
                busy={busy}
                disabled={busy}
                onClick={async () => {
                  const ok = await onRemove(confirmRemove.userId)
                  if (ok) setConfirmRemove(null)
                }}
              >
                Xác nhận gỡ
              </Button>
            </>
          }
        >
          <p>
            Bạn có chắc muốn gỡ <strong>{staffDisplayName(confirmRemove.userId, candidates)}</strong> ({roleLabel(confirmRemove.roleInCruise)}) khỏi danh sách nhân viên nội bộ của chuyến?
          </p>
        </Modal>
      )}
    </section>
  )
}
