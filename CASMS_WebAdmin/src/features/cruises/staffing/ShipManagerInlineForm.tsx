import { useCallback, useMemo, useRef, useState } from 'react'
import { useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Button, Empty, Field, Loading, Notice } from '@/shared/ui'
import { EmployeeAvatar } from '@/shared/ui/EmployeeAvatar'
import { HrPagination } from '@/shared/ui/HrPagination'
import { cruiseStaffApi } from '../api/cruise-staff-api'
import { displayEmployeeIdentityWithSecondary } from './employee-identity'
import { staffingError, type StaffingRequest } from './staffing-api'
import styles from './HrStaffingDetail.module.css'

const PAGE_SIZE = 8

export function ShipManagerInlineForm({
  cruise,
  onAssigned,
}: {
  cruise: Pick<StaffingRequest, 'cruiseId' | 'cruiseName' | 'cruiseCode'>
  onAssigned: (summary: string) => void
}) {
  const access = useSessionAccess()
  const optionsQuery = useReadQuery(
    `ship-manager-inline-options:${access.userId}:${cruise.cruiseId}`,
    useCallback(signal => cruiseStaffApi.options(cruise.cruiseId, signal), [cruise.cruiseId]),
  )

  const [selectedUserId, setSelectedUserId] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [page, setPage] = useState(1)
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)

  const candidates = useMemo(
    () => (optionsQuery.data?.users ?? []).filter(user => user.allowedRoles.includes('SHIP_MANAGER')),
    [optionsQuery.data],
  )

  const duplicateNames = useMemo(() => {
    const counts = new Map<string, number>()
    for (const u of candidates) {
      const info = displayEmployeeIdentityWithSecondary(u)
      const norm = info.primary.toLocaleLowerCase('vi')
      counts.set(norm, (counts.get(norm) ?? 0) + 1)
    }
    const dups = new Set<string>()
    for (const [k, count] of counts) {
      if (count > 1) dups.add(k)
    }
    return dups
  }, [candidates])

  const normalizedSearch = searchQuery.trim().toLocaleLowerCase('vi')
  const visibleCandidates = useMemo(() => {
    if (!normalizedSearch) return candidates
    return candidates.filter(user => {
      const info = displayEmployeeIdentityWithSecondary(user)
      return [info.primary, info.secondary ?? '', user.username]
        .some(value => value.toLocaleLowerCase('vi').includes(normalizedSearch))
    })
  }, [candidates, normalizedSearch])

  const totalPages = Math.max(1, Math.ceil(visibleCandidates.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pagedCandidates = visibleCandidates.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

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
        setError('Chưa xác nhận được kết quả từ máy chủ. Hệ thống đang tải lại danh sách để đối chiếu.')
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
    <section className={styles.inlineFormCard} aria-labelledby="inline-sm-heading">
      <div className={styles.sectionHeader}>
        <h2 id="inline-sm-heading" className={styles.sectionTitle}>Phân công Quản lý tàu</h2>
        {!optionsQuery.loading && !optionsQuery.error && (
          <span className={styles.sectionMeta}>{candidates.length} ứng viên phù hợp</span>
        )}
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
          <p>Hiện chưa có tài khoản nào có vai trò Quản lý tàu khả dụng cho chuyến khởi hành này.</p>
        </Empty>
      ) : (
        <div className={styles.inlineFormBody}>
          {candidates.length > PAGE_SIZE && (
            <Field htmlFor="inline-sm-search" label="Tìm nhân viên">
              <input
                id="inline-sm-search"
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

          {visibleCandidates.length === 0 ? (
            <Empty title="Không tìm thấy Quản lý tàu khớp từ khóa" />
          ) : (
            <>
              <ul className={styles.candidateList} role="radiogroup" aria-label="Danh sách Quản lý tàu phù hợp">
                {pagedCandidates.map(user => {
                  const info = displayEmployeeIdentityWithSecondary(user)
                  const checked = selectedUserId === user.userId
                  const needDisambiguation = !info.hasProfileName || duplicateNames.has(info.primary.toLocaleLowerCase('vi'))
                  return (
                    <li key={user.userId}>
                      <label className={`${styles.candidateOption} ${checked ? styles.candidateOptionSelected : ''}`}>
                        <input
                          type="radio"
                          name={`inline-sm-${cruise.cruiseId}`}
                          value={user.userId}
                          checked={checked}
                          disabled={busy}
                          onChange={() => {
                            setSelectedUserId(user.userId)
                            if (error) setError('')
                          }}
                        />
                        <EmployeeAvatar name={info.primary} userId={user.userId} size="md" />
                        <div className={styles.candidateInfo}>
                          <span className={styles.candidateName}>{info.primary}</span>
                          {needDisambiguation && info.secondary && (
                            <span className={styles.candidateSub}>{info.secondary}</span>
                          )}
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
                ariaLabel="Phân trang Quản lý tàu"
                onPageChange={setPage}
              />
            </>
          )}

          <Field htmlFor="inline-sm-notes" label="Ghi chú (không bắt buộc)">
            <textarea
              id="inline-sm-notes"
              className={styles.compactTextarea}
              rows={2}
              maxLength={500}
              placeholder="Ghi chú bàn giao nếu cần…"
              value={notes}
              disabled={busy}
              onChange={event => setNotes(event.target.value)}
            />
          </Field>

          <div className={styles.inlineFormActions}>
            <Button
              busy={busy}
              disabled={busy || !selectedCandidate || optionsQuery.loading || optionsQuery.refreshing || Boolean(optionsQuery.error)}
              onClick={() => void handleConfirm()}
            >
              {busy ? 'Đang phân công…' : 'Xác nhận phân công'}
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
