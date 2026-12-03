import { useCallback, useState } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { Badge, Button, ButtonLink, Empty, Loading, Notice, PageHeader, Panel, Tabs } from '@/shared/ui'
import { PreparationEvidence } from '../components/PreparationEvidence'
import { ServiceLocationRequests } from '../components/ServiceLocationRequests'
import { ShipHandoffWorkItem } from '../components/CruiseWorkHandoff'
import {
  staffingApi,
  staffingError,
  staffingNeedsReview,
  staffingStatusLabel,
  type StaffingRequest,
} from './staffing-api'
import { isShipManagerActionableStaffing, type ShipOperationCruise } from './ship-operations-model'
import { StaffingV2 } from './StaffingV2'
import styles from './Staffing.module.css'

export type ShipOperationSection = 'staffing' | 'service-locations' | 'handoff'

const clock = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Asia/Ho_Chi_Minh',
  hourCycle: 'h23',
})

function formatDateTime(value: string | null | undefined, fallback: string) {
  if (!value) return fallback
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? fallback : clock.format(d)
}

export function ShipOperationsDetail({
  cruise,
  cruiseId,
  requestedRequestId,
  requestedServiceId = '',
  initialSection,
  contextLoading = false,
  contextUnavailable = false,
  onBack,
  onChanged,
  onSelectSection,
}: {
  cruise: ShipOperationCruise | null
  cruiseId: string
  requestedRequestId: string
  requestedServiceId?: string
  initialSection: ShipOperationSection
  contextLoading?: boolean
  contextUnavailable?: boolean
  onBack: () => void
  onChanged: () => void
  onSelectSection: (section: ShipOperationSection, options?: { requestId?: string; serviceId?: string }) => void
}) {
  const [refreshTick, setRefreshTick] = useState(0)
  const [selectedRequestId, setSelectedRequestId] = useState(requestedRequestId)

  const activeRequestId =
    selectedRequestId
    || requestedRequestId
    || cruise?.primaryStaffing?.id
    || ''

  const hasStaffing = Boolean(activeRequestId)
  const showHandoffTab = Boolean(cruise?.handoffTask && !cruise.managedByV2Staffing)

  const effectiveSection: ShipOperationSection =
    initialSection === 'handoff' && !showHandoffTab
      ? (hasStaffing ? 'staffing' : 'service-locations')
      : initialSection === 'staffing' && !hasStaffing
        ? (showHandoffTab ? 'handoff' : 'service-locations')
        : initialSection

  const loadDetail = useCallback(
    (signal: AbortSignal) => (activeRequestId ? staffingApi.detail(activeRequestId, signal) : Promise.resolve(null)),
    [activeRequestId],
  )
  const staffingQuery = useReadQuery(
    `ship-ops-staffing:${activeRequestId}:${refreshTick}`,
    loadDetail,
    `ship-ops-staffing:${activeRequestId}`,
  )

  const request: StaffingRequest | null = staffingQuery.data ?? cruise?.primaryStaffing ?? null
  const canEditStaffing = Boolean(request && isShipManagerActionableStaffing(request))

  const refreshAll = () => {
    setRefreshTick(tick => tick + 1)
    if (activeRequestId) staffingQuery.retry()
    onChanged()
  }

  const tabs: { key: ShipOperationSection; label: string }[] = []
  if (hasStaffing) {
    tabs.push({ key: 'staffing', label: 'Phương án khu vực & nhân sự' })
  }
  tabs.push({
    key: 'service-locations',
    label: cruise?.pendingServiceLocations
      ? `Dịch vụ cần bố trí (${cruise.pendingServiceLocations})`
      : 'Dịch vụ cần bố trí',
  })
  if (showHandoffTab) {
    tabs.push({ key: 'handoff', label: 'Xác nhận tàu độc lập' })
  }

  const cruiseTitle = cruise?.cruiseName ?? request?.cruiseName ?? 'Phương án vận hành'
  const cruiseCode = cruise?.cruiseCode ?? request?.cruiseCode ?? ''
  const departure = cruise?.departureAt ?? request?.departure ?? null
  const returning = cruise?.returnAt ?? request?.returning ?? null
  const scheduleFallback = (contextLoading || staffingQuery.loading)
    ? 'Đang tải lịch…'
    : (contextUnavailable || staffingQuery.error)
      ? 'Chưa xác minh lịch'
      : 'Chưa có lịch'

  return (
    <div className={styles.stack}>
      <div className={styles.detailHeader}>
        <PageHeader
          title={cruiseTitle}
          actions={
            <>
              <ButtonLink
                tone="secondary"
                size="compact"
                autoWidth
                to={`/ship-management/preparation/${encodeURIComponent(cruiseId)}?section=preparation`}
              >
                Hồ sơ chuẩn bị chuyến
              </ButtonLink>
              <Button tone="secondary" size="compact" autoWidth onClick={refreshAll}>
                Làm mới
              </Button>
              <Button tone="secondary" size="compact" autoWidth onClick={onBack}>
                Quay lại danh sách
              </Button>
            </>
          }
        />
      </div>

      <div className={styles.requestHeader}>
        <div className={styles.requestTitleRow}>
          <div>
            <h2>{cruiseCode ? `${cruiseCode} · ${cruiseTitle}` : cruiseTitle}</h2>
            <p className={styles.subtle}>
              {cruise?.shipName ? `${cruise.shipName} · ` : ''}
              {departure
                ? `${formatDateTime(departure, scheduleFallback)} – ${formatDateTime(returning, scheduleFallback)} (giờ Việt Nam)`
                : scheduleFallback}
            </p>
          </div>
          <div className={styles.rowMeta} role="status">
            {request && (
              <Badge
                label={staffingStatusLabel(request)}
                tone={
                  request.status === 'OPS_APPROVED'
                    ? (staffingNeedsReview(request) ? 'warning' : 'success')
                    : canEditStaffing
                      ? 'warning'
                      : 'info'
                }
              />
            )}
            {request && staffingNeedsReview(request) && (
              <Badge label="Cần rà soát lại" tone="warning" />
            )}
          </div>
        </div>
      </div>

      {cruise && cruise.staffingRequests.length > 1 && effectiveSection === 'staffing' && (
        <Panel title="Chọn phiên bản yêu cầu nhân sự của chuyến">
          <div className={styles.inlineActions}>
            {cruise.staffingRequests.map(req => (
              <Button
                key={req.id}
                size="compact"
                autoWidth
                tone={req.id === activeRequestId ? 'primary' : 'secondary'}
                onClick={() => setSelectedRequestId(req.id)}
              >
                Bản #{req.revision} · {staffingStatusLabel(req)}
              </Button>
            ))}
          </div>
        </Panel>
      )}

      {tabs.length > 1 && (
        <Tabs
          id="ship-ops-detail-tabs"
          label="Các phần công việc của chuyến"
          value={effectiveSection}
          items={tabs}
          onChange={key => onSelectSection(key as ShipOperationSection)}
        />
      )}

      {effectiveSection === 'staffing' && (
        <div className={styles.stack}>
          {staffingQuery.loading && !request && <Loading label="Đang tải phương án khu vực & nhân sự…" />}
          {staffingQuery.error && !request && (
            <Notice
              tone={staffingQuery.error instanceof ApiError && [403, 404].includes(staffingQuery.error.status) ? 'warning' : 'error'}
              title="Chưa mở được phương án khu vực & nhân sự"
            >
              <p>{staffingError(staffingQuery.error)}</p>
              <Button tone="secondary" size="compact" autoWidth onClick={staffingQuery.retry}>
                Thử lại
              </Button>
            </Notice>
          )}
          {staffingQuery.error && request && (
            <Notice tone="error" title="Chưa cập nhật được phiên bản mới nhất">
              <p>Đang hiển thị dữ liệu gần nhất. Hãy tải lại trước khi thực hiện thao tác.</p>
              <Button tone="secondary" size="compact" autoWidth onClick={staffingQuery.retry}>
                Thử lại
              </Button>
            </Notice>
          )}
          {request && (
            <>
              <StaffingV2
                key={`${request.id}:${request.revision}`}
                request={request}
                refreshKey={refreshTick}
                initialServiceId={requestedServiceId || undefined}
                readOnly={!canEditStaffing}
                unavailable={Boolean(staffingQuery.refreshing || staffingQuery.error)}
                onChanged={() => {
                  staffingQuery.retry()
                  onChanged()
                }}
                onCompleted={() => {
                  onChanged()
                  onBack()
                }}
              />
              {request.status === 'PENDING_SHIP_REVIEW' && (
                <PreparationEvidence
                  cruiseId={request.cruiseId}
                  sectionCode="TECHNICAL_NAUTICAL"
                  refreshKey={refreshTick}
                  onChanged={refreshAll}
                />
              )}
            </>
          )}
        </div>
      )}

      {effectiveSection === 'service-locations' && (
        <ServiceLocationRequests
          key={`${cruiseId}:${refreshTick}`}
          cruiseId={cruiseId}
          shipManagerMode
          onAssignService={(serviceId, assignmentRequestId) => {
            if (assignmentRequestId) setSelectedRequestId(assignmentRequestId)
            onSelectSection('staffing', {
              requestId: assignmentRequestId ?? (activeRequestId || undefined),
              serviceId,
            })
          }}
          onChanged={onChanged}
        />
      )}

      {effectiveSection === 'handoff' && (
        cruise?.handoffTask && !cruise.managedByV2Staffing ? (
          <Panel title="Xác nhận tàu độc lập">
            <ShipHandoffWorkItem
              task={cruise.handoffTask}
              current={!staffingQuery.refreshing}
              onChanged={onChanged}
            />
          </Panel>
        ) : (
          <Empty title="Xác nhận tàu đã được tích hợp trong Phương án khu vực & nhân sự">
            <p>Chuyến này đang vận hành theo quy trình V2 nên không cần xác nhận tàu riêng lẻ.</p>
          </Empty>
        )
      )}
    </div>
  )
}
