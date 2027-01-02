import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Badge, Button, Icon, Notice, type IconName } from '@/shared/ui'
import type { OperationsCruiseItem, ReportMetadata } from './dashboard-api'
import {
  formatAsOfLabel,
  formatCruiseStatusLabel,
  formatDataCompleteness,
  formatVnShortDateTime,
  formatVnTime,
  formatYmdShort,
  formatYmdWeekdayShort,
  cruiseStatusTone,
  parseInstantMs,
  todayVnYmd,
} from './dashboard-format'
import {
  buildShipScheduleLanes,
  clipIntervalToWindow,
  type ScheduleWindowSpec,
} from './dashboard-logic'
import styles from './Dashboard.module.css'

export function DashboardFilterFields({ label, grid, children }: {
  label: string
  grid: string
  children: ReactNode
}) {
  const id = useId()
  const [expanded, setExpanded] = useState(false)
  return (
    <>
      <div className={styles.mobileFilterToggle}>
        <Button type="button" tone="secondary" aria-controls={id} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Thu gọn bộ lọc' : label}
          <Icon name={expanded ? 'chevronUp' : 'chevronDown'} size={16} />
        </Button>
      </div>
      <div id={id} className={`${grid} ${expanded ? '' : styles.mobileFilterCollapsed}`}>
        {children}
      </div>
    </>
  )
}

export function DashboardHeader({
  title,
  subtitle,
  meta,
  staleNotice,
  loading,
  onReload,
  primaryAction,
  secondaryAction,
}: {
  title: string
  subtitle: ReactNode
  meta?: ReportMetadata | null
  staleNotice?: string | null
  loading: boolean
  onReload: () => void
  primaryAction?: ReactNode
  secondaryAction?: ReactNode
}) {
  const completeness = meta ? formatDataCompleteness(meta.dataCompleteness) : null
  const asOfCompact = meta?.asOf ? formatVnShortDateTime(meta.asOf) : null
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <div className={styles.pageTop}>
        <div className={styles.pageTitleBlock}>
          <h1 className={styles.pageTitle}>{title}</h1>
          <div className={styles.headerMetaInline}>
            <span className={styles.pageSubtitle}>{subtitle}</span>
            {asOfCompact && (
              <span title={formatAsOfLabel(meta?.asOf)}>· Cập nhật {asOfCompact}</span>
            )}
            {completeness?.isPartial && <Badge label={completeness.label} tone="warning" />}
          </div>
        </div>
        <div className={styles.headerControls}>
          <button
            type="button"
            className={styles.headerRefreshBtn}
            disabled={loading}
            title={meta ? formatAsOfLabel(meta.asOf) : 'Tải lại số liệu'}
            onClick={onReload}
          >
            <Icon name="refreshCw" size={14} />
            <span>{loading ? 'Đang tải…' : 'Tải lại'}</span>
          </button>
          {secondaryAction}
          {primaryAction}
        </div>
      </div>
      {staleNotice && (
        <Notice tone="warning" title="Đang hiển thị số liệu đã tải trước đó">
          {staleNotice}
        </Notice>
      )}
    </div>
  )
}

export function PriorityAlertStrip({
  tone = 'warning',
  title,
  description,
  primaryLabel,
  onPrimary,
  secondaryAction,
  disabledPrimary = false,
}: {
  tone?: 'info' | 'warning' | 'error'
  title: string
  description: string
  primaryLabel: string
  onPrimary: () => void
  secondaryAction?: ReactNode
  disabledPrimary?: boolean
}) {
  const toneClass = tone === 'error'
    ? styles.priorityStripError
    : tone === 'warning'
      ? styles.priorityStripWarning
      : ''
  return (
    <section className={`${styles.priorityStrip} ${toneClass}`.trim()} aria-label="Ưu tiên xử lý ngay">
      <div className={styles.priorityStripMain}>
        <span className={styles.priorityStripIcon} aria-hidden="true">
          <Icon name={tone === 'error' ? 'circleAlert' : tone === 'warning' ? 'triangleAlert' : 'info'} size={18} />
        </span>
        <div className={styles.priorityStripText}>
          <span className={styles.priorityStripTitle}>{title}</span>
          <span className={styles.priorityStripBody}>{description}</span>
        </div>
      </div>
      <div className={styles.priorityStripActions}>
        {secondaryAction}
        <Button type="button" tone="primary" size="compact" autoWidth disabled={disabledPrimary} onClick={onPrimary}>
          <span>{primaryLabel}</span>
          <Icon name="chevronRight" size={15} />
        </Button>
      </div>
    </section>
  )
}

export function ViewToggle<T extends string>({
  items,
  activeId,
  onChange,
  ariaLabel,
}: {
  items: ReadonlyArray<{ id: T; label: string }>
  activeId: T
  onChange: (id: T) => void
  ariaLabel: string
}) {
  return (
    <div className={styles.segmentedGroup} role="group" aria-label={ariaLabel}>
      {items.map(item => (
        <button
          key={item.id}
          type="button"
          className={`${styles.segmentedBtn} ${activeId === item.id ? styles.segmentedBtnActive : ''}`.trim()}
          aria-pressed={activeId === item.id}
          onClick={() => onChange(item.id)}
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}

export function DashboardFreshnessBar({
  meta,
  staleNotice,
  loading,
  onReload,
  extraScopeNote,
}: {
  meta: ReportMetadata | null
  staleNotice?: string | null
  loading: boolean
  onReload: () => void
  extraScopeNote?: string
}) {
  const completeness = meta ? formatDataCompleteness(meta.dataCompleteness) : null
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <div className={styles.freshnessRow}>
        <div className={styles.freshnessMeta}>
          <span>{formatAsOfLabel(meta?.asOf)}</span>
          {completeness?.isPartial && <Badge label={completeness.label} tone="warning" />}
          {extraScopeNote && <span>· {extraScopeNote}</span>}
        </div>
        <Button type="button" tone="secondary" size="compact" autoWidth busy={loading} onClick={onReload}>
          <Icon name="refreshCw" size={14} />
          <span>Tải lại số liệu</span>
        </Button>
      </div>
      {staleNotice && (
        <Notice tone="warning" title="Đang hiển thị số liệu đã tải trước đó">
          {staleNotice}
        </Notice>
      )}
    </div>
  )
}

export function CommandLeadCard({
  eyebrow,
  title,
  description,
  tone = 'info',
  primaryLabel,
  onPrimary,
  secondaryAction,
  disabledPrimary = false,
}: {
  eyebrow: string
  title: string
  description: string
  tone?: 'info' | 'warning' | 'error'
  primaryLabel: string
  onPrimary: () => void
  secondaryAction?: ReactNode
  disabledPrimary?: boolean
}) {
  const toneClass = tone === 'error'
    ? styles.leadCardError
    : tone === 'warning'
      ? styles.leadCardWarning
      : ''
  return (
    <section className={`${styles.leadCard} ${toneClass}`.trim()} aria-label="Ưu tiên hàng đầu">
      <div style={{ display: 'grid', gap: 6 }}>
        <span className={styles.leadEyebrow}>
          <Icon name={tone === 'error' ? 'circleAlert' : tone === 'warning' ? 'triangleAlert' : 'clock'} size={15} />
          <span>{eyebrow}</span>
        </span>
        <h2 className={styles.leadTitle}>{title}</h2>
        <p className={styles.leadBody}>{description}</p>
      </div>
      <div className={styles.leadActions}>
        <Button type="button" tone="primary" autoWidth disabled={disabledPrimary} onClick={onPrimary}>
          <span>{primaryLabel}</span>
          <Icon name="chevronRight" size={16} />
        </Button>
        {secondaryAction}
      </div>
    </section>
  )
}

export type KpiTileEntry = {
  id: string
  icon: IconName
  label: string
  value: string
  caption: string
  hint?: string
  tone?: 'info' | 'warning' | 'error' | 'success' | 'neutral'
  onClick?: () => void
}

export function KpiTileStrip({
  entries,
  layout = 'row4',
  ariaLabel,
}: {
  entries: readonly KpiTileEntry[]
  layout?: 'row4' | 'grid2x2' | 'row3'
  ariaLabel: string
}) {
  const layoutClass = layout === 'grid2x2'
    ? styles.kpiStrip2x2
    : layout === 'row3'
      ? styles.kpiStrip3
      : ''

  return (
    <section className={`${styles.kpiStrip} ${layoutClass}`.trim()} aria-label={ariaLabel}>
      {entries.map((entry, idx) => {
        const iconToneClass = entry.tone === 'error'
          ? styles.kpiIconDanger
          : entry.tone === 'warning'
            ? styles.kpiIconWarn
            : entry.tone === 'success'
              ? styles.kpiIconSuccess
              : entry.tone === 'neutral'
                ? styles.kpiIconNeutral
                : ''
        const valueToneClass = entry.tone === 'error'
          ? styles.kpiValueDanger
          : entry.tone === 'warning'
            ? styles.kpiValueWarn
            : ''
        const borderLeft = layout === 'grid2x2' ? idx % 2 === 1 : idx > 0
        const borderTop = layout === 'grid2x2' ? idx >= 2 : false
        const cellClasses = `${styles.kpiCell} ${entry.onClick ? styles.kpiCellInteractive : ''} ${borderLeft ? styles.kpiCellBorderLeft : ''} ${borderTop ? styles.kpiCellBorderTop : ''}`.trim()

        const content = (
          <>
            <span className={styles.kpiHead}>
              <span className={`${styles.kpiIcon} ${iconToneClass}`.trim()} aria-hidden="true">
                <Icon name={entry.icon} size={15} />
              </span>
              <span>{entry.label}</span>
              {entry.hint && (
                <span className={styles.kpiHintIcon} title={entry.hint} aria-label={entry.hint}>
                  <Icon name="info" size={13} />
                </span>
              )}
              {entry.onClick && <Icon name="chevronRight" size={14} className={styles.kpiChevron} />}
            </span>
            <strong className={`${styles.kpiValue} ${valueToneClass}`.trim()}>
              {entry.value}
              <span className={styles.srOnly}> — </span>
            </strong>
            <span className={styles.kpiCaption}>{entry.caption}</span>
          </>
        )

        if (entry.onClick) {
          return (
            <button key={entry.id} type="button" className={cellClasses} onClick={entry.onClick}>
              {content}
            </button>
          )
        }
        return (
          <div key={entry.id} className={cellClasses}>
            {content}
          </div>
        )
      })}
    </section>
  )
}

export type DashboardTabItem<T extends string> = {
  id: T
  label: string
  count?: number
}

export function DashboardTabs<T extends string>({
  items,
  activeId,
  onChange,
  ariaLabel,
  flush = false,
}: {
  items: readonly DashboardTabItem<T>[]
  activeId: T
  onChange: (id: T) => void
  ariaLabel: string
  flush?: boolean
}) {
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([])

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const currentIndex = items.findIndex(item => item.id === activeId)
    if (currentIndex < 0) return
    let nextIndex: number | null = null
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % items.length
    else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + items.length) % items.length
    else if (event.key === 'Home') nextIndex = 0
    else if (event.key === 'End') nextIndex = items.length - 1
    if (nextIndex === null) return
    event.preventDefault()
    const target = items[nextIndex]
    if (!target) return
    onChange(target.id)
    btnRefs.current[nextIndex]?.focus()
  }

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`${styles.tabList} ${flush ? styles.tabListFlush : ''}`.trim()}
      onKeyDown={handleKeyDown}
    >
      {items.map((item, idx) => {
        const selected = item.id === activeId
        return (
          <button
            key={item.id}
            ref={el => { btnRefs.current[idx] = el }}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            className={`${styles.tabBtn} ${selected ? styles.tabBtnActive : ''}`.trim()}
            onClick={() => onChange(item.id)}
          >
            <span>{item.label}</span>
            {item.count !== undefined && <span className={styles.tabCount}>{item.count}</span>}
          </button>
        )
      })}
    </div>
  )
}

export function ActionRow({
  eyebrow,
  eyebrowTone = 'info',
  title,
  subtitle,
  badgeLabel,
  badgeTone = 'neutral',
  highlight = false,
  selected = false,
  compact = false,
  truncate = false,
  onClick,
}: {
  eyebrow?: string
  eyebrowTone?: 'info' | 'warning' | 'error'
  title: string
  subtitle?: string
  badgeLabel?: string
  badgeTone?: 'neutral' | 'success' | 'warning' | 'info' | 'error'
  highlight?: boolean
  selected?: boolean
  compact?: boolean
  truncate?: boolean
  onClick: () => void
}) {
  const eyebrowClass = eyebrowTone === 'error'
    ? styles.actionRowEyebrowDanger
    : eyebrowTone === 'warning'
      ? styles.actionRowEyebrowWarn
      : ''
  return (
    <button
      type="button"
      className={`${styles.actionRow} ${compact ? styles.actionRowCompact : ''} ${selected ? styles.actionRowSelected : highlight ? styles.actionRowHighlight : ''}`.trim()}
      aria-current={selected ? 'true' : undefined}
      onClick={onClick}
    >
      <span className={styles.actionRowMain}>
        {eyebrow && <span className={`${styles.actionRowEyebrow} ${eyebrowClass}`.trim()}>{eyebrow}</span>}
        <span
          className={`${styles.actionRowTitle} ${truncate ? styles.actionRowTitleEllipsis : ''}`.trim()}
          title={truncate ? title : undefined}
        >
          {title}
        </span>
        {subtitle && (
          <span
            className={`${styles.actionRowSub} ${truncate ? styles.actionRowSubEllipsis : ''}`.trim()}
            title={truncate ? subtitle : undefined}
          >
            {subtitle}
          </span>
        )}
      </span>
      <span className={styles.actionRowMeta}>
        {badgeLabel && <Badge label={badgeLabel} tone={badgeTone} />}
        <Icon name="chevronRight" size={16} />
      </span>
    </button>
  )
}

export function ProgressRow({
  label,
  valueText,
  current,
  total,
  warn = false,
}: {
  label: string
  valueText: string
  current: number
  total: number
  warn?: boolean
}) {
  const pct = total > 0 ? Math.max(0, Math.min(100, (current / total) * 100)) : 0
  return (
    <div className={styles.progressBlock}>
      <div className={styles.progressHeader}>
        <span className={styles.progressLabel}>{label}</span>
        <span className={styles.progressValue}>{valueText}</span>
      </div>
      <div
        className={styles.progressTrack}
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={current}
      >
        <div
          className={`${styles.progressFill} ${warn ? styles.progressFillWarn : ''}`.trim()}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  )
}

export function FactList({
  items,
}: {
  items: ReadonlyArray<{ term: string; value: ReactNode }>
}) {
  return (
    <dl className={styles.factList}>
      {items.map((item, idx) => (
        <div key={`${item.term}-${idx}`} className={styles.factRow}>
          <dt className={styles.factTerm}>{item.term}</dt>
          <dd className={styles.factValue}>{item.value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function StackedSplitBar({
  segments,
  ariaLabel,
}: {
  segments: ReadonlyArray<{
    id: string
    label: string
    amount: number
    formattedValue: string
    tone: 'primary' | 'gold' | 'muted'
  }>
  ariaLabel: string
}) {
  const total = segments.reduce((acc, s) => acc + Math.max(0, s.amount), 0)
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <div className={styles.splitBar} role="img" aria-label={ariaLabel}>
        {segments.map(seg => {
          const pct = total > 0 ? (Math.max(0, seg.amount) / total) * 100 : 0
          if (pct <= 0) return null
          const cls = seg.tone === 'primary'
            ? styles.splitSegmentPrimary
            : seg.tone === 'gold'
              ? styles.splitSegmentGold
              : styles.splitSegmentMuted
          return <div key={seg.id} className={cls} style={{ width: `${pct}%` }} />
        })}
      </div>
      <div className={styles.splitLegend}>
        {segments.map(seg => {
          const cls = seg.tone === 'primary'
            ? styles.splitSegmentPrimary
            : seg.tone === 'gold'
              ? styles.splitSegmentGold
              : styles.splitSegmentMuted
          return (
            <div key={seg.id} className={styles.splitLegendRow}>
              <span className={styles.splitLegendLabel}>
                <span className={`${styles.legendSwatch} ${cls}`} aria-hidden="true" />
                <span>{seg.label}</span>
              </span>
              <strong>{seg.formattedValue}</strong>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function PaginationControls({
  page,
  size,
  totalElements,
  loading,
  onPageChange,
}: {
  page: number
  size: number
  totalElements: number
  loading: boolean
  onPageChange: (nextPage: number) => void
}) {
  const totalPages = Math.max(1, Math.ceil(totalElements / Math.max(1, size)))
  const safePage = Math.min(Math.max(0, page), totalPages - 1)
  const start = totalElements === 0 ? 0 : Math.min(safePage * size + 1, totalElements)
  const end = totalElements === 0 ? 0 : Math.min(totalElements, (safePage + 1) * size)

  return (
    <div className={styles.paginationBar}>
      <span>
        Hiển thị <strong>{start}–{end}</strong> trên tổng <strong>{totalElements}</strong> bản ghi (Trang {safePage + 1}/{totalPages})
      </span>
      <div className={styles.paginationActions}>
        <Button
          type="button"
          tone="secondary"
          size="compact"
          autoWidth
          disabled={loading || safePage <= 0}
          onClick={() => onPageChange(safePage - 1)}
        >
          <Icon name="chevronLeft" size={15} />
          <span>Trang trước</span>
        </Button>
        <Button
          type="button"
          tone="secondary"
          size="compact"
          autoWidth
          disabled={loading || safePage + 1 >= totalPages}
          onClick={() => onPageChange(safePage + 1)}
        >
          <span>Trang sau</span>
          <Icon name="chevronRight" size={15} />
        </Button>
      </div>
    </div>
  )
}

function calendarBarClass(status: string, leftCut: boolean, rightCut: boolean): string {
  const base = status === 'IN_PROGRESS'
    ? styles.calendarBarInProgress
    : status === 'PENDING_APPROVAL'
      ? styles.calendarBarPending
      : status === 'DRAFT'
        ? styles.calendarBarDraft
        : status === 'COMPLETED'
          ? styles.calendarBarCompleted
          : ''
  return `${styles.calendarBar} ${base} ${leftCut ? styles.calendarBarLeftCut : ''} ${rightCut ? styles.calendarBarRightCut : ''}`.trim()
}

export function FleetCalendarPanel({
  windowSpec,
  cruises,
  overlapConfirmed,
  nowMs,
  onPrev,
  onNext,
  onToday,
  onSpanChange,
  onSelectCruise,
  hideToolbarNavigation = false,
  headerExtra,
  footerExtra,
  embedded = false,
}: {
  windowSpec: ScheduleWindowSpec
  cruises: readonly OperationsCruiseItem[]
  overlapConfirmed: boolean
  nowMs: number
  onPrev: () => void
  onNext: () => void
  onToday: () => void
  onSpanChange: (span: 1 | 7) => void
  onSelectCruise: (cruise: OperationsCruiseItem) => void
  hideToolbarNavigation?: boolean
  headerExtra?: ReactNode
  footerExtra?: ReactNode
  embedded?: boolean
}) {
  const [focusedCruise, setFocusedCruise] = useState<OperationsCruiseItem | null>(null)
  const lanes = buildShipScheduleLanes(cruises, windowSpec.windowFromMs, windowSpec.windowToExclusiveMs)
  const todayStr = todayVnYmd(nowMs)
  const rangeLabel = windowSpec.spanDays === 1
    ? formatYmdShort(windowSpec.anchorYmd)
    : `${formatYmdShort(windowSpec.daysYmd[0])} – ${formatYmdShort(windowSpec.daysYmd[windowSpec.daysYmd.length - 1])}`

  const divs = windowSpec.spanDays === 1 ? 8 : 7
  const ticks = windowSpec.spanDays === 1
    ? ['00:00', '03:00', '06:00', '09:00', '12:00', '15:00', '18:00', '21:00'].map((t, i) => ({
        key: String(i),
        label: t,
        isToday: false,
      }))
    : windowSpec.daysYmd.map(ymd => ({
        key: ymd,
        label: `${formatYmdWeekdayShort(ymd)} ${formatYmdShort(ymd)}`,
        isToday: ymd === todayStr,
      }))

  const nowInside = nowMs >= windowSpec.windowFromMs && nowMs < windowSpec.windowToExclusiveMs
  const nowPct = nowInside
    ? ((nowMs - windowSpec.windowFromMs) / (windowSpec.windowToExclusiveMs - windowSpec.windowFromMs)) * 100
    : null

  const body = (
    <>
      {!embedded && (
        <div className={styles.cardHeader}>
          <div className={styles.cardTitleGroup}>
            <h2 className={styles.cardTitle}>Lịch đội tàu</h2>
            <p className={styles.cardSubtitle}>
              Cửa sổ {windowSpec.spanDays === 1 ? '1 ngày' : '7 ngày'} theo giờ Việt Nam · {rangeLabel}
            </p>
          </div>

          <div className={styles.calendarToolbar}>
            {!hideToolbarNavigation && (
              <>
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={onToday}>
                  Hôm nay
                </Button>
                <div className={styles.segmentedGroup} role="group" aria-label="Điều hướng thời gian lịch">
                  <button type="button" className={styles.segmentedBtn} aria-label="Kỳ trước" onClick={onPrev}>
                    <Icon name="chevronLeft" size={15} />
                  </button>
                  <button type="button" className={styles.segmentedBtn} aria-label="Kỳ sau" onClick={onNext}>
                    <Icon name="chevronRight" size={15} />
                  </button>
                </div>
                <div className={styles.segmentedGroup} role="group" aria-label="Chế độ xem lịch">
                  <button
                    type="button"
                    className={`${styles.segmentedBtn} ${windowSpec.spanDays === 1 ? styles.segmentedBtnActive : ''}`.trim()}
                    aria-pressed={windowSpec.spanDays === 1}
                    onClick={() => onSpanChange(1)}
                  >
                    Ngày
                  </button>
                  <button
                    type="button"
                    className={`${styles.segmentedBtn} ${windowSpec.spanDays === 7 ? styles.segmentedBtnActive : ''}`.trim()}
                    aria-pressed={windowSpec.spanDays === 7}
                    onClick={() => onSpanChange(7)}
                  >
                    Tuần
                  </button>
                </div>
              </>
            )}
            {headerExtra}
          </div>
        </div>
      )}

      {!overlapConfirmed && (
        <div style={{ padding: '12px 18px 0' }}>
          <Notice tone="warning" title="Chưa tải được lịch đầy đủ theo cửa sổ giao ngày">
            Phản hồi hiện tại không xác nhận chế độ lịch giao ngày nên có thể thiếu chuyến khởi hành từ hôm trước đang tiếp diễn qua cửa sổ này. Vui lòng tải lại hoặc kiểm tra danh sách chuyến bên dưới.
          </Notice>
        </div>
      )}

      {lanes.length === 0 ? (
        <div className={styles.cardBody}>
          <p className={styles.cardSubtitle}>
            Không có chuyến nào giao với khoảng thời gian {rangeLabel} trong bộ lọc hiện tại.
          </p>
        </div>
      ) : (
        <>
          {/* Desktop / Tablet Gantt */}
          <div className={styles.calendarScroll}>
            <div className={styles.calendarCanvas}>
              <div className={styles.calendarAxisRow}>
                <span>Tàu</span>
                <div
                  className={styles.calendarTicks}
                  style={{ gridTemplateColumns: `repeat(${divs}, minmax(0, 1fr))` }}
                >
                  {ticks.map(t => (
                    <div
                      key={t.key}
                      className={`${styles.calendarTick} ${t.isToday ? styles.calendarTickToday : ''}`.trim()}
                    >
                      {t.label}
                    </div>
                  ))}
                </div>
              </div>

              {lanes.map(lane => {
                const positioned: Array<{
                  cruise: OperationsCruiseItem
                  leftPct: number
                  widthPct: number
                  leftCut: boolean
                  rightCut: boolean
                  subLane: number
                }> = []
                const subLaneEnds: number[] = []
                for (const c of lane.cruises) {
                  const clipped = clipIntervalToWindow(
                    c.departureAt,
                    c.returnAt,
                    windowSpec.windowFromMs,
                    windowSpec.windowToExclusiveMs,
                  )
                  if (!clipped.overlaps) continue
                  let subLane = subLaneEnds.findIndex(endPct => endPct <= clipped.leftPct + 0.2)
                  if (subLane === -1) {
                    subLane = subLaneEnds.length
                    subLaneEnds.push(clipped.leftPct + clipped.widthPct)
                  } else {
                    subLaneEnds[subLane] = clipped.leftPct + clipped.widthPct
                  }
                  positioned.push({
                    cruise: c,
                    leftPct: clipped.leftPct,
                    widthPct: clipped.widthPct,
                    leftCut: clipped.leftCut,
                    rightCut: clipped.rightCut,
                    subLane,
                  })
                }
                const trackHeight = Math.max(52, Math.max(subLaneEnds.length, 1) * 46 + 6)
                return (
                  <div key={lane.shipId} className={styles.calendarLaneRow}>
                    <div className={styles.calendarShipLabel}>
                      <span>{lane.shipName}</span>
                      <span className={styles.calendarShipCode}>{lane.shipCode}</span>
                    </div>
                    <div
                      className={styles.calendarTrack}
                      style={{
                        height: `${trackHeight}px`,
                        backgroundImage: `repeating-linear-gradient(90deg, #eef2f4 0 1px, transparent 1px calc(100% / ${divs}))`,
                      }}
                    >
                      {nowPct !== null && (
                        <div
                          className={styles.calendarNowLine}
                          style={{ left: `${nowPct}%` }}
                          aria-hidden="true"
                        />
                      )}
                      {positioned.map(({ cruise: c, leftPct, widthPct, leftCut, rightCut, subLane }) => {
                        const statusLabel = formatCruiseStatusLabel(c.status)
                        const fullRange = `${formatVnShortDateTime(c.departureAt)} – ${formatVnShortDateTime(c.returnAt)}`
                        return (
                          <button
                            key={c.cruiseId}
                            type="button"
                            className={calendarBarClass(c.status, leftCut, rightCut)}
                            style={{
                              left: `${leftPct}%`,
                              width: `${widthPct}%`,
                              top: `${6 + subLane * 46}px`,
                            }}
                            title={`${c.code} · ${c.title} (${fullRange}) · ${statusLabel}`}
                            aria-label={`${c.code}, ${c.shipName}, ${fullRange}, ${statusLabel}`}
                            onMouseEnter={() => setFocusedCruise(c)}
                            onMouseLeave={() => setFocusedCruise(null)}
                            onFocus={() => setFocusedCruise(c)}
                            onBlur={() => setFocusedCruise(null)}
                            onClick={() => onSelectCruise(c)}
                          >
                            <span>{c.code}</span>
                            <span className={styles.calendarBarSub}>
                              {formatVnTime(c.departureAt)} · {statusLabel}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Mobile day-grouped list (<760px) */}
          <div className={styles.calendarMobileList}>
            {lanes.flatMap(lane => lane.cruises).sort(
              (a, b) => (parseInstantMs(a.departureAt) ?? 0) - (parseInstantMs(b.departureAt) ?? 0),
            ).map(c => (
              <ActionRow
                key={`mob-${c.cruiseId}`}
                eyebrow={`${c.shipName} (${c.shipCode})`}
                title={`${c.code} · ${c.title}`}
                subtitle={`${formatVnShortDateTime(c.departureAt)} – ${formatVnShortDateTime(c.returnAt)}`}
                badgeLabel={formatCruiseStatusLabel(c.status)}
                badgeTone={cruiseStatusTone(c.status)}
                onClick={() => onSelectCruise(c)}
              />
            ))}
          </div>
        </>
      )}

      <div className={styles.calendarLegend} aria-label="Chú giải trạng thái lịch">
        <span className={styles.calendarLegendItem}>
          <span className={styles.legendSwatch} style={{ background: 'var(--fg-2)' }} aria-hidden="true" />
          Đang vận hành
        </span>
        <span className={styles.calendarLegendItem}>
          <span className={styles.legendSwatch} style={{ background: '#e8f1fb', border: '1px solid var(--fg-2)' }} aria-hidden="true" />
          Đã phê duyệt
        </span>
        <span className={styles.calendarLegendItem}>
          <span className={styles.legendSwatch} style={{ background: '#fff2d9', border: '1px dashed #c5892c' }} aria-hidden="true" />
          Chờ phê duyệt
        </span>
        <span className={styles.calendarLegendItem}>
          <span className={styles.legendSwatch} style={{ background: '#edf1f4', border: '1px solid #6b7f8c' }} aria-hidden="true" />
          Bản nháp
        </span>
        <span className={styles.calendarLegendItem}>
          <span className={styles.legendSwatch} style={{ background: '#e5f6eb', border: '1px solid var(--success)' }} aria-hidden="true" />
          Hoàn thành
        </span>
      </div>

      <div style={{ padding: '0 18px 14px' }}>
        <div className={styles.chartTooltipBar} role="status" aria-live="polite">
          {focusedCruise ? (
            <span>
              <strong>{focusedCruise.code} · {focusedCruise.title}</strong> ({focusedCruise.shipName}) ·{' '}
              {formatVnShortDateTime(focusedCruise.departureAt)} – {formatVnShortDateTime(focusedCruise.returnAt)} ·{' '}
              <strong>{formatCruiseStatusLabel(focusedCruise.status)}</strong> · Bấm để mở hồ sơ chi tiết.
            </span>
          ) : (
            <span>Di chuột hoặc nhấn Tab vào thanh chuyến để xem chi tiết · Bấm để mở hồ sơ đối chiếu.</span>
          )}
        </div>
      </div>
      {footerExtra}
    </>
  )

  if (embedded) return body

  return (
    <section className={styles.card} aria-label="Lịch vận hành theo tàu">
      {body}
    </section>
  )
}
