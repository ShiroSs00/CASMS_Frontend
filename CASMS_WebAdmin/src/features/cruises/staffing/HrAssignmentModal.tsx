import { useMemo, useRef, useState } from 'react'
import { Button, Empty, Field, Loading, Modal, Notice } from '@/shared/ui'
import { EmployeeAvatar } from '@/shared/ui/EmployeeAvatar'
import { HrPagination } from '@/shared/ui/HrPagination'
import { displayEmployeeIdentityWithSecondary } from './employee-identity'
import styles from './HrStaffingDetail.module.css'

const PAGE_SIZE = 8

export type HrCandidateItem = {
  userId: string
  username: string
  fullName?: string | null
  note?: string
}

export function HrAssignmentModal({
  title,
  taskName,
  areaName,
  windowLabel,
  missingCount,
  candidates,
  loading = false,
  loadError,
  onRetryLoad,
  confirmLabel = 'Xác nhận phân công',
  emptyTitle = 'Chưa có nhân viên phù hợp',
  emptyDescription = 'Hiện chưa có ứng viên đủ điều kiện khả dụng cho vị trí này.',
  onClose,
  onConfirm,
}: {
  title: string
  taskName: string
  areaName?: string
  windowLabel?: string
  missingCount?: number
  candidates: readonly HrCandidateItem[]
  loading?: boolean
  loadError?: string
  onRetryLoad?: () => void
  confirmLabel?: string
  emptyTitle?: string
  emptyDescription?: string
  onClose: () => void
  onConfirm: (userId: string) => Promise<void>
}) {
  const [selectedUserId, setSelectedUserId] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [page, setPage] = useState(1)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)

  const duplicateNames = useMemo(() => {
    const counts = new Map<string, number>()
    for (const c of candidates) {
      const info = displayEmployeeIdentityWithSecondary(c)
      const norm = info.primary.toLocaleLowerCase('vi')
      counts.set(norm, (counts.get(norm) ?? 0) + 1)
    }
    const dups = new Set<string>()
    for (const [k, count] of counts) {
      if (count > 1) dups.add(k)
    }
    return dups
  }, [candidates])

  const normalizedQuery = searchQuery.trim().toLocaleLowerCase('vi')
  const visibleCandidates = useMemo(() => {
    if (!normalizedQuery) return candidates
    return candidates.filter(candidate => {
      const info = displayEmployeeIdentityWithSecondary(candidate)
      return [info.primary, info.secondary ?? '', candidate.username]
        .some(value => value.toLocaleLowerCase('vi').includes(normalizedQuery))
    })
  }, [candidates, normalizedQuery])

  const totalPages = Math.max(1, Math.ceil(visibleCandidates.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pagedCandidates = visibleCandidates.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  // Keep selected candidate valid across pagination without auto-selecting
  const selectedCandidate = candidates.find(c => c.userId === selectedUserId)

  async function handleConfirm() {
    if (lock.current || busy || !selectedCandidate || loading || Boolean(loadError)) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await onConfirm(selectedCandidate.userId)
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chưa thể lưu phân công. Vui lòng thử lại.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return (
    <Modal
      title={title}
      busy={busy}
      protectChanges={Boolean(selectedUserId)}
      onClose={() => { if (!busy) onClose() }}
      footer={
        <>
          <Button tone="secondary" disabled={busy} data-overlay-dismiss onClick={onClose}>
            Hủy
          </Button>
          <Button
            busy={busy}
            disabled={busy || !selectedCandidate || loading || Boolean(loadError)}
            onClick={() => void handleConfirm()}
          >
            {busy ? 'Đang phân công…' : confirmLabel}
          </Button>
        </>
      }
    >
      <div className={styles.modalBody}>
        <div className={styles.modalContext}>
          <strong>{taskName}</strong>
          <div className={styles.modalContextMeta}>
            {areaName && <span>Khu vực: {areaName}</span>}
            {windowLabel && <span>Khung giờ: {windowLabel}</span>}
            {typeof missingCount === 'number' && missingCount > 0 && (
              <span>Còn thiếu: {missingCount} người</span>
            )}
          </div>
        </div>

        {error && (
          <Notice tone="error" title="Chưa thể phân công" role="alert">
            {error}
          </Notice>
        )}

        {loading ? (
          <Loading label="Đang tải danh sách ứng viên phù hợp…" />
        ) : loadError ? (
          <Notice tone="error" title="Chưa tải được danh sách ứng viên">
            <p>{loadError}</p>
            {onRetryLoad && (
              <Button tone="secondary" size="compact" autoWidth onClick={onRetryLoad}>
                Thử lại
              </Button>
            )}
          </Notice>
        ) : candidates.length === 0 ? (
          <Empty title={emptyTitle}>
            {emptyDescription ? <p>{emptyDescription}</p> : null}
          </Empty>
        ) : (
          <>
            {candidates.length > PAGE_SIZE && (
              <Field htmlFor="hr-assign-candidate-search" label="Tìm nhân viên">
                <input
                  id="hr-assign-candidate-search"
                  type="search"
                  placeholder="Tìm nhân viên"
                  value={searchQuery}
                  disabled={busy}
                  onChange={event => {
                    setSearchQuery(event.target.value)
                    setPage(1)
                  }}
                />
              </Field>
            )}

            <fieldset style={{ border: 0, margin: 0, padding: 0, display: 'grid', gap: '8px' }}>
              <legend style={{ fontSize: 'var(--text-sm, 13px)', fontWeight: 600, color: 'var(--ui-ink)', marginBottom: '2px' }}>
                Người phụ trách ({candidates.length})
              </legend>
              {visibleCandidates.length === 0 ? (
                <Empty title="Không tìm thấy ứng viên khớp từ khóa" />
              ) : (
                <>
                  <ul className={styles.candidateList} role="radiogroup" aria-label={title}>
                    {pagedCandidates.map(candidate => {
                      const info = displayEmployeeIdentityWithSecondary(candidate)
                      const checked = selectedUserId === candidate.userId
                      const needDisambiguation = !info.hasProfileName || duplicateNames.has(info.primary.toLocaleLowerCase('vi'))
                      const subText = [needDisambiguation ? info.secondary : null, candidate.note].filter(Boolean).join(' · ')
                      return (
                        <li key={candidate.userId}>
                          <label className={`${styles.candidateOption} ${checked ? styles.candidateOptionSelected : ''}`}>
                            <input
                              type="radio"
                              name="hr-assignment-candidate"
                              value={candidate.userId}
                              checked={checked}
                              disabled={busy}
                              onChange={() => {
                                setSelectedUserId(candidate.userId)
                                if (error) setError('')
                              }}
                            />
                            <EmployeeAvatar name={info.primary} userId={candidate.userId} size="md" />
                            <div className={styles.candidateInfo}>
                              <span className={styles.candidateName}>{info.primary}</span>
                              {subText && <span className={styles.candidateSub}>{subText}</span>}
                            </div>
                          </label>
                        </li>
                      )
                    })}
                  </ul>

                  <HrPagination
                    page={safePage}
                    pageSize={PAGE_SIZE}
                    totalItems={visibleCandidates.length}
                    itemLabel="ứng viên"
                    ariaLabel="Phân trang danh sách ứng viên"
                    onPageChange={setPage}
                  />
                </>
              )}
            </fieldset>
          </>
        )}
      </div>
    </Modal>
  )
}
