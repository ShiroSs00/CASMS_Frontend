import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { Badge, Button, DataTable, Empty, Icon, Loading, Notice } from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import type {
  DashboardAsmSupplierSummaryPort,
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
import { isActiveActivityImpactWarning } from './dashboard-logic'
import {
  ActionRow,
  DashboardHeader,
  DashboardTabs,
  KpiTileStrip,
  PriorityAlertStrip,
  ProgressRow,
  ViewToggle,
  type KpiTileEntry,
} from './DashboardPrimitives'
import { GroupedHorizontalBarChart } from './DashboardCharts'
import styles from './Dashboard.module.css'

const PAGE_SIZE = 10

type AsmRailTab = 'IN_PROGRESS' | 'PENDING_APPROVAL' | 'APPROVED' | 'ALL'
type AsmUsageViewMode = 'TABLE' | 'CHART'

type AsmCountsSnap = {
  key: string
  operating: number | null
  draft: number | null
  pending: number | null
  approved: number | null
  hasPartialError: boolean
  loadedAtIso: string
}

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

  const [activeTab, setActiveTab] = useState<AsmRailTab>('IN_PROGRESS')
  const userPickedTabRef = useRef(false)
  const [q, setQ] = useState('')
  const [debouncedQ, setDebouncedQ] = useState('')
  const [pageNum, setPageNum] = useState(0)
  const [reloadTick, setReloadTick] = useState(0)
  const [usageViewMode, setUsageViewMode] = useState<AsmUsageViewMode>('TABLE')

  const [countsSnap, setCountsSnap] = useState<AsmCountsSnap | null>(null)
  const [supplierSnap, setSupplierSnap] = useState<{
    key: string
    data: DashboardAsmSupplierSummaryPort | null
    error: string | null
  }>({ key: '', data: null, error: null })
  const [listSnap, setListSnap] = useState<AsmListSnap | null>(null)
  const [selectedCruiseId, setSelectedCruiseId] = useState<string | null>(null)
  const [detailReloadTick, setDetailReloadTick] = useState(0)
  const [detailSnap, setDetailSnap] = useState<AsmDetailSnap | null>(null)

  const countsSeqRef = useRef(0)
  const listSeqRef = useRef(0)
  const detailSeqRef = useRef(0)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQ(q)
      setPageNum(0)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [q])

  // Load real status totals for actionable cruise stages + partner supply summary (avoids redundant ALL fetch)
  const countsKey = `${actorId}|${reloadTick}`
  useEffect(() => {
    const controller = new AbortController()
    const seq = ++countsSeqRef.current

    Promise.allSettled([
      listCruiseSummaries({ status: 'IN_PROGRESS', page: 0, size: 1, signal: controller.signal }),
      listCruiseSummaries({ status: 'DRAFT', page: 0, size: 1, signal: controller.signal }),
      listCruiseSummaries({ status: 'PENDING_APPROVAL', page: 0, size: 1, signal: controller.signal }),
      listCruiseSummaries({ status: 'APPROVED', page: 0, size: 1, signal: controller.signal }),
      ports.loadAsmSupplierSummary ? ports.loadAsmSupplierSummary(controller.signal) : Promise.resolve(null),
    ]).then(([op, dr, pe, ap, sup]) => {
      if (controller.signal.aborted || seq !== countsSeqRef.current) return
      if (sup.status === 'fulfilled' && sup.value) {
        setSupplierSnap({ key: countsKey, data: sup.value, error: null })
      } else if (sup.status === 'rejected') {
        const msg = sup.reason instanceof Error && sup.reason.message ? sup.reason.message : 'Không thể tải tóm tắt đối tác cung ứng.'
        setSupplierSnap({ key: countsKey, data: null, error: msg })
      }
      if (op.status !== 'fulfilled' && dr.status !== 'fulfilled' && pe.status !== 'fulfilled' && ap.status !== 'fulfilled') {
        setCountsSnap({
          key: countsKey,
          operating: null,
          draft: null,
          pending: null,
          approved: null,
          hasPartialError: true,
          loadedAtIso: new Date().toISOString(),
        })
        return
      }
      const next: AsmCountsSnap = {
        key: countsKey,
        operating: op.status === 'fulfilled' ? op.value.total : null,
        draft: dr.status === 'fulfilled' ? dr.value.total : null,
        pending: pe.status === 'fulfilled' ? pe.value.total : null,
        approved: ap.status === 'fulfilled' ? ap.value.total : null,
        hasPartialError:
          op.status !== 'fulfilled' || dr.status !== 'fulfilled' || pe.status !== 'fulfilled' || ap.status !== 'fulfilled',
        loadedAtIso: new Date().toISOString(),
      }
      setCountsSnap(next)
      // Only auto-switch away from IN_PROGRESS when IN_PROGRESS total is KNOWN to be 0 (never on failed/null count)
      if (!userPickedTabRef.current && next.operating === 0) {
        if (next.pending !== null && next.pending > 0) setActiveTab('PENDING_APPROVAL')
        else if (next.approved !== null && next.approved > 0) setActiveTab('APPROVED')
        else setActiveTab('ALL')
      }
    })

    return () => controller.abort()
  }, [countsKey, ports])

  const statusParam = activeTab === 'ALL' ? undefined : activeTab
  const reqKey = `${actorId}|${activeTab}|${debouncedQ.trim()}|${pageNum}|${reloadTick}`
  const loading = listSnap?.reqKey !== reqKey
  const summaryPage = listSnap?.reqKey === reqKey ? listSnap.data : null
  const error = listSnap?.reqKey === reqKey ? listSnap.error : null

  useEffect(() => {
    const controller = new AbortController()
    const seq = ++listSeqRef.current

    listCruiseSummaries({
      q: debouncedQ.trim() || undefined,
      status: statusParam,
      page: pageNum,
      size: PAGE_SIZE,
      sort: activeTab === 'APPROVED' ? 'DEPARTURE_ASC' : 'ACTIONABLE',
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
  }, [activeTab, debouncedQ, pageNum, reqKey, statusParam])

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
          key: detailKey,
          cruiseId: cid,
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

  function selectRailTab(nextTab: AsmRailTab) {
    userPickedTabRef.current = true
    setActiveTab(nextTab)
    setPageNum(0)
  }

  const activeCounts = countsSnap?.key === countsKey ? countsSnap : countsSnap
  const supplierSummary = supplierSnap.key === countsKey ? supplierSnap.data : null
  const supplierSummaryError = supplierSnap.key === countsKey ? supplierSnap.error : null
  const actionableTotal =
    activeCounts
    && activeCounts.operating !== null
    && activeCounts.draft !== null
    && activeCounts.pending !== null
    && activeCounts.approved !== null
      ? activeCounts.operating + activeCounts.draft + activeCounts.pending + activeCounts.approved
      : null
  const supplierAttentionCount =
    supplierSummary
    && supplierSummary.draftSuppliers !== null
    && supplierSummary.pendingContractCount !== null
      ? supplierSummary.draftSuppliers + supplierSummary.pendingContractCount
      : null

  const kpiEntries: readonly KpiTileEntry[] = useMemo(() => {
    const operating = activeCounts?.operating ?? null
    const pending = activeCounts?.pending ?? null
    const draft = activeCounts?.draft ?? null
    const approved = activeCounts?.approved ?? null
    return [
      {
        id: 'operating',
        icon: 'ship',
        label: 'Đang vận hành',
        value: operating !== null ? String(operating) : '—',
        caption: operating === null
          ? 'Chưa tải được số chuyến đang chạy'
          : operating > 0
            ? 'Theo dõi xung đột & mức dùng dịch vụ'
            : 'Không có chuyến đang chạy',
        tone: operating === null ? 'warning' : operating > 0 ? 'info' : 'neutral',
        onClick: () => selectRailTab('IN_PROGRESS'),
      },
      {
        id: 'pending',
        icon: 'clock',
        label: 'Cần chuẩn bị & Chờ duyệt',
        value: pending !== null && draft !== null ? String(pending + draft) : '—',
        caption: pending !== null && draft !== null ? `${pending} chờ duyệt · ${draft} bản nháp` : 'Chưa tải đủ số hồ sơ chuẩn bị',
        tone: pending === null || draft === null ? 'warning' : pending > 0 ? 'warning' : 'neutral',
        onClick: () => selectRailTab(pending !== null && pending > 0 ? 'PENDING_APPROVAL' : 'ALL'),
      },
      {
        id: 'approved',
        icon: 'calendarCheck',
        label: 'Đã duyệt sắp khởi hành',
        value: approved !== null ? String(approved) : '—',
        caption: approved === null ? 'Chưa tải được số chuyến đã duyệt' : 'Rà soát bố trí dịch vụ trước chuyến',
        tone: approved === null ? 'warning' : approved > 0 ? 'success' : 'neutral',
        onClick: () => selectRailTab('APPROVED'),
      },
      {
        id: 'suppliers',
        icon: 'building2',
        label: 'Đối tác & Hợp đồng',
        value: supplierSummary
          ? (supplierSummary.activeSuppliers !== null
            ? `${supplierSummary.activeSuppliers} hoạt động`
            : `${supplierSummary.loadedSuppliersCount}/${supplierSummary.totalSuppliers ?? '?'} đã tải`)
          : '—',
        caption: supplierSummaryError
          ? 'Không tải được tóm tắt đối tác cung ứng'
          : supplierSummary
            ? supplierSummary.isPartial
              ? 'Dữ liệu đối tác chưa tải đủ · Bấm để kiểm tra'
              : supplierAttentionCount !== null && supplierAttentionCount > 0
                ? `${supplierSummary.draftSuppliers} đối tác nháp · ${supplierSummary.pendingContractCount} hợp đồng chờ`
                : `${supplierSummary.totalSuppliers ?? 0} đối tác sẵn sàng cung ứng`
            : 'Mở danh sách đối tác cung ứng',
        tone: supplierSummaryError || !supplierSummary || supplierSummary.isPartial || (supplierAttentionCount ?? 0) > 0
          ? 'warning'
          : 'success',
        onClick: () =>
          navigate(
            supplierSummary?.firstAttentionSupplierId
              ? `/asm/suppliers/${supplierSummary.firstAttentionSupplierId}`
              : '/asm/suppliers',
          ),
      },
    ]
  }, [activeCounts, navigate, supplierAttentionCount, supplierSummary, supplierSummaryError])

  const totalPages = summaryPage ? Math.max(1, Math.ceil(summaryPage.total / Math.max(1, summaryPage.size))) : 1
  const currentPage = summaryPage ? summaryPage.page : pageNum

  return (
    <div className={styles.dashboardRoot}>
      <DashboardHeader
        title="Chương trình và dịch vụ"
        subtitle={
          actionableTotal !== null
            ? `${actionableTotal} chuyến đang chuẩn bị hoặc vận hành${supplierSummary && supplierSummary.activeSuppliers !== null ? ` · ${supplierSummary.activeSuppliers} đối tác đang hoạt động` : ''}`
            : 'Điều phối dịch vụ, đối tác cung ứng và mức độ sử dụng theo chuyến'
        }
        meta={activeCounts ? {
          dateBasis: null,
          from: null,
          to: null,
          timezone: 'Asia/Ho_Chi_Minh',
          currency: null,
          asOf: activeCounts.loadedAtIso,
          dataCompleteness: activeCounts.hasPartialError || supplierSummary?.isPartial ? 'PARTIAL' : 'COMPLETE',
          metricSemantics: null,
        } : null}
        loading={loading}
        onReload={() => {
          setReloadTick(t => t + 1)
          setDetailReloadTick(t => t + 1)
        }}
        primaryAction={
          <Button type="button" tone="primary" autoWidth onClick={() => navigate('/asm/cruises')}>
            <span>Chuyến phụ trách</span>
            <Icon name="chevronRight" size={16} />
          </Button>
        }
      />

      {supplierSummary && supplierAttentionCount !== null && supplierAttentionCount > 0 && (
        <PriorityAlertStrip
          tone="warning"
          title={`Hồ sơ đối tác cần xử lý: ${supplierSummary.draftSuppliers} đối tác bản nháp · ${supplierSummary.pendingContractCount} hợp đồng chờ`}
          description={
            supplierSummary.firstAttentionSupplierName
              ? `Ưu tiên kiểm tra hồ sơ ${supplierSummary.firstAttentionSupplierName} để kích hoạt và gửi duyệt hợp đồng trước kỳ khai thác.`
              : 'Rà soát đối tác chưa kích hoạt và hợp đồng chưa trình phê duyệt.'
          }
          primaryLabel="Mở đối tác cung ứng"
          onPrimary={() =>
            navigate(
              supplierSummary.firstAttentionSupplierId
                ? `/asm/suppliers/${supplierSummary.firstAttentionSupplierId}`
                : '/asm/suppliers',
            )
          }
        />
      )}

      <KpiTileStrip entries={kpiEntries} layout="row4" ariaLabel="Chỉ số điều phối chương trình và dịch vụ" />

      {error && (
        <Notice tone="error" title="Chưa thể tải danh sách chuyến phụ trách">
          <p style={{ margin: '0 0 8px' }}>{error}</p>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
            Thử lại
          </Button>
        </Notice>
      )}

      <div className={styles.masterDetailGrid}>
        {/* Left Master Rail: compact, tabbed by real server status, zero dead whitespace */}
        <section className={`${styles.card} ${styles.masterRailCard}`} aria-label="Danh sách chuyến ưu tiên">
          <DashboardTabs<AsmRailTab>
            flush
            ariaLabel="Nhóm trạng thái chuyến phụ trách"
            activeId={activeTab}
            onChange={selectRailTab}
            items={[
              { id: 'IN_PROGRESS', label: 'Đang chạy', count: activeCounts?.operating ?? undefined },
              { id: 'PENDING_APPROVAL', label: 'Chờ duyệt', count: activeCounts?.pending ?? undefined },
              { id: 'APPROVED', label: 'Đã duyệt', count: activeCounts?.approved ?? undefined },
              { id: 'ALL', label: 'Tất cả', count: activeTab === 'ALL' ? summaryPage?.total : undefined },
            ]}
          />

          <div className={styles.masterRailSearchWrap}>
            <label htmlFor="asm-q" className={styles.srOnly}>Tìm theo mã hoặc tên chuyến</label>
            <input
              id="asm-q"
              type="search"
              maxLength={100}
              className={styles.filterControlCompact}
              placeholder="Tìm nhanh mã chuyến, tàu, hải trình…"
              value={q}
              onChange={e => setQ(e.target.value)}
            />
          </div>

          {loading && !summaryPage ? (
            <div className={styles.cardBody}>
              <Loading label="Đang tải danh sách chuyến…" />
            </div>
          ) : summaryItems.length === 0 ? (
            <div className={styles.cardBody}>
              <Empty title="Không có chuyến trong nhóm này">
                {q.trim() ? (
                  <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => { setQ(''); setDebouncedQ(''); setPageNum(0) }}>
                    Xóa từ khóa tìm kiếm
                  </Button>
                ) : activeTab !== 'ALL' ? (
                  <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => selectRailTab('ALL')}>
                    Xem tất cả chuyến phụ trách
                  </Button>
                ) : (
                  'Chưa có chuyến nào được phân công cho tài khoản này.'
                )}
              </Empty>
            </div>
          ) : (
            <>
              <div className={`${styles.rowList} ${styles.masterRailScroll}`}>
                {summaryItems.map(c => (
                  <ActionRow
                    key={c.id}
                    compact
                    truncate
                    selected={selectedCruiseId === c.id}
                    eyebrow={`${c.code} · ${c.shipName}`}
                    title={c.title}
                    subtitle={
                      c.status === 'IN_PROGRESS'
                        ? `${formatVnShortDateTime(c.departureAt)} → ${formatVnShortDateTime(c.returnAt)}`
                        : `Khởi hành ${formatVnShortDateTime(c.departureAt)} · ${formatSaleStateLabel(c.saleState)}`
                    }
                    badgeLabel={formatCruiseStatusLabel(c.status)}
                    badgeTone={cruiseStatusTone(c.status)}
                    onClick={() => setSelectedCruiseId(c.id)}
                  />
                ))}
              </div>

              {summaryPage && summaryPage.total > summaryPage.size && (
                <div className={styles.masterRailPager}>
                  <span>
                    Trang {currentPage + 1}/{totalPages} · {summaryPage.total} chuyến
                  </span>
                  <div className={styles.paginationActions}>
                    <Button
                      type="button"
                      tone="secondary"
                      size="compact"
                      autoWidth
                      disabled={loading || currentPage <= 0}
                      onClick={() => setPageNum(Math.max(0, currentPage - 1))}
                    >
                      <Icon name="chevronLeft" size={14} />
                      <span>Trước</span>
                    </Button>
                    <Button
                      type="button"
                      tone="secondary"
                      size="compact"
                      autoWidth
                      disabled={loading || currentPage + 1 >= totalPages}
                      onClick={() => setPageNum(currentPage + 1)}
                    >
                      <span>Sau</span>
                      <Icon name="chevronRight" size={14} />
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>

        {/* Right Detail Workbench: immediately visible above the fold when clicking any cruise */}
        <section className={styles.card} aria-label="Chi tiết điều phối chuyến đang chọn">
          {!selectedCruise ? (
            <div className={styles.cardBody}>
              <Empty title="Chọn một chuyến ở cột bên trái">
                Thông tin xung đột giờ hoạt động, danh sách dịch vụ đã bố trí và mức độ sử dụng sẽ hiển thị ngay tại đây.
              </Empty>
            </div>
          ) : (
            <>
              <div className={styles.cardHeader}>
                <div className={styles.cardTitleGroup}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                    <h2 className={styles.cardTitle}>
                      {selectedCruise.code} · {selectedCruise.shipName}
                    </h2>
                    <Badge
                      label={formatCruiseStatusLabel(selectedCruise.status)}
                      tone={cruiseStatusTone(selectedCruise.status)}
                    />
                  </div>
                  <p className={styles.cardSubtitle}>
                    {selectedCruise.title} · {formatVnShortDateTime(selectedCruise.departureAt)} – {formatVnShortDateTime(selectedCruise.returnAt)}
                  </p>
                </div>
                <div className={styles.headerControls}>
                  <Button type="button" tone="primary" size="compact" autoWidth onClick={() => navigate(`/asm/cruises/${selectedCruise.id}`)}>
                    <span>Mở hồ sơ chuyến</span>
                    <Icon name="chevronRight" size={14} />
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
                  const isLiveOrDone = selectedCruise.status === 'IN_PROGRESS' || selectedCruise.status === 'COMPLETED'
                  return (
                    <>
                      {activeWarnings.length > 0 && (
                        <div style={{ display: 'grid', gap: 10 }}>
                          <Notice tone="warning" title={`${activeWarnings.length} hoạt động xung đột giờ với lịch cảng`}>
                            Cần điều chỉnh khung giờ phục vụ hoặc phối hợp với Quản lý vận hành trong hồ sơ chuyến.
                          </Notice>
                          <DataTable
                            label="Cảnh báo xung đột giờ hoạt động"
                            compact
                            headers={['Hoạt động', 'Khung giờ', 'Giờ tàu ở cảng', 'Ảnh hưởng']}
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
                                      : 'Xem trong hồ sơ chuyến'}
                                  </td>
                                  <td>{w.impactReason || 'Khung giờ hoạt động lệch thời gian tàu lưu tại cảng.'}</td>
                                </tr>
                              )
                            })}
                          </DataTable>
                        </div>
                      )}

                      {!isLiveOrDone && (
                        <div style={{ display: 'grid', gap: 10 }}>
                          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                            <h3 className={styles.drawerSectionTitle} style={{ margin: 0 }}>
                              Dịch vụ &amp; hoạt động đã bố trí ({detailBundle.offerings.length})
                            </h3>
                            <span className={styles.tableCellSub}>{formatSaleStateLabel(selectedCruise.saleState)}</span>
                          </div>
                          {detailBundle.offerings.length === 0 ? (
                            <Notice tone="warning" title="Chưa bố trí dịch vụ / hoạt động nào cho chuyến này">
                              <p style={{ margin: '0 0 10px' }}>
                                Mở hồ sơ chuyến để bố trí dịch vụ trên tàu, kiểm tra xác nhận tour bờ và thiết lập gói phục vụ trước khi trình duyệt.
                              </p>
                              <Button
                                type="button"
                                tone="primary"
                                size="compact"
                                autoWidth
                                onClick={() => navigate(`/asm/cruises/${selectedCruise.id}`)}
                              >
                                Cấu hình dịch vụ &amp; gói ngay
                              </Button>
                            </Notice>
                          ) : (
                            <DataTable
                              label="Danh sách dịch vụ và hoạt động đã bố trí trên chuyến"
                              compact
                              headers={['Dịch vụ / Hoạt động', 'Nguồn cung ứng']}
                            >
                              {detailBundle.offerings.slice(0, 10).map(off => (
                                <tr key={off.id}>
                                  <td><strong>{off.offeringName}</strong></td>
                                  <td>
                                    {off.supplierId ? (
                                      <button
                                        type="button"
                                        className={styles.inlineLinkBtn}
                                        onClick={() => navigate(`/asm/suppliers/${off.supplierId}`)}
                                      >
                                        <span>Xem hồ sơ đối tác</span>
                                        <Icon name="chevronRight" size={14} />
                                      </button>
                                    ) : (
                                      <span className={styles.tableCellSub}>Hoạt động bao gồm của tàu</span>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </DataTable>
                          )}
                          {detailBundle.offerings.length > 10 && (
                            <p className={styles.cardSubtitle} style={{ margin: 0 }}>
                              Đang hiển thị 10/{detailBundle.offerings.length} mục đầu tiên. Mở hồ sơ chuyến để xem toàn bộ.
                            </p>
                          )}
                        </div>
                      )}

                      {isLiveOrDone && (
                        <div style={{ display: 'grid', gap: 10 }}>
                          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                            <h3 className={styles.drawerSectionTitle} style={{ margin: 0 }}>
                              Mức độ sử dụng dịch vụ trên chuyến
                            </h3>
                            {detailBundle.usageMetrics.length > 0 && (
                              <ViewToggle<AsmUsageViewMode>
                                ariaLabel="Chế độ hiển thị mức sử dụng dịch vụ"
                                activeId={usageViewMode}
                                onChange={setUsageViewMode}
                                items={[
                                  { id: 'TABLE', label: 'Bảng chi tiết' },
                                  { id: 'CHART', label: 'Biểu đồ' },
                                ]}
                              />
                            )}
                          </div>

                          {detailBundle.usageFailed ? (
                            <p className={styles.cardSubtitle}>
                              Chưa thể xác định mức sử dụng. Hãy bấm Tải lại để đối chiếu.
                            </p>
                          ) : detailBundle.usageMetrics.length === 0 ? (
                            <p className={styles.cardSubtitle}>
                              Chưa có số liệu sử dụng dịch vụ ghi nhận cho chuyến này.
                            </p>
                          ) : usageViewMode === 'CHART' ? (
                            <GroupedHorizontalBarChart
                              hideHeader
                              hideInsight
                              title={`So sánh khách có quyền và đã sử dụng · ${selectedCruise.code}`}
                              unit="Đơn vị: hành khách"
                              ariaLabel={`Biểu đồ cột nhóm khách có quyền và đã sử dụng dịch vụ trên chuyến ${selectedCruise.code}`}
                              initialLimit={8}
                              formatScaleTick={v => `${v} khách`}
                              series={[
                                { id: 'eligible', label: 'Khách có quyền', tone: 'navy' },
                                { id: 'served', label: 'Khách đã dùng', tone: 'teal' },
                              ]}
                              groups={detailBundle.usageMetrics.map(m => ({
                                id: m.cruiseOfferingId,
                                label: m.offeringName,
                                ratioLabel: `${formatPercent(m.utilizationPercent)} · ${m.usageEventCount} lượt`,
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
                          ) : (
                            <DataTable
                              label="Sử dụng dịch vụ theo quyền lợi"
                              numericColumns={[1, 3, 4]}
                              compact
                              headers={['Dịch vụ & đối tác', 'Có quyền', 'Đã dùng', 'Lượt', 'Tỷ lệ']}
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
                                            Hồ sơ đối tác
                                          </button>
                                        )}
                                      </div>
                                    </td>
                                    <td className={styles.numericCell}>{m.eligiblePassengers} khách</td>
                                    <td>
                                      <div style={{ minWidth: 112 }}>
                                        <ProgressRow
                                          label="Đã dùng"
                                          valueText={`${m.distinctServedPassengers}/${m.eligiblePassengers}`}
                                          current={m.distinctServedPassengers}
                                          total={Math.max(m.eligiblePassengers, 1)}
                                        />
                                      </div>
                                    </td>
                                    <td className={styles.numericCell}>{m.usageEventCount}</td>
                                    <td className={styles.numericCell}><strong>{formatPercent(m.utilizationPercent)}</strong></td>
                                  </tr>
                                )
                              })}
                            </DataTable>
                          )}
                        </div>
                      )}
                    </>
                  )
                })()}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  )
}
