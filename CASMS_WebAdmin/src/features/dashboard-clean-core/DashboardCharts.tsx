/**
 * Self-explanatory OceVie 2D SVG & CSS data-visualization primitives for WebAdmin dashboards.
 * Design principles:
 * - Zero external dependencies; mapped strictly to OceVie design tokens.
 * - Every chart answers "What does this mean?" in 3 seconds via:
 *   (1) Plain-Vietnamese key takeaway (summaryInsight),
 *   (2) Direct labels & exact values ON bars/columns/segments (never bare "1 / 2 / 1"),
 *   (3) Clean round axis scales (niceMax — never ugly 33,3 / 66,7 ticks),
 *   (4) Explicit color legends + hover/keyboard focus live readouts.
 */
import { useId, useState } from 'react'
import { Badge, Icon, Notice } from '@/shared/ui'
import type { CruiseFinanceRow } from './dashboard-api'
import type { FinanceWaterfallResult, FinanceWaterfallStep } from './dashboard-logic'
import { computeNiceCeiling, formatCompactVnd, formatPercent, formatVnd } from './dashboard-format'
import styles from './Dashboard.module.css'

export type ChartTone = 'navy' | 'teal' | 'gold' | 'success' | 'warn' | 'danger' | 'muted' | 'sand'

const CHART_TONE_COLOR: Record<ChartTone, string> = {
  navy: 'var(--fg, #0B2A4A)',
  teal: 'var(--fg-2, #0E6B7A)',
  gold: 'var(--ocevie-brand-gold, #D4AF37)',
  success: 'var(--success, #167347)',
  warn: 'var(--warn, #995700)',
  danger: 'var(--danger, #B42318)',
  muted: 'var(--border, #718391)',
  sand: 'var(--ocevie-brand-sand, #DBC9A7)',
}


export type DonutSlice = {
  id: string
  label: string
  value: number
  formattedValue: string
  tone: ChartTone
  detail?: string
}

export function DonutChart({
  title,
  subtitle,
  unit,
  centerValue,
  centerLabel,
  slices,
  ariaLabel,
  activeId,
  onSelectSlice,
  summaryInsight,
  footerNote,
  hideHeader = false,
  hideInsight = false,
}: {
  title: string
  subtitle?: string
  unit: string
  centerValue: string
  centerLabel: string
  slices: readonly DonutSlice[]
  ariaLabel: string
  activeId?: string | null
  onSelectSlice?: (slice: DonutSlice) => void
  summaryInsight?: string
  footerNote?: string
  hideHeader?: boolean
  hideInsight?: boolean
}) {
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const total = slices.reduce((sum, s) => sum + Math.max(0, s.value), 0)
  const radius = 54
  const circumference = 2 * Math.PI * radius
  const positiveSlices = slices.filter(s => s.value > 0)
  const focusedSlice = slices.find(s => s.id === (hoveredId ?? activeId)) ?? null
  const topSlice = positiveSlices.length > 0
    ? [...positiveSlices].sort((a, b) => b.value - a.value)[0]
    : null

  const segments = positiveSlices.reduce<Array<DonutSlice & { length: number; dashOffset: number; pct: number }>>(
    (acc, slice) => {
      const prevUsed = acc.reduce((sum, item) => sum + item.length, 0)
      const pct = total > 0 ? (slice.value / total) * 100 : 0
      const length = total > 0 ? (slice.value / total) * circumference : 0
      acc.push({
        ...slice,
        length,
        dashOffset: -prevUsed,
        pct,
      })
      return acc
    },
    [],
  )

  const defaultTakeaway = summaryInsight
    ?? (total === 0
      ? 'Chưa có số liệu phát sinh trong phạm vi hiện tại.'
      : topSlice
        ? `Tỷ trọng lớn nhất: ${topSlice.label} chiếm ${formatPercent((topSlice.value / total) * 100)} (${topSlice.formattedValue}).`
        : '')

  return (
    <div className={styles.chartBlock} role="figure" aria-label={ariaLabel}>
      {!hideHeader && (
        <div className={styles.chartHeaderRow}>
          <div className={styles.cardTitleGroup}>
            <h3 className={styles.chartTitle}>{title}</h3>
            {subtitle && <p className={styles.cardSubtitle}>{subtitle}</p>}
          </div>
          <span className={styles.chartUnit}>{unit}</span>
        </div>
      )}

      {!hideInsight && defaultTakeaway && (
        <div className={styles.chartInsightBanner}>
          <Icon name="info" size={14} />
          <span>{defaultTakeaway}</span>
        </div>
      )}

      <div className={styles.donutLayout}>
        <div className={styles.donutGraphic}>
          <svg
            viewBox="0 0 144 144"
            className={styles.donutSvg}
            role="img"
            aria-label={`${ariaLabel}: tổng ${centerValue}`}
          >
            <circle cx="72" cy="72" r={radius} fill="none" stroke="var(--border-soft, #D5E0E4)" strokeWidth="20" />
            {segments.map(seg => {
              const isHighlighted = hoveredId === seg.id || activeId === seg.id
              const gap = positiveSlices.length > 1 ? 2 : 0
              const visibleLen = Math.min(seg.length, Math.max(2, seg.length - gap))
              return (
                <circle
                  key={seg.id}
                  cx="72"
                  cy="72"
                  r={radius}
                  fill="none"
                  stroke={CHART_TONE_COLOR[seg.tone]}
                  strokeWidth={isHighlighted ? 23 : 20}
                  strokeDasharray={`${visibleLen} ${circumference}`}
                  strokeDashoffset={seg.dashOffset}
                  transform="rotate(-90 72 72)"
                  className={styles.donutArc}
                  tabIndex={onSelectSlice ? 0 : undefined}
                  role={onSelectSlice ? 'button' : undefined}
                  aria-label={onSelectSlice ? `${seg.label}: ${seg.formattedValue} (${formatPercent(seg.pct)})` : undefined}
                  style={{ opacity: hoveredId && !isHighlighted ? 0.5 : 1, cursor: onSelectSlice ? 'pointer' : 'default' }}
                  onMouseEnter={() => setHoveredId(seg.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onFocus={onSelectSlice ? () => setHoveredId(seg.id) : undefined}
                  onBlur={onSelectSlice ? () => setHoveredId(null) : undefined}
                  onClick={onSelectSlice ? () => onSelectSlice(seg) : undefined}
                  onKeyDown={onSelectSlice ? e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      onSelectSlice(seg)
                    }
                  } : undefined}
                >
                  <title>{`${seg.label}: ${seg.formattedValue} (${formatPercent(seg.pct)})`}</title>
                </circle>
              )
            })}
          </svg>
          <div className={styles.donutCenter} aria-hidden="true">
            <strong className={styles.donutCenterValue}>{centerValue}</strong>
            <span className={styles.donutCenterLabel}>{centerLabel}</span>
          </div>
        </div>

        <div className={styles.chartLegendList}>
          {slices.map(slice => {
            const pct = total > 0 ? (slice.value / total) * 100 : null
            const isHighlighted = hoveredId === slice.id || activeId === slice.id
            const isInteractive = Boolean(onSelectSlice)
            const content = (
              <>
                <span className={styles.legendDot} style={{ background: CHART_TONE_COLOR[slice.tone] }} aria-hidden="true" />
                <span className={styles.chartLegendName}>
                  <span className={styles.chartLegendPrimary}>{slice.label}</span>
                  {slice.detail && <span className={styles.chartLegendSub}>{slice.detail}</span>}
                </span>
                <span className={styles.chartLegendVal}>
                  <strong>{slice.formattedValue}</strong>
                  <span className={styles.chartLegendPct}>{pct !== null ? formatPercent(pct) : '—'}</span>
                </span>
              </>
            )
            if (!isInteractive) {
              return (
                <div
                  key={slice.id}
                  tabIndex={0}
                  className={`${styles.chartLegendBtn} ${isHighlighted ? styles.chartLegendBtnActive : ''}`.trim()}
                  style={{ cursor: 'default' }}
                  onMouseEnter={() => setHoveredId(slice.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onFocus={() => setHoveredId(slice.id)}
                  onBlur={() => setHoveredId(null)}
                >
                  {content}
                </div>
              )
            }
            return (
              <button
                key={slice.id}
                type="button"
                className={`${styles.chartLegendBtn} ${isHighlighted ? styles.chartLegendBtnActive : ''}`.trim()}
                aria-pressed={activeId === slice.id}
                onMouseEnter={() => setHoveredId(slice.id)}
                onMouseLeave={() => setHoveredId(null)}
                onFocus={() => setHoveredId(slice.id)}
                onBlur={() => setHoveredId(null)}
                onClick={() => onSelectSlice?.(slice)}
              >
                {content}
              </button>
            )
          })}
        </div>
      </div>

      {focusedSlice && (
        <div className={styles.chartTooltipBar} role="status" aria-live="polite">
          <span className={styles.legendDot} style={{ background: CHART_TONE_COLOR[focusedSlice.tone] }} aria-hidden="true" />
          <span>
            <strong>{focusedSlice.label}:</strong> {focusedSlice.formattedValue}
            {total > 0 ? ` · chiếm ${formatPercent((focusedSlice.value / total) * 100)} tổng cơ cấu` : ''}
            {focusedSlice.detail ? ` · ${focusedSlice.detail}` : ''}
          </span>
        </div>
      )}

      {footerNote && <p className={styles.chartFootnote}>{footerNote}</p>}
    </div>
  )
}

export type StackedSegmentItem = {
  id: string
  label: string
  value: number
  formattedValue: string
  tone: ChartTone
  detail?: string
}

export function StackedStatusBarChart({
  title,
  subtitle,
  unit,
  segments,
  ariaLabel,
  onSelectSegment,
  summaryInsight,
}: {
  title: string
  subtitle?: string
  unit: string
  segments: readonly StackedSegmentItem[]
  ariaLabel: string
  onSelectSegment?: (segment: StackedSegmentItem) => void
  summaryInsight?: string
}) {
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const total = segments.reduce((sum, s) => sum + Math.max(0, s.value), 0)
  const active = segments.find(s => s.id === focusedId) ?? null
  const positive = segments.filter(s => s.value > 0)

  const defaultSummary = summaryInsight
    ?? (total > 0
      ? `Tổng ${total} chuyến: ${positive.map(s => `${s.label} ${s.value}`).join(' · ')}.`
      : 'Không có chuyến nào trong phạm vi lọc hiện tại.')

  return (
    <div className={styles.chartBlock} role="figure" aria-label={ariaLabel}>
      <div className={styles.chartHeaderRow}>
        <div className={styles.cardTitleGroup}>
          <h3 className={styles.chartTitle}>{title}</h3>
          {subtitle && <p className={styles.cardSubtitle}>{subtitle}</p>}
        </div>
        <span className={styles.chartUnit}>{unit}</span>
      </div>

      <div className={styles.chartInsightBanner}>
        <Icon name="info" size={14} />
        <span>{defaultSummary}</span>
      </div>

      {total === 0 ? (
        <p className={styles.cardSubtitle}>Thử mở rộng cửa sổ lịch hoặc bỏ bộ lọc để xem phân bổ trạng thái.</p>
      ) : (
        <>
          <div className={styles.stackedTrackInteractive} role="list" aria-label={ariaLabel}>
            {positive.map(seg => {
              const pct = (seg.value / total) * 100
              const isFocused = focusedId === seg.id
              const segTextColor = seg.tone === 'gold' || seg.tone === 'sand' ? 'var(--fg, #0B2A4A)' : '#ffffff'
              const textNode = pct >= 22 ? (
                <span className={styles.stackedSegText}>{seg.label}: {seg.value}</span>
              ) : pct >= 12 ? (
                <span className={styles.stackedSegText}>{seg.value}</span>
              ) : null
              return (
                <div
                  key={seg.id}
                  role="listitem"
                  style={{ flexGrow: seg.value, display: 'flex', minWidth: 10 }}
                >
                  {onSelectSegment ? (
                    <button
                      type="button"
                      className={`${styles.stackedSegmentBtn} ${isFocused ? styles.stackedSegmentBtnActive : ''}`.trim()}
                      style={{
                        flex: 1,
                        height: '100%',
                        background: CHART_TONE_COLOR[seg.tone],
                        color: segTextColor,
                      }}
                      aria-label={`${seg.label}: ${seg.formattedValue} (${formatPercent(pct)})`}
                      title={`${seg.label}: ${seg.formattedValue} (${formatPercent(pct)})`}
                      onMouseEnter={() => setFocusedId(seg.id)}
                      onMouseLeave={() => setFocusedId(null)}
                      onFocus={() => setFocusedId(seg.id)}
                      onBlur={() => setFocusedId(null)}
                      onClick={() => onSelectSegment(seg)}
                    >
                      {textNode}
                    </button>
                  ) : (
                    <div
                      tabIndex={0}
                      className={`${styles.stackedSegmentBtn} ${isFocused ? styles.stackedSegmentBtnActive : ''}`.trim()}
                      style={{
                        flex: 1,
                        height: '100%',
                        cursor: 'default',
                        background: CHART_TONE_COLOR[seg.tone],
                        color: segTextColor,
                      }}
                      aria-label={`${seg.label}: ${seg.formattedValue} (${formatPercent(pct)})`}
                      title={`${seg.label}: ${seg.formattedValue} (${formatPercent(pct)})`}
                      onMouseEnter={() => setFocusedId(seg.id)}
                      onMouseLeave={() => setFocusedId(null)}
                      onFocus={() => setFocusedId(seg.id)}
                      onBlur={() => setFocusedId(null)}
                    >
                      {textNode}
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          <div className={styles.statusBreakdownGrid}>
            {segments.map(seg => {
              const pct = (seg.value / total) * 100
              const isFocused = focusedId === seg.id
              const body = (
                <>
                  <span className={styles.legendDot} style={{ background: CHART_TONE_COLOR[seg.tone] }} aria-hidden="true" />
                  <span className={styles.statusMetricLabel}>{seg.label}</span>
                  <strong className={styles.statusMetricVal}>{seg.formattedValue}</strong>
                  <span className={styles.chartLegendPct}>({formatPercent(pct)})</span>
                </>
              )
              if (!onSelectSegment) {
                return (
                  <div
                    key={`leg-${seg.id}`}
                    tabIndex={0}
                    className={`${styles.statusMetricBtn} ${isFocused ? styles.statusMetricBtnActive : ''}`.trim()}
                    style={{ cursor: 'default' }}
                    onMouseEnter={() => setFocusedId(seg.id)}
                    onMouseLeave={() => setFocusedId(null)}
                    onFocus={() => setFocusedId(seg.id)}
                    onBlur={() => setFocusedId(null)}
                  >
                    {body}
                  </div>
                )
              }
              return (
                <button
                  key={`leg-${seg.id}`}
                  type="button"
                  className={`${styles.statusMetricBtn} ${isFocused ? styles.statusMetricBtnActive : ''}`.trim()}
                  onMouseEnter={() => setFocusedId(seg.id)}
                  onMouseLeave={() => setFocusedId(null)}
                  onFocus={() => setFocusedId(seg.id)}
                  onBlur={() => setFocusedId(null)}
                  onClick={() => onSelectSegment(seg)}
                >
                  {body}
                </button>
              )
            })}
          </div>

          {active && (
            <div className={styles.chartTooltipBar} role="status" aria-live="polite">
              <span className={styles.legendDot} style={{ background: CHART_TONE_COLOR[active.tone] }} aria-hidden="true" />
              <span>
                <strong>{active.label}:</strong> {active.formattedValue} ({formatPercent((active.value / total) * 100)})
                {active.detail ? ` · ${active.detail}` : ''}
              </span>
            </div>
          )}
        </>
      )}
    </div>
  )
}

export type HorizontalBarItem = {
  id: string
  label: string
  sublabel?: string
  value: number
  maxValue?: number
  formattedValue: string
  badgeText?: string
  tone: ChartTone
  detail?: string
}

export function HorizontalBarChart({
  title,
  subtitle,
  unit,
  items,
  ariaLabel,
  activeId,
  onSelectItem,
  summaryInsight,
  scaleLabels,
  initialLimit,
  emptyText = 'Chưa có dữ liệu để hiển thị.',
  hideHeader = false,
  hideInsight = false,
}: {
  title: string
  subtitle?: string
  unit: string
  items: readonly HorizontalBarItem[]
  ariaLabel: string
  activeId?: string | null
  onSelectItem?: (item: HorizontalBarItem) => void
  summaryInsight?: string
  scaleLabels?: readonly [string, string, string]
  initialLimit?: number
  emptyText?: string
  hideHeader?: boolean
  hideInsight?: boolean
}) {
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(false)
  const maxRef = items.reduce((m, it) => Math.max(m, it.maxValue ?? it.value), 0)
  const focused = items.find(i => i.id === (focusedId ?? activeId)) ?? null
  const canCollapse = typeof initialLimit === 'number' && initialLimit > 0 && items.length > initialLimit
  const visibleItems = canCollapse && !expanded ? items.slice(0, initialLimit) : items

  return (
    <div className={styles.chartBlock} role="figure" aria-label={ariaLabel}>
      {!hideHeader && (
        <div className={styles.chartHeaderRow}>
          <div className={styles.cardTitleGroup}>
            <h3 className={styles.chartTitle}>{title}</h3>
            {subtitle && <p className={styles.cardSubtitle}>{subtitle}</p>}
          </div>
          <span className={styles.chartUnit}>{unit}</span>
        </div>
      )}

      {!hideInsight && summaryInsight && (
        <div className={styles.chartInsightBanner}>
          <Icon name="info" size={14} />
          <span>{summaryInsight}</span>
        </div>
      )}

      {items.length === 0 ? (
        <p className={styles.cardSubtitle}>{emptyText}</p>
      ) : (
        <>
          <div className={styles.hbarList}>
            {visibleItems.map(item => {
              const denom = item.maxValue && item.maxValue > 0 ? item.maxValue : maxRef
              const pct = denom > 0 ? Math.max(0, Math.min(100, (item.value / denom) * 100)) : 0
              const isHighlighted = focusedId === item.id || activeId === item.id
              const barContent = (
                <>
                  <div className={styles.hbarMeta}>
                    <span className={styles.hbarLabel}>
                      <strong>{item.label}</strong>
                      {item.sublabel && <span className={styles.hbarSub}>{item.sublabel}</span>}
                      {item.badgeText && <span className={styles.chartMiniTag}>{item.badgeText}</span>}
                    </span>
                    <span className={styles.hbarValue}>{item.formattedValue}</span>
                  </div>
                  <div className={styles.hbarTrackThick} aria-hidden="true">
                    <div
                      className={styles.hbarFill}
                      style={{
                        width: pct > 0 ? `${pct}%` : '0%',
                        minWidth: pct > 0 ? '4px' : '0',
                        background: CHART_TONE_COLOR[item.tone],
                      }}
                    />
                  </div>
                </>
              )
              if (!onSelectItem) {
                return (
                  <div
                    key={item.id}
                    tabIndex={0}
                    className={`${styles.hbarRowBtn} ${isHighlighted ? styles.hbarRowBtnActive : ''}`.trim()}
                    style={{ cursor: 'default' }}
                    aria-label={`${item.label}: ${item.formattedValue}${item.detail ? `, ${item.detail}` : ''}`}
                    onMouseEnter={() => setFocusedId(item.id)}
                    onMouseLeave={() => setFocusedId(null)}
                    onFocus={() => setFocusedId(item.id)}
                    onBlur={() => setFocusedId(null)}
                  >
                    {barContent}
                  </div>
                )
              }
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`${styles.hbarRowBtn} ${isHighlighted ? styles.hbarRowBtnActive : ''}`.trim()}
                  aria-label={`${item.label}: ${item.formattedValue}${item.detail ? `, ${item.detail}` : ''}`}
                  onMouseEnter={() => setFocusedId(item.id)}
                  onMouseLeave={() => setFocusedId(null)}
                  onFocus={() => setFocusedId(item.id)}
                  onBlur={() => setFocusedId(null)}
                  onClick={() => onSelectItem(item)}
                >
                  {barContent}
                </button>
              )
            })}
          </div>

          {scaleLabels && (
            <div className={styles.barScaleAxis} aria-hidden="true">
              <span>{scaleLabels[0]}</span>
              <span>{scaleLabels[1]}</span>
              <span>{scaleLabels[2]}</span>
            </div>
          )}

          {canCollapse && (
            <div className={styles.chartExpandBar}>
              <span className={styles.cardSubtitle}>
                Đang hiện {visibleItems.length} / {items.length} mục
              </span>
              <button
                type="button"
                className={styles.chartToggleBtn}
                onClick={() => setExpanded(v => !v)}
              >
                {expanded ? 'Thu gọn' : `Xem thêm ${items.length - visibleItems.length} mục`}
              </button>
            </div>
          )}

          {focused && (
            <div className={styles.chartTooltipBar} role="status" aria-live="polite">
              <span className={styles.legendDot} style={{ background: CHART_TONE_COLOR[focused.tone] }} aria-hidden="true" />
              <span>
                <strong>{focused.label}:</strong> {focused.formattedValue}
                {focused.detail ? ` · ${focused.detail}` : ''}
              </span>
            </div>
          )}
        </>
      )}
    </div>
  )
}

export type GroupedBarSeries = {
  id: string
  label: string
  tone: ChartTone
}

export type GroupedBarGroup = {
  id: string
  label: string
  sublabel?: string
  ratioLabel?: string
  values: ReadonlyArray<{ seriesId: string; value: number; formattedValue: string }>
  detail?: string
}

export function GroupedHorizontalBarChart({
  title,
  subtitle,
  unit,
  series,
  groups,
  ariaLabel,
  onSelectGroup,
  summaryInsight,
  formatScaleTick,
  initialLimit,
  emptyText = 'Chưa có số liệu so sánh.',
  hideHeader = false,
  hideInsight = false,
}: {
  title: string
  subtitle?: string
  unit: string
  series: readonly GroupedBarSeries[]
  groups: readonly GroupedBarGroup[]
  ariaLabel: string
  onSelectGroup?: (group: GroupedBarGroup) => void
  summaryInsight?: string
  formatScaleTick?: (value: number) => string
  initialLimit?: number
  emptyText?: string
  hideHeader?: boolean
  hideInsight?: boolean
}) {
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(false)
  const rawMax = groups.reduce(
    (m, g) => Math.max(m, ...g.values.map(v => Math.max(0, v.value))),
    0,
  )
  const niceMax = rawMax > 0 ? computeNiceCeiling(rawMax) : 0
  const seriesById = new Map(series.map(s => [s.id, s]))
  const focused = groups.find(g => g.id === focusedId) ?? null
  const fmtTick = formatScaleTick ?? ((v: number) => String(v))
  const canCollapse = typeof initialLimit === 'number' && initialLimit > 0 && groups.length > initialLimit
  const visibleGroups = canCollapse && !expanded ? groups.slice(0, initialLimit) : groups

  return (
    <div className={styles.chartBlock} role="figure" aria-label={ariaLabel}>
      {!hideHeader && (
        <div className={styles.chartHeaderRow}>
          <div className={styles.cardTitleGroup}>
            <h3 className={styles.chartTitle}>{title}</h3>
            {subtitle && <p className={styles.cardSubtitle}>{subtitle}</p>}
          </div>
          <span className={styles.chartUnit}>{unit}</span>
        </div>
      )}

      {!hideInsight && summaryInsight && (
        <div className={styles.chartInsightBanner}>
          <Icon name="info" size={14} />
          <span>{summaryInsight}</span>
        </div>
      )}

      <div className={styles.chartLegendInline} aria-label="Chú giải chuỗi dữ liệu">
        {series.map(s => (
          <span key={s.id} className={styles.legendStaticItem}>
            <span className={styles.legendDot} style={{ background: CHART_TONE_COLOR[s.tone] }} aria-hidden="true" />
            <span>{s.label}</span>
          </span>
        ))}
      </div>

      {groups.length === 0 ? (
        <p className={styles.cardSubtitle}>{emptyText}</p>
      ) : (
        <>
          <div className={styles.groupedBarList}>
            {visibleGroups.map(group => {
              const isFocused = focusedId === group.id
              const summaryText = group.values
                .map(v => `${seriesById.get(v.seriesId)?.label ?? v.seriesId}: ${v.formattedValue}`)
                .join(' · ')
              const groupContent = (
                <>
                  <div className={styles.hbarMeta}>
                    <span className={styles.hbarLabel}>
                      <strong>{group.label}</strong>
                      {group.sublabel && <span className={styles.hbarSub}>{group.sublabel}</span>}
                    </span>
                    {group.ratioLabel && <span className={styles.chartRatioPill}>{group.ratioLabel}</span>}
                  </div>
                  <div className={styles.groupedBarTracks}>
                    {group.values.map(val => {
                      const s = seriesById.get(val.seriesId)
                      const pct = niceMax > 0 ? Math.max(0, Math.min(100, (val.value / niceMax) * 100)) : 0
                      return (
                        <div key={val.seriesId} className={styles.groupedBarSingle}>
                          <span className={styles.groupedBarSeriesName}>
                            <span
                              className={styles.legendDotSmall}
                              style={{ background: CHART_TONE_COLOR[s?.tone ?? 'teal'] }}
                              aria-hidden="true"
                            />
                            <span>{s?.label ?? val.seriesId}</span>
                          </span>
                          <div className={styles.hbarTrackThick} aria-hidden="true">
                            <div
                              className={styles.hbarFill}
                              style={{
                                width: pct > 0 ? `${pct}%` : '0%',
                                minWidth: pct > 0 ? '4px' : '0',
                                background: CHART_TONE_COLOR[s?.tone ?? 'teal'],
                              }}
                            />
                          </div>
                          <span className={styles.groupedBarNum}>{val.formattedValue}</span>
                        </div>
                      )
                    })}
                  </div>
                </>
              )
              if (!onSelectGroup) {
                return (
                  <div
                    key={group.id}
                    tabIndex={0}
                    className={`${styles.groupedBarRowBtn} ${isFocused ? styles.hbarRowBtnActive : ''}`.trim()}
                    style={{ cursor: 'default' }}
                    aria-label={`${group.label}: ${summaryText}`}
                    onMouseEnter={() => setFocusedId(group.id)}
                    onMouseLeave={() => setFocusedId(null)}
                    onFocus={() => setFocusedId(group.id)}
                    onBlur={() => setFocusedId(null)}
                  >
                    {groupContent}
                  </div>
                )
              }
              return (
                <button
                  key={group.id}
                  type="button"
                  className={`${styles.groupedBarRowBtn} ${isFocused ? styles.hbarRowBtnActive : ''}`.trim()}
                  aria-label={`${group.label}: ${summaryText}`}
                  onMouseEnter={() => setFocusedId(group.id)}
                  onMouseLeave={() => setFocusedId(null)}
                  onFocus={() => setFocusedId(group.id)}
                  onBlur={() => setFocusedId(null)}
                  onClick={() => onSelectGroup(group)}
                >
                  {groupContent}
                </button>
              )
            })}
          </div>

          {niceMax > 0 && (
            <div className={styles.groupedScaleRow} aria-hidden="true">
              <span />
              <div className={styles.barScaleAxis}>
                <span>{fmtTick(0)}</span>
                <span>{fmtTick(Math.round(niceMax / 2))}</span>
                <span>{fmtTick(niceMax)}</span>
              </div>
              <span />
            </div>
          )}

          {canCollapse && (
            <div className={styles.chartExpandBar}>
              <span className={styles.cardSubtitle}>
                Đang hiện {visibleGroups.length} / {groups.length} mục
              </span>
              <button
                type="button"
                className={styles.chartToggleBtn}
                onClick={() => setExpanded(v => !v)}
              >
                {expanded ? 'Thu gọn' : `Xem thêm ${groups.length - visibleGroups.length} mục`}
              </button>
            </div>
          )}

          {focused && (
            <div className={styles.chartTooltipBar} role="status" aria-live="polite">
              <span>
                <strong>{focused.label}:</strong>{' '}
                {focused.values.map(v => `${seriesById.get(v.seriesId)?.label ?? v.seriesId} ${v.formattedValue}`).join(' · ')}
                {focused.detail ? ` · ${focused.detail}` : ''}
              </span>
            </div>
          )}
        </>
      )}
    </div>
  )
}

export type ReadinessStepItem = {
  cruiseId: string
  code: string
  title: string
  shipCode: string
  missingItinerary: boolean
  missingPricing: boolean
  missingTeams: boolean
  blockerCount: number
  isReturned: boolean
}

/**
 * Cruise Manager 3-check pre-submission checklist bar.
 * Explicitly displays the 3 real API boolean flags (Itinerary, Pricing, Teams) plus blocker count
 * without fabricating an overall completion percentage or fake "2/3" ratio.
 */
export function ReadinessStepsChart({
  items,
  onSelectCruiseId,
  initialLimit = 5,
}: {
  items: readonly ReadinessStepItem[]
  onSelectCruiseId: (cruiseId: string) => void
  initialLimit?: number
}) {
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(false)
  const focused = items.find(i => i.cruiseId === focusedId) ?? null
  const missingAnyCount = items.filter(i => i.missingItinerary || i.missingPricing || i.missingTeams || i.blockerCount > 0).length
  const returnedCount = items.filter(i => i.isReturned).length
  const canCollapse = initialLimit > 0 && items.length > initialLimit
  const visibleItems = canCollapse && !expanded ? items.slice(0, initialLimit) : items

  const summaryText = items.length === 0
    ? 'Không có hồ sơ trước khởi hành trong phạm vi phân công.'
    : `${items.length} hồ sơ trước chuyến: ${returnedCount > 0 ? `${returnedCount} hồ sơ bị trả lại · ` : ''}${missingAnyCount > 0 ? `${missingAnyCount} hồ sơ còn hạng mục cần bổ sung.` : 'Tất cả đã đủ 3 cờ kiểm tra nhanh.'}`

  return (
    <div className={styles.chartBlock} role="figure" aria-label="Kiểm tra 3 hạng mục chuẩn bị trước khi gửi duyệt">
      <div className={styles.chartHeaderRow}>
        <div className={styles.cardTitleGroup}>
          <h3 className={styles.chartTitle}>Kiểm tra nhanh 3 hạng mục trước chuyến</h3>
          <p className={styles.cardSubtitle}>
            Mỗi ô xanh là hạng mục đã có; ô nét đứt vàng là hạng mục còn thiếu cần bổ sung trong hồ sơ chuyến
          </p>
        </div>
        <span className={styles.chartUnit}>3 cờ bắt buộc</span>
      </div>

      <div className={styles.chartInsightBanner}>
        <Icon name="info" size={14} />
        <span>{summaryText}</span>
      </div>

      {items.length > 0 && (
        <>
          <div className={styles.hbarList}>
            {visibleItems.map(item => {
              const checks = [
                { key: 'itinerary', label: 'Hải trình', ok: !item.missingItinerary },
                { key: 'pricing', label: 'Giá phòng', ok: !item.missingPricing },
                { key: 'teams', label: 'Đội nhân sự', ok: !item.missingTeams },
              ]
              const missingLabels = checks.filter(c => !c.ok).map(c => c.label)
              return (
                <button
                  key={item.cruiseId}
                  type="button"
                  className={`${styles.hbarRowBtn} ${focusedId === item.cruiseId ? styles.hbarRowBtnActive : ''}`.trim()}
                  aria-label={`${item.code} ${item.title}: ${missingLabels.length === 0 ? 'đủ 3 cờ kiểm tra nhanh' : `còn thiếu ${missingLabels.join(', ')}`}${item.blockerCount > 0 ? `, ${item.blockerCount} vướng mắc` : ''}`}
                  onMouseEnter={() => setFocusedId(item.cruiseId)}
                  onMouseLeave={() => setFocusedId(null)}
                  onFocus={() => setFocusedId(item.cruiseId)}
                  onBlur={() => setFocusedId(null)}
                  onClick={() => onSelectCruiseId(item.cruiseId)}
                >
                  <div className={styles.hbarMeta}>
                    <span className={styles.hbarLabel}>
                      <strong>{item.code}</strong>
                      <span className={styles.hbarSub}>{item.title} · Tàu {item.shipCode}</span>
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      {item.isReturned && <Badge label="Bị trả lại" tone="warning" />}
                      {item.blockerCount > 0 && <Badge label={`${item.blockerCount} vướng mắc`} tone="info" />}
                    </span>
                  </div>
                  <div className={styles.readinessStepsTrack}>
                    {checks.map(chk => (
                      <span
                        key={chk.key}
                        className={`${styles.readinessStepPill} ${chk.ok ? styles.readinessStepOk : styles.readinessStepMissing}`}
                      >
                        <Icon name={chk.ok ? 'circleCheck' : 'triangleAlert'} size={13} />
                        <span>{chk.ok ? `${chk.label}: Đã có` : `Thiếu ${chk.label.toLowerCase()}`}</span>
                      </span>
                    ))}
                  </div>
                </button>
              )
            })}
          </div>

          {canCollapse && (
            <div className={styles.chartExpandBar}>
              <span className={styles.cardSubtitle}>
                Đang hiện {visibleItems.length} / {items.length} hồ sơ
              </span>
              <button
                type="button"
                className={styles.chartToggleBtn}
                onClick={() => setExpanded(v => !v)}
              >
                {expanded ? 'Thu gọn' : `Xem thêm ${items.length - visibleItems.length} hồ sơ`}
              </button>
            </div>
          )}

          {focused && (
            <div className={styles.chartTooltipBar} role="status" aria-live="polite">
              <span>
                <strong>{focused.code} ({focused.title}):</strong>{' '}
                Hải trình {focused.missingItinerary ? 'còn thiếu' : 'đã có'} · Giá phòng {focused.missingPricing ? 'còn thiếu' : 'đã có'} · Đội nhân sự {focused.missingTeams ? 'còn thiếu' : 'đã có'}
                {' · Bấm để mở hồ sơ chuyến.'}
              </span>
            </div>
          )}
        </>
      )}
    </div>
  )
}

/**
 * Finance Officer Grouped Column Chart: Revenue, Cost (Verified vs Estimated clearly separated),
 * and Realized Profit per cruise with clean round Y-axis ticks & direct value labels on top of every column.
 * NEVER converts null unverified cost/profit to 0.
 */
export function FinanceGroupedColumnChart({
  rows,
  onSelectCruise,
}: {
  rows: readonly CruiseFinanceRow[]
  onSelectCruise: (row: CruiseFinanceRow) => void
}) {
  const hatchPatternId = useId()
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const rowsKey = rows.map(r => r.cruiseId).join('|')
  const [pageState, setPageState] = useState<{ key: string; page: number }>({ key: rowsKey, page: 0 })
  const chartPage = pageState.key === rowsKey ? pageState.page : 0
  const setChartPage = (updater: (prev: number) => number) => {
    setPageState(prev => {
      const base = prev.key === rowsKey ? prev.page : 0
      return { key: rowsKey, page: updater(base) }
    })
  }
  const CHART_PAGE_SIZE = 8
  const totalChartPages = Math.max(1, Math.ceil(rows.length / CHART_PAGE_SIZE))
  const safeChartPage = Math.min(chartPage, totalChartPages - 1)
  const visibleRows = rows.slice(safeChartPage * CHART_PAGE_SIZE, (safeChartPage + 1) * CHART_PAGE_SIZE)
  const focused = rows.find(r => r.cruiseId === focusedId) ?? null

  const rawMaxPos = rows.reduce((m, r) => {
    const costVal = r.verifiedActualCostVnd ?? r.estimatedCostVnd
    const profitVal = r.actualProfitVnd !== null && r.actualProfitVnd > 0 ? r.actualProfitVnd : 0
    return Math.max(m, r.companyRevenueVnd, costVal, profitVal)
  }, 0)
  const maxPositive = rawMaxPos > 0 ? computeNiceCeiling(rawMaxPos) : 1
  const rawMinNeg = rows.reduce((m, r) => {
    return r.actualProfitVnd !== null && r.actualProfitVnd < m ? r.actualProfitVnd : m
  }, 0)
  const minNegative = rawMinNeg < 0 ? -computeNiceCeiling(Math.abs(rawMinNeg)) : 0

  const verifiedRows = rows.filter(r => r.actualProfitVnd !== null)
  const unverifiedCount = rows.length - verifiedRows.length
  const topProfitRow = verifiedRows.length > 0
    ? [...verifiedRows].sort((a, b) => (b.actualProfitVnd ?? 0) - (a.actualProfitVnd ?? 0))[0]
    : null

  const takeawayText = rows.length === 0
    ? 'Chưa có chuyến phát sinh trong kỳ lọc.'
    : topProfitRow
      ? `Mỗi nhóm gồm 3 cột: Doanh thu công ty, Chi phí và Lợi nhuận. Cao nhất hiện tại: ${topProfitRow.cruiseCode} (${formatCompactVnd(topProfitRow.actualProfitVnd)})${unverifiedCount > 0 ? ` · ${unverifiedCount} chuyến chưa xác minh đủ chi phí` : ''}.`
      : `Mỗi nhóm gồm 3 cột: Doanh thu công ty, Chi phí dự toán và Lợi nhuận (hiện cả ${rows.length} chuyến đều chờ xác minh chi phí).`

  const chartH = 278
  const padTop = 30
  const padBottom = 64
  const padLeft = 68
  const padRight = 22
  const plotH = chartH - padTop - padBottom
  const span = Math.max(1, maxPositive - minNegative)
  const zeroY = padTop + (maxPositive / span) * plotH
  const groupW = 166
  const svgW = Math.max(520, padLeft + visibleRows.length * groupW + padRight)

  const yOf = (val: number) => padTop + ((maxPositive - val) / span) * plotH
  const rawYTicks = rawMaxPos === 0 && rawMinNeg === 0
    ? [0]
    : minNegative < 0
      ? [maxPositive, Math.round(maxPositive / 2), 0, minNegative]
      : [maxPositive, Math.round(maxPositive * 0.75), Math.round(maxPositive * 0.5), Math.round(maxPositive * 0.25), 0]
  const yTicks = Array.from(new Set(rawYTicks))

  const viShortFmt = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 })
  const shortVal = (v: number) => {
    const safe = Object.is(v, -0) ? 0 : v
    const abs = Math.abs(safe)
    if (abs >= 1_000_000_000) return `${viShortFmt.format(safe / 1_000_000_000)} tỷ`
    if (abs >= 1_000_000) return `${viShortFmt.format(safe / 1_000_000)} tr`
    return formatCompactVnd(safe)
  }

  return (
    <div className={styles.chartBlock} role="figure" aria-label="Biểu đồ cột nhóm doanh thu, chi phí và lợi nhuận theo chuyến">
      <div className={styles.chartHeaderRow}>
        <div className={styles.cardTitleGroup}>
          <h3 className={styles.chartTitle}>So sánh doanh thu, chi phí và lợi nhuận từng chuyến</h3>
          <p className={styles.cardSubtitle}>
            Đọc từ trái sang phải trong mỗi chuyến: Doanh thu công ty → Chi phí → Lợi nhuận thực tế (bấm vào chuyến để mở bảng chi tiết)
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {totalChartPages > 1 && (
            <div className={styles.chartPagerGroup} aria-label="Chuyển trang biểu đồ chuyến">
              <span className={styles.chartUnit}>
                Chuyến {safeChartPage * CHART_PAGE_SIZE + 1}–{Math.min(rows.length, (safeChartPage + 1) * CHART_PAGE_SIZE)} / {rows.length}
              </span>
              <button
                type="button"
                className={styles.chartToggleBtn}
                disabled={safeChartPage <= 0}
                onClick={() => setChartPage(p => Math.max(0, p - 1))}
              >
                Trước
              </button>
              <button
                type="button"
                className={styles.chartToggleBtn}
                disabled={safeChartPage + 1 >= totalChartPages}
                onClick={() => setChartPage(p => Math.min(totalChartPages - 1, p + 1))}
              >
                Sau
              </button>
            </div>
          )}
          <span className={styles.chartUnit}>Đơn vị: VNĐ</span>
        </div>
      </div>

      <div className={styles.chartInsightBanner}>
        <Icon name="info" size={14} />
        <span>{takeawayText}</span>
      </div>

      <div className={styles.chartLegendInline}>
        <span className={styles.legendStaticItem}>
          <span className={styles.legendDot} style={{ background: CHART_TONE_COLOR.navy }} aria-hidden="true" />
          <span>Doanh thu công ty</span>
        </span>
        <span className={styles.legendStaticItem}>
          <span className={styles.legendDot} style={{ background: CHART_TONE_COLOR.teal }} aria-hidden="true" />
          <span>Chi phí đã xác minh</span>
        </span>
        <span className={styles.legendStaticItem}>
          <span className={styles.legendDotHatched} aria-hidden="true" />
          <span>Chi phí dự toán (chưa xác minh)</span>
        </span>
        <span className={styles.legendStaticItem}>
          <span className={styles.legendDot} style={{ background: CHART_TONE_COLOR.success }} aria-hidden="true" />
          <span>Lợi nhuận thực tế</span>
        </span>
        <span className={styles.legendStaticItem}>
          <span className={styles.legendDotDashed} aria-hidden="true" />
          <span>Chưa xác định lợi nhuận</span>
        </span>
      </div>

      {rows.length > 0 && (
        <>
          <div className={styles.svgScrollWrap} tabIndex={0} role="region" aria-label="Biểu đồ cột nhóm tài chính theo chuyến">
            <svg viewBox={`0 0 ${svgW} ${chartH}`} className={styles.columnSvg} style={{ minWidth: `${svgW}px` }}>
              <defs>
                <pattern id={hatchPatternId} width="6" height="6" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
                  <rect width="6" height="6" fill="var(--surface-subtle, #F4F6F8)" />
                  <line x1="0" y1="0" x2="0" y2="6" stroke="var(--border, #718391)" strokeWidth="2" />
                </pattern>
              </defs>

              {yTicks.map((t, idx) => {
                const y = yOf(t)
                return (
                  <g key={`yt-${idx}`}>
                    <line
                      x1={padLeft}
                      y1={y}
                      x2={svgW - padRight}
                      y2={y}
                      stroke={t === 0 ? 'var(--border, #718391)' : 'var(--border-soft, #D5E0E4)'}
                      strokeWidth={t === 0 ? 1.2 : 1}
                    />
                    <text x={padLeft - 10} y={y + 4} textAnchor="end" className={styles.svgAxisLabel}>
                      {formatCompactVnd(t)}
                    </text>
                  </g>
                )
              })}

              {visibleRows.map((row, idx) => {
                const gx = padLeft + idx * groupW + 18
                const barW = 34
                const gap = 10
                const isFocused = focusedId === row.cruiseId
                const revY = yOf(row.companyRevenueVnd)
                const revH = row.companyRevenueVnd > 0 ? Math.max(2, zeroY - revY) : 0
                const hasVerifiedCost = row.verifiedActualCostVnd !== null
                const costVal = row.verifiedActualCostVnd ?? row.estimatedCostVnd
                const costY = yOf(costVal)
                const costH = costVal > 0 ? Math.max(2, zeroY - costY) : 0
                const hasProfit = row.actualProfitVnd !== null
                const profitVal = row.actualProfitVnd ?? 0
                const profitTop = profitVal >= 0 ? yOf(profitVal) : zeroY
                const unknownH = Math.max(24, Math.min(34, zeroY - padTop))
                const profitH = hasProfit
                  ? (profitVal === 0 ? 0 : Math.max(2, Math.abs(yOf(profitVal) - zeroY)))
                  : unknownH
                const groupCenter = gx + (barW * 3 + gap * 2) / 2

                return (
                  <g
                    key={row.cruiseId}
                    tabIndex={0}
                    role="button"
                    className={styles.svgInteractiveGroup}
                    aria-label={`${row.cruiseCode}: Doanh thu công ty ${formatVnd(row.companyRevenueVnd)}, ${hasVerifiedCost ? `chi phí xác minh ${formatVnd(row.verifiedActualCostVnd)}` : `chi phí dự toán ${formatVnd(row.estimatedCostVnd)} (chưa xác minh đủ)`}, lợi nhuận thực tế ${hasProfit ? formatVnd(row.actualProfitVnd) : 'chưa xác định'}`}
                    onMouseEnter={() => setFocusedId(row.cruiseId)}
                    onMouseLeave={() => setFocusedId(null)}
                    onFocus={() => setFocusedId(row.cruiseId)}
                    onBlur={() => setFocusedId(null)}
                    onClick={() => onSelectCruise(row)}
                    onKeyDown={e => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        onSelectCruise(row)
                      }
                    }}
                  >
                    <rect
                      x={gx - 10}
                      y={padTop - 16}
                      width={barW * 3 + gap * 2 + 20}
                      height={plotH + 68}
                      rx="8"
                      fill={isFocused ? 'var(--surface-tinted, #EDF5F5)' : 'transparent'}
                    />

                    {/* Column 1: Company Revenue */}
                    <rect x={gx} y={revY} width={barW} height={revH} rx="4" fill={CHART_TONE_COLOR.navy} />
                    <text x={gx + barW / 2} y={Math.max(14, revY - 6)} textAnchor="middle" className={styles.svgBarVal}>
                      {shortVal(row.companyRevenueVnd)}
                    </text>

                    {/* Column 2: Cost */}
                    <rect
                      x={gx + barW + gap}
                      y={costY}
                      width={barW}
                      height={costH}
                      rx="4"
                      fill={hasVerifiedCost ? CHART_TONE_COLOR.teal : `url(#${hatchPatternId})`}
                      stroke={hasVerifiedCost ? 'none' : 'var(--border, #718391)'}
                      strokeDasharray={hasVerifiedCost ? undefined : '3 2'}
                    />
                    <text x={gx + barW + gap + barW / 2} y={Math.max(14, costY - 6)} textAnchor="middle" className={styles.svgBarVal}>
                      {shortVal(costVal)}
                    </text>

                    {/* Column 3: Realized Profit or Explicit Unverified Placeholder */}
                    {hasProfit ? (
                      <>
                        <rect
                          x={gx + (barW + gap) * 2}
                          y={profitTop}
                          width={barW}
                          height={profitH}
                          rx="4"
                          fill={profitVal >= 0 ? CHART_TONE_COLOR.success : CHART_TONE_COLOR.danger}
                        />
                        <text
                          x={gx + (barW + gap) * 2 + barW / 2}
                          y={profitVal >= 0 ? Math.max(14, profitTop - 6) : profitTop + profitH + 13}
                          textAnchor="middle"
                          className={styles.svgBarVal}
                        >
                          {shortVal(profitVal)}
                        </text>
                      </>
                    ) : (
                      <g>
                        <rect
                          x={gx + (barW + gap) * 2}
                          y={zeroY - profitH}
                          width={barW}
                          height={profitH}
                          rx="4"
                          fill="var(--surface-warm, #F3EBDD)"
                          stroke="var(--warn, #995700)"
                          strokeDasharray="3 2"
                        />
                        <text
                          x={gx + (barW + gap) * 2 + barW / 2}
                          y={zeroY - profitH / 2 + 4}
                          textAnchor="middle"
                          className={styles.svgUnknownMark}
                        >
                          ?
                        </text>
                      </g>
                    )}

                    <text x={groupCenter} y={chartH - 24} textAnchor="middle" className={styles.svgXLabel}>
                      {row.cruiseCode}
                    </text>
                    <text x={groupCenter} y={chartH - 9} textAnchor="middle" className={styles.svgXSub}>
                      {hasProfit
                        ? (row.actualProfitVnd! < 0
                            ? `Lỗ ${formatCompactVnd(Math.abs(row.actualProfitVnd!))}`
                            : `Lãi ${formatCompactVnd(row.actualProfitVnd)}`)
                        : 'Chờ xác minh CP'}
                    </text>
                  </g>
                )
              })}
            </svg>
          </div>

          {focused && (
            <div className={styles.chartTooltipBar} role="status" aria-live="polite">
              <span>
                <strong>{focused.cruiseCode}:</strong> Doanh thu công ty <strong>{formatVnd(focused.companyRevenueVnd)}</strong>
                {' · '}
                {focused.verifiedActualCostVnd !== null
                  ? `Chi phí đã xác minh ${formatVnd(focused.verifiedActualCostVnd)}`
                  : `Chi phí dự toán ${formatVnd(focused.estimatedCostVnd)} (chưa xác minh đủ)`}
                {' · '}
                Lợi nhuận thực tế:{' '}
                <strong>{focused.actualProfitVnd !== null ? formatVnd(focused.actualProfitVnd) : 'Chưa xác định'}</strong>
                {' · Bấm để xem bảng chi tiết chuyến.'}
              </span>
            </div>
          )}
        </>
      )}
    </div>
  )
}

/**
 * Finance Officer Waterfall Chart — self-explanatory profit bridge with formula headline & color legend.
 * Rendered ONLY when all cruises in the filtered period are completed and verified.
 */
export function FinanceWaterfallChart({ result }: { result: FinanceWaterfallResult }) {
  const [focusedId, setFocusedId] = useState<string | null>(null)

  if (!result.eligible) {
    return (
      <div className={styles.chartBlock} role="figure" aria-label="Biểu đồ thác nước lợi nhuận kỳ">
        <div className={styles.chartHeaderRow}>
          <div className={styles.cardTitleGroup}>
            <h3 className={styles.chartTitle}>Cấu thành lợi nhuận thực tế cả kỳ</h3>
            <p className={styles.cardSubtitle}>Chỉ vẽ khi mọi chuyến trong kỳ đã hoàn thành và xác minh đủ chi phí</p>
          </div>
          <span className={styles.chartUnit}>Đơn vị: VNĐ</span>
        </div>
        <Notice tone="warning" title="Tạm hoãn vẽ biểu đồ cấu thành lợi nhuận cả kỳ">
          <p style={{ margin: 0 }}>{result.reason}</p>
          {result.completedSubtotalVnd !== null && result.completeCruiseCount > 0 && (
            <p style={{ margin: '6px 0 0' }}>
              Tổng lợi nhuận của <strong>{result.completeCruiseCount} chuyến đã đủ dữ liệu</strong>:{' '}
              <strong>{formatVnd(result.completedSubtotalVnd)}</strong>.
            </p>
          )}
        </Notice>
      </div>
    )
  }

  const steps = result.steps
  const focused = steps.find(s => s.id === focusedId) ?? null
  const revSubtotalStep = steps.find(s => s.kind === 'subtotal')
  const finalStep = steps[steps.length - 1]
  const totalCostVnd = steps
    .filter(s => s.kind === 'decrease')
    .reduce((sum, s) => sum + Math.abs(s.deltaVnd), 0)

  const formulaHeadline = revSubtotalStep && finalStep
    ? `Cách đọc: Doanh thu công ty ${formatCompactVnd(revSubtotalStep.endVnd)} − Chi phí đã xác minh ${formatCompactVnd(totalCostVnd)} = Lợi nhuận thực tế ${formatCompactVnd(finalStep.endVnd)}.`
    : 'Biểu đồ thể hiện từng khoản cộng doanh thu và trừ chi phí đã xác minh dẫn đến lợi nhuận thực tế.'

  const allVals = steps.flatMap(s => [s.startVnd, s.endVnd, 0])
  const rawMax = Math.max(...allVals, 0)
  const rawMin = Math.min(...allVals, 0)
  const maxVal = rawMax > 0 ? computeNiceCeiling(rawMax) : 1
  const minVal = rawMin < 0 ? -computeNiceCeiling(Math.abs(rawMin)) : 0
  const span = Math.max(1, maxVal - minVal)

  const chartH = 268
  const padTop = 34
  const padBottom = 64
  const padLeft = 68
  const padRight = 22
  const plotH = chartH - padTop - padBottom
  const colW = 152
  const svgW = Math.max(640, padLeft + steps.length * colW + padRight)
  const yOf = (v: number) => padTop + ((maxVal - v) / span) * plotH
  const yTicks = Array.from(
    new Set(
      rawMax === 0 && rawMin === 0
        ? [0]
        : minVal < 0
          ? [maxVal, Math.round(maxVal / 2), 0, minVal]
          : [maxVal, Math.round(maxVal / 2), 0],
    ),
  )

  const fillForStep = (step: FinanceWaterfallStep) => {
    if (step.kind === 'subtotal') return CHART_TONE_COLOR.navy
    if (step.kind === 'total') return step.endVnd >= 0 ? CHART_TONE_COLOR.success : CHART_TONE_COLOR.danger
    if (step.kind === 'increase') return CHART_TONE_COLOR.teal
    return CHART_TONE_COLOR.warn
  }

  const prefixLabel = (step: FinanceWaterfallStep) => {
    if (step.kind === 'subtotal' || step.kind === 'total') return `= ${step.label}`
    if (step.kind === 'increase') return `+ ${step.label}`
    return `− ${step.label}`
  }

  return (
    <div className={styles.chartBlock} role="figure" aria-label="Biểu đồ thác nước hình thành lợi nhuận thực tế cả kỳ">
      <div className={styles.chartHeaderRow}>
        <div className={styles.cardTitleGroup}>
          <h3 className={styles.chartTitle}>Cấu thành lợi nhuận thực tế cả kỳ (Thác nước)</h3>
          <p className={styles.cardSubtitle}>Đọc từ trái sang phải: Cộng nguồn doanh thu → Trừ các khoản chi phí xác minh → Lợi nhuận cuối cùng</p>
        </div>
        <span className={styles.chartUnit}>Đơn vị: VNĐ</span>
      </div>

      <div className={styles.chartInsightBanner}>
        <Icon name="info" size={14} />
        <span>{formulaHeadline}</span>
      </div>

      <div className={styles.chartLegendInline}>
        <span className={styles.legendStaticItem}>
          <span className={styles.legendDot} style={{ background: CHART_TONE_COLOR.teal }} aria-hidden="true" />
          <span>(+) Khoản thu cộng vào</span>
        </span>
        <span className={styles.legendStaticItem}>
          <span className={styles.legendDot} style={{ background: CHART_TONE_COLOR.navy }} aria-hidden="true" />
          <span>(=) Tổng doanh thu công ty</span>
        </span>
        <span className={styles.legendStaticItem}>
          <span className={styles.legendDot} style={{ background: CHART_TONE_COLOR.warn }} aria-hidden="true" />
          <span>(−) Chi phí đã xác minh</span>
        </span>
        <span className={styles.legendStaticItem}>
          <span className={styles.legendDot} style={{ background: CHART_TONE_COLOR.success }} aria-hidden="true" />
          <span>(=) Lợi nhuận thực tế</span>
        </span>
      </div>

      <div className={styles.svgScrollWrap} tabIndex={0} role="region" aria-label="Biểu đồ thác nước lợi nhuận">
        <svg viewBox={`0 0 ${svgW} ${chartH}`} className={styles.columnSvg} style={{ minWidth: `${svgW}px` }}>
          {yTicks.map((t, idx) => {
            const y = yOf(t)
            return (
              <g key={`wf-yt-${idx}`}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={svgW - padRight}
                  y2={y}
                  stroke={t === 0 ? 'var(--border, #718391)' : 'var(--border-soft, #D5E0E4)'}
                  strokeWidth={t === 0 ? 1.2 : 1}
                />
                <text x={padLeft - 10} y={y + 4} textAnchor="end" className={styles.svgAxisLabel}>
                  {formatCompactVnd(t)}
                </text>
              </g>
            )
          })}

          {steps.map((step, idx) => {
            const x = padLeft + idx * colW + 34
            const barW = 76
            const yTop = yOf(Math.max(step.startVnd, step.endVnd))
            const yBot = yOf(Math.min(step.startVnd, step.endVnd))
            const barH = Math.max(4, yBot - yTop)
            const nextStep = steps[idx + 1]
            const isFocused = focusedId === step.id
            const displayDelta = step.kind === 'subtotal' || step.kind === 'total'
              ? formatCompactVnd(step.endVnd)
              : `${step.deltaVnd >= 0 ? '+' : '−'}${formatCompactVnd(Math.abs(step.deltaVnd))}`
            const placeLabelBelow = step.endVnd < 0 && step.startVnd <= 0
            const valueLabelY = placeLabelBelow ? yBot + 14 : Math.max(15, yTop - 8)

            return (
              <g
                key={step.id}
                tabIndex={0}
                role="img"
                className={styles.svgInteractiveGroup}
                aria-label={`${prefixLabel(step)}: ${formatVnd(step.deltaVnd)}, còn lại ${formatVnd(step.endVnd)}`}
                onMouseEnter={() => setFocusedId(step.id)}
                onMouseLeave={() => setFocusedId(null)}
                onFocus={() => setFocusedId(step.id)}
                onBlur={() => setFocusedId(null)}
              >
                {nextStep && (
                  <line
                    x1={x + barW}
                    y1={yOf(step.endVnd)}
                    x2={x + colW}
                    y2={yOf(step.endVnd)}
                    stroke="var(--border, #718391)"
                    strokeDasharray="3 3"
                  />
                )}
                <rect
                  x={x - 8}
                  y={padTop - 10}
                  width={barW + 16}
                  height={plotH + 22}
                  rx="6"
                  fill={isFocused ? 'var(--surface-tinted, #EDF5F5)' : 'transparent'}
                />
                <rect x={x} y={yTop} width={barW} height={barH} rx="4" fill={fillForStep(step)} />
                <text x={x + barW / 2} y={valueLabelY} textAnchor="middle" className={styles.svgValueTop}>
                  {displayDelta}
                </text>
                <text x={x + barW / 2} y={chartH - 24} textAnchor="middle" className={styles.svgXLabel}>
                  {prefixLabel(step)}
                </text>
                <text x={x + barW / 2} y={chartH - 9} textAnchor="middle" className={styles.svgXSub}>
                  {step.kind === 'subtotal' || step.kind === 'total'
                    ? 'Mốc tổng'
                    : `Còn ${formatCompactVnd(step.endVnd)}`}
                </text>
              </g>
            )
          })}
        </svg>
      </div>

      {focused && (
        <div className={styles.chartTooltipBar} role="status" aria-live="polite">
          <span>
            <strong>{prefixLabel(focused)}:</strong>{' '}
            {focused.kind === 'subtotal' || focused.kind === 'total'
              ? formatVnd(focused.endVnd)
              : `${focused.deltaVnd >= 0 ? '+' : '−'}${formatVnd(Math.abs(focused.deltaVnd))} (sau bước này còn ${formatVnd(focused.endVnd)})`}
          </span>
        </div>
      )}
    </div>
  )
}

/**
 * Staff Manager Check-in Progress Ring (kept strictly distinct from service usage & activity attendance).
 */
export function CheckinProgressRing({
  checkedIn,
  confirmed,
  cruiseCode,
  compact = false,
}: {
  checkedIn: number
  confirmed: number
  cruiseCode: string
  compact?: boolean
}) {
  const pct = confirmed > 0 ? Math.min(100, (checkedIn / confirmed) * 100) : 0
  const remaining = Math.max(0, confirmed - checkedIn)
  const radius = 44
  const circumference = 2 * Math.PI * radius
  const strokeLen = (pct / 100) * circumference

  return (
    <div
      className={styles.checkinRingWrap}
      role="figure"
      aria-label={`Tiến độ thủ tục đầu chuyến ${cruiseCode}: ${checkedIn} trên ${confirmed} hành khách (${formatPercent(pct)})`}
    >
      <div className={styles.checkinRingGraphic} style={compact ? { width: 84, height: 84 } : undefined}>
        <svg viewBox="0 0 112 112" className={styles.checkinRingSvg} role="img" aria-hidden="true">
          <circle cx="56" cy="56" r={radius} fill="none" stroke="var(--border-soft, #D5E0E4)" strokeWidth="12" />
          <circle
            cx="56"
            cy="56"
            r={radius}
            fill="none"
            stroke={remaining === 0 && confirmed > 0 ? CHART_TONE_COLOR.success : CHART_TONE_COLOR.teal}
            strokeWidth="12"
            strokeDasharray={`${strokeLen} ${circumference}`}
            strokeLinecap="round"
            transform="rotate(-90 56 56)"
          />
        </svg>
        <div className={styles.checkinRingCenter}>
          <strong style={compact ? { fontSize: 16 } : undefined}>{confirmed > 0 ? `${Math.round(pct)}%` : '—'}</strong>
          <span>đã làm</span>
        </div>
      </div>

      <div className={styles.checkinRingStats} style={compact ? { minWidth: 140 } : undefined}>
        <div className={styles.cardTitleGroup}>
          <h3 className={styles.chartTitle}>{compact ? 'Thủ tục đầu chuyến' : `Tiến độ làm thủ tục lên tàu · ${cruiseCode}`}</h3>
          <p className={styles.cardSubtitle}>
            {confirmed === 0
              ? 'Chưa có hành khách xác nhận'
              : remaining === 0
                ? `Hoàn tất ${confirmed}/${confirmed} khách`
                : `${checkedIn}/${confirmed} khách · còn ${remaining} chưa lên tàu`}
          </p>
        </div>
        {!compact && (
          <div className={styles.checkinStatRow}>
            <span className={styles.legendStaticItem}>
              <span className={styles.legendDot} style={{ background: remaining === 0 && confirmed > 0 ? CHART_TONE_COLOR.success : CHART_TONE_COLOR.teal }} aria-hidden="true" />
              <span>Đã làm thủ tục: <strong>{checkedIn} khách</strong></span>
            </span>
            <span className={styles.legendStaticItem}>
              <span className={styles.legendDot} style={{ background: 'var(--border-soft, #D5E0E4)' }} aria-hidden="true" />
              <span>Chưa làm thủ tục: <strong>{remaining} khách</strong></span>
            </span>
            <span className={styles.legendStaticItem}>
              <span>Tổng khách xác nhận: <strong>{confirmed} khách</strong></span>
            </span>
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * Compact 3-tier proportional Obligation Bar for Supplier Overview Tab 1.
 * Truthfully separates: (1) Settled/Paid, (2) Finalized Outstanding (+ overdue/unknown-due badges),
 * and (3) Pending Settlement / Planned & In-Progress uncommitted obligations.
 */
export function ObligationTierBar({
  paidVnd,
  outstandingFinalizedVnd,
  uncommittedVnd,
  finalizedApprovedVnd,
  pendingSettlementVnd,
  plannedAndInProgressVnd,
  hasCanonicalObligations,
  badgeLabel,
  badgeTone,
  overdueFinalizedVnd = 0,
  unknownDueDateOutstandingVnd = 0,
  adjustmentVnd = 0,
  discrepancyVnd = 0,
  originBreakdownNote,
}: {
  paidVnd: number
  outstandingFinalizedVnd: number
  uncommittedVnd: number
  finalizedApprovedVnd: number
  pendingSettlementVnd: number
  plannedAndInProgressVnd: number
  hasCanonicalObligations: boolean
  badgeLabel: string
  badgeTone: 'neutral' | 'success' | 'warning' | 'info' | 'error'
  overdueFinalizedVnd?: number
  unknownDueDateOutstandingVnd?: number
  adjustmentVnd?: number
  discrepancyVnd?: number
  originBreakdownNote?: string | null
}) {
  const segments = [
    { id: 'paid', label: 'Đã thanh toán', value: Math.max(0, paidVnd), color: CHART_TONE_COLOR.success },
    { id: 'outstanding', label: hasCanonicalObligations ? 'Đã chốt chờ thanh toán' : 'Còn phải nhận', value: Math.max(0, outstandingFinalizedVnd), color: CHART_TONE_COLOR.warn },
    ...(hasCanonicalObligations
      ? [{ id: 'uncommitted', label: 'Chờ quyết toán & dự kiến', value: Math.max(0, uncommittedVnd), color: CHART_TONE_COLOR.muted }]
      : []),
  ]
  const totalBar = segments.reduce((s, item) => s + item.value, 0)
  const paidPctOfFinalized = finalizedApprovedVnd > 0 ? (paidVnd / finalizedApprovedVnd) * 100 : null

  return (
    <div className={styles.obligationTierWrap} role="figure" aria-label="Tiến độ thanh toán và cơ cấu công nợ 3 tầng">
      <div className={styles.obligationTierHeader}>
        <div className={styles.cardTitleGroup}>
          <h2 className={styles.cardTitle}>Cơ cấu công nợ &amp; tiến độ thanh toán</h2>
          <p className={styles.cardSubtitle}>
            {hasCanonicalObligations
              ? finalizedApprovedVnd > 0
                ? `Đã thanh toán ${formatPercent(paidPctOfFinalized)} trên tổng ${formatVnd(finalizedApprovedVnd)} đã chốt quyết toán`
                : 'Tách bạch công nợ đã chốt quyết toán với khoản chờ lập phiếu và dự kiến theo chuyến'
              : 'Tỷ lệ đã nhận trên tổng phần đơn vị được hưởng'}
          </p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
          <Badge label={badgeLabel} tone={badgeTone} />
          {overdueFinalizedVnd > 0 && (
            <Badge label={`Quá hạn: ${formatCompactVnd(overdueFinalizedVnd)}`} tone="error" />
          )}
        </div>
      </div>

      {totalBar > 0 && (
        <div className={styles.splitBar} style={{ height: 12 }} role="img" aria-label="Thanh tỷ lệ công nợ đã trả, đã chốt chờ trả và chưa chốt">
          {segments.map(seg => {
            const pct = (seg.value / totalBar) * 100
            if (pct <= 0) return null
            return (
              <div
                key={seg.id}
                style={{ width: `${pct}%`, background: seg.color }}
                title={`${seg.label}: ${formatVnd(seg.value)}`}
              />
            )
          })}
        </div>
      )}

      <div
        className={styles.obligationTierGrid}
        style={!hasCanonicalObligations ? { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' } : undefined}
      >
        <div className={`${styles.obligationTierCell} ${styles.obligationTierCellSuccess}`}>
          <span className={styles.obligationTierCellLabel}>
            <span className={styles.legendDotSmall} style={{ background: CHART_TONE_COLOR.success }} aria-hidden="true" />
            Đã thanh toán
          </span>
          <strong className={styles.obligationTierCellValue} style={{ color: 'var(--success, #167347)' }}>
            {formatVnd(paidVnd)}
          </strong>
          <span className={styles.supplierSubCaption}>
            {paidPctOfFinalized !== null ? `${formatPercent(paidPctOfFinalized)} tổng đã chốt` : 'Chưa có phiếu đã chốt'}
          </span>
        </div>

        <div className={`${styles.obligationTierCell} ${outstandingFinalizedVnd > 0 ? styles.obligationTierCellWarn : ''}`.trim()}>
          <span className={styles.obligationTierCellLabel}>
            <span className={styles.legendDotSmall} style={{ background: CHART_TONE_COLOR.warn }} aria-hidden="true" />
            {hasCanonicalObligations ? 'Đã chốt chờ thanh toán' : 'Còn phải nhận'}
          </span>
          <strong className={styles.obligationTierCellValue}>
            {formatVnd(outstandingFinalizedVnd)}
          </strong>
          <span className={styles.supplierSubCaption}>
            {hasCanonicalObligations
              ? `Tổng đã chốt: ${formatCompactVnd(finalizedApprovedVnd)}${adjustmentVnd !== 0 ? ` (điều chỉnh ${adjustmentVnd > 0 ? '+' : ''}${formatCompactVnd(adjustmentVnd)})` : ''}`
              : `Tổng được hưởng: ${formatCompactVnd(finalizedApprovedVnd)}`}
          </span>
        </div>

        {hasCanonicalObligations && (
          <div className={styles.obligationTierCell}>
            <span className={styles.obligationTierCellLabel}>
              <span className={styles.legendDotSmall} style={{ background: CHART_TONE_COLOR.muted }} aria-hidden="true" />
              Chờ quyết toán &amp; dự kiến
            </span>
            <strong className={styles.obligationTierCellValue}>
              {formatVnd(uncommittedVnd)}
            </strong>
            <span className={styles.supplierSubCaption}>
              Chờ quyết toán {formatCompactVnd(pendingSettlementVnd)} · Dự kiến {formatCompactVnd(plannedAndInProgressVnd)}
            </span>
          </div>
        )}
      </div>

      {(originBreakdownNote || unknownDueDateOutstandingVnd > 0 || discrepancyVnd > 0) && (
        <div className={styles.obligationTierFoot}>
          {originBreakdownNote && <span>{originBreakdownNote}</span>}
          {unknownDueDateOutstandingVnd > 0 && (
            <span>· Chưa có hạn thanh toán: <strong>{formatVnd(unknownDueDateOutstandingVnd)}</strong></span>
          )}
          {discrepancyVnd > 0 && (
            <span style={{ color: 'var(--warn, #995700)' }}>
              · Chênh lệch cần đối soát: <strong>{formatVnd(discrepancyVnd)}</strong>
            </span>
          )}
        </div>
      )}
    </div>
  )
}
