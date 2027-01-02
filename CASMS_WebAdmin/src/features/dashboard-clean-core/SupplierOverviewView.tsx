import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { Badge, Button, CleanCoreDateInput, DataTable, Empty, Icon, Loading, Modal, Notice } from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { isValidIsoDateString } from '@/shared/lib/clean-core-date-input'
import {
  getSupplierOwnAnalytics,
  type SupplierAnalyticsDashboard,
  type SupplierCruiseSummary,
  type SupplierObligationGrain,
} from './dashboard-api'
import {
  reportStartYmd,
  cruiseStatusTone,
  formatCompactVnd,
  formatCruiseStatusLabel,
  formatDueDateStatusVi,
  formatIsoDateVn,
  formatObligationStatusLabel,
  formatPercent,
  formatSettlementTypeLabel,
  formatSupplierDateBasisLabel,
  formatSupplierDebtHeroBadge,
  formatSupplierKindLabel,
  formatVnd,
  formatYmdDisplay,
  obligationStatusTone,
  todayVnYmd,
} from './dashboard-format'
import {
  prioritizeSupplierCruises,
  prioritizeSupplierObligations,
  resolveActiveDatePresetId,
} from './dashboard-logic'
import { formatReadinessIssueVi } from '@/shared/lib/clean-core-obligations'
import {
  DashboardFilterFields,
  DashboardFreshnessBar,
  DashboardTabs,
  FactList,
  KpiTileStrip,
  PaginationControls,
  ProgressRow,
  StackedSplitBar,
  type KpiTileEntry,
} from './DashboardPrimitives'
import { DonutChart } from './DashboardCharts'
import styles from './Dashboard.module.css'

type SupplierTab = 'SETTLEMENT' | 'SCHEDULE' | 'CATALOG'
type SupplierDateBasis = 'PLANNED_DEPARTURE' | 'USAGE_OCCURRED'
type SettlementSortKey = 'PRIORITY' | 'PAYABLE_DESC' | 'GROSS_DESC'

const PAGE_SIZE_OPTIONS = [8, 15, 30] as const

type SupplierSnap = {
  reqKey: string
  data: SupplierAnalyticsDashboard | null
  error: string | null
  staleNotice: string | null
}

function paginateItems<T>(items: readonly T[], page: number, size: number) {
  const safeSize = Math.max(1, size)
  const totalPages = Math.max(1, Math.ceil(items.length / safeSize))
  const safePage = Math.min(Math.max(0, page), totalPages - 1)
  const start = safePage * safeSize
  return {
    safePage,
    totalPages,
    slice: items.slice(start, start + safeSize),
  }
}

export function SupplierOverviewView({ actorId }: { actorId: string }) {
  const navigate = useNavigate()
  const [todayYmd] = useState(() => todayVnYmd())
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [selectedPresetId, setSelectedPresetId] = useState<'all' | '30d' | 'month' | '90d' | null>('all')
  const [fromInput, setFromInput] = useState('')
  const [toInput, setToInput] = useState('')
  const [fromBlurredIncomplete, setFromBlurredIncomplete] = useState(false)
  const [toBlurredIncomplete, setToBlurredIncomplete] = useState(false)
  const [dateBasis, setDateBasis] = useState<SupplierDateBasis>('PLANNED_DEPARTURE')
  const [reloadTick, setReloadTick] = useState(0)
  const [snap, setSnap] = useState<SupplierSnap | null>(null)
  const [activeTab, setActiveTab] = useState<SupplierTab>('SETTLEMENT')

  // Settlement list filters & pagination
  const [settlementQuery, setSettlementQuery] = useState('')
  const [settlementStatus, setSettlementStatus] = useState('')
  const [settlementSort, setSettlementSort] = useState<SettlementSortKey>('PRIORITY')
  const [settlementPage, setSettlementPage] = useState(0)
  const [settlementPageSize, setSettlementPageSize] = useState<number>(8)

  // Schedule list filters & pagination
  const [scheduleQuery, setScheduleQuery] = useState('')
  const [includeInactiveCruises, setIncludeInactiveCruises] = useState(false)
  const [schedulePage, setSchedulePage] = useState(0)
  const [schedulePageSize, setSchedulePageSize] = useState<number>(8)

  // Catalog product breakdown filters & pagination
  const [productQuery, setProductQuery] = useState('')
  const [productPage, setProductPage] = useState(0)
  const [productPageSize, setProductPageSize] = useState<number>(8)

  // Slide-over detail drawer for a selected cruise or obligation grain
  const [selectedCruise, setSelectedCruise] = useState<SupplierCruiseSummary | null>(null)
  const [selectedObligation, setSelectedObligation] = useState<SupplierObligationGrain | null>(null)

  const reqSeqRef = useRef(0)

  const rangeError = fromInput.startsWith('INVALID:') || toInput.startsWith('INVALID:')
    ? 'Ngày lọc không hợp lệ (định dạng dd/MM/yyyy).'
    : (fromBlurredIncomplete || toBlurredIncomplete)
      ? 'Vui lòng nhập đầy đủ ngày lọc theo định dạng dd/MM/yyyy hoặc xóa trống.'
      : from && to && from > to
        ? 'Ngày bắt đầu không thể lớn hơn ngày kết thúc.'
        : null
  const reqKey = `${actorId}|${from}|${to}|${dateBasis}|${reloadTick}`
  const loading = !rangeError && snap?.reqKey !== reqKey
  const data = !rangeError && snap?.reqKey === reqKey ? snap.data : null
  const error = snap?.reqKey === reqKey ? snap.error : null
  const staleNotice = snap?.reqKey === reqKey ? snap.staleNotice : null

  useEffect(() => {
    if (rangeError) return
    const controller = new AbortController()
    const seq = ++reqSeqRef.current

    getSupplierOwnAnalytics({
      from: from || undefined,
      to: to || undefined,
      dateBasis,
      signal: controller.signal,
    })
      .then(res => {
        if (controller.signal.aborted || seq !== reqSeqRef.current) return
        setSnap({ reqKey, data: res, error: null, staleNotice: null })
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== reqSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        const msg = err instanceof CleanCoreApiError ? err.message : 'Không thể tải dữ liệu tổng quan đối tác.'
        setSnap({ reqKey, data: null, error: msg, staleNotice: null })
      })

    return () => controller.abort()
  }, [dateBasis, from, rangeError, reqKey, to])

  const prioritized = useMemo(
    () => (data ? prioritizeSupplierCruises(data) : { servingSchedule: [], settlementItems: [] }),
    [data],
  )

  const cruiseById = useMemo(
    () => new Map((data?.cruiseBreakdown ?? []).map(c => [c.cruiseId, c])),
    [data?.cruiseBreakdown],
  )

  const prioritizedObligations = useMemo(
    () => (data?.hasCanonicalObligations ? prioritizeSupplierObligations(data.obligationBreakdown) : []),
    [data],
  )

  const filteredObligations = useMemo(() => {
    const q = settlementQuery.trim().toLowerCase()
    const list = prioritizedObligations.filter(row => {
      if (settlementStatus === 'PENDING_GROUP') {
        if (!['AWAITING_SYNC', 'REVIEW_BLOCKED', 'ELIGIBLE_UNSETTLED', 'SETTLEMENT_DRAFT', 'SETTLEMENT_READY_FOR_REVIEW'].includes(row.obligationStatus)) {
          return false
        }
      } else if (settlementStatus === 'COMMITTED_GROUP') {
        if (!['PLANNED_COMMITMENT', 'IN_PROGRESS_COMMITMENT'].includes(row.obligationStatus)) {
          return false
        }
      } else if (settlementStatus === 'ZERO_GROUP') {
        if (!['ZERO_OBLIGATION', 'NO_OBLIGATION', 'CANCELLED_NO_NEW_OBLIGATION'].includes(row.obligationStatus)) {
          return false
        }
      } else if (settlementStatus && row.obligationStatus !== settlementStatus) {
        return false
      }
      if (
        q
        && !row.cruiseCode.toLowerCase().includes(q)
        && !(row.settlementCode ?? '').toLowerCase().includes(q)
      ) {
        return false
      }
      return true
    })
    if (settlementSort === 'PAYABLE_DESC') {
      return [...list].sort((a, b) => b.outstandingFinalizedVnd - a.outstandingFinalizedVnd || b.finalizedApprovedVnd - a.finalizedApprovedVnd || a.cruiseCode.localeCompare(b.cruiseCode))
    }
    if (settlementSort === 'GROSS_DESC') {
      return [...list].sort((a, b) => Math.max(b.finalizedApprovedVnd, b.baseAmountVnd) - Math.max(a.finalizedApprovedVnd, a.baseAmountVnd) || a.cruiseCode.localeCompare(b.cruiseCode))
    }
    return list
  }, [prioritizedObligations, settlementQuery, settlementSort, settlementStatus])

  const pagedObligations = useMemo(
    () => paginateItems(filteredObligations, settlementPage, settlementPageSize),
    [filteredObligations, settlementPage, settlementPageSize],
  )

  const filteredSettlements = useMemo(() => {
    const q = settlementQuery.trim().toLowerCase()
    const list = prioritized.settlementItems.filter(row => {
      if (settlementStatus && row.cruiseStatus !== settlementStatus) return false
      if (q && !row.cruiseCode.toLowerCase().includes(q)) return false
      return true
    })
    if (settlementSort === 'PAYABLE_DESC') {
      return [...list].sort((a, b) => b.payableVnd - a.payableVnd || a.cruiseCode.localeCompare(b.cruiseCode))
    }
    if (settlementSort === 'GROSS_DESC') {
      return [...list].sort((a, b) => b.grossVnd - a.grossVnd || a.cruiseCode.localeCompare(b.cruiseCode))
    }
    return list
  }, [prioritized.settlementItems, settlementQuery, settlementSort, settlementStatus])

  const pagedSettlements = useMemo(
    () => paginateItems(filteredSettlements, settlementPage, settlementPageSize),
    [filteredSettlements, settlementPage, settlementPageSize],
  )

  const inactiveScheduleCount = useMemo(
    () => prioritized.servingSchedule.filter(
      r => r.cruiseStatus === 'DRAFT' || r.cruiseStatus === 'PENDING_APPROVAL' || r.cruiseStatus === 'CANCELLED',
    ).length,
    [prioritized.servingSchedule],
  )

  const filteredSchedule = useMemo(() => {
    const q = scheduleQuery.trim().toLowerCase()
    return prioritized.servingSchedule.filter(row => {
      if (
        !includeInactiveCruises
        && (row.cruiseStatus === 'DRAFT' || row.cruiseStatus === 'PENDING_APPROVAL' || row.cruiseStatus === 'CANCELLED')
      ) {
        return false
      }
      if (q && !row.cruiseCode.toLowerCase().includes(q)) return false
      return true
    })
  }, [includeInactiveCruises, prioritized.servingSchedule, scheduleQuery])

  const pagedSchedule = useMemo(
    () => paginateItems(filteredSchedule, schedulePage, schedulePageSize),
    [filteredSchedule, schedulePage, schedulePageSize],
  )

  const filteredProducts = useMemo(() => {
    const items = data?.productBreakdown ?? []
    const q = productQuery.trim().toLowerCase()
    if (!q) return items
    return items.filter(
      p => p.productCode.toLowerCase().includes(q) || p.productName.toLowerCase().includes(q),
    )
  }, [data?.productBreakdown, productQuery])

  const pagedProducts = useMemo(
    () => paginateItems(filteredProducts, productPage, productPageSize),
    [filteredProducts, productPage, productPageSize],
  )

  const heroDebtBadge = useMemo(
    () => (data ? formatSupplierDebtHeroBadge(data) : null),
    [data],
  )

  const kpiEntries: readonly KpiTileEntry[] = useMemo(() => {
    if (!data) return []
    const finalizedOutstanding = data.hasCanonicalObligations ? data.outstandingFinalizedVnd : data.outstandingPayableVnd
    const uncommittedTotal = data.plannedCommittedVnd + data.inProgressVnd + data.pendingSettlementVnd
    const debtBadge = formatSupplierDebtHeroBadge(data)
    return [
      {
        id: 'outstanding',
        icon: 'wallet',
        label: data.hasCanonicalObligations ? 'Công nợ đã chốt chờ nhận' : 'Công nợ còn phải nhận',
        value: formatCompactVnd(finalizedOutstanding),
        caption: data.hasCanonicalObligations
          ? `Đã chốt ${formatCompactVnd(data.finalizedApprovedVnd)} · Đã nhận ${formatCompactVnd(data.settledPaidVnd)}${uncommittedTotal > 0 ? ` · Chưa chốt ${formatCompactVnd(uncommittedTotal)}` : ''}`
          : `Phát sinh ${formatCompactVnd(data.totalPayableVnd)} · Đã trả ${formatCompactVnd(data.settledPaidVnd)}`,
        tone: debtBadge.tone === 'warning' ? 'warning' : debtBadge.tone === 'success' ? 'success' : 'neutral',
        onClick: () => setActiveTab('SETTLEMENT'),
      },
      {
        id: 'serving',
        icon: 'ship',
        label: 'Chuyến sắp & đang phục vụ',
        value: `${data.inProgressCruises} / ${data.upcomingCruises}`,
        caption: `${data.inProgressCruises} đang vận hành · ${data.upcomingCruises} sắp tới · ${data.completedCruises} hoàn thành`,
        tone: data.inProgressCruises > 0 ? 'info' : 'neutral',
        onClick: () => setActiveTab('SCHEDULE'),
      },
      {
        id: 'passengers',
        icon: 'users',
        label: 'Khách đã dùng / có quyền',
        value: `${data.distinctServedPassengers} / ${data.distinctEligiblePassengers}`,
        caption: `Tỷ lệ sử dụng: ${formatPercent(data.utilizationPercent)} · ${data.validUsageEvents} lượt`,
        tone: 'info',
        onClick: () => setActiveTab('SCHEDULE'),
      },
      {
        id: 'expiring',
        icon: 'receiptText',
        label: 'Hợp đồng đang hiệu lực',
        value: String(data.activeContracts),
        caption: data.expiringContracts > 0 ? `${data.expiringContracts} hợp đồng sắp hết hạn` : 'Không có hợp đồng sắp hết hạn',
        tone: data.expiringContracts > 0 ? 'warning' : 'success',
        onClick: () => navigate('/supplier/contracts'),
      },
    ]
  }, [data, navigate])

  const isCrewSupplier = data?.supplierKind === 'CREW'
  const isServiceOnlySupplier = data?.supplierKind === 'SERVICE_ACTIVITY'

  return (
    <div className={styles.dashboardRoot}>
      <div className={styles.pageTop}>
        <div className={styles.pageTitleBlock}>
          <h1 className={styles.pageTitle}>{data ? data.supplierName : 'Dịch vụ và công nợ của tôi'}</h1>
          <p className={styles.pageSubtitle}>
            {data
              ? `${formatSupplierKindLabel(data.supplierKind)} · ${formatSupplierDateBasisLabel(data.meta.dateBasis ?? dateBasis)}`
              : 'Theo dõi công nợ, lịch phục vụ và danh mục cung ứng'}
          </p>
        </div>

        <div className={styles.headerControls}>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/supplier/contracts')}>
            Hợp đồng & đơn giá
          </Button>
          <Button
            type="button"
            tone="primary"
            autoWidth
            onClick={() => navigate(isCrewSupplier ? '/supplier/teams' : '/supplier/offerings')}
          >
            <span>{isCrewSupplier ? 'Đội nhân sự vận hành' : 'Dịch vụ và hoạt động'}</span>
            <Icon name="chevronRight" size={16} />
          </Button>
        </div>
      </div>

      <section className={styles.filterBar} aria-label="Lọc kỳ thống kê đối tác">
        <div className={styles.filterToolbarHeader}>
          <div className={styles.presetRow} role="group" aria-label="Chọn nhanh khoảng thời gian đối tác">
            <span className={styles.presetLabel}>Kỳ thống kê:</span>
            {(() => {
              const supplierPresets = [
                { id: 'all' as const, label: 'Toàn bộ', from: '', to: '' },
                { id: '30d' as const, label: '30 ngày', from: reportStartYmd(todayYmd, 30), to: todayYmd },
                { id: 'month' as const, label: 'Tháng này', from: `${todayYmd.slice(0, 7)}-01`, to: todayYmd },
                { id: '90d' as const, label: '90 ngày', from: reportStartYmd(todayYmd, 90), to: todayYmd },
              ]
              const activePresetId = resolveActiveDatePresetId(supplierPresets, from, to, selectedPresetId)
              return supplierPresets.map(p => {
                const active = activePresetId === p.id
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`${styles.presetBtn} ${active ? styles.presetBtnActive : ''}`.trim()}
                    aria-pressed={active}
                    onClick={() => {
                      setSelectedPresetId(p.id)
                      setFrom(p.from)
                      setTo(p.to)
                      setFromInput(p.from)
                      setToInput(p.to)
                      setFromBlurredIncomplete(false)
                      setToBlurredIncomplete(false)
                      setSettlementPage(0)
                      setSchedulePage(0)
                      setProductPage(0)
                    }}
                  >
                    {p.label}
                  </button>
                )
              })
            })()}
          </div>
          <span className={styles.chartUnit}>
            {from || to
              ? `Kỳ VN: ${from ? formatYmdDisplay(from) : 'Từ đầu'} – ${to ? formatYmdDisplay(to) : 'Hiện tại'}`
              : 'Toàn bộ thời gian'}
          </span>
        </div>

        <DashboardFilterFields label="Chọn khoảng ngày và mốc thống kê" grid={styles.filterGrid3}>
          <div className={styles.filterField}>
            <label htmlFor="sup-from" className={styles.filterLabel}>Từ ngày (VN)</label>
            <CleanCoreDateInput
              id="sup-from"
              emitSentinels
              className={styles.filterControl}
              value={fromInput}
              onChangeIso={next => {
                setSelectedPresetId(null)
                setFromInput(next)
                setFromBlurredIncomplete(false)
                if (next === '' || isValidIsoDateString(next)) {
                  setFrom(next)
                  setSettlementPage(0)
                  setSchedulePage(0)
                  setProductPage(0)
                }
              }}
              onBlur={() => {
                if (fromInput.startsWith('PARTIAL:')) setFromBlurredIncomplete(true)
              }}
            />
          </div>
          <div className={styles.filterField}>
            <label htmlFor="sup-to" className={styles.filterLabel}>Đến ngày (VN)</label>
            <CleanCoreDateInput
              id="sup-to"
              emitSentinels
              className={styles.filterControl}
              value={toInput}
              onChangeIso={next => {
                setSelectedPresetId(null)
                setToInput(next)
                setToBlurredIncomplete(false)
                if (next === '' || isValidIsoDateString(next)) {
                  setTo(next)
                  setSettlementPage(0)
                  setSchedulePage(0)
                  setProductPage(0)
                }
              }}
              onBlur={() => {
                if (toInput.startsWith('PARTIAL:')) setToBlurredIncomplete(true)
              }}
            />
          </div>
          <div className={styles.filterField}>
            <label htmlFor="sup-basis" className={styles.filterLabel}>Mốc ngày thống kê</label>
            <select
              id="sup-basis"
              className={styles.filterControl}
              value={dateBasis}
              onChange={e => {
                setDateBasis(e.target.value as SupplierDateBasis)
                setSettlementPage(0)
                setSchedulePage(0)
                setProductPage(0)
              }}
            >
              <option value="PLANNED_DEPARTURE">Ngày khởi hành chuyến</option>
              <option value="USAGE_OCCURRED">Ngày phát sinh sử dụng</option>
            </select>
          </div>
        </DashboardFilterFields>

        {(from || to || dateBasis !== 'PLANNED_DEPARTURE') && (
          <div className={styles.filterActiveRow}>
            <div className={styles.filterChipList}>
              {(from || to) && (
                <button
                  type="button"
                  className={styles.filterChip}
                  onClick={() => {
                    setSelectedPresetId('all')
                    setFrom('')
                    setTo('')
                    setFromInput('')
                    setToInput('')
                    setFromBlurredIncomplete(false)
                    setToBlurredIncomplete(false)
                    setSettlementPage(0)
                    setSchedulePage(0)
                    setProductPage(0)
                  }}
                >
                  <span>Khoảng ngày: {from ? formatYmdDisplay(from) : 'Từ đầu'} – {to ? formatYmdDisplay(to) : 'Hiện tại'}</span>
                  <span aria-hidden="true">×</span>
                </button>
              )}
              {dateBasis !== 'PLANNED_DEPARTURE' && (
                <button
                  type="button"
                  className={styles.filterChip}
                  onClick={() => {
                    setDateBasis('PLANNED_DEPARTURE')
                    setSettlementPage(0)
                    setSchedulePage(0)
                    setProductPage(0)
                  }}
                >
                  <span>{formatSupplierDateBasisLabel(dateBasis)}</span>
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
                setSelectedPresetId('all')
                setFrom('')
                setTo('')
                setFromInput('')
                setToInput('')
                setFromBlurredIncomplete(false)
                setToBlurredIncomplete(false)
                setDateBasis('PLANNED_DEPARTURE')
                setSettlementPage(0)
                setSchedulePage(0)
                setProductPage(0)
              }}
            >
              Đặt lại bộ lọc
            </Button>
          </div>
        )}
      </section>

      {rangeError && <Notice tone="error" title="Khoảng ngày chưa hợp lệ">{rangeError}</Notice>}

      <DashboardFreshnessBar
        meta={data?.meta ?? null}
        staleNotice={staleNotice}
        loading={loading}
        onReload={() => setReloadTick(t => t + 1)}
      />

      {error && !data && (
        <Notice tone="error" title="Chưa thể tải tổng quan đối tác">
          <p style={{ margin: '0 0 10px' }}>{error}</p>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
            Thử lại
          </Button>
        </Notice>
      )}

      {loading && !data ? (
        <Loading label="Đang tải dữ liệu phục vụ và công nợ của đơn vị…" />
      ) : data && (
        <>
          <KpiTileStrip entries={kpiEntries} layout="row4" ariaLabel="Chỉ số phục vụ và công nợ đối tác" />

          <DashboardTabs<SupplierTab>
            ariaLabel="Nhóm nội dung đối tác cung ứng"
            activeId={activeTab}
            onChange={setActiveTab}
            items={[
              {
                id: 'SETTLEMENT',
                label: 'Đối soát công nợ',
                count: data.hasCanonicalObligations ? prioritizedObligations.length : prioritized.settlementItems.length,
              },
              { id: 'SCHEDULE', label: 'Lịch phục vụ', count: prioritized.servingSchedule.length },
              { id: 'CATALOG', label: 'Danh mục & sản lượng', count: data.productBreakdown.length },
            ]}
          />

          {activeTab === 'SETTLEMENT' && (() => {
            const finalizedDenom = data.hasCanonicalObligations ? data.finalizedApprovedVnd : data.totalPayableVnd
            const payableOutstanding = data.hasCanonicalObligations ? data.outstandingFinalizedVnd : data.outstandingPayableVnd
            const plannedAndInProgress = data.plannedCommittedVnd + data.inProgressVnd
            const badgeInfo = heroDebtBadge ?? formatSupplierDebtHeroBadge(data)
            const totalListCount = data.hasCanonicalObligations ? prioritizedObligations.length : prioritized.settlementItems.length
            const filteredListCount = data.hasCanonicalObligations ? filteredObligations.length : filteredSettlements.length

            return (
            <>
              <section className={styles.card} aria-label="Tóm tắt công nợ đối tác">
                <div className={styles.cardBody}>
                  <div className={styles.supplierDebtLayout}>
                    <DonutChart
                      title={data.hasCanonicalObligations ? 'Tiến độ thanh toán công nợ đã chốt' : 'Tiến độ thanh toán công nợ'}
                      subtitle={
                        data.hasCanonicalObligations
                          ? 'Chỉ tính trên các phiếu quyết toán đã chốt (đã bao gồm điều chỉnh)'
                          : 'Tỷ lệ đã nhận trên tổng phần đơn vị được hưởng'
                      }
                      unit="Đơn vị: VNĐ"
                      centerValue={formatCompactVnd(finalizedDenom)}
                      centerLabel={data.hasCanonicalObligations ? 'đã chốt quyết toán' : 'tổng được hưởng'}
                      ariaLabel="Biểu đồ tròn tiến độ thanh toán công nợ đối tác"
                      summaryInsight={
                        finalizedDenom > 0
                          ? `Đã nhận ${formatPercent((data.settledPaidVnd / finalizedDenom) * 100)} · Chờ thanh toán ${formatPercent((payableOutstanding / finalizedDenom) * 100)}.`
                          : data.hasCanonicalObligations && (data.pendingSettlementVnd > 0 || plannedAndInProgress > 0)
                            ? 'Chưa có phiếu quyết toán đã chốt; các khoản phát sinh đang ở trạng thái dự kiến hoặc chờ lập phiếu.'
                            : 'Chưa có phát sinh công nợ trong kỳ thống kê.'
                      }
                      slices={[
                        {
                          id: 'settled-paid',
                          label: 'Đã thanh toán',
                          value: data.settledPaidVnd,
                          formattedValue: formatVnd(data.settledPaidVnd),
                          tone: 'success',
                        },
                        {
                          id: 'outstanding',
                          label: data.hasCanonicalObligations ? 'Đã chốt chờ thanh toán' : 'Còn phải nhận',
                          value: payableOutstanding,
                          formattedValue: formatVnd(payableOutstanding),
                          tone: 'warn',
                        },
                      ]}
                    />

                    <div className={styles.supplierDebtBreakdown}>
                      <div
                        className={`${styles.supplierDebtHero} ${payableOutstanding <= 0 ? styles.supplierDebtHeroSettled : ''}`.trim()}
                      >
                        <div>
                          <span className={styles.supplierDebtHeroLabel}>
                            {data.hasCanonicalObligations ? 'Công nợ đã chốt chờ thanh toán' : 'Công nợ còn phải nhận'}
                          </span>
                          <strong className={styles.supplierDebtHeroValue}>
                            {formatVnd(payableOutstanding)}
                          </strong>
                        </div>
                        <Badge label={badgeInfo.label} tone={badgeInfo.tone} />
                      </div>

                      <FactList
                        items={
                          data.hasCanonicalObligations
                            ? [
                                {
                                  term: 'Đã chốt quyết toán',
                                  value: (
                                    <span>
                                      <strong>{formatVnd(data.finalizedApprovedVnd)}</strong>
                                      {data.adjustmentVnd !== 0 && (
                                        <span className={styles.supplierSubCaption}>
                                          Gồm điều chỉnh {data.adjustmentVnd > 0 ? '+' : ''}{formatVnd(data.adjustmentVnd)}
                                        </span>
                                      )}
                                    </span>
                                  ),
                                },
                                {
                                  term: 'Đã thanh toán',
                                  value: <strong style={{ color: 'var(--success, #167347)' }}>{formatVnd(data.settledPaidVnd)}</strong>,
                                },
                                {
                                  term: 'Chờ quyết toán (đã hoàn thành / phiếu nháp)',
                                  value: <strong>{formatVnd(data.pendingSettlementVnd)}</strong>,
                                },
                                {
                                  term: 'Dự kiến theo chuyến sắp chạy & đang vận hành',
                                  value: (
                                    <span>
                                      <strong>{formatVnd(plannedAndInProgress)}</strong>
                                      {(data.plannedCommittedVnd > 0 || data.inProgressVnd > 0) && (
                                        <span className={styles.supplierSubCaption}>
                                          Sắp chạy {formatCompactVnd(data.plannedCommittedVnd)} · Đang vận hành {formatCompactVnd(data.inProgressVnd)}
                                        </span>
                                      )}
                                    </span>
                                  ),
                                },
                                {
                                  term: isCrewSupplier
                                    ? 'Phát sinh gốc (đội nhân sự)'
                                    : isServiceOnlySupplier
                                      ? 'Phát sinh gốc (dịch vụ & hoạt động)'
                                      : 'Phát sinh gốc (dịch vụ & đội nhân sự)',
                                  value: (
                                    <span>
                                      <strong>{formatVnd(data.totalPayableVnd)}</strong>
                                      {!isServiceOnlySupplier && !isCrewSupplier && (
                                        <span className={styles.supplierSubCaption}>
                                          Dịch vụ {formatCompactVnd(data.commercialPayableVnd)} · Đội nhân sự {formatCompactVnd(data.crewRentalPayableVnd)}
                                        </span>
                                      )}
                                    </span>
                                  ),
                                },
                                ...(data.overdueFinalizedVnd > 0
                                  ? [{
                                      term: 'Quá hạn thanh toán',
                                      value: <strong style={{ color: 'var(--danger, #c62828)' }}>{formatVnd(data.overdueFinalizedVnd)}</strong>,
                                    }]
                                  : []),
                                ...(data.unknownDueDateOutstandingVnd > 0
                                  ? [{
                                      term: 'Công nợ đã chốt chưa có hạn thanh toán',
                                      value: <strong>{formatVnd(data.unknownDueDateOutstandingVnd)}</strong>,
                                    }]
                                  : []),
                                ...(data.discrepancyVnd > 0
                                  ? [{
                                      term: 'Chênh lệch cần đối soát',
                                      value: <strong style={{ color: 'var(--warn, #995700)' }}>{formatVnd(data.discrepancyVnd)}</strong>,
                                    }]
                                  : []),
                              ]
                            : [
                                {
                                  term: 'Đã thanh toán',
                                  value: <strong style={{ color: 'var(--success, #167347)' }}>{formatVnd(data.settledPaidVnd)}</strong>,
                                },
                                {
                                  term: 'Tổng phát sinh được hưởng',
                                  value: <strong>{formatVnd(data.totalPayableVnd)}</strong>,
                                },
                                {
                                  term: 'Dịch vụ thương mại (sau hoa hồng)',
                                  value: (
                                    <span>
                                      <strong>{formatVnd(data.commercialPayableVnd)}</strong>
                                      <span className={styles.supplierSubCaption}>
                                        Giá trị {formatCompactVnd(data.commercialGrossVnd)} · Hoa hồng {formatCompactVnd(data.commercialCommissionVnd)}
                                      </span>
                                    </span>
                                  ),
                                },
                                ...(!isServiceOnlySupplier
                                  ? [{
                                      term: 'Thuê đội nhân sự vận hành',
                                      value: <strong>{formatVnd(data.crewRentalPayableVnd)}</strong>,
                                    }]
                                  : []),
                              ]
                        }
                      />

                      <div className={styles.headerControls}>
                        <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/supplier/contracts')}>
                          Xem hợp đồng & đơn giá
                        </Button>
                        {!isCrewSupplier && (
                          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/supplier/shore-confirmations')}>
                            Xác nhận tour bờ
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </section>

              <section className={styles.card} aria-label="Danh sách công nợ theo chuyến">
                <div className={styles.cardHeader}>
                  <div className={styles.cardTitleGroup}>
                    <h2 className={styles.cardTitle}>Danh sách công nợ theo chuyến</h2>
                    <p className={styles.cardSubtitle}>
                      {data.hasCanonicalObligations
                        ? 'Hiển thị trạng thái công nợ thực tế của từng chuyến (tách bạch khoản đã chốt chờ thanh toán với khoản dự kiến / chưa quyết toán)'
                        : 'Chọn Xem chi tiết trên từng chuyến để xem đầy đủ giá trị dịch vụ, hoa hồng và mức sử dụng'}
                    </p>
                  </div>
                  <span className={styles.chartUnit}>
                    {filteredListCount} / {totalListCount} mục
                  </span>
                </div>

                {totalListCount > 0 && (
                  <div className={styles.supplierListToolbar}>
                    <div className={styles.filterField}>
                      <label htmlFor="sup-settle-q" className={styles.filterLabel}>
                        {data.hasCanonicalObligations ? 'Tìm mã chuyến hoặc mã phiếu' : 'Tìm mã chuyến'}
                      </label>
                      <input
                        id="sup-settle-q"
                        type="search"
                        className={styles.filterControlCompact}
                        placeholder={data.hasCanonicalObligations ? 'Nhập mã chuyến hoặc mã phiếu…' : 'Nhập mã chuyến…'}
                        value={settlementQuery}
                        onChange={e => {
                          setSettlementQuery(e.target.value)
                          setSettlementPage(0)
                        }}
                      />
                    </div>
                    <div className={styles.filterFieldCompact}>
                      <label htmlFor="sup-settle-status" className={styles.filterLabel}>
                        {data.hasCanonicalObligations ? 'Trạng thái công nợ' : 'Trạng thái chuyến'}
                      </label>
                      <select
                        id="sup-settle-status"
                        className={styles.filterControlCompact}
                        value={settlementStatus}
                        onChange={e => {
                          setSettlementStatus(e.target.value)
                          setSettlementPage(0)
                        }}
                      >
                        {data.hasCanonicalObligations ? (
                          <>
                            <option value="">Tất cả trạng thái công nợ</option>
                            <option value="FINALIZED_UNPAID">Đã chốt — Chưa thanh toán</option>
                            <option value="FINALIZED_PARTIALLY_PAID">Đã chốt — Thanh toán một phần</option>
                            <option value="FINALIZED_PAID">Đã thanh toán đủ</option>
                            <option value="PENDING_GROUP">Chờ lập / chốt quyết toán</option>
                            <option value="COMMITTED_GROUP">Dự kiến (sắp chạy / đang chạy)</option>
                            <option value="ZERO_GROUP">Không phát sinh công nợ</option>
                          </>
                        ) : (
                          <>
                            <option value="">Tất cả trạng thái</option>
                            <option value="IN_PROGRESS">Đang vận hành</option>
                            <option value="APPROVED">Đã phê duyệt</option>
                            <option value="COMPLETED">Đã hoàn thành</option>
                            <option value="PENDING_APPROVAL">Chờ phê duyệt</option>
                            <option value="DRAFT">Bản nháp</option>
                            <option value="CANCELLED">Đã hủy</option>
                          </>
                        )}
                      </select>
                    </div>
                    <div className={styles.filterFieldCompact}>
                      <label htmlFor="sup-settle-sort" className={styles.filterLabel}>Sắp xếp</label>
                      <select
                        id="sup-settle-sort"
                        className={styles.filterControlCompact}
                        value={settlementSort}
                        onChange={e => {
                          setSettlementSort(e.target.value as SettlementSortKey)
                          setSettlementPage(0)
                        }}
                      >
                        <option value="PRIORITY">Mặc định (ưu tiên)</option>
                        <option value="PAYABLE_DESC">{data.hasCanonicalObligations ? 'Chờ thanh toán cao nhất' : 'Được hưởng cao nhất'}</option>
                        <option value="GROSS_DESC">{data.hasCanonicalObligations ? 'Giá trị lớn nhất' : 'Giá trị dịch vụ cao nhất'}</option>
                      </select>
                    </div>
                    <div className={styles.filterFieldCompact} style={{ flex: '0 0 148px' }}>
                      <label htmlFor="sup-settle-size" className={styles.filterLabel}>Hiển thị</label>
                      <select
                        id="sup-settle-size"
                        className={styles.filterControlCompact}
                        value={settlementPageSize}
                        onChange={e => {
                          setSettlementPageSize(Number(e.target.value))
                          setSettlementPage(0)
                        }}
                      >
                        {PAGE_SIZE_OPTIONS.map(n => <option key={n} value={n}>{n} dòng/trang</option>)}
                      </select>
                    </div>
                  </div>
                )}

                {filteredListCount === 0 ? (
                  <div className={styles.cardBody}>
                    <Empty
                      title={
                        totalListCount > 0
                          ? 'Không có khoản công nợ phù hợp bộ lọc'
                          : 'Chưa có phát sinh công nợ theo chuyến'
                      }
                    >
                      {totalListCount > 0
                        ? 'Thử xóa từ khóa tìm kiếm hoặc chọn lại trạng thái công nợ.'
                        : 'Số liệu công nợ sẽ tự động hiển thị khi đơn vị tham gia chuyến có xác nhận sử dụng dịch vụ hoặc thuê đội nhân sự.'}
                    </Empty>
                  </div>
                ) : data.hasCanonicalObligations ? (
                  <>
                    <DataTable
                      label="Bảng danh sách công nợ theo chuyến"
                      numericColumns={[2, 3, 4]}
                      headers={['Chuyến & loại', 'Trạng thái công nợ', 'Giá trị chốt / phát sinh', 'Đã thanh toán', 'Chờ thanh toán', 'Thao tác']}
                      compact
                      stickyLastColumn
                    >
                      {pagedObligations.slice.map(row => {
                        const isFinalized = row.settlementStatus === 'FINALIZED' || row.settlementStatus === 'PAID'
                        const uncommitted = row.plannedCommittedVnd + row.inProgressVnd + row.pendingSettlementVnd
                        const dueBadge = formatDueDateStatusVi(row)
                        return (
                          <tr key={`${row.cruiseId}-${row.settlementType}`}>
                            <td>
                              <strong style={{ whiteSpace: 'nowrap' }}>{row.cruiseCode}</strong>
                              <span className={styles.supplierSubCaption}>
                                {formatSettlementTypeLabel(row.settlementType)}
                              </span>
                            </td>
                            <td>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                                <Badge
                                  label={formatObligationStatusLabel(row.obligationStatus)}
                                  tone={obligationStatusTone(row.obligationStatus)}
                                />
                                {dueBadge && (
                                  <Badge label={dueBadge.label} tone={dueBadge.tone} />
                                )}
                              </div>
                              <span className={styles.supplierSubCaption}>
                                Chuyến: {formatCruiseStatusLabel(row.cruiseStatus)}
                                {row.dueDate && (row.dueDateStatus === 'OVERDUE' || row.dueDateStatus === 'DUE_TODAY')
                                  ? ` · Hạn ${formatIsoDateVn(row.dueDate)}`
                                  : ''}
                              </span>
                              {row.readinessBlocker && (
                                <span className={styles.supplierSubCaption}>
                                  {formatReadinessIssueVi(row.readinessBlocker)}
                                </span>
                              )}
                            </td>
                            <td className={styles.numericCell}>
                              <strong>{formatVnd(isFinalized ? row.finalizedApprovedVnd : row.baseAmountVnd)}</strong>
                              {row.adjustmentVnd !== 0 && (
                                <span className={styles.supplierSubCaption}>
                                  Điều chỉnh: {row.adjustmentVnd > 0 ? '+' : ''}{formatVnd(row.adjustmentVnd)}
                                </span>
                              )}
                              {!isFinalized && row.baseAmountVnd > 0 && (
                                <span className={styles.supplierSubCaption}>Dự kiến / chưa chốt</span>
                              )}
                            </td>
                            <td className={styles.numericCell}>{formatVnd(row.paidVnd)}</td>
                            <td className={styles.numericCell}>
                              <strong>{formatVnd(row.outstandingFinalizedVnd)}</strong>
                              {!isFinalized && uncommitted > 0 && (
                                <span className={styles.supplierSubCaption}>
                                  Chưa chốt: {formatCompactVnd(uncommitted)}
                                </span>
                              )}
                            </td>
                            <td>
                              <Button
                                type="button"
                                tone="secondary"
                                size="compact"
                                autoWidth
                                onClick={() => {
                                  setSelectedObligation(row)
                                  setSelectedCruise(cruiseById.get(row.cruiseId) ?? null)
                                }}
                              >
                                <Icon name="eye" size={14} />
                                <span>Xem chi tiết</span>
                              </Button>
                            </td>
                          </tr>
                        )
                      })}
                    </DataTable>

                    <PaginationControls
                      page={pagedObligations.safePage}
                      size={settlementPageSize}
                      totalElements={filteredObligations.length}
                      loading={false}
                      onPageChange={setSettlementPage}
                    />
                  </>
                ) : (
                  <>
                    <DataTable
                      label="Bảng danh sách công nợ theo chuyến"
                      numericColumns={[2, 3]}
                      headers={['Chuyến', 'Trạng thái', 'Giá trị dịch vụ', 'Đơn vị được hưởng', 'Thao tác']}
                      compact
                      stickyLastColumn
                    >
                      {pagedSettlements.slice.map(row => (
                        <tr key={row.cruiseId}>
                          <td><strong>{row.cruiseCode}</strong></td>
                          <td>
                            <Badge label={formatCruiseStatusLabel(row.cruiseStatus)} tone={cruiseStatusTone(row.cruiseStatus)} />
                          </td>
                          <td className={styles.numericCell}>{formatVnd(row.grossVnd)}</td>
                          <td className={styles.numericCell}>
                            <strong>{formatVnd(row.payableVnd)}</strong>
                            {row.grossVnd > 0 && (
                              <span className={styles.supplierSubCaption}>
                                Hưởng {formatPercent((row.payableVnd / row.grossVnd) * 100)}
                              </span>
                            )}
                          </td>
                          <td>
                            <Button
                              type="button"
                              tone="secondary"
                              size="compact"
                              autoWidth
                              onClick={() => {
                                setSelectedObligation(null)
                                setSelectedCruise(row)
                              }}
                            >
                              <Icon name="eye" size={14} />
                              <span>Xem chi tiết</span>
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </DataTable>

                    <PaginationControls
                      page={pagedSettlements.safePage}
                      size={settlementPageSize}
                      totalElements={filteredSettlements.length}
                      loading={false}
                      onPageChange={setSettlementPage}
                    />
                  </>
                )}
              </section>
            </>
            )
          })()}

          {activeTab === 'SCHEDULE' && (
            <section className={styles.card} aria-label="Danh sách lịch phục vụ theo chuyến">
              <div className={styles.cardHeader}>
                <div className={styles.cardTitleGroup}>
                  <h2 className={styles.cardTitle}>Danh sách chuyến phục vụ</h2>
                  <p className={styles.cardSubtitle}>
                    Ưu tiên chuyến đang vận hành và sắp tới · Bấm <strong>Xem chi tiết</strong> để đối chiếu sản lượng và công nợ
                  </p>
                </div>
                {inactiveScheduleCount > 0 && (
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.8125rem', cursor: 'pointer', whiteSpace: 'nowrap' }}>
                    <input
                      type="checkbox"
                      checked={includeInactiveCruises}
                      onChange={e => {
                        setIncludeInactiveCruises(e.target.checked)
                        setSchedulePage(0)
                      }}
                    />
                    Hiện nháp / chờ duyệt / đã hủy ({inactiveScheduleCount})
                  </label>
                )}
              </div>

              <div className={styles.supplierMiniStats} aria-label="Tóm tắt sử dụng dịch vụ toàn kỳ">
                <div className={styles.supplierMiniStatItem}>
                  <span className={styles.supplierMiniStatLabel}>Khách có quyền</span>
                  <strong className={styles.supplierMiniStatValue}>{data.distinctEligiblePassengers} khách</strong>
                </div>
                <div className={styles.supplierMiniStatItem}>
                  <span className={styles.supplierMiniStatLabel}>Khách đã sử dụng</span>
                  <strong className={styles.supplierMiniStatValue}>
                    {data.distinctServedPassengers} ({formatPercent(data.utilizationPercent)})
                  </strong>
                </div>
                <div className={styles.supplierMiniStatItem}>
                  <span className={styles.supplierMiniStatLabel}>Điểm danh hoạt động</span>
                  <strong className={styles.supplierMiniStatValue}>{data.distinctAttendedPassengers} khách</strong>
                </div>
                <div className={styles.supplierMiniStatItem}>
                  <span className={styles.supplierMiniStatLabel}>Sản lượng món / SP</span>
                  <strong className={styles.supplierMiniStatValue}>{data.totalProductQuantity}</strong>
                </div>
              </div>

              {prioritized.servingSchedule.length > 0 && (
                <div className={styles.supplierListToolbar}>
                  <div className={styles.filterField}>
                    <label htmlFor="sup-sched-q" className={styles.filterLabel}>Tìm mã chuyến</label>
                    <input
                      id="sup-sched-q"
                      type="search"
                      className={styles.filterControlCompact}
                      placeholder="Nhập mã chuyến cần kiểm tra…"
                      value={scheduleQuery}
                      onChange={e => {
                        setScheduleQuery(e.target.value)
                        setSchedulePage(0)
                      }}
                    />
                  </div>
                  <div className={styles.filterFieldCompact} style={{ flex: '0 0 148px' }}>
                    <label htmlFor="sup-sched-size" className={styles.filterLabel}>Hiển thị</label>
                    <select
                      id="sup-sched-size"
                      className={styles.filterControlCompact}
                      value={schedulePageSize}
                      onChange={e => {
                        setSchedulePageSize(Number(e.target.value))
                        setSchedulePage(0)
                      }}
                    >
                      {PAGE_SIZE_OPTIONS.map(n => <option key={n} value={n}>{n} dòng/trang</option>)}
                    </select>
                  </div>
                </div>
              )}

              {filteredSchedule.length === 0 ? (
                <div className={styles.cardBody}>
                  <Empty title="Chưa có chuyến phù hợp trong danh sách phục vụ">
                    {prioritized.servingSchedule.length > 0
                      ? 'Thử xóa từ khóa tìm kiếm hoặc bật tùy chọn hiển thị chuyến nháp / chờ duyệt / đã hủy.'
                      : 'Kiểm tra dịch vụ, thực đơn và hợp đồng đang hiệu lực để sẵn sàng tham gia các chuyến mới.'}
                  </Empty>
                </div>
              ) : (
                <>
                  <DataTable
                    label="Bảng phục vụ theo chuyến của đối tác"
                    numericColumns={[3, 4]}
                    headers={['Chuyến', 'Trạng thái', 'Mức sử dụng dịch vụ', 'Điểm danh', 'Món / SP', 'Thao tác']}
                    compact
                    stickyLastColumn
                  >
                    {pagedSchedule.slice.map(row => (
                      <tr key={row.cruiseId}>
                        <td><strong>{row.cruiseCode}</strong></td>
                        <td>
                          <Badge label={formatCruiseStatusLabel(row.cruiseStatus)} tone={cruiseStatusTone(row.cruiseStatus)} />
                        </td>
                        <td>
                          <div style={{ minWidth: 130 }}>
                            <ProgressRow
                              label="Đã dùng"
                              valueText={`${row.servedPassengers} / ${row.eligiblePassengers}`}
                              current={row.servedPassengers}
                              total={Math.max(row.eligiblePassengers, 1)}
                            />
                          </div>
                        </td>
                        <td className={styles.numericCell}>{row.attendedPassengers} khách</td>
                        <td className={styles.numericCell}>{row.productQuantity}</td>
                        <td>
                          <Button
                            type="button"
                            tone="secondary"
                            size="compact"
                            autoWidth
                            onClick={() => {
                              setSelectedObligation(null)
                              setSelectedCruise(row)
                            }}
                          >
                            <Icon name="eye" size={14} />
                            <span>Xem chi tiết</span>
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </DataTable>

                  <PaginationControls
                    page={pagedSchedule.safePage}
                    size={schedulePageSize}
                    totalElements={filteredSchedule.length}
                    loading={false}
                    onPageChange={setSchedulePage}
                  />
                </>
              )}
            </section>
          )}

          {activeTab === 'CATALOG' && (
            <div className={styles.pairGrid}>
              <section className={styles.card} aria-label="Tài nguyên cung ứng hiện hành">
                <div className={styles.cardHeader}>
                  <div className={styles.cardTitleGroup}>
                    <h2 className={styles.cardTitle}>Danh mục & hợp đồng của đơn vị</h2>
                    <p className={styles.cardSubtitle}>Chuyển nhanh sang từng mục quản lý</p>
                  </div>
                </div>
                <div className={styles.cardBody}>
                  <FactList
                    items={[
                      ...(!isCrewSupplier
                        ? [
                            { term: 'Dịch vụ / hoạt động đang mở', value: `${data.activeOfferings} mục` },
                            { term: 'Sản phẩm / món đang mở', value: `${data.activeProducts} mục` },
                            { term: 'Thực đơn đang áp dụng', value: `${data.activeMenus} thực đơn` },
                          ]
                        : []),
                      { term: 'Hợp đồng đang hiệu lực', value: `${data.activeContracts} hợp đồng` },
                      { term: 'Hợp đồng sắp hết hạn', value: `${data.expiringContracts} hợp đồng` },
                    ]}
                  />
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {!isCrewSupplier && (
                      <>
                        <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/supplier/offerings')}>Dịch vụ</Button>
                        <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/supplier/products')}>Sản phẩm</Button>
                        <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/supplier/menus')}>Thực đơn</Button>
                        <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/supplier/shore-confirmations')}>Xác nhận tour bờ</Button>
                      </>
                    )}
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/supplier/contracts')}>Hợp đồng</Button>
                    {isCrewSupplier && (
                      <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/supplier/teams')}>Đội nhân sự</Button>
                    )}
                  </div>
                </div>
              </section>

              <section className={styles.card} aria-label="Sản lượng sản phẩm đã phục vụ">
                <div className={styles.cardHeader}>
                  <div className={styles.cardTitleGroup}>
                    <h2 className={styles.cardTitle}>Sản lượng theo sản phẩm / món</h2>
                    <p className={styles.cardSubtitle}>Tổng số lượng hợp lệ: {data.totalProductQuantity}</p>
                  </div>
                </div>

                {data.productBreakdown.length > 0 && (
                  <div className={styles.supplierListToolbar}>
                    <div className={styles.filterField}>
                      <label htmlFor="sup-prod-q" className={styles.filterLabel}>Tìm mã hoặc tên sản phẩm</label>
                      <input
                        id="sup-prod-q"
                        type="search"
                        className={styles.filterControlCompact}
                        placeholder="Nhập mã hoặc tên món…"
                        value={productQuery}
                        onChange={e => {
                          setProductQuery(e.target.value)
                          setProductPage(0)
                        }}
                      />
                    </div>
                    <div className={styles.filterFieldCompact} style={{ flex: '0 0 148px' }}>
                      <label htmlFor="sup-prod-size" className={styles.filterLabel}>Hiển thị</label>
                      <select
                        id="sup-prod-size"
                        className={styles.filterControlCompact}
                        value={productPageSize}
                        onChange={e => {
                          setProductPageSize(Number(e.target.value))
                          setProductPage(0)
                        }}
                      >
                        {PAGE_SIZE_OPTIONS.map(n => <option key={n} value={n}>{n} dòng/trang</option>)}
                      </select>
                    </div>
                  </div>
                )}

                {filteredProducts.length === 0 ? (
                  <div className={styles.cardBody}>
                    <Empty title={data.productBreakdown.length > 0 ? 'Không tìm thấy sản phẩm phù hợp' : 'Chưa có số liệu sử dụng sản phẩm'}>
                      {data.productBreakdown.length > 0
                        ? 'Thử nhập từ khóa khác để lọc lại.'
                        : 'Sản lượng theo từng sản phẩm sẽ cập nhật khi phát sinh lượt phục vụ trên chuyến.'}
                    </Empty>
                  </div>
                ) : (
                  <>
                    <DataTable
                      label="Bảng sản lượng sản phẩm"
                      numericColumns={[2]}
                      headers={['Mã', 'Tên sản phẩm / món', 'Tổng số lượng']}
                      compact
                    >
                      {pagedProducts.slice.map(p => (
                        <tr key={p.productId}>
                          <td>{p.productCode}</td>
                          <td>{p.productName}</td>
                          <td className={styles.numericCell}><strong>{p.totalQuantity}{p.unit ? ` ${p.unit}` : ''}</strong></td>
                        </tr>
                      ))}
                    </DataTable>

                    <PaginationControls
                      page={pagedProducts.safePage}
                      size={productPageSize}
                      totalElements={filteredProducts.length}
                      loading={false}
                      onPageChange={setProductPage}
                    />
                  </>
                )}
              </section>
            </div>
          )}

          {(selectedCruise || selectedObligation) && (() => {
            const drawerCruiseCode = selectedObligation?.cruiseCode ?? selectedCruise?.cruiseCode ?? ''
            const drawerCruiseStatus = selectedObligation?.cruiseStatus ?? selectedCruise?.cruiseStatus ?? ''
            const closeDrawer = () => {
              setSelectedCruise(null)
              setSelectedObligation(null)
            }
            return (
            <Modal
              variant="drawer"
              protectChanges={false}
              title={`Chi tiết chuyến ${drawerCruiseCode}`}
              description="Đối soát trạng thái công nợ và tình hình phục vụ chi tiết của đơn vị trên chuyến"
              onClose={closeDrawer}
              footer={
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, width: '100%', flexWrap: 'wrap' }}>
                  <Button
                    type="button"
                    tone="secondary"
                    size="compact"
                    autoWidth
                    onClick={() => {
                      closeDrawer()
                      navigate('/supplier/contracts')
                    }}
                  >
                    Xem hợp đồng & đơn giá
                  </Button>
                  <Button type="button" tone="primary" size="compact" autoWidth onClick={closeDrawer}>
                    Đóng
                  </Button>
                </div>
              }
            >
              <div className={styles.drawerBody}>
                {selectedObligation && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 13, color: 'var(--muted)' }}>Trạng thái công nợ</span>
                    <Badge
                      label={formatObligationStatusLabel(selectedObligation.obligationStatus)}
                      tone={obligationStatusTone(selectedObligation.obligationStatus)}
                    />
                  </div>
                )}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 13, color: 'var(--muted)' }}>Trạng thái chuyến</span>
                  <Badge
                    label={formatCruiseStatusLabel(drawerCruiseStatus)}
                    tone={cruiseStatusTone(drawerCruiseStatus)}
                  />
                </div>

                {selectedObligation && (
                  <>
                    <h3 className={styles.drawerSectionTitle}>
                      1. Đối soát công nợ ({formatSettlementTypeLabel(selectedObligation.settlementType)})
                    </h3>
                    {selectedObligation.readinessBlocker && (
                      <Notice tone="info" title="Điều kiện lập quyết toán đang chờ">
                        {formatReadinessIssueVi(selectedObligation.readinessBlocker)}
                      </Notice>
                    )}
                    <div className={styles.supplierDrawerMetrics}>
                      <div className={styles.supplierDrawerMetricBox}>
                        <span className={styles.supplierDrawerMetricLabel}>Phát sinh gốc</span>
                        <strong className={styles.supplierDrawerMetricValue}>{formatVnd(selectedObligation.baseAmountVnd)}</strong>
                      </div>
                      <div className={styles.supplierDrawerMetricBox}>
                        <span className={styles.supplierDrawerMetricLabel}>Đã chốt quyết toán</span>
                        <strong className={styles.supplierDrawerMetricValue}>{formatVnd(selectedObligation.finalizedApprovedVnd)}</strong>
                      </div>
                      <div className={`${styles.supplierDrawerMetricBox} ${styles.supplierDrawerMetricHighlight}`}>
                        <span className={styles.supplierDrawerMetricLabel}>Chờ thanh toán</span>
                        <strong className={styles.supplierDrawerMetricValue}>{formatVnd(selectedObligation.outstandingFinalizedVnd)}</strong>
                      </div>
                    </div>
                    <FactList
                      items={[
                        ...(selectedObligation.settlementCode ? [{ term: 'Mã phiếu quyết toán', value: <strong>{selectedObligation.settlementCode}</strong> }] : []),
                        ...(() => {
                          const dueBadge = formatDueDateStatusVi(selectedObligation)
                          if (!dueBadge && !selectedObligation.dueDate) return []
                          return [{
                            term: 'Hạn thanh toán',
                            value: (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                {selectedObligation.dueDate && <strong>{formatIsoDateVn(selectedObligation.dueDate)}</strong>}
                                {dueBadge && <Badge label={dueBadge.label} tone={dueBadge.tone} />}
                              </span>
                            ),
                          }]
                        })(),
                        { term: 'Đã thanh toán', value: <strong style={{ color: 'var(--success, #167347)' }}>{formatVnd(selectedObligation.paidVnd)}</strong> },
                        ...(selectedObligation.adjustmentVnd !== 0
                          ? [{ term: 'Điều chỉnh quyết toán', value: <strong>{selectedObligation.adjustmentVnd > 0 ? '+' : ''}{formatVnd(selectedObligation.adjustmentVnd)}</strong> }]
                          : []),
                        ...(selectedObligation.pendingSettlementVnd > 0
                          ? [{ term: 'Chờ lập / chốt quyết toán', value: formatVnd(selectedObligation.pendingSettlementVnd) }]
                          : []),
                        ...(selectedObligation.plannedCommittedVnd + selectedObligation.inProgressVnd > 0
                          ? [{ term: 'Dự kiến theo chuyến', value: formatVnd(selectedObligation.plannedCommittedVnd + selectedObligation.inProgressVnd) }]
                          : []),
                      ]}
                    />
                  </>
                )}

                {selectedCruise && (
                  <>
                    <h3 className={styles.drawerSectionTitle}>
                      {selectedObligation ? '2. Phân bổ dịch vụ & tình hình phục vụ' : '1. Phân bổ tài chính & công nợ chuyến'}
                    </h3>
                    <div className={styles.supplierDrawerMetrics}>
                      <div className={styles.supplierDrawerMetricBox}>
                        <span className={styles.supplierDrawerMetricLabel}>Giá trị dịch vụ</span>
                        <strong className={styles.supplierDrawerMetricValue}>{formatVnd(selectedCruise.grossVnd)}</strong>
                      </div>
                      <div className={styles.supplierDrawerMetricBox}>
                        <span className={styles.supplierDrawerMetricLabel}>Hoa hồng công ty</span>
                        <strong className={styles.supplierDrawerMetricValue}>{formatVnd(selectedCruise.commissionVnd)}</strong>
                      </div>
                      <div className={`${styles.supplierDrawerMetricBox} ${styles.supplierDrawerMetricHighlight}`}>
                        <span className={styles.supplierDrawerMetricLabel}>Đơn vị được hưởng</span>
                        <strong className={styles.supplierDrawerMetricValue}>{formatVnd(selectedCruise.payableVnd)}</strong>
                      </div>
                    </div>

                    {selectedCruise.grossVnd > 0 && (
                      <StackedSplitBar
                        ariaLabel="Tỷ lệ phân chia giá trị dịch vụ giữa đơn vị và hoa hồng công ty"
                        segments={[
                          {
                            id: 'payable',
                            label: `Đơn vị được hưởng (${formatPercent((selectedCruise.payableVnd / selectedCruise.grossVnd) * 100)})`,
                            amount: selectedCruise.payableVnd,
                            formattedValue: formatVnd(selectedCruise.payableVnd),
                            tone: 'primary',
                          },
                          {
                            id: 'commission',
                            label: `Hoa hồng công ty (${formatPercent((selectedCruise.commissionVnd / selectedCruise.grossVnd) * 100)})`,
                            amount: selectedCruise.commissionVnd,
                            formattedValue: formatVnd(selectedCruise.commissionVnd),
                            tone: 'gold',
                          },
                        ]}
                      />
                    )}

                    <ProgressRow
                      label="Tỷ lệ khách đã dùng dịch vụ"
                      valueText={`${selectedCruise.servedPassengers} / ${selectedCruise.eligiblePassengers} khách (${formatPercent(selectedCruise.utilizationPercent)})`}
                      current={selectedCruise.servedPassengers}
                      total={Math.max(selectedCruise.eligiblePassengers, 1)}
                    />

                    <FactList
                      items={[
                        { term: 'Khách có quyền sử dụng', value: `${selectedCruise.eligiblePassengers} khách` },
                        { term: 'Khách đã sử dụng dịch vụ', value: `${selectedCruise.servedPassengers} khách` },
                        { term: 'Khách điểm danh hoạt động', value: `${selectedCruise.attendedPassengers} khách` },
                        { term: 'Sản lượng món / sản phẩm', value: `${selectedCruise.productQuantity}` },
                      ]}
                    />
                  </>
                )}
              </div>
            </Modal>
            )
          })()}
        </>
      )}
    </div>
  )
}
