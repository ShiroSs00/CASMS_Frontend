import { useCallback, useMemo, useRef, useState } from 'react'
import { useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, Empty, Field, Loading, Modal, Notice } from '@/shared/ui'
import { HrPagination } from '@/shared/ui/HrPagination'
import { cruiseStaffApi, type CruiseStaffOptions } from '../api/cruise-staff-api'
import { displayEmployeeIdentityWithSecondary } from './employee-identity'
import { candidateStatusCopy, staffingApi, staffingError } from './staffing-api'
import styles from './HrStaffingDetail.module.css'

const PAGE_SIZE = 8

export function HrShiftCandidateModal({
  cruiseId,
  revision,
  kind,
  resourceId,
  definitionId,
  shiftName,
  windowLabel,
  missingCount,
  options,
  onClose,
  onChanged,
}: {
  cruiseId: string
  revision: number
  kind: 'ONBOARD' | 'SHORE'
  resourceId: string
  definitionId: string
  shiftName: string
  windowLabel: string
  missingCount: number
  options: CruiseStaffOptions | null | undefined
  onClose: () => void
  onChanged: () => void
}) {
  const access = useSessionAccess()
  const candidatesQuery = useReadQuery(
    `hr-shift-candidates:${access.userId}:${cruiseId}:${revision}:${kind}:${resourceId}`,
    useCallback(
      signal => staffingApi.candidates(cruiseId, kind, resourceId, signal),
      [cruiseId, kind, resourceId],
    ),
  )

  const [searchQuery, setSearchQuery] = useState('')
  const [page, setPage] = useState(1)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const lock = useRef(false)

  const candidates = useMemo(() => candidatesQuery.data ?? [], [candidatesQuery.data])
  const candidateIds = useMemo(() => new Set(candidates.map(c => c.userId)), [candidates])

  const combinedList = useMemo(() => {
    const onCruise = candidates.map(c => ({
      userId: c.userId,
      username: c.username,
      fullName: c.fullName,
      source: 'cruise' as const,
      status: c.status,
    }))
    const external = (options?.users ?? [])
      .filter(u => u.allowedRoles.includes('ONBOARD_STAFF') && !candidateIds.has(u.userId))
      .map(u => ({
        userId: u.userId,
        username: u.username,
        fullName: u.fullName,
        source: 'external' as const,
        status: 'EXTERNAL' as const,
      }))
    return [...onCruise, ...external]
  }, [candidates, options, candidateIds])

  const normalizedQuery = searchQuery.trim().toLocaleLowerCase('vi')
  const filtered = useMemo(() => {
    if (!normalizedQuery) return combinedList
    return combinedList.filter(item => {
      const info = displayEmployeeIdentityWithSecondary(item)
      return [info.primary, info.secondary ?? '', item.username]
        .some(value => value.toLocaleLowerCase('vi').includes(normalizedQuery))
    })
  }, [combinedList, normalizedQuery])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const paged = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  async function runAction(userId: string, operation: () => Promise<unknown>, closeOnSuccess = false) {
    if (lock.current) return
    lock.current = true
    setBusyId(userId)
    setError('')
    try {
      await operation()
      candidatesQuery.retry()
      onChanged()
      if (closeOnSuccess) onClose()
    } catch (cause) {
      if (mutationOutcomeUnknown(cause)) {
        setError('Chưa xác nhận được kết quả từ máy chủ. Đang tải lại để đối chiếu.')
        candidatesQuery.retry()
        onChanged()
      } else {
        setError(staffingError(cause))
      }
    } finally {
      lock.current = false
      setBusyId(null)
    }
  }

  return (
    <Modal
      title="Phân công ca hoạt động / tour bờ"
      busy={Boolean(busyId)}
      onClose={() => { if (!busyId) onClose() }}
      footer={
        <Button tone="secondary" disabled={Boolean(busyId)} data-overlay-dismiss onClick={onClose}>
          Đóng
        </Button>
      }
    >
      <div className={styles.modalBody}>
        <div className={styles.modalContext}>
          <strong>{shiftName}</strong>
          <div className={styles.modalContextMeta}>
            <span>{kind === 'SHORE' ? 'Tour trên bờ' : 'Hoạt động trên tàu'}</span>
            {windowLabel && <span>{windowLabel}</span>}
            {missingCount > 0 && <span>Còn thiếu: {missingCount} người</span>}
          </div>
        </div>

        {error && (
          <Notice tone="error" title="Chưa hoàn tất thao tác" role="alert">
            {error}
          </Notice>
        )}

        {candidatesQuery.loading ? (
          <Loading label="Đang tải danh sách nhân viên…" />
        ) : candidatesQuery.error ? (
          <Notice tone="error" title="Chưa tải được danh sách nhân viên">
            <p>{staffingError(candidatesQuery.error)}</p>
            <Button tone="secondary" size="compact" autoWidth onClick={candidatesQuery.retry}>
              Thử lại
            </Button>
          </Notice>
        ) : combinedList.length === 0 ? (
          <Empty title="Chưa có nhân viên phục vụ phù hợp cho ca này" />
        ) : (
          <>
            {combinedList.length > PAGE_SIZE && (
              <Field htmlFor="hr-shift-candidate-search" label="Tìm kiếm nhân viên">
                <input
                  id="hr-shift-candidate-search"
                  type="search"
                  placeholder="Tìm theo họ tên hoặc email…"
                  value={searchQuery}
                  disabled={Boolean(busyId)}
                  onChange={event => {
                    setSearchQuery(event.target.value)
                    setPage(1)
                  }}
                />
              </Field>
            )}

            {filtered.length === 0 ? (
              <Empty title="Không tìm thấy nhân viên khớp từ khóa" />
            ) : (
              <>
                <ul className={styles.candidateList} aria-label="Danh sách nhân viên cho ca làm việc">
                  {paged.map(person => {
                    const info = displayEmployeeIdentityWithSecondary(person)
                    const isBusy = busyId === person.userId
                    return (
                      <li key={person.userId} className={styles.candidateOption} style={{ justifyContent: 'space-between', cursor: 'default' }}>
                        <div className={styles.candidateInfo}>
                          <span className={styles.candidateName}>{info.primary}</span>
                          <span className={styles.candidateSub}>
                            {[
                              info.secondary,
                              person.source === 'external'
                                ? 'Chưa gán vào chuyến'
                                : candidateStatusCopy[person.status],
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </div>
                        {person.source === 'cruise' && person.status === 'AVAILABLE' ? (
                          <Button
                            size="compact"
                            autoWidth
                            busy={isBusy}
                            disabled={Boolean(busyId)}
                            onClick={() =>
                              void runAction(
                                person.userId,
                                () => staffingApi.assignShift(cruiseId, person.userId, kind, resourceId),
                                true,
                              )
                            }
                          >
                            Phân ca
                          </Button>
                        ) : person.source === 'cruise' && person.status === 'MISSING_QUALIFICATION' ? (
                          <Button
                            tone="secondary"
                            size="compact"
                            autoWidth
                            busy={isBusy}
                            disabled={Boolean(busyId)}
                            onClick={() =>
                              void runAction(
                                person.userId,
                                () => staffingApi.grantQualification(person.userId, kind, definitionId),
                                false,
                              )
                            }
                          >
                            Cho phép phụ trách
                          </Button>
                        ) : person.source === 'external' ? (
                          <Button
                            tone="secondary"
                            size="compact"
                            autoWidth
                            busy={isBusy}
                            disabled={Boolean(busyId)}
                            onClick={() =>
                              void runAction(
                                person.userId,
                                () =>
                                  cruiseStaffApi.assign(cruiseId, {
                                    userId: person.userId,
                                    roleInCruise: 'ONBOARD_STAFF',
                                    notes: '',
                                  }),
                                false,
                              )
                            }
                          >
                            Thêm vào chuyến
                          </Button>
                        ) : (
                          <Badge label={candidateStatusCopy[person.status]} tone="neutral" />
                        )}
                      </li>
                    )
                  })}
                </ul>

                <HrPagination
                  page={safePage}
                  pageSize={PAGE_SIZE}
                  totalItems={filtered.length}
                  itemLabel="nhân viên"
                  ariaLabel="Phân trang danh sách nhân viên cho ca"
                  onPageChange={setPage}
                />
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}
