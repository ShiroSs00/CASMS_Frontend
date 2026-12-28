/**
 * Accessible OceVie data-visualization components for Passenger Overview (/my-trips):
 * 1. PassengerJourneyTimeline — interactive port itinerary stepper from PersonalTripDetailView.itinerary[]
 * 2. PassengerEntitlementProgress — truthful entitlement state & category breakdown from PersonalTripDetailView.entitlements[]
 * Zero external dependencies; never fabricates quota percentages or disembark/pickup counts.
 */
import { useState } from 'react'
import { Badge } from '@/shared/ui'
import type { PersonalTripDetailView } from '../api/clean-core-passenger-api'
import { formatDateTimeIct } from '../lib/clean-core-format'
import {
  buildPassengerEntitlementSummary,
  resolveJourneyStopPhase,
  passengerBenefitState,
  selectRelevantTripStop,
} from '../lib/passenger-overview'
import overviewStyles from '../pages/CleanCoreMyTripsOverview.module.css'

const CATEGORY_LABELS: Record<string, string> = {
  ONBOARD_SERVICE: 'Dịch vụ trên tàu',
  ONBOARD_ACTIVITY: 'Hoạt động trên tàu',
  SHORE_ACTIVITY: 'Hoạt động trên bờ',
  SHIP_INCLUDED: 'Tiện ích trên tàu',
  ACTIVITY: 'Hoạt động',
  DINING: 'Ẩm thực',
  SERVICE: 'Dịch vụ',
  WELLNESS: 'Thư giãn',
  EXCURSION: 'Tham quan',
  TRANSPORT: 'Di chuyển',
  ACCOMMODATION: 'Lưu trú',
  ENTERTAINMENT: 'Giải trí',
  OTHER: 'Khác',
}

const pctFormatter = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 })

export function PassengerJourneyTimeline({
  detail,
  nowMs,
}: {
  detail: PersonalTripDetailView
  nowMs: number
}) {
  const ordered = [...detail.itinerary].sort((a, b) => a.seq - b.seq)
  const [selectedSeq, setSelectedSeq] = useState<number | null>(null)

  if (ordered.length === 0) return null

  const activeStop = ordered.find(s => s.seq === selectedSeq)
    ?? selectRelevantTripStop(detail, nowMs)?.stop

  return (
    <section className={overviewStyles.vizCard} aria-label="Dòng thời gian hành trình chuyến đi">
      <div className={overviewStyles.vizHeader}>
        <div>
          <h3 className={overviewStyles.vizTitle}>Hành trình qua các điểm dừng</h3>
          <p className={overviewStyles.vizSubtitle}>
            Chọn từng chặng để xem giờ đến, giờ rời cảng hiệu lực và hạn có mặt lại trên tàu (giờ Việt Nam)
          </p>
        </div>
        <span className={overviewStyles.vizUnit}>{ordered.length} chặng</span>
      </div>

      <ol className={overviewStyles.journeyStepper}>
        {ordered.map(stop => {
          const phase = resolveJourneyStopPhase(stop, nowMs)
          const isSelected = activeStop?.seq === stop.seq
          const portLabel = stop.portName ?? stop.portCode
          const phaseLabel = phase === 'DEPARTED'
            ? 'Đã rời cảng'
            : phase === 'ARRIVED'
              ? 'Đang tại cảng'
              : phase === 'AWAITING' ? 'Chờ cập nhật từ tàu' : 'Chặng sắp tới'
          const arrival = stop.actualArrivedAt ?? stop.effectiveArrivalAt ?? stop.plannedArrivalAt
          return (
            <li key={`${stop.seq}-${stop.portCode}`} className={overviewStyles.journeyStepItem}>
              <button
                type="button"
                className={`${overviewStyles.journeyStepBtn} ${isSelected ? overviewStyles.journeyStepBtnActive : ''}`.trim()}
                aria-pressed={isSelected}
                onClick={() => setSelectedSeq(stop.seq)}
                onFocus={() => setSelectedSeq(stop.seq)}
              >
                <span
                  className={`${overviewStyles.journeyDot} ${
                    phase === 'DEPARTED'
                      ? overviewStyles.journeyDotDone
                      : phase === 'ARRIVED'
                        ? overviewStyles.journeyDotCurrent
                        : ''
                  }`.trim()}
                  aria-hidden="true"
                />
                <span className={overviewStyles.journeyStepBody}>
                  <span className={overviewStyles.journeyStepEyebrow}>
                    Chặng {stop.seq} · {phaseLabel}
                  </span>
                  <strong className={overviewStyles.journeyStepPort}>{portLabel}</strong>
                  <span className={overviewStyles.journeyStepTime}>
                    {arrival ? (stop.actualArrivedAt ? 'Đến lúc ' : 'Dự kiến đến ') + formatDateTimeIct(arrival) : 'Đang cập nhật giờ'}
                  </span>
                  {stop.delayMinutes !== null && stop.delayMinutes > 0 && (
                    <Badge label={`Lệch ${stop.delayMinutes} phút`} tone="warning" />
                  )}
                </span>
              </button>
            </li>
          )
        })}
      </ol>

      {!activeStop ? (
        <p className={overviewStyles.vizNote}>Chưa có chặng tiếp theo. Chọn một chặng để xem chi tiết.</p>
      ) : (
        <div className={overviewStyles.journeyDetailBox} role="status" aria-live="polite">
          <div className={overviewStyles.journeyDetailTop}>
            <strong>Chặng {activeStop.seq}: {activeStop.portName ?? activeStop.portCode}</strong>
            {activeStop.allAboardDeadlineAt && !activeStop.actualDepartedAt && Date.parse(activeStop.allAboardDeadlineAt) > nowMs && (
              <Badge label={`Hạn lên tàu lại: ${formatDateTimeIct(activeStop.allAboardDeadlineAt)}`} tone="info" />
            )}
          </div>
          <div className={overviewStyles.journeyDetailFacts}>
            <span>
              {activeStop.actualArrivedAt ? 'Đã đến lúc' : 'Dự kiến đến lúc'}{' '}
              <strong>
                {activeStop.actualArrivedAt ?? activeStop.effectiveArrivalAt ?? activeStop.plannedArrivalAt
                  ? formatDateTimeIct(activeStop.actualArrivedAt ?? activeStop.effectiveArrivalAt ?? activeStop.plannedArrivalAt!)
                  : 'Chưa cập nhật'}
              </strong>
            </span>
            <span>
              {activeStop.actualDepartedAt ? 'Đã rời cảng lúc' : 'Dự kiến rời cảng lúc'}{' '}
              <strong>
                {activeStop.actualDepartedAt ?? activeStop.effectiveDepartureAt ?? activeStop.plannedDepartureAt
                  ? formatDateTimeIct(activeStop.actualDepartedAt ?? activeStop.effectiveDepartureAt ?? activeStop.plannedDepartureAt!)
                  : 'Chưa cập nhật'}
              </strong>
            </span>
            {activeStop.earliestDisembarkAt && (
              <span>
                Lên bờ sớm nhất: <strong>{formatDateTimeIct(activeStop.earliestDisembarkAt)}</strong>
              </span>
            )}
          </div>
          {activeStop.publicSafeMessage && (
            <p className={overviewStyles.vizNote}>{activeStop.publicSafeMessage}</p>
          )}
        </div>
      )}
    </section>
  )
}

export function PassengerEntitlementProgress({
  detail,
  nowMs,
}: {
  detail: PersonalTripDetailView
  nowMs: number
}) {
  const summary = buildPassengerEntitlementSummary(detail, nowMs)
  const [focusedKey, setFocusedKey] = useState<string | null>(null)

  if (summary.totalCount === 0) return null

  const segments = [
    { key: 'used', label: 'Đã sử dụng', count: summary.usedCount, color: 'var(--success, #167347)' },
    { key: 'scheduled', label: 'Đang có khung giờ', count: summary.scheduledNowCount, color: 'var(--fg-2, #0E6B7A)' },
    { key: 'available', label: 'Còn hiệu lực', count: summary.availableCount, color: 'var(--fg, #0B2A4A)' },
    { key: 'future', label: 'Chưa đến hạn', count: summary.futureCount, color: 'var(--ocevie-gold-text, #8A6900)' },
    { key: 'expired', label: 'Hết hiệu lực', count: summary.expiredCount, color: 'var(--muted, #506777)' },
    { key: 'other', label: 'Chưa xác định', count: summary.otherCount, color: 'var(--border, #718391)' },
  ].filter(s => s.count > 0)

  const focused = segments.find(s => s.key === focusedKey) ?? null

  const stateBadgeFor = (ent: PersonalTripDetailView['entitlements'][number]) => {
    switch (passengerBenefitState(ent, nowMs)) {
      case 'used': return { label: 'Đã sử dụng', tone: 'success' as const }
      case 'scheduled': return { label: 'Đang có khung giờ', tone: 'info' as const }
      case 'available': return { label: 'Còn hiệu lực', tone: 'neutral' as const }
      case 'expired': return { label: 'Hết hiệu lực', tone: 'warning' as const }
      case 'future': return { label: 'Chưa đến hạn', tone: 'neutral' as const }
      default: return { label: 'Chưa xác định', tone: 'warning' as const }
    }
  }

  return (
    <section className={overviewStyles.vizCard} aria-label="Tiến độ và cơ cấu quyền lợi trên chuyến">
      <div className={overviewStyles.vizHeader}>
        <div>
          <h3 className={overviewStyles.vizTitle}>Quyền lợi cá nhân của bạn trên chuyến</h3>
          <p className={overviewStyles.vizSubtitle}>
            Bạn có {summary.totalCount} quyền lợi thuộc vé này:{' '}
            {segments.map(s => `${s.count} ${s.label.toLowerCase()}`).join(' · ')}
          </p>
        </div>
        <span className={overviewStyles.vizUnit}>Tổng {summary.totalCount} quyền lợi</span>
      </div>

      <div className={overviewStyles.entitlementBar} role="list" aria-label="Phân bổ trạng thái quyền lợi">
        {segments.map(seg => {
          const pct = (seg.count / summary.totalCount) * 100
          return (
            <div
              key={seg.key}
              role="listitem"
              style={{ flexGrow: seg.count, display: 'flex', minWidth: 28 }}
            >
              <button
                type="button"
                className={overviewStyles.entitlementSeg}
                style={{ flex: 1, height: '100%', background: seg.color }}
                aria-label={`${seg.label}: ${seg.count} / ${summary.totalCount} quyền lợi`}
                onMouseEnter={() => setFocusedKey(seg.key)}
                onMouseLeave={() => setFocusedKey(null)}
                onFocus={() => setFocusedKey(seg.key)}
                onBlur={() => setFocusedKey(null)}
              >
                {pct >= 28 ? `${seg.label}: ${seg.count}` : seg.count}
              </button>
            </div>
          )
        })}
      </div>

      <div className={overviewStyles.entitlementChecklist}>
        {detail.entitlements.map(ent => {
          const badge = stateBadgeFor(ent)
          const catLabel = CATEGORY_LABELS[(ent.benefitCategory || 'OTHER').toUpperCase()] ?? 'Dịch vụ khác'
          return (
            <div key={ent.entitlementId} className={overviewStyles.entitlementCheckItem}>
              <div style={{ minWidth: 0 }}>
                <strong style={{ display: 'block', fontSize: 13.5, color: 'var(--fg, #0b2a4a)' }}>{ent.offeringName}</strong>
                <span style={{ fontSize: 12, color: 'var(--muted, #506777)' }}>
                  {catLabel}
                  {ent.locationSummary ? ` · ${ent.locationSummary}` : ''}
                </span>
              </div>
              <Badge label={badge.label} tone={badge.tone} />
            </div>
          )
        })}
      </div>

      {focused && (
        <div className={overviewStyles.journeyDetailBox} role="status" aria-live="polite">
          <span>
            <strong>{focused.label}:</strong> {focused.count} / {summary.totalCount} quyền lợi (
            {pctFormatter.format((focused.count / summary.totalCount) * 100)}%)
          </span>
        </div>
      )}
    </section>
  )
}
