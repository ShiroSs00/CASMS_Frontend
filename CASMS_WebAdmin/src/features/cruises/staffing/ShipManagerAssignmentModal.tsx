import { useCallback, useMemo, useRef, useState } from 'react'
import { useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Button, Empty, Field, Loading, Modal, Notice } from '@/shared/ui'
import { cruiseStaffApi } from '../api/cruise-staff-api'
import { displayEmployeeIdentityWithSecondary } from './employee-identity'
import { staffingError, type StaffingRequest } from './staffing-api'
import styles from './HrStaffingWorkspace.module.css'

export type ShipManagerQueueItem = Pick<StaffingRequest, 'cruiseId' | 'cruiseName' | 'cruiseCode'>

export function ShipManagerAssignmentModal({
  cruise,
  onClose,
  onAssigned,
}: {
  cruise: ShipManagerQueueItem
  onClose: () => void
  onAssigned: (assignedLabel: string) => void
}) {
  const access = useSessionAccess()
  const optionsQuery = useReadQuery(
    `ship-manager-modal-options:${access.userId}:${cruise.cruiseId}`,
    useCallback(signal => cruiseStaffApi.options(cruise.cruiseId, signal), [cruise.cruiseId]),
  )

  const [selectedUserId, setSelectedUserId] = useState('')
  const [candidateSearch, setCandidateSearch] = useState('')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)

  const candidates = useMemo(
    () => (optionsQuery.data?.users ?? []).filter(user => user.allowedRoles.includes('SHIP_MANAGER')),
    [optionsQuery.data],
  )

  const normalizedSearch = candidateSearch.trim().toLocaleLowerCase('vi')
  const visibleCandidates = useMemo(() => {
    if (!normalizedSearch) return candidates
    return candidates.filter(user => {
      const info = displayEmployeeIdentityWithSecondary(user)
      return [info.primary, info.secondary ?? '', user.username]
        .some(value => value.toLocaleLowerCase('vi').includes(normalizedSearch))
    })
  }, [candidates, normalizedSearch])

  const selectedCandidate = candidates.find(user => user.userId === selectedUserId)

  async function handleConfirm() {
    if (lock.current || busy || !selectedCandidate || optionsQuery.loading || optionsQuery.refreshing || optionsQuery.error) {
      return
    }
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await cruiseStaffApi.assign(cruise.cruiseId, {
        userId: selectedCandidate.userId,
        roleInCruise: 'SHIP_MANAGER',
        notes: notes.trim(),
      })
      const identity = displayEmployeeIdentityWithSecondary(selectedCandidate)
      onAssigned(`${cruise.cruiseCode} · ${cruise.cruiseName} — ${identity.primary}`)
    } catch (cause) {
      if (mutationOutcomeUnknown(cause)) {
        setError('Chưa xác nhận được kết quả từ máy chủ. Hệ thống đang tải lại danh sách để đối chiếu trước khi thao tác lại.')
        optionsQuery.retry()
      } else {
        setError(staffingError(cause))
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Phân công Quản lý tàu"
      busy={busy}
      protectChanges={Boolean(selectedUserId || notes.trim())}
      onClose={() => { if (!busy) onClose() }}
      footer={
        <>
          <Button tone="secondary" disabled={busy} data-overlay-dismiss onClick={onClose}>
            Hủy
          </Button>
          <Button
            busy={busy}
            disabled={busy || !selectedCandidate || optionsQuery.loading || optionsQuery.refreshing || Boolean(optionsQuery.error)}
            onClick={() => void handleConfirm()}
          >
            {busy ? 'Đang phân công…' : 'Xác nhận phân công'}
          </Button>
        </>
      }
    >
      <div className={styles.modalBody}>
        <div className={styles.cruiseSummary}>
          <strong>{cruise.cruiseName}</strong>
          <span>Mã chuyến: {cruise.cruiseCode}</span>
        </div>

        {error && (
          <Notice tone="error" title="Chưa phân công được Quản lý tàu" role="alert">
            {error}
          </Notice>
        )}

        {optionsQuery.loading ? (
          <Loading label="Đang tải danh sách Quản lý tàu phù hợp…" />
        ) : optionsQuery.error ? (
          <Notice tone="error" title="Chưa tải được danh sách ứng viên">
            <p>{staffingError(optionsQuery.error)}</p>
            <Button tone="secondary" size="compact" autoWidth onClick={optionsQuery.retry}>
              Thử lại
            </Button>
          </Notice>
        ) : candidates.length === 0 ? (
          <Empty title="Chưa có quản lý tàu phù hợp">
            <p>Hiện chưa có tài khoản nào có vai trò Quản lý tàu khả dụng cho chuyến này.</p>
          </Empty>
        ) : (
          <>
            {candidates.length > 5 && (
              <Field htmlFor="ship-manager-candidate-search" label="Tìm kiếm Quản lý tàu">
                <input
                  id="ship-manager-candidate-search"
                  type="search"
                  placeholder="Tìm theo họ tên hoặc tài khoản…"
                  value={candidateSearch}
                  disabled={busy}
                  onChange={event => setCandidateSearch(event.target.value)}
                />
              </Field>
            )}

            <fieldset style={{ border: 0, margin: 0, padding: 0, display: 'grid', gap: '8px' }}>
              <legend style={{ fontSize: 'var(--text-sm, 13px)', fontWeight: 600, color: 'var(--ui-ink)', marginBottom: '4px' }}>
                Chọn Quản lý tàu phụ trách ({candidates.length})
              </legend>
              {visibleCandidates.length === 0 ? (
                <Empty title="Không tìm thấy Quản lý tàu khớp từ khóa" />
              ) : (
                <ul className={styles.candidateList} role="radiogroup" aria-label="Danh sách Quản lý tàu phù hợp">
                  {visibleCandidates.map(user => {
                    const info = displayEmployeeIdentityWithSecondary(user)
                    const checked = selectedUserId === user.userId
                    return (
                      <li key={user.userId}>
                        <label className={`${styles.candidateOption} ${checked ? styles.candidateOptionSelected : ''}`}>
                          <input
                            type="radio"
                            name="ship-manager-candidate"
                            value={user.userId}
                            checked={checked}
                            disabled={busy}
                            onChange={() => {
                              setSelectedUserId(user.userId)
                              if (error) setError('')
                            }}
                          />
                          <div className={styles.candidateMeta}>
                            <span className={styles.candidateName}>{info.primary}</span>
                            {info.secondary && <span className={styles.candidateSub}>{info.secondary}</span>}
                          </div>
                        </label>
                      </li>
                    )
                  })}
                </ul>
              )}
            </fieldset>

            <Field htmlFor="ship-manager-assign-notes" label="Ghi chú phân công (tùy chọn)">
              <textarea
                id="ship-manager-assign-notes"
                rows={2}
                maxLength={500}
                placeholder="Ghi chú bàn giao hoặc lưu ý phụ trách nếu cần…"
                value={notes}
                disabled={busy}
                onChange={event => setNotes(event.target.value)}
              />
            </Field>
          </>
        )}
      </div>
    </Modal>
  )
}
