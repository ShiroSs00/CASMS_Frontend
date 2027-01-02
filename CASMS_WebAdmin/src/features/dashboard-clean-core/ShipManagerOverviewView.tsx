import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { Badge, Button, DataTable, Empty, Icon, Loading, Modal, Notice } from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { getCleanCoreServerNowMs } from '@/shared/api/clean-core-session'
import type { DashboardMaintenanceBlockPort, DashboardPorts } from './dashboard-ports'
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
} from './dashboard-format'
import {
  buildShipFleetResourceTotals,
  computeShipOperatingPosStats,
  prioritizeShipManagerShips,
} from './dashboard-logic'
import {
  DashboardFreshnessBar,
  FactList,
  KpiTileStrip,
  PaginationControls,
  ProgressRow,
  type KpiTileEntry,
} from './DashboardPrimitives'
import { DonutChart } from './DashboardCharts'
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

export function ShipManagerOverviewView({ actorId, ports }: { actorId: string; ports: DashboardPorts }) {
  const navigate = useNavigate()
  const [reloadTick, setReloadTick] = useState(0)
  const [dashSnap, setDashSnap] = useState<ShipDashSnap | null>(null)

  const [selectedShip, setSelectedShip] = useState<ShipManagerShipItem | null>(null)
  const [shipSearch, setShipSearch] = useState('')
  const [shipFilter, setShipFilter] = useState<'ALL' | 'ATTENTION' | 'READY'>('ALL')
  const [shipPage, setShipPage] = useState(0)
  const SHIP_PAGE_SIZE = 6
  const [maintReloadTick, setMaintReloadTick] = useState(0)
  const [maintSnap, setMaintSnap] = useState<MaintSnap | null>(null)
  const [nowMs, setNowMs] = useState(() => getCleanCoreServerNowMs())

  const reqSeqRef = useRef(0)
  const maintSeqRef = useRef(0)

  const reqKey = `${actorId}|${reloadTick}`
  const loading = dashSnap?.reqKey !== reqKey
  const data = dashSnap?.data ?? null
  const error = dashSnap?.reqKey === reqKey ? dashSnap.error : null
  const staleNotice = dashSnap?.reqKey === reqKey ? dashSnap.staleNotice : null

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
  const filteredShips = useMemo(() => {
    const kw = shipSearch.trim().toLowerCase()
    return sortedShips.filter(s => {
      const needsAttention = s.pendingInspections > 0 || s.scheduledMaintenanceCount > 0 || s.resourceBlockers.length > 0
      if (shipFilter === 'ATTENTION' && !needsAttention) return false
      if (shipFilter === 'READY' && needsAttention) return false
      if (kw && !s.name.toLowerCase().includes(kw) && !s.code.toLowerCase().includes(kw)) return false
      return true
    })
  }, [shipFilter, shipSearch, sortedShips])

  const kpiEntries: readonly KpiTileEntry[] = useMemo(() => {
    if (!data) return []
    return [
      {
        id: 'ships',
        icon: 'ship',
        label: 'Tàu phụ trách',
        value: String(data.managedShipCount),
        caption: 'Trong phạm vi quản lý trực tiếp',
        tone: 'info',
      },
      {
        id: 'inspections',
        icon: 'clipboardCheck',
        label: 'Kiểm tra tàu đang chờ',
        value: String(data.pendingInspectionsCount),
        caption: data.pendingInspectionsCount > 0 ? 'Bấm để mở ngay phiếu kiểm tra T\u20113' : 'Chưa có phiếu kiểm tra chờ',
        tone: data.pendingInspectionsCount > 0 ? 'warning' : 'success',
        onClick: data.pendingInspectionsCount > 0
          ? () => {
              const firstPendingShip = sortedShips.find(s => s.pendingInspections > 0)
              if (firstPendingShip) {
                navigate(`/ship/fleet/${firstPendingShip.shipId}?tab=inspections`)
              } else {
                navigate('/ship/fleet')
              }
            }
          : undefined,
      },
      {
        id: 'cabins',
        icon: 'bedDouble',
        label: 'Phòng đang hoạt động',
        value: String(data.totalActiveCabins),
        caption: 'Tổng phòng đang hoạt động',
        tone: 'info',
      },
      {
        id: 'pos',
        icon: 'scanLine',
        label: 'Máy POS đang dùng',
        value: String(data.totalPosDevices),
        caption: 'Chỉ tính thiết bị ở trạng thái hoạt động',
        tone: 'neutral',
      },
    ]
  }, [data, navigate, sortedShips])

  return (
    <div className={styles.dashboardRoot}>
      <div className={styles.pageTop}>
        <div className={styles.pageTitleBlock}>
          <h1 className={styles.pageTitle}>Tình trạng tàu của tôi</h1>
          <p className={styles.pageSubtitle}>
            Ưu tiên kiểm tra tàu đang chờ, lịch bảo trì và vướng mắc tài nguyên theo từng tàu phụ trách
          </p>
        </div>
        <div className={styles.headerControls}>
          <Button type="button" tone="primary" autoWidth onClick={() => navigate('/ship/fleet')}>
            <span>Quản lý đội tàu</span>
            <Icon name="chevronRight" size={16} />
          </Button>
        </div>
      </div>

      <DashboardFreshnessBar
        meta={data?.meta ?? null}
        staleNotice={staleNotice}
        loading={loading}
        onReload={() => setReloadTick(t => t + 1)}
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
          <KpiTileStrip entries={kpiEntries} layout="row4" ariaLabel="Chỉ số tổng hợp tàu phụ trách" />

          {sortedShips.length > 0 && (() => {
            const totals = buildShipFleetResourceTotals(sortedShips)
            const cabinReadyPct = totals.totalCabins > 0 ? (totals.activeCabins / totals.totalCabins) * 100 : 0
            const posReadyPct = totals.operatingPosDenominator > 0
              ? (totals.activePos / totals.operatingPosDenominator) * 100
              : 0
            return (
              <div className={styles.pairGrid}>
                <section className={styles.card} aria-label="Biểu đồ tình trạng phòng đội tàu phụ trách">
                  <div className={styles.cardBody}>
                    <DonutChart
                      title="Tình trạng phòng trên các tàu phụ trách"
                      subtitle={`Tổng hợp toàn bộ ${sortedShips.length} tàu thuộc phạm vi quản lý trực tiếp`}
                      unit="Đơn vị: phòng"
                      centerValue={totals.totalCabins > 0 ? formatPercent(cabinReadyPct) : '—'}
                      centerLabel={`${totals.activeCabins}/${totals.totalCabins} phòng`}
                      ariaLabel="Biểu đồ tròn tỷ lệ phòng hoạt động và phòng ngừng khai thác"
                      summaryInsight={
                        totals.totalCabins > 0
                          ? `${formatPercent(cabinReadyPct)} phòng đang hoạt động (${totals.activeCabins}/${totals.totalCabins} phòng)${totals.inactiveCabins > 0 ? ` · ${totals.inactiveCabins} phòng đang tạm ngừng.` : '.'}`
                          : 'Chưa ghi nhận phòng trên các tàu phụ trách.'
                      }
                      slices={[
                        {
                          id: 'cabins-active',
                          label: 'Phòng hoạt động',
                          value: totals.activeCabins,
                          formattedValue: `${totals.activeCabins} phòng`,
                          tone: 'teal',
                        },
                        {
                          id: 'cabins-inactive',
                          label: 'Phòng tạm ngừng',
                          value: totals.inactiveCabins,
                          formattedValue: `${totals.inactiveCabins} phòng`,
                          tone: 'warn',
                        },
                      ]}
                    />
                  </div>
                </section>

                <section className={styles.card} aria-label="Biểu đồ tình trạng máy POS đội tàu phụ trách">
                  <div className={styles.cardBody}>
                    <DonutChart
                      title="Tình trạng máy POS đang khai thác"
                      subtitle="Biểu đồ chỉ tính thiết bị còn khai thác; máy đã thanh lý/loại được tách riêng bên dưới"
                      unit="Đơn vị: thiết bị"
                      centerValue={totals.operatingPosDenominator > 0 ? formatPercent(posReadyPct) : '—'}
                      centerLabel={`${totals.activePos}/${totals.operatingPosDenominator} máy`}
                      ariaLabel="Biểu đồ tròn tình trạng thiết bị POS đang khai thác"
                      summaryInsight={
                        totals.operatingPosDenominator > 0
                          ? `${formatPercent(posReadyPct)} máy POS khai thác đang hoạt động tốt (${totals.activePos}/${totals.operatingPosDenominator} máy)${totals.inactivePos > 0 ? ` · ${totals.inactivePos} máy tạm ngừng.` : '.'}`
                          : 'Chưa có thiết bị POS đang khai thác.'
                      }
                      slices={[
                        {
                          id: 'pos-active',
                          label: 'POS đang hoạt động',
                          value: totals.activePos,
                          formattedValue: `${totals.activePos} máy`,
                          tone: 'success',
                        },
                        {
                          id: 'pos-inactive',
                          label: 'POS tạm ngừng',
                          value: totals.inactivePos,
                          formattedValue: `${totals.inactivePos} máy`,
                          tone: 'warn',
                        },
                      ]}
                      footerNote={`Tách riêng ngoài biểu đồ: ${totals.retiredPos} máy POS đã loại bỏ (không tính vào mẫu số ${totals.operatingPosDenominator} máy đang khai thác).`}
                    />
                  </div>
                </section>
              </div>
            )
          })()}

          {sortedShips.length === 0 ? (
            <Empty title="Bạn chưa được phân công quản lý tàu nào">
              Liên hệ Quản lý vận hành để kiểm tra phạm vi phân công tàu.
            </Empty>
          ) : (
            <>
              <section className={styles.filterBar} aria-label="Tìm kiếm và lọc tàu phụ trách">
                <div className={styles.filterToolbarHeader}>
                  <div className={styles.presetRow} role="group" aria-label="Lọc nhanh tình trạng tàu">
                    <span className={styles.presetLabel}>Tình trạng:</span>
                    {([
                      { id: 'ALL', label: `Tất cả (${sortedShips.length})` },
                      { id: 'ATTENTION', label: 'Cần kiểm tra / bảo trì' },
                      { id: 'READY', label: 'Sẵn sàng khai thác' },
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
                  <div className={styles.filterFieldCompact} style={{ minWidth: 220, flex: '0 1 280px' }}>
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
              </section>

              {filteredShips.length === 0 ? (
                <Empty title="Không có tàu phù hợp bộ lọc hiện tại">
                  <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => { setShipSearch(''); setShipFilter('ALL'); setShipPage(0) }}>
                    Xem tất cả tàu
                  </Button>
                </Empty>
              ) : (() => {
                const totalShipPages = Math.max(1, Math.ceil(filteredShips.length / SHIP_PAGE_SIZE))
                const safeShipPage = Math.min(shipPage, totalShipPages - 1)
                const pagedShips = filteredShips.slice(safeShipPage * SHIP_PAGE_SIZE, (safeShipPage + 1) * SHIP_PAGE_SIZE)
                return (
                <>
                <div className={styles.pairGrid}>
                  {pagedShips.map(ship => {
                const totalCabins = ship.activeCabins + ship.inactiveCabins
                const totalAreas = ship.activeAreas + ship.inactiveAreas
                const posStats = computeShipOperatingPosStats(ship)
                return (
                  <section key={ship.shipId} className={styles.card} aria-label={`Tàu ${ship.name}`}>
                    <div className={styles.cardHeader}>
                      <div className={styles.cardTitleGroup}>
                        <h2 className={styles.cardTitle}>{ship.name}</h2>
                        <p className={styles.cardSubtitle}>
                          Mã tàu {ship.code} · {formatShipStatusLabel(ship.status)} · {ship.upcomingCruises} chuyến sắp tới/đang chạy
                        </p>
                      </div>
                      <Badge
                        label={ship.pendingInspections > 0 ? `${ship.pendingInspections} kiểm tra chờ` : 'Đủ kiểm tra'}
                        tone={ship.pendingInspections > 0 ? 'warning' : 'success'}
                      />
                    </div>

                    <div className={styles.cardBody}>
                      <div className={styles.heroMetricValue}>
                        <span>{ship.operatingCapacity}</span>
                        <span className={styles.heroMetricUnit}>khách sức chứa vận hành</span>
                      </div>

                      <ProgressRow
                        label="Phòng hoạt động / tổng phòng hiện hành"
                        valueText={`${ship.activeCabins} hoạt động · ${ship.inactiveCabins} ngừng`}
                        current={ship.activeCabins}
                        total={Math.max(totalCabins, 1)}
                        warn={ship.inactiveCabins > 0}
                      />

                      <ProgressRow
                        label="Khu vực hoạt động"
                        valueText={`${ship.activeAreas} hoạt động · ${ship.inactiveAreas} ngừng`}
                        current={ship.activeAreas}
                        total={Math.max(totalAreas, 1)}
                        warn={ship.inactiveAreas > 0}
                      />

                      <ProgressRow
                        label="Máy POS đang khai thác (không tính máy đã loại)"
                        valueText={`${posStats.activePos} đang dùng / ${posStats.operatingDenominator} khai thác (${posStats.inactivePos} ngừng · ${posStats.retiredPos} đã loại)`}
                        current={posStats.activePos}
                        total={Math.max(posStats.operatingDenominator, 1)}
                        warn={posStats.inactivePos > 0}
                      />

                      {ship.resourceBlockers.length > 0 && (
                        <Notice tone="warning" title="Vướng mắc tài nguyên cần rà soát">
                          <ul style={{ margin: 0, paddingLeft: 18 }}>
                            {ship.resourceBlockers.map((b, i) => (
                              <li key={i}>{formatShipResourceBlocker(b)}</li>
                            ))}
                          </ul>
                        </Notice>
                      )}

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                        <Button
                          type="button"
                          tone="secondary"
                          size="compact"
                          autoWidth
                          onClick={() => navigate(`/ship/fleet/${ship.shipId}`)}
                        >
                          <Icon name="ship" size={14} />
                          <span>Hồ sơ tàu</span>
                        </Button>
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
                          <span>Lịch bảo trì ({ship.scheduledMaintenanceCount})</span>
                        </Button>
                      </div>
                    </div>
                  </section>
                )
              })}
                </div>
                {filteredShips.length > SHIP_PAGE_SIZE && (
                  <section className={styles.card} aria-label="Phân trang danh sách tàu phụ trách">
                    <PaginationControls
                      page={safeShipPage}
                      size={SHIP_PAGE_SIZE}
                      totalElements={filteredShips.length}
                      loading={false}
                      onPageChange={setShipPage}
                    />
                  </section>
                )}
                </>
                )
              })()}
            </>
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
