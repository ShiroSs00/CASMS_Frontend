import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { Badge, Button, CleanCoreDateInput, DataTable, Empty, Field, Icon, Loading, Modal, Notice } from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { isValidIsoDateString } from '@/shared/lib/clean-core-date-input'
import {
  getFinanceDashboard,
  getFinanceReconciliations,
  resolveFinanceReconciliation,
  type CruiseFinanceRow,
  type FinanceDashboardView,
  type FinanceDateBasis,
  type FinanceReconciliationItem,
  type FinanceReconciliationMetric,
  type FinanceReconciliationsPage,
} from './dashboard-api'
import {
  reportStartYmd,
  cruiseStatusTone,
  formatCompactVnd,
  formatCruiseStatusLabel,
  formatFinanceDateBasisLabel,
  formatReconciliationExceptionLabel,
  formatReconciliationStatusLabel,
  formatSettlementStatusLabel,
  formatVnDateTime,
  formatVnd,
  formatYmdDisplay,
  todayVnYmd,
} from './dashboard-format'
import {
  buildFinanceProfitSummary,
  buildFinanceWaterfallSteps,
  describeReconciliationScope,
  detectReconciliationDrift,
  resolveActiveDatePresetId,
} from './dashboard-logic'
import type { DashboardFinanceActionSummaryPort, DashboardPorts } from './dashboard-ports'
import {
  ActionRow,
  DashboardHeader,
  DashboardTabs,
  FactList,
  KpiTileStrip,
  PaginationControls,
  PriorityAlertStrip,
  ViewToggle,
  type KpiTileEntry,
} from './DashboardPrimitives'
import {
  DonutChart,
  FinanceGroupedColumnChart,
  FinanceWaterfallChart,
} from './DashboardCharts'
import styles from './Dashboard.module.css'

type FinanceTab = 'RECONCILIATION' | 'CRUISES' | 'PARTNERS'
type FinanceCruiseViewMode = 'CHART' | 'WATERFALL' | 'TABLE'

const RECON_METRIC_LABELS: Readonly<Record<FinanceReconciliationMetric, string>> = {
  unallocatedReceiptsVnd: 'Tiền chưa phân bổ',
  overpaymentExcessVnd: 'Phần thu thừa',
  underpaidAmountVnd: 'Khoản thu thiếu',
}

type FinanceDashSnap = {
  reqKey: string
  scopeKey: string
  data: FinanceDashboardView | null
  error: string | null
  staleNotice: string | null
}

type ReconSnap = {
  key: string
  data: FinanceReconciliationsPage | null
  error: string | null
}

export function FinanceOverviewView({ actorId, ports }: { actorId: string; ports?: DashboardPorts }) {
  const navigate = useNavigate()
  const [defaultRange] = useState(() => {
    const toDate = todayVnYmd()
    return { from: reportStartYmd(toDate, 30), to: toDate }
  })

  const [from, setFrom] = useState(defaultRange.from)
  const [to, setTo] = useState(defaultRange.to)
  const [selectedPresetId, setSelectedPresetId] = useState<'7d' | '30d' | 'month' | '90d' | null>('30d')
  const [fromInput, setFromInput] = useState(defaultRange.from)
  const [toInput, setToInput] = useState(defaultRange.to)
  const [fromBlurredIncomplete, setFromBlurredIncomplete] = useState(false)
  const [toBlurredIncomplete, setToBlurredIncomplete] = useState(false)
  const [dateBasis, setDateBasis] = useState<FinanceDateBasis>('PLANNED_DEPARTURE')
  const [statusFilter, setStatusFilter] = useState<'' | 'APPROVED' | 'IN_PROGRESS' | 'COMPLETED'>('')
  const [cruiseIdFilter, setCruiseIdFilter] = useState('')
  const [advancedFiltersOpen, setAdvancedFiltersOpen] = useState(false)
  const [scopeHelpOpen, setScopeHelpOpen] = useState(false)
  const [activeTab, setActiveTab] = useState<FinanceTab>('RECONCILIATION')
  const [cruiseViewMode, setCruiseViewMode] = useState<FinanceCruiseViewMode>('CHART')
  const [reloadTick, setReloadTick] = useState(0)

  const [dashSnap, setDashSnap] = useState<FinanceDashSnap | null>(null)
  const [actionSummarySnap, setActionSummarySnap] = useState<{
    key: string
    data: DashboardFinanceActionSummaryPort | null
    error: string | null
  }>({ key: '', data: null, error: null })
  const actionSummaryReqKey = `${actorId}|${reloadTick}`
  const actionSummary = actionSummarySnap.key === actionSummaryReqKey ? actionSummarySnap.data : null
  const actionSummaryError = actionSummarySnap.key === actionSummaryReqKey ? actionSummarySnap.error : null
  const [knownCruises, setKnownCruises] = useState<ReadonlyArray<{ cruiseId: string; cruiseCode: string }>>([])

  // Reconciliation drilldown state
  const [reconMetric, setReconMetric] = useState<FinanceReconciliationMetric | null>(null)
  const [reconPageNum, setReconPageNum] = useState(0)
  const [reconSize, setReconSize] = useState(10)
  const [reconReloadTick, setReconReloadTick] = useState(0)
  const [reconSnap, setReconSnap] = useState<ReconSnap | null>(null)
  const [resolveTarget, setResolveTarget] = useState<FinanceReconciliationItem | null>(null)
  const [resolveNote, setResolveNote] = useState('')
  const [resolveRefundExecuted, setResolveRefundExecuted] = useState(false)
  const [resolveRefundRef, setResolveRefundRef] = useState('')
  const [resolveBusy, setResolveBusy] = useState(false)
  const [resolveError, setResolveError] = useState<string | null>(null)
  const [resolveSuccess, setResolveSuccess] = useState<string | null>(null)

  const [selectedCruiseRow, setSelectedCruiseRow] = useState<CruiseFinanceRow | null>(null)
  const [cruiseTableQuery, setCruiseTableQuery] = useState('')
  const [cruiseTableSort, setCruiseTableSort] = useState<'DEFAULT' | 'REV_DESC' | 'PROFIT_DESC'>('DEFAULT')
  const [cruiseTablePage, setCruiseTablePage] = useState(0)
  const [cruiseTablePageSize, setCruiseTablePageSize] = useState(8)
  const [partnerQuery, setPartnerQuery] = useState('')
  const [partnerPage, setPartnerPage] = useState(0)
  const [partnerPageSize, setPartnerPageSize] = useState(8)

  const dashSeqRef = useRef(0)
  const reconSeqRef = useRef(0)

  const filterValidationError = useMemo(() => {
    if (fromInput.startsWith('INVALID:') || toInput.startsWith('INVALID:')) {
      return 'Ngày lọc kỳ báo cáo không hợp lệ (định dạng dd/MM/yyyy).'
    }
    if (fromBlurredIncomplete || toBlurredIncomplete) {
      return 'Vui lòng nhập đầy đủ ngày lọc theo định dạng dd/MM/yyyy hoặc xóa trống.'
    }
    if (from && to && from > to) return 'Ngày bắt đầu kỳ không thể lớn hơn ngày kết thúc.'
    return null
  }, [from, fromBlurredIncomplete, fromInput, to, toBlurredIncomplete, toInput])

  const currentScopeKey = `${actorId}|${from}|${to}|${dateBasis}|${statusFilter}|${cruiseIdFilter}`
  const currentReqKey = `${currentScopeKey}|${reloadTick}`

  const loading = !filterValidationError && dashSnap?.reqKey !== currentReqKey
  const data = dashSnap && dashSnap.scopeKey === currentScopeKey ? dashSnap.data : null
  const error = dashSnap?.reqKey === currentReqKey ? dashSnap.error : null
  const staleNotice = dashSnap?.reqKey === currentReqKey ? dashSnap.staleNotice : null

  useEffect(() => {
    if (filterValidationError) return
    const controller = new AbortController()
    const seq = ++dashSeqRef.current

    getFinanceDashboard({
      from: from || undefined,
      to: to || undefined,
      dateBasis,
      status: statusFilter || undefined,
      cruiseId: cruiseIdFilter || undefined,
      signal: controller.signal,
    })
      .then(res => {
        if (controller.signal.aborted || seq !== dashSeqRef.current) return
        setDashSnap({
          reqKey: currentReqKey,
          scopeKey: currentScopeKey,
          data: res,
          error: null,
          staleNotice: null,
        })
        setKnownCruises(prev => {
          const map = new Map(prev.map(c => [c.cruiseId, c]))
          for (const row of res.revenueByCruise) {
            if (!map.has(row.cruiseId)) map.set(row.cruiseId, { cruiseId: row.cruiseId, cruiseCode: row.cruiseCode })
          }
          return [...map.values()]
        })
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== dashSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        const msg = err instanceof CleanCoreApiError ? err.message : 'Không thể tải tổng quan tài chính lúc này.'
        setDashSnap({ reqKey: currentReqKey, scopeKey: currentScopeKey, data: null, error: msg, staleNotice: null })
        setSelectedCruiseRow(null)
        setReconMetric(null)
        setReconSnap(null)
        if (err instanceof CleanCoreApiError && [401, 403].includes(err.status)) setKnownCruises([])
      })

    return () => controller.abort()
  }, [cruiseIdFilter, currentReqKey, currentScopeKey, dateBasis, filterValidationError, from, statusFilter, to])

  useEffect(() => {
    const loadActionSummary = ports?.loadFinanceActionSummary
    if (!loadActionSummary) return
    const controller = new AbortController()
    loadActionSummary(controller.signal)
      .then(summary => {
        if (!controller.signal.aborted) {
          setActionSummarySnap({ key: actionSummaryReqKey, data: summary, error: null })
        }
      })
      .catch(err => {
        if (controller.signal.aborted || (err instanceof CleanCoreApiError && err.kind === 'abort') || (err instanceof DOMException && err.name === 'AbortError')) return
        const msg = err instanceof Error && err.message ? err.message : 'Không thể tải tóm tắt hàng đợi tài chính.'
        setActionSummarySnap({ key: actionSummaryReqKey, data: null, error: msg })
      })
    return () => controller.abort()
  }, [actorId, ports, reloadTick, actionSummaryReqKey])

  const reconKey = reconMetric && !filterValidationError
    ? `${currentScopeKey}|${reconMetric}|${reconPageNum}|${reconSize}|${reconReloadTick}`
    : ''
  const reconLoading = Boolean(reconKey) && reconSnap?.key !== reconKey
  const reconData = reconKey && reconSnap?.key === reconKey ? reconSnap.data : null
  const reconError = reconKey && reconSnap?.key === reconKey ? reconSnap.error : null

  useEffect(() => {
    if (!reconKey || !reconMetric) return
    const controller = new AbortController()
    const seq = ++reconSeqRef.current

    getFinanceReconciliations({
      metric: reconMetric,
      from: from || undefined,
      to: to || undefined,
      dateBasis,
      cruiseId: cruiseIdFilter || undefined,
      status: statusFilter || undefined,
      page: reconPageNum,
      size: reconSize,
      signal: controller.signal,
    })
      .then(res => {
        if (controller.signal.aborted || seq !== reconSeqRef.current) return
        setReconSnap({ key: reconKey, data: res, error: null })
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== reconSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setReconSnap({
          key: reconKey,
          data: null,
          error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách hồ sơ đối soát.',
        })
      })

    return () => controller.abort()
  }, [cruiseIdFilter, dateBasis, from, reconKey, reconMetric, reconPageNum, reconSize, statusFilter, to])

  function openReconMetric(metric: FinanceReconciliationMetric) {
    setReconPageNum(0)
    setResolveTarget(null)
    setResolveError(null)
    setResolveSuccess(null)
    setReconMetric(metric)
  }

  async function handleResolveReconciliation(e: FormEvent) {
    e.preventDefault()
    if (!resolveTarget || resolveBusy) return
    const trimmed = resolveNote.trim()
    if (!trimmed) {
      setResolveError('Vui lòng nhập ghi chú phương án xử lý đối soát.')
      return
    }
    if (resolveTarget.refundRequired && !resolveRefundExecuted) {
      setResolveError('Hồ sơ này yêu cầu xác nhận đã hoàn tiền cho khách trước khi chốt đối soát.')
      return
    }
    setResolveBusy(true)
    setResolveError(null)
    try {
      await resolveFinanceReconciliation({
        reconciliationId: resolveTarget.reconciliationId,
        resolutionNote: trimmed,
        refundExecuted: resolveTarget.refundRequired ? resolveRefundExecuted : undefined,
        refundReference: resolveTarget.refundRequired ? resolveRefundRef : undefined,
      })
      setResolveSuccess(`Đã xử lý và chốt hồ sơ đối soát${resolveTarget.bookingCode ? ` của đơn ${resolveTarget.bookingCode}` : ''}.`)
      setResolveTarget(null)
      setResolveNote('')
      setResolveRefundExecuted(false)
      setResolveRefundRef('')
      setReconReloadTick(t => t + 1)
      setReloadTick(t => t + 1)
    } catch (err) {
      setResolveError(err instanceof CleanCoreApiError ? err.message : 'Không thể chốt xử lý hồ sơ đối soát.')
    } finally {
      setResolveBusy(false)
    }
  }

  const profitSummary = useMemo(() => (data ? buildFinanceProfitSummary(data) : null), [data])

  function findScope(keys: readonly string[]) {
    for (const key of keys) {
      const item = data?.scopes?.[key]
      if (item) return item
    }
    return null
  }

  function metricScope(keys: readonly string[], fallback: string): string {
    const item = findScope(keys)
    if (!item) return fallback
    if (item.scope === 'SYSTEM_WIDE_ALL_TIME') {
      return 'Toàn hệ thống, toàn thời gian (không áp dụng bộ lọc)'
    }
    const names: Record<string, string> = {
      status: 'trạng thái chuyến', cruiseId: 'chuyến', shipId: 'tàu', dateBasis: 'mốc doanh thu', from: 'từ ngày', to: 'đến ngày',
    }
    const ignored = item.ignoredFilters.map(k => Object.hasOwn(names, k) ? names[k] : 'bộ lọc khác')
    const date = formatFinanceDateBasisLabel(item.effectiveDateBasis)
    if (date === 'Theo kỳ truy vấn') return 'Chưa xác định được mốc thời gian của chỉ số này.'
    const scopeNote = item.scope === 'CRUISE_SCOPED_BY_RECONCILIATION_CREATED_AT' ? 'Chỉ trong chuyến đã chọn' : ''
    return [date, scopeNote, ignored.length ? 'Không áp dụng ' + ignored.join(', ') : ''].filter(Boolean).join(' · ')
  }

  const matchedReceiptsScope = findScope(['matchedReceipts', 'matchedReceiptsVnd'])
  const matchedReceiptsIgnoresStatus = !matchedReceiptsScope || matchedReceiptsScope.ignoredFilters.includes('status')
  const matchedScope = metricScope(['matchedReceipts', 'matchedReceiptsVnd'],
    (dateBasis === 'PAYMENT_RECEIVED' ? 'Theo ngày xác minh giao dịch' : 'Theo ngày khởi hành dự kiến')
    + ' · Không lọc trạng thái chuyến')
  const reconScopeText = metricScope(['reconciliations', 'unallocatedReceiptsVnd'], cruiseIdFilter
    ? 'Theo ngày tạo hồ sơ đối soát · Chỉ trong chuyến đã chọn'
    : 'Theo ngày tạo hồ sơ đối soát · Không lọc trạng thái chuyến')

  // Persistent 4-tile KPI Strip above tabs — concise 1-line captions, technical scope notes cleanly in hover tooltips (hint)
  const kpiEntries: readonly KpiTileEntry[] = useMemo(() => {
    if (!data || !profitSummary) return []
    const totalCruises = data.completeCruiseCount + data.incompleteCruiseCount
    const profitCaption = profitSummary.isComplete
      ? totalCruises > 0 ? `Đủ chi phí xác minh (${totalCruises} chuyến)` : 'Chưa có chuyến trong kỳ'
      : data.completeCruiseCount > 0 && data.completedRealizedProfitSubtotalVnd !== null
        ? `Đủ ${data.completeCruiseCount}/${totalCruises} chuyến: ${formatCompactVnd(data.completedRealizedProfitSubtotalVnd)}`
        : `${data.incompleteCruiseCount} chuyến chờ xác minh chi phí`

    return [
      {
        id: 'company-rev',
        icon: 'checkCheck',
        label: 'Doanh thu công ty',
        value: formatCompactVnd(data.companyRevenueVnd),
        caption: `Phòng ${formatCompactVnd(data.roomRevenueVnd)} + Hoa hồng ${formatCompactVnd(data.companyCommissionVnd)}`,
        tone: 'info',
      },
      {
        id: 'matched',
        icon: 'receiptText',
        label: 'Tiền đã khớp',
        value: formatCompactVnd(data.matchedReceiptsVnd),
        caption: `${data.confirmedBookings} đơn · ${data.paidPassengers} khách${statusFilter && matchedReceiptsIgnoresStatus ? ' (gồm mọi trạng thái)' : ''}`,
        hint: matchedScope,
        tone: 'info',
      },
      {
        id: 'unallocated',
        icon: 'wallet',
        label: 'Tiền chưa phân bổ',
        value: formatCompactVnd(data.unallocatedReceiptsVnd),
        caption: data.overpaymentExcessVnd > 0 || data.underpaidAmountVnd > 0
          ? `Thu thừa ${formatCompactVnd(data.overpaymentExcessVnd)} · Thu thiếu ${formatCompactVnd(data.underpaidAmountVnd)}`
          : 'Bấm để kiểm tra hồ sơ đối soát',
        hint: reconScopeText,
        tone: data.unallocatedReceiptsVnd > 0 || data.underpaidAmountVnd > 0 ? 'warning' : 'success',
        onClick: () => openReconMetric('unallocatedReceiptsVnd'),
      },
      {
        id: 'profit',
        icon: 'building2',
        label: 'Lợi nhuận thực tế',
        value: profitSummary.isComplete ? formatCompactVnd(data.realizedProfitVnd) : 'Chưa xác định',
        caption: profitCaption,
        hint: profitSummary.caveat ?? undefined,
        tone: profitSummary.isComplete
          ? (data.realizedProfitVnd !== null && data.realizedProfitVnd < 0 ? 'error' : 'success')
          : 'neutral',
        onClick: () => setActiveTab('CRUISES'),
      },
    ]
  }, [data, matchedReceiptsIgnoresStatus, matchedScope, profitSummary, reconScopeText, statusFilter])

  const dashboardAmountForOpenRecon = useMemo(() => {
    if (!data || !reconMetric) return null
    if (reconMetric === 'unallocatedReceiptsVnd') return data.unallocatedReceiptsVnd
    if (reconMetric === 'overpaymentExcessVnd') return data.overpaymentExcessVnd
    return data.underpaidAmountVnd
  }, [data, reconMetric])

  const reconHasDrift = useMemo(() => {
    if (dashboardAmountForOpenRecon === null || !reconData) return false
    return detectReconciliationDrift(dashboardAmountForOpenRecon, reconData.totalContributionVnd)
  }, [dashboardAmountForOpenRecon, reconData])

  const reconScopeInfo = useMemo(() => (reconData ? describeReconciliationScope(reconData) : null), [reconData])

  const financePresets = useMemo(
    () => [
      { id: '7d' as const, label: '7 ngày', from: reportStartYmd(defaultRange.to, 7), to: defaultRange.to },
      { id: '30d' as const, label: '30 ngày', from: defaultRange.from, to: defaultRange.to },
      { id: 'month' as const, label: 'Tháng này', from: `${defaultRange.to.slice(0, 7)}-01`, to: defaultRange.to },
      { id: '90d' as const, label: '90 ngày', from: reportStartYmd(defaultRange.to, 90), to: defaultRange.to },
    ],
    [defaultRange.from, defaultRange.to],
  )
  const activePresetId = resolveActiveDatePresetId(financePresets, from, to, selectedPresetId)
  const customFilterCount = [
    statusFilter,
    cruiseIdFilter,
    activePresetId === null && (from || to) ? 'customRange' : '',
  ].filter(Boolean).length
  const showAdvanced = advancedFiltersOpen || Boolean(filterValidationError)

  const knownPendingContracts = actionSummary?.pendingContractCount ?? null
  const knownPendingRates = actionSummary?.pendingRateCount ?? null
  const pendingContractsAndRates =
    knownPendingContracts !== null && knownPendingRates !== null
      ? knownPendingContracts + knownPendingRates
      : null
  const knownPendingCostCount = actionSummary?.pendingCostCount ?? null
  const knownOverduePayableVnd = actionSummary?.overdueFinalizedVnd ?? null
  const knownFinalizedOutstandingVnd = actionSummary?.finalizedOutstandingVnd ?? null
  const knownPendingSettlementVnd = actionSummary?.pendingSettlementVnd ?? null
  const totalActionItemsCount =
    (data && (data.unallocatedReceiptsVnd > 0 || data.overpaymentExcessVnd > 0 || data.underpaidAmountVnd > 0) ? 1 : 0)
    + (knownPendingCostCount !== null && knownPendingCostCount > 0 ? 1 : 0)
    + (pendingContractsAndRates !== null && pendingContractsAndRates > 0 ? 1 : 0)
    + (knownOverduePayableVnd !== null && knownOverduePayableVnd > 0 ? 1 : 0)

  const waterfallResult = useMemo(() => (data ? buildFinanceWaterfallSteps(data) : null), [data])
  const effectiveCruiseView: FinanceCruiseViewMode =
    cruiseViewMode === 'WATERFALL' && !waterfallResult?.eligible ? 'CHART' : cruiseViewMode

  return (
    <div className={styles.dashboardRoot}>
      <DashboardHeader
        title="Tổng quan tài chính"
        subtitle={
          <>
            {formatFinanceDateBasisLabel(data?.meta.dateBasis ?? dateBasis)} · Kỳ VN {from ? formatYmdDisplay(from) : 'từ đầu'} – {to ? formatYmdDisplay(to) : 'hiện tại'}
          </>
        }
        meta={data?.meta ?? null}
        staleNotice={staleNotice}
        loading={loading}
        onReload={() => setReloadTick(t => t + 1)}
        primaryAction={
          <Button type="button" tone="primary" autoWidth onClick={() => navigate('/finance/operations')}>
            <span>Chi phí &amp; quyết toán</span>
            <Icon name="chevronRight" size={16} />
          </Button>
        }
      />

      {/* Compact 1-row Filter Bar with collapsible Custom Dates / Status / Cruise */}
      <section className={styles.compactFilterBar} aria-label="Bộ lọc kỳ tài chính">
        <div className={styles.compactFilterPrimary}>
          <div className={styles.presetRow} role="group" aria-label="Chọn nhanh khoảng ngày Việt Nam">
            {financePresets.map(preset => {
              const isActive = activePresetId === preset.id
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={`${styles.presetBtn} ${isActive ? styles.presetBtnActive : ''}`.trim()}
                  aria-pressed={isActive}
                  onClick={() => {
                    setSelectedPresetId(preset.id)
                    setFrom(preset.from)
                    setTo(preset.to)
                    setFromInput(preset.from)
                    setToInput(preset.to)
                    setFromBlurredIncomplete(false)
                    setToBlurredIncomplete(false)
                    setReconPageNum(0)
                    setCruiseTablePage(0)
                    setPartnerPage(0)
                  }}
                >
                  {preset.label}
                </button>
              )
            })}
          </div>

          <div className={styles.compactFilterGroup}>
            <label htmlFor="fin-basis" className={styles.srOnly}>Mốc ngày báo cáo</label>
            <select
              id="fin-basis"
              className={styles.compactSelect}
              value={dateBasis}
              onChange={e => { setDateBasis(e.target.value as FinanceDateBasis); setReconPageNum(0); setCruiseTablePage(0); setPartnerPage(0) }}
            >
              <option value="PLANNED_DEPARTURE">Mốc: Khởi hành dự kiến</option>
              <option value="BOOKING_CREATED">Mốc: Ngày tạo đơn</option>
              <option value="PAYMENT_RECEIVED">Mốc: Ngày xác minh giao dịch</option>
              <option value="ACTUAL_COMPLETION">Mốc: Ngày kết thúc thực tế</option>
            </select>

            <button
              type="button"
              className={`${styles.filterToggleBtn} ${showAdvanced || customFilterCount > 0 ? styles.filterToggleBtnActive : ''}`.trim()}
              aria-expanded={showAdvanced}
              onClick={() => setAdvancedFiltersOpen(v => !v)}
            >
              <span>Tùy chỉnh kỳ &amp; lọc</span>
              {customFilterCount > 0 && <span className={styles.filterCountBadge}>{customFilterCount}</span>}
              <Icon name={showAdvanced ? 'chevronUp' : 'chevronDown'} size={14} />
            </button>

            <button
              type="button"
              className={`${styles.filterToggleBtn} ${scopeHelpOpen ? styles.filterToggleBtnActive : ''}`.trim()}
              aria-expanded={scopeHelpOpen}
              title="Xem quy ước phạm vi và mốc ngày của từng nhóm số liệu"
              onClick={() => setScopeHelpOpen(v => !v)}
            >
              <Icon name="info" size={14} />
              <span>Quy ước số liệu</span>
            </button>
          </div>
        </div>

        {scopeHelpOpen && (
          <div className={styles.scopeHelpBox} role="note">
            <span><strong>Tiền đã khớp:</strong> {matchedScope}</span>
            <span><strong>Đối soát tiền về:</strong> {reconScopeText}</span>
            <span><strong>Phát sinh đối tác:</strong> {metricScope(['cabinAndCommission', 'commissionBySupplier'], 'Đơn xác nhận theo ngày khởi hành dự kiến · Không lọc trạng thái chuyến')}</span>
          </div>
        )}

        {showAdvanced && (
          <div className={styles.advancedFilterPanel}>
            <div className={styles.filterGrid4}>
              <div className={styles.filterField}>
                <label htmlFor="fin-from" className={styles.filterLabel}>Từ ngày (VN)</label>
                <CleanCoreDateInput
                  id="fin-from"
                  emitSentinels
                  className={styles.filterControlCompact}
                  value={fromInput}
                  onChangeIso={next => {
                    setSelectedPresetId(null)
                    setFromInput(next)
                    setFromBlurredIncomplete(false)
                    if (next === '' || isValidIsoDateString(next)) {
                      setFrom(next)
                      setReconPageNum(0)
                      setCruiseTablePage(0)
                      setPartnerPage(0)
                    }
                  }}
                  onBlur={() => {
                    if (fromInput.startsWith('PARTIAL:')) setFromBlurredIncomplete(true)
                  }}
                />
              </div>
              <div className={styles.filterField}>
                <label htmlFor="fin-to" className={styles.filterLabel}>Đến ngày (VN)</label>
                <CleanCoreDateInput
                  id="fin-to"
                  emitSentinels
                  className={styles.filterControlCompact}
                  value={toInput}
                  onChangeIso={next => {
                    setSelectedPresetId(null)
                    setToInput(next)
                    setToBlurredIncomplete(false)
                    if (next === '' || isValidIsoDateString(next)) {
                      setTo(next)
                      setReconPageNum(0)
                      setCruiseTablePage(0)
                      setPartnerPage(0)
                    }
                  }}
                  onBlur={() => {
                    if (toInput.startsWith('PARTIAL:')) setToBlurredIncomplete(true)
                  }}
                />
              </div>
              <div className={styles.filterField}>
                <label htmlFor="fin-status" className={styles.filterLabel}>Trạng thái chuyến</label>
                <select
                  id="fin-status"
                  className={styles.filterControlCompact}
                  value={statusFilter}
                  onChange={e => { setStatusFilter(e.target.value as '' | 'APPROVED' | 'IN_PROGRESS' | 'COMPLETED'); setReconPageNum(0); setCruiseTablePage(0); setPartnerPage(0) }}
                >
                  <option value="">Tất cả trạng thái</option>
                  <option value="APPROVED">Đã phê duyệt</option>
                  <option value="IN_PROGRESS">Đang vận hành</option>
                  <option value="COMPLETED">Đã hoàn thành</option>
                </select>
              </div>
              <div className={styles.filterField}>
                <label htmlFor="fin-cruise" className={styles.filterLabel}>Lọc theo chuyến</label>
                <select
                  id="fin-cruise"
                  className={styles.filterControlCompact}
                  value={cruiseIdFilter}
                  onChange={e => { setCruiseIdFilter(e.target.value); setReconPageNum(0); setCruiseTablePage(0); setPartnerPage(0) }}
                >
                  <option value="">Tất cả chuyến</option>
                  {knownCruises.map(c => (
                    <option key={c.cruiseId} value={c.cruiseId}>{c.cruiseCode}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        )}

        {(statusFilter || cruiseIdFilter || dateBasis !== 'PLANNED_DEPARTURE' || from !== defaultRange.from || to !== defaultRange.to) && (
          <div className={styles.filterActiveRow}>
            <div className={styles.filterChipList}>
              {dateBasis !== 'PLANNED_DEPARTURE' && (
                <button
                  type="button"
                  className={styles.filterChip}
                  onClick={() => { setDateBasis('PLANNED_DEPARTURE'); setReconPageNum(0); setCruiseTablePage(0); setPartnerPage(0) }}
                >
                  <span>{formatFinanceDateBasisLabel(dateBasis)}</span>
                  <span aria-hidden="true">×</span>
                </button>
              )}
              {statusFilter && (
                <button
                  type="button"
                  className={styles.filterChip}
                  onClick={() => { setStatusFilter(''); setReconPageNum(0); setCruiseTablePage(0); setPartnerPage(0) }}
                >
                  <span>Trạng thái: {formatCruiseStatusLabel(statusFilter)}</span>
                  <span aria-hidden="true">×</span>
                </button>
              )}
              {cruiseIdFilter && (
                <button
                  type="button"
                  className={styles.filterChip}
                  onClick={() => { setCruiseIdFilter(''); setReconPageNum(0); setCruiseTablePage(0); setPartnerPage(0) }}
                >
                  <span>Chuyến: {knownCruises.find(c => c.cruiseId === cruiseIdFilter)?.cruiseCode ?? 'Đang lọc'}</span>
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
                setSelectedPresetId('30d')
                setFrom(defaultRange.from)
                setTo(defaultRange.to)
                setFromInput(defaultRange.from)
                setToInput(defaultRange.to)
                setFromBlurredIncomplete(false)
                setToBlurredIncomplete(false)
                setDateBasis('PLANNED_DEPARTURE')
                setStatusFilter('')
                setCruiseIdFilter('')
                setReconPageNum(0)
                setCruiseTablePage(0)
                setPartnerPage(0)
              }}
            >
              Đặt lại bộ lọc
            </Button>
          </div>
        )}
      </section>

      {dateBasis === 'ACTUAL_COMPLETION' && (
        <Notice tone="info" title="Lưu ý mốc ngày chuyến hoàn thành">
          Chỉ tính chuyến đã hoàn thành. Nếu thiếu giờ về thực tế, hệ thống dùng thời điểm cập nhật cuối của chuyến.
        </Notice>
      )}

      {filterValidationError && (
        <Notice tone="error" title="Khoảng ngày lọc chưa hợp lệ">{filterValidationError}</Notice>
      )}

      {error && !data && (
        <Notice tone="error" title="Chưa thể tải dữ liệu tài chính">
          <p style={{ margin: '0 0 10px' }}>{error}</p>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
            Thử lại
          </Button>
        </Notice>
      )}

      {loading && !data ? (
        <Loading label="Đang tổng hợp số liệu tài chính…" />
      ) : data && (
        <>
          {/* Action-First Urgent Strip: Overdue Payables > Unallocated/Underpaid Receipts > Pending Cost/Contract Approvals */}
          {knownOverduePayableVnd !== null && knownOverduePayableVnd > 0 ? (
            <PriorityAlertStrip
              tone="error"
              title={`Có ${formatVnd(knownOverduePayableVnd)} công nợ đối tác đã chốt quá hạn thanh toán`}
              description={`Tổng công nợ đã chốt còn chờ trả: ${knownFinalizedOutstandingVnd !== null ? formatVnd(knownFinalizedOutstandingVnd) : 'chưa tải được'}. Mở mục Công nợ đối tác để ưu tiên chi trả.`}
              primaryLabel="Xem công nợ quá hạn"
              onPrimary={() => navigate('/finance/operations?tab=payables')}
              secondaryAction={data.unallocatedReceiptsVnd > 0 ? (
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => openReconMetric('unallocatedReceiptsVnd')}>
                  Đối soát tiền về
                </Button>
              ) : undefined}
            />
          ) : (data.unallocatedReceiptsVnd > 0 || data.underpaidAmountVnd > 0) ? (
            <PriorityAlertStrip
              tone="warning"
              title={`Cần đối soát dòng tiền: ${formatVnd(data.unallocatedReceiptsVnd)} chưa phân bổ`}
              description={
                data.underpaidAmountVnd > 0
                  ? `Kèm ${formatVnd(data.underpaidAmountVnd)} thu thiếu cần hoàn trả (không nhận bù) và ${formatVnd(data.overpaymentExcessVnd)} thu thừa.`
                  : 'Kiểm tra các giao dịch chuyển khoản chưa khớp đơn hoặc đến muộn để chốt đối soát.'
              }
              primaryLabel="Đối soát ngay"
              onPrimary={() => openReconMetric(data.unallocatedReceiptsVnd > 0 ? 'unallocatedReceiptsVnd' : 'underpaidAmountVnd')}
            />
          ) : knownPendingCostCount !== null && knownPendingCostCount > 0 ? (
            <PriorityAlertStrip
              tone="warning"
              title={`Có ${knownPendingCostCount} khoản chi phí thực tế đang chờ xác minh`}
              description="Xác minh đủ chi phí thực tế giúp chốt chính xác lợi nhuận thực tế của các chuyến đã hoàn thành."
              primaryLabel="Xác minh chi phí"
              onPrimary={() => navigate('/finance/operations?tab=costs')}
            />
          ) : pendingContractsAndRates !== null && pendingContractsAndRates > 0 ? (
            <PriorityAlertStrip
              tone="info"
              title={`Có ${knownPendingContracts} hợp đồng và ${knownPendingRates} đơn giá chờ phê duyệt`}
              description={
                actionSummary?.firstPendingSupplierName
                  ? `Ưu tiên kiểm tra hồ sơ của đối tác ${actionSummary.firstPendingSupplierName}.`
                  : 'Mở mục Hợp đồng và đơn giá để rà soát và phê duyệt.'
              }
              primaryLabel="Duyệt hợp đồng"
              onPrimary={() =>
                navigate(
                  actionSummary?.firstPendingSupplierId
                    ? `/finance/contracts/${actionSummary.firstPendingSupplierId}`
                    : '/finance/contracts',
                )
              }
            />
          ) : null}
          {(actionSummaryError || actionSummary?.partialReason) && (
            <Notice tone="warning" title="Một số chỉ số hàng đợi tài chính toàn hệ thống chưa tải đủ">
              {actionSummaryError ?? actionSummary?.partialReason}
            </Notice>
          )}

          <KpiTileStrip entries={kpiEntries} layout="row4" ariaLabel="Chỉ số tài chính chính" />

          <DashboardTabs<FinanceTab>
            ariaLabel="Nhóm nội dung tài chính"
            activeId={activeTab}
            onChange={setActiveTab}
            items={[
              { id: 'RECONCILIATION', label: 'Việc cần xử lý & Dòng tiền', count: totalActionItemsCount > 0 ? totalActionItemsCount : undefined },
              { id: 'CRUISES', label: 'Kết quả chuyến', count: data.revenueByCruise.length },
              { id: 'PARTNERS', label: 'Đối tác & quyết toán', count: data.commissionBySupplier.length },
            ]}
          />

          {activeTab === 'RECONCILIATION' && (
            <div className={styles.financePairGrid}>
              {/* Action-First 55% Left Column: 4 Real Finance Workstreams */}
              <section className={styles.card} aria-label="Bàn việc tài chính cần xử lý">
                <div className={styles.cardHeader}>
                  <div className={styles.cardTitleGroup}>
                    <h2 className={styles.cardTitle}>Bàn việc tài chính cần xử lý</h2>
                    <p className={styles.cardSubtitle}>4 đầu việc tác nghiệp chính: đối soát tiền về, chi phí, hợp đồng và quyết toán đối tác</p>
                  </div>
                </div>
                <div className={styles.rowList}>
                  <ActionRow
                    compact
                    eyebrow="1 · Đối soát tiền về — Chưa phân bổ"
                    eyebrowTone={data.unallocatedReceiptsVnd > 0 ? 'warning' : 'info'}
                    title={formatVnd(data.unallocatedReceiptsVnd)}
                    subtitle={
                      data.overpaymentExcessVnd > 0 || data.underpaidAmountVnd > 0
                        ? `Thu thừa ${formatCompactVnd(data.overpaymentExcessVnd)} · Thu thiếu ${formatCompactVnd(data.underpaidAmountVnd)} (bấm mở hồ sơ đối soát)`
                        : 'Giao dịch chưa khớp đơn, đến muộn hoặc hủy (chưa tính vào doanh thu).'
                    }
                    badgeLabel={data.unallocatedReceiptsVnd > 0 ? 'Xử lý' : 'Đã sạch'}
                    badgeTone={data.unallocatedReceiptsVnd > 0 ? 'warning' : 'success'}
                    onClick={() => openReconMetric('unallocatedReceiptsVnd')}
                  />
                  {data.overpaymentExcessVnd > 0 && (
                    <ActionRow
                      compact
                      eyebrow="Đối soát tiền về — Thu thừa so với đơn"
                      eyebrowTone="warning"
                      title={formatVnd(data.overpaymentExcessVnd)}
                      subtitle="Phần tiền nhận vượt số tiền kỳ vọng cần đối chiếu hoặc hoàn trả cho khách."
                      badgeLabel="Xử lý"
                      badgeTone="warning"
                      onClick={() => openReconMetric('overpaymentExcessVnd')}
                    />
                  )}
                  {data.underpaidAmountVnd > 0 && (
                    <ActionRow
                      compact
                      eyebrow="Đối soát tiền về — Thu thiếu so với đơn"
                      eyebrowTone="error"
                      title={formatVnd(data.underpaidAmountVnd)}
                      subtitle="Chênh lệch thiếu do khách tự sửa tiền QR (hoàn trả, không nhận bù)."
                      badgeLabel="Xử lý"
                      badgeTone="error"
                      onClick={() => openReconMetric('underpaidAmountVnd')}
                    />
                  )}
                  <ActionRow
                    compact
                    eyebrow="2 · Xác minh chi phí thực tế (toàn hệ thống)"
                    eyebrowTone={knownPendingCostCount !== null && knownPendingCostCount > 0 ? 'warning' : 'info'}
                    title={
                      knownPendingCostCount !== null
                        ? `${knownPendingCostCount} khoản chi phí chờ xác minh`
                        : actionSummary?.costsStatus === 'error' || actionSummaryError
                          ? 'Không tải được hàng đợi chi phí chờ xác minh'
                          : `${data.incompleteCruiseCount} chuyến chưa đủ chi phí xác minh`
                    }
                    subtitle="Xác minh chứng từ chi phí sau chuyến để kết luận lợi nhuận thực tế."
                    badgeLabel={
                      knownPendingCostCount === null
                        ? 'Chưa rõ'
                        : knownPendingCostCount > 0
                          ? 'Xác minh'
                          : 'Xem chi phí'
                    }
                    badgeTone={
                      knownPendingCostCount === null
                        ? 'warning'
                        : knownPendingCostCount > 0
                          ? 'warning'
                          : 'neutral'
                    }
                    onClick={() => navigate('/finance/operations?tab=costs')}
                  />
                  <ActionRow
                    compact
                    eyebrow="3 · Duyệt hợp đồng & đơn giá đối tác (toàn hệ thống)"
                    eyebrowTone={
                      pendingContractsAndRates === null || pendingContractsAndRates > 0 ? 'warning' : 'info'
                    }
                    title={
                      knownPendingContracts !== null && knownPendingRates !== null
                        ? `${knownPendingContracts} hợp đồng · ${knownPendingRates} đơn giá chờ duyệt`
                        : 'Chưa xác minh được tổng hợp đồng & đơn giá chờ duyệt'
                    }
                    subtitle={
                      actionSummary?.firstPendingSupplierName
                        ? `Đối tác chờ xử lý: ${actionSummary.firstPendingSupplierName}`
                        : 'Rà soát hợp đồng dài hạn và đơn giá dịch vụ từ Quản lý dịch vụ.'
                    }
                    badgeLabel={
                      pendingContractsAndRates === null
                        ? 'Chưa rõ'
                        : pendingContractsAndRates > 0
                          ? 'Phê duyệt'
                          : 'Đã sạch'
                    }
                    badgeTone={
                      pendingContractsAndRates === null
                        ? 'warning'
                        : pendingContractsAndRates > 0
                          ? 'warning'
                          : 'success'
                    }
                    onClick={() =>
                      navigate(
                        actionSummary?.firstPendingSupplierId
                          ? `/finance/contracts/${actionSummary.firstPendingSupplierId}`
                          : '/finance/contracts',
                      )
                    }
                  />
                  <ActionRow
                    compact
                    eyebrow="4 · Quyết toán & Công nợ đối tác (toàn hệ thống · VND)"
                    eyebrowTone={
                      knownOverduePayableVnd !== null && knownOverduePayableVnd > 0
                        ? 'error'
                        : knownFinalizedOutstandingVnd === null || knownFinalizedOutstandingVnd > 0
                          ? 'warning'
                          : 'info'
                    }
                    title={
                      knownFinalizedOutstandingVnd !== null
                        ? `${formatVnd(knownFinalizedOutstandingVnd)} đã chốt chờ thanh toán`
                        : 'Chưa tải được tổng công nợ đối tác'
                    }
                    subtitle={
                      knownOverduePayableVnd !== null && knownOverduePayableVnd > 0
                        ? `Trong đó ${formatVnd(knownOverduePayableVnd)} đã quá hạn thanh toán · Chờ lập phiếu: ${knownPendingSettlementVnd !== null ? formatCompactVnd(knownPendingSettlementVnd) : 'Chưa rõ'}`
                        : knownPendingSettlementVnd !== null && knownPendingSettlementVnd > 0
                          ? `Chờ lập/chốt quyết toán: ${formatVnd(knownPendingSettlementVnd)}`
                          : knownFinalizedOutstandingVnd === null
                            ? 'Bấm để mở sổ công nợ đối tác và tải lại dữ liệu.'
                            : 'Theo dõi phiếu quyết toán đối tác dịch vụ và đội nhân sự.'
                    }
                    badgeLabel={
                      knownOverduePayableVnd !== null && knownOverduePayableVnd > 0
                        ? 'Quá hạn'
                        : knownFinalizedOutstandingVnd === null
                          ? 'Chưa rõ'
                          : knownFinalizedOutstandingVnd > 0
                            ? 'Chờ trả'
                            : 'Xem'
                    }
                    badgeTone={
                      knownOverduePayableVnd !== null && knownOverduePayableVnd > 0
                        ? 'error'
                        : knownFinalizedOutstandingVnd === null || knownFinalizedOutstandingVnd > 0
                          ? 'warning'
                          : 'neutral'
                    }
                    onClick={() => navigate('/finance/operations?tab=payables')}
                  />
                </div>
              </section>

              {/* Supporting 45% Right Column: Confirmed Booking Revenue Composition */}
              <section className={styles.card} aria-label="Cơ cấu giá trị đặt chỗ đã xác nhận">
                <div className={styles.cardHeader}>
                  <div className={styles.cardTitleGroup}>
                    <h2 className={styles.cardTitle}>Cơ cấu giá trị đặt chỗ</h2>
                    <p className={styles.cardSubtitle}>
                      {data.confirmedBookings} đơn · {data.paidPassengers} khách · {data.soldCabins} phòng đã bán
                    </p>
                  </div>
                  <strong>{formatVnd(data.confirmedBookingValueVnd)}</strong>
                </div>
                <div className={styles.cardBody}>
                  <DonutChart
                    hideHeader
                    hideInsight
                    title="Cơ cấu giá trị đặt chỗ"
                    unit="Đơn vị: VNĐ"
                    centerValue={formatCompactVnd(data.confirmedBookingValueVnd)}
                    centerLabel="tổng đặt chỗ"
                    ariaLabel="Biểu đồ tròn cơ cấu giá trị đặt chỗ đã xác nhận"
                    slices={[
                      {
                        id: 'room',
                        label: 'Doanh thu phòng (công ty)',
                        value: data.roomRevenueVnd,
                        formattedValue: formatVnd(data.roomRevenueVnd),
                        tone: 'navy',
                      },
                      {
                        id: 'commission',
                        label: 'Hoa hồng công ty từ gói',
                        value: data.companyCommissionVnd,
                        formattedValue: formatVnd(data.companyCommissionVnd),
                        tone: 'gold',
                      },
                      {
                        id: 'supplier-part',
                        label: 'Phần phải trả đối tác dịch vụ',
                        value: data.commercialSupplierPayableVnd,
                        formattedValue: formatVnd(data.commercialSupplierPayableVnd),
                        tone: 'muted',
                      },
                    ]}
                  />
                </div>
                <div className={styles.summaryFooter}>
                  <span className={styles.tableCellSub}>Phải trả thuê đội nhân sự (ngoài đơn đặt)</span>
                  <strong>{formatVnd(data.crewSupplierPayableVnd)}</strong>
                </div>
              </section>
            </div>
          )}

          {activeTab === 'CRUISES' && waterfallResult && (
            <>
              {profitSummary?.caveat && (
                <Notice tone="warning" title="Chưa thể kết luận lợi nhuận thực tế cả kỳ">
                  {profitSummary.caveat}
                </Notice>
              )}

              {/* Full-width single-mode card (never cramps wide SVG column chart into 50% width!) */}
              <section className={styles.card} aria-label="Kết quả tài chính theo chuyến">
                <div className={styles.cardHeader}>
                  <div className={styles.cardTitleGroup}>
                    <h2 className={styles.cardTitle}>
                      {effectiveCruiseView === 'WATERFALL'
                        ? 'Cấu thành lợi nhuận thực tế cả kỳ'
                        : effectiveCruiseView === 'CHART'
                          ? 'So sánh doanh thu, chi phí & lợi nhuận theo chuyến'
                          : 'Bảng kết quả tài chính theo chuyến'}
                    </h2>
                    <p className={styles.cardSubtitle}>
                      {formatFinanceDateBasisLabel(data.meta.dateBasis ?? dateBasis)} · Chi phí dự toán tách riêng với chi phí thực tế đã xác minh
                    </p>
                  </div>
                  <ViewToggle<FinanceCruiseViewMode>
                    ariaLabel="Chế độ xem kết quả tài chính theo chuyến"
                    activeId={effectiveCruiseView}
                    onChange={setCruiseViewMode}
                    items={[
                      { id: 'CHART', label: 'Biểu đồ chuyến' },
                      ...(waterfallResult.eligible ? [{ id: 'WATERFALL' as const, label: 'Thác nước' }] : []),
                      { id: 'TABLE', label: `Bảng (${data.revenueByCruise.length})` },
                    ]}
                  />
                </div>

                {effectiveCruiseView === 'WATERFALL' && (
                  <div className={styles.cardBody}>
                    <FinanceWaterfallChart result={waterfallResult} />
                  </div>
                )}

                {effectiveCruiseView === 'CHART' && (
                  <div className={styles.cardBody}>
                    {data.revenueByCruise.length === 0 ? (
                      <Empty title="Chưa có chuyến phát sinh trong kỳ lọc">
                        Thử mở rộng khoảng ngày hoặc đổi mốc ngày để xem dữ liệu các chuyến khác.
                      </Empty>
                    ) : (
                      <FinanceGroupedColumnChart
                        rows={data.revenueByCruise}
                        onSelectCruise={row => setSelectedCruiseRow(row)}
                      />
                    )}
                  </div>
                )}

                {effectiveCruiseView === 'TABLE' && (
                  <>
                    {data.revenueByCruise.length > 0 && (
                      <div className={styles.filterInlineBar}>
                        <div className={styles.filterField} style={{ maxWidth: 260 }}>
                          <label htmlFor="fin-cruise-q" className={styles.filterLabel}>Tìm mã chuyến</label>
                          <input
                            id="fin-cruise-q"
                            type="search"
                            className={styles.filterControlCompact}
                            placeholder="Nhập mã chuyến…"
                            value={cruiseTableQuery}
                            onChange={e => { setCruiseTableQuery(e.target.value); setCruiseTablePage(0) }}
                          />
                        </div>
                        <div className={styles.filterFieldCompact} style={{ maxWidth: 210 }}>
                          <label htmlFor="fin-cruise-sort" className={styles.filterLabel}>Sắp xếp</label>
                          <select
                            id="fin-cruise-sort"
                            className={styles.filterControlCompact}
                            value={cruiseTableSort}
                            onChange={e => { setCruiseTableSort(e.target.value as 'DEFAULT' | 'REV_DESC' | 'PROFIT_DESC'); setCruiseTablePage(0) }}
                          >
                            <option value="DEFAULT">Mặc định</option>
                            <option value="REV_DESC">Doanh thu phòng cao nhất</option>
                            <option value="PROFIT_DESC">Lợi nhuận thực tế cao nhất</option>
                          </select>
                        </div>
                        <div className={styles.filterFieldCompact} style={{ flex: '0 0 148px' }}>
                          <label htmlFor="fin-cruise-size" className={styles.filterLabel}>Hiển thị</label>
                          <select
                            id="fin-cruise-size"
                            className={styles.filterControlCompact}
                            value={cruiseTablePageSize}
                            onChange={e => { setCruiseTablePageSize(Number(e.target.value)); setCruiseTablePage(0) }}
                          >
                            {[8, 15, 30].map(n => <option key={n} value={n}>{n} dòng/trang</option>)}
                          </select>
                        </div>
                      </div>
                    )}

                    {(() => {
                      const kw = cruiseTableQuery.trim().toLowerCase()
                      const baseRows = kw
                        ? data.revenueByCruise.filter(r => r.cruiseCode.toLowerCase().includes(kw))
                        : data.revenueByCruise
                      const sortedRows = cruiseTableSort === 'REV_DESC'
                        ? [...baseRows].sort((a, b) => b.roomRevenueVnd - a.roomRevenueVnd)
                        : cruiseTableSort === 'PROFIT_DESC'
                          ? [...baseRows].sort((a, b) => (b.actualProfitVnd ?? -Infinity) - (a.actualProfitVnd ?? -Infinity))
                          : baseRows
                      const totalPages = Math.max(1, Math.ceil(sortedRows.length / cruiseTablePageSize))
                      const safePage = Math.min(cruiseTablePage, totalPages - 1)
                      const pagedRows = sortedRows.slice(safePage * cruiseTablePageSize, (safePage + 1) * cruiseTablePageSize)

                      if (sortedRows.length === 0) {
                        return (
                          <div className={styles.cardBody}>
                            <Empty title={data.revenueByCruise.length === 0 ? 'Chưa có chuyến phát sinh trong kỳ lọc' : 'Không tìm thấy chuyến khớp từ khóa'}>
                              {data.revenueByCruise.length === 0
                                ? 'Thử mở rộng khoảng ngày hoặc đổi mốc ngày để xem dữ liệu các chuyến khác.'
                                : 'Thử xóa từ khóa tìm kiếm để xem toàn bộ chuyến trong kỳ.'}
                            </Empty>
                          </div>
                        )
                      }
                      return (
                        <>
                          <DataTable
                            label="Bảng kết quả tài chính theo chuyến"
                            numericColumns={[2, 3, 4, 5, 6]}
                            compact
                            stickyLastColumn
                            headers={['Chuyến', 'Trạng thái', 'Doanh thu phòng', 'Hoa hồng', 'Chi phí dự toán', 'Chi phí xác minh', 'Lợi nhuận thực tế', 'Thao tác']}
                          >
                            {pagedRows.map(row => (
                              <tr key={row.cruiseId}>
                                <td style={{ whiteSpace: 'nowrap' }}>
                                  <strong>{row.cruiseCode}</strong>
                                  <div className={styles.tableCellSub}>{row.confirmedBookings} đơn · {row.paidPassengers} khách</div>
                                </td>
                                <td>
                                  <Badge label={formatCruiseStatusLabel(row.status)} tone={cruiseStatusTone(row.status)} />
                                </td>
                                <td className={styles.numericCell}>{formatVnd(row.roomRevenueVnd)}</td>
                                <td className={styles.numericCell}>{formatVnd(row.companyCommissionVnd)}</td>
                                <td className={styles.numericCell}>{formatVnd(row.estimatedCostVnd)}</td>
                                <td className={styles.numericCell}>
                                  {row.verifiedActualCostVnd !== null
                                    ? formatVnd(row.verifiedActualCostVnd)
                                    : <Badge label="Chờ xác minh đủ" tone="warning" />}
                                </td>
                                <td className={styles.numericCell}>
                                  {row.actualProfitVnd !== null ? (
                                    <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                                      <strong style={row.actualProfitVnd < 0 ? { color: 'var(--danger, #b42318)' } : undefined}>
                                        {formatVnd(row.actualProfitVnd)}
                                      </strong>
                                      {row.actualProfitVnd < 0 && <Badge label="Lỗ thực tế" tone="error" />}
                                    </div>
                                  ) : (
                                    <span className={styles.tableCellSub}>Chưa xác định</span>
                                  )}
                                </td>
                                <td>
                                  <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setSelectedCruiseRow(row)}>
                                    <Icon name="eye" size={14} />
                                    <span>Chi tiết</span>
                                  </Button>
                                </td>
                              </tr>
                            ))}
                          </DataTable>
                          {sortedRows.length > cruiseTablePageSize && (
                            <PaginationControls
                              page={safePage}
                              size={cruiseTablePageSize}
                              totalElements={sortedRows.length}
                              loading={false}
                              onPageChange={setCruiseTablePage}
                            />
                          )}
                        </>
                      )
                    })()}
                  </>
                )}

                {profitSummary && (
                  <div className={styles.summaryFooter}>
                    <div>
                      <strong>
                        {data.realizedProfitVnd !== null
                          ? 'Lợi nhuận thực tế cả kỳ'
                          : data.completeCruiseCount > 0
                            ? `Lợi nhuận ${data.completeCruiseCount} chuyến đã đủ dữ liệu`
                            : 'Lợi nhuận thực tế'}
                      </strong>
                      {data.incompleteCruiseCount > 0 && (
                        <div className={styles.tableCellSub}>
                          Còn {data.incompleteCruiseCount} chuyến chưa đủ dữ liệu chi phí thực tế hoặc chưa hoàn thành.
                        </div>
                      )}
                    </div>
                    <strong className={styles.summaryFooterStrong}>
                      {data.realizedProfitVnd !== null
                        ? formatVnd(data.realizedProfitVnd)
                        : data.completedRealizedProfitSubtotalVnd !== null
                          ? formatVnd(data.completedRealizedProfitSubtotalVnd)
                          : 'Chưa xác định'}
                    </strong>
                  </div>
                )}
              </section>
            </>
          )}

          {activeTab === 'PARTNERS' && (() => {
            const totalCruises = data.completeCruiseCount + data.incompleteCruiseCount
            const formatVerifiedCost = (fullVal: number | null, subtotalVal: number | null | undefined) => {
              if (fullVal !== null) return formatVnd(fullVal)
              if (subtotalVal !== null && subtotalVal !== undefined && data.completeCruiseCount > 0) {
                return `${formatCompactVnd(subtotalVal)} (${data.completeCruiseCount}/${totalCruises} chuyến)`
              }
              if (data.completeCruiseCount > 0) {
                return `Chờ đủ kỳ (${data.completeCruiseCount}/${totalCruises})`
              }
              return 'Chưa xác định'
            }
            const settlementEntries = Object.entries(data.settlementStatusCounts)
            return (
              <div style={{ display: 'grid', gap: 16 }}>
                {/* Compact Full-Width Cost & Settlement Summary Strip */}
                <section className={styles.card} aria-label="Tổng hợp chi phí và phiếu quyết toán">
                  <div className={styles.cardHeader}>
                    <div className={styles.cardTitleGroup}>
                      <h2 className={styles.cardTitle}>Chi phí xác minh &amp; phiếu quyết toán</h2>
                      <p className={styles.cardSubtitle}>
                        Tách dự toán với chi phí xác minh · Đếm phiếu: {metricScope(['statusCounters', 'settlementStatusCounts'], 'Toàn hệ thống')}
                      </p>
                    </div>
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/finance/contracts')}>
                      Hợp đồng &amp; đơn giá
                    </Button>
                  </div>
                  <div className={styles.cardBody}>
                    <div className={styles.metricPillRow}>
                      <span className={styles.metricPill}>
                        <span className={styles.metricPillLabel}>CP quản lý (dự toán / xác minh):</span>
                        <strong>{formatCompactVnd(data.estimatedManagementCostVnd)}</strong>
                        <span>/</span>
                        <strong>{formatVerifiedCost(data.verifiedManagementCostVnd, data.verifiedManagementCostSubtotalVnd)}</strong>
                      </span>
                      <span className={styles.metricPill}>
                        <span className={styles.metricPillLabel}>CP vận hành (dự toán / xác minh):</span>
                        <strong>{formatCompactVnd(data.estimatedOperatingCostVnd)}</strong>
                        <span>/</span>
                        <strong>{formatVerifiedCost(data.verifiedOperatingCostVnd, data.verifiedOperatingCostSubtotalVnd)}</strong>
                      </span>
                      <span className={styles.metricPill}>
                        <span className={styles.metricPillLabel}>Thuê đội nhân sự:</span>
                        <strong>{formatVnd(data.crewSupplierPayableVnd)}</strong>
                      </span>
                    </div>
                    {settlementEntries.length > 0 && (
                      <div className={styles.metricPillRow}>
                        <span className={styles.inlineStatusLabel}>Phiếu quyết toán:</span>
                        {settlementEntries.map(([k, v]) => (
                          <Badge key={k} label={`${formatSettlementStatusLabel(k)}: ${v}`} tone="neutral" />
                        ))}
                      </div>
                    )}
                  </div>
                </section>

                {/* Full-Width Partner Commission & Payable Table */}
                <section className={styles.card} aria-label="Hoa hồng và phải trả theo đối tác">
                  <div className={styles.cardHeader}>
                    <div className={styles.cardTitleGroup}>
                      <h2 className={styles.cardTitle}>Phát sinh theo đối tác cung ứng</h2>
                      <p className={styles.cardSubtitle}>
                        {metricScope(['cabinAndCommission', 'commissionBySupplier'], 'Đơn xác nhận theo ngày khởi hành dự kiến · Không lọc trạng thái chuyến')}
                      </p>
                    </div>
                    <span className={styles.chartUnit}>{data.commissionBySupplier.length} đối tác</span>
                  </div>

                  {data.commissionBySupplier.length > 4 && (
                    <div className={styles.filterInlineBar}>
                      <div className={styles.filterField} style={{ maxWidth: 300 }}>
                        <label htmlFor="fin-partner-q" className={styles.filterLabel}>Tìm đối tác</label>
                        <input
                          id="fin-partner-q"
                          type="search"
                          className={styles.filterControlCompact}
                          placeholder="Nhập tên đối tác…"
                          value={partnerQuery}
                          onChange={e => { setPartnerQuery(e.target.value); setPartnerPage(0) }}
                        />
                      </div>
                      <div className={styles.filterFieldCompact} style={{ flex: '0 0 148px' }}>
                        <label htmlFor="fin-partner-size" className={styles.filterLabel}>Hiển thị</label>
                        <select
                          id="fin-partner-size"
                          className={styles.filterControlCompact}
                          value={partnerPageSize}
                          onChange={e => { setPartnerPageSize(Number(e.target.value)); setPartnerPage(0) }}
                        >
                          {[8, 15, 30].map(n => <option key={n} value={n}>{n} dòng/trang</option>)}
                        </select>
                      </div>
                    </div>
                  )}

                  {(() => {
                    const kw = partnerQuery.trim().toLowerCase()
                    const list = kw
                      ? data.commissionBySupplier.filter(s => s.supplierName.toLowerCase().includes(kw))
                      : data.commissionBySupplier
                    const totalPages = Math.max(1, Math.ceil(list.length / partnerPageSize))
                    const safePage = Math.min(partnerPage, totalPages - 1)
                    const pagedPartners = list.slice(safePage * partnerPageSize, (safePage + 1) * partnerPageSize)

                    if (list.length === 0) {
                      return (
                        <div className={styles.cardBody}>
                          <Empty title={data.commissionBySupplier.length === 0 ? 'Chưa có phát sinh đối tác dịch vụ trong kỳ' : 'Không tìm thấy đối tác khớp từ khóa'}>
                            {data.commissionBySupplier.length === 0
                              ? 'Vẫn có thể quản lý hợp đồng và đơn giá tại mục Hợp đồng và đơn giá.'
                              : 'Thử xóa từ khóa tìm kiếm để xem toàn bộ đối tác.'}
                          </Empty>
                        </div>
                      )
                    }
                    return (
                      <>
                        <DataTable
                          label="Bảng hoa hồng và phải trả theo đối tác"
                          numericColumns={[1, 2, 3]}
                          compact
                          headers={['Đối tác', 'Giá trị dịch vụ', 'Hoa hồng công ty', 'Phải trả đối tác']}
                        >
                          {pagedPartners.map(s => (
                            <tr key={s.supplierId}>
                              <td>
                                <button
                                  type="button"
                                  className={styles.inlineLinkBtn}
                                  onClick={() => navigate(`/finance/contracts/${s.supplierId}`)}
                                >
                                  <span>{s.supplierName}</span>
                                  <Icon name="chevronRight" size={14} />
                                </button>
                              </td>
                              <td className={styles.numericCell}>{formatVnd(s.grossVnd)}</td>
                              <td className={styles.numericCell}>{formatVnd(s.commissionVnd)}</td>
                              <td className={styles.numericCell}><strong>{formatVnd(s.payableVnd)}</strong></td>
                            </tr>
                          ))}
                        </DataTable>
                        {list.length > partnerPageSize && (
                          <PaginationControls
                            page={safePage}
                            size={partnerPageSize}
                            totalElements={list.length}
                            loading={false}
                            onPageChange={setPartnerPage}
                          />
                        )}
                      </>
                    )
                  })()}
                </section>
              </div>
            )
          })()}
        </>
      )}

      {reconMetric && (
        <Modal
          variant="drawer"
          large
          protectChanges={Boolean(resolveTarget)}
          title={RECON_METRIC_LABELS[reconMetric]}
          description={reconScopeInfo?.scopeLabel ?? reconScopeText}
          onClose={() => { if (!resolveBusy) { setReconMetric(null); setResolveTarget(null) } }}
          busy={resolveBusy}
          footer={
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10, width: '100%' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <label htmlFor="recon-page-size" className={styles.filterLabel}>Số dòng/trang</label>
                <select
                  id="recon-page-size"
                  data-no-dirty
                  className={styles.filterControl}
                  style={{ minHeight: 36, width: 'auto' }}
                  value={reconSize}
                  onChange={e => { setReconSize(Number(e.target.value)); setReconPageNum(0) }}
                >
                  {[10, 20, 50].map(n => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={resolveBusy} onClick={() => { setReconMetric(null); setResolveTarget(null) }}>
                Đóng
              </Button>
            </div>
          }
        >
          <div className={styles.drawerBody}>
            <Notice tone="info" title="Phạm vi áp dụng của danh sách đối soát">
              {reconScopeInfo?.ignoredNote ?? 'Tính theo ngày tạo hồ sơ đối soát; lọc tàu, trạng thái chuyến và mốc ngày doanh thu không áp dụng.'}
            </Notice>

            {reconMetric === 'underpaidAmountVnd' && (
              <Notice tone="warning" title="Quy tắc đối soát chuyển thiếu (không áp dụng chuyển bù)">
                Mã VietQR luôn điền chính xác toàn bộ số tiền đơn; ngoại lệ chuyển thiếu chỉ phát sinh khi khách tự sửa số tiền khi chuyển khoản. Do hệ thống không áp dụng thanh toán nhiều lần/chuyển bù, khoản tiền chuyển thiếu không thể xác nhận đơn và cần hoàn trả lại cho khách.
              </Notice>
            )}

            {reconHasDrift && reconData && dashboardAmountForOpenRecon !== null && (
              <Notice tone="warning" title="Số tổng quan và chi tiết vừa có thay đổi">
                <p style={{ margin: '0 0 8px' }}>
                  Ô tổng quan hiển thị <strong>{formatVnd(dashboardAmountForOpenRecon)}</strong>, trong khi tổng đóng góp hiện tại của danh sách đối soát là <strong>{formatVnd(reconData.totalContributionVnd)}</strong>. Vui lòng tải lại cả hai để đối chiếu cùng thời điểm.
                </p>
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  onClick={() => {
                    setReloadTick(t => t + 1)
                    setReconReloadTick(t => t + 1)
                  }}
                >
                  Tải lại cả tổng quan và đối soát
                </Button>
              </Notice>
            )}

            {reconLoading && <Loading label="Đang tải danh sách hồ sơ đối soát…" />}

            {reconError && (
              <Notice tone="error" title="Chưa thể tải hồ sơ đối soát">
                <p style={{ margin: '0 0 8px' }}>{reconError}</p>
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReconReloadTick(t => t + 1)}>
                  Thử lại
                </Button>
              </Notice>
            )}

            {!reconLoading && reconData && (
              <>
                <FactList
                  items={[
                    { term: 'Số hồ sơ đối soát', value: `${reconData.totalElements} hồ sơ` },
                    { term: 'Tổng phần đóng góp vào chỉ số này', value: formatVnd(reconData.totalContributionVnd) },
                    { term: 'Phạm vi áp dụng', value: reconScopeInfo?.scopeLabel ?? reconData.appliedScope },
                  ]}
                />

                {resolveSuccess && <Notice tone="success" title="Đã xử lý đối soát">{resolveSuccess}</Notice>}

                {resolveTarget && (
                  <form
                    onSubmit={handleResolveReconciliation}
                    noValidate
                    style={{
                      display: 'grid',
                      gap: 10,
                      padding: 14,
                      borderRadius: 10,
                      border: '1px solid var(--border-soft, #d5e0e4)',
                      background: 'var(--surface-warm, #f3ebdd)',
                    }}
                  >
                    <strong>
                      Xử lý &amp; chốt hồ sơ đối soát — {formatReconciliationExceptionLabel(resolveTarget.exceptionType)}
                      {resolveTarget.bookingCode ? ` (Đơn ${resolveTarget.bookingCode})` : ''}
                    </strong>
                    {resolveError && <Notice tone="error" title="Chưa thể chốt xử lý">{resolveError}</Notice>}
                    {resolveTarget.refundRequired && (
                      <Notice tone="warning" title="Bắt buộc xác nhận đã hoàn tiền">
                        Hồ sơ này có phần tiền cần hoàn trả cho khách (nhận {formatVnd(resolveTarget.receivedAmountVnd)}). Vui lòng hoàn tiền ngoài hệ thống và xác nhận trước khi chốt.
                      </Notice>
                    )}
                    <Field htmlFor="fin-recon-resolve-note" label="Ghi chú phương án xử lý (bắt buộc) *">
                      <textarea
                        id="fin-recon-resolve-note"
                        rows={3}
                        maxLength={1000}
                        value={resolveNote}
                        onChange={e => { setResolveNote(e.target.value); if (resolveError) setResolveError(null) }}
                        placeholder="Ghi rõ căn cứ đối soát ngân hàng hoặc chứng từ hoàn tiền…"
                        disabled={resolveBusy}
                      />
                    </Field>
                    {resolveTarget.refundRequired && (
                      <>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                          <input
                            type="checkbox"
                            checked={resolveRefundExecuted}
                            onChange={e => setResolveRefundExecuted(e.target.checked)}
                            disabled={resolveBusy}
                          />
                          <span>Tôi xác nhận đã thực hiện hoàn tiền cho khách hàng *</span>
                        </label>
                        <Field htmlFor="fin-recon-refund-ref" label="Mã giao dịch / chứng từ hoàn tiền (tùy chọn)">
                          <input
                            id="fin-recon-refund-ref"
                            type="text"
                            maxLength={200}
                            value={resolveRefundRef}
                            onChange={e => setResolveRefundRef(e.target.value)}
                            placeholder="VD: UNC-REFUND-2026-001"
                            disabled={resolveBusy}
                          />
                        </Field>
                      </>
                    )}
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <Button type="submit" tone="primary" size="compact" autoWidth busy={resolveBusy}>
                        Xác nhận chốt đối soát
                      </Button>
                      <Button type="button" tone="secondary" size="compact" autoWidth disabled={resolveBusy} onClick={() => { setResolveTarget(null); setResolveError(null) }}>
                        Hủy
                      </Button>
                    </div>
                  </form>
                )}

                {reconData.items.length === 0 ? (
                  <Empty title="Không có hồ sơ đối soát thuộc chỉ số này">
                    Chưa có hồ sơ ngoại lệ nào trong phạm vi ngày tạo đã chọn.
                  </Empty>
                ) : (
                  <DataTable
                    label={`Danh sách ${RECON_METRIC_LABELS[reconMetric]}`}
                    numericColumns={[2, 3, 4]}
                    compact
                    stickyLastColumn
                    headers={['Thời điểm tạo & tham chiếu', 'Ngoại lệ & trạng thái', 'Phần đóng góp', 'Tiền nhận', 'Kỳ vọng', 'Thao tác']}
                  >
                    {reconData.items.map(item => (
                      <tr key={item.reconciliationId}>
                        <td>
                          <div className={styles.tableCellStack}>
                            <span>{formatVnDateTime(item.createdAt)}</span>
                            <span className={styles.tableCellSub}>
                              {[
                                item.bookingCode ? `Đơn ${item.bookingCode}` : 'Chưa gắn đơn',
                                item.cruiseCode ? `Chuyến ${item.cruiseCode}` : null,
                                item.providerEventExternalId ? `Tham chiếu ${item.providerEventExternalId}` : null,
                              ].filter(Boolean).join(' · ')}
                            </span>
                          </div>
                        </td>
                        <td>
                          <div className={styles.tableCellStack}>
                            <span>{formatReconciliationExceptionLabel(item.exceptionType)}</span>
                            <span className={styles.tableCellSub}>
                              {formatReconciliationStatusLabel(item.status)}
                              {item.refundRequired
                                ? item.exceptionType === 'UNDERPAID'
                                  ? ' · Cần hoàn lại khoản đã chuyển (không nhận bù)'
                                  : ' · Cần hoàn tiền'
                                : ''}
                            </span>
                            {item.resolutionNote && (
                              <span className={styles.tableCellSub}>Ghi chú xử lý: {item.resolutionNote}</span>
                            )}
                          </div>
                        </td>
                        <td className={styles.numericCell}><strong>{formatVnd(item.contributionVnd)}</strong></td>
                        <td className={styles.numericCell}>{formatVnd(item.receivedAmountVnd)}</td>
                        <td className={styles.numericCell}>{item.expectedAmountVnd !== null ? formatVnd(item.expectedAmountVnd) : 'Chưa xác định'}</td>
                        <td>
                          {item.status !== 'RESOLVED' ? (
                            <Button
                              type="button"
                              tone="secondary"
                              size="compact"
                              autoWidth
                              disabled={resolveBusy}
                              onClick={() => {
                                setResolveTarget(item)
                                setResolveNote('')
                                setResolveRefundExecuted(false)
                                setResolveRefundRef('')
                                setResolveError(null)
                                setResolveSuccess(null)
                              }}
                            >
                              Xử lý
                            </Button>
                          ) : (
                            <span className={styles.tableCellSub}>Đã chốt</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </DataTable>
                )}

                <PaginationControls
                  page={reconData.page}
                  size={reconData.size}
                  totalElements={reconData.totalElements}
                  loading={reconLoading}
                  onPageChange={nextPage => setReconPageNum(nextPage)}
                />
              </>
            )}
          </div>
        </Modal>
      )}

      {data && selectedCruiseRow && (
        <Modal
          variant="drawer"
          protectChanges={false}
          title={`Kết quả chuyến ${selectedCruiseRow.cruiseCode}`}
          description={formatCruiseStatusLabel(selectedCruiseRow.status)}
          onClose={() => setSelectedCruiseRow(null)}
          footer={
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10, width: '100%' }}>
              <Button type="button" tone="secondary" autoWidth onClick={() => setSelectedCruiseRow(null)}>
                Đóng
              </Button>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <Button
                  type="button"
                  tone="secondary"
                  autoWidth
                  onClick={() => {
                    const targetTab = selectedCruiseRow.verifiedActualCostVnd === null ? 'costs' : 'settlements'
                    const cid = selectedCruiseRow.cruiseId
                    const code = selectedCruiseRow.cruiseCode
                    setSelectedCruiseRow(null)
                    navigate(
                      `/finance/operations?tab=${targetTab}&cruiseId=${encodeURIComponent(cid)}&cruiseCode=${encodeURIComponent(code)}`,
                    )
                  }}
                >
                  Chi phí &amp; quyết toán
                </Button>
                <Button
                  type="button"
                  tone="primary"
                  autoWidth
                  onClick={() => {
                    const id = selectedCruiseRow.cruiseId
                    setSelectedCruiseRow(null)
                    setCruiseIdFilter(id)
                    openReconMetric('unallocatedReceiptsVnd')
                  }}
                >
                  Xem đối soát của chuyến này
                </Button>
              </div>
            </div>
          }
        >
          <div className={styles.drawerBody}>
            {selectedCruiseRow.actualProfitVnd === null && (
              <Notice tone="warning" title="Chưa thể kết luận lợi nhuận thực tế chuyến này">
                Chuyến cần ở trạng thái hoàn thành và xác minh đầy đủ các hạng mục chi phí bắt buộc trước khi tính lợi nhuận thực tế.
              </Notice>
            )}
            <FactList
              items={[
                { term: 'Đơn đặt chỗ xác nhận', value: `${selectedCruiseRow.confirmedBookings} đơn (${selectedCruiseRow.paidPassengers} khách)` },
                { term: 'Doanh thu phòng', value: formatVnd(selectedCruiseRow.roomRevenueVnd) },
                { term: 'Tổng giá trị gói dịch vụ', value: formatVnd(selectedCruiseRow.packageGrossVnd) },
                { term: 'Hoa hồng công ty', value: formatVnd(selectedCruiseRow.companyCommissionVnd) },
                { term: 'Tổng doanh thu công ty', value: formatVnd(selectedCruiseRow.companyRevenueVnd) },
                { term: 'Chi phí dự toán', value: formatVnd(selectedCruiseRow.estimatedCostVnd) },
                { term: 'Chi phí thực tế đã xác minh', value: formatVnd(selectedCruiseRow.verifiedActualCostVnd) },
                { term: 'Lợi nhuận thực tế', value: formatVnd(selectedCruiseRow.actualProfitVnd) },
              ]}
            />
          </div>
        </Modal>
      )}
    </div>
  )
}
