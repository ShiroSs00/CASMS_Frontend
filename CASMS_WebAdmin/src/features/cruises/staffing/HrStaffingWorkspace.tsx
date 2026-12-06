import { useCallback, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { usePageActivation } from '@/shared/lib/usePageActivation'
import { Badge, Button, DataTable, Empty, Loading, Notice, PageHeader } from '@/shared/ui'
import { CruiseFrame } from '../components/CruiseUI'
import { staffingApi, staffingError } from './staffing-api'
import {
  buildHrCruiseRows,
  describeTrackingRow,
  formatHrDateTime,
  isHrWorkflow,
  type HrCruiseFilter,
  type HrCruiseRow,
} from './hr-staffing-model'
import { HrCruiseNavigator } from './HrCruiseNavigator'
import { StaffingDetail } from './StaffingInboxPage'
import { useCoalescedRefresh } from './useCoalescedRefresh'
import styles from './HrStaffingWorkspace.module.css'
import detailStyles from './HrStaffingDetail.module.css'

function initialFilterFromLegacyTab(tabParam: string | null): HrCruiseFilter {
  if (tabParam === 'assign') return 'NEEDS_ASSIGNMENT'
  if (tabParam === 'tracking') return 'WAITING_OTHERS'
  return 'ALL'
}

export function HrStaffingWorkspace() {
  const access = useSessionAccess()
  const navigate = useNavigate()
  const { cruiseId: paramCruiseId } = useParams()
  const [searchParams] = useSearchParams()

  const inbox = useReadQuery(`staffing-inbox:${access.userId}`, staffingApi.inbox)
  const pipeline = useReadQuery(`staffing-pipeline:${access.userId}`, staffingApi.pipeline)

  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<HrCruiseFilter>(() =>
    initialFilterFromLegacyTab(searchParams.get('tab')),
  )
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<number>(10)
  const [detailExpanded, setDetailExpanded] = useState(false)
  const [savedBanner, setSavedBanner] = useState('')

  const queryCruiseId = searchParams.get('cruiseId')?.trim() || ''
  const urlCruiseId = paramCruiseId?.trim() || queryCruiseId
  const urlRequestId = searchParams.get('requestId') ?? ''

  const retryInbox = inbox.retry
  const retryPipeline = pipeline.retry

  const refreshAllRaw = useCallback(() => {
    retryInbox()
    retryPipeline()
  }, [retryInbox, retryPipeline])

  const anyInFlight =
    inbox.loading ||
    inbox.refreshing ||
    pipeline.loading ||
    pipeline.refreshing
  const anyRefreshing = inbox.refreshing || pipeline.refreshing

  const { triggerPassive, triggerManual: refreshAll } = useCoalescedRefresh(refreshAllRaw, anyInFlight)

  usePageActivation(triggerPassive, true, 'STAFFING_')

  const inboxFresh = Boolean(access.userId && access.canDo('CRUISE_STAFF_ASSIGN') && inbox.data && !inbox.stale)
  const cruiseRows = useMemo(
    () =>
      buildHrCruiseRows({
        inbox: inbox.error ? [] : inbox.data ?? [],
        pipeline: pipeline.error ? [] : pipeline.data ?? [],
        inboxFresh,
      }),
    [inbox.data, pipeline.data, inbox.error, pipeline.error, inboxFresh],
  )

  const failedSources = useMemo(() => {
    const names: string[] = []
    if (inbox.error) names.push('phương án chờ phân công')
    if (pipeline.error) names.push('phương án đang theo dõi')
    return names
  }, [inbox.error, pipeline.error])

  const anyLoading = inbox.loading || pipeline.loading
  const allFailed = Boolean(inbox.error && pipeline.error)

  // Filter -> Paginate for Cruise Navigator
  const normalizedQuery = searchQuery.trim().toLocaleLowerCase('vi')
  const filteredRows = useMemo(
    () =>
      cruiseRows.filter(row => {
        if (statusFilter !== 'ALL' && row.filterBucket !== statusFilter) return false
        if (!normalizedQuery) return true
        return (
          row.cruiseName.toLocaleLowerCase('vi').includes(normalizedQuery) ||
          row.cruiseCode.toLocaleLowerCase('vi').includes(normalizedQuery)
        )
      }),
    [cruiseRows, statusFilter, normalizedQuery],
  )

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pagedRows = filteredRows.slice((safePage - 1) * pageSize, safePage * pageSize)

  // Resolve active cruise selection (URL cruiseId -> URL legacy requestId -> auto-select first filtered row on desktop)
  const outOfWorkflow = [...(inbox.data ?? []), ...(pipeline.data ?? [])].some(request =>
    !isHrWorkflow(request) && (urlRequestId ? request.id === urlRequestId : request.cruiseId === urlCruiseId))
  const resolvedCruiseFromUrl = urlCruiseId
    ? cruiseRows.find(row => row.cruiseId === urlCruiseId) ?? null
    : urlRequestId
      ? cruiseRows.find(row => row.requests.some(req => req.id === urlRequestId)) ?? null
      : null

  const hasExplicitSelection = Boolean(urlCruiseId || urlRequestId)
  const effectiveCruise = resolvedCruiseFromUrl ?? (!hasExplicitSelection ? filteredRows[0] ?? null : null)
  const effectiveCruiseId = urlCruiseId || effectiveCruise?.cruiseId || ''

  function selectCruise(row: HrCruiseRow, explicitRequestId?: string) {
    setSavedBanner('')
    const nextParams = new URLSearchParams()
    setDetailExpanded(false)
    if (explicitRequestId) nextParams.set('requestId', explicitRequestId)
    navigate(
      { pathname: '/hr/staffing/' + encodeURIComponent(row.cruiseId), search: nextParams.toString() },
      { state: { cruiseCode: row.cruiseCode } },
    )
  }

  function clearSelectionForMobile() {
    setDetailExpanded(false)
    const nextParams = new URLSearchParams(searchParams)
    nextParams.delete('cruiseId')
    nextParams.delete('requestId')
    nextParams.delete('tab')
    const nextSearch = nextParams.toString()
    navigate(
      { pathname: '/hr/staffing', search: nextSearch ? `?${nextSearch}` : '', hash: '' },
      { replace: true },
    )
  }

  function renderDetailContent() {
    if ((paramCruiseId && queryCruiseId && paramCruiseId !== queryCruiseId)
      || (outOfWorkflow && (urlRequestId || !effectiveCruise))) {
      return <Notice title="Phương án ngoài phạm vi nhân sự nội bộ" tone="info">
        <p>HR chỉ xử lý phương án LEGACY/V2 thuộc chuyến đã chọn.</p>
        <Button tone="secondary" onClick={clearSelectionForMobile}>Về danh sách chuyến</Button>
      </Notice>
    }
    if (urlCruiseId && urlRequestId) {
      if (!effectiveCruise && anyLoading) return <Loading label="Đang xác minh phương án của chuyến…" />
      if (!effectiveCruise?.requests.some(request => request.id === urlRequestId)) return <Notice title="Phương án không khớp chuyến đang mở" tone="error"><p>{failedSources.length ? 'Nguồn dữ liệu chưa sẵn sàng để xác minh phương án.' : 'Chọn lại phương án LEGACY/V2 của đúng chuyến.'}</p><Button tone="secondary" onClick={clearSelectionForMobile}>Chọn chuyến khác</Button></Notice>
    }
    if (anyLoading && !effectiveCruise && !urlRequestId) {
      return <Loading label="Đang tải thông tin chuyến…" />
    }

    // Explicit URL selection not found in loaded sources
    if (hasExplicitSelection && !effectiveCruise && !urlRequestId) {
      if (failedSources.length > 0) {
        return (
          <Notice tone="error" title="Chưa tải được dữ liệu chuyến">
            <p>Không tải được nguồn: {failedSources.join(', ')}.</p>
            <Button tone="secondary" size="compact" autoWidth onClick={refreshAll}>
              Thử lại
            </Button>
          </Notice>
        )
      }
      return (
        <Notice tone="info" title="Chuyến không còn trong phạm vi hiện tại">
          <p>Chuyến khởi hành này đã hoàn tất thao tác hoặc chưa chuyển sang bước xử lý tiếp theo của Quản lý nhân sự.</p>
          <Button tone="secondary" size="compact" autoWidth onClick={clearSelectionForMobile}>
            Chọn chuyến khác
          </Button>
        </Notice>
      )
    }

    if (!effectiveCruise && !urlRequestId) {
      return (
        <div className={styles.emptyDetail}>
          <Empty title="Chọn một chuyến khởi hành">
            <p>Chọn chuyến ở danh sách bên trái để phân công nhân sự hoặc xem lịch làm việc.</p>
          </Empty>
        </div>
      )
    }

    const resolvedRequestId =
      urlRequestId ||
      (effectiveCruise && !effectiveCruise.ambiguousRequests ? effectiveCruise.activeRequest?.id ?? '' : '')

    // Ambiguous multiple requests for the same cruiseId
    if (effectiveCruise && effectiveCruise.ambiguousRequests && !urlRequestId) {
      return (
        <div className={detailStyles.detailWorkspace} key={`ambig:${effectiveCruise.cruiseId}`}>
          <header className={detailStyles.header}>
            <div className={detailStyles.headerCopy}>
              <div className={detailStyles.headerTitleRow}>
                <h2 className={detailStyles.headerTitle}>{effectiveCruise.cruiseName}</h2>
                <Badge label="Nhiều phương án liên quan" tone="warning" />
              </div>
              <div className={detailStyles.headerMeta}>
                <span>{effectiveCruise.cruiseCode}</span>
              </div>
            </div>
          </header>

          <Notice tone="warning" title="Chưa xác định phương án hiện hành duy nhất">
            Chuyến khởi hành này có {effectiveCruise.requests.length} phương án liên quan. Chọn đúng phương án để xem chi tiết.
          </Notice>

          <DataTable
            label="Danh sách phương án của chuyến"
            headers={['Thời gian chuyến', 'Trạng thái hồ sơ', 'Bước xử lý', 'Thao tác']}
          >
            {effectiveCruise.requests.map(req => {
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
                      onClick={() => selectCruise(effectiveCruise, req.id)}
                    >
                      Mở phương án
                    </Button>
                  </td>
                </tr>
              )
            })}
          </DataTable>
        </div>
      )
    }

    // MODE B / C / D: Resolved StaffingRequest detail (keyed by cruiseId + requestId to prevent stale bleed)
    if (resolvedRequestId) {
      const canEdit = Boolean(
        !inbox.error &&
          effectiveCruise?.canEditStaffing &&
          effectiveCruise.activeRequest?.id === resolvedRequestId,
      )
      const scopedRequest = effectiveCruise?.requests.find(request => request.id === resolvedRequestId)
      const isKnownInSources = Boolean(scopedRequest && scopedRequest.cruiseId === effectiveCruiseId)

      if (!isKnownInSources) {
        if (anyLoading) return <Loading label="Đang tải phương án nhân sự…" />
        if (failedSources.length > 0) {
          return (
            <Notice tone="error" title="Chưa xác minh được phạm vi phương án">
              <p>Chưa tải được dữ liệu: {failedSources.join(', ')}.</p>
              <Button tone="secondary" size="compact" autoWidth onClick={refreshAll}>
                Thử lại
              </Button>
            </Notice>
          )
        }
        return (
          <Notice tone="warning" title="Phương án chưa thuộc phạm vi xử lý">
            <p>Phương án có thể thuộc quy trình V3 hoặc nằm ngoài phạm vi nhân sự nội bộ.</p>
            <Button tone="secondary" onClick={clearSelectionForMobile}>Về danh sách chuyến</Button>
          </Notice>
        )
      }

      return (
        <StaffingDetail
          key={`${effectiveCruiseId}:${resolvedRequestId}`}
          requestId={resolvedRequestId}
          hrScope={{
            cruiseId: effectiveCruiseId,
            workflowVersion: scopedRequest?.workflowVersion,
            editableRevision: canEdit ? scopedRequest?.revision : undefined,
          }}
          review={false}
          readOnly={!canEdit}
          detailExpanded={detailExpanded}
          onToggleExpand={() => setDetailExpanded(prev => !prev)}
          onBack={clearSelectionForMobile}
          onCompleted={() => {
            setSavedBanner('Đã hoàn tất chuyển bước phương án nhân sự.')
            refreshAll()
          }}
          onChanged={refreshAll}
        />
      )
    }

    return null
  }

  const showDetailOnNarrow = hasExplicitSelection

  return (
    <CruiseFrame>
      <div className={styles.controlCenter}>
        <div className={styles.headerWrap}>
          <PageHeader title="Phân công nhân sự" />
        </div>

        {savedBanner && (
          <Notice tone="success" title="Đã cập nhật">
            {savedBanner}
          </Notice>
        )}

        <div className={`${styles.splitLayout} ${detailExpanded ? styles.splitLayoutExpanded : ''}`}>
          {!detailExpanded && (
            <div className={showDetailOnNarrow ? styles.hideOnNarrow : undefined}>
              <HrCruiseNavigator
                rows={pagedRows}
                filteredTotal={filteredRows.length}
                selectedCruiseId={effectiveCruiseId}
                loading={anyLoading}
                refreshing={anyRefreshing}
                allFailed={allFailed}
                failedSources={failedSources}
                errorMessage={staffingError(inbox.error ?? pipeline.error)}
                searchQuery={searchQuery}
                statusFilter={statusFilter}
                page={safePage}
                pageSize={pageSize}
                onSearchChange={val => {
                  setSearchQuery(val)
                  setPage(1)
                }}
                onStatusFilterChange={val => {
                  setStatusFilter(val)
                  setPage(1)
                }}
                onPageChange={setPage}
                onPageSizeChange={size => {
                  setPageSize(size)
                  setPage(1)
                }}
                onSelectCruise={row => selectCruise(row)}
                onRefresh={refreshAll}
              />
            </div>
          )}

          <section
            className={`${styles.detailPane} ${!showDetailOnNarrow ? styles.hideOnNarrow : ''}`}
            aria-label="Chi tiết phân công theo chuyến"
          >
            {hasExplicitSelection && failedSources.length > 0 && effectiveCruise && <Notice tone="warning" title="Một nguồn phương án chưa tải được">
              <p>Chưa tải được {failedSources.join(', ')}.</p>
              <Button tone="secondary" size="compact" onClick={refreshAll}>Tải lại</Button>
            </Notice>}
            {renderDetailContent()}
          </section>
        </div>
      </div>
    </CruiseFrame>
  )
}
