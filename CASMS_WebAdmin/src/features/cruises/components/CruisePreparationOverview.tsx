import { domainStatus } from '@/shared/i18n/business-copy'
import { journeyTime } from '@/shared/lib/journey-time'
import { Badge, Button, Loading, Notice } from '@/shared/ui'
import type { PlanView } from '../api/mainflow-api'
import { cruiseStatusLabels, itineraryStatusLabels, type CruiseDetailView } from '../model/cruise-view'
import { saleStateLabel } from '../model/sale-state'
import { planReviewStates } from '../model/plan-review'
import styles from './DeparturePreparation.module.css'

function cruiseStatusTone(status: CruiseDetailView['cruise']['status']) {
  if (status === 'PUBLISHED' || status === 'COMPLETED') return 'success' as const
  if (status === 'IN_PROGRESS') return 'info' as const
  if (status === 'CANCELLED') return 'error' as const
  return 'neutral' as const
}

export function CruisePreparationOverview({
  detail,
  plan,
  loading,
  error,
  onRetry,
  saleState,
  saleLoading = false,
  saleError,
  showPlan = true,
  showSale = true,
}: {
  detail: CruiseDetailView
  plan: PlanView | null | undefined
  loading: boolean
  error: unknown
  onRetry: () => void
  saleState?: string | null
  saleLoading?: boolean
  saleError?: unknown
  showPlan?: boolean
  showSale?: boolean
}) {
  const { cruise } = detail
  const baseState = showPlan && !loading && !error && plan
    ? plan.planStatus === 'APPROVED'
      && ((plan.planBlockers?.length ?? 0) > 0 || plan.readyBlockers?.includes('PLAN_APPROVAL_REQUIRED'))
      ? { title: 'Kế hoạch cần đối chiếu lại', tone: 'warning' as const }
      : planReviewStates[plan.planStatus]
    : null
  const durationSummary = [
    cruise.cruiseType ? domainStatus('cruise.duration', cruise.cruiseType) : null,
    detail.itinerary?.itineraryType ? domainStatus('route.type', detail.itinerary.itineraryType) : null,
  ]
    .filter(Boolean)
    .join(' · ')
  const passengerSummary = cruise.expectedPassengerCount == null
    ? 'Chưa nhập số khách'
    : `${cruise.expectedPassengerCount} khách dự kiến`
  const shipName = detail.ship?.shipName
    ?? (detail.supplementaryLoading ? 'Đang tải…' : cruise.shipId ? 'Chưa tải được thông tin tàu' : 'Chưa phân công tàu')

  return (
    <section className={styles.objectHeader} aria-label="Tóm tắt chuyến khởi hành">
      {showPlan && loading && <Loading label="Đang tải tiến độ hồ sơ…" />}
      {showPlan && error != null && (
        <Notice title="Chưa đọc được hồ sơ" tone="error">
          <Button tone="secondary" size="compact" autoWidth onClick={onRetry}>
            Tải lại hồ sơ
          </Button>
        </Notice>
      )}
      {showPlan && plan?.planStatus === 'REVISION_REQUESTED' && plan.reason && (
        <p className={styles.overviewRevisionAlert}>
          Quản lý vận hành yêu cầu bổ sung: {plan.reason}
        </p>
      )}

      <dl className={styles.objectJourney}>
        <div>
          <dt>Khởi hành</dt>
          <dd>
            <strong>{journeyTime(cruise.departureDatetime)}</strong>
            <span>{detail.departurePort?.portName || 'Chưa xác định cảng đi'} · Giờ tàu (UTC+7)</span>
          </dd>
        </div>
        <div>
          <dt>Kết thúc dự kiến</dt>
          <dd>
            <strong>{journeyTime(cruise.returnDatetime)}</strong>
            <span>{detail.returnPort?.portName || 'Chưa xác định cảng về'}</span>
          </dd>
        </div>
        <div>
          <dt>Tàu & quy mô</dt>
          <dd>
            <strong>{shipName}</strong>
            <span>{[passengerSummary, durationSummary].filter(Boolean).join(' · ')}</span>
          </dd>
        </div>
      </dl>

      <dl className={styles.objectStatusStrip}>
        <div>
          <dt>Trạng thái chuyến</dt>
          <dd><Badge label={cruiseStatusLabels[cruise.status]} tone={cruiseStatusTone(cruise.status)} /></dd>
        </div>
        {showPlan && (
          <div>
            <dt>Hồ sơ kế hoạch</dt>
            <dd>
              {baseState
                ? <Badge label={baseState.title} tone={baseState.tone} />
                : loading
                  ? 'Đang tải…'
                  : 'Chưa đọc được hồ sơ'}
            </dd>
          </div>
        )}
        {detail.itinerary?.status && (
          <div>
            <dt>Lịch trình</dt>
            <dd>{itineraryStatusLabels[detail.itinerary.status] ?? detail.itinerary.status}</dd>
          </div>
        )}
        {showSale && (
          <div>
            <dt>Nhận đặt chỗ</dt>
            <dd>{saleLoading ? 'Đang tải…' : saleError ? 'Chưa đọc được trạng thái bán' : saleStateLabel(saleState)}</dd>
          </div>
        )}
        {showPlan && plan?.readyStatus && (
          <div>
            <dt>Sẵn sàng mở bán</dt>
            <dd>{plan.readyNeedsRefresh ? 'Cần cập nhật xác nhận' : domainStatus('cruise.ready', plan.readyStatus)}</dd>
          </div>
        )}
        {cruise.sourceTripCode && (
          <div>
            <dt>Lịch trình mẫu</dt>
            <dd>
              {cruise.sourceTripCode}
              {cruise.sourceVersionNumber != null ? ` · Phiên bản ${cruise.sourceVersionNumber}` : ''}
            </dd>
          </div>
        )}
      </dl>
    </section>
  )
}
