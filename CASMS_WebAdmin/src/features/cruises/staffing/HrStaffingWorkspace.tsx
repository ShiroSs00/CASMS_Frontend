import { useCallback, useMemo, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import { Maximize2, Minimize2 } from 'lucide-react'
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
  type HrCruiseFilter,
  type HrCruiseRow,
} from './hr-staffing-model'
import { HrCruiseNavigator } from './HrCruiseNavigator'
import { ShipManagerInlineForm } from './ShipManagerInlineForm'
import { StaffingDetail } from './StaffingInboxPage'
import { useCoalescedRefresh } from './useCoalescedRefresh'
import styles from './HrStaffingWorkspace.module.css'
import detailStyles from './HrStaffingDetail.module.css'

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

  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<HrCruiseFilter>(() =>
    initialFilterFromLegacyTab(searchParams.get('tab')),
  )
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<number>(10)
  const [detailExpanded, setDetailExpanded] = useState(false)
  const [savedBanner, setSavedBanner] = useState('')
  const [lastReviewedId, setLastReviewedId] = useState('')

  const urlCruiseId = searchParams.get('cruiseId') ?? ''
  const urlRequestId = searchParams.get('requestId') ?? ''

  const retryInbox = inbox.retry
  const retryPipeline = pipeline.retry
  const retryShipManagerQueue = shipManagerQueue.retry

  const refreshAllRaw = useCallback(() => {
    retryInbox()
    retryPipeline()
    retryShipManagerQueue()
  }, [retryInbox, retryPipeline, retryShipManagerQueue])

  const anyInFlight =
    shipManagerQueue.loading ||
    shipManagerQueue.refreshing ||
    inbox.loading ||
    inbox.refreshing ||
    pipeline.loading ||
    pipeline.refreshing
  const anyRefreshing = shipManagerQueue.refreshing || inbox.refreshing || pipeline.refreshing

  const { triggerPassive, triggerManual: refreshAll } = useCoalescedRefresh(refreshAllRaw, anyInFlight)

  usePageActivation(triggerPassive, true, 'STAFFING_')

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
    nextParams.set('cruiseId', row.cruiseId)
    if (explicitRequestId) nextParams.set('requestId', explicitRequestId)
    navigate(
      { pathname: location.pathname, search: `?${nextParams.toString()}` },
      { state: { cruiseCode: row.cruiseCode } },
    )
  }

  function clearSelectionForMobile() {
    setDetailExpanded(false)
    const nextParams = new URLSearchParams(searchParams)
    nextParams.delete('cruiseId')
    nextParams.delete('requestId')
    nextParams.delete('tab')
    setSearchParams(nextParams)
  }

  function renderDetailContent() {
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
            <p>Chọn chuyến ở danh sách bên trái để phân công Quản lý tàu, nhân viên phục vụ hoặc xem lịch làm việc.</p>
          </Empty>
        </div>
      )
    }

    const resolvedRequestId =
      urlRequestId ||
      (effectiveCruise && !effectiveCruise.ambiguousRequests ? effectiveCruise.activeRequest?.id ?? '' : '')

    // MODE A: Cruise needs Ship Manager and has NO StaffingRequest yet -> direct inline assignment form
    if (effectiveCruise && !resolvedRequestId && !effectiveCruise.ambiguousRequests && effectiveCruise.needsShipManager) {
      const depLabel = formatHrDateTime(effectiveCruise.departure)
      const retLabel = formatHrDateTime(effectiveCruise.returning)
      return (
        <div className={detailStyles.detailWorkspace} key={`mode-a:${effectiveCruise.cruiseId}`}>
          <header className={detailStyles.header}>
            <div className={detailStyles.headerCopy}>
              <div className={detailStyles.headerTitleRow}>
                <h2 className={detailStyles.headerTitle}>{effectiveCruise.cruiseName}</h2>
                <Badge label="Chờ phân công Quản lý tàu" tone="neutral" />
              </div>
              <div className={detailStyles.headerMeta}>
                <span>{effectiveCruise.cruiseCode}</span>
                {(depLabel || retLabel) && (
                  <>
                    <span className={detailStyles.headerMetaSep} aria-hidden="true">·</span>
                    <span>{depLabel || '—'} – {retLabel || '—'}</span>
                  </>
                )}
              </div>
            </div>
            <div className={detailStyles.headerActions}>
              <Button
                tone="secondary"
                size="compact"
                autoWidth
                className={detailStyles.desktopExpandBtn}
                aria-label={detailExpanded ? 'Thu gọn chi tiết và hiện danh sách chuyến' : 'Mở rộng vùng chi tiết'}
                title={detailExpanded ? 'Hiện danh sách chuyến' : 'Mở rộng chi tiết'}
                onClick={() => setDetailExpanded(prev => !prev)}
              >
                {detailExpanded ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />}
              </Button>
              <Button
                tone="secondary"
                size="compact"
                autoWidth
                className={detailStyles.narrowBackBtn}
                onClick={clearSelectionForMobile}
              >
                Danh sách chuyến
              </Button>
            </div>
          </header>

          <ShipManagerInlineForm
            cruise={{
              cruiseId: effectiveCruise.cruiseId,
              cruiseName: effectiveCruise.cruiseName,
              cruiseCode: effectiveCruise.cruiseCode,
            }}
            onAssigned={summary => {
              setSavedBanner(`Đã phân công Quản lý tàu: ${summary}`)
              refreshAll()
            }}
          />
        </div>
      )
    }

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
      const isKnownInSources =
        lastReviewedId === resolvedRequestId ||
        Boolean(effectiveCruise) ||
        (inbox.data ?? []).some(r => r.id === resolvedRequestId) ||
        (pipeline.data ?? []).some(r => r.id === resolvedRequestId)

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
            Phương án nhân sự này không nằm trong phạm vi quản lý hiện tại của bạn.
          </Notice>
        )
      }

      return (
        <StaffingDetail
          key={`${effectiveCruiseId}:${resolvedRequestId}`}
          requestId={resolvedRequestId}
          review={false}
          readOnly={!canEdit}
          cruiseNeedsShipManager={Boolean(effectiveCruise?.needsShipManager)}
          detailExpanded={detailExpanded}
          onToggleExpand={() => setDetailExpanded(prev => !prev)}
          onBack={clearSelectionForMobile}
          onCompleted={() => {
            setSavedBanner('Đã hoàn tất chuyển bước phương án nhân sự.')
            refreshAll()
          }}
          onChanged={() => {
            setLastReviewedId(resolvedRequestId)
            refreshAll()
          }}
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
                errorMessage={staffingError(inbox.error ?? pipeline.error ?? shipManagerQueue.error)}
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
            {renderDetailContent()}
          </section>
        </div>
      </div>
    </CruiseFrame>
  )
}
