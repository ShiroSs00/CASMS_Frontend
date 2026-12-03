import { useCallback, useMemo, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import { useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { usePageActivation } from '@/shared/lib/usePageActivation'
import { Badge, Button, DataTable, Empty, Field, Loading, Notice, PageHeader } from '@/shared/ui'
import { HrPagination } from '@/shared/ui/HrPagination'
import { CruiseFrame } from '../components/CruiseUI'
import { staffingApi, staffingError } from './staffing-api'
import {
  buildHrCruiseRows,
  describeTrackingRow,
  formatHrDateTime,
  hrCruiseFilterLabels,
  type HrCruiseFilter,
  type HrCruiseRow,
} from './hr-staffing-model'
import { ShipManagerAssignmentModal } from './ShipManagerAssignmentModal'
import { StaffingDetail } from './StaffingInboxPage'
import styles from './HrStaffingWorkspace.module.css'
import detailStyles from './HrStaffingDetail.module.css'

const PAGE_SIZE_OPTIONS = [10, 20, 50] as const

const FILTER_OPTIONS: readonly HrCruiseFilter[] = [
  'ALL',
  'NEEDS_ASSIGNMENT',
  'NEEDS_REVIEW',
  'WAITING_OTHERS',
  'APPROVED',
]

function initialFilterFromLegacyTab(tabParam: string | null): HrCruiseFilter {
  if (tabParam === 'ship-manager' || tabParam === 'assign') return 'NEEDS_ASSIGNMENT'
  if (tabParam === 'tracking') return 'WAITING_OTHERS'
  return 'ALL'
}

export function HrStaffingWorkspace() {
  const access = useSessionAccess()
  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()

  const inbox = useReadQuery(`staffing-inbox:${access.userId}`, staffingApi.inbox)
  const pipeline = useReadQuery(`staffing-pipeline:${access.userId}`, staffingApi.pipeline)
  const shipManagerQueue = useReadQuery(
    `ship-manager-needed:${access.userId}`,
    staffingApi.cruisesWithoutShipManager,
  )

  // Preserved list state across list <-> detail navigation
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<HrCruiseFilter>(() =>
    initialFilterFromLegacyTab(searchParams.get('tab')),
  )
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<number>(10)
  const [savedBanner, setSavedBanner] = useState('')
  const [lastReviewedId, setLastReviewedId] = useState('')
  const [assignShipManagerOpen, setAssignShipManagerOpen] = useState(false)

  const selectedCruiseId = searchParams.get('cruiseId') ?? ''
  const selectedRequestId = searchParams.get('requestId') ?? ''

  const retryInbox = inbox.retry
  const retryPipeline = pipeline.retry
  const retryShipManagerQueue = shipManagerQueue.retry

  const refreshAll = useCallback(() => {
    retryInbox()
    retryPipeline()
    retryShipManagerQueue()
  }, [retryInbox, retryPipeline, retryShipManagerQueue])

  usePageActivation(refreshAll, true, 'STAFFING_')

  const cruiseRows = useMemo(
    () =>
      buildHrCruiseRows({
        shipManagerNeeded: shipManagerQueue.data ?? [],
        inbox: inbox.data ?? [],
        pipeline: pipeline.data ?? [],
        inboxError: Boolean(inbox.error),
      }),
    [shipManagerQueue.data, inbox.data, pipeline.data, inbox.error],
  )

  const failedSources = useMemo(() => {
    const names: string[] = []
    if (shipManagerQueue.error) names.push('chuyến cần Quản lý tàu')
    if (inbox.error) names.push('phương án chờ phân công')
    if (pipeline.error) names.push('phương án đang theo dõi')
    return names
  }, [shipManagerQueue.error, inbox.error, pipeline.error])

  const anyLoading = shipManagerQueue.loading || inbox.loading || pipeline.loading
  const allFailed = Boolean(shipManagerQueue.error && inbox.error && pipeline.error)

  function openCruise(row: HrCruiseRow, explicitRequestId?: string) {
    const nextParams = new URLSearchParams()
    nextParams.set('cruiseId', row.cruiseId)
    if (explicitRequestId) nextParams.set('requestId', explicitRequestId)
    navigate(
      { pathname: location.pathname, search: `?${nextParams.toString()}` },
      { state: { cruiseCode: row.cruiseCode } },
    )
  }

  function closeDetail() {
    setAssignShipManagerOpen(false)
    const nextParams = new URLSearchParams(searchParams)
    nextParams.delete('cruiseId')
    nextParams.delete('requestId')
    nextParams.delete('tab')
    setSearchParams(nextParams)
  }

  // Detail view (by cruiseId or legacy requestId)
  if (selectedCruiseId || selectedRequestId) {
    const matchedCruise = selectedCruiseId
      ? cruiseRows.find(row => row.cruiseId === selectedCruiseId)
      : cruiseRows.find(row => row.requests.some(req => req.id === selectedRequestId))

    const resolvedRequestId =
      selectedRequestId ||
      (matchedCruise && !matchedCruise.ambiguousRequests ? matchedCruise.activeRequest?.id ?? '' : '')

    // Case A: Cruise needs Ship Manager and has no StaffingRequest yet
    if (matchedCruise && !resolvedRequestId && !matchedCruise.ambiguousRequests && matchedCruise.needsShipManager) {
      const depLabel = formatHrDateTime(matchedCruise.departure)
      const retLabel = formatHrDateTime(matchedCruise.returning)
      return (
        <CruiseFrame>
          <div className={detailStyles.detailWorkspace}>
            <header className={detailStyles.header}>
              <div className={detailStyles.headerCopy}>
                <div className={detailStyles.headerTitleRow}>
                  <h1 className={detailStyles.headerTitle}>{matchedCruise.cruiseName}</h1>
                  <Badge label="Chờ phân công Quản lý tàu" tone="info" />
                </div>
                <div className={detailStyles.headerMeta}>
                  <span>{matchedCruise.cruiseCode}</span>
                  {(depLabel || retLabel) && (
                    <>
                      <span className={detailStyles.headerMetaSep} aria-hidden="true">·</span>
                      <span>{depLabel || '—'} – {retLabel || '—'}</span>
                    </>
                  )}
                </div>
              </div>
              <Button tone="secondary" size="compact" autoWidth onClick={closeDetail}>
                Quay lại danh sách
              </Button>
            </header>

            <section className={detailStyles.sectionBlock} aria-labelledby="hr-sm-only-heading">
              <div className={detailStyles.sectionHeader}>
                <h2 id="hr-sm-only-heading" className={detailStyles.sectionTitle}>Nhân sự quản lý</h2>
              </div>
              <DataTable
                label="Phân công Quản lý tàu"
                headers={['Vị trí', 'Người phụ trách', 'Tình trạng', 'Thao tác']}
              >
                <tr>
                  <th scope="row">Quản lý tàu</th>
                  <td><span className={detailStyles.cellSecondary}>Chưa phân công</span></td>
                  <td><Badge label="Cần phân công" tone="info" /></td>
                  <td>
                    <Button
                      size="compact"
                      autoWidth
                      onClick={() => setAssignShipManagerOpen(true)}
                    >
                      Phân công
                    </Button>
                  </td>
                </tr>
              </DataTable>
            </section>

            {assignShipManagerOpen && (
              <ShipManagerAssignmentModal
                cruise={{
                  cruiseId: matchedCruise.cruiseId,
                  cruiseName: matchedCruise.cruiseName,
                  cruiseCode: matchedCruise.cruiseCode,
                }}
                onClose={() => setAssignShipManagerOpen(false)}
                onAssigned={summary => {
                  setAssignShipManagerOpen(false)
                  setSavedBanner(`Đã phân công Quản lý tàu: ${summary}`)
                  closeDetail()
                  refreshAll()
                }}
              />
            )}
          </div>
        </CruiseFrame>
      )
    }

    // Case B: Cruise has multiple StaffingRequests and none explicitly chosen
    if (matchedCruise && matchedCruise.ambiguousRequests && !selectedRequestId) {
      return (
        <CruiseFrame>
          <div className={detailStyles.detailWorkspace}>
            <header className={detailStyles.header}>
              <div className={detailStyles.headerCopy}>
                <div className={detailStyles.headerTitleRow}>
                  <h1 className={detailStyles.headerTitle}>{matchedCruise.cruiseName}</h1>
                  <Badge label="Nhiều phương án liên quan" tone="warning" />
                </div>
                <div className={detailStyles.headerMeta}>
                  <span>{matchedCruise.cruiseCode}</span>
                </div>
              </div>
              <Button tone="secondary" size="compact" autoWidth onClick={closeDetail}>
                Quay lại danh sách
              </Button>
            </header>

            <Notice tone="warning" title="Chưa xác định phương án hiện hành duy nhất">
              Chuyến khởi hành này hiện có {matchedCruise.requests.length} phương án nhân sự liên quan. Chọn đúng phương án bên dưới để xem chi tiết.
            </Notice>

            <DataTable
              label="Danh sách phương án của chuyến"
              headers={['Thời gian chuyến', 'Trạng thái hồ sơ', 'Bước xử lý', 'Thao tác']}
            >
              {matchedCruise.requests.map(req => {
                const track = describeTrackingRow(req)
                return (
                  <tr key={req.id}>
                    <td>{formatHrDateTime(req.departure) || '—'} – {formatHrDateTime(req.returning) || '—'}</td>
                    <td><Badge label={track.recordStatusLabel} tone={track.recordStatusTone} /></td>
                    <td>{track.currentStepLabel}</td>
                    <td>
                      <Button
                        tone="secondary"
                        size="compact"
                        autoWidth
                        onClick={() => openCruise(matchedCruise, req.id)}
                      >
                        Xem chi tiết
                      </Button>
                    </td>
                  </tr>
                )
              })}
            </DataTable>
          </div>
        </CruiseFrame>
      )
    }

    // Case C: Resolved StaffingRequest detail
    if (resolvedRequestId) {
      const canEdit = Boolean(
        !inbox.error &&
          matchedCruise?.canEditStaffing &&
          matchedCruise.activeRequest?.id === resolvedRequestId,
      )
      const isKnownInSources =
        lastReviewedId === resolvedRequestId ||
        Boolean(matchedCruise) ||
        (inbox.data ?? []).some(r => r.id === resolvedRequestId) ||
        (pipeline.data ?? []).some(r => r.id === resolvedRequestId)

      return (
        <CruiseFrame>
          <div className={styles.workspace}>
            {isKnownInSources ? (
              <StaffingDetail
                key={resolvedRequestId}
                requestId={resolvedRequestId}
                review={false}
                readOnly={!canEdit}
                cruiseNeedsShipManager={Boolean(matchedCruise?.needsShipManager)}
                onBack={closeDetail}
                onCompleted={() => {
                  closeDetail()
                  refreshAll()
                }}
                onChanged={() => {
                  setLastReviewedId(resolvedRequestId)
                  refreshAll()
                }}
              />
            ) : anyLoading ? (
              <Loading label="Đang tải thông tin chuyến…" />
            ) : failedSources.length > 0 ? (
              <Notice tone="error" title="Chưa xác minh được phạm vi phương án">
                <p>Không thể tải đầy đủ dữ liệu ({failedSources.join(', ')}). Vui lòng thử lại.</p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '8px' }}>
                  <Button tone="secondary" size="compact" autoWidth onClick={refreshAll}>
                    Thử lại
                  </Button>
                  <Button tone="text" size="compact" autoWidth onClick={closeDetail}>
                    Quay lại danh sách
                  </Button>
                </div>
              </Notice>
            ) : (
              <Notice tone="warning" title="Chuyến chưa thuộc phạm vi xử lý">
                <p>Phương án nhân sự của chuyến này hiện chưa nằm trong phạm vi quản lý của bạn.</p>
                <Button tone="secondary" size="compact" autoWidth onClick={closeDetail}>
                  Quay lại danh sách
                </Button>
              </Notice>
            )}
          </div>
        </CruiseFrame>
      )
    }

    // Loading or not found cruiseId
    return (
      <CruiseFrame>
        <div className={styles.workspace}>
          {anyLoading ? (
            <Loading label="Đang tải thông tin chuyến…" />
          ) : failedSources.length > 0 ? (
            <Notice tone="error" title="Chưa tải được dữ liệu chuyến">
              <p>Không tải được nguồn {failedSources.join(', ')}.</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '8px' }}>
                <Button tone="secondary" size="compact" autoWidth onClick={refreshAll}>
                  Thử lại
                </Button>
                <Button tone="text" size="compact" autoWidth onClick={closeDetail}>
                  Quay lại danh sách
                </Button>
              </div>
            </Notice>
          ) : (
            <Notice tone="warning" title="Không tìm thấy chuyến khởi hành trong phạm vi hiện tại">
              <p>Chuyến có thể đã hoàn tất bước phân công Quản lý tàu và chưa chuyển sang bước phân công nhân viên.</p>
              <Button tone="secondary" size="compact" autoWidth onClick={closeDetail}>
                Quay lại danh sách
              </Button>
            </Notice>
          )}
        </div>
      </CruiseFrame>
    )
  }

  // Unified Cruise List
  const normalizedQuery = searchQuery.trim().toLocaleLowerCase('vi')
  const filteredRows = cruiseRows.filter(row => {
    if (statusFilter !== 'ALL' && row.filterBucket !== statusFilter) return false
    if (!normalizedQuery) return true
    return (
      row.cruiseName.toLocaleLowerCase('vi').includes(normalizedQuery) ||
      row.cruiseCode.toLocaleLowerCase('vi').includes(normalizedQuery)
    )
  })

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pagedRows = filteredRows.slice((safePage - 1) * pageSize, safePage * pageSize)
  const hasFilters = Boolean(searchQuery.trim() || statusFilter !== 'ALL')
  const hasAnyScheduleData = cruiseRows.some(row => Boolean(row.departure || row.returning))

  function resetFilters() {
    setSearchQuery('')
    setStatusFilter('ALL')
    setPage(1)
  }

  return (
    <CruiseFrame>
      <div className={styles.workspace}>
        <div className={styles.headerWrap}>
          <PageHeader
            title="Phân công nhân sự"
            actions={
              <Button tone="secondary" size="compact" autoWidth onClick={refreshAll}>
                Làm mới
              </Button>
            }
          />
        </div>

        {savedBanner && (
          <Notice tone="success" title="Đã cập nhật phân công">
            {savedBanner}
          </Notice>
        )}

        {failedSources.length > 0 && !allFailed && (
          <Notice tone="warning" title="Danh sách chuyến chưa đầy đủ">
            <p>
              Chưa tải được dữ liệu từ nguồn: {failedSources.join(', ')}. Các chuyến từ nguồn hợp lệ vẫn được hiển thị bên dưới.
            </p>
            <Button tone="secondary" size="compact" autoWidth onClick={refreshAll}>
              Thử lại
            </Button>
          </Notice>
        )}

        <section className={styles.panelSurface} aria-label="Danh sách chuyến khởi hành cần phân công nhân sự">
          {cruiseRows.length > 0 && (
            <div className={styles.toolbar}>
              <div className={styles.searchField}>
                <Field htmlFor="hr-cruise-search" label="Tìm kiếm chuyến khởi hành">
                  <input
                    id="hr-cruise-search"
                    type="search"
                    placeholder="Tên hoặc mã chuyến…"
                    value={searchQuery}
                    onChange={event => {
                      setSearchQuery(event.target.value)
                      setPage(1)
                    }}
                  />
                </Field>
              </div>
              <Field htmlFor="hr-cruise-filter" label="Tình trạng">
                <select
                  id="hr-cruise-filter"
                  value={statusFilter}
                  onChange={event => {
                    setStatusFilter(event.target.value as HrCruiseFilter)
                    setPage(1)
                  }}
                >
                  {FILTER_OPTIONS.map(opt => (
                    <option key={opt} value={opt}>
                      {hrCruiseFilterLabels[opt]}
                    </option>
                  ))}
                </select>
              </Field>
              {hasFilters && (
                <div className={styles.toolbarActions}>
                  <Button tone="secondary" autoWidth onClick={resetFilters}>
                    Xóa lọc
                  </Button>
                </div>
              )}
            </div>
          )}

          {anyLoading && cruiseRows.length === 0 ? (
            <Loading label="Đang tải danh sách chuyến khởi hành…" />
          ) : allFailed ? (
            <Notice tone="error" title="Chưa tải được danh sách chuyến khởi hành">
              <p>{staffingError(inbox.error ?? pipeline.error ?? shipManagerQueue.error)}</p>
              <Button tone="secondary" size="compact" autoWidth onClick={refreshAll}>
                Thử lại
              </Button>
            </Notice>
          ) : cruiseRows.length === 0 ? (
            <Empty title="Chưa có chuyến khởi hành nào trong phạm vi phân công">
              <p>Các chuyến cần phân công Quản lý tàu, đang chờ phân công nhân viên hoặc đang theo dõi sẽ hiển thị tại đây.</p>
            </Empty>
          ) : filteredRows.length === 0 ? (
            <Empty title="Không tìm thấy chuyến khởi hành khớp bộ lọc">
              <Button tone="secondary" size="compact" autoWidth onClick={resetFilters}>
                Xóa bộ lọc
              </Button>
            </Empty>
          ) : (
            <>
              <DataTable
                label="Danh sách chuyến khởi hành phân công nhân sự"
                headers={[
                  'Chuyến khởi hành',
                  ...(hasAnyScheduleData ? ['Thời gian'] : []),
                  'Tiến độ nhân sự',
                  'Tình trạng',
                  'Thao tác',
                ]}
              >
                {pagedRows.map(row => {
                  const depLabel = formatHrDateTime(row.departure)
                  const retLabel = formatHrDateTime(row.returning)
                  return (
                    <tr key={row.cruiseId}>
                      <td>
                        <div className={styles.cruiseCell}>
                          <span className={styles.cruiseName}>{row.cruiseName}</span>
                          <span className={styles.cruiseCode}>{row.cruiseCode}</span>
                        </div>
                      </td>
                      {hasAnyScheduleData && (
                        <td>
                          {depLabel || retLabel ? (
                            <>
                              <span className={styles.scheduleText}>{depLabel || '—'}</span>
                              {retLabel && <span className={styles.scheduleSub}>đến {retLabel}</span>}
                            </>
                          ) : (
                            <span className={styles.metricSub}>—</span>
                          )}
                        </td>
                      )}
                      <td>
                        <div className={styles.metricStack}>
                          <span className={styles.metricPrimary}>{row.progressPrimary}</span>
                          {row.progressSecondary && (
                            <span className={styles.metricSub}>{row.progressSecondary}</span>
                          )}
                        </div>
                      </td>
                      <td>
                        <Badge label={row.statusLabel} tone={row.statusTone} />
                      </td>
                      <td className={styles.actionCell}>
                        <Button
                          tone={row.ctaLabel === 'Phân công' ? 'primary' : 'secondary'}
                          size="compact"
                          autoWidth
                          onClick={() => openCruise(row)}
                        >
                          {row.ctaLabel}
                        </Button>
                      </td>
                    </tr>
                  )
                })}
              </DataTable>

              <HrPagination
                page={safePage}
                pageSize={pageSize}
                totalItems={filteredRows.length}
                pageSizeOptions={PAGE_SIZE_OPTIONS}
                itemLabel={failedSources.length > 0 ? 'chuyến đã tải' : 'chuyến'}
                ariaLabel="Phân trang danh sách chuyến khởi hành"
                onPageChange={setPage}
                onPageSizeChange={nextSize => {
                  setPageSize(nextSize)
                  setPage(1)
                }}
              />
            </>
          )}
        </section>
      </div>
    </CruiseFrame>
  )
}
