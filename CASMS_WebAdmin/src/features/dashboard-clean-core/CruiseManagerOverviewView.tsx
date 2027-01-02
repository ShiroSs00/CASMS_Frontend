import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { Badge, Button, DataTable, Empty, Icon, Loading, Modal, Notice } from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  getCruiseManagerDashboard,
  type CruiseManagerDashboardView,
  type CruiseManagerItem,
} from './dashboard-api'
import {
  cruiseStatusTone,
  formatCruiseStatusLabel,
  formatPercent,
  formatSaleControlLabel,
  formatVnDateTime,
  formatVnShortDateTime,
  formatVnd,
} from './dashboard-format'
import { buildCruiseOccupancyMetrics, prioritizeCruiseManagerItems } from './dashboard-logic'
import {
  ActionRow,
  DashboardFreshnessBar,
  FactList,
  KpiTileStrip,
  PaginationControls,
  type KpiTileEntry,
} from './DashboardPrimitives'
import { HorizontalBarChart, ReadinessStepsChart } from './DashboardCharts'
import styles from './Dashboard.module.css'

type CmSnap = {
  reqKey: string
  data: CruiseManagerDashboardView | null
  error: string | null
  staleNotice: string | null
}

export function CruiseManagerOverviewView({ actorId }: { actorId: string }) {
  const navigate = useNavigate()
  const [reloadTick, setReloadTick] = useState(0)
  const [snap, setSnap] = useState<CmSnap | null>(null)
  const [selectedCruise, setSelectedCruise] = useState<CruiseManagerItem | null>(null)
  const [tableSearch, setTableSearch] = useState('')
  const [tableStatus, setTableStatus] = useState('')
  const [onlyMissing, setOnlyMissing] = useState(false)
  const [tablePage, setTablePage] = useState(0)
  const [tablePageSize, setTablePageSize] = useState(8)
  const [draftsExpanded, setDraftsExpanded] = useState(false)
  const [trackingExpanded, setTrackingExpanded] = useState(false)
  const reqSeqRef = useRef(0)

  const reqKey = `${actorId}|${reloadTick}`
  const loading = snap?.reqKey !== reqKey
  const data = snap?.reqKey === reqKey ? snap.data : null
  const error = snap?.reqKey === reqKey ? snap.error : null
  const staleNotice = snap?.reqKey === reqKey ? snap.staleNotice : null

  useEffect(() => {
    const controller = new AbortController()
    const seq = ++reqSeqRef.current

    getCruiseManagerDashboard({ signal: controller.signal })
      .then(res => {
        if (controller.signal.aborted || seq !== reqSeqRef.current) return
        setSnap({ reqKey, data: res, error: null, staleNotice: null })
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== reqSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        const msg = err instanceof CleanCoreApiError ? err.message : 'Không thể tải tổng quan kế hoạch chuyến.'
        setSnap({ reqKey, data: null, error: msg, staleNotice: null })
        setSelectedCruise(null)
      })

    return () => controller.abort()
  }, [reqKey])

  const cruises = useMemo(() => data?.cruises ?? [], [data])
  const buckets = useMemo(() => prioritizeCruiseManagerItems(cruises), [cruises])
  const draftTasks = useMemo(
    () => [...buckets.returnedDrafts, ...buckets.incompleteDrafts],
    [buckets.incompleteDrafts, buckets.returnedDrafts],
  )
  const trackingList = useMemo(
    () => [...buckets.submitted, ...buckets.activeAndPast],
    [buckets.activeAndPast, buckets.submitted],
  )
  const preDepartureList = useMemo(
    () => cruises.filter(c => c.status === 'DRAFT' || c.status === 'PENDING_APPROVAL' || c.status === 'APPROVED'),
    [cruises],
  )
  const filteredPreDepartureList = useMemo(() => {
    const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    const kw = fold(tableSearch.trim())
    return preDepartureList.filter(c => {
      if (tableStatus === 'RETURNED' && !(c.status === 'DRAFT' && c.latestReviewDecision === 'RETURNED')) return false
      if (tableStatus && tableStatus !== 'RETURNED' && c.status !== tableStatus) return false
      if (onlyMissing && !c.missingItinerary && !c.missingPricing && !c.missingTeams && c.blockerCount === 0) return false
      if (kw && !fold(c.code).includes(kw) && !fold(c.title).includes(kw) && !fold(c.shipCode).includes(kw)) return false
      return true
    })
  }, [onlyMissing, preDepartureList, tableSearch, tableStatus])

  const jumpToPreDepartureFilter = (statusVal: string) => {
    setTableStatus(statusVal)
    setTablePage(0)
    document.getElementById('cm-predeparture-table')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const kpiEntries: readonly KpiTileEntry[] = useMemo(() => {
    if (!data) return []
    return [
      {
        id: 'returned',
        icon: 'triangleAlert',
        label: 'Hồ sơ bị trả lại',
        value: String(data.returnedCount),
        caption: data.returnedCount > 0 ? 'Bấm để lọc các hồ sơ cần sửa theo lý do trả lại' : 'Không có hồ sơ bị trả lại',
        tone: data.returnedCount > 0 ? 'warning' : 'success',
        onClick: () => jumpToPreDepartureFilter('RETURNED'),
      },
      {
        id: 'drafts',
        icon: 'clipboardList',
        label: 'Bản nháp đang soạn',
        value: String(data.draftCount),
        caption: 'Bấm để lọc bản nháp đang bổ sung trước khi gửi',
        tone: data.draftCount > 0 ? 'info' : 'neutral',
        onClick: () => jumpToPreDepartureFilter('DRAFT'),
      },
      {
        id: 'pending',
        icon: 'clock',
        label: 'Đã gửi chờ duyệt',
        value: String(data.pendingApprovalCount),
        caption: `${data.approvedCount} đã duyệt · ${data.openSaleCount} đã bật bán`,
        tone: 'info',
        onClick: () => jumpToPreDepartureFilter('PENDING_APPROVAL'),
      },
      {
        id: 'upcoming',
        icon: 'calendarRange',
        label: 'Sắp khởi hành / Đang chạy',
        value: `${data.upcomingDepartureCount} / ${data.inProgressCount}`,
        caption: `${data.completedCount} chuyến đã hoàn thành`,
        tone: 'neutral',
      },
    ]
  }, [data])

  function missingSummary(item: CruiseManagerItem): string {
    const missing: string[] = []
    if (item.missingItinerary) missing.push('hải trình')
    if (item.missingPricing) missing.push('giá phòng')
    if (item.missingTeams) missing.push('đội nhân sự')
    if (missing.length === 0) return 'Chưa ghi nhận cờ thiếu hạng mục bắt buộc trong tổng quan.'
    return `Còn thiếu: ${missing.join(', ')}.`
  }

  return (
    <div className={styles.dashboardRoot}>
      <div className={styles.pageTop}>
        <div className={styles.pageTitleBlock}>
          <h1 className={styles.pageTitle}>Kế hoạch chuyến của tôi</h1>
          <p className={styles.pageSubtitle}>
            {data ? `${data.cruises.length} chuyến thuộc phạm vi phụ trách` : 'Theo dõi hồ sơ chuẩn bị chuyến được phân công'}
          </p>
        </div>

        <div className={styles.headerControls}>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/cm/templates')}>
            Khung chuyến
          </Button>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/cm/route-legs')}>
            Tra cứu chặng
          </Button>
          <Button type="button" tone="primary" autoWidth onClick={() => navigate('/cm/cruises/new')}>
            <Icon name="plus" size={16} />
            <span>Tạo chuyến mới</span>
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
        <Notice tone="error" title="Chưa thể tải tổng quan kế hoạch chuyến">
          <p style={{ margin: '0 0 10px' }}>{error}</p>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
            Thử lại
          </Button>
        </Notice>
      )}

      {loading && !data ? (
        <Loading label="Đang tải hồ sơ chuẩn bị chuyến…" />
      ) : data && (
        <>
          <KpiTileStrip entries={kpiEntries} layout="row4" ariaLabel="Chỉ số chuẩn bị chuyến" />

          <div className={styles.pairGrid}>
            <section className={styles.card} aria-label="Biểu đồ trạng thái chuẩn bị hồ sơ trước chuyến">
              <div className={styles.cardBody}>
                <ReadinessStepsChart
                  items={preDepartureList.map(item => ({
                    cruiseId: item.cruiseId,
                    code: item.code,
                    title: item.title,
                    shipCode: item.shipCode,
                    missingItinerary: item.missingItinerary,
                    missingPricing: item.missingPricing,
                    missingTeams: item.missingTeams,
                    blockerCount: item.blockerCount,
                    isReturned: item.status === 'DRAFT' && item.latestReviewDecision === 'RETURNED',
                  }))}
                  onSelectCruiseId={id => {
                    const found = cruises.find(c => c.cruiseId === id)
                    if (found) setSelectedCruise(found)
                  }}
                />
              </div>
            </section>

            <section className={styles.card} aria-label="Biểu đồ tỷ lệ lấp đầy khách theo chuyến">
              <div className={styles.cardBody}>
                {(() => {
                  const occList = buildCruiseOccupancyMetrics(cruises)
                  const topOcc = [...occList]
                    .filter(m => m.occupancyPercent !== null)
                    .sort((a, b) => (b.occupancyPercent ?? 0) - (a.occupancyPercent ?? 0))[0]
                  return (
                    <HorizontalBarChart
                      title="Tỷ lệ lấp đầy khách theo chuyến"
                      subtitle="Thanh đầy 100% tương ứng giới hạn hành khách tối đa của từng chuyến"
                      unit="Đơn vị: hành khách"
                      ariaLabel="Biểu đồ thanh ngang tỷ lệ lấp đầy hành khách theo chuyến"
                      initialLimit={6}
                      scaleLabels={['0%', '50%', '100% sức chứa']}
                      summaryInsight={
                        topOcc && topOcc.occupancyPercent !== null
                          ? `Lấp đầy cao nhất: ${topOcc.code} đạt ${formatPercent(topOcc.occupancyPercent)} (${topOcc.confirmedPassengers}/${topOcc.maxPassengers} khách) · Bấm từng chuyến để xem chi tiết.`
                          : 'Chưa có chuyến nào ghi nhận khách xác nhận trong phạm vi phụ trách.'
                      }
                      items={occList.map(m => ({
                        id: m.cruiseId,
                        label: m.code,
                        sublabel: `${m.title} · Tàu ${m.shipCode}`,
                        badgeText: formatCruiseStatusLabel(m.status),
                        value: m.confirmedPassengers,
                        maxValue: Math.max(m.maxPassengers, 1),
                        formattedValue: m.occupancyPercent !== null
                          ? `${m.confirmedPassengers}/${m.maxPassengers} khách (${formatPercent(m.occupancyPercent)})`
                          : `${m.confirmedPassengers} / —`,
                        tone: m.occupancyPercent !== null && m.occupancyPercent >= 80
                          ? 'success'
                          : m.confirmedPassengers > 0
                            ? 'teal'
                            : 'muted',
                        detail: `${formatCruiseStatusLabel(m.status)} · đã xác nhận ${m.confirmedPassengers}/${m.maxPassengers} khách`,
                      }))}
                      onSelectItem={item => {
                        const found = cruises.find(c => c.cruiseId === item.id)
                        if (found) setSelectedCruise(found)
                      }}
                    />
                  )
                })()}
              </div>
            </section>
          </div>

          <div className={styles.pairGrid}>
            <section className={styles.card} aria-label="Hồ sơ cần hoàn thiện">
              <div className={styles.cardHeader}>
                <div className={styles.cardTitleGroup}>
                  <h2 className={styles.cardTitle}>Cần hoàn thiện trước khi gửi</h2>
                  <p className={styles.cardSubtitle}>Ưu tiên hồ sơ bị trả lại, tiếp theo là bản nháp thiếu hạng mục</p>
                </div>
                {buckets.returnedDrafts.length > 0 && (
                  <Badge label={`${buckets.returnedDrafts.length} hồ sơ trả lại`} tone="warning" />
                )}
              </div>

              {draftTasks.length === 0 ? (
                <div className={styles.cardBody}>
                  <Empty title="Không có bản nháp cần bổ sung">
                    Bạn có thể tạo chuyến mới hoặc theo dõi các hồ sơ đã gửi duyệt bên cạnh.
                  </Empty>
                </div>
              ) : (
                <>
                  <div className={styles.rowList}>
                    {(draftsExpanded ? draftTasks : draftTasks.slice(0, 6)).map(item => {
                      const isReturned = item.latestReviewDecision === 'RETURNED'
                      return (
                        <ActionRow
                          key={item.cruiseId}
                          eyebrow={`${item.code} · Tàu ${item.shipCode} · Đi ${formatVnShortDateTime(item.departureAt)}`}
                          eyebrowTone={isReturned ? 'warning' : 'info'}
                          title={isReturned ? `Chỉnh sửa hồ sơ bị trả lại · ${item.title}` : `Hoàn thiện bản nháp · ${item.title}`}
                          subtitle={
                            isReturned && item.latestReviewReason
                              ? `Lý do trả lại: ${item.latestReviewReason}`
                              : missingSummary(item)
                          }
                          badgeLabel={isReturned ? 'Bị trả lại' : item.blockerCount > 0 ? `${item.blockerCount} mục thiếu` : 'Bản nháp'}
                          badgeTone={isReturned ? 'warning' : item.blockerCount > 0 ? 'info' : 'neutral'}
                          highlight={isReturned}
                          onClick={() => setSelectedCruise(item)}
                        />
                      )
                    })}
                  </div>
                  {draftTasks.length > 6 && (
                    <div className={styles.listExpandFooter}>
                      <span className={styles.cardSubtitle}>
                        Đang hiện {draftsExpanded ? draftTasks.length : 6} / {draftTasks.length} hồ sơ
                      </span>
                      <button
                        type="button"
                        className={styles.chartToggleBtn}
                        onClick={() => setDraftsExpanded(v => !v)}
                      >
                        {draftsExpanded ? 'Thu gọn' : `Xem thêm ${draftTasks.length - 6} hồ sơ`}
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>

            <section className={styles.card} aria-label="Theo dõi hồ sơ sau khi gửi">
              <div className={styles.cardHeader}>
                <div className={styles.cardTitleGroup}>
                  <h2 className={styles.cardTitle}>Theo dõi sau khi gửi</h2>
                  <p className={styles.cardSubtitle}>Hồ sơ chờ phê duyệt, đã duyệt và đang vận hành</p>
                </div>
              </div>

              {trackingList.length === 0 ? (
                <div className={styles.cardBody}>
                  <Empty title="Chưa có hồ sơ đã gửi duyệt">
                    Các chuyến sau khi gửi duyệt sẽ xuất hiện tại đây.
                  </Empty>
                </div>
              ) : (
                <>
                  <div className={styles.rowList}>
                    {(trackingExpanded ? trackingList : trackingList.slice(0, 6)).map(item => (
                      <ActionRow
                        key={item.cruiseId}
                        eyebrow={`${item.code} · Tàu ${item.shipCode}`}
                        title={item.title}
                        subtitle={`Đi ${formatVnShortDateTime(item.departureAt)} · ${item.confirmedPassengers} / ${item.maxPassengers} khách xác nhận · ${formatSaleControlLabel(item.saleControl)}`}
                        badgeLabel={formatCruiseStatusLabel(item.status)}
                        badgeTone={cruiseStatusTone(item.status)}
                        onClick={() => setSelectedCruise(item)}
                      />
                    ))}
                  </div>
                  {trackingList.length > 6 && (
                    <div className={styles.listExpandFooter}>
                      <span className={styles.cardSubtitle}>
                        Đang hiện {trackingExpanded ? trackingList.length : 6} / {trackingList.length} hồ sơ
                      </span>
                      <button
                        type="button"
                        className={styles.chartToggleBtn}
                        onClick={() => setTrackingExpanded(v => !v)}
                      >
                        {trackingExpanded ? 'Thu gọn' : `Xem thêm ${trackingList.length - 6} hồ sơ`}
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>
          </div>

          <section id="cm-predeparture-table" className={styles.card} aria-label="Bảng hồ sơ trước chuyến">
            <div className={styles.cardHeader}>
              <div className={styles.cardTitleGroup}>
                <h2 className={styles.cardTitle}>Hồ sơ trước chuyến theo phân công</h2>
                <p className={styles.cardSubtitle}>Cờ thiếu chỉ cho biết còn hạng mục cần bổ sung; mở hồ sơ chuyến để xem chi tiết từng phần</p>
              </div>
              <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/cm/cruises')}>
                Tất cả chuyến của tôi
              </Button>
            </div>

            {preDepartureList.length > 0 && (
              <div className={styles.filterInlineBar}>
                <div className={styles.filterField} style={{ maxWidth: 280 }}>
                  <label htmlFor="cm-table-q" className={styles.filterLabel}>Tìm mã chuyến hoặc hải trình</label>
                  <input
                    id="cm-table-q"
                    type="search"
                    className={styles.filterControlCompact}
                    placeholder="Mã chuyến, tên hải trình, mã tàu…"
                    value={tableSearch}
                    onChange={e => { setTableSearch(e.target.value); setTablePage(0) }}
                  />
                </div>
                <div className={styles.filterFieldCompact} style={{ maxWidth: 210 }}>
                  <label htmlFor="cm-table-status" className={styles.filterLabel}>Trạng thái hồ sơ</label>
                  <select
                    id="cm-table-status"
                    className={styles.filterControlCompact}
                    value={tableStatus}
                    onChange={e => { setTableStatus(e.target.value); setTablePage(0) }}
                  >
                    <option value="">Tất cả trước chuyến</option>
                    <option value="RETURNED">Bị trả lại</option>
                    <option value="DRAFT">Bản nháp</option>
                    <option value="PENDING_APPROVAL">Chờ phê duyệt</option>
                    <option value="APPROVED">Đã phê duyệt</option>
                  </select>
                </div>
                <div className={styles.filterFieldCompact} style={{ flex: '0 0 148px' }}>
                  <label htmlFor="cm-table-size" className={styles.filterLabel}>Hiển thị</label>
                  <select
                    id="cm-table-size"
                    className={styles.filterControlCompact}
                    value={tablePageSize}
                    onChange={e => { setTablePageSize(Number(e.target.value)); setTablePage(0) }}
                  >
                    {[8, 15, 30].map(n => <option key={n} value={n}>{n} dòng/trang</option>)}
                  </select>
                </div>
                <button
                  type="button"
                  className={`${styles.presetBtn} ${onlyMissing ? styles.presetBtnActive : ''}`.trim()}
                  aria-pressed={onlyMissing}
                  onClick={() => { setOnlyMissing(v => !v); setTablePage(0) }}
                >
                  Chỉ hồ sơ thiếu hạng mục
                </button>
                {(tableSearch || tableStatus || onlyMissing) && (
                  <Button
                    type="button"
                    tone="secondary"
                    size="compact"
                    autoWidth
                    onClick={() => {
                      setTableSearch('')
                      setTableStatus('')
                      setOnlyMissing(false)
                      setTablePage(0)
                    }}
                  >
                    Xóa lọc
                  </Button>
                )}
              </div>
            )}

            {filteredPreDepartureList.length === 0 ? (
              <div className={styles.cardBody}>
                <Empty title={preDepartureList.length === 0 ? 'Không có hồ sơ trước chuyến' : 'Không tìm thấy hồ sơ khớp bộ lọc'}>
                  {preDepartureList.length === 0
                    ? 'Tạo chuyến mới từ khung chuyến để bắt đầu lập kế hoạch.'
                    : 'Thử xóa bộ lọc để xem toàn bộ hồ sơ trước chuyến được phân công.'}
                </Empty>
              </div>
            ) : (() => {
              const totalPages = Math.max(1, Math.ceil(filteredPreDepartureList.length / tablePageSize))
              const safePage = Math.min(tablePage, totalPages - 1)
              const pagedItems = filteredPreDepartureList.slice(safePage * tablePageSize, (safePage + 1) * tablePageSize)
              return (
              <>
              <DataTable
                label="Danh sách hồ sơ trước chuyến"
                numericColumns={[6]}
                compact
                stickyLastColumn
                headers={['Chuyến & tàu', 'Trạng thái', 'Khởi hành', 'Hải trình', 'Giá phòng', 'Đội nhân sự', 'Dự toán chi phí', 'Thao tác']}
              >
                {pagedItems.map(item => (
                  <tr key={item.cruiseId}>
                    <td>
                      <div className={styles.tableCellStack}>
                        <button type="button" className={styles.inlineLinkBtn} onClick={() => navigate(`/cm/cruises/${item.cruiseId}`)}>
                          <span>{item.code}</span>
                          <Icon name="chevronRight" size={14} />
                        </button>
                        <span className={styles.tableCellSub}>{item.title} · Tàu {item.shipCode}</span>
                      </div>
                    </td>
                    <td>
                      <Badge
                        label={item.status === 'DRAFT' && item.latestReviewDecision === 'RETURNED' ? 'Bị trả lại' : formatCruiseStatusLabel(item.status)}
                        tone={item.status === 'DRAFT' && item.latestReviewDecision === 'RETURNED' ? 'warning' : cruiseStatusTone(item.status)}
                      />
                    </td>
                    <td>{formatVnShortDateTime(item.departureAt)}</td>
                    <td>
                      <Badge label={item.missingItinerary ? 'Còn thiếu' : 'Đã có'} tone={item.missingItinerary ? 'warning' : 'success'} />
                    </td>
                    <td>
                      <Badge label={item.missingPricing ? 'Còn thiếu' : 'Đã có'} tone={item.missingPricing ? 'warning' : 'success'} />
                    </td>
                    <td>
                      <Badge label={item.missingTeams ? 'Còn thiếu' : 'Đã có'} tone={item.missingTeams ? 'warning' : 'success'} />
                    </td>
                    <td className={styles.numericCell}>{formatVnd(item.estimatedCostVnd)}</td>
                    <td>
                      <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setSelectedCruise(item)}>
                        <Icon name="eye" size={14} />
                        <span>Chi tiết</span>
                      </Button>
                    </td>
                  </tr>
                ))}
              </DataTable>
              <PaginationControls
                page={safePage}
                size={tablePageSize}
                totalElements={filteredPreDepartureList.length}
                loading={false}
                onPageChange={setTablePage}
              />
              </>
              )
            })()}
          </section>
        </>
      )}

      {selectedCruise && (
        <Modal
          variant="drawer"
          protectChanges={false}
          title={`${selectedCruise.code} · ${selectedCruise.title}`}
          description={`Tàu ${selectedCruise.shipCode} · ${formatCruiseStatusLabel(selectedCruise.status)}`}
          onClose={() => setSelectedCruise(null)}
          footer={
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10, width: '100%' }}>
              <Button type="button" tone="secondary" autoWidth onClick={() => setSelectedCruise(null)}>
                Đóng
              </Button>
              <Button type="button" tone="primary" autoWidth onClick={() => navigate(`/cm/cruises/${selectedCruise.cruiseId}`)}>
                Mở hồ sơ chuyến
              </Button>
            </div>
          }
        >
          <div className={styles.drawerBody}>
            {selectedCruise.status === 'DRAFT' && selectedCruise.latestReviewDecision === 'RETURNED' && (
              <Notice tone="warning" title="Hồ sơ bị trả lại">
                {selectedCruise.latestReviewReason ?? 'Quản lý vận hành đã trả lại hồ sơ để chỉnh sửa; mở chi tiết chuyến để xem nhật ký duyệt.'}
              </Notice>
            )}
            {selectedCruise.status === 'DRAFT' && (selectedCruise.missingItinerary || selectedCruise.missingPricing || selectedCruise.missingTeams) && (
              <Notice tone="info" title="Hạng mục cần bổ sung trước khi gửi duyệt">
                <p style={{ margin: '0 0 8px' }}>{missingSummary(selectedCruise)}</p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {selectedCruise.missingItinerary && (
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate(`/cm/cruises/${selectedCruise.cruiseId}?section=itinerary`)}>
                      Bổ sung hải trình
                    </Button>
                  )}
                  {selectedCruise.missingPricing && (
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate(`/cm/cruises/${selectedCruise.cruiseId}?section=pricing-economics`)}>
                      Bổ sung giá phòng
                    </Button>
                  )}
                  {selectedCruise.missingTeams && (
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate(`/cm/cruises/${selectedCruise.cruiseId}?section=resources`)}>
                      Bổ sung đội nhân sự
                    </Button>
                  )}
                </div>
              </Notice>
            )}
            <FactList
              items={[
                { term: 'Khởi hành (giờ VN)', value: formatVnDateTime(selectedCruise.departureAt) },
                { term: 'Trở về (giờ VN)', value: formatVnDateTime(selectedCruise.returnAt) },
                { term: 'Lịch mở bán dự kiến', value: selectedCruise.saleOpenAt ? formatVnDateTime(selectedCruise.saleOpenAt) : 'Chưa thiết lập' },
                { term: 'Hạn đóng bán dự kiến', value: selectedCruise.saleCloseAt ? formatVnDateTime(selectedCruise.saleCloseAt) : 'Chưa thiết lập' },
                { term: 'Điều khiển bán', value: formatSaleControlLabel(selectedCruise.saleControl) },
                { term: 'Khách đã xác nhận / giới hạn', value: `${selectedCruise.confirmedPassengers} / ${selectedCruise.maxPassengers}` },
                { term: 'Chi phí dự toán', value: formatVnd(selectedCruise.estimatedCostVnd) },
                { term: 'Doanh thu phòng dự kiến', value: formatVnd(selectedCruise.estimatedRoomRevenueVnd) },
                ...(selectedCruise.status !== 'DRAFT' || selectedCruise.confirmedPassengers > 0
                  ? [
                      { term: 'Doanh thu phòng đã xác nhận', value: formatVnd(selectedCruise.confirmedRoomRevenueVnd) },
                      { term: 'Hoa hồng đã xác nhận', value: formatVnd(selectedCruise.confirmedCommissionVnd) },
                    ]
                  : []),
              ]}
            />
          </div>
        </Modal>
      )}
    </div>
  )
}
