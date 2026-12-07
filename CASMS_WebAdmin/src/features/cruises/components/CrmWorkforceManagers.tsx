import { useId, useState } from 'react'
import { Badge, Button, Field, Notice } from '@/shared/ui'
import type { SaveManagersInput } from '../api/supplier-workforce-api'
import {
  validateManagerSelection,
  type WorkforceAssignedManagers,
  type WorkforceOptions,
  type WorkforcePersonOption,
} from '../model/supplier-workforce'
import styles from './CrmWorkforceWorkspace.module.css'

const MANAGER_ROLES = [
  { key: 'financeOfficerId', optionKey: 'finance', label: 'Phụ trách tài chính' },
  { key: 'shipManagerId', optionKey: 'ship', label: 'Quản lý tàu' },
  { key: 'operationsManagerId', optionKey: 'operations', label: 'Quản lý vận hành' },
] as const

function personName(id: string | null, candidates: WorkforcePersonOption[]): string {
  if (!id) return 'Chưa bố trí'
  const match = candidates.find(c => c.userId === id)
  return match ? match.fullName : 'Đã bố trí (người phụ trách đã lưu)'
}

export function CrmWorkforceManagers({
  managers,
  options,
  editable,
  busy,
  onSave,
}: {
  managers: WorkforceAssignedManagers | null
  options: WorkforceOptions['managers'] | null
  editable: boolean
  busy: boolean
  onSave: (input: SaveManagersInput) => Promise<boolean>
}) {
  const formId = useId()
  const [editing, setEditing] = useState(false)
  const [search, setSearch] = useState('')
  const [draft, setDraft] = useState<SaveManagersInput>({
    financeOfficerId: '',
    shipManagerId: '',
    operationsManagerId: '',
  })
  const [validationError, setValidationError] = useState('')

  const openEditor = () => {
    setDraft({
      financeOfficerId: managers?.financeOfficerId ?? '',
      shipManagerId: managers?.shipManagerId ?? '',
      operationsManagerId: managers?.operationsManagerId ?? '',
    })
    setSearch('')
    setValidationError('')
    setEditing(true)
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    const check = validateManagerSelection(draft)
    if (!check.valid) {
      setValidationError(check.reason ?? 'Cần chọn đủ 3 người phụ trách khác nhau.')
      return
    }
    setValidationError('')
    const ok = await onSave(draft)
    if (ok) setEditing(false)
  }

  const canEdit = editable && Boolean(options)
  const normalizedSearch = search.trim().toLowerCase()

  return (
    <section
      id="workforce-section-managers"
      aria-label="Người phụ trách chuyến"
      className={styles.sectionBlock}
    >
      <div className={styles.sectionHeader}>
        <div>
          <h3>Người phụ trách chuyến</h3>
          <p className={styles.muted}>Bắt buộc bố trí 3 người khác nhau cho Tài chính, Quản lý tàu và Quản lý vận hành.</p>
        </div>
        {canEdit && !editing && (
          <Button tone="secondary" size="compact" disabled={busy} onClick={openEditor}>
            {managers?.financeOfficerId || managers?.shipManagerId || managers?.operationsManagerId
              ? 'Thay đổi người phụ trách'
              : 'Chọn người phụ trách'}
          </Button>
        )}
      </div>

      {!editing ? (
        <div className={styles.managerGrid}>
          {MANAGER_ROLES.map(role => {
            const assignedId = managers?.[role.key] ?? null
            const candidates = options?.[role.optionKey] ?? []
            return (
              <article key={role.key} className={styles.managerCard}>
                <div className={styles.managerHead}>
                  <span className={styles.muted}>{role.label}</span>
                  <Badge label={assignedId ? 'Đã phân công' : 'Chưa bố trí'} tone={assignedId ? 'success' : 'neutral'} />
                </div>
                <span className={styles.managerName}>{personName(assignedId, candidates)}</span>
              </article>
            )
          })}
        </div>
      ) : (
        <form onSubmit={e => void handleSubmit(e)} className={styles.pickerBox} noValidate>
          <Field htmlFor={`${formId}-manager-search`} label="Lọc nhanh ứng viên theo họ tên">
            <input
              id={`${formId}-manager-search`}
              type="search"
              value={search}
              disabled={busy}
              placeholder="Nhập họ tên để lọc danh sách ứng viên…"
              onChange={e => setSearch(e.target.value)}
            />
          </Field>

          <div className={styles.managerGrid}>
            {MANAGER_ROLES.map(role => {
              const selectId = `${formId}-${role.key}`
              const allCandidates = options?.[role.optionKey] ?? []
              const currentValue = draft[role.key]
              const visibleCandidates = normalizedSearch
                ? allCandidates.filter(
                    person =>
                      person.userId === currentValue
                      || person.fullName.toLowerCase().includes(normalizedSearch),
                  )
                : allCandidates
              const otherSelected = new Set(
                MANAGER_ROLES.filter(r => r.key !== role.key).map(r => draft[r.key]).filter(Boolean),
              )
              return (
                <Field key={role.key} htmlFor={selectId} label={role.label}>
                  <select
                    id={selectId}
                    value={currentValue}
                    disabled={busy}
                    onChange={e => {
                      setDraft(prev => ({ ...prev, [role.key]: e.target.value }))
                      setValidationError('')
                    }}
                  >
                    <option value="">-- Chọn {role.label.toLowerCase()} --</option>
                    {visibleCandidates.map(person => (
                      <option key={person.userId} value={person.userId} disabled={otherSelected.has(person.userId)}>
                        {person.fullName}{otherSelected.has(person.userId) ? ' (đã chọn ở vai trò khác)' : ''}
                      </option>
                    ))}
                  </select>
                </Field>
              )
            })}
          </div>

          {validationError && <Notice tone="warning" title="Chưa thể lưu người phụ trách"><p>{validationError}</p></Notice>}

          <div className={styles.actionsRow}>
            <span className={styles.muted}>Lưu đồng thời cả 3 người phụ trách trong một thao tác.</span>
            <div className={styles.btnGroup}>
              <Button type="button" tone="secondary" size="compact" disabled={busy} onClick={() => setEditing(false)}>Hủy</Button>
              <Button type="submit" tone="primary" size="compact" busy={busy} disabled={busy}>Lưu 3 người phụ trách</Button>
            </div>
          </div>
        </form>
      )}
    </section>
  )
}
