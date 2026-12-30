import { useState } from 'react'
import { AlertCircle, AlertTriangle, CheckCircle2, Clock } from 'lucide-react'
import { Badge, Button } from '@/shared/ui'
import {
  formatFeasibilityIssueVi,
  formatPlanningSourceVi,
  type DraftLegPreviewView,
  type FeasibilityStatus,
} from './planning-api'
import {
  canApplyRecommendedArrival,
  deduplicateFeasibilityIssues,
  formatIctArrivalReference,
  formatStrictKnots,
  formatStrictMinutes,
} from './draft-leg-preview-helpers'
import styles from './PlanningWorkspace.module.css'

function statusMeta(status: FeasibilityStatus): {
  label: string
  tone: 'success' | 'warning' | 'error' | 'neutral'
  icon: typeof CheckCircle2
} {
  switch (status) {
    case 'FEASIBLE':
      return { label: 'Khả thi', tone: 'success', icon: CheckCircle2 }
    case 'WARNING':
      return { label: 'Hợp lệ (cần lưu ý)', tone: 'warning', icon: AlertTriangle }
    case 'BLOCKED':
      return { label: 'Không khả thi', tone: 'error', icon: AlertCircle }
    default:
      return { label: 'Chưa đủ dữ liệu', tone: 'neutral', icon: Clock }
  }
}

export function DraftLegPreviewCard({
  leg,
  fromPortLabel,
  toPortLabel,
  loading,
  hasError,
  onApplyRecommended,
  onFocusStop,
}: {
  leg: DraftLegPreviewView
  fromPortLabel: string
  toPortLabel: string
  loading: boolean
  hasError: boolean
  onApplyRecommended?: (recommendedArrivalIso: string) => void
  onFocusStop?: (stopSeq: number, field?: string | null) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const meta = statusMeta(leg.status)
  const StatusIcon = meta.icon
  const dedupedIssues = deduplicateFeasibilityIssues(leg.issues)
  const allowApply = canApplyRecommendedArrival(leg, loading, hasError) && Boolean(onApplyRecommended)

  const hasArrivalNotSelected = dedupedIssues.some(i => i.code === 'ARRIVAL_TIME_NOT_SELECTED')
  const hasTooFastBlocker = dedupedIssues.some(
    i => i.code === 'LEG_TIME_INSUFFICIENT' || i.code === 'LEG_MAX_SPEED_EXCEEDED',
  )

  return (
    <div
      className={styles.readinessCard}
      aria-label={`Xem trước chặng ${fromPortLabel} đến ${toPortLabel}`}
      style={{ gap: 8 }}
    >
      <div className={styles.cardHeaderRow}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <StatusIcon size={16} aria-hidden="true" />
          <strong>
            Chặng #{leg.seq}: {fromPortLabel} → {toPortLabel}
          </strong>
        </span>
        <Badge
          label={hasArrivalNotSelected && leg.status === 'UNKNOWN' ? 'Chọn giờ đến' : meta.label}
          tone={meta.tone}
        />
      </div>

      {/* Summary line: distance, minimum, recommended, allocated */}
      <div className={styles.metaText}>
        Khoảng cách: <strong>{leg.confirmedDistanceNauticalMiles !== null ? `${leg.confirmedDistanceNauticalMiles} hải lý` : '—'}</strong> ·{' '}
        Tối thiểu cần: <strong>{formatStrictMinutes(leg.minimumTravelMinutes)}</strong> ·{' '}
        Đề xuất: <strong>{formatStrictMinutes(leg.recommendedTravelMinutes)}</strong> ·{' '}
        Phân bổ: <strong>{formatStrictMinutes(leg.allocatedSailingMinutes)}</strong> ·{' '}
        Dư/Thiếu:{' '}
        <strong>
          {leg.slackMinutes === null
            ? '—'
            : leg.slackMinutes < 0
              ? `Thiếu ${Math.abs(leg.slackMinutes)} phút`
              : leg.slackMinutes === 0
                ? 'Vừa đủ'
                : `Dư ${leg.slackMinutes} phút`}
        </strong>
      </div>

      {/* Separated Earliest / Recommended / Selected arrival timestamps */}
      <div className={styles.kpiGrid}>
        <div className={styles.kpiCard}>
          <span className={styles.kpiLabel}>Đến sớm nhất</span>
          <span className={styles.metaText}>
            <strong>{formatIctArrivalReference(leg.earliestArrivalAt, leg.plannedDepartureAt)}</strong>
          </span>
        </div>
        <div className={styles.kpiCard}>
          <span className={styles.kpiLabel}>Giờ đến đề xuất</span>
          <span className={styles.metaText}>
            <strong>{formatIctArrivalReference(leg.recommendedArrivalAt, leg.plannedDepartureAt)}</strong>
          </span>
        </div>
        <div className={styles.kpiCard}>
          <span className={styles.kpiLabel}>Giờ đã chọn</span>
          <span className={styles.metaText}>
            <strong>{leg.plannedArrivalAt ? formatIctArrivalReference(leg.plannedArrivalAt, leg.plannedDepartureAt) : 'Chưa chọn'}</strong>
          </span>
        </div>
      </div>

      {hasTooFastBlocker && leg.earliestArrivalAt && (
        <div className={styles.metaText} style={{ color: 'var(--danger, #b42318)' }}>
          Mốc đến sớm nhất khả thi: <strong>{formatIctArrivalReference(leg.earliestArrivalAt, leg.plannedDepartureAt)}</strong>
        </div>
      )}

      {/* Action row: Apply recommended + expand details */}
      <div className={styles.actionRow}>
        {allowApply && leg.recommendedArrivalAt && onApplyRecommended && (
          <Button
            type="button"
            tone="secondary"
            size="compact"
            autoWidth
            disabled={loading || hasError}
            onClick={() => onApplyRecommended(leg.recommendedArrivalAt!)}
          >
            Dùng giờ đề xuất
          </Button>
        )}
        <Button
          type="button"
          tone="text"
          size="compact"
          autoWidth
          aria-expanded={expanded}
          onClick={() => setExpanded(v => !v)}
        >
          {expanded ? 'Ẩn chi tiết tốc độ & dự phòng' : 'Xem chi tiết tốc độ & dự phòng'}
        </Button>
      </div>

      {expanded && (
        <div className={styles.metaText} style={{ borderTop: '1px solid var(--border-soft, #d5e0e4)', paddingTop: 8 }}>
          <div>
            Thời gian tuyến xác nhận: <strong>{formatStrictMinutes(leg.confirmedTravelMinutes)}</strong> ·{' '}
            Dự phòng bắt buộc: <strong>{formatStrictMinutes(leg.mandatoryBufferMinutes)}</strong> ·{' '}
            Dự phòng bổ sung: <strong>{formatStrictMinutes(leg.optionalReserveMinutes)}</strong>
          </div>
          <div>
            Tốc độ tối đa tàu: <strong>{formatStrictKnots(leg.vesselMaxSpeedKnots)}</strong> ·{' '}
            Tốc độ hành trình tàu: <strong>{formatStrictKnots(leg.vesselCruisingSpeedKnots)}</strong>
            {leg.cruisingSpeedSource ? ` (${formatPlanningSourceVi(leg.cruisingSpeedSource).label})` : ''} ·{' '}
            Tốc độ trung bình yêu cầu: <strong>{formatStrictKnots(leg.requiredAverageSpeedKnots)}</strong>
          </div>
        </div>
      )}

      {dedupedIssues.length > 0 && (
        <ul style={{ margin: '4px 0 0', paddingLeft: 18, fontSize: '0.82rem' }}>
          {dedupedIssues.map((iss, idx) => {
            const canFocus = Boolean(onFocusStop && (iss.code === 'STOP_NOT_ELIGIBLE' || iss.code === 'STOP_TIME_INVALID'))
            const targetSeq = iss.stopSeq ?? leg.toStopSeq
            return (
              <li key={`${iss.code}-${idx}`}>
                {formatFeasibilityIssueVi(iss)}
                {canFocus && (
                  <>
                    {' '}
                    <button
                      type="button"
                      onClick={() => onFocusStop?.(targetSeq, iss.field)}
                      style={{ background: 'none', border: 'none', color: 'var(--fg-2, #0e6b7a)', textDecoration: 'underline', cursor: 'pointer', padding: 0 }}
                    >
                      Đi tới điểm dừng #{targetSeq}
                    </button>
                  </>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
