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
  formatPercent,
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
import {
  ActionRow,
  DashboardFreshnessBar,
  DashboardTabs,
  FactList,
  KpiTileStrip,
  PaginationControls,
  type KpiTileEntry,
  DashboardFilterFields,
} from './DashboardPrimitives'
import {
  DonutChart,
  FinanceGroupedColumnChart,
  FinanceWaterfallChart,
} from './DashboardCharts'
import styles from './Dashboard.module.css'

type FinanceTab = 'RECONCILIATION' | 'CRUISES' | 'PARTNERS'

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

export function FinanceOverviewView({ actorId }: { actorId: string }) {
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
  const [activeTab, setActiveTab] = useState<FinanceTab>('RECONCILIATION')
  const [reloadTick, setReloadTick] = useState(0)

  const [dashSnap, setDashSnap] = useState<FinanceDashSnap | null>(null)
  const [knownCruises, setKnownCruises] = useState<ReadonlyArray<{ cruiseId: string; cruiseCode: string }>>([])

  // Reconciliation drilldown state (reset page in event handlers instead of effect)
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

  const kpiEntries: readonly KpiTileEntry[] = useMemo(() => {
    if (!data) return []
    const totalPayable = data.commercialSupplierPayableVnd + data.crewSupplierPayableVnd
    return [
      {
        id: 'matched',
        icon: 'receiptText',
        label: 'Tiền đã khớp',
        value: formatCompactVnd(data.matchedReceiptsVnd),
        caption: matchedScope,
        tone: 'info',
      },
      {
        id: 'unallocated',
        icon: 'wallet',
        label: 'Chưa phân bổ',
        value: formatCompactVnd(data.unallocatedReceiptsVnd),
        caption: reconScopeText,
        tone: data.unallocatedReceiptsVnd > 0 ? 'warning' : 'success',
        onClick: () => openReconMetric('unallocatedReceiptsVnd'),
      },
      {
        id: 'company-rev',
        icon: 'checkCheck',
        label: 'Doanh thu công ty',
        value: formatCompactVnd(data.companyRevenueVnd),
        caption: `Phòng ${formatCompactVnd(data.roomRevenueVnd)} + Hoa hồng ${formatCompactVnd(data.companyCommissionVnd)}`,
        tone: 'info',
      },
      {
        id: 'payable',
        icon: 'building2',
        label: 'Phải trả đối tác phát sinh',
        value: formatCompactVnd(totalPayable),
        caption: `Dịch vụ ${formatCompactVnd(data.commercialSupplierPayableVnd)} · Thuê đội ${formatCompactVnd(data.crewSupplierPayableVnd)}`,
        tone: 'neutral',
        onClick: () => setActiveTab('PARTNERS'),
      },
    ]
  }, [data, reconScopeText, matchedScope])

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

  return (
    <div className={styles.dashboardRoot}>
      <div className={styles.pageTop}>
        <div className={styles.pageTitleBlock}>
          <h1 className={styles.pageTitle}>Tổng quan tài chính</h1>
          <p className={styles.pageSubtitle}>
            {formatFinanceDateBasisLabel(data?.meta.dateBasis ?? dateBasis)} · Kỳ Việt Nam {from ? formatYmdDisplay(from) : 'từ đầu'} đến {to ? formatYmdDisplay(to) : 'hiện tại'}
          </p>
        </div>

        <div className={styles.headerControls}>
          <Button type="button" tone="secondary" autoWidth onClick={() => navigate('/finance/operations')}>
            <span>Chi phí & quyết toán</span>
            <Icon name="chevronRight" size={16} />
          </Button>
          <Button type="button" tone="primary" autoWidth onClick={() => navigate('/finance/contracts')}>
            <span>Hợp đồng và đơn giá</span>
            <Icon name="chevronRight" size={16} />
          </Button>
        </div>
      </div>

      <section className={styles.filterBar} aria-label="Bộ lọc kỳ tài chính">
        <div className={styles.filterToolbarHeader}>
          <div className={styles.presetRow} role="group" aria-label="Chọn nhanh khoảng ngày Việt Nam">
            <span className={styles.presetLabel}>Khoảng nhanh:</span>
            {(() => {
              const financePresets = [
                { id: '7d' as const, label: '7 ngày', from: reportStartYmd(defaultRange.to, 7), to: defaultRange.to },
                { id: '30d' as const, label: '30 ngày', from: defaultRange.from, to: defaultRange.to },
                { id: 'month' as const, label: 'Tháng này', from: `${defaultRange.to.slice(0, 7)}-01`, to: defaultRange.to },
                { id: '90d' as const, label: '90 ngày', from: reportStartYmd(defaultRange.to, 90), to: defaultRange.to },
              ]
              const activePresetId = resolveActiveDatePresetId(financePresets, from, to, selectedPresetId)
              return financePresets.map(preset => {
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
              })
            })()}
          </div>
          <span className={styles.chartUnit}>
            Kỳ VN: {from ? formatYmdDisplay(from) : 'Từ đầu'} – {to ? formatYmdDisplay(to) : 'Hiện tại'}
          </span>
        </div>

        <DashboardFilterFields label="Tùy chỉnh kỳ và lọc chuyến" grid={styles.filterGrid5}>
          <div className={styles.filterField}>
            <label htmlFor="fin-from" className={styles.filterLabel}>Từ ngày (VN)</label>
            <CleanCoreDateInput
              id="fin-from"
              emitSentinels
              className={styles.filterControl}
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
              className={styles.filterControl}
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
            <label htmlFor="fin-basis" className={styles.filterLabel}>Mốc ngày báo cáo</label>
            <select
              id="fin-basis"
              className={styles.filterControl}
              value={dateBasis}
              onChange={e => { setDateBasis(e.target.value as FinanceDateBasis); setReconPageNum(0); setCruiseTablePage(0); setPartnerPage(0) }}
            >
              <option value="PLANNED_DEPARTURE">Khởi hành dự kiến</option>
              <option value="BOOKING_CREATED">Ngày tạo đơn</option>
              <option value="PAYMENT_RECEIVED">Ngày xác minh giao dịch</option>
              <option value="ACTUAL_COMPLETION">Ngày kết thúc thực tế</option>
            </select>
          </div>
          <div className={styles.filterField}>
            <label htmlFor="fin-status" className={styles.filterLabel}>Trạng thái chuyến</label>
            <select
              id="fin-status"
              className={styles.filterControl}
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
              className={styles.filterControl}
              value={cruiseIdFilter}
              onChange={e => { setCruiseIdFilter(e.target.value); setReconPageNum(0); setCruiseTablePage(0); setPartnerPage(0) }}
            >
              <option value="">Tất cả chuyến</option>
              {knownCruises.map(c => (
                <option key={c.cruiseId} value={c.cruiseId}>{c.cruiseCode}</option>
              ))}
            </select>
          </div>
        </DashboardFilterFields>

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

      <DashboardFreshnessBar
        meta={data?.meta ?? null}
        staleNotice={staleNotice}
        loading={loading}
        onReload={() => setReloadTick(t => t + 1)}
      />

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
          <DashboardTabs<FinanceTab>
            ariaLabel="Nhóm nội dung tài chính"
            activeId={activeTab}
            onChange={setActiveTab}
            items={[
              { id: 'RECONCILIATION', label: 'Đối soát & doanh thu' },
              { id: 'CRUISES', label: 'Kết quả chuyến', count: data.revenueByCruise.length },
              { id: 'PARTNERS', label: 'Đối tác & hợp đồng', count: data.commissionBySupplier.length },
            ]}
          />

          {activeTab !== 'PARTNERS' && (
            <p className={styles.cardSubtitle}>
              {dateBasis === 'BOOKING_CREATED'
                ? 'Doanh thu gồm toàn bộ đơn xác nhận của chuyến có đơn xác nhận được tạo trong kỳ. '
                : dateBasis === 'PAYMENT_RECEIVED'
                  ? 'Doanh thu tính cho toàn chuyến có giao dịch được xác minh trong kỳ. '
                  : dateBasis === 'ACTUAL_COMPLETION'
                    ? 'Doanh thu tính theo ngày hoàn thành của chuyến. '
                    : 'Doanh thu tính theo ngày khởi hành dự kiến. '}
              {activeTab === 'RECONCILIATION' && statusFilter && matchedReceiptsIgnoresStatus && (
                <strong>Tiền đã khớp có thể bao gồm chuyến ở trạng thái khác.</strong>
              )}
            </p>
          )}

          {activeTab === 'RECONCILIATION' && (
            <>
              <KpiTileStrip entries={kpiEntries} layout="row4" ariaLabel="Chỉ số tài chính chính" />

              <div className={styles.pairGrid}>
                <section className={styles.card} aria-label="Cơ cấu giá trị đặt chỗ đã xác nhận">
                  <div className={styles.cardHeader}>
                    <div className={styles.cardTitleGroup}>
                      <h2 className={styles.cardTitle}>Cơ cấu giá trị đặt chỗ</h2>
                      <p className={styles.cardSubtitle}>
                        {data.confirmedBookings} đơn xác nhận · {data.paidPassengers} hành khách · {data.soldCabins} phòng đã bán
                      </p>
                    </div>
                    <strong>{formatVnd(data.confirmedBookingValueVnd)}</strong>
                  </div>
                  <div className={styles.cardBody}>
                    <DonutChart
                      title="Phân bổ cơ cấu giá trị đặt chỗ"
                      subtitle="Tách rõ phần thuộc doanh thu công ty và phần chuyển trả đối tác dịch vụ"
                      unit="Đơn vị: VNĐ"
                      centerValue={formatCompactVnd(data.confirmedBookingValueVnd)}
                      centerLabel="tổng đặt chỗ"
                      ariaLabel="Biểu đồ tròn cơ cấu giá trị đặt chỗ đã xác nhận"
                      summaryInsight={
                        data.confirmedBookingValueVnd > 0
                          ? `Công ty giữ lại ${formatPercent((data.companyRevenueVnd / data.confirmedBookingValueVnd) * 100)} (${formatCompactVnd(data.companyRevenueVnd)} gồm phòng + hoa hồng) · Đối tác dịch vụ nhận ${formatPercent((data.commercialSupplierPayableVnd / data.confirmedBookingValueVnd) * 100)} (${formatCompactVnd(data.commercialSupplierPayableVnd)}).`
                          : 'Chưa phát sinh giá trị đặt chỗ xác nhận trong kỳ lọc.'
                      }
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
                    <FactList
                      items={[
                        { term: 'Tổng doanh thu công ty (phòng + hoa hồng)', value: formatVnd(data.companyRevenueVnd) },
                        { term: 'Phải trả đối tác dịch vụ', value: formatVnd(data.commercialSupplierPayableVnd) },
                        { term: 'Phải trả thuê đội nhân sự', value: formatVnd(data.crewSupplierPayableVnd) },
                      ]}
                    />
                  </div>
                </section>

                <section className={styles.card} aria-label="Các khoản tiền cần đối chiếu">
                  <div className={styles.cardHeader}>
                    <div className={styles.cardTitleGroup}>
                      <h2 className={styles.cardTitle}>Tiền cần đối chiếu</h2>
                      <p className={styles.cardSubtitle}>{reconScopeText}</p>
                    </div>
                  </div>
                  <div className={styles.rowList}>
                    <ActionRow
                      eyebrow="Đối soát khoản chưa phân bổ"
                      eyebrowTone={data.unallocatedReceiptsVnd > 0 ? 'warning' : 'info'}
                      title={`Chưa phân bổ: ${formatVnd(data.unallocatedReceiptsVnd)}`}
                      subtitle="Gồm các giao dịch chưa khớp đơn, đến muộn, hủy hoặc phần chuyển thừa (chưa tính vào doanh thu công ty)."
                      badgeLabel={data.unallocatedReceiptsVnd > 0 ? 'Xem hồ sơ' : '0 ₫'}
                      badgeTone={data.unallocatedReceiptsVnd > 0 ? 'warning' : 'success'}
                      onClick={() => openReconMetric('unallocatedReceiptsVnd')}
                    />
                    <ActionRow
                      eyebrow="Đối soát thu thừa"
                      eyebrowTone={data.overpaymentExcessVnd > 0 ? 'warning' : 'info'}
                      title={`Thu thừa: ${formatVnd(data.overpaymentExcessVnd)}`}
                      subtitle="Phần tiền nhận vượt số tiền kỳ vọng trên các hồ sơ chuyển thừa."
                      badgeLabel={data.overpaymentExcessVnd > 0 ? 'Xem hồ sơ' : '0 ₫'}
                      badgeTone={data.overpaymentExcessVnd > 0 ? 'warning' : 'neutral'}
                      onClick={() => openReconMetric('overpaymentExcessVnd')}
                    />
                    <ActionRow
                      eyebrow="Đối soát thu thiếu"
                      eyebrowTone={data.underpaidAmountVnd > 0 ? 'error' : 'info'}
                      title={`Thu thiếu: ${formatVnd(data.underpaidAmountVnd)}`}
                      subtitle="Phần chênh lệch còn thiếu so với số tiền kỳ vọng trên các hồ sơ chuyển thiếu."
                      badgeLabel={data.underpaidAmountVnd > 0 ? 'Xem hồ sơ' : '0 ₫'}
                      badgeTone={data.underpaidAmountVnd > 0 ? 'error' : 'neutral'}
                      onClick={() => openReconMetric('underpaidAmountVnd')}
                    />
                  </div>
                  {profitSummary && (
                    <div className={styles.summaryFooter}>
                      <div>
                        <strong>Lợi nhuận thực tế cả kỳ: {profitSummary.headlineValue}</strong>
                        <div className={styles.tableCellSub}>{profitSummary.caption}</div>
                      </div>
                      <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setActiveTab('CRUISES')}>
                        Xem từng chuyến
                      </Button>
                    </div>
                  )}
                </section>
              </div>
            </>
          )}

          {activeTab === 'CRUISES' && (() => {
            const waterfallResult = buildFinanceWaterfallSteps(data)
            return (
            <>
              {profitSummary?.caveat && (
                <Notice tone="warning" title="Chưa thể kết luận lợi nhuận thực tế cả kỳ">
                  {profitSummary.caveat}
                </Notice>
              )}

              {waterfallResult.eligible ? (
                <>
                  <section className={styles.card} aria-label="Biểu đồ thác nước lợi nhuận thực tế">
                    <div className={styles.cardBody}>
                      <FinanceWaterfallChart result={waterfallResult} />
                    </div>
                  </section>

                  <section className={styles.card} aria-label="Biểu đồ doanh thu, chi phí và lợi nhuận theo chuyến">
                    <div className={styles.cardBody}>
                      <FinanceGroupedColumnChart
                        rows={data.revenueByCruise}
                        onSelectCruise={row => setSelectedCruiseRow(row)}
                      />
                    </div>
                  </section>
                </>
              ) : (
                <div className={styles.pairGrid}>
                  <section className={styles.card} aria-label="Biểu đồ doanh thu, chi phí và lợi nhuận theo chuyến">
                    <div className={styles.cardBody}>
                      <FinanceGroupedColumnChart
                        rows={data.revenueByCruise}
                        onSelectCruise={row => setSelectedCruiseRow(row)}
                      />
                    </div>
                  </section>

                  <section className={styles.card} aria-label="Biểu đồ thác nước lợi nhuận thực tế">
                    <div className={styles.cardBody}>
                      <FinanceWaterfallChart result={waterfallResult} />
                    </div>
                  </section>
                </div>
              )}

              <section className={styles.card} aria-label="Kết quả tài chính theo chuyến">
                <div className={styles.cardHeader}>
                  <div className={styles.cardTitleGroup}>
                    <h2 className={styles.cardTitle}>Kết quả theo chuyến</h2>
                    <p className={styles.cardSubtitle}>
                      {formatFinanceDateBasisLabel(data.meta.dateBasis ?? dateBasis)} · Chi phí dự toán tách riêng với chi phí thực tế đã xác minh
                    </p>
                  </div>
                </div>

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
                    <div className={styles.filterFieldCompact} style={{ flex: '0 0 118px' }}>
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
                      <PaginationControls
                        page={safePage}
                        size={cruiseTablePageSize}
                        totalElements={sortedRows.length}
                        loading={false}
                        onPageChange={setCruiseTablePage}
                      />
                    </>
                  )
                })()}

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
            )
          })()}

          {activeTab === 'PARTNERS' && (
            <div className={styles.pairGrid}>
              <section className={styles.card} aria-label="Hoa hồng và phải trả theo đối tác">
                <div className={styles.cardHeader}>
                  <div className={styles.cardTitleGroup}>
                    <h2 className={styles.cardTitle}>Phát sinh theo đối tác cung ứng</h2>
                    <p className={styles.cardSubtitle}>{metricScope(['cabinAndCommission', 'commissionBySupplier'], 'Đơn xác nhận theo ngày khởi hành dự kiến · Không lọc trạng thái chuyến')}</p>
                  </div>
                  <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/finance/contracts')}>
                    Mở quản lý hợp đồng
                  </Button>
                </div>

                {data.commissionBySupplier.length > 0 && (
                  <div className={styles.filterInlineBar}>
                    <div className={styles.filterField}>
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
                    <div className={styles.filterFieldCompact} style={{ flex: '0 0 118px' }}>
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
                      <PaginationControls
                        page={safePage}
                        size={partnerPageSize}
                        totalElements={list.length}
                        loading={false}
                        onPageChange={setPartnerPage}
                      />
                    </>
                  )
                })()}
              </section>

              <section className={styles.card} aria-label="Tình trạng đối soát và quyết toán">
                <div className={styles.cardHeader}>
                  <div className={styles.cardTitleGroup}>
                    <h2 className={styles.cardTitle}>Tổng hợp chi phí & quyết toán</h2>
                    <p className={styles.cardSubtitle}>Tách dự toán và chi phí thực tế đã xác minh</p>
                  </div>
                </div>
                <div className={styles.cardBody}>
                  {(() => {
                    const totalCruises = data.completeCruiseCount + data.incompleteCruiseCount
                    const formatVerifiedCost = (fullVal: number | null, subtotalVal: number | null | undefined) => {
                      if (fullVal !== null) return formatVnd(fullVal)
                      if (subtotalVal !== null && subtotalVal !== undefined && data.completeCruiseCount > 0) {
                        return `${formatVnd(subtotalVal)} (${data.completeCruiseCount}/${totalCruises} chuyến đã xác minh)`
                      }
                      if (data.completeCruiseCount > 0) {
                        return `Chờ đủ kỳ (${data.completeCruiseCount}/${totalCruises} chuyến đã xác minh)`
                      }
                      return 'Chưa xác định'
                    }
                    return (
                      <FactList
                        items={[
                          { term: 'Dự toán chi phí quản lý', value: formatVnd(data.estimatedManagementCostVnd) },
                          { term: 'Dự toán chi phí vận hành', value: formatVnd(data.estimatedOperatingCostVnd) },
                          {
                            term: 'Chi phí quản lý đã xác minh',
                            value: formatVerifiedCost(data.verifiedManagementCostVnd, data.verifiedManagementCostSubtotalVnd),
                          },
                          {
                            term: 'Chi phí vận hành đã xác minh',
                            value: formatVerifiedCost(data.verifiedOperatingCostVnd, data.verifiedOperatingCostSubtotalVnd),
                          },
                          { term: 'Phải trả thuê đội nhân sự', value: formatVnd(data.crewSupplierPayableVnd) },
                        ]}
                      />
                    )
                  })()}
                  {Object.keys(data.settlementStatusCounts).length > 0 && (
                    <div>
                      <h3 className={styles.drawerSectionTitle}>Số phiếu quyết toán theo trạng thái · {metricScope(['statusCounters', 'settlementStatusCounts'], 'Toàn hệ thống, không áp dụng bộ lọc')}</h3>
                      <FactList
                        items={Object.entries(data.settlementStatusCounts).map(([k, v]) => ({
                          term: formatSettlementStatusLabel(k),
                          value: `${v} phiếu`,
                        }))}
                      />
                    </div>
                  )}
                </div>
              </section>
            </div>
          )}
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
                      Xử lý & chốt hồ sơ đối soát — {formatReconciliationExceptionLabel(resolveTarget.exceptionType)}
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
