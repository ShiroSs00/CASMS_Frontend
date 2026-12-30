import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { Badge, Button, DataTable, Icon, Loading, Notice } from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import type {
  DashboardCruiseOfferingPort,
  DashboardPorts,
  DashboardTimelinePort,
} from './dashboard-ports'
import {
  listCruiseSummaries,
  listCruiseUsageMetrics,
  type CruiseSummaryItem,
  type CruiseSummaryPage,
  type OfferingUsageMetric,
} from './dashboard-api'
import {
  cruiseStatusTone,
  formatCruiseStatusLabel,
  formatPercent,
  formatSaleStateLabel,
  formatVnShortDateTime,
} from './dashboard-format'
import { isActiveActivityImpactWarning, partitionAsmCruises } from './dashboard-logic'
import {
  ActionRow,
  PaginationControls,
  ProgressRow,
  DashboardFilterFields,
} from './DashboardPrimitives'
import { GroupedHorizontalBarChart } from './DashboardCharts'
import styles from './Dashboard.module.css'

const PAGE_SIZE = 10

type AsmListSnap = {
  reqKey: string
  data: CruiseSummaryPage | null
  error: string | null
}

type AsmDetailSnap = {
  key: string
  cruiseId: string
  timeline: DashboardTimelinePort | null
  offerings: readonly DashboardCruiseOfferingPort[]
  usageFailed?: boolean
  usageMetrics: readonly OfferingUsageMetric[]
  error: string | null
}

export function ActivityServiceOverviewView({ actorId, ports }: { actorId: string; ports: DashboardPorts }) {
  const navigate = useNavigate()

  const [q, setQ] = useState('')
  const [debouncedQ, setDebouncedQ] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [saleStateFilter, setSaleStateFilter] = useState('')
  const [sortBy, setSortBy] = useState<'ACTIONABLE' | 'DEPARTURE_ASC' | 'DEPARTURE_DESC'>('ACTIONABLE')
  const [pageNum, setPageNum] = useState(0)
  const [reloadTick, setReloadTick] = useState(0)

  const [listSnap, setListSnap] = useState<AsmListSnap | null>(null)
  const [selectedCruiseId, setSelectedCruiseId] = useState<string | null>(null)
  const [detailReloadTick, setDetailReloadTick] = useState(0)
  const [detailSnap, setDetailSnap] = useState<AsmDetailSnap | null>(null)

  const listSeqRef = useRef(0)
  const detailSeqRef = useRef(0)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQ(q)
      setPageNum(0)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [q])

  const reqKey = `${actorId}|${debouncedQ.trim()}|${statusFilter}|${saleStateFilter}|${sortBy}|${pageNum}|${reloadTick}`
  const loading = listSnap?.reqKey !== reqKey
  const summaryPage = listSnap?.reqKey === reqKey ? listSnap.data : null
  const error = listSnap?.reqKey === reqKey ? listSnap.error : null

  useEffect(() => {
    const controller = new AbortController()
    const seq = ++listSeqRef.current

    listCruiseSummaries({
      q: debouncedQ.trim() || undefined,
      status: statusFilter || undefined,
      saleState: saleStateFilter || undefined,
      page: pageNum,
      size: PAGE_SIZE,
      sort: sortBy,
      signal: controller.signal,
    })
      .then(res => {
        if (controller.signal.aborted || seq !== listSeqRef.current) return
        setListSnap({ reqKey, data: res, error: null })
        setSelectedCruiseId(prev => {
          if (prev && res.items.some(c => c.id === prev)) return prev
          const preferred = res.items.find(c => c.status === 'IN_PROGRESS') ?? res.items[0]
          return preferred?.id ?? null
        })
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== listSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setSelectedCruiseId(null)
        setDetailSnap(null)
        setListSnap({
          reqKey,
          data: null,
          error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách chuyến phụ trách.',
        })
      })

    return () => controller.abort()
  }, [debouncedQ, pageNum, reqKey, saleStateFilter, sortBy, statusFilter])

  const summaryItems = useMemo(() => summaryPage?.items ?? [], [summaryPage])

  const selectedCruise: CruiseSummaryItem | null = useMemo(
    () => summaryItems.find(c => c.id === selectedCruiseId) ?? null,
    [selectedCruiseId, summaryItems],
  )

  const detailKey = selectedCruise ? `${actorId}|${selectedCruise.id}|${detailReloadTick}` : ''
  const detailLoading = Boolean(detailKey) && detailSnap?.key !== detailKey
  const detailBundle = detailKey && detailSnap?.key === detailKey ? detailSnap : null
  const detailError = detailBundle?.error ?? null

  useEffect(() => {
    if (!selectedCruise || !detailKey) return
    const controller = new AbortController()
    const seq = ++detailSeqRef.current
    const cid = selectedCruise.id
    const shouldLoadTimeline = selectedCruise.status === 'IN_PROGRESS' || selectedCruise.status === 'APPROVED'
    const shouldLoadUsage = selectedCruise.status === 'IN_PROGRESS' || selectedCruise.status === 'COMPLETED'

    Promise.allSettled([
      shouldLoadTimeline
        ? ports.loadOperationalTimeline(cid, controller.signal)
        : Promise.resolve(null),
      ports.loadCruiseOfferings(cid, controller.signal),
      shouldLoadUsage
        ? listCruiseUsageMetrics({ cruiseId: cid, signal: controller.signal })
        : Promise.resolve([] as readonly OfferingUsageMetric[]),
    ])
      .then(([timeline, offerings, usageMetrics]) => {
        if (controller.signal.aborted || seq !== detailSeqRef.current) return
        const missing = [
          timeline.status === 'rejected' && 'lịch cảng và cảnh báo',
          offerings.status === 'rejected' && 'dịch vụ',
          usageMetrics.status === 'rejected' && 'mức sử dụng',
        ].filter(Boolean)
        setDetailSnap({
          key: detailKey, cruiseId: cid,
          timeline: timeline.status === 'fulfilled' ? timeline.value : null,
          offerings: offerings.status === 'fulfilled' ? offerings.value : [],
          usageMetrics: usageMetrics.status === 'fulfilled' ? usageMetrics.value : [],
          usageFailed: usageMetrics.status === 'rejected',
          error: missing.length ? `Chưa tải được ${missing.join(', ')}.` : null,
        })
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== detailSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setDetailSnap({
          key: detailKey,
          cruiseId: cid,
          timeline: null,
          offerings: [],
          usageMetrics: [],
          error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải chương trình và mức độ sử dụng dịch vụ.',
        })
      })

    return () => controller.abort()
  }, [detailKey, ports, selectedCruise])

  const partitioned = useMemo(() => partitionAsmCruises(summaryItems), [summaryItems])

  const supplierIdByOfferingId = useMemo(() => {
    const map = new Map<string, string | null>()
    for (const off of detailBundle?.offerings ?? []) {
      map.set(off.id, off.supplierId ?? null)
    }
    return map
  }, [detailBundle])

  const stopById = useMemo(() => {
    const map = new Map<string, { label: string; arr: string | null; dep: string | null }>()
    for (const st of detailBundle?.timeline?.stops ?? []) {
      map.set(st.stopId, {
        label: st.portName ?? st.portCode,
        arr: st.actualArrivalAt ?? st.estimatedArrivalAt ?? st.plannedArrivalAt,
        dep: st.actualDepartureAt ?? st.estimatedDepartureAt ?? st.plannedDepartureAt,
      })
    }
    return map
  }, [detailBundle])

  return (
    <div className={styles.dashboardRoot}>
      <div className={styles.pageTop}>
        <div className={styles.pageTitleBlock}>
          <h1 className={styles.pageTitle}>Chương trình và dịch vụ</h1>
          <p className={styles.pageSubtitle}>
            {summaryPage
              ? `Tìm thấy ${summaryPage.total} chuyến theo bộ lọc hiện tại (hiển thị trang ${summaryPage.page + 1})`
              : 'Theo dõi chuyến đang vận hành và lịch chuẩn bị dịch vụ'}
          </p>
        </div>

        <div className={styles.headerControls}>
          <Button type="button" tone="secondary" size="compact" autoWidth busy={loading} onClick={() => setReloadTick(t => t + 1)}>
            <Icon name="refreshCw" size={14} />
            <span>Tải lại</span>
          </Button>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/asm/suppliers')}>
            Đối tác cung ứng
          </Button>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/asm/placements')}>
            Bố trí dịch vụ
          </Button>
          <Button type="button" tone="primary" autoWidth onClick={() => navigate('/asm/cruises')}>
            Danh sách chuyến phụ trách
          </Button>
        </div>
      </div>

      <section className={styles.filterBar} aria-label="Tìm kiếm và lọc chuyến phụ trách">
        <DashboardFilterFields label="Tìm kiếm và lọc chuyến" grid={styles.filterGrid4}>
          <div className={styles.filterField}>
            <label htmlFor="asm-q" className={styles.filterLabel}>Tìm theo mã hoặc tên chuyến</label>
            <input
              id="asm-q"
              type="search"
              maxLength={100}
              className={styles.filterControl}
              placeholder="Nhập mã chuyến, tên hải trình…"
              value={q}
              onChange={e => setQ(e.target.value)}
            />
          </div>
          <div className={styles.filterField}>
            <label htmlFor="asm-status" className={styles.filterLabel}>Trạng thái chuyến</label>
            <select
              id="asm-status"
              className={styles.filterControl}
              value={statusFilter}
              onChange={e => { setStatusFilter(e.target.value); setPageNum(0) }}
            >
              <option value="">Tất cả trạng thái</option>
              <option value="IN_PROGRESS">Đang vận hành</option>
              <option value="APPROVED">Đã phê duyệt</option>
              <option value="PENDING_APPROVAL">Chờ phê duyệt</option>
              <option value="DRAFT">Bản nháp</option>
              <option value="COMPLETED">Đã hoàn thành</option>
              <option value="CANCELLED">Đã hủy</option>
            </select>
          </div>
          <div className={styles.filterField}>
            <label htmlFor="asm-sale" className={styles.filterLabel}>Trạng thái mở bán</label>
            <select
              id="asm-sale"
              className={styles.filterControl}
              value={saleStateFilter}
              onChange={e => { setSaleStateFilter(e.target.value); setPageNum(0) }}
            >
              <option value="">Tất cả trạng thái bán</option>
              <option value="OPEN">Đang mở bán</option>
              <option value="NOT_YET_OPEN">Chưa đến lúc mở bán</option>
              <option value="SUSPENDED">Tạm dừng bán</option>
              <option value="CLOSED">Đã đóng bán</option>
            </select>
          </div>
          <div className={styles.filterField}>
            <label htmlFor="asm-sort" className={styles.filterLabel}>Thứ tự ưu tiên</label>
            <select
              id="asm-sort"
              className={styles.filterControl}
              value={sortBy}
              onChange={e => { setSortBy(e.target.value as 'ACTIONABLE' | 'DEPARTURE_ASC' | 'DEPARTURE_DESC'); setPageNum(0) }}
            >
              <option value="ACTIONABLE">Ưu tiên cần xử lý</option>
              <option value="DEPARTURE_ASC">Khởi hành sớm nhất</option>
              <option value="DEPARTURE_DESC">Khởi hành muộn nhất</option>
            </select>
          </div>
        </DashboardFilterFields>

        {(q.trim() || statusFilter || saleStateFilter || sortBy !== 'ACTIONABLE') && (
          <div className={styles.filterActiveRow}>
            <div className={styles.filterChipList}>
              {q.trim() && (
                <button type="button" className={styles.filterChip} onClick={() => { setQ(''); setDebouncedQ(''); setPageNum(0) }}>
                  <span>Từ khóa: "{q.trim()}"</span>
                  <span aria-hidden="true">×</span>
                </button>
              )}
              {statusFilter && (
                <button type="button" className={styles.filterChip} onClick={() => { setStatusFilter(''); setPageNum(0) }}>
                  <span>Trạng thái: {formatCruiseStatusLabel(statusFilter)}</span>
                  <span aria-hidden="true">×</span>
                </button>
              )}
              {saleStateFilter && (
                <button type="button" className={styles.filterChip} onClick={() => { setSaleStateFilter(''); setPageNum(0) }}>
                  <span>Mở bán: {formatSaleStateLabel(saleStateFilter)}</span>
                  <span aria-hidden="true">×</span>
                </button>
              )}
            </div>
            <Button
              type="button"
              tone="secondary"
              size="compact"
              autoWidth
              onClick={() => {
                setQ('')
                setDebouncedQ('')
                setStatusFilter('')
                setSaleStateFilter('')
                setSortBy('ACTIONABLE')
                setPageNum(0)
              }}
            >
              Xóa bộ lọc
            </Button>
          </div>
        )}
      </section>

      {error && (
        <Notice tone="error" title="Chưa thể tải danh sách chuyến phụ trách">
          <p style={{ margin: '0 0 8px' }}>{error}</p>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
            Thử lại
          </Button>
        </Notice>
      )}

      {loading && !summaryPage ? (
        <Loading label="Đang tải danh sách chuyến ưu tiên…" />
      ) : summaryPage && (
        <>
          <div className={styles.pairGrid}>
            <section className={styles.card} aria-label="Chuyến đang vận hành trên trang này">
              <div className={styles.cardHeader}>
                <div className={styles.cardTitleGroup}>
                  <h2 className={styles.cardTitle}>Đang vận hành</h2>
                  <p className={styles.cardSubtitle}>Chọn chuyến để xem xung đột giờ hoạt động và mức độ sử dụng dịch vụ</p>
                </div>
                <Badge label={`${partitioned.operating.length} trên trang này`} tone={partitioned.operating.length > 0 ? 'info' : 'neutral'} />
              </div>

              {partitioned.operating.length === 0 ? (
                <div className={styles.cardBody}>
                  <p className={styles.cardSubtitle}>Không có chuyến đang vận hành trên trang này.</p>
                </div>
              ) : (
                <div className={styles.rowList}>
                  {partitioned.operating.map(c => (
                    <ActionRow
                      key={c.id}
                      eyebrow={`${c.code} · ${c.shipName}`}
                      title={c.title}
                      subtitle={`Đi ${formatVnShortDateTime(c.departureAt)} – Về ${formatVnShortDateTime(c.returnAt)}`}
                      badgeLabel={selectedCruiseId === c.id ? 'Đang xem' : 'Đang vận hành'}
                      badgeTone="info"
                      highlight={selectedCruiseId === c.id}
                      onClick={() => setSelectedCruiseId(c.id)}
                    />
                  ))}
                </div>
              )}
            </section>

            <section className={styles.card} aria-label="Lịch cần chuẩn bị trên trang này">
              <div className={styles.cardHeader}>
                <div className={styles.cardTitleGroup}>
                  <h2 className={styles.cardTitle}>Lịch cần chuẩn bị</h2>
                  <p className={styles.cardSubtitle}>Chuyến nháp, chờ duyệt và đã duyệt sắp khởi hành</p>
                </div>
                <Badge label={`${partitioned.preparing.length} trên trang này`} tone="neutral" />
              </div>

              {partitioned.preparing.length === 0 ? (
                <div className={styles.cardBody}>
                  <p className={styles.cardSubtitle}>Không có chuyến chuẩn bị nào trên trang này.</p>
                </div>
              ) : (
                <div className={styles.rowList}>
                  {partitioned.preparing.map(c => (
                    <ActionRow
                      key={c.id}
                      eyebrow={`${c.code} · ${c.shipName}`}
                      title={c.title}
                      subtitle={`Khởi hành ${formatVnShortDateTime(c.departureAt)} · ${formatSaleStateLabel(c.saleState)}`}
                      badgeLabel={formatCruiseStatusLabel(c.status)}
                      badgeTone={cruiseStatusTone(c.status)}
                      highlight={selectedCruiseId === c.id}
                      onClick={() => setSelectedCruiseId(c.id)}
                    />
                  ))}
                </div>
              )}
            </section>
          </div>

          {partitioned.finished.length > 0 && (
            <section className={styles.card} aria-label="Chuyến đã kết thúc hoặc bị hủy">
              <div className={styles.cardHeader}>
                <h2 className={styles.cardTitle}>Chuyến đã kết thúc hoặc bị hủy</h2>
              </div>
              <div className={styles.rowList}>
                {partitioned.finished.map(c => (
                  <ActionRow
                    key={c.id}
                    eyebrow={`${c.code} · ${c.shipName}`}
                    title={c.title}
                    subtitle={`Khởi hành ${formatVnShortDateTime(c.departureAt)}`}
                    badgeLabel={formatCruiseStatusLabel(c.status)}
                    badgeTone={cruiseStatusTone(c.status)}
                    highlight={selectedCruiseId === c.id}
                    onClick={() => setSelectedCruiseId(c.id)}
                  />
                ))}
              </div>
            </section>
          )}

          <section className={styles.card} aria-label="Phân trang danh sách chuyến">
            <PaginationControls
              page={summaryPage.page}
              size={summaryPage.size}
              totalElements={summaryPage.total}
              loading={loading}
              onPageChange={nextPage => setPageNum(nextPage)}
            />
          </section>

          {selectedCruise && (
            <section className={styles.card} aria-label="Chi tiết điều phối chuyến đang chọn">
              <div className={styles.cardHeader}>
                <div className={styles.cardTitleGroup}>
                  <h2 className={styles.cardTitle}>
                    Điều phối chương trình · {selectedCruise.code} ({selectedCruise.shipName})
                  </h2>
                  <p className={styles.cardSubtitle}>
                    {selectedCruise.title} · {formatVnShortDateTime(selectedCruise.departureAt)} – {formatVnShortDateTime(selectedCruise.returnAt)}
                  </p>
                </div>
                <div className={styles.headerControls}>
                  <Button type="button" tone="primary" size="compact" autoWidth onClick={() => navigate(`/asm/cruises/${selectedCruise.id}`)}>
                    Mở hồ sơ chuyến
                  </Button>
                </div>
              </div>

              <div className={styles.cardBody}>
                {detailLoading && <Loading label="Đang tải khung hoạt động, cảnh báo và số liệu sử dụng…" />}

                {detailError && (
                  <Notice tone="error" title="Chưa thể tải chi tiết điều phối">
                    <p style={{ margin: '0 0 8px' }}>{detailError}</p>
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setDetailReloadTick(t => t + 1)}>
                      Thử lại
                    </Button>
                  </Notice>
                )}

                {!detailLoading && detailBundle && detailBundle.cruiseId === selectedCruise.id && (() => {
                  const activeWarnings = detailBundle.timeline?.affectedActivities.filter(isActiveActivityImpactWarning) ?? []
                  return (
                  <>
                    {activeWarnings.length > 0 && (
                      <div style={{ display: 'grid', gap: 10 }}>
                        <h3 className={styles.drawerSectionTitle}>Xung đột giờ hoạt động với lịch cảng</h3>
                        <DataTable
                          label="Cảnh báo xung đột giờ hoạt động"
                          compact
                          headers={['Hoạt động', 'Khung giờ hoạt động', 'Thời gian tàu ở cảng (hiệu lực)', 'Ảnh hưởng']}
                        >
                          {activeWarnings.map((w, idx) => {
                            const stopInfo = w.stopId ? stopById.get(w.stopId) : null
                            return (
                              <tr key={w.windowId ?? `${w.offeringName}-${idx}`}>
                                <td><strong>{w.offeringName}</strong></td>
                                <td>
                                  {formatVnShortDateTime(w.plannedStartsAt)} – {formatVnShortDateTime(w.plannedEndsAt)}
                                </td>
                                <td>
                                  {stopInfo
                                    ? `${stopInfo.label}: ${formatVnShortDateTime(stopInfo.arr)} – ${formatVnShortDateTime(stopInfo.dep)}`
                                    : 'Kiểm tra lịch điểm dừng trong hồ sơ chuyến'}
                                </td>
                                <td>{w.impactReason || 'Khung giờ hoạt động lệch thời gian tàu lưu tại cảng.'}</td>
                              </tr>
                            )
                          })}
                        </DataTable>
                      </div>
                    )}

                    {(selectedCruise.status === 'DRAFT' || selectedCruise.status === 'PENDING_APPROVAL' || selectedCruise.status === 'APPROVED') && (
                      <div style={{ display: 'grid', gap: 8, marginBottom: 14 }}>
                        <h3 className={styles.drawerSectionTitle}>
                          Chuẩn bị chương trình dịch vụ ({detailBundle.offerings.length} dịch vụ đã bố trí)
                        </h3>
                        {detailBundle.offerings.length === 0 ? (
                          <Notice tone="info" title="Chưa bố trí dịch vụ / hoạt động nào cho chuyến này">
                            Mở hồ sơ chuyến để bố trí dịch vụ trên tàu, xác nhận hoạt động bờ và thiết lập khung phục vụ trước khi trình duyệt.
                          </Notice>
                        ) : (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                            {detailBundle.offerings.slice(0, 8).map(off => (
                              <Badge key={off.id} label={off.offeringName} tone="info" />
                            ))}
                            {detailBundle.offerings.length > 8 && (
                              <Badge label={`+${detailBundle.offerings.length - 8} mục khác`} tone="neutral" />
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    <div>
                      <h3 className={styles.drawerSectionTitle}>Mức độ sử dụng dịch vụ trên chuyến</h3>
                      {detailBundle.usageFailed ? (
                        <p className={styles.cardSubtitle} style={{ marginTop: 6 }}>
                          Chưa thể xác định mức sử dụng. Hãy tải lại chi tiết.
                        </p>
                      ) : detailBundle.usageMetrics.length === 0 ? (
                        <p className={styles.cardSubtitle} style={{ marginTop: 6 }}>
                          {selectedCruise.status === 'IN_PROGRESS' || selectedCruise.status === 'COMPLETED'
                            ? 'Chưa có số liệu sử dụng dịch vụ ghi nhận cho chuyến này.'
                            : 'Số liệu sử dụng dịch vụ sẽ hiển thị khi chuyến bước vào giai đoạn vận hành.'}
                        </p>
                      ) : (
                        <div style={{ display: 'grid', gap: 14, marginTop: 8 }}>
                          <GroupedHorizontalBarChart
                            title={`So sánh khách có quyền và đã sử dụng · ${selectedCruise.code}`}
                            subtitle="Thanh trên là tổng khách có quyền dùng; thanh dưới là số khách thực tế đã sử dụng (riêng cho chuyến đang chọn)"
                            unit="Đơn vị: hành khách"
                            ariaLabel={`Biểu đồ cột nhóm khách có quyền và đã sử dụng dịch vụ trên chuyến ${selectedCruise.code}`}
                            initialLimit={6}
                            formatScaleTick={v => `${v} khách`}
                            summaryInsight={
                              detailBundle.usageMetrics.length > 0
                                ? `Chuyến ${selectedCruise.code} có ${detailBundle.usageMetrics.length} dịch vụ được theo dõi: ${detailBundle.usageMetrics.map(m => `${m.offeringName} (${formatPercent(m.utilizationPercent)})`).join(' · ')}.`
                                : undefined
                            }
                            series={[
                              { id: 'eligible', label: 'Khách có quyền', tone: 'navy' },
                              { id: 'served', label: 'Khách đã dùng', tone: 'teal' },
                            ]}
                            groups={detailBundle.usageMetrics.map(m => ({
                              id: m.cruiseOfferingId,
                              label: m.offeringName,
                              ratioLabel: `Đã dùng ${formatPercent(m.utilizationPercent)} · ${m.usageEventCount} lượt`,
                              values: [
                                { seriesId: 'eligible', value: m.eligiblePassengers, formattedValue: `${m.eligiblePassengers} khách` },
                                { seriesId: 'served', value: m.distinctServedPassengers, formattedValue: `${m.distinctServedPassengers} khách` },
                              ],
                              detail: `Tỷ lệ dùng ${formatPercent(m.utilizationPercent)} · Tổng ${m.usageEventCount} lượt sử dụng`,
                            }))}
                            onSelectGroup={grp => {
                              const metric = detailBundle.usageMetrics.find(x => x.cruiseOfferingId === grp.id)
                              const supId = metric?.supplierId ?? supplierIdByOfferingId.get(grp.id) ?? null
                              if (supId) navigate(`/asm/suppliers/${supId}`)
                            }}
                          />

                          <DataTable
                            label="Sử dụng dịch vụ theo quyền lợi"
                            numericColumns={[1, 3, 4]}
                            compact
                            headers={['Dịch vụ & đối tác', 'Khách có quyền', 'Khách đã dùng', 'Lượt sử dụng', 'Tỷ lệ dùng']}
                          >
                            {detailBundle.usageMetrics.map(m => {
                              const supId = m.supplierId ?? supplierIdByOfferingId.get(m.cruiseOfferingId) ?? null
                              return (
                                <tr key={m.cruiseOfferingId}>
                                  <td>
                                    <div className={styles.tableCellStack}>
                                      <strong>{m.offeringName}</strong>
                                      {supId && (
                                        <button
                                          type="button"
                                          className={styles.inlineLinkBtn}
                                          onClick={() => navigate(`/asm/suppliers/${supId}`)}
                                        >
                                          Xem hồ sơ đối tác
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                  <td className={styles.numericCell}>{m.eligiblePassengers} khách</td>
                                  <td>
                                    <div style={{ minWidth: 120 }}>
                                      <ProgressRow
                                        label="Đã dùng"
                                        valueText={`${m.distinctServedPassengers} / ${m.eligiblePassengers}`}
                                        current={m.distinctServedPassengers}
                                        total={Math.max(m.eligiblePassengers, 1)}
                                      />
                                    </div>
                                  </td>
                                  <td className={styles.numericCell}>{m.usageEventCount} lượt</td>
                                  <td className={styles.numericCell}>{formatPercent(m.utilizationPercent)}</td>
                                </tr>
                              )
                            })}
                          </DataTable>
                        </div>
                      )}
                    </div>
                  </>
                  )
                })()}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  )
}
