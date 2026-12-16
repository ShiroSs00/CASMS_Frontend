import { useEffect, useState, type FormEvent } from 'react'
import {
  Badge,
  Button,
  DataTable,
  Empty,
  Field,
  ListFilters,
  ListFooter,
  Loading,
  Notice,
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { CLEAN_CORE_ROLE_LABELS } from '@/shared/api/clean-core-roles'
import {
  listAssignmentCandidates,
  type AssignmentCandidate,
  type AssignmentCandidatePage,
  type AssignmentTargetRole,
} from './assignment-candidates-api'

const DEFAULT_PAGE_SIZE = 20

export type AssignmentCandidatePickerProps = {
  allowedRoles: readonly AssignmentTargetRole[]
  selectedId?: string | null
  onSelect?: (candidate: AssignmentCandidate) => void
  pageSize?: number
}

/**
 * Reusable scoped candidate lookup component (P01-D).
 * Designed for direct reuse in P02 (ship manager handoff) and P03 (cruise manager / ASM / staff assignment).
 */
export function AssignmentCandidatePicker({
  allowedRoles,
  selectedId = null,
  onSelect,
  pageSize = DEFAULT_PAGE_SIZE,
}: AssignmentCandidatePickerProps) {
  const initialRole = allowedRoles[0] ?? null
  const [selectedRole, setSelectedRole] = useState<AssignmentTargetRole | null>(initialRole)
  const [draftQuery, setDraftQuery] = useState('')
  const [appliedQuery, setAppliedQuery] = useState('')
  const [page, setPage] = useState(0)
  const [reloadTick, setReloadTick] = useState(0)

  const [data, setData] = useState<AssignmentCandidatePage | null>(null)
  const [settledKey, setSettledKey] = useState<string>('')
  const [error, setError] = useState<string | null>(null)

  const activeRole =
    selectedRole && allowedRoles.includes(selectedRole) ? selectedRole : allowedRoles[0] ?? null

  const requestKey = activeRole ? `${activeRole}|${appliedQuery}|${page}|${pageSize}|${reloadTick}` : ''
  const loading = Boolean(activeRole) && settledKey !== requestKey

  useEffect(() => {
    if (!activeRole) return
    const controller = new AbortController()
    listAssignmentCandidates({
      role: activeRole,
      q: appliedQuery,
      page,
      size: pageSize,
      signal: controller.signal,
    })
      .then(result => {
        if (!controller.signal.aborted) {
          setData(result)
          setError(null)
          setSettledKey(requestKey)
        }
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setError(
          err instanceof CleanCoreApiError
            ? err.message
            : 'Không thể tải danh sách ứng viên phân công.',
        )
        setSettledKey(requestKey)
      })
    return () => controller.abort()
  }, [activeRole, appliedQuery, page, pageSize, requestKey])

  if (!activeRole) {
    return (
      <Notice tone="error" title="Không có quyền tra cứu ứng viên">
        Vai trò hiện tại không có quyền tra cứu danh sách nhân sự phân công.
      </Notice>
    )
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPage(0)
    setAppliedQuery(draftQuery)
  }

  function handleReset() {
    setDraftQuery('')
    setAppliedQuery('')
    setPage(0)
  }

  const total = data?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / pageSize))

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <ListFilters
        label="Bộ lọc ứng viên phân công"
        onSubmit={handleSubmit}
        actions={
          <>
            <Button type="submit" tone="secondary" autoWidth>
              Tìm kiếm
            </Button>
            {appliedQuery && (
              <Button type="button" tone="text" autoWidth onClick={handleReset}>
                Xóa từ khóa
              </Button>
            )}
          </>
        }
      >
        {allowedRoles.length > 1 ? (
          <Field htmlFor="cc-candidate-role" label="Vai trò cần tìm">
            <select
              id="cc-candidate-role"
              value={activeRole}
              onChange={e => {
                setSelectedRole(e.target.value as AssignmentTargetRole)
                setPage(0)
              }}
            >
              {allowedRoles.map(role => (
                <option key={role} value={role}>
                  {CLEAN_CORE_ROLE_LABELS[role]}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <Field htmlFor="cc-candidate-role-readonly" label="Vai trò cần tìm">
            <input
              id="cc-candidate-role-readonly"
              type="text"
              readOnly
              value={CLEAN_CORE_ROLE_LABELS[activeRole]}
            />
          </Field>
        )}

        <Field htmlFor="cc-candidate-search" label="Tìm theo tên đăng nhập">
          <input
            id="cc-candidate-search"
            type="search"
            placeholder="Nhập tên đăng nhập ứng viên…"
            value={draftQuery}
            onChange={e => setDraftQuery(e.target.value)}
          />
        </Field>
      </ListFilters>

      {error && (
        <Notice tone="error" title="Không thể tải danh sách ứng viên">
          <p style={{ margin: '0 0 8px' }}>{error}</p>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
            Thử lại
          </Button>
        </Notice>
      )}

      {loading && !data && <Loading label="Đang tải danh sách ứng viên…" />}

      {!loading && !error && data && data.items.length === 0 && (
        <Empty
          title={
            appliedQuery
              ? 'Không tìm thấy ứng viên phù hợp từ khóa'
              : 'Chưa có ứng viên đủ điều kiện cho vai trò này'
          }
        >
          {appliedQuery && (
            <div style={{ marginTop: '10px' }}>
              <Button type="button" tone="secondary" autoWidth onClick={handleReset}>
                Xóa từ khóa tìm kiếm
              </Button>
            </div>
          )}
        </Empty>
      )}

      {data && data.items.length > 0 && (
        <>
          <DataTable
            label="Danh sách ứng viên phân công"
            headers={onSelect ? ['Tên đăng nhập', 'Vai trò', 'Điều kiện', ''] : ['Tên đăng nhập', 'Vai trò', 'Điều kiện']}
          >
            {data.items.map(candidate => {
              const isSelected = selectedId === candidate.id
              return (
                <tr key={candidate.id}>
                  <td><strong>{candidate.username}</strong></td>
                  <td>{CLEAN_CORE_ROLE_LABELS[candidate.role]}</td>
                  <td>
                    <Badge
                      label={candidate.eligible ? 'Đủ điều kiện' : 'Chưa đủ điều kiện'}
                      tone={candidate.eligible ? 'success' : 'warning'}
                    />
                  </td>
                  {onSelect && (
                    <td style={{ textAlign: 'right' }}>
                      <Button
                        type="button"
                        tone={isSelected ? 'primary' : 'secondary'}
                        size="compact"
                        autoWidth
                        disabled={!candidate.eligible}
                        onClick={() => onSelect(candidate)}
                      >
                        {isSelected ? 'Đã chọn' : 'Chọn ứng viên'}
                      </Button>
                    </td>
                  )}
                </tr>
              )
            })}
          </DataTable>

          <ListFooter
            summary={`Hiển thị ${data.items.length} / ${total} ứng viên${loading ? ' (đang cập nhật…)' : ''}`}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Button
                type="button"
                tone="secondary"
                size="compact"
                autoWidth
                disabled={page <= 0 || loading}
                onClick={() => setPage(p => Math.max(0, p - 1))}
              >
                Trang trước
              </Button>
              <span style={{ fontSize: '0.875rem', color: 'var(--muted, #506777)', fontVariantNumeric: 'tabular-nums' }}>
                Trang {page + 1} / {totalPages}
              </span>
              <Button
                type="button"
                tone="secondary"
                size="compact"
                autoWidth
                disabled={page + 1 >= totalPages || loading}
                onClick={() => setPage(p => p + 1)}
              >
                Trang sau
              </Button>
            </div>
          </ListFooter>
        </>
      )}
    </div>
  )
}
