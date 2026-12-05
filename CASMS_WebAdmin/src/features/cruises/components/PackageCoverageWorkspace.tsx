import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { serviceTypes } from '@/shared/i18n/service-labels'
import { Badge, Button, DataTable, Empty, Field, Loading, Notice, Panel } from '@/shared/ui'
import {
  packageCoverage,
  supplementPackageCoverage,
  type CoverageItem,
  type SupplementResult,
} from '../api/plan-packages'

const PAGE_SIZE = 10

type StatusFilter = 'ALL' | 'MISSING' | 'PLANNED' | 'INVALID' | 'OPTIONAL'

const statusLabels: Record<CoverageItem['status'], string> = {
  PLANNED: 'Đã lập kế hoạch',
  MISSING: 'Còn thiếu',
  INVALID: 'Không hoạt động',
}

const statusTones: Record<CoverageItem['status'], 'success' | 'warning' | 'error'> = {
  PLANNED: 'success',
  MISSING: 'warning',
  INVALID: 'error',
}

function describeCoverageError(err: unknown): {
  title: string
  message: string
  retryable: boolean
  detail: string | null
} {
  if (err instanceof ApiError) {
    const parts = [err.status ? `HTTP ${err.status}` : null, err.code ?? null].filter(Boolean)
    const detail = parts.length > 0 ? parts.join(' · ') : null
    if (err.status === 403) {
      return {
        title: 'Chưa có quyền đối chiếu dịch vụ theo gói dự kiến',
        message: 'Tài khoản chưa được phân quyền hoặc chưa nhận phân công chuẩn bị cho chuyến này. Liên hệ Quản lý lịch trình nếu cần cấp phạm vi xử lý.',
        retryable: false,
        detail,
      }
    }
    if (err.status === 404) {
      return {
        title: 'Không tìm thấy chuyến khởi hành',
        message: 'Chuyến khởi hành không tồn tại hoặc đã bị gỡ khỏi danh sách chuẩn bị.',
        retryable: false,
        detail,
      }
    }
    if (err.status === 409) {
      return {
        title: 'Dữ liệu đối chiếu đã thay đổi',
        message: err.message || 'Phiên bản gói dự kiến hoặc dịch vụ đã thay đổi. Tải lại để lấy trạng thái mới nhất.',
        retryable: true,
        detail,
      }
    }
    if (err.code === 'DECODE_ERROR' || err.status === 502) {
      return {
        title: 'Dữ liệu phản hồi không đúng định dạng',
        message: err.message || 'Không đọc được cấu trúc đối chiếu dịch vụ gói dự kiến từ máy chủ.',
        retryable: true,
        detail,
      }
    }
    if (err.status === 0) {
      return {
        title: 'Không thể kết nối máy chủ',
        message: 'Kiểm tra kết nối mạng rồi tải lại mục đối chiếu gói dự kiến. Chương trình hoạt động bên trên vẫn có thể xem bình thường.',
        retryable: true,
        detail,
      }
    }
    if (err.status >= 500) {
      return {
        title: 'Máy chủ gặp sự cố khi đối chiếu gói dự kiến',
        message: 'Chưa thể tải danh sách dịch vụ cần chuẩn bị theo gói dự kiến lúc này. Chương trình hoạt động vẫn giữ nguyên.',
        retryable: true,
        detail,
      }
    }
    return {
      title: 'Chưa đối chiếu được dịch vụ theo gói dự kiến',
      message: err.message || 'Yêu cầu đối chiếu dịch vụ gói chưa hoàn tất.',
      retryable: true,
      detail,
    }
  }
  return {
    title: 'Chưa đối chiếu được dịch vụ theo gói dự kiến',
    message: err instanceof Error ? err.message : 'Không tải được dữ liệu đối chiếu gói dự kiến.',
    retryable: true,
    detail: null,
  }
}

export function PackageCoverageWorkspace({
  cruiseId,
  canSupplement,
  onChanged,
  refreshKey = '',
  onManageLocations,
  focusServiceId,
}: {
  cruiseId: string
  canSupplement: boolean
  focusServiceId?: string
  onChanged?: () => void
  refreshKey?: string
  onManageLocations?: (service: { id: string; name: string }) => void
}) {
  const access = useSessionAccess()
  const query = useReadQuery(
    `package-coverage:${access.userId}:${cruiseId}:${refreshKey}`,
    useCallback(signal => packageCoverage(cruiseId, signal), [cruiseId]),
  )

  const showLocations = Boolean(onManageLocations)
  const locations = useReadQuery(`coverage-locations:${access.userId}:${cruiseId}:${refreshKey}:${showLocations}`, useCallback(signal => showLocations ? apiRequest<{ requests: { serviceId: string; status: string }[] }>(`/cruise/${encodeURIComponent(cruiseId)}/service-locations`, { signal }) : Promise.resolve(null), [cruiseId, showLocations]))
  const locationLabels: Record<string, string> = { PENDING: 'Chờ Quản lý tàu', CONFIRMED: 'Đã ghi nhận đề xuất', RETURNED: 'Cần bổ sung', WITHDRAWN: 'Đã thu hồi' }
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<StatusFilter>('ALL')
  const [page, setPage] = useState(0)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [lastResult, setLastResult] = useState<SupplementResult | null>(null)
  const lock = useRef(false)

  const focusedRow = useRef<HTMLTableRowElement>(null)
  const data = query.data
  useEffect(() => {
    if (focusServiceId && data && !query.stale) focusedRow.current?.focus()
  }, [data, focusServiceId, query.stale])
  const allItems = useMemo<CoverageItem[]>(
    () => (data ? [...data.requiredItems, ...data.optionalItems] : []),
    [data],
  )

  const rowErrorMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const err of lastResult?.rowErrors ?? []) {
      map.set(err.serviceId, err.message)
    }
    return map
  }, [lastResult])

  const filtered = useMemo(() => {
    const kw = search.trim().toLowerCase()
    return allItems.filter(item => {
      if (filter === 'OPTIONAL' && item.group !== 'OPTIONAL') return false
      if (filter === 'MISSING' && !(item.group === 'REQUIRED' && item.status === 'MISSING')) return false
      if (filter === 'PLANNED' && item.status !== 'PLANNED') return false
      if (filter === 'INVALID' && item.status !== 'INVALID') return false
      if (kw) {
        const hay = `${item.serviceName} ${item.sourceTemplateNames.join(' ')}`.toLowerCase()
        if (!hay.includes(kw)) return false
      }
      return true
    }).sort((a, b) => Number(b.serviceId === focusServiceId) - Number(a.serviceId === focusServiceId))
  }, [allItems, filter, focusServiceId, search])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages - 1)
  const pageItems = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE)

  const selectableOnPage = pageItems.filter(item => item.status === 'MISSING')
  const allPageSelected = selectableOnPage.length > 0
    && selectableOnPage.every(item => selectedIds.includes(item.serviceId))

  function toggleOne(serviceId: string) {
    setSelectedIds(prev => (
      prev.includes(serviceId) ? prev.filter(id => id !== serviceId) : [...prev, serviceId]
    ))
  }

  function togglePage() {
    const ids = selectableOnPage.map(item => item.serviceId)
    if (allPageSelected) {
      setSelectedIds(prev => prev.filter(id => !ids.includes(id)))
    } else {
      setSelectedIds(prev => [...new Set([...prev, ...ids])])
    }
  }

  async function runSupplement(mode: 'SELECTED' | 'ALL_ELIGIBLE') {
    if (!canSupplement || !data || lock.current || query.loading || query.refreshing || query.error) return
    if (mode === 'SELECTED' && selectedIds.length === 0) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      const result = await supplementPackageCoverage(cruiseId, {
        expectedRevision: data.revision,
        mode,
        serviceIds: mode === 'SELECTED' ? selectedIds : undefined,
      })
      setLastResult(result)
      const addedOrSkipped = new Set([...result.addedServiceIds, ...result.skippedServiceIds])
      setSelectedIds(prev => prev.filter(id => !addedOrSkipped.has(id)))
      query.retry()
      onChanged?.()
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'STALE_REVISION') {
        setError('Dữ liệu phủ dịch vụ gói đã thay đổi. Vui lòng tải lại trước khi bổ sung.')
        query.retry()
      } else {
        setError(cause instanceof Error ? cause.message : 'Chưa bổ sung được dịch vụ gói.')
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  const loadErrorInfo = query.error ? describeCoverageError(query.error) : null

  return (
    <Panel title="Dịch vụ cần chuẩn bị theo gói du thuyền">
      <p style={{ margin: '0 0 var(--space-3, 12px)', fontSize: 'var(--text-sm, 13px)', color: 'var(--muted, #506777)' }}>
        Đối chiếu thống nhất từ cả gói dự kiến và gói du thuyền đã gắn trên chuyến, đồng bộ với kiểm tra thành phần chương trình và điều kiện bàn giao ASM.
      </p>
      {query.loading && !data && <Loading label="Đang đối chiếu dịch vụ bắt buộc từ gói dự kiến…" />}
      {loadErrorInfo && (
        <Notice tone="error" title={loadErrorInfo.title}>
          <p>{loadErrorInfo.message}</p>
          {data && (
            <p>
              Đang hiển thị dữ liệu đã tải trước đó (có thể đã cũ). Các thao tác bổ sung đang tạm khóa cho đến khi tải lại thành công.
            </p>
          )}
          {loadErrorInfo.detail && (
            <details style={{ marginTop: 'var(--space-2, 8px)' }}>
              <summary>Chi tiết kỹ thuật</summary>
              <code>{loadErrorInfo.detail}</code>
            </details>
          )}
          {loadErrorInfo.retryable && (
            <div style={{ marginTop: 'var(--space-2, 8px)' }}>
              <Button tone="secondary" size="compact" autoWidth onClick={() => { setError(''); query.retry() }}>
                Tải lại mục đối chiếu
              </Button>
            </div>
          )}
        </Notice>
      )}
      {error && (
        <Notice tone="error" title="Chưa bổ sung được dịch vụ gói">
          <p>{error}</p>
          <Button tone="secondary" size="compact" autoWidth onClick={() => { setError(''); query.retry() }}>
            Tải lại mục đối chiếu
          </Button>
        </Notice>
      )}

      {data && (!query.loading || Boolean(loadErrorInfo)) && (
        <div style={{ display: 'grid', gap: 'var(--space-4, 16px)' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2, 8px)', alignItems: 'center' }}>
            <Badge label={`Bắt buộc: ${data.summary.requiredCount}`} tone="neutral" />
            <Badge label={`Đã lập: ${data.summary.plannedCount}`} tone="success" />
            <Badge
              label={`Còn thiếu: ${data.summary.missingCount}`}
              tone={data.summary.missingCount > 0 ? 'warning' : 'success'}
            />
            <Badge label={`Tùy chọn: ${data.summary.optionalCount}`} tone="neutral" />
            {data.summary.invalidCount > 0 && (
              <Badge label={`Không hoạt động: ${data.summary.invalidCount}`} tone="error" />
            )}
          </div>

          {lastResult && (
            <Notice
              tone={lastResult.rowErrors.length > 0 ? 'warning' : 'success'}
              title="Kết quả bổ sung dịch vụ gói"
            >
              <p>
                Đã thêm mới: <strong>{lastResult.addedServiceIds.length}</strong> · Đã có sẵn (bỏ qua):{' '}
                <strong>{lastResult.skippedServiceIds.length}</strong> · Lỗi từng dòng:{' '}
                <strong>{lastResult.rowErrors.length}</strong>.
              </p>
            </Notice>
          )}

          {allItems.length === 0 ? (
            <Empty title="Chưa có gói dự kiến hoặc dịch vụ cần đối chiếu">
              <p>Khi Quản lý lịch trình chọn gói dự kiến ở bước lập kế hoạch, danh sách dịch vụ bắt buộc và tùy chọn sẽ hiển thị tại đây. Để kiểm tra quyền lợi từ gói đã gắn lên chuyến, chuyển sang tab Gói du thuyền và giá bán.</p>
            </Empty>
          ) : (
            <>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3, 12px)', alignItems: 'flex-end' }}>
                <Field htmlFor={`pkg-cov-search-${cruiseId}`} label="Tìm dịch vụ hoặc tên gói">
                  <input
                    id={`pkg-cov-search-${cruiseId}`}
                    type="search"
                    placeholder="Tên dịch vụ hoặc mẫu gói…"
                    value={search}
                    onChange={event => { setSearch(event.target.value); setPage(0) }}
                  />
                </Field>
                <Field htmlFor={`pkg-cov-filter-${cruiseId}`} label="Lọc trạng thái">
                  <select
                    id={`pkg-cov-filter-${cruiseId}`}
                    value={filter}
                    onChange={event => { setFilter(event.target.value as StatusFilter); setPage(0) }}
                  >
                    <option value="ALL">Tất cả ({allItems.length})</option>
                    <option value="MISSING">Bắt buộc còn thiếu ({data.summary.missingCount})</option>
                    <option value="PLANNED">Đã lập kế hoạch ({data.summary.plannedCount})</option>
                    <option value="INVALID">Không hoạt động ({data.summary.invalidCount})</option>
                    <option value="OPTIONAL">Nhóm tùy chọn ({data.summary.optionalCount})</option>
                  </select>
                </Field>
                {canSupplement && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2, 8px)' }}>
                    <Button
                      tone="secondary"
                      size="compact"
                      autoWidth
                      disabled={busy || selectedIds.length === 0 || query.refreshing || Boolean(query.error)}
                      onClick={() => void runSupplement('SELECTED')}
                    >
                      Bổ sung đã chọn ({selectedIds.length})
                    </Button>
                    <Button
                      size="compact"
                      autoWidth
                      busy={busy}
                      disabled={busy || data.summary.missingCount === 0 || query.refreshing || Boolean(query.error)}
                      onClick={() => void runSupplement('ALL_ELIGIBLE')}
                    >
                      Bổ sung tất cả dịch vụ còn thiếu ({data.summary.missingCount})
                    </Button>
                  </div>
                )}
              </div>

              {pageItems.length === 0 ? (
                <Empty title="Không có dịch vụ khớp bộ lọc hiện tại" />
              ) : (
                <DataTable
                  label="Bảng phủ dịch vụ gói"
                  headers={canSupplement
                    ? ['Chọn', 'Dịch vụ', 'Phân loại', 'Nhóm gói', 'Gói nguồn', 'Kế hoạch', ...(onManageLocations ? ['Đề nghị bố trí', 'Thao tác'] : [])]
                    : ['Dịch vụ', 'Phân loại', 'Nhóm gói', 'Gói nguồn', 'Kế hoạch', ...(onManageLocations ? ['Đề nghị bố trí', 'Thao tác'] : [])]}
                >
                  {canSupplement && selectableOnPage.length > 0 && (
                    <tr>
                      <td>
                        <input
                          type="checkbox"
                          aria-label="Chọn tất cả dịch vụ còn thiếu trên trang này"
                          checked={allPageSelected}
                          disabled={busy}
                          onChange={togglePage}
                        />
                      </td>
                      <td colSpan={onManageLocations ? 7 : 5}>
                        <small>Chọn nhanh {selectableOnPage.length} dịch vụ còn thiếu trên trang này (lựa chọn được giữ khi chuyển trang).</small>
                      </td>
                    </tr>
                  )}
                  {pageItems.map(item => {
                    const rowError = rowErrorMap.get(item.serviceId)
                    const checked = selectedIds.includes(item.serviceId)
                    return (
                      <tr key={item.serviceId} ref={item.serviceId===focusServiceId?focusedRow:undefined} tabIndex={item.serviceId===focusServiceId?-1:undefined}>
                        {canSupplement && (
                          <td>
                            <input
                              type="checkbox"
                              aria-label={`Chọn ${item.serviceName}`}
                              checked={checked}
                              disabled={busy || item.status !== 'MISSING'}
                              onChange={() => toggleOne(item.serviceId)}
                            />
                          </td>
                        )}
                        <th scope="row">
                          <div>
                            <strong>{item.serviceName}</strong>
                            <div>
                              <small>{item.requiresSchedule ? 'Cần đặt lịch' : 'Phục vụ trực tiếp'}</small>
                            </div>
                            {rowError && (
                              <Notice tone="error" title="Lỗi bổ sung dòng này">
                                {rowError}
                              </Notice>
                            )}
                          </div>
                        </th>
                        <td>{item.serviceType ? (serviceTypes[item.serviceType] ?? item.serviceType) : 'Dịch vụ khác'}</td>
                        <td>
                          <Badge
                            label={item.group === 'REQUIRED' ? 'Bắt buộc' : 'Tùy chọn'}
                            tone={item.group === 'REQUIRED' ? 'warning' : 'neutral'}
                          />
                        </td>
                        <td>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                            {item.sourceTemplateNames.map(name => (
                              <Badge key={name} label={name} tone="neutral" />
                            ))}
                          </div>
                        </td>
                        <td>
                          <Badge label={statusLabels[item.status]} tone={statusTones[item.status]} />
                        </td>
                        {onManageLocations && <>
                          <td>{locations.loading || locations.refreshing ? 'Đang xác minh…' : locations.error ? 'Chưa tải được đề nghị' : (() => { const request = locations.data?.requests.find(row => row.serviceId === item.serviceId); return request ? locationLabels[request.status] ?? 'Chưa xác minh trạng thái' : 'Chưa có đề nghị' })()}</td>
                          <td><Button tone="secondary" size="compact" autoWidth disabled={locations.loading || Boolean(locations.error)} onClick={() => onManageLocations({ id: item.serviceId, name: item.serviceName })}>Mở đề nghị</Button></td>
                        </>}
                      </tr>
                    )
                  })}
                </DataTable>
              )}

              {totalPages > 1 && (
                <div style={{ display: 'flex', gap: 'var(--space-2, 8px)', alignItems: 'center' }}>
                  <span>
                    {filtered.length} dịch vụ · Trang {safePage + 1}/{totalPages}
                  </span>
                  <Button
                    tone="secondary"
                    size="compact"
                    autoWidth
                    disabled={safePage === 0}
                    onClick={() => setPage(p => Math.max(0, p - 1))}
                  >
                    Trang trước
                  </Button>
                  <Button
                    tone="secondary"
                    size="compact"
                    autoWidth
                    disabled={safePage + 1 >= totalPages}
                    onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))}
                  >
                    Trang sau
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </Panel>
  )
}
