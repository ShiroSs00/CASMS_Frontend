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
  formatCompactVnd,
  formatCruiseStatusLabel,
  formatSaleControlLabel,
  formatVnDateTime,
  formatVnShortDateTime,
  formatVnd,
} from './dashboard-format'
import { prioritizeCruiseManagerItems } from './dashboard-logic'
import {
  DashboardHeader,
  DashboardTabs,
  FactList,
  KpiTileStrip,
  PaginationControls,
  PriorityAlertStrip,
  ProgressRow,
  type KpiTileEntry,
} from './DashboardPrimitives'
import styles from './Dashboard.module.css'

type CmWorkTab = 'DRAFTS' | 'REVIEW_APPROVED' | 'ACTIVE_PAST'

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
  const [workTab, setWorkTab] = useState<CmWorkTab>('DRAFTS')
  const userPickedTabRef = useRef(false)
  const [tableSearch, setTableSearch] = useState('')
  const [onlyMissing, setOnlyMissing] = useState(false)
  const [onlyReturned, setOnlyReturned] = useState(false)
  const [tablePage, setTablePage] = useState(0)
  const [tablePageSize, setTablePageSize] = useState(8)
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
        if (!userPickedTabRef.current && res.draftCount === 0 && res.returnedCount === 0) {
          if (res.pendingApprovalCount > 0 || res.approvedCount > 0) setWorkTab('REVIEW_APPROVED')
          else if (res.cruises.length > 0) setWorkTab('ACTIVE_PAST')
        }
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

  const reviewAndApprovedList = useMemo(
    () => [
      ...buckets.submitted,
      ...buckets.activeAndPast.filter(c => c.status === 'APPROVED'),
    ],
    [buckets.activeAndPast, buckets.submitted],
  )

  const activeAndPastList = useMemo(
    () => buckets.activeAndPast.filter(c => c.status !== 'APPROVED'),
    [buckets.activeAndPast],
  )

  const activeTabSource = useMemo(() => {
    if (workTab === 'DRAFTS') return draftTasks
    if (workTab === 'REVIEW_APPROVED') return reviewAndApprovedList
    return activeAndPastList
  }, [activeAndPastList, draftTasks, reviewAndApprovedList, workTab])

  const filteredTabList = useMemo(() => {
    const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    const kw = fold(tableSearch.trim())
    return activeTabSource.filter(c => {
      if (workTab === 'DRAFTS' && onlyReturned && c.latestReviewDecision !== 'RETURNED') return false
      if (workTab === 'DRAFTS' && onlyMissing && !c.missingItinerary && !c.missingPricing && !c.missingTeams && c.blockerCount === 0) {
        return false
      }
      if (kw && !fold(c.code).includes(kw) && !fold(c.title).includes(kw) && !fold(c.shipCode).includes(kw)) return false
      return true
    })
  }, [activeTabSource, onlyMissing, onlyReturned, tableSearch, workTab])

  function selectWorkTab(tab: CmWorkTab, opts?: { returned?: boolean; missing?: boolean }) {
    userPickedTabRef.current = true
    setWorkTab(tab)
    setOnlyReturned(Boolean(opts?.returned))
    setOnlyMissing(Boolean(opts?.missing))
    setTablePage(0)
  }

  const kpiEntries: readonly KpiTileEntry[] = useMemo(() => {
    if (!data) return []
    return [
      {
        id: 'returned',
        icon: 'triangleAlert',
        label: 'Hồ sơ bị trả lại',
        value: String(data.returnedCount),
        caption: data.returnedCount > 0 ? 'Bấm để sửa theo lý do trả lại' : 'Không có hồ sơ bị trả lại',
        tone: data.returnedCount > 0 ? 'warning' : 'success',
        onClick: () => selectWorkTab('DRAFTS', { returned: true }),
      },
      {
        id: 'drafts',
        icon: 'clipboardList',
        label: 'Bản nháp đang soạn',
        value: String(data.draftCount),
        caption: 'Bổ sung hải trình, giá, đội trước khi gửi',
        tone: data.draftCount > 0 ? 'info' : 'neutral',
        onClick: () => selectWorkTab('DRAFTS'),
      },
      {
        id: 'pending',
        icon: 'clock',
        label: 'Chờ duyệt & Đã duyệt',
        value: `${data.pendingApprovalCount} / ${data.approvedCount}`,
        caption: `${data.openSaleCount} chuyến đã bật bán`,
        tone: 'info',
        onClick: () => selectWorkTab('REVIEW_APPROVED'),
      },
      {
        id: 'upcoming',
        icon: 'calendarRange',
        label: 'Đang chạy / Hoàn thành',
        value: `${data.inProgressCount} / ${data.completedCount}`,
        caption: `${data.upcomingDepartureCount} chuyến sắp khởi hành`,
        tone: 'neutral',
        onClick: () => selectWorkTab('ACTIVE_PAST'),
      },
    ]
  }, [data])

  function missingSummary(item: CruiseManagerItem): string {
    const missing: string[] = []
    if (item.missingItinerary) missing.push('hải trình')
    if (item.missingPricing) missing.push('giá phòng')
    if (item.missingTeams) missing.push('đội nhân sự')
    if (missing.length === 0) return 'Đã đủ 3 hạng mục kiểm tra nhanh.'
    return `Còn thiếu: ${missing.join(', ')}.`
  }

  const firstReturned = buckets.returnedDrafts[0] ?? null

  return (
    <div className={styles.dashboardRoot}>
      <DashboardHeader
        title="Kế hoạch chuyến của tôi"
        subtitle={
          data
            ? `${data.cruises.length} chuyến thuộc phạm vi phụ trách`
            : 'Theo dõi hồ sơ chuẩn bị chuyến được phân công'
        }
        meta={data?.meta ?? null}
        staleNotice={staleNotice}
        loading={loading}
        onReload={() => setReloadTick(t => t + 1)}
        primaryAction={
          <Button type="button" tone="primary" autoWidth onClick={() => navigate('/cm/cruises/new')}>
            <Icon name="plus" size={16} />
            <span>Tạo chuyến mới</span>
          </Button>
        }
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
          {firstReturned && (
            <PriorityAlertStrip
              tone="warning"
              title={`Hồ sơ bị trả lại cần chỉnh sửa: ${firstReturned.code} · ${firstReturned.title}`}
              description={
                firstReturned.latestReviewReason
                  ? `Lý do: ${firstReturned.latestReviewReason}${buckets.returnedDrafts.length > 1 ? ` · Còn ${buckets.returnedDrafts.length - 1} hồ sơ trả lại khác` : ''}`
                  : `Khởi hành ${formatVnShortDateTime(firstReturned.departureAt)} · Mở hồ sơ để xem nhật ký duyệt và chỉnh sửa.`
              }
              primaryLabel="Chỉnh sửa ngay"
              onPrimary={() => navigate(`/cm/cruises/${firstReturned.cruiseId}`)}
            />
          )}

          <KpiTileStrip entries={kpiEntries} layout="row4" ariaLabel="Chỉ số chuẩn bị chuyến" />

          {/* Single Unified Action Workbench (replaces 3 duplicate readiness blocks!) */}
          <section className={styles.card} aria-label="Hồ sơ chuyến theo giai đoạn xử lý">
            <div className={styles.cardHeader}>
              <div className={styles.cardTitleGroup}>
                <h2 className={styles.cardTitle}>Hồ sơ chuyến của tôi</h2>
                <p className={styles.cardSubtitle}>
                  Bấm trực tiếp vào nhãn hạng mục thiếu để mở đúng mục cần bổ sung trong hồ sơ chuyến
                </p>
              </div>
              <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/cm/cruises')}>
                <span>Tất cả chuyến</span>
                <Icon name="chevronRight" size={14} />
              </Button>
            </div>

            <DashboardTabs<CmWorkTab>
              flush
              ariaLabel="Nhóm công việc kế hoạch chuyến"
              activeId={workTab}
              onChange={next => selectWorkTab(next)}
              items={[
                { id: 'DRAFTS', label: 'Cần hoàn thiện', count: draftTasks.length },
                { id: 'REVIEW_APPROVED', label: 'Chờ duyệt & Đã duyệt', count: reviewAndApprovedList.length },
                { id: 'ACTIVE_PAST', label: 'Đang chạy & Hoàn thành', count: activeAndPastList.length },
              ]}
            />

            {(activeTabSource.length > 4 || workTab === 'DRAFTS' && draftTasks.length > 0) && (
              <div className={styles.filterInlineBar}>
                {activeTabSource.length > 4 && (
                  <div className={styles.filterField} style={{ maxWidth: 280 }}>
                    <label htmlFor="cm-table-q" className={styles.filterLabel}>Tìm mã chuyến hoặc hải trình</label>
                    <input
                      id="cm-table-q"
                      type="search"
                      className={styles.filterControlCompact}
                      placeholder="Mã chuyến, tên hải trình, tàu…"
                      value={tableSearch}
                      onChange={e => { setTableSearch(e.target.value); setTablePage(0) }}
                    />
                  </div>
                )}

                {workTab === 'DRAFTS' && (
                  <div className={styles.presetRow}>
                    <button
                      type="button"
                      className={`${styles.presetBtn} ${onlyReturned ? styles.presetBtnActive : ''}`.trim()}
                      aria-pressed={onlyReturned}
                      onClick={() => { setOnlyReturned(v => !v); setTablePage(0) }}
                    >
                      Chỉ bị trả lại ({buckets.returnedDrafts.length})
                    </button>
                    <button
                      type="button"
                      className={`${styles.presetBtn} ${onlyMissing ? styles.presetBtnActive : ''}`.trim()}
                      aria-pressed={onlyMissing}
                      onClick={() => { setOnlyMissing(v => !v); setTablePage(0) }}
                    >
                      Còn thiếu hạng mục
                    </button>
                  </div>
                )}

                {activeTabSource.length > 8 && (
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
                )}

                {(tableSearch || onlyMissing || onlyReturned) && (
                  <Button
                    type="button"
                    tone="secondary"
                    size="compact"
                    autoWidth
                    onClick={() => {
                      setTableSearch('')
                      setOnlyMissing(false)
                      setOnlyReturned(false)
                      setTablePage(0)
                    }}
                  >
                    Xóa lọc
                  </Button>
                )}
              </div>
            )}

            {filteredTabList.length === 0 ? (
              <div className={styles.cardBody}>
                <Empty title={activeTabSource.length === 0 ? 'Không có hồ sơ trong nhóm này' : 'Không tìm thấy hồ sơ khớp bộ lọc'}>
                  {activeTabSource.length === 0
                    ? workTab === 'DRAFTS'
                      ? 'Không có bản nháp cần bổ sung. Bạn có thể tạo chuyến mới hoặc theo dõi các hồ sơ đã gửi duyệt.'
                      : 'Các chuyến tương ứng sẽ xuất hiện tại đây theo tiến trình duyệt và vận hành.'
                    : 'Thử xóa bộ lọc để xem toàn bộ hồ sơ trong nhóm này.'}
                </Empty>
              </div>
            ) : (() => {
              const totalPages = Math.max(1, Math.ceil(filteredTabList.length / tablePageSize))
              const safePage = Math.min(tablePage, totalPages - 1)
              const pagedItems = filteredTabList.slice(safePage * tablePageSize, (safePage + 1) * tablePageSize)

              if (workTab === 'DRAFTS') {
                return (
                  <>
                    <DataTable
                      label="Danh sách hồ sơ cần hoàn thiện trước khi gửi duyệt"
                      numericColumns={[3]}
                      compact
                      stickyLastColumn
                      headers={['Chuyến & trạng thái', 'Khởi hành', '3 hạng mục bắt buộc', 'Kinh tế dự toán (DT / CP)', 'Thao tác']}
                    >
                      {pagedItems.map(item => {
                        const isReturned = item.status === 'DRAFT' && item.latestReviewDecision === 'RETURNED'
                        const checks = [
                          { key: 'itinerary', label: 'Hải trình', missing: item.missingItinerary, section: 'itinerary' },
                          { key: 'pricing', label: 'Giá phòng', missing: item.missingPricing, section: 'pricing-economics' },
                          { key: 'teams', label: 'Đội nhân sự', missing: item.missingTeams, section: 'resources' },
                        ] as const
                        const estCostExceedsRev =
                          item.estimatedRoomRevenueVnd !== null
                          && item.estimatedCostVnd > item.estimatedRoomRevenueVnd
                        return (
                          <tr key={item.cruiseId}>
                            <td>
                              <div className={styles.tableCellStack}>
                                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                                  <button type="button" className={styles.inlineLinkBtn} onClick={() => navigate(`/cm/cruises/${item.cruiseId}`)}>
                                    <span>{item.code}</span>
                                    <Icon name="chevronRight" size={14} />
                                  </button>
                                  <Badge
                                    label={isReturned ? 'Bị trả lại' : 'Bản nháp'}
                                    tone={isReturned ? 'warning' : 'neutral'}
                                  />
                                  {item.blockerCount > 0 && (
                                    <span className={styles.tableCellSub}>{item.blockerCount} vướng mắc</span>
                                  )}
                                </div>
                                <span className={styles.tableCellSub}>{item.title} · Tàu {item.shipCode}</span>
                                {isReturned && item.latestReviewReason && (
                                  <span className={styles.tableCellSub} style={{ color: 'var(--warn)' }}>
                                    Trả lại: {item.latestReviewReason}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td>{formatVnShortDateTime(item.departureAt)}</td>
                            <td>
                              <div className={styles.readinessInlinePills}>
                                {checks.map(chk =>
                                  chk.missing ? (
                                    <button
                                      key={chk.key}
                                      type="button"
                                      className={`${styles.readinessActionChip} ${styles.readinessActionChipMissing}`}
                                      title={`Mở hồ sơ để bổ sung ${chk.label.toLowerCase()}`}
                                      onClick={() => navigate(`/cm/cruises/${item.cruiseId}?section=${chk.section}`)}
                                    >
                                      <Icon name="triangleAlert" size={12} />
                                      <span>Thiếu {chk.label.toLowerCase()}</span>
                                    </button>
                                  ) : (
                                    <span
                                      key={chk.key}
                                      className={`${styles.readinessActionChip} ${styles.readinessActionChipOk}`}
                                    >
                                      <Icon name="circleCheck" size={12} />
                                      <span>{chk.label}</span>
                                    </span>
                                  ),
                                )}
                              </div>
                            </td>
                            <td className={styles.numericCell}>
                              <div className={styles.tableCellStack} style={{ alignItems: 'flex-end' }}>
                                <span>
                                  DT: <strong>{item.estimatedRoomRevenueVnd !== null ? formatCompactVnd(item.estimatedRoomRevenueVnd) : 'Chưa lập giá'}</strong>
                                </span>
                                <span className={styles.tableCellSub}>
                                  CP: {formatCompactVnd(item.estimatedCostVnd)}
                                </span>
                                {estCostExceedsRev && (
                                  <Badge label="CP vượt DT dự kiến" tone="warning" />
                                )}
                              </div>
                            </td>
                            <td>
                              <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setSelectedCruise(item)}>
                                <Icon name="eye" size={14} />
                                <span>Chi tiết</span>
                              </Button>
                            </td>
                          </tr>
                        )
                      })}
                    </DataTable>
                    {filteredTabList.length > tablePageSize && (
                      <PaginationControls
                        page={safePage}
                        size={tablePageSize}
                        totalElements={filteredTabList.length}
                        loading={false}
                        onPageChange={setTablePage}
                      />
                    )}
                  </>
                )
              }

              return (
                <>
                  <DataTable
                    label="Danh sách chuyến đã gửi duyệt và đang khai thác"
                    numericColumns={[5]}
                    compact
                    stickyLastColumn
                    headers={['Chuyến & tàu', 'Trạng thái', 'Khởi hành', 'Mở bán', 'Lấp đầy khách', 'Doanh thu xác nhận', 'Thao tác']}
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
                          <Badge label={formatCruiseStatusLabel(item.status)} tone={cruiseStatusTone(item.status)} />
                        </td>
                        <td>{formatVnShortDateTime(item.departureAt)}</td>
                        <td>{formatSaleControlLabel(item.saleControl)}</td>
                        <td>
                          <div style={{ minWidth: 124 }}>
                            <ProgressRow
                              label="Khách"
                              valueText={`${item.confirmedPassengers}/${item.maxPassengers}`}
                              current={item.confirmedPassengers}
                              total={Math.max(item.maxPassengers, 1)}
                            />
                          </div>
                        </td>
                        <td className={styles.numericCell}>{formatVnd(item.confirmedRoomRevenueVnd)}</td>
                        <td>
                          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setSelectedCruise(item)}>
                            <Icon name="eye" size={14} />
                            <span>Chi tiết</span>
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </DataTable>
                  {filteredTabList.length > tablePageSize && (
                    <PaginationControls
                      page={safePage}
                      size={tablePageSize}
                      totalElements={filteredTabList.length}
                      loading={false}
                      onPageChange={setTablePage}
                    />
                  )}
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
