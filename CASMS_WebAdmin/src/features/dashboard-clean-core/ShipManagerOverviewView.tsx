import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { Badge, Button, DataTable, Empty, Icon, Loading, Modal, Notice } from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { getCleanCoreServerNowMs } from '@/shared/api/clean-core-session'
import type {
  DashboardMaintenanceBlockPort,
  DashboardPorts,
  DashboardShipUpcomingCruisePort,
} from './dashboard-ports'
import {
  getShipManagerDashboard,
  type ShipManagerDashboardView,
  type ShipManagerShipItem,
} from './dashboard-api'
import {
  formatMaintenanceScopeLabel,
  formatMaintenanceStatusLabel,
  formatPercent,
  formatShipResourceBlocker,
  formatShipStatusLabel,
  formatVnDateTime,
  formatVnShortDateTime,
} from './dashboard-format'
import {
  buildShipFleetResourceTotals,
  computeShipOperatingPosStats,
  prioritizeShipManagerShips,
} from './dashboard-logic'
import {
  DashboardHeader,
  FactList,
  KpiTileStrip,
  PaginationControls,
  PriorityAlertStrip,
  type KpiTileEntry,
} from './DashboardPrimitives'
import styles from './Dashboard.module.css'

type ShipDashSnap = {
  reqKey: string
  data: ShipManagerDashboardView | null
  error: string | null
  staleNotice: string | null
}

type MaintSnap = {
  key: string
  items: readonly DashboardMaintenanceBlockPort[] | null
  error: string | null
}

function shipNeedsAttention(s: ShipManagerShipItem): boolean {
  return s.pendingInspections > 0 || s.scheduledMaintenanceCount > 0 || s.resourceBlockers.length > 0
}

export function ShipManagerOverviewView({ actorId, ports }: { actorId: string; ports: DashboardPorts }) {
  const navigate = useNavigate()
  const [reloadTick, setReloadTick] = useState(0)
  const [dashSnap, setDashSnap] = useState<ShipDashSnap | null>(null)
  const [upcomingSnap, setUpcomingSnap] = useState<{ key: string; items: readonly DashboardShipUpcomingCruisePort[] } | null>(null)

  const [selectedShip, setSelectedShip] = useState<ShipManagerShipItem | null>(null)
  const [shipSearch, setShipSearch] = useState('')
  const [shipFilter, setShipFilter] = useState<'ALL' | 'ATTENTION' | 'READY'>('ALL')
  const [shipPage, setShipPage] = useState(0)
  const SHIP_PAGE_SIZE = 10
  const [maintReloadTick, setMaintReloadTick] = useState(0)
  const [maintSnap, setMaintSnap] = useState<MaintSnap | null>(null)
  const [nowMs, setNowMs] = useState(() => getCleanCoreServerNowMs())

  const reqSeqRef = useRef(0)
  const maintSeqRef = useRef(0)

  const reqKey = `${actorId}|${reloadTick}`
  const sameActorDash = dashSnap && dashSnap.reqKey.startsWith(`${actorId}|`) ? dashSnap : null
  const loading = dashSnap?.reqKey !== reqKey
  const data = sameActorDash?.data ?? null
  const error = dashSnap?.reqKey === reqKey ? dashSnap.error : null
  const staleNotice = dashSnap?.reqKey === reqKey ? dashSnap.staleNotice : null
  const upcomingCruises = useMemo(
    () => (upcomingSnap && upcomingSnap.key === reqKey ? upcomingSnap.items : []),
    [reqKey, upcomingSnap],
  )

  useEffect(() => {
    const controller = new AbortController()
    const seq = ++reqSeqRef.current

    getShipManagerDashboard({ signal: controller.signal })
      .then(res => {
        if (controller.signal.aborted || seq !== reqSeqRef.current) return
        setNowMs(getCleanCoreServerNowMs())
        setDashSnap({ reqKey, data: res, error: null, staleNotice: null })
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== reqSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        const msg = err instanceof CleanCoreApiError ? err.message : 'Không thể tải tổng quan tình trạng tàu.'
        setDashSnap({ reqKey, data: null, error: msg, staleNotice: null })
        setSelectedShip(null)
        setMaintSnap(null)
      })

    return () => controller.abort()
  }, [reqKey])

  const hasPendingInspections = (data?.pendingInspectionsCount ?? 0) > 0
  useEffect(() => {
    const loadCruises = ports.loadShipUpcomingCruises
    if (!loadCruises || !hasPendingInspections) return
    const controller = new AbortController()
    loadCruises(controller.signal)
      .then(list => {
        if (!controller.signal.aborted) setUpcomingSnap({ key: reqKey, items: list })
      })
      .catch(() => {
        if (!controller.signal.aborted) setUpcomingSnap({ key: reqKey, items: [] })
      })
    return () => controller.abort()
  }, [actorId, hasPendingInspections, ports, reloadTick, reqKey])

  const maintKey = selectedShip ? `${selectedShip.shipId}|${maintReloadTick}` : ''
  const maintLoading = Boolean(maintKey) && maintSnap?.key !== maintKey
  const maintBlocks = maintKey && maintSnap?.key === maintKey ? maintSnap.items : null
  const maintError = maintKey && maintSnap?.key === maintKey ? maintSnap.error : null

  useEffect(() => {
    if (!selectedShip || !maintKey) return
    const controller = new AbortController()
    const seq = ++maintSeqRef.current

    ports.loadShipMaintenanceBlocks(selectedShip.shipId, controller.signal)
      .then(list => {
        if (controller.signal.aborted || seq !== maintSeqRef.current) return
        setNowMs(getCleanCoreServerNowMs())
        setMaintSnap({ key: maintKey, items: list, error: null })
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== maintSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setMaintSnap({
          key: maintKey,
          items: null,
          error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải lịch bảo trì của tàu đã chọn.',
        })
      })

    return () => controller.abort()
  }, [maintKey, ports, selectedShip])

  const shipsList = useMemo(() => data?.ships ?? [], [data])
  const sortedShips = useMemo(() => prioritizeShipManagerShips(shipsList), [shipsList])
  const fleetTotals = useMemo(() => buildShipFleetResourceTotals(sortedShips), [sortedShips])
  const attentionShipsCount = useMemo(() => sortedShips.filter(shipNeedsAttention).length, [sortedShips])

  const filteredShips = useMemo(() => {
    const kw = shipSearch.trim().toLowerCase()
    return sortedShips.filter(s => {
      const needs = shipNeedsAttention(s)
      if (shipFilter === 'ATTENTION' && !needs) return false
      if (shipFilter === 'READY' && needs) return false
      if (kw && !s.name.toLowerCase().includes(kw) && !s.code.toLowerCase().includes(kw)) return false
      return true
    })
  }, [shipFilter, shipSearch, sortedShips])

  const firstPendingShip = useMemo(
    () => sortedShips.find(s => s.pendingInspections > 0) ?? null,
    [sortedShips],
  )

  const nearestPendingCruise = useMemo(() => {
    if (!firstPendingShip || upcomingCruises.length === 0) return null
    const shipCruises = upcomingCruises
      .filter(c => c.shipId === firstPendingShip.shipId && c.status === 'APPROVED')
      .sort((a, b) => Date.parse(a.departureAt) - Date.parse(b.departureAt))
    return shipCruises.find(c => Date.parse(c.departureAt) >= nowMs - 86_400_000) ?? shipCruises[0] ?? null
  }, [firstPendingShip, nowMs, upcomingCruises])

  // KPI strip directly embeds cabin & operating POS readiness ratios — eliminates 2 redundant full-size DonutCharts!
  const kpiEntries: readonly KpiTileEntry[] = useMemo(() => {
    if (!data) return []
    const cabinPct = fleetTotals.totalCabins > 0 ? (fleetTotals.activeCabins / fleetTotals.totalCabins) * 100 : null
    const posPct = fleetTotals.operatingPosDenominator > 0
      ? (fleetTotals.activePos / fleetTotals.operatingPosDenominator) * 100
      : null
    return [
      {
        id: 'ships',
        icon: 'ship',
        label: 'Tàu phụ trách',
        value: String(data.managedShipCount),
        caption: attentionShipsCount > 0 ? `${attentionShipsCount} tàu cần kiểm tra / bảo trì` : 'Tất cả tàu sẵn sàng khai thác',
        tone: 'info',
        onClick: () => setShipFilter('ALL'),
      },
      {
        id: 'inspections',
        icon: 'clipboardCheck',
        label: 'Kiểm tra tàu T-3 chờ',
        value: String(data.pendingInspectionsCount),
        caption: data.pendingInspectionsCount > 0 ? 'Bấm để mở ngay phiếu kiểm tra T-3' : 'Không còn phiếu kiểm tra chờ',
        tone: data.pendingInspectionsCount > 0 ? 'warning' : 'success',
        onClick: data.pendingInspectionsCount > 0
          ? () => navigate(firstPendingShip ? `/ship/fleet/${firstPendingShip.shipId}?tab=inspections` : '/ship/fleet')
          : undefined,
      },
      {
        id: 'cabins',
        icon: 'bedDouble',
        label: 'Phòng sẵn sàng',
        value: fleetTotals.totalCabins > 0 ? `${fleetTotals.activeCabins} / ${fleetTotals.totalCabins}` : String(data.totalActiveCabins),
        caption: cabinPct !== null
          ? `${formatPercent(cabinPct)} hoạt động${fleetTotals.inactiveCabins > 0 ? ` · ${fleetTotals.inactiveCabins} tạm ngừng` : ''}`
          : 'Tổng phòng trên các tàu phụ trách',
        tone: fleetTotals.inactiveCabins > 0 ? 'warning' : 'info',
      },
      {
        id: 'pos',
        icon: 'scanLine',
        label: 'Máy POS khai thác',
        value: fleetTotals.operatingPosDenominator > 0
          ? `${fleetTotals.activePos} / ${fleetTotals.operatingPosDenominator}`
          : String(data.totalPosDevices),
        caption: posPct !== null
          ? `${formatPercent(posPct)} hoạt động${fleetTotals.retiredPos > 0 ? ` · ${fleetTotals.retiredPos} đã loại` : ''}`
          : 'Chỉ tính thiết bị còn khai thác',
        hint: `Chỉ tính máy đang khai thác (${fleetTotals.activePos} hoạt động + ${fleetTotals.inactivePos} tạm ngừng); ${fleetTotals.retiredPos} máy đã loại bỏ được tách riêng khỏi mẫu số.`,
        tone: fleetTotals.inactivePos > 0 ? 'warning' : 'neutral',
      },
    ]
  }, [attentionShipsCount, data, firstPendingShip, fleetTotals, navigate])

  return (
    <div className={styles.dashboardRoot}>
      <DashboardHeader
        title="Tình trạng tàu của tôi"
        subtitle="Theo dõi kiểm tra T-3, lịch bảo trì và mức sẵn sàng tài nguyên theo tàu phụ trách"
        meta={data?.meta ?? null}
        staleNotice={staleNotice}
        loading={loading}
        onReload={() => setReloadTick(t => t + 1)}
        primaryAction={
          <Button type="button" tone="primary" autoWidth onClick={() => navigate('/ship/fleet')}>
            <span>Quản lý đội tàu</span>
            <Icon name="chevronRight" size={16} />
          </Button>
        }
      />

      {error && !data && (
        <Notice tone="error" title="Chưa thể tải tổng quan tàu">
          <p style={{ margin: '0 0 10px' }}>{error}</p>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
            Thử lại
          </Button>
        </Notice>
      )}

      {loading && !data ? (
        <Loading label="Đang tải tình trạng các tàu phụ trách…" />
      ) : data && (
        <>
          {firstPendingShip && data.pendingInspectionsCount > 0 && (
            <PriorityAlertStrip
              tone="warning"
              title={`Có ${data.pendingInspectionsCount} phiếu kiểm tra tàu T-3 cần hoàn tất`}
              description={
                nearestPendingCruise
                  ? `Ưu tiên chuyến ${nearestPendingCruise.code} (khởi hành ${formatVnShortDateTime(nearestPendingCruise.departureAt)}) trên tàu ${firstPendingShip.name} (${firstPendingShip.code}).`
                  : `Ưu tiên tàu ${firstPendingShip.name} (${firstPendingShip.code}) với ${firstPendingShip.pendingInspections} phiếu đang chờ trước giờ khởi hành.`
              }
              primaryLabel="Mở kiểm tra T-3"
              onPrimary={() => navigate(`/ship/fleet/${firstPendingShip.shipId}?tab=inspections`)}
            />
          )}

          <KpiTileStrip entries={kpiEntries} layout="row4" ariaLabel="Chỉ số tổng hợp tàu phụ trách" />

          {sortedShips.length === 0 ? (
            <Empty title="Bạn chưa được phân công quản lý tàu nào">
              Liên hệ Quản lý vận hành để kiểm tra phạm vi phân công tàu.
            </Empty>
          ) : (
            <section className={styles.card} aria-label="Tình trạng chi tiết từng tàu phụ trách">
              <div className={styles.cardHeader}>
                <div className={styles.cardTitleGroup}>
                  <h2 className={styles.cardTitle}>Sức khỏe tàu phụ trách</h2>
                  <p className={styles.cardSubtitle}>
                    Sắp xếp ưu tiên theo tàu có phiếu kiểm tra T-3, lịch bảo trì và vướng mắc tài nguyên
                  </p>
                </div>

                {sortedShips.length > 1 && (
                  <div className={styles.presetRow} role="group" aria-label="Lọc nhanh tình trạng tàu">
                    {([
                      { id: 'ALL', label: `Tất cả (${sortedShips.length})` },
                      { id: 'ATTENTION', label: `Cần xử lý (${attentionShipsCount})` },
                      { id: 'READY', label: `Sẵn sàng (${sortedShips.length - attentionShipsCount})` },
                    ] as const).map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        className={`${styles.presetBtn} ${shipFilter === opt.id ? styles.presetBtnActive : ''}`.trim()}
                        aria-pressed={shipFilter === opt.id}
                        onClick={() => { setShipFilter(opt.id); setShipPage(0) }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Per OceVie DESIGN.md §7: only render search box when list is large enough (> 4 ships) */}
              {sortedShips.length > 4 && (
                <div className={styles.filterInlineBar}>
                  <div className={styles.filterField} style={{ maxWidth: 320 }}>
                    <label htmlFor="ship-ov-q" className={styles.filterLabel}>Tìm theo tên hoặc mã tàu</label>
                    <input
                      id="ship-ov-q"
                      type="search"
                      className={styles.filterControlCompact}
                      placeholder="Tên tàu, mã tàu…"
                      value={shipSearch}
                      onChange={e => { setShipSearch(e.target.value); setShipPage(0) }}
                    />
                  </div>
                </div>
              )}

              {filteredShips.length === 0 ? (
                <div className={styles.cardBody}>
                  <Empty title="Không có tàu phù hợp bộ lọc hiện tại">
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => { setShipSearch(''); setShipFilter('ALL'); setShipPage(0) }}>
                      Xem tất cả tàu
                    </Button>
                  </Empty>
                </div>
              ) : sortedShips.length <= 2 ? (
                /* Compact full-width horizontal balanced cards for Ship Managers overseeing 1–2 ships */
                <div className={styles.cardBody} style={{ gap: 16 }}>
                  {filteredShips.map(ship => {
                    const totalCabins = ship.activeCabins + ship.inactiveCabins
                    const totalAreas = ship.activeAreas + ship.inactiveAreas
                    const posStats = computeShipOperatingPosStats(ship)
                    return (
                      <article
                        key={ship.shipId}
                        style={{
                          padding: 16,
                          borderRadius: 10,
                          border: '1px solid var(--border-soft)',
                          background: 'var(--surface)',
                          display: 'grid',
                          gap: 14,
                        }}
                        aria-label={`Tàu ${ship.name}`}
                      >
                        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                          <div className={styles.cardTitleGroup}>
                            <h3 className={styles.cardTitle}>{ship.name} ({ship.code})</h3>
                            <p className={styles.cardSubtitle}>
                              {formatShipStatusLabel(ship.status)} · Sức chứa {ship.operatingCapacity} khách · {ship.upcomingCruises} chuyến sắp tới/đang chạy
                            </p>
                          </div>
                          <Badge
                            label={ship.pendingInspections > 0 ? `${ship.pendingInspections} kiểm tra T-3 chờ` : 'Đủ kiểm tra'}
                            tone={ship.pendingInspections > 0 ? 'warning' : 'success'}
                          />
                        </div>

                        <div className={styles.shipCardWideGrid}>
                          <div className={styles.shipMetricRow}>
                            <div className={styles.shipMetricBox}>
                              <span className={styles.shipMetricLabel}>Phòng hoạt động</span>
                              <strong className={styles.shipMetricVal}>{ship.activeCabins} / {totalCabins}</strong>
                              <span className={styles.shipMetricSub}>{ship.inactiveCabins > 0 ? `${ship.inactiveCabins} tạm ngừng` : 'Đủ 100%'}</span>
                            </div>
                            <div className={styles.shipMetricBox}>
                              <span className={styles.shipMetricLabel}>Khu vực hoạt động</span>
                              <strong className={styles.shipMetricVal}>{ship.activeAreas} / {totalAreas}</strong>
                              <span className={styles.shipMetricSub}>{ship.inactiveAreas > 0 ? `${ship.inactiveAreas} tạm ngừng` : 'Đủ 100%'}</span>
                            </div>
                            <div className={styles.shipMetricBox}>
                              <span className={styles.shipMetricLabel}>POS khai thác</span>
                              <strong className={styles.shipMetricVal}>{posStats.activePos} / {posStats.operatingDenominator}</strong>
                              <span className={styles.shipMetricSub}>
                                {posStats.inactivePos} ngừng{posStats.retiredPos > 0 ? ` · ${posStats.retiredPos} đã loại` : ''}
                              </span>
                            </div>
                          </div>

                          <div style={{ display: 'grid', gap: 10 }}>
                            {ship.resourceBlockers.length > 0 ? (
                              <Notice tone="warning" title="Vướng mắc tài nguyên cần rà soát">
                                <ul style={{ margin: 0, paddingLeft: 18 }}>
                                  {ship.resourceBlockers.map((b, i) => (
                                    <li key={i}>{formatShipResourceBlocker(b)}</li>
                                  ))}
                                </ul>
                              </Notice>
                            ) : (
                              <div className={styles.metricPill}>
                                <Icon name="circleCheck" size={14} />
                                <span>Không ghi nhận vướng mắc tài nguyên</span>
                              </div>
                            )}

                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                              <Button
                                type="button"
                                tone={ship.pendingInspections > 0 ? 'primary' : 'secondary'}
                                size="compact"
                                autoWidth
                                onClick={() => navigate(`/ship/fleet/${ship.shipId}?tab=inspections`)}
                              >
                                <Icon name="clipboardCheck" size={14} />
                                <span>Kiểm tra T-3 ({ship.pendingInspections})</span>
                              </Button>
                              <Button
                                type="button"
                                tone="secondary"
                                size="compact"
                                autoWidth
                                onClick={() => setSelectedShip(ship)}
                              >
                                <Icon name="calendarDays" size={14} />
                                <span>Bảo trì ({ship.scheduledMaintenanceCount})</span>
                              </Button>
                              <Button
                                type="button"
                                tone="secondary"
                                size="compact"
                                autoWidth
                                onClick={() => navigate(`/ship/fleet/${ship.shipId}`)}
                              >
                                <span>Hồ sơ tàu</span>
                              </Button>
                            </div>
                          </div>
                        </div>
                      </article>
                    )
                  })}
                </div>
              ) : (() => {
                /* Scannable Fleet Health Matrix Table for Ship Managers with >= 3 ships */
                const totalShipPages = Math.max(1, Math.ceil(filteredShips.length / SHIP_PAGE_SIZE))
                const safeShipPage = Math.min(shipPage, totalShipPages - 1)
                const pagedShips = filteredShips.slice(safeShipPage * SHIP_PAGE_SIZE, (safeShipPage + 1) * SHIP_PAGE_SIZE)
                return (
                  <>
                    <DataTable
                      label="Bảng tình trạng đội tàu phụ trách"
                      numericColumns={[1]}
                      compact
                      stickyLastColumn
                      headers={['Tàu & trạng thái', 'Sức chứa', 'Phòng', 'Khu vực', 'POS khai thác', 'Vướng mắc & T-3', 'Thao tác']}
                    >
                      {pagedShips.map(ship => {
                        const totalCabins = ship.activeCabins + ship.inactiveCabins
                        const totalAreas = ship.activeAreas + ship.inactiveAreas
                        const posStats = computeShipOperatingPosStats(ship)
                        return (
                          <tr key={ship.shipId}>
                            <td>
                              <div className={styles.tableCellStack}>
                                <button type="button" className={styles.inlineLinkBtn} onClick={() => navigate(`/ship/fleet/${ship.shipId}`)}>
                                  <span>{ship.name}</span>
                                  <Icon name="chevronRight" size={14} />
                                </button>
                                <span className={styles.tableCellSub}>
                                  {ship.code} · {formatShipStatusLabel(ship.status)} · {ship.upcomingCruises} chuyến tới
                                </span>
                              </div>
                            </td>
                            <td className={styles.numericCell}><strong>{ship.operatingCapacity}</strong> khách</td>
                            <td>
                              <div className={styles.tableCellStack}>
                                <strong>{ship.activeCabins} / {totalCabins}</strong>
                                {ship.inactiveCabins > 0 && <span className={styles.tableCellSub}>{ship.inactiveCabins} ngừng</span>}
                              </div>
                            </td>
                            <td>
                              <div className={styles.tableCellStack}>
                                <strong>{ship.activeAreas} / {totalAreas}</strong>
                                {ship.inactiveAreas > 0 && <span className={styles.tableCellSub}>{ship.inactiveAreas} ngừng</span>}
                              </div>
                            </td>
                            <td>
                              <div className={styles.tableCellStack}>
                                <strong>{posStats.activePos} / {posStats.operatingDenominator}</strong>
                                {(posStats.inactivePos > 0 || posStats.retiredPos > 0) && (
                                  <span className={styles.tableCellSub}>
                                    {posStats.inactivePos} ngừng{posStats.retiredPos > 0 ? ` · ${posStats.retiredPos} loại` : ''}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' }}>
                                <Badge
                                  label={ship.pendingInspections > 0 ? `${ship.pendingInspections} T-3 chờ` : 'Đủ T-3'}
                                  tone={ship.pendingInspections > 0 ? 'warning' : 'success'}
                                />
                                {ship.resourceBlockers.slice(0, 2).map((b, i) => (
                                  <Badge key={i} label={formatShipResourceBlocker(b)} tone="warning" />
                                ))}
                                {ship.resourceBlockers.length > 2 && (
                                  <Badge label={`+${ship.resourceBlockers.length - 2}`} tone="neutral" />
                                )}
                              </div>
                            </td>
                            <td>
                              <div style={{ display: 'inline-flex', gap: 6, flexWrap: 'nowrap' }}>
                                <Button
                                  type="button"
                                  tone={ship.pendingInspections > 0 ? 'primary' : 'secondary'}
                                  size="compact"
                                  autoWidth
                                  onClick={() => navigate(
                                    ship.pendingInspections > 0
                                      ? `/ship/fleet/${ship.shipId}?tab=inspections`
                                      : `/ship/fleet/${ship.shipId}`,
                                  )}
                                >
                                  {ship.pendingInspections > 0 ? 'Kiểm tra T-3' : 'Hồ sơ'}
                                </Button>
                                <Button
                                  type="button"
                                  tone="secondary"
                                  size="compact"
                                  autoWidth
                                  onClick={() => setSelectedShip(ship)}
                                >
                                  Bảo trì ({ship.scheduledMaintenanceCount})
                                </Button>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </DataTable>
                    {filteredShips.length > SHIP_PAGE_SIZE && (
                      <PaginationControls
                        page={safeShipPage}
                        size={SHIP_PAGE_SIZE}
                        totalElements={filteredShips.length}
                        loading={false}
                        onPageChange={setShipPage}
                      />
                    )}
                  </>
                )
              })()}
            </section>
          )}
        </>
      )}

      {selectedShip && (
        <Modal
          variant="drawer"
          wide
          protectChanges={false}
          title={`Lịch bảo trì · ${selectedShip.name} (${selectedShip.code})`}
          description={`Tình trạng tàu: ${formatShipStatusLabel(selectedShip.status)}`}
          onClose={() => setSelectedShip(null)}
          footer={
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10, width: '100%' }}>
              <Button type="button" tone="secondary" autoWidth onClick={() => setSelectedShip(null)}>
                Đóng
              </Button>
              <Button type="button" tone="primary" autoWidth onClick={() => navigate(`/ship/fleet/${selectedShip.shipId}`)}>
                Mở quản lý tàu
              </Button>
            </div>
          }
        >
          <div className={styles.drawerBody}>
            <FactList
              items={[
                { term: 'Sức chứa vận hành', value: `${selectedShip.operatingCapacity} khách` },
                { term: 'Phòng hoạt động / ngừng', value: `${selectedShip.activeCabins} / ${selectedShip.inactiveCabins}` },
                { term: 'Máy POS đang dùng / ngừng / đã loại', value: `${selectedShip.posDeviceCount} / ${selectedShip.inactivePosCount} / ${selectedShip.retiredPosCount}` },
                { term: 'Tệp mô hình tàu 3D', value: selectedShip.binaryAssetAvailable ? 'Đã sẵn sàng' : 'Chưa có tệp 3D' },
              ]}
            />

            <h3 className={styles.drawerSectionTitle}>Danh sách khung bảo trì của tàu</h3>
            {maintLoading && <Loading label="Đang tải lịch bảo trì tàu…" />}
            {maintError && (
              <Notice tone="error" title="Chưa thể tải lịch bảo trì">
                <p style={{ margin: '0 0 8px' }}>{maintError}</p>
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setMaintReloadTick(t => t + 1)}>
                  Thử lại
                </Button>
              </Notice>
            )}
            {!maintLoading && maintBlocks && (() => {
              const activeScheduledBlocks = maintBlocks.filter(
                b => b.status === 'SCHEDULED' && (Number.isNaN(Date.parse(b.endsAt)) || Date.parse(b.endsAt) > nowMs),
              )
              const pastOrCancelledCount = maintBlocks.length - activeScheduledBlocks.length
              return activeScheduledBlocks.length === 0 ? (
                <Empty title="Không có lịch bảo trì đang hoặc sắp diễn ra">
                  {pastOrCancelledCount > 0
                    ? `Tàu có ${pastOrCancelledCount} khung bảo trì đã kết thúc hoặc đã hủy trước đó; hiện không còn lịch bảo trì đang hiệu lực.`
                    : 'Tàu hiện không có khối bảo trì nào đang lên lịch.'}
                </Empty>
              ) : (
                <>
                  {pastOrCancelledCount > 0 && (
                    <p className={styles.cardSubtitle} style={{ margin: 0 }}>
                      Đang hiển thị {activeScheduledBlocks.length} lịch bảo trì đang/sắp diễn ra (đã ẩn {pastOrCancelledCount} lịch đã kết thúc hoặc đã hủy).
                    </p>
                  )}
                  <DataTable
                    label={`Lịch bảo trì tàu ${selectedShip.name}`}
                    compact
                    headers={['Phạm vi', 'Trạng thái', 'Thời gian (giờ VN)', 'Lý do']}
                  >
                    {activeScheduledBlocks.map(block => (
                      <tr key={block.id}>
                        <td>
                          <Badge
                            label={formatMaintenanceScopeLabel(block.scopeType)}
                            tone={block.scopeType === 'SHIP' ? 'warning' : 'info'}
                          />
                        </td>
                        <td>
                          <Badge
                            label={formatMaintenanceStatusLabel(block.status)}
                            tone={block.status === 'SCHEDULED' ? 'warning' : 'neutral'}
                          />
                        </td>
                        <td>
                          <div className={styles.tableCellStack}>
                            <span>Từ: {formatVnDateTime(block.startsAt)}</span>
                            <span className={styles.tableCellSub}>Đến: {formatVnDateTime(block.endsAt)}</span>
                          </div>
                        </td>
                        <td>{block.reason || 'Không có ghi chú'}</td>
                      </tr>
                    ))}
                  </DataTable>
                </>
              )
            })()}
          </div>
        </Modal>
      )}
    </div>
  )
}
