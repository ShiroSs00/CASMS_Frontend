import { useCallback, useMemo, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import { useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { usePageActivation } from '@/shared/lib/usePageActivation'
import { Button, Loading, Notice, PageHeader, Tabs } from '@/shared/ui'
import { CruiseFrame } from '../components/CruiseUI'
import { staffingApi, type StaffingRequest } from './staffing-api'
import { type HrProgressFilter } from './hr-staffing-model'
import { ShipManagerAssignmentTab } from './ShipManagerAssignmentTab'
import { EmployeeAssignmentTab } from './EmployeeAssignmentTab'
import { StaffingTrackingTab } from './StaffingTrackingTab'
import { StaffingDetail } from './StaffingInboxPage'
import styles from './HrStaffingWorkspace.module.css'

type HrTabKey = 'ship-manager' | 'assign' | 'tracking'

function resolveHrTab(tabParam: string | null, hash: string): HrTabKey {
  if (tabParam === 'ship-manager' || tabParam === 'assign' || tabParam === 'tracking') {
    return tabParam
  }
  if (hash === '#ship-manager-assign') return 'ship-manager'
  return 'ship-manager'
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

  // Preserved per-tab filter state across list <-> detail navigation
  const [shipManagerSearch, setShipManagerSearch] = useState('')
  const [assignSearch, setAssignSearch] = useState('')
  const [assignProgressFilter, setAssignProgressFilter] = useState<HrProgressFilter>('ALL')
  const [trackingSearch, setTrackingSearch] = useState('')
  const [trackingStatusFilter, setTrackingStatusFilter] = useState('')
  const [trackingConditionFilter, setTrackingConditionFilter] = useState<'ALL' | 'NEEDS_REVIEW' | 'NORMAL'>('ALL')
  const [shipManagerSaved, setShipManagerSaved] = useState('')
  const [lastReviewedId, setLastReviewedId] = useState('')

  const selectedId = searchParams.get('requestId') ?? ''
  const activeTab = resolveHrTab(searchParams.get('tab'), location.hash)

  const assignableItems = useMemo(
    () =>
      (inbox.data ?? []).filter(
        request =>
          request.status === 'SENT_TO_HR' ||
          (request.workflowVersion !== 'V2' && request.shipReviewWorkflow && request.status === 'SHIP_CONFIRMED'),
      ),
    [inbox.data],
  )

  const actionableIds = useMemo(() => new Set(assignableItems.map(item => item.id)), [assignableItems])

  const trackingItems = useMemo(
    () =>
      (pipeline.data ?? []).filter(request => {
        if (actionableIds.has(request.id)) return false
        // If inbox failed to load, avoid falsely classifying SENT_TO_HR records as read-only tracking.
        if (inbox.error && request.status === 'SENT_TO_HR') return false
        return true
      }),
    [pipeline.data, actionableIds, inbox.error],
  )

  const shipManagerItems = shipManagerQueue.data ?? []

  const retryInbox = inbox.retry
  const retryPipeline = pipeline.retry
  const retryShipManagerQueue = shipManagerQueue.retry

  const refreshAll = useCallback(() => {
    retryInbox()
    retryPipeline()
    retryShipManagerQueue()
  }, [retryInbox, retryPipeline, retryShipManagerQueue])

  usePageActivation(refreshAll, true, 'STAFFING_')

  function switchTab(next: HrTabKey) {
    const nextParams = new URLSearchParams(searchParams)
    nextParams.set('tab', next)
    nextParams.delete('requestId')
    setSearchParams(nextParams)
  }

  function openRequest(request: StaffingRequest, fromTab: 'assign' | 'tracking') {
    const nextParams = new URLSearchParams(searchParams)
    nextParams.set('tab', fromTab)
    nextParams.set('requestId', request.id)
    navigate(
      { pathname: location.pathname, search: `?${nextParams.toString()}` },
      { state: { cruiseCode: request.cruiseCode, fromTab } },
    )
  }

  function closeDetail() {
    const nextParams = new URLSearchParams(searchParams)
    nextParams.delete('requestId')
    setSearchParams(nextParams)
  }

  if (selectedId) {
    const inInbox = assignableItems.some(item => item.id === selectedId)
    const inTracking = trackingItems.some(item => item.id === selectedId)
    const canOpen = lastReviewedId === selectedId || inInbox || (inTracking && !inbox.error)
    const readOnlyMode = !inInbox && inTracking

    return (
      <CruiseFrame>
        <div className={styles.workspace}>
          {canOpen ? (
            <StaffingDetail
              key={selectedId}
              requestId={selectedId}
              review={false}
              readOnly={readOnlyMode}
              onBack={closeDetail}
              onCompleted={() => {
                closeDetail()
                refreshAll()
              }}
              onChanged={() => {
                setLastReviewedId(selectedId)
                refreshAll()
              }}
            />
          ) : inbox.loading || pipeline.loading ? (
            <Loading label="Đang tải phương án nhân sự…" />
          ) : inbox.error || pipeline.error ? (
            <Notice tone="error" title="Chưa tải được danh sách phương án để xác minh phạm vi">
              <p>{(inbox.error ?? pipeline.error)?.message}</p>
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
            <Notice tone="warning" title="Phương án chưa thuộc phạm vi xử lý">
              <p>Phương án nhân sự chỉ hiển thị cho Quản lý nhân sự sau khi Quản lý tàu xác nhận phương án khu vực và chuyển bước phân công.</p>
              <Button tone="secondary" size="compact" autoWidth onClick={closeDetail}>
                Quay lại danh sách
              </Button>
            </Notice>
          )}
        </div>
      </CruiseFrame>
    )
  }

  const shipManagerCount = !shipManagerQueue.loading && !shipManagerQueue.error ? shipManagerItems.length : null
  const assignableCount = !inbox.loading && !inbox.error ? assignableItems.length : null
  const trackingCount = !pipeline.loading && !pipeline.error ? trackingItems.length : null

  const tabItems = [
    {
      key: 'ship-manager' as const,
      label: (
        <span className={styles.tabLabelWrap}>
          <span>Quản lý tàu</span>
          {shipManagerQueue.error ? (
            <span className={`${styles.tabCount} ${styles.tabCountError}`} aria-label="Lỗi tải dữ liệu">!</span>
          ) : shipManagerCount !== null ? (
            <span className={styles.tabCount}>{shipManagerCount}</span>
          ) : null}
        </span>
      ),
    },
    {
      key: 'assign' as const,
      label: (
        <span className={styles.tabLabelWrap}>
          <span>Nhân viên</span>
          {inbox.error ? (
            <span className={`${styles.tabCount} ${styles.tabCountError}`} aria-label="Lỗi tải dữ liệu">!</span>
          ) : assignableCount !== null ? (
            <span className={styles.tabCount}>{assignableCount}</span>
          ) : null}
        </span>
      ),
    },
    {
      key: 'tracking' as const,
      label: (
        <span className={styles.tabLabelWrap}>
          <span>Theo dõi</span>
          {pipeline.error ? (
            <span className={`${styles.tabCount} ${styles.tabCountError}`} aria-label="Lỗi tải dữ liệu">!</span>
          ) : trackingCount !== null ? (
            <span className={styles.tabCount}>{trackingCount}</span>
          ) : null}
        </span>
      ),
    },
  ]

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

        {shipManagerSaved && activeTab === 'ship-manager' && (
          <Notice tone="success" title="Đã phân công Quản lý tàu">
            {shipManagerSaved}
          </Notice>
        )}

        <section className={styles.tabSection} aria-label="Phân công nhân sự">
          <Tabs
            id="hr-staffing-tabs"
            label="Các mục phân công nhân sự"
            value={activeTab}
            items={tabItems}
            onChange={switchTab}
          />

          <div
            id={`hr-staffing-tabs-panel-${activeTab}`}
            role="tabpanel"
            aria-labelledby={`hr-staffing-tabs-tab-${activeTab}`}
            tabIndex={0}
          >
            {activeTab === 'ship-manager' ? (
              <ShipManagerAssignmentTab
                items={shipManagerItems}
                loading={shipManagerQueue.loading}
                error={shipManagerQueue.error}
                onRetry={shipManagerQueue.retry}
                onAssigned={summary => {
                  setShipManagerSaved(summary)
                  retryShipManagerQueue()
                }}
                searchQuery={shipManagerSearch}
                onSearchChange={setShipManagerSearch}
                onSwitchTab={switchTab}
                assignableCount={assignableCount}
                trackingCount={trackingCount}
              />
            ) : activeTab === 'assign' ? (
              <EmployeeAssignmentTab
                items={assignableItems}
                loading={inbox.loading}
                error={inbox.error}
                onRetry={inbox.retry}
                searchQuery={assignSearch}
                onSearchChange={setAssignSearch}
                progressFilter={assignProgressFilter}
                onProgressFilterChange={setAssignProgressFilter}
                onOpenRequest={request => openRequest(request, 'assign')}
                onSwitchToTracking={() => switchTab('tracking')}
                trackingCount={trackingCount}
              />
            ) : (
              <StaffingTrackingTab
                items={trackingItems}
                loading={pipeline.loading}
                error={pipeline.error}
                inboxError={Boolean(inbox.error)}
                onRetry={refreshAll}
                searchQuery={trackingSearch}
                onSearchChange={setTrackingSearch}
                statusFilter={trackingStatusFilter}
                onStatusFilterChange={setTrackingStatusFilter}
                conditionFilter={trackingConditionFilter}
                onConditionFilterChange={setTrackingConditionFilter}
                onOpenRequest={request => openRequest(request, 'tracking')}
              />
            )}
          </div>
        </section>
      </div>
    </CruiseFrame>
  )
}
