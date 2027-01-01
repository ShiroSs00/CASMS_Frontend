import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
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
  currentAssignedUserId?: string | null
  onSelect?: (candidate: AssignmentCandidate) => void
  onSelectionInvalidated?: () => void
  renderRowAction?: (candidate: AssignmentCandidate) => ReactNode
  pageSize?: number
}

/**
 * Reusable scoped candidate lookup component (P01-D / R4.1-04).
 * Enforces strict role match, sequence guard against stale responses, and locks rows while loading.
 */
export function AssignmentCandidatePicker({
  allowedRoles,
  selectedId = null,
  currentAssignedUserId = null,
  onSelect,
  onSelectionInvalidated,
  renderRowAction,
  pageSize = DEFAULT_PAGE_SIZE,
}: AssignmentCandidatePickerProps) {
  const initialRole: AssignmentTargetRole | 'ALL' | null =
    allowedRoles.length > 1 ? 'ALL' : (allowedRoles[0] ?? null)
  const [selectedRole, setSelectedRole] = useState<AssignmentTargetRole | 'ALL' | null>(initialRole)
  const [draftQuery, setDraftQuery] = useState('')
  const [appliedQuery, setAppliedQuery] = useState('')
  const [page, setPage] = useState(0)
  const [reloadTick, setReloadTick] = useState(0)

  const [data, setData] = useState<AssignmentCandidatePage | null>(null)
  const [settledKey, setSettledKey] = useState<string>('')
  const [error, setError] = useState<string | null>(null)
  const requestSeqRef = useRef(0)
  const onInvalidatedRef = useRef(onSelectionInvalidated)
  useEffect(() => {
    onInvalidatedRef.current = onSelectionInvalidated
  }, [onSelectionInvalidated])

  const rolesKey = allowedRoles.join(',')

  const activeRole: AssignmentTargetRole | 'ALL' | null =
    selectedRole === 'ALL' && allowedRoles.length > 1
      ? 'ALL'
      : selectedRole && selectedRole !== 'ALL' && allowedRoles.includes(selectedRole)
        ? selectedRole
        : allowedRoles.length > 1
          ? 'ALL'
          : (allowedRoles[0] ?? null)

  // Live debounced search as user types
  useEffect(() => {
    const trimmed = draftQuery.trim()
    if (trimmed === appliedQuery) return
    const timer = window.setTimeout(() => {
      setPage(0)
      setAppliedQuery(trimmed)
      onInvalidatedRef.current?.()
    }, 300)
    return () => window.clearTimeout(timer)
  }, [draftQuery, appliedQuery])

  const requestKey = activeRole ? `${activeRole}|${rolesKey}|${appliedQuery}|${page}|${pageSize}|${reloadTick}` : ''
  const loading = Boolean(activeRole) && settledKey !== requestKey

  useEffect(() => {
    if (!activeRole) return
    const rolesList = rolesKey ? (rolesKey.split(',') as AssignmentTargetRole[]) : []
    const seq = ++requestSeqRef.current
    const controller = new AbortController()
    const loadPromise: Promise<AssignmentCandidatePage> =
      activeRole === 'ALL'
        ? (async () => {
            const neededCount = (page + 1) * pageSize
            const seen = new Set<string>()
            const merged: AssignmentCandidate[] = []
            let totalSum = 0
            // Load enough pages per role to serve the requested combined window accurately
            const perRoleResults = await Promise.all(
              rolesList.map(async role => {
                const fetchSize = Math.min(100, Math.max(pageSize, neededCount))
                const collected: AssignmentCandidate[] = []
                let roleTotal = 0
                let rolePage = 0
                while (collected.length < neededCount) {
                  const p = await listAssignmentCandidates({
                    role,
                    q: appliedQuery,
                    page: rolePage,
                    size: fetchSize,
                    signal: controller.signal,
                  })
                  if (rolePage === 0) roleTotal = p.total
                  collected.push(...p.items)
                  if (p.items.length < fetchSize || collected.length >= p.total) break
                  rolePage += 1
                  if (rolePage >= 20) break
                }
                return { items: collected, total: roleTotal }
              }),
            )
            for (const r of perRoleResults) {
              totalSum += r.total
              for (const item of r.items) {
                if (!seen.has(item.id)) {
                  seen.add(item.id)
                  merged.push(item)
                }
              }
            }
            merged.sort((a, b) => a.username.localeCompare(b.username, 'vi'))
            const start = page * pageSize
            return {
              items: merged.slice(start, start + pageSize),
              total: Math.max(merged.length, totalSum),
              page,
              size: pageSize,
            }
          })()
        : listAssignmentCandidates({
            role: activeRole,
            q: appliedQuery,
            page,
            size: pageSize,
            signal: controller.signal,
          })

    loadPromise
      .then(result => {
        if (controller.signal.aborted || seq !== requestSeqRef.current) return
        setData(result)
        setError(null)
        setSettledKey(requestKey)
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== requestSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setData(null)
        setError(
          err instanceof CleanCoreApiError
            ? err.message
            : 'Không thể tải danh sách nhân viên phân công.',
        )
        setSettledKey(requestKey)
        onInvalidatedRef.current?.()
      })
    return () => controller.abort()
  }, [activeRole, rolesKey, appliedQuery, page, pageSize, requestKey])

  if (!activeRole) {
    return (
      <Notice tone="error" title="Không có quyền tra cứu nhân viên">
        Vai trò hiện tại không có quyền tra cứu danh sách nhân sự phân công.
      </Notice>
    )
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = draftQuery.trim()
    setDraftQuery(trimmed)
    setPage(0)
    setAppliedQuery(trimmed)
    onSelectionInvalidated?.()
  }

  function handleReset() {
    setDraftQuery('')
    setAppliedQuery('')
    setPage(0)
    onSelectionInvalidated?.()
  }

  function handleSelectCandidate(candidate: AssignmentCandidate) {
    if (loading || !onSelect) return
    const roleAllowed = activeRole === 'ALL'
      ? allowedRoles.some(r => r === candidate.role)
      : candidate.role === activeRole
    if (!candidate.eligible || !roleAllowed) {
      setError('Danh sách nhân sự chưa khớp vai trò đã chọn. Vui lòng tải lại.')
      onSelectionInvalidated?.()
      return
    }
    if (!data?.items.some(item => item.id === candidate.id && (activeRole === 'ALL' ? allowedRoles.some(r => r === item.role) : item.role === activeRole) && item.eligible)) {
      setError('Lựa chọn không còn nằm trong danh sách hợp lệ. Vui lòng chọn lại.')
      onSelectionInvalidated?.()
      return
    }
    onSelect(candidate)
  }

  const total = data?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / pageSize))

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <ListFilters
        label="Bộ lọc nhân viên phân công"
        onSubmit={handleSubmit}
        actions={
          <>
            <Button type="submit" tone="secondary" autoWidth disabled={loading}>
              Tìm kiếm
            </Button>
            {(appliedQuery || draftQuery) && (
              <Button type="button" tone="text" autoWidth onClick={handleReset}>
                Đặt lại
              </Button>
            )}
          </>
        }
      >
        {allowedRoles.length > 1 ? (
          <Field htmlFor="cc-candidate-role" label="Vai trò cần tìm">
            <select
              id="cc-candidate-role"
              style={{ minWidth: 'min(300px, 100%)' }}
              value={activeRole}
              onChange={e => {
                setSelectedRole(e.target.value as AssignmentTargetRole | 'ALL')
                setPage(0)
                setError(null)
                onSelectionInvalidated?.()
              }}
            >
              <option value="ALL">Tất cả vai trò</option>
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
              style={{ minWidth: 'min(300px, 100%)' }}
              type="text"
              readOnly
              value={CLEAN_CORE_ROLE_LABELS[activeRole as AssignmentTargetRole]}
            />
          </Field>
        )}

        <Field htmlFor="cc-candidate-search" label="Tìm theo tên đăng nhập">
          <input
            id="cc-candidate-search"
            type="search"
            placeholder="Nhập tên đăng nhập nhân viên…"
            value={draftQuery}
            onChange={e => setDraftQuery(e.target.value)}
          />
        </Field>
      </ListFilters>

      {error && (
        <Notice tone="error" title="Không thể tải danh sách nhân viên">
          <p style={{ margin: '0 0 8px' }}>{error}</p>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
            Thử lại
          </Button>
        </Notice>
      )}

      {loading && !data && <Loading label="Đang tải danh sách nhân viên…" />}

      {!loading && !error && data && data.items.length === 0 && (
        <Empty
          title={
            appliedQuery
              ? activeRole === 'ALL'
                ? `Không tìm thấy nhân viên "${appliedQuery}" trong các vai trò được phép`
                : `Không tìm thấy nhân viên "${appliedQuery}" thuộc vai trò ${CLEAN_CORE_ROLE_LABELS[activeRole]}`
              : 'Chưa có nhân viên phù hợp vai trò này'
          }
        >
          <div style={{ marginTop: '10px', display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'center' }}>
            {appliedQuery && activeRole !== 'ALL' && allowedRoles.length > 1 && (
              <Button
                type="button"
                tone="primary"
                autoWidth
                onClick={() => {
                  setSelectedRole('ALL')
                  setPage(0)
                  onSelectionInvalidated?.()
                }}
              >
                Tìm “{appliedQuery}” ở tất cả vai trò
              </Button>
            )}
            {appliedQuery && (
              <Button type="button" tone="secondary" autoWidth onClick={handleReset}>
                Xóa từ khóa tìm kiếm
              </Button>
            )}
            {page > 0 && (
              <Button type="button" tone="secondary" autoWidth onClick={() => setPage(0)}>
                Về trang đầu
              </Button>
            )}
          </div>
        </Empty>
      )}

      {!error && data && data.items.length > 0 && (
        <>
          <DataTable
            label="Danh sách nhân viên phân công"
            headers={onSelect || renderRowAction ? ['Tên đăng nhập', 'Vai trò', 'Trạng thái vai trò', 'Thao tác'] : ['Tên đăng nhập', 'Vai trò', 'Trạng thái vai trò']}
            compact
            stickyLastColumn={Boolean(onSelect || renderRowAction)}
          >
            {data.items.map(candidate => {
              const isSelected = selectedId === candidate.id
              const isCurrentAssignee = Boolean(currentAssignedUserId && currentAssignedUserId === candidate.id)
              const roleMatched = activeRole === 'ALL'
                ? allowedRoles.some(r => r === candidate.role)
                : candidate.role === activeRole
              const selectable = candidate.eligible && roleMatched && !loading && !isCurrentAssignee
              const rowBg = isSelected
                ? 'color-mix(in srgb, var(--brand-teal, #0e6b7a) 10%, var(--surface-default, #ffffff))'
                : isCurrentAssignee
                  ? 'color-mix(in srgb, var(--success, #167347) 6%, var(--surface-default, #ffffff))'
                  : undefined
              return (
                <tr key={candidate.id} style={rowBg ? { background: rowBg } : undefined}>
                  <td>
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
                      <strong>{candidate.username}</strong>
                      {isCurrentAssignee && <Badge label="Đang phụ trách" tone="info" />}
                      {isSelected && !isCurrentAssignee && <Badge label="Đang chọn" tone="success" />}
                    </div>
                  </td>
                  <td style={{ whiteSpace: 'normal', minWidth: '180px' }}>{CLEAN_CORE_ROLE_LABELS[candidate.role]}</td>
                  <td>
                    <Badge
                      label={candidate.eligible ? 'Phù hợp vai trò' : 'Không đủ điều kiện'}
                      tone={candidate.eligible ? 'success' : 'warning'}
                    />
                  </td>
                  {(onSelect || renderRowAction) && (
                    <td style={{ textAlign: 'right' }}>
                      {renderRowAction ? (
                        renderRowAction(candidate)
                      ) : (
                        <Button
                          type="button"
                          tone={isSelected ? 'primary' : 'secondary'}
                          size="compact"
                          autoWidth
                          aria-pressed={isSelected}
                          disabled={!selectable}
                          onClick={() => handleSelectCandidate(candidate)}
                        >
                          {isCurrentAssignee ? 'Đang phụ trách' : isSelected ? '✓ Đã chọn' : 'Chọn nhân viên'}
                        </Button>
                      )}
                    </td>
                  )}
                </tr>
              )
            })}
          </DataTable>

          <ListFooter
            summary={`Hiển thị ${data.items.length} / ${total} nhân viên${loading ? ' (đang cập nhật…)' : ''}`}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Button
                type="button"
                tone="secondary"
                size="compact"
                autoWidth
                disabled={page <= 0 || loading}
                onClick={() => {
                  setPage(p => Math.max(0, p - 1))
                  onSelectionInvalidated?.()
                }}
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
                onClick={() => {
                  setPage(p => p + 1)
                  onSelectionInvalidated?.()
                }}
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
